import type { VercelRequest, VercelResponse } from '@vercel/node';

// Mobil (Capacitor) uygulamanın WebView origin'leri. Android'de varsayılan
// https://localhost, iOS'ta capacitor://localhost. Ek origin'ler için
// ALLOWED_ORIGINS ortam değişkenine virgülle ayrılmış liste verilebilir.
const DEFAULT_ALLOWED_ORIGINS = [
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
];

function allowedOrigins(): Set<string> {
  const extra = (process.env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  return new Set([...DEFAULT_ALLOWED_ORIGINS, ...extra]);
}

/**
 * CORS başlıklarını ayarlar. OPTIONS (preflight) isteğini yanıtladıysa true döner;
 * bu durumda handler hemen çıkmalıdır.
 */
export function handleCors(req: VercelRequest, res: VercelResponse): boolean {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && allowedOrigins().has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Max-Age', '600');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return true;
  }
  return false;
}

export function createRateLimiter(windowMs: number, maxRequests: number) {
  const buckets = new Map<string, number[]>();
  return (key: string): boolean => {
    const now = Date.now();
    const active = (buckets.get(key) ?? []).filter((timestamp) => now - timestamp < windowMs);
    if (active.length >= maxRequests) {
      buckets.set(key, active);
      return false;
    }
    active.push(now);
    buckets.set(key, active);
    return true;
  };
}

export function readBearerToken(req: VercelRequest): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  return token || null;
}

export function loadServiceAccount():
  | { ok: true; serviceAccount: Record<string, string>; projectId: string; webApiKey: string }
  | { ok: false; error: string } {
  const serviceAccountStr = process.env.FIREBASE_SERVICE_ACCOUNT;
  const webApiKey = process.env.FIREBASE_WEB_API_KEY;
  if (!serviceAccountStr || !webApiKey) {
    return { ok: false, error: 'Server auth configuration missing' };
  }
  let serviceAccount: Record<string, string>;
  try {
    serviceAccount = JSON.parse(serviceAccountStr) as Record<string, string>;
  } catch {
    return { ok: false, error: 'Invalid Firebase service account JSON' };
  }
  if (!serviceAccount.project_id) {
    return { ok: false, error: 'Service account project_id missing' };
  }
  return { ok: true, serviceAccount, projectId: serviceAccount.project_id, webApiKey };
}

export function firestoreBaseUrl(projectId: string): string {
  return `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
}

export class HttpError extends Error {
  statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function getClientIp(req: VercelRequest): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress ?? 'unknown';
}

export async function verifyFirebaseIdToken(idToken: string, apiKey: string): Promise<string | null> {
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
  });

  if (!response.ok) return null;

  const payload = await response.json() as {
    users?: Array<{ localId?: string }>;
  };
  const localId = payload.users?.[0]?.localId;
  return typeof localId === 'string' && localId.length > 0 ? localId : null;
}

export function readStringField(fieldValue: unknown): string | null {
  if (!fieldValue || typeof fieldValue !== 'object') return null;
  const maybe = fieldValue as { stringValue?: unknown };
  return typeof maybe.stringValue === 'string' ? maybe.stringValue : null;
}

export function readStringArrayField(fieldValue: unknown): string[] {
  if (!fieldValue || typeof fieldValue !== 'object') return [];
  const maybe = fieldValue as { arrayValue?: { values?: unknown[] } };
  const values = maybe.arrayValue?.values ?? [];
  return values
    .map((value) => readStringField(value))
    .filter((value): value is string => Boolean(value));
}

const DEFAULT_SCOPES =
  'https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/datastore';

export async function getAccessToken(
  serviceAccount: Record<string, string>,
  scope: string = DEFAULT_SCOPES
): Promise<string> {
  const header = toBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const payload = toBase64Url(JSON.stringify({
    iss: serviceAccount.client_email,
    scope,
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }));

  const { createSign } = await import('crypto');
  const sign = createSign('RSA-SHA256');
  sign.update(`${header}.${payload}`);
  const signature = sign
    .sign(serviceAccount.private_key, 'base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '');

  const jwt = `${header}.${payload}.${signature}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });

  if (!tokenRes.ok) {
    throw new HttpError(500, 'Failed to obtain Google access token');
  }

  const tokenData = await tokenRes.json() as { access_token?: string };
  if (!tokenData.access_token) {
    throw new HttpError(500, 'Google access token missing in response');
  }

  return tokenData.access_token;
}

function toBase64Url(value: string): string {
  return Buffer.from(value)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}
