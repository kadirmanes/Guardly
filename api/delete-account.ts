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
  verifyFirebaseIdToken,
} from './_lib/server.js';

/**
 * Uygulama içi hesap silme (Google Play şartı).
 *
 * İsteği yapan kullanıcının:
 *  - profilini (users/{uid}),
 *  - tüm yolculuklarını ve bunlara ait ses kayıtlarını (Storage: emergencies/{journeyId}/),
 *  - gönderdiği/aldığı izleme isteklerini ve izleme ilişkilerini,
 *  - Firebase Authentication hesabını
 * kalıcı olarak siler. Başkalarının yolculuklarındaki "izleyici" kaydı (contactUids) o
 * yolculukların sahibine ait veridir; dokunulmaz, ama ilişki silindiği için artık okunamaz.
 */

const allowRequest = createRateLimiter(60_000, 3);
const CONFIRM_TEXT = 'SIL';
const SCOPES = [
  'https://www.googleapis.com/auth/datastore',
  'https://www.googleapis.com/auth/devstorage.read_write',
  'https://www.googleapis.com/auth/identitytoolkit',
  'https://www.googleapis.com/auth/firebase',
].join(' ');

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (handleCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const idToken = readBearerToken(req);
  if (!idToken) return res.status(401).json({ error: 'Missing bearer token' });

  const confirm = (req.body as { confirm?: unknown } | undefined)?.confirm;
  if (confirm !== CONFIRM_TEXT) return res.status(400).json({ error: 'Confirmation required' });

  const config = loadServiceAccount();
  if ('error' in config) return res.status(500).json({ error: config.error });
  const { serviceAccount, projectId, webApiKey } = config;

  try {
    const uid = await verifyFirebaseIdToken(idToken, webApiKey);
    if (!uid) return res.status(401).json({ error: 'Unauthorized token' });
    if (!allowRequest(`${uid}:${getClientIp(req)}`)) return res.status(429).json({ error: 'Too many requests' });

    const accessToken = await getAccessToken(serviceAccount, SCOPES);
    const ctx = { projectId, accessToken };
    const bucket = (process.env.FIREBASE_STORAGE_BUCKET || process.env.VITE_FIREBASE_STORAGE_BUCKET || '').trim();

    const journeyNames = await queryDocNames(ctx, 'journeys', 'userId', uid);
    if (bucket) {
      for (const name of journeyNames) {
        await deleteStoragePrefix(accessToken, bucket, `emergencies/${lastSegment(name)}/`);
      }
    }

    const toDelete = [
      ...journeyNames,
      ...(await queryDocNames(ctx, 'watchRequests', 'fromUserId', uid)),
      ...(await queryDocNames(ctx, 'watchRequests', 'toUserId', uid)),
      ...(await queryDocNames(ctx, 'watchRelationships', 'protectedUserId', uid)),
      ...(await queryDocNames(ctx, 'watchRelationships', 'watcherUserId', uid)),
      `projects/${projectId}/databases/(default)/documents/users/${uid}`,
    ];
    await batchDelete(ctx, [...new Set(toDelete)]);

    await deleteAuthUser(accessToken, projectId, uid);

    return res.status(200).json({ deleted: true, documents: toDelete.length });
  } catch (error) {
    if (error instanceof HttpError) return res.status(error.statusCode).json({ error: error.message });
    console.error('[delete-account] failed', error);
    return res.status(500).json({ error: 'Account deletion failed' });
  }
}

type Ctx = { projectId: string; accessToken: string };

const lastSegment = (name: string) => name.substring(name.lastIndexOf('/') + 1);

async function queryDocNames(ctx: Ctx, collectionId: string, field: string, value: string): Promise<string[]> {
  const response = await fetch(`${firestoreBaseUrl(ctx.projectId)}:runQuery`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ctx.accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId }],
        where: { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: { stringValue: value } } },
        select: { fields: [{ fieldPath: '__name__' }] },
      },
    }),
  });
  if (!response.ok) throw new HttpError(500, `Failed to query ${collectionId}`);
  const rows = (await response.json()) as Array<{ document?: { name?: string } }>;
  return rows.map((r) => r.document?.name).filter((n): n is string => Boolean(n));
}

async function batchDelete(ctx: Ctx, names: string[]): Promise<void> {
  for (let i = 0; i < names.length; i += 400) {
    const response = await fetch(`${firestoreBaseUrl(ctx.projectId)}:commit`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ctx.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ writes: names.slice(i, i + 400).map((name) => ({ delete: name })) }),
    });
    if (!response.ok) throw new HttpError(500, 'Failed to delete documents');
  }
}

async function deleteStoragePrefix(accessToken: string, bucket: string, prefix: string): Promise<void> {
  const list = await fetch(
    `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o?prefix=${encodeURIComponent(prefix)}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!list.ok) throw new HttpError(500, 'Failed to list stored files');
  const items = ((await list.json()) as { items?: Array<{ name?: unknown }> }).items ?? [];
  for (const item of items) {
    const name = typeof item.name === 'string' ? item.name : null;
    if (!name) continue;
    const del = await fetch(
      `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(name)}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!del.ok && del.status !== 404) throw new HttpError(500, 'Failed to delete stored file');
  }
}

async function deleteAuthUser(accessToken: string, projectId: string, uid: string): Promise<void> {
  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/accounts:delete`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ localId: uid }),
    }
  );
  if (!response.ok) throw new HttpError(500, 'Failed to delete auth account');
}
