export const PLATFORMS = [
  {
    id: 'nfx',
    name: 'Netflix',
    shortLabel: 'Netflix',
    jwShortName: 'nfx',
    jwPackageId: 8,
    tmdbProviderId: 8,
    color: '#E50914',
    textColor: '#FFFFFF',
    androidPackage: 'com.netflix.mediaclient',
    iosScheme: 'nflx://',
    webHome: 'https://www.netflix.com/in/',
    searchUrl: (q) => `https://www.netflix.com/search?q=${encodeURIComponent(q)}`
  },
  {
    id: 'prv',
    name: 'Prime Video',
    shortLabel: 'Prime Video',
    jwShortName: 'prv',
    jwPackageId: 119,
    tmdbProviderId: 119,
    color: '#00A8E1',
    textColor: '#05151E',
    androidPackage: 'com.amazon.avod.thirdpartyclient',
    iosScheme: 'aiv://',
    webHome: 'https://www.primevideo.com/',
    searchUrl: (q) => `https://www.primevideo.com/search/ref=atv_nb_sr?phrase=${encodeURIComponent(q)}`
  },
  {
    id: 'jhs',
    name: 'JioHotstar',
    shortLabel: 'JioHotstar',
    jwShortName: 'jhs',
    jwPackageId: 2336,
    tmdbProviderId: 2336,
    color: '#1F80E0',
    textColor: '#FFFFFF',
    androidPackage: 'in.startv.hotstar',
    iosScheme: 'hotstar://',
    webHome: 'https://www.hotstar.com/in/home',
    searchUrl: (q) => `https://www.hotstar.com/in/explore?search_query=${encodeURIComponent(q)}`
  },
  {
    id: 'aha',
    name: 'Aha',
    shortLabel: 'aha',
    jwShortName: 'aha',
    jwPackageId: 532,
    tmdbProviderId: 532,
    color: '#FF6600',
    textColor: '#FFFFFF',
    androidPackage: 'ahaflix.tv',
    iosScheme: 'aha://',
    webHome: 'https://www.aha.video/',
    searchUrl: (q) => `https://www.aha.video/search?q=${encodeURIComponent(q)}`
  },
  {
    id: 'zee',
    name: 'ZEE5',
    shortLabel: 'ZEE5',
    jwShortName: 'zee',
    jwPackageId: 232,
    tmdbProviderId: 232,
    color: '#D8D8E0',
    textColor: '#111114',
    androidPackage: 'com.graymatrix.did',
    iosScheme: 'zee5://',
    webHome: 'https://www.zee5.com/',
    searchUrl: (q) => `https://www.zee5.com/search?q=${encodeURIComponent(q)}`
  },
  {
    id: 'snl',
    name: 'SonyLIV',
    shortLabel: 'SonyLIV',
    jwShortName: 'snl',
    jwPackageId: 237,
    tmdbProviderId: 237,
    color: '#F27B21',
    textColor: '#111114',
    androidPackage: 'com.sonyliv',
    iosScheme: 'sonyliv://',
    webHome: 'https://www.sonyliv.com/',
    searchUrl: (q) => `https://www.sonyliv.com/search?q=${encodeURIComponent(q)}`
  },
  {
    id: 'etv',
    name: 'ETV Win',
    shortLabel: 'ETV Win',
    jwShortName: null,
    jwPackageId: null,
    tmdbProviderId: 2315,
    color: '#D62828',
    textColor: '#FFFFFF',
    androidPackage: 'com.etv.etvwin',
    iosScheme: 'etvwin://',
    webHome: 'https://www.etvwin.com/',
    searchUrl: (q) => `https://www.etvwin.com/search?q=${encodeURIComponent(q)}`
  },
  {
    id: 'snx',
    name: 'Sun NXT',
    shortLabel: 'Sun NXT',
    jwShortName: 'snx',
    jwPackageId: 309,
    tmdbProviderId: 309,
    color: '#F5A623',
    textColor: '#111114',
    androidPackage: 'com.suntv.sunnxt',
    iosScheme: 'sunnxt://',
    webHome: 'https://www.sunnxt.com/',
    searchUrl: (q) => `https://www.sunnxt.com/search?q=${encodeURIComponent(q)}`
  },
  {
    id: 'atp',
    name: 'Apple TV+',
    shortLabel: 'Apple TV+',
    jwShortName: 'atp',
    jwPackageId: 350,
    tmdbProviderId: 350,
    color: '#F5F5F7',
    textColor: '#111114',
    androidPackage: 'com.apple.atve.androidtv.appletv',
    iosScheme: 'videos://',
    webHome: 'https://tv.apple.com/in',
    searchUrl: (q) => `https://tv.apple.com/in/search?term=${encodeURIComponent(q)}`
  },
  {
    id: 'cru',
    name: 'Crunchyroll',
    shortLabel: 'Crunchyroll',
    jwShortName: 'cru',
    jwPackageId: 283,
    tmdbProviderId: 283,
    color: '#F47521',
    textColor: '#111114',
    androidPackage: 'com.crunchyroll.crunchyroid',
    iosScheme: 'crunchyroll://',
    webHome: 'https://www.crunchyroll.com/',
    searchUrl: (q) => `https://www.crunchyroll.com/search?q=${encodeURIComponent(q)}`
  }
];

