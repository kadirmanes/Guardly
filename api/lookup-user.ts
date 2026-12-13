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
  readStringField,
  verifyFirebaseIdToken,
} from './_lib/server.js';

// Kullanıcılar artık başka kullanıcıların profil belgelerini (e-posta, telefon,
// FCM token) Firestore'dan doğrudan okuyamıyor. Arkadaş eklemek için tam e-posta
// eşleşmesiyle arama bu uç noktadan yapılır ve yalnızca uid + görünen ad döner.
const allowRequest = createRateLimiter(60_000, 20);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (handleCors(req, res)) return;

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const idToken = readBearerToken(req);
  if (!idToken) {
    return res.status(401).json({ error: 'Missing bearer token' });
  }

  const rawEmail = (req.body as { email?: unknown } | undefined)?.email;
  const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
  if (!email || email.length > 254 || !EMAIL_PATTERN.test(email)) {
    return res.status(400).json({ error: 'Invalid email' });
  }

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

    if (!allowRequest(`${uid}:${getClientIp(req)}`)) {
      return res.status(429).json({ error: 'Too many requests' });
    }

    const accessToken = await getAccessToken(serviceAccount);
    const response = await fetch(`${firestoreBaseUrl(projectId)}:runQuery`, {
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
              field: { fieldPath: 'email' },
              op: 'EQUAL',
              value: { stringValue: email },
            },
          },
          limit: 1,
        },
      }),
    });

    if (!response.ok) {
      throw new HttpError(500, 'Failed to read user data');
    }

    const rows = await response.json() as Array<{ document?: { fields?: Record<string, unknown> } }>;
    const fields = rows.find((row) => row.document)?.document?.fields;
    const foundUid = readStringField(fields?.uid);
    if (!fields || !foundUid || foundUid === uid) {
      return res.status(200).json({ user: null });
    }

    return res.status(200).json({
      user: {
        uid: foundUid,
        displayName: readStringField(fields.displayName) ?? email.split('@')[0],
      },
    });
  } catch (error) {
    if (error instanceof HttpError) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    console.error('[lookup-user] error:', error);
    return res.status(500).json({ error: 'Lookup failed' });
  }
}
