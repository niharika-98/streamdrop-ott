export const CLIENT_PLATFORMS = [
  { id: 'nfx', name: 'Netflix', shortLabel: 'Netflix', color: '#E50914', textColor: '#FFFFFF', webHome: 'https://www.netflix.com/in/' },
  { id: 'prv', name: 'Prime Video', shortLabel: 'Prime Video', color: '#00A8E1', textColor: '#05151E', webHome: 'https://www.primevideo.com/' },
  { id: 'jhs', name: 'JioHotstar', shortLabel: 'JioHotstar', color: '#1F80E0', textColor: '#FFFFFF', webHome: 'https://www.hotstar.com/in/home' },
  { id: 'aha', name: 'Aha', shortLabel: 'aha', color: '#FF6600', textColor: '#FFFFFF', webHome: 'https://www.aha.video/' },
  { id: 'zee', name: 'ZEE5', shortLabel: 'ZEE5', color: '#D8D8E0', textColor: '#111114', webHome: 'https://www.zee5.com/' },
  { id: 'snl', name: 'SonyLIV', shortLabel: 'SonyLIV', color: '#F27B21', textColor: '#111114', webHome: 'https://www.sonyliv.com/' },
  { id: 'etv', name: 'ETV Win', shortLabel: 'ETV Win', color: '#D62828', textColor: '#FFFFFF', webHome: 'https://www.etvwin.com/' },
  { id: 'snx', name: 'Sun NXT', shortLabel: 'Sun NXT', color: '#F5A623', textColor: '#111114', webHome: 'https://www.sunnxt.com/' },
  { id: 'atp', name: 'Apple TV+', shortLabel: 'Apple TV+', color: '#F5F5F7', textColor: '#111114', webHome: 'https://tv.apple.com/in' },
  { id: 'cru', name: 'Crunchyroll', shortLabel: 'Crunchyroll', color: '#F47521', textColor: '#111114', webHome: 'https://www.crunchyroll.com/' }
];

export const CLIENT_PLATFORM_MAP = Object.fromEntries(CLIENT_PLATFORMS.map((p) => [p.id, p]));

export const CLIENT_GENRES = [
  { id: 'anime', label: 'Anime' },
  { id: 'romcom', label: 'Rom-Com' },
  { id: 'action', label: 'Action' },
  { id: 'thriller', label: 'Thriller' },
  { id: 'comedy', label: 'Comedy' },
  { id: 'romance', label: 'Romance' },
  { id: 'drama', label: 'Drama' },
  { id: 'scifi', label: 'Sci-Fi' },
  { id: 'fantasy', label: 'Fantasy' },
  { id: 'crime', label: 'Crime' },
  { id: 'horror', label: 'Horror' },
  { id: 'animation', label: 'Animation' },
  { id: 'family', label: 'Family' },
  { id: 'documentary', label: 'Documentary' },
  { id: 'reality', label: 'Reality' },
  { id: 'sports', label: 'Sports & Music' }
];

export const CLIENT_GENRE_MAP = Object.fromEntries(CLIENT_GENRES.map((g) => [g.id, g]));

export const LANGUAGE_LABELS = {
  te: 'Telugu',
  en: 'English',
  hi: 'Hindi'
};

function detectOS() {
  const ua = navigator.userAgent || '';
  if (/android/i.test(ua)) return 'android';
  if (/iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) {
    return 'ios';
  }
  return 'desktop';
}

const ALLOWED_APP_SCHEMES = /^(?:https|nflx|aiv|primevideo|hotstar|aha|zee5|sonyliv|etvwin|sunnxt|videos|crunchyroll|intent):\/\//i;

function isSafeHttpsUrl(url) {
  if (typeof url !== 'string') return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isSafeAppTarget(url) {
  return typeof url === 'string' && ALLOWED_APP_SCHEMES.test(url);
}

/**
 * Launches either the native OTT app URI (with automatic exact web URL fallback)
 * when Direct App Launch is ON, or opens the exact OTT title web URL when OFF.
 */
export function launchOttOffer(offer, title, directAppEnabled, notify) {
  if (!offer) return;
  const fallbackHome = CLIENT_PLATFORM_MAP[offer.platformId]?.webHome || '';
  const webUrl = isSafeHttpsUrl(offer.webUrl) ? offer.webUrl : fallbackHome;
  if (!isSafeHttpsUrl(webUrl)) return;

  const platformName = offer.platformName || offer.shortLabel || 'OTT';

  if (!directAppEnabled) {
    window.open(webUrl, '_blank', 'noopener,noreferrer');
    return;
  }

  const os = detectOS();

  if (os === 'android' && typeof offer.androidIntent === 'string' && offer.androidIntent.startsWith('intent://')) {
    notify?.(`Opening ${platformName} app for "${title}"…`);
    window.location.href = offer.androidIntent;
    return;
  }

  if (os === 'ios' && isSafeAppTarget(offer.iosUri)) {
    if (offer.iosUri.startsWith('https://')) {
      window.open(offer.iosUri, '_blank', 'noopener,noreferrer');
      return;
    }
    notify?.(`Launching ${platformName} app…`);
    let fellBack = false;
    const started = Date.now();
    const timer = setTimeout(() => {
      if (!fellBack && document.visibilityState === 'visible' && Date.now() - started < 2400) {
        fellBack = true;
        window.open(webUrl, '_blank', 'noopener,noreferrer');
      }
    }, 1350);

    const onVisChange = () => {
      if (document.visibilityState === 'hidden') {
        fellBack = true;
        clearTimeout(timer);
        document.removeEventListener('visibilitychange', onVisChange);
      }
    };
    document.addEventListener('visibilitychange', onVisChange);
    window.location.href = offer.iosUri;
    return;
  }

  window.open(webUrl, '_blank', 'noopener,noreferrer');
  notify?.(`Opened ${platformName} (Direct App launches native app on mobile)`);
}

export function triggerNativeAppUri(offer, notify) {
  if (!offer) return;
  const target = [offer.appUri, offer.iosUri, offer.webUrl].find(isSafeAppTarget);
  if (!target) return;
  notify?.(`Launching ${offer.shortLabel || 'OTT'} app…`);
  window.location.href = target;
}
