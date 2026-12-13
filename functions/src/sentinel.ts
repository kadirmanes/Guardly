import * as admin from 'firebase-admin';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { logger } from 'firebase-functions/v2';

/**
 * Sunucu tarafı nöbetçi.
 *
 * Telefon kapansa, şarjı bitse ya da uygulama tamamen kapatılsa bile izleyicilerin haberdar
 * olmasını sağlar. Her dakika aktif yolculuklara bakar:
 *  1. Süresi (expiresAt) geçmiş ve hâlâ kullanıcıdan yanıt gelmemiş yolculukları "tetiklendi"
 *     yapar ve izleyicilere acil bildirim gönderir.
 *  2. Konumu uzun süredir güncellenmeyen yolculuklar için izleyicilere bir kez uyarı gönderir.
 */

/** Süre dolduktan sonra telefona tanınan ek süre (telefon kendi alarmını çalıştırabilsin). */
export const EXPIRY_GRACE_MS = 3 * 60 * 1000;
/** Bu kadar süre konum gelmezse izleyicilere uyarı gider. */
export const STALE_LOCATION_MS = 15 * 60 * 1000;

export const SERVER_EXPIRED_REASON =
  'Yolculuk süresi doldu ve kullanıcıdan yanıt alınamadı (telefona ulaşılamıyor olabilir).';

type JourneyLike = {
  status?: string;
  expiresAt?: admin.firestore.Timestamp | null;
  startedAt?: admin.firestore.Timestamp | null;
  location?: { updatedAt?: admin.firestore.Timestamp | null } | null;
  staleNotifiedAt?: admin.firestore.Timestamp | null;
};

export type SentinelAction = 'none' | 'expire' | 'stale';

/** Saf karar fonksiyonu (birim testli). */
export const decideSentinelAction = (journey: JourneyLike, nowMs: number): SentinelAction => {
  if (journey.status !== 'active' && journey.status !== 'alert') return 'none';

  const expiresAt = journey.expiresAt?.toMillis?.();
  if (typeof expiresAt === 'number' && nowMs >= expiresAt + EXPIRY_GRACE_MS) {
    return 'expire';
  }

  if (journey.staleNotifiedAt) return 'none';
  const lastSeen = journey.location?.updatedAt?.toMillis?.() ?? journey.startedAt?.toMillis?.();
  if (typeof lastSeen === 'number' && nowMs - lastSeen >= STALE_LOCATION_MS) {
    return 'stale';
  }
  return 'none';
};

const db = () => admin.firestore();

/** Yolculuk sahibinin onaylı izleyicilerinden, yolculuğa eklenmiş olanların FCM jetonları. */
const recipientTokens = async (ownerUid: string, contactUids: string[]): Promise<string[]> => {
  const tokens: string[] = [];
  for (const watcherUid of contactUids.slice(0, 20)) {
    const rel = await db().doc(`watchRelationships/${ownerUid}_${watcherUid}`).get();
    if (!rel.exists) continue;
    const user = await db().doc(`users/${watcherUid}`).get();
    const token = user.get('fcmToken');
    if (typeof token === 'string' && token.length > 0) tokens.push(token);
  }
  return tokens;
};

const notify = async (tokens: string[], title: string, body: string, data: Record<string, string>) => {
  if (tokens.length === 0) return;
  const result = await admin.messaging().sendEachForMulticast({
    tokens,
    notification: { title, body },
    data,
    android: {
      priority: 'high',
      notification: {
        channelId: 'emergency-alarm',
        priority: 'max',
        defaultSound: true,
        visibility: 'public',
      },
    },
  });
  logger.info('sentinel notify', { sent: result.successCount, failed: result.failureCount });
};

const mapsLink = (location: unknown): string => {
  const loc = location as { latitude?: number; longitude?: number } | null | undefined;
  return typeof loc?.latitude === 'number' && typeof loc?.longitude === 'number'
    ? ` Son konum: https://maps.google.com/?q=${loc.latitude},${loc.longitude}`
    : '';
};

