import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

/**
 * Yerel "Guardian" eklentisi (android/app/src/main/java/com/manestudio/guardly/GuardianPlugin.java).
 *
 * Yolculuk boyunca bir ön plan hizmeti çalıştırır; uygulama arka plana geçse veya ekran
 * kapansa bile konum ve düşme algılama sürer. Web'de bu eklenti yoktur; orada tarayıcı
 * API'leri (watchPosition, devicemotion) kullanılır.
 */

export interface GuardianLocation {
  latitude: number;
  longitude: number;
  accuracy: number;
  timestamp: number;
}

export interface GuardianFall {
  magnitude: number;
  timestamp: number;
}

export type GuardianPermissionState = 'granted' | 'denied' | 'prompt' | 'prompt-with-rationale';

export interface GuardianPermissionStatus {
  location: GuardianPermissionState;
  microphone: GuardianPermissionState;
  notifications: GuardianPermissionState;
}

export interface GuardianPlugin {
  start(options: { title?: string; text?: string }): Promise<void>;
  stop(): Promise<void>;
  isRunning(): Promise<{ running: boolean }>;
  checkPermissions(): Promise<GuardianPermissionStatus>;
  requestPermissions(options?: {
    permissions?: Array<keyof GuardianPermissionStatus>;
  }): Promise<GuardianPermissionStatus>;
  addListener(event: 'location', cb: (loc: GuardianLocation) => void): Promise<PluginListenerHandle>;
  addListener(event: 'fall', cb: (fall: GuardianFall) => void): Promise<PluginListenerHandle>;
}

export const Guardian = registerPlugin<GuardianPlugin>('Guardian');

/** Yerel koruma hizmeti bu platformda var mı? (Şimdilik yalnızca Android.) */
export const hasNativeGuardian = (): boolean =>
  Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('Guardian');
