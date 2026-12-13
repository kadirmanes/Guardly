import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';

/**
 * Yolculuk hatırlatmaları: süre dolduğunda ve "İyi misin?" kontrol zamanında, uygulama
 * kapalı ya da ekran kilitli olsa bile işletim sistemi bildirim gösterir.
 */

const DEADLINE_ID = 9101;
const CHECK_IN_ID = 9102;

const isNative = () => Capacitor.isNativePlatform();

export const scheduleJourneyReminders = async (deadlineAt: number, nextCheckInAt: number) => {
  if (!isNative()) return;
  try {
    await LocalNotifications.cancel({ notifications: [{ id: DEADLINE_ID }, { id: CHECK_IN_ID }] });
    const notifications = [
      {
        id: DEADLINE_ID,
        title: 'Yolculuk süren doldu',
        body: 'İyi olduğunu onaylamak için Guardly\'yi aç. Yanıt vermezsen kişilerine haber verilecek.',
        schedule: { at: new Date(deadlineAt), allowWhileIdle: true },
        channelId: 'emergency-alarm',
      },
    ];
    if (nextCheckInAt < deadlineAt) {
      notifications.push({
        id: CHECK_IN_ID,
        title: 'İyi misin?',
        body: 'Guardly\'yi açıp iyi olduğunu onayla. 1 dakika içinde yanıt vermezsen alarm başlar.',
        schedule: { at: new Date(nextCheckInAt), allowWhileIdle: true },
        channelId: 'emergency-alarm',
      });
    }
    await LocalNotifications.schedule({ notifications });
  } catch (e) {
    console.warn('[journeyReminders] schedule failed', e);
  }
};

export const cancelJourneyReminders = async () => {
  if (!isNative()) return;
  try {
    await LocalNotifications.cancel({ notifications: [{ id: DEADLINE_ID }, { id: CHECK_IN_ID }] });
  } catch {
    // izin yoksa ya da bildirim zaten yoksa sorun değil
  }
};