export const journeySentinel = onSchedule(
  { schedule: 'every 1 minutes', retryCount: 0 },
  async () => {
    const now = Date.now();
    const snap = await db().collection('journeys').where('status', 'in', ['active', 'alert']).get();

    for (const docSnap of snap.docs) {
      const journey = docSnap.data();
      const action = decideSentinelAction(journey as JourneyLike, now);
      if (action === 'none') continue;

      const ownerUid = String(journey.userId ?? '');
      const name = String(journey.displayName ?? 'Bir kişi');
      const contactUids = Array.isArray(journey.contactUids) ? journey.contactUids.map(String) : [];

      try {
        if (action === 'expire') {
          // Yarış durumunu önle: yalnızca hâlâ aktifse tetikle.
          const changed = await db().runTransaction(async (tx) => {
            const fresh = await tx.get(docSnap.ref);
            if (decideSentinelAction(fresh.data() as JourneyLike, now) !== 'expire') return false;
            tx.update(docSnap.ref, {
              status: 'triggered',
              triggerReason: SERVER_EXPIRED_REASON,
              serverTriggeredAt: admin.firestore.FieldValue.serverTimestamp(),
            });
            return true;
          });
          if (!changed) continue;
          const tokens = await recipientTokens(ownerUid, contactUids);
          await notify(
            tokens,
            `ACİL: ${name} yanıt vermiyor!`,
            `${SERVER_EXPIRED_REASON}${mapsLink(journey.location)}`,
            { journeyId: docSnap.id, reason: SERVER_EXPIRED_REASON }
          );
        } else {
          await docSnap.ref.update({ staleNotifiedAt: admin.firestore.FieldValue.serverTimestamp() });
          const tokens = await recipientTokens(ownerUid, contactUids);
          await notify(
            tokens,
            `${name} ile bağlantı koptu`,
            `15 dakikadır konum bilgisi gelmiyor. Telefonu kapanmış ya da çekmiyor olabilir.${mapsLink(journey.location)}`,
            { journeyId: docSnap.id, reason: 'stale-location' }
          );
        }
      } catch (error) {
        logger.error('sentinel failed for journey', { journeyId: docSnap.id, error: String(error) });
      }
    }
  }
);

/** Gizlilik politikasında belirtilen saklama süresi. */
export const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
/** Bitiş zamanı olmayan (eski sürüm) yolculuklar bu süreden sonra kapatılır. */
export const ABANDONED_JOURNEY_MS = 24 * 60 * 60 * 1000;

/**
 * Günlük veri temizliği:
 *  - 30 günden eski yolculukları ve ses kayıtlarını siler,
 *  - 24 saattir açık kalmış, bitiş zamanı olmayan yolculukları kapatır.
 */
export const journeyRetention = onSchedule({ schedule: 'every day 03:30', timeZone: 'Europe/Istanbul', retryCount: 1 }, async () => {
  const now = Date.now();
  const cutoff = admin.firestore.Timestamp.fromMillis(now - RETENTION_MS);
  const bucket = admin.storage().bucket();

  const old = await db().collection('journeys').where('startedAt', '<', cutoff).limit(500).get();
  for (const docSnap of old.docs) {
    try {
      await bucket.deleteFiles({ prefix: `emergencies/${docSnap.id}/` });
      await docSnap.ref.delete();
    } catch (error) {
      logger.error('retention delete failed', { journeyId: docSnap.id, error: String(error) });
    }
  }

  const open = await db().collection('journeys').where('status', 'in', ['active', 'alert']).get();
  let closed = 0;
  for (const docSnap of open.docs) {
    const data = docSnap.data();
    const startedAt = (data.startedAt as admin.firestore.Timestamp | undefined)?.toMillis?.();
    if (!data.expiresAt && typeof startedAt === 'number' && now - startedAt >= ABANDONED_JOURNEY_MS) {
      await docSnap.ref.update({ status: 'ended', endedAt: admin.firestore.FieldValue.serverTimestamp() });
      closed++;
    }
  }
  logger.info('retention done', { deleted: old.size, closed });
});
