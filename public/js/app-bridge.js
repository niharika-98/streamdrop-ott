/**
 * Runtime environment detection for installed PWA & mobile web shells.
 * All API calls are locked to same-origin paths for security.
 */
export function getAppEnvironment() {
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    window.navigator.standalone === true;

  const ua = navigator.userAgent || '';
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /android/i.test(ua);

  return {
    isStandalone,
    isIOS,
    isAndroid,
    isMobile: isIOS || isAndroid
  };
}

export function apiUrl(path) {
  return String(path || '').startsWith('/') ? path : `/${path}`;
}