export const PLATFORM_BY_ID = Object.fromEntries(PLATFORMS.map((p) => [p.id, p]));
export const JW_SHORT_NAMES = PLATFORMS.map((p) => p.jwShortName).filter(Boolean);
export const REGIONAL_JW_SHORT_NAMES = ['aha', 'snx', 'zee', 'snl', 'atp', 'cru'];

// Map extra JustWatch channel variants back to primary India OTT platform where appropriate
export const JW_ALIAS_MAP = {
  nfx: 'nfx',
  nfk: 'nfx',
  prv: 'prv',
  pva: 'prv',
  jhs: 'jhs',
  aha: 'aha',
  zee: 'zee',
  snl: 'snl',
  sol: 'snl',
  snx: 'snx',
  atp: 'atp',
  cru: 'cru',
  cra: 'cru'
};

/**
 * Builds exact web title URL plus native iOS URI scheme and Android Chrome Intent fallback.
 */
export function buildDirectLinks({ platformId, webUrl, deeplinkAndroid, deeplinkIos, title }) {
  const platform = PLATFORM_BY_ID[platformId];
  const exactWebUrl = normalizeWebUrl(webUrl, platform, title);

  let iosUri = deeplinkIos || null;
  let androidIntent = null;
  let appUri = null;

  try {
    const parsed = new URL(exactWebUrl);
    const hostAndPath = `${parsed.host}${parsed.pathname}${parsed.search}`;

    // Build platform-specific native scheme URI
    switch (platformId) {
      case 'nfx': {
        const match = exactWebUrl.match(/\/(?:title|watch)\/(\d+)/);
        appUri = match ? `nflx://www.netflix.com/title/${match[1]}` : `nflx://${hostAndPath}`;
        iosUri = appUri;
        break;
      }
      case 'prv': {
        const gtiMatch = exactWebUrl.match(/[?&]gti=([^&]+)/);
        const dpMatch = exactWebUrl.match(/\/(?:detail|dp)\/([A-Z0-9]+)/i);
        if (gtiMatch) {
          appUri = `aiv://aiv/view?gti=${gtiMatch[1]}`;
        } else if (dpMatch) {
          appUri = `aiv://aiv/view?gti=${dpMatch[1]}`;
        } else {
          appUri = `primevideo://${hostAndPath}`;
        }
        iosUri = iosUri && !iosUri.startsWith('http') ? iosUri : appUri;
        break;
      }
      case 'jhs': {
        appUri = `hotstar://${parsed.pathname.replace(/^\/+/, '')}${parsed.search}`;
        iosUri = iosUri && !iosUri.startsWith('http') ? iosUri : appUri;
        break;
      }
      case 'aha': {
        appUri = `aha://${parsed.pathname.replace(/^\/+/, '')}${parsed.search}`;
        iosUri = iosUri && !iosUri.startsWith('http') ? iosUri : appUri;
        break;
      }
      case 'zee': {
        appUri = `zee5://${parsed.pathname.replace(/^\/+/, '')}${parsed.search}`;
        iosUri = iosUri && !iosUri.startsWith('http') ? iosUri : appUri;
        break;
      }
      case 'snl': {
        appUri = `sonyliv://${parsed.pathname.replace(/^\/+/, '')}${parsed.search}`;
        iosUri = iosUri && !iosUri.startsWith('http') ? iosUri : appUri;
        break;
      }
      case 'etv': {
        appUri = `etvwin://${parsed.pathname.replace(/^\/+/, '')}${parsed.search}`;
        iosUri = appUri;
        break;
      }
      case 'snx': {
        appUri = `sunnxt://${parsed.pathname.replace(/^\/+/, '')}${parsed.search}`;
        iosUri = iosUri && !iosUri.startsWith('http') ? iosUri : appUri;
        break;
      }
      case 'atp': {
        appUri = `videos://${hostAndPath}`;
        iosUri = exactWebUrl; // Universal Link opens Apple TV app natively on iOS/macOS
        break;
      }
      case 'cru': {
        appUri = `crunchyroll://${parsed.pathname.replace(/^\/+/, '')}${parsed.search}`;
        iosUri = iosUri && !iosUri.startsWith('http') ? iosUri : appUri;
        break;
      }
      default: {
        appUri = exactWebUrl;
        iosUri = exactWebUrl;
      }
    }

    // Build Android Chrome Intent URL with automatic browser fallback to exact title URL
    if (platform?.androidPackage) {
      const targetUrl = deeplinkAndroid && /^https?:\/\//.test(deeplinkAndroid)
        ? new URL(deeplinkAndroid)
        : parsed;
      const intentTarget = `${targetUrl.host}${targetUrl.pathname}${targetUrl.search}`;
      androidIntent = `intent://${intentTarget}#Intent;scheme=https;package=${platform.androidPackage};S.browser_fallback_url=${encodeURIComponent(exactWebUrl)};end`;
    }
  } catch {
    appUri = platform?.iosScheme || exactWebUrl;
    iosUri = appUri;
  }

  return {
    webUrl: exactWebUrl,
    appUri: appUri || exactWebUrl,
    iosUri: iosUri || appUri || exactWebUrl,
    androidIntent: androidIntent || exactWebUrl,
    hasExactTitleUrl: Boolean(webUrl && /^https?:\/\//.test(webUrl))
  };
}

function normalizeWebUrl(rawUrl, platform, title) {
  if (rawUrl && /^https?:\/\//i.test(rawUrl)) {
    return rawUrl;
  }
  if (platform && title) {
    return platform.searchUrl(title);
  }
  return platform?.webHome || 'https://www.justwatch.com/in';
}
