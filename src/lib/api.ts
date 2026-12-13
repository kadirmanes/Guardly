import { Capacitor } from '@capacitor/core';

// Mobil uygulamada (Capacitor) sayfa https://localhost'tan sunulur; göreli
// '/api/...' istekleri telefondaki yerel sunucuya gider ve Vercel'e hiç ulaşmaz.
// Bu yüzden API istekleri her zaman VITE_API_BASE_URL ile mutlak adrese gider.
// Web'de değişken boşsa aynı origin kullanılır.
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '');

if (!API_BASE_URL && Capacitor.isNativePlatform()) {
  console.error(
    '[api] VITE_API_BASE_URL tanımlı değil. Mobil derlemede acil bildirimler gönderilemez; ' +
    '.env dosyasına Vercel adresini ekleyip yeniden derleyin.'
  );
}

export const apiUrl = (path: string): string => {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
};

export const postApi = async <T = unknown>(path: string, idToken: string, body: unknown): Promise<T> => {
  const response = await fetch(apiUrl(path), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`[api] ${path} failed with status ${response.status}`);
  }
  return response.json() as Promise<T>;
};
