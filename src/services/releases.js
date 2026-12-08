import { PLATFORMS } from '../config/platforms.js';
import { buildISTDropMeta, formatISTNow, getISTDateString } from '../utils/ist.js';
import { fetchJustWatchDailyReleases } from './justwatch.js';
import { enrichWithTmdb } from './tmdb.js';

const TARGET_LANGUAGES = ['te', 'en', 'hi'];
const ENGLISH_COUNTRIES = new Set(['US', 'GB', 'UK', 'AU', 'CA', 'NZ', 'IE']);

const NON_TARGET_SCRIPTS = [
  /[\u0B80-\u0BFF]/, // Tamil
  /[\u0D00-\u0D7F]/, // Malayalam
  /[\u0C80-\u0CFF]/, // Kannada
  /[\u0980-\u09FF]/, // Bengali
  /[\u0A80-\u0AFF]/, // Gujarati
  /[\u0A00-\u0A7F]/, // Gurmukhi (Punjabi)
  /[\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/ // CJK / Korean
];

const TELUGU_SCRIPT = /[\u0C00-\u0C7F]/;
const DEVANAGARI_SCRIPT = /[\u0900-\u097F]/;

const NON_TARGET_TITLE_CUES = /\((tamil|malayalam|kannada|bengali|marathi|punjabi|gujarati|odia)\)/i;
const TELUGU_TITLE_CUES = /\((telugu)\)|\b(telugu|tollywood|etv|jabardasth|rudravanam|sankranthi|brahmotsavam)\b/i;
const HINDI_TITLE_CUES = /\((hindi)\)|\b(kapil|panchayat|mirzapur|pati patni|bareilly|saathi|ishq|pyaar|dil|duniya|zindagi|raaz|khiladi|mahabharat|ramayan|bigg boss hindi|criminal justice|gullak|kota factory|family man)\b/i;

export const LANGUAGE_META = {
  te: { code: 'te', name: 'Telugu', short: 'TE' },
  en: { code: 'en', name: 'English', short: 'EN' },
  hi: { code: 'hi', name: 'Hindi', short: 'HI' }
};

/**
 * Classifies each drop into Telugu (te), English (en), and/or Hindi (hi)
 * using Unicode script, JustWatch audio tracks, TMDB original_language,
 * platform affinity, and production countries.
 */
function classifyLanguages(item) {
  const matched = new Set();
  let primary = null;

  const titleText = `${item.title || ''} ${item.originalTitle || ''}`;
  const audio = item.audioLanguages || [];
  const countries = item.productionCountries || [];
  const platforms = (item.offers || []).map((o) => o.platformId);
  const tmdbOrig = item.tmdbOriginalLanguage;

  // 1. Explicit Unicode script detection
  if (TELUGU_SCRIPT.test(titleText)) {
    matched.add('te');
    primary = 'te';
  }
  if (DEVANAGARI_SCRIPT.test(titleText)) {
    matched.add('hi');
    if (!primary) primary = 'hi';
  }

  // 2. TMDB original_language (when user configured TMDB key)
  if (tmdbOrig && TARGET_LANGUAGES.includes(tmdbOrig)) {
    matched.add(tmdbOrig);
    if (!primary) primary = tmdbOrig;
  }

  // 3. Explicit JustWatch audio language tracks
  for (const lang of audio) {
    if (TARGET_LANGUAGES.includes(lang)) {
      matched.add(lang);
    }
  }

  // 4. Title cues
  if (TELUGU_TITLE_CUES.test(titleText)) {
    matched.add('te');
    if (!primary) primary = 'te';
  }
  if (HINDI_TITLE_CUES.test(titleText)) {
    matched.add('hi');
    if (!primary) primary = 'hi';
  }

  // 5. Platform & production country heuristics when audioLanguages is empty (common on Netflix)
  const hasForeignNonTargetScript = NON_TARGET_SCRIPTS.some((re) => re.test(item.originalTitle || ''));
  const hasNonTargetRegionalCue = NON_TARGET_TITLE_CUES.test(titleText);

  if (matched.size === 0) {
    if (platforms.includes('aha') || platforms.includes('etv')) {
      if (!hasNonTargetRegionalCue) {
        matched.add('te');
        primary = 'te';
      }
    } else if (!hasForeignNonTargetScript && !hasNonTargetRegionalCue) {
      if (countries.some((c) => ENGLISH_COUNTRIES.has(c))) {
        matched.add('en');
        primary = 'en';
      } else if (countries.includes('IN')) {
        // Indian production without explicit regional audio marker
        if (platforms.includes('snx')) {
          // Sun NXT carries Telugu/Tamil/Malayalam/Kannada; only include if Telugu cue or audio
          return null;
        }
        matched.add('hi');
        primary = 'hi';
      } else if (countries.length === 0 && audio.length === 0 && /^[A-Za-z0-9\s:'"!?&.,\-–—()]+$/.test(item.originalTitle || '')) {
        // Pure Latin title with no country/audio metadata on Netflix/Prime/JioHotstar/Apple TV+
        matched.add('en');
        primary = 'en';
      }
    }
  }

  if (matched.size === 0) return null;

  // Determine cleanest primary language
  if (!primary) {
    if (countries.includes('IN')) {
      if (matched.has('te') && (platforms.includes('aha') || platforms.includes('etv') || audio[0] === 'te')) {
        primary = 'te';
      } else if (matched.has('hi')) {
        primary = 'hi';
      } else if (matched.has('te')) {
        primary = 'te';
      } else {
        primary = 'en';
      }
    } else if (matched.has('en')) {
      primary = 'en';
    } else if (matched.has('hi')) {
      primary = 'hi';
    } else {
      primary = 'te';
    }
  }

  const orderedLanguages = [primary, ...TARGET_LANGUAGES.filter((l) => l !== primary && matched.has(l))];
  return {
    primaryLanguage: primary,
    languages: orderedLanguages,
    languageNames: orderedLanguages.map((l) => LANGUAGE_META[l].name)
  };
}

/**
 * Orchestrates live India OTT release fetching, language classification,
 * IST release date/time stamping, and newest-first IST sorting.
 */
export async function getLiveIndiaReleases({ days = 14, tmdbApiKey = '' } = {}) {
  const clampedDays = Math.max(1, Math.min(30, Number(days) || 14));
  const rawItems = await fetchJustWatchDailyReleases({ days: clampedDays });

  const effectiveTmdbKey = (tmdbApiKey || process.env.TMDB_API_KEY || '').trim();
  const { items: combinedItems, tmdbActive, tmdbAddedCount } = await enrichWithTmdb(
    rawItems,
    effectiveTmdbKey,
    clampedDays
  );

  const releases = [];
  for (const item of combinedItems) {
    const langInfo = classifyLanguages(item);
    if (!langInfo) continue;

    const isIndianOrigin =
      (item.productionCountries || []).includes('IN') ||
      langInfo.primaryLanguage === 'te' ||
      langInfo.primaryLanguage === 'hi';

    const istMeta = buildISTDropMeta({
      dateStr: item.dropDateIST,
      platformId: item.primaryPlatformId,
      isIndianOrigin,
      orderOffsetMinutes: item._orderIndex || 0
    });

    const { _orderIndex, dropDateIST, tmdbOriginalLanguage, ...cleanItem } = item;
    releases.push({
      ...cleanItem,
      ...langInfo,
      ...istMeta
    });
  }

  // Strictly newest release date & time (IST) first, then rating/popularity within same minute
  releases.sort((a, b) => {
    if (b.releaseTimestampMs !== a.releaseTimestampMs) {
      return b.releaseTimestampMs - a.releaseTimestampMs;
    }
    const scoreA = (a.imdbScore || a.tmdbScore || 0) * 10 + Math.min(a.popularity || 0, 50);
    const scoreB = (b.imdbScore || b.tmdbScore || 0) * 10 + Math.min(b.popularity || 0, 50);
    return scoreB - scoreA;
  });

  // Compute summary stats
  const todayIST = getISTDateString();
  const platformCounts = Object.fromEntries(PLATFORMS.map((p) => [p.id, 0]));
  const languageCounts = { te: 0, en: 0, hi: 0 };
  const typeCounts = { movie: 0, series: 0 };
  let todayCount = 0;

  for (const rel of releases) {
    if (rel.releaseDateIST === todayIST) todayCount++;
    if (rel.type === 'movie') typeCounts.movie++;
    if (rel.type === 'series') typeCounts.series++;

    for (const lang of rel.languages) {
      if (languageCounts[lang] !== undefined) languageCounts[lang]++;
    }
    const seenPlats = new Set();
    for (const offer of rel.offers) {
      if (!seenPlats.has(offer.platformId) && platformCounts[offer.platformId] !== undefined) {
        seenPlats.add(offer.platformId);
        platformCounts[offer.platformId]++;
      }
    }
  }

  const latestDropDateIST = releases[0]?.releaseDateIST || todayIST;
  const latestDropCount = releases.filter((r) => r.releaseDateIST === latestDropDateIST).length;

  return {
    fetchedAt: formatISTNow(),
    country: 'IN',
    timezone: 'Asia/Kolkata (IST, UTC+05:30)',
    windowDays: clampedDays,
    source: tmdbActive ? 'JustWatch GraphQL (Live) + TMDB' : 'JustWatch GraphQL (Live · Zero-Key)',
    tmdbActive,
    tmdbAddedCount,
    totalCount: releases.length,
    todayCount,
    latestDropDateIST,
    latestDropCount,
    counts: {
      platforms: platformCounts,
      languages: languageCounts,
      types: typeCounts
    },
    platforms: PLATFORMS.map(({ searchUrl, ...p }) => p),
    releases
  };
}
