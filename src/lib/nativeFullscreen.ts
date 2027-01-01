import { registerPlugin } from '@capacitor/core';
import { isNativeAndroid } from './nativeNotifications';

interface NativeFullscreenPlugin {
  setFullscreen(options: { enabled: boolean }): Promise<{ isFullscreen: boolean }>;
  setAutoFullscreen(options: { enabled: boolean }): Promise<{ autoFullscreen: boolean; isFullscreen: boolean }>;
  toggleFullscreen(): Promise<{ isFullscreen: boolean }>;
  getState(): Promise<{ autoFullscreen: boolean; isFullscreen: boolean }>;
}

const NativeFullscreen = registerPlugin<NativeFullscreenPlugin>('NativeFullscreen');

export function isNativeAndroidFullscreenAvailable(): boolean {
  return isNativeAndroid();
}

export async function applyNativeFullscreen(enabled: boolean): Promise<boolean | null> {
  if (!isNativeAndroid()) return null;
  try {
    const res = await NativeFullscreen.setFullscreen({ enabled });
    return res.isFullscreen;
  } catch {
    return null;
  }
}

export async function setNativeAutoFullscreen(enabled: boolean): Promise<boolean | null> {
  if (!isNativeAndroid()) return null;
  try {
    const res = await NativeFullscreen.setAutoFullscreen({ enabled });
    return res.isFullscreen;
  } catch {
    return null;
  }
}

export async function toggleNativeFullscreen(): Promise<boolean | null> {
  if (!isNativeAndroid()) return null;
  try {
    const res = await NativeFullscreen.toggleFullscreen();
    return res.isFullscreen;
  } catch {
    return null;
  }
}

export async function getNativeFullscreenState(): Promise<{ autoFullscreen: boolean; isFullscreen: boolean } | null> {
  if (!isNativeAndroid()) return null;
  try {
    return await NativeFullscreen.getState();
  } catch {
    return null;
  }
}
