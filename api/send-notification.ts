import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  HttpError,
  createRateLimiter,
  firestoreBaseUrl,
  getAccessToken,
  getClientIp,
  handleCors,
  loadServiceAccount,
  readBearerToken,
  readStringArrayField,
  readStringField,
  verifyFirebaseIdToken,
} from './_lib/server.js';

const MAX_TOKENS_PER_REQUEST = 20;
const allowRequest = createRateLimiter(60_000, 6);

type NotificationPayload = {
  /** Eski istemciler için; verilirse yalnızca bu jetonlara (izinliyse) gönderilir. */
  tokens?: string[];
  title: string;
  body: string;
  journeyId: string;
  data?: Record<string, string>;
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (handleCors(req, res)) return;

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const idToken = readBearerToken(req);
  if (!idToken) {
    return res.status(401).json({ error: 'Missing bearer token' });
  }

  const payloadResult = parsePayload(req.body);
  if ('error' in payloadResult) {
    return res.status(400).json({ error: payloadResult.error });
  }
  const { tokens: requestedTokens, title, body, data, journeyId } = payloadResult.payload;

  const config = loadServiceAccount();
  if ('error' in config) {
    return res.status(500).json({ error: config.error });
  }
  const { serviceAccount, projectId, webApiKey } = config;

  try {
    const uid = await verifyFirebaseIdToken(idToken, webApiKey);
    if (!uid) {
      return res.status(401).json({ error: 'Unauthorized token' });
    }

    const rateKey = `${uid}:${getClientIp(req)}`;
    if (!allowRequest(rateKey)) {
      return res.status(429).json({ error: 'Too many requests' });
    }

    const accessToken = await getAccessToken(serviceAccount);
    const allowedTokens = await resolveRecipientTokens({
      accessToken,
      journeyId,
      projectId,
      requesterUid: uid,
    });

    let tokens: string[];
    if (requestedTokens && requestedTokens.length > 0) {
      const unauthorizedToken = requestedTokens.find((token) => !allowedTokens.has(token));
      if (unauthorizedToken) {
        throw new HttpError(403, 'One or more notification targets are unauthorized');
      }
      tokens = requestedTokens;
    } else {
      tokens = [...allowedTokens];
    }

    if (tokens.length === 0) {
      return res.status(200).json({ sent: 0, failed: 0, recipients: 0 });
    }

    let sent = 0;
    let failed = 0;

    await Promise.allSettled(
      tokens.map(async (token) => {
        try {
          const response = await fetch(
            `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                message: {
                  token,
                  notification: { title, body },
                  data: data ?? {},
                  android: {
                    priority: 'HIGH',
                    notification: {
                      channelId: 'emergency-alarm',
                      notificationPriority: 'PRIORITY_MAX',
                      defaultSound: true,
                      defaultVibrateTimings: false,
                      vibrateTimings: ['0.5s', '0.2s', '0.5s', '0.2s', '0.5s', '0.2s', '1s'],
                      visibility: 'PUBLIC',
                    },
                  },
                  apns: {
                    headers: { 'apns-priority': '10' },
                    payload: { aps: { sound: 'default', badge: 1, 'interruption-level': 'critical' } },
                  },
                },
              }),
            }
          );

          if (response.ok) {
            sent++;
          } else {
            failed++;
            console.error('[send-notification] FCM rejected token', {
              journeyId,
              requesterUid: uid,
              status: response.status,
            });
          }
        } catch {
          failed++;
        }
      })
    );

    return res.status(200).json({ sent, failed, recipients: tokens.length });
  } catch (error) {
    if (error instanceof HttpError) {
      return res.status(error.statusCode).json({ error: error.message });
    }

    console.error('FCM error:', error);
    return res.status(500).json({ error: 'Failed to send notifications' });
  }
}

export function parsePayload(body: unknown): { ok: true; payload: NotificationPayload } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Invalid request body' };
  }

  const candidate = body as Partial<NotificationPayload>;
  const tokens = Array.isArray(candidate.tokens) ? candidate.tokens.filter((token): token is string => typeof token === 'string') : [];

  if (tokens.length > MAX_TOKENS_PER_REQUEST) {
    return { ok: false, error: `Token limit exceeded (${MAX_TOKENS_PER_REQUEST})` };
  }

  if (tokens.some((token) => token.trim().length < 30)) {
    return { ok: false, error: 'Invalid token format' };
  }

  if (typeof candidate.title !== 'string' || candidate.title.trim().length === 0 || candidate.title.length > 120) {
    return { ok: false, error: 'Invalid title' };
  }

  if (typeof candidate.body !== 'string' || candidate.body.trim().length === 0 || candidate.body.length > 600) {
    return { ok: false, error: 'Invalid body' };
  }

  if (typeof candidate.journeyId !== 'string' || candidate.journeyId.trim().length < 10 || candidate.journeyId.length > 120) {
    return { ok: false, error: 'Invalid journeyId' };
  }

  const safeData = sanitizeData(candidate.data);

  return {
    ok: true,
    payload: {
      tokens: tokens.map((token) => token.trim()),
      title: candidate.title.trim(),
      body: candidate.body.trim(),
      journeyId: candidate.journeyId.trim(),
      data: safeData,
    },
  };
}

function sanitizeData(data: NotificationPayload['data']): Record<string, string> {
  if (!data || typeof data !== 'object') return {};
  const entries = Object.entries(data)
    .filter(([key, value]) => typeof key === 'string' && typeof value === 'string')
    .slice(0, 20)
    .map(([key, value]) => [key.slice(0, 100), value.slice(0, 500)]);
  return Object.fromEntries(entries);
}

/**
 * Yolculuğun sahibi isteği yapan kişi mi diye bakar ve bildirim gönderilebilecek jetonları
 * döndürür: yolculuğa eklenmiş kişilerden yalnızca gerçekten onaylı izleyici olanların
 * (watchRelationships/{sahip}_{izleyici} belgesi olanların) güncel FCM jetonları.
 */
async function resolveRecipientTokens(input: {
  accessToken: string;
  journeyId: string;
  projectId: string;
  requesterUid: string;
}): Promise<Set<string>> {
  const journey = await fetchJourney(input.projectId, input.accessToken, input.journeyId);
  if (!journey) {
    throw new HttpError(404, 'Journey not found');
  }

  if (journey.userId !== input.requesterUid) {
    throw new HttpError(403, 'Journey does not belong to requester');
  }

  const watcherUids = await filterConfirmedWatchers(
    input.projectId,
    input.accessToken,
    journey.userId,
    journey.contactUids.slice(0, MAX_TOKENS_PER_REQUEST)
  );

  return fetchAllowedWatcherTokens(input.projectId, input.accessToken, watcherUids);
}

async function filterConfirmedWatchers(
  projectId: string,
  accessToken: string,
  ownerUid: string,
  contactUids: string[]
): Promise<string[]> {
  const checks = await Promise.all(
    contactUids.map(async (watcherUid) => {
      const response = await fetch(
        `${firestoreBaseUrl(projectId)}/watchRelationships/${encodeURIComponent(`${ownerUid}_${watcherUid}`)}`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (response.status === 404) return null;
      if (!response.ok) throw new HttpError(500, 'Failed to read watcher relationships');
      return watcherUid;
    })
  );
  return checks.filter((uid): uid is string => uid !== null);
}

async function fetchJourney(
  projectId: string,
  accessToken: string,
  journeyId: string
): Promise<{ userId: string; contactUids: string[] } | null> {
  const response = await fetch(
    `${firestoreBaseUrl(projectId)}/journeys/${encodeURIComponent(journeyId)}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (response.status === 404) return null;
  if (!response.ok) {
    throw new HttpError(500, 'Failed to read journey data');
  }

  const payload = await response.json() as { fields?: Record<string, unknown> };
  const fields = payload.fields ?? {};
  const userId = readStringField(fields.userId);
  const contactUids = readStringArrayField(fields.contactUids);

  if (!userId) {
    throw new HttpError(500, 'Journey record is missing userId');
  }

  return { userId, contactUids };
}

async function fetchAllowedWatcherTokens(
  projectId: string,
  accessToken: string,
  contactUids: string[]
): Promise<Set<string>> {
  if (contactUids.length === 0) return new Set<string>();

  const chunks = chunkArray(contactUids, 10);
  const tokens = new Set<string>();

  for (const chunk of chunks) {
    const response = await fetch(
      `${firestoreBaseUrl(projectId)}:runQuery`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'users' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'uid' },
                op: 'IN',
                value: {
                  arrayValue: {
                    values: chunk.map((uid) => ({ stringValue: uid })),
                  },
                },
              },
            },
          },
        }),
      }
    );

    if (!response.ok) {
      throw new HttpError(500, 'Failed to read watcher data');
    }

    const rows = await response.json() as Array<{ document?: { fields?: Record<string, unknown> } }>;
    for (const row of rows) {
      const fieldToken = readStringField(row.document?.fields?.fcmToken);
      if (fieldToken) tokens.add(fieldToken);
    }
  }

  return tokens;
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}
