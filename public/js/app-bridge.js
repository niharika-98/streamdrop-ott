const API_BASE_KEY = 'streamdrop_api_base_v1';

/**
 * Runtime App Bridge for Standalone PWA & Capacitor Native Android/iOS shells.
 */
export function getAppEnvironment() {
  const isCapacitor = Boolean(window.Capacitor?.isNativePlatform?.());
  const isStandalone =
    isCapacitor ||
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    window.navigator.standalone === true;

  const ua = navigator.userAgent || '';
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /android/i.test(ua);

  return {
    isCapacitor,
    isStandalone,
    isIOS,
    isAndroid,
    isMobile: isIOS || isAndroid
  };
}

export function getSavedApiBase() {
  const fromWindow = typeof window.STREAMDROP_API_BASE === 'string' ? window.STREAMDROP_API_BASE.trim() : '';
  const fromStorage = (localStorage.getItem(API_BASE_KEY) || '').trim();
  const raw = fromStorage || fromWindow;
  return raw ? raw.replace(/\/+$/, '') : '';
}

export function setSavedApiBase(url) {
  const clean = (url || '').trim().replace(/\/+$/, '');
  if (!clean) {
    localStorage.removeItem(API_BASE_KEY);
  } else {
    localStorage.setItem(API_BASE_KEY, clean);
  }
  return clean;
}

/**
 * Resolves relative `/api/...` paths to either same-origin (web/PWA)
 * or a configured live StreamDrop backend URL (when running inside a bundled Capacitor APK/IPA).
 */
export function apiUrl(path) {
  const base = getSavedApiBase();
  return base ? `${base}${path}` : path;
}
