import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { auth } from './config';

/**
 * Yolculuk sırasındaki kritik yazmalar (konum, durum) için Firestore REST yazıcısı.
 *
 * Android'de uygulama birkaç dakikadan uzun süre arka planda kalınca WebView'in kendi ağ
 * istekleri kısıtlanabiliyor. Bu yüzden mobilde bu yazmalar yerel HTTP (CapacitorHttp)
 * üzerinden, kullanıcının kimlik jetonuyla doğrudan Firestore REST API'sine gider.
 * Firestore güvenlik kuralları aynen uygulanır.
 */

const PROJECT_ID = import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined;

type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { timestampValue: string }
  | { mapValue: { fields: Record<string, FirestoreValue> } }
  | { arrayValue: { values: FirestoreValue[] } };

export const toFirestoreValue = (value: unknown): FirestoreValue => {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (typeof value === 'string') return { stringValue: value };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(toFirestoreValue) } };
  if (typeof value === 'object') {
    return { mapValue: { fields: toFirestoreFields(value as Record<string, unknown>) } };
  }
  throw new Error(`Unsupported Firestore value: ${typeof value}`);
};

export const toFirestoreFields = (data: Record<string, unknown>): Record<string, FirestoreValue> =>
  Object.fromEntries(
    Object.entries(data)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [k, toFirestoreValue(v)])
  );

/** Üst düzey alan adlarından (ve iç içe map'lerden) updateMask yollarını üretir. */
export const fieldPaths = (data: Record<string, unknown>, prefix = ''): string[] =>
  Object.entries(data)
    .filter(([, v]) => v !== undefined)
    .flatMap(([k, v]) =>
      v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)
        ? fieldPaths(v as Record<string, unknown>, `${prefix}${k}.`)
        : [`${prefix}${k}`]
    );

export interface CommitUpdateInput {
  collection: string;
  docId: string;
  data: Record<string, unknown>;
  /** Sunucu saatine ayarlanacak alan yolları (ör. 'location.updatedAt'). */
  serverTimestampPaths?: string[];
}

export const buildCommitBody = (projectId: string, input: CommitUpdateInput) => {
  const name = `projects/${projectId}/databases/(default)/documents/${input.collection}/${input.docId}`;
  return {
    writes: [
      {
        update: { name, fields: toFirestoreFields(input.data) },
        updateMask: { fieldPaths: fieldPaths(input.data) },
        currentDocument: { exists: true },
        updateTransforms: (input.serverTimestampPaths ?? []).map((fieldPath) => ({
          fieldPath,
          setToServerValue: 'REQUEST_TIME',
        })),
      },
    ],
  };
};

/** Mobilde yerel HTTP ile REST yazması yapılmalı mı? */
export const shouldUseNativeWrites = (): boolean => Capacitor.isNativePlatform() && Boolean(PROJECT_ID);

export const commitUpdate = async (input: CommitUpdateInput): Promise<void> => {
  const user = auth.currentUser;
  if (!user || !PROJECT_ID) throw new Error('[rest] Oturum yok ya da proje kimliği tanımlı değil');
  const idToken = await user.getIdToken();
  const response = await CapacitorHttp.post({
    url: `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents:commit`,
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    data: buildCommitBody(PROJECT_ID, input),
  });
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`[rest] Firestore commit failed: ${response.status}`);
  }
};
