import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { App as CapApp } from '@capacitor/app';
import { createJourney, updateJourneyExpiry, updateJourneyStatus } from '../firebase/firestore';
import type { AppState, ExtendedContact } from '../types';
import {
  ALERT_COUNTDOWN_MS,
  CHECK_IN_RESPONSE_MS,
  clearCheckIn,
  createTimeline,
  evaluateTimeline,
  resumeAfterAlert,
  secondsUntil,
  startAlert,
  startCheckIn,
  type Timeline,
} from '../lib/journeyTimeline';
import { cancelJourneyReminders, scheduleJourneyReminders } from '../lib/journeyReminders';

interface UseJourneyLifecycleParams {
  currentUser: User | null;
  contacts: ExtendedContact[];
  vehicleInfo: string;
  onEmergency: (reason: string) => void;
}

const vibrate = () => {
  if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate([500, 200, 500]);
};

export const useJourneyLifecycle = ({
  currentUser,
  contacts,
  vehicleInfo,
  onEmergency,
}: UseJourneyLifecycleParams) => {
  const [appState, setAppStateValue] = useState<AppState>('setup');
  const [journeyId, setJourneyId] = useState<string | null>(null);
  const [durationMinutes, setDurationMinutes] = useState(15);
  const [triggerReason, setTriggerReason] = useState('');
  const [timeline, setTimelineValue] = useState<Timeline | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // Tehdit PIN'i girildiğinde ekran "bitti" gibi görünür ama konum paylaşımı gizlice sürer.
  const [silentJourneyId, setSilentJourneyId] = useState<string | null>(null);

  // Zamanlayıcı geri çağrıları her zaman en güncel değerleri görsün diye ref'ler.
  const appStateRef = useRef<AppState>('setup');
  const timelineRef = useRef<Timeline | null>(null);
  const journeyIdRef = useRef<string | null>(null);
  const triggerReasonRef = useRef('');
  const onEmergencyRef = useRef(onEmergency);
  useEffect(() => { onEmergencyRef.current = onEmergency; }, [onEmergency]);

  const setAppState = useCallback((s: AppState) => {
    appStateRef.current = s;
    setAppStateValue(s);
  }, []);

  const setTimeline = useCallback((t: Timeline | null) => {
    timelineRef.current = t;
    setTimelineValue(t);
  }, []);

  const setReason = useCallback((r: string) => {
    triggerReasonRef.current = r;
    setTriggerReason(r);
  }, []);

  const syncDeadline = useCallback((t: Timeline) => {
    scheduleJourneyReminders(t.deadlineAt, t.nextCheckInAt);
    const id = journeyIdRef.current;
    if (id) updateJourneyExpiry(id, new Date(t.deadlineAt)).catch(console.error);
  }, []);

  const tick = useCallback(() => {
    const current = Date.now();
    setNow(current);
    const t = timelineRef.current;
    if (!t) return;

    const event = evaluateTimeline(appStateRef.current, t, current);
    switch (event.type) {
      case 'checkInDue': {
        const next = startCheckIn(t, current);
        setTimeline(next);
        scheduleJourneyReminders(next.deadlineAt, next.nextCheckInAt);
        vibrate();
        break;
      }
      case 'alert':
        setReason(event.reason);
        setTimeline(startAlert(t, current));
        setAppState('alert');
        break;
      case 'trigger': {
        setAppState('triggered');
        setTimeline({ ...t, alertDeadlineAt: null });
        const id = journeyIdRef.current;
        if (id) updateJourneyStatus(id, 'triggered', triggerReasonRef.current).catch(console.error);
        onEmergencyRef.current(triggerReasonRef.current);
        break;
      }
      default:
        break;
    }
  }, [setAppState, setReason, setTimeline]);

  // Saniyelik zamanlayıcı + uygulama öne geldiğinde hemen kontrol.
  useEffect(() => {
    if (appState !== 'active' && appState !== 'alert') return;
    tick();
    const interval = setInterval(tick, 1000);
    const onVisible = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', onVisible);
    const resumeHandle = CapApp.addListener('resume', tick).catch(() => null);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      resumeHandle.then((h) => h?.remove());
    };
  }, [appState, tick]);

  const startJourney = async () => {
    if (contacts.length === 0) {
      alert('En az bir acil durum kişisi ekleyin.');
      return false;
    }

    const t = createTimeline(Date.now(), durationMinutes);
    const id = await createJourney(
      currentUser!.uid,
      currentUser!.displayName ?? currentUser!.email ?? 'Kullanici',
      durationMinutes,
      vehicleInfo,
      contacts.map((c) => c.userId).filter(Boolean) as string[],
      new Date(t.deadlineAt)
    );

    journeyIdRef.current = id;
    setJourneyId(id);
    setSilentJourneyId(null);
    setTimeline(t);
    setReason('');
    setAppState('active');
    scheduleJourneyReminders(t.deadlineAt, t.nextCheckInAt);
    return true;
  };

  const resetToSetup = () => {
    journeyIdRef.current = null;
    setJourneyId(null);
    setTimeline(null);
    setAppState('setup');
    cancelJourneyReminders();
  };

  const cancelJourney = () => {
    const id = journeyIdRef.current ?? silentJourneyId;
    if (id) updateJourneyStatus(id, 'ended').catch(console.error);
    setSilentJourneyId(null);
    resetToSetup();
  };

  /**
   * Tehdit PIN'i: ekranı kurulum ekranına döndürür (saldırgan yolculuğun bittiğini sanar),
   * ama yolculuk sunucuda "tetiklendi" olarak işaretlenir ve konum paylaşımı sürer.
   */
  const enterDuressMode = (reason: string) => {
    const id = journeyIdRef.current;
    if (id) {
      updateJourneyStatus(id, 'triggered', reason).catch(console.error);
      setSilentJourneyId(id);
    }
    resetToSetup();
  };

  /** "Güvende misiniz?" geri sayımını başlatır (yalnızca aktif yolculukta). */
  const activateAlert = (reason: string, countdownSeconds = ALERT_COUNTDOWN_MS / 1000) => {
    const t = timelineRef.current;
    if (appStateRef.current !== 'active' || !t) {
      console.warn('[activateAlert] ignored — state:', appStateRef.current, '| reason:', reason);
      return;
    }
    setReason(reason);
    setTimeline(startAlert(t, Date.now(), countdownSeconds * 1000));
    setAppState('alert');
  };

  const markTriggered = (reason: string) => {
    setReason(reason);
    setAppState('triggered');
    const id = journeyIdRef.current;
    if (id) updateJourneyStatus(id, 'triggered', reason).catch(console.error);
  };

  /** Alarm iptal edildi: yolculuğa dön; süre dolmuşsa 5 dakika ek süre ver. */
  const resumeJourney = () => {
    const t = timelineRef.current;
    if (!t) return;
    const next = resumeAfterAlert(t, Date.now());
    setTimeline(next);
    setAppState('active');
    if (next.deadlineAt !== t.deadlineAt) syncDeadline(next);
  };

  /** Alarm tetiklendikten sonra "Güvendeyim": durumu sunucuda da aktif yap. */
  const markActive = () => {
    resumeJourney();
    const id = journeyIdRef.current;
    if (id) updateJourneyStatus(id, 'active').catch(console.error);
  };

  /** Hemen bir "İyi misin?" kontrolü aç (ör. kulaklık koptu, uzun süre hareketsiz). */
  const promptCheckIn = (responseSeconds = CHECK_IN_RESPONSE_MS / 1000) => {
    const t = timelineRef.current;
    if (appStateRef.current !== 'active' || !t) return;
    setTimeline(startCheckIn(t, Date.now(), responseSeconds * 1000));
    vibrate();
  };

  const confirmCheckIn = () => {
    const t = timelineRef.current;
    if (t) setTimeline(clearCheckIn(t));
  };

  const timeLeft = appState === 'setup' ? 0 : secondsUntil(timeline?.deadlineAt ?? null, now);
  const alertCountdown = secondsUntil(timeline?.alertDeadlineAt ?? null, now);
  const checkInActive = appState === 'active' && timeline?.checkInDeadlineAt != null;
  const checkInCountdown = secondsUntil(timeline?.checkInDeadlineAt ?? null, now);

  return {
    appState,
    journeyId,
    /** Konumun eşitlenmesi gereken yolculuk (tehdit modunda gizli yolculuk dahil). */
    trackingJourneyId: journeyId ?? silentJourneyId,
    durationMinutes,
    setDurationMinutes,
    timeLeft,
    alertCountdown,
    triggerReason,
    checkInActive,
    checkInCountdown,
    promptCheckIn,
    confirmCheckIn,
    startJourney,
    cancelJourney,
    activateAlert,
    markTriggered,
    markActive,
    resumeJourney,
    resetToSetup,
    enterDuressMode,
  };
};
