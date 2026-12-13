/**
 * Yolculuk zamanlayıcısının saf mantığı.
 *
 * Geri sayımlar "her saniye bir azalt" yerine mutlak zaman damgalarıyla tutulur. Böylece
 * uygulama arka plandayken zamanlayıcılar yavaşlasa ya da bir süre hiç çalışmasa bile,
 * bir sonraki tetiklenmede doğru kalan süre hesaplanır ve kaçırılan olaylar hemen işlenir.
 */

export const CHECK_IN_INTERVAL_MS = 15 * 60 * 1000;
export const CHECK_IN_RESPONSE_MS = 60 * 1000;
export const ALERT_COUNTDOWN_MS = 10 * 1000;
export const EXTENSION_AFTER_ALERT_MS = 5 * 60 * 1000;

export type TimelinePhase = 'setup' | 'active' | 'alert' | 'triggered';

export interface Timeline {
  /** Yolculuğun bitmesi gereken an. */
  deadlineAt: number;
  /** Bir sonraki "İyi misin?" kontrolünün zamanı. */
  nextCheckInAt: number;
  /** Açık bir "İyi misin?" kontrolü varsa yanıt için son an. */
  checkInDeadlineAt: number | null;
  /** "Güvende misiniz?" geri sayımı sürüyorsa bitiş anı. */
  alertDeadlineAt: number | null;
}

export type TimelineEvent =
  | { type: 'none' }
  | { type: 'checkInDue' }
  | { type: 'alert'; reason: string }
  | { type: 'trigger' };

export const REASON_EXPIRED = 'Belirlenen süre doldu!';
export const REASON_CHECK_IN_MISSED = 'Periyodik "İyi misin?" kontrolüne yanıt verilmedi!';

export const createTimeline = (now: number, durationMinutes: number): Timeline => ({
  deadlineAt: now + durationMinutes * 60 * 1000,
  nextCheckInAt: now + CHECK_IN_INTERVAL_MS,
  checkInDeadlineAt: null,
  alertDeadlineAt: null,
});

/** Şu an için yapılması gereken olayı döndürür (aynı anda tek olay). */
export const evaluateTimeline = (phase: TimelinePhase, t: Timeline, now: number): TimelineEvent => {
  if (phase === 'alert') {
    return t.alertDeadlineAt !== null && now >= t.alertDeadlineAt ? { type: 'trigger' } : { type: 'none' };
  }
  if (phase !== 'active') return { type: 'none' };

  if (t.checkInDeadlineAt !== null && now >= t.checkInDeadlineAt) {
    return { type: 'alert', reason: REASON_CHECK_IN_MISSED };
  }
  if (now >= t.deadlineAt) {
    return { type: 'alert', reason: REASON_EXPIRED };
  }
  if (t.checkInDeadlineAt === null && now >= t.nextCheckInAt) {
    return { type: 'checkInDue' };
  }
  return { type: 'none' };
};

export const secondsUntil = (at: number | null, now: number): number =>
  at === null ? 0 : Math.max(0, Math.ceil((at - now) / 1000));

export const startCheckIn = (t: Timeline, now: number, responseMs = CHECK_IN_RESPONSE_MS): Timeline => ({
  ...t,
  checkInDeadlineAt: now + responseMs,
  nextCheckInAt: now + CHECK_IN_INTERVAL_MS,
});

export const clearCheckIn = (t: Timeline): Timeline => ({ ...t, checkInDeadlineAt: null });

export const startAlert = (t: Timeline, now: number, countdownMs = ALERT_COUNTDOWN_MS): Timeline => ({
  ...t,
  checkInDeadlineAt: null,
  alertDeadlineAt: now + countdownMs,
});

/**
 * Alarm iptal edilip yolculuğa dönüldüğünde: süre dolmuşsa kısa bir ek süre verir ki
 * hemen yeniden alarm çalmasın.
 */
export const resumeAfterAlert = (t: Timeline, now: number): Timeline => ({
  ...t,
  alertDeadlineAt: null,
  checkInDeadlineAt: null,
  deadlineAt: t.deadlineAt > now ? t.deadlineAt : now + EXTENSION_AFTER_ALERT_MS,
  nextCheckInAt: now + CHECK_IN_INTERVAL_MS,
});
