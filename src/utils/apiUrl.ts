import { Capacitor } from '@capacitor/core';

const DEFAULT_PRODUCTION_URL = 'https://life-organizer-inky.vercel.app';

function readEnvOrigin(): string {
  try {
    const env = (import.meta as any).env || {};
    const value = env.VITE_APP_URL || env.VITE_API_URL || '';
    return String(value).trim().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function isNativeApp(): boolean {
  try {
    return typeof window !== 'undefined' && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/**
 * Returns the backend origin. On the web the app uses same-origin relative
 * URLs. In the Android APK the bundled WebView has no backend, so requests
 * go to the deployed site (or VITE_APP_URL when provided at build time).
 */
export function getApiOrigin(): string {
  const envOrigin = readEnvOrigin();
  if (envOrigin) return envOrigin;
  if (isNativeApp()) return DEFAULT_PRODUCTION_URL;
  return '';
}

export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${getApiOrigin()}${normalized}`;
}

export function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  return fetch(apiUrl(input), init);
}
