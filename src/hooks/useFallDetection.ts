import { useState, useEffect, useCallback, useRef } from 'react';
import type { PluginListenerHandle } from '@capacitor/core';
import { Guardian, hasNativeGuardian } from '../native/guardian';
import { createFallDetector } from '../lib/fallDetection';

/**
 * Düşme algılama.
 *
 * Android'de algılama yerel koruma hizmetinde yapılır (ekran kapalıyken de çalışır);
 * hizmet useGeolocation tarafından başlatılır, burada yalnızca "fall" olayı dinlenir.
 * Web'de tarayıcının devicemotion olayı kullanılır (yalnızca sayfa açıkken çalışır).
 */
export function useFallDetection(onFallDetected: () => void) {
  const native = hasNativeGuardian();
  const [isSupported, setIsSupported] = useState(native);
  const [isListening, setIsListening] = useState(false);
  const [permissionGranted, setPermissionGranted] = useState<boolean | null>(native ? true : null);

  const onFallRef = useRef(onFallDetected);
  useEffect(() => { onFallRef.current = onFallDetected; }, [onFallDetected]);

  const detectorRef = useRef(createFallDetector());
  const nativeListenerRef = useRef<PluginListenerHandle | null>(null);

  useEffect(() => {
    if (!native && typeof window !== 'undefined' && window.DeviceMotionEvent) {
      setIsSupported(true);
    }
  }, [native]);

  const requestPermission = useCallback(async () => {
    if (native) return true;
    if (typeof (DeviceMotionEvent as any)?.requestPermission === 'function') {
      try {
        const permissionState = await (DeviceMotionEvent as any).requestPermission();
        const granted = permissionState === 'granted';
        setPermissionGranted(granted);
        return granted;
      } catch (error) {
        console.error('Error requesting device motion permission:', error);
        setPermissionGranted(false);
        return false;
      }
    }
    setPermissionGranted(true);
    return true;
  }, [native]);

  const handleMotion = useCallback((event: DeviceMotionEvent) => {
    const a = event.accelerationIncludingGravity;
    if (!a || a.x === null || a.y === null || a.z === null) return;
    if (detectorRef.current.onSample(a.x, a.y, a.z, Date.now()) > 0) {
      onFallRef.current();
    }
  }, []);

  const startListening = useCallback(async () => {
    if (native) {
      nativeListenerRef.current?.remove();
      nativeListenerRef.current = await Guardian.addListener('fall', () => onFallRef.current());
      setIsListening(true);
      return;
    }
    if (!isSupported) return;

    let hasPermission = permissionGranted;
    if (hasPermission === null) {
      hasPermission = await requestPermission();
    }
    if (hasPermission) {
      detectorRef.current.reset();
      window.addEventListener('devicemotion', handleMotion);
      setIsListening(true);
    }
  }, [native, isSupported, permissionGranted, requestPermission, handleMotion]);

  const stopListening = useCallback(() => {
    if (nativeListenerRef.current) {
      nativeListenerRef.current.remove();
      nativeListenerRef.current = null;
    }
    window.removeEventListener('devicemotion', handleMotion);
    setIsListening(false);
  }, [handleMotion]);

  useEffect(() => {
    return () => {
      stopListening();
    };
  }, [stopListening]);

  return {
    isSupported,
    isListening,
    permissionGranted,
    requestPermission,
    startListening,
    stopListening,
  };
}
