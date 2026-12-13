import { useState, useEffect, useCallback, useRef } from 'react';
import type { PluginListenerHandle } from '@capacitor/core';
import { Guardian, hasNativeGuardian } from '../native/guardian';

interface Location {
  latitude: number;
  longitude: number;
  accuracy: number;
  timestamp: number;
}

/**
 * Yolculuk boyunca konumu takip eder.
 *
 * Android'de yerel koruma hizmetini (ön plan hizmeti) başlatır; böylece uygulama arka
 * plana geçtiğinde ya da ekran kapandığında da konum gelmeye devam eder. Aynı hizmet
 * düşme algılamayı da yürütür (bkz. useFallDetection).
 * Web'de tarayıcının watchPosition API'si kullanılır.
 */
export function useGeolocation() {
  const [location, setLocation] = useState<Location | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isTracking, setIsTracking] = useState(false);
  const watchIdRef = useRef<number | null>(null);
  const nativeListenerRef = useRef<PluginListenerHandle | null>(null);

  const startTracking = useCallback(async () => {
    setIsTracking(true);
    setError(null);

    if (hasNativeGuardian()) {
      try {
        const perms = await Guardian.requestPermissions({ permissions: ['location', 'notifications', 'microphone'] });
        if (perms.location !== 'granted') {
          setError('Konum izni verilmedi. Ayarlar > Uygulamalar > Guardly > İzinler bölümünden konuma izin verin.');
          setIsTracking(false);
          return;
        }
        nativeListenerRef.current?.remove();
        nativeListenerRef.current = await Guardian.addListener('location', (pos) => {
          setLocation({
            latitude: pos.latitude,
            longitude: pos.longitude,
            accuracy: pos.accuracy,
            timestamp: pos.timestamp,
          });
        });
        await Guardian.start({
          title: 'Guardly seni koruyor',
          text: 'Yolculuğun takip ediliyor. Bitirmek için uygulamayı aç.',
        });
      } catch (e: any) {
        setError(e?.message ?? 'Konum takibi başlatılamadı');
        setIsTracking(false);
      }
      return;
    }

    if (!navigator.geolocation) {
      setError('Tarayıcınız konum servisini desteklemiyor');
      setIsTracking(false);
      return;
    }
    watchIdRef.current = navigator.geolocation.watchPosition(
      (position) => {
        setLocation({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
          timestamp: position.timestamp,
        });
      },
      (err) => {
        setError(err.message);
        setIsTracking(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }, []);

  const stopTracking = useCallback(async () => {
    if (nativeListenerRef.current) {
      await nativeListenerRef.current.remove();
      nativeListenerRef.current = null;
    }
    if (hasNativeGuardian()) {
      await Guardian.stop().catch(() => {});
    }
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setIsTracking(false);
  }, []);

  useEffect(() => {
    return () => {
      stopTracking();
    };
  }, [stopTracking]);

  return { location, error, isTracking, startTracking, stopTracking };
}
