import { PLATFORMS } from '../config/platforms.js';
import { GENRE_CATALOG, deriveGenreTags } from '../config/genres.js';
import { buildISTDropMeta, formatISTNow, getISTDateString, nowInIST } from '../utils/ist.js';
import { fetchJustWatchDailyReleases } from './justwatch.js';
import { enrichWithTmdb } from './tmdb.js';

const TARGET_LANGUAGES = ['te', 'en', 'hi'];
const ENGLISH_COUNTRIES = new Set(['US', 'GB', 'UK', 'AU', 'CA', 'NZ', 'IE']);

const SOUTH_INDIAN_SCRIPTS = [
  /[\u0B80-\u0BFF]/, // Tamil
  /[\u0D00-\u0D7F]/, // Malayalam
  /[\u0C80-\u0CFF]/  // Kannada
];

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

function getTwoYearCutoffIST() {
  const istNow = nowInIST();
  const cutoff = new Date(Date.UTC(
    istNow.getUTCFullYear() - 2,
    istNow.getUTCMonth(),
    istNow.getUTCDate()
  ));
  return cutoff.toISOString().slice(0, 10);
}

function formatReleaseDateLabel(dateStr, releaseYear) {
  if (dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${months[m - 1]} ${d}, ${y}`;
  }
  return releaseYear ? String(releaseYear) : null;
}

/**
 * Strictly enforces that the movie or web series season was released
 * within the last 2 years AND has an active India OTT launch offer.
 */
function evaluateReleaseRecency(item, cutoffDateIST, todayIST) {
  if (!item.offers || item.offers.length === 0) return null;

  const exactDate =
    item.originalReleaseDate && /^\d{4}-\d{2}-\d{2}$/.test(item.originalReleaseDate)
      ? item.originalReleaseDate
      : null;

  const year = Number(item.releaseYear) || (exactDate ? Number(exactDate.slice(0, 4)) : null);

  if (exactDate) {
    if (exactDate < cutoffDateIST) return null;
    // Allow slight pre-release timezone variance (+1 day) while excluding far-future unreleased titles
    const maxAllowed = new Date(Date.parse(`${todayIST}T00:00:00Z`) + 2 * 86400000)
      .toISOString()
      .slice(0, 10);
    if (exactDate > maxAllowed) return null;

    return {
      movieReleaseDate: exactDate,
      movieReleaseLabel: formatReleaseDateLabel(exactDate, year),
      movieReleaseTimestampMs: Date.parse(`${exactDate}T00:00:00+05:30`)
    };
  }

  // Fallback when JustWatch only supplies releaseYear without month/day
  if (year) {
    const cutoffYear = Number(cutoffDateIST.slice(0, 4));
    const todayYear = Number(todayIST.slice(0, 4));
    if (year < cutoffYear || year > todayYear) return null;
    const approxDate = year === todayYear ? item.dropDateIST || todayIST : `${year}-07-01`;
    if (approxDate < cutoffDateIST) return null;

    return {
      movieReleaseDate: approxDate,
      movieReleaseLabel: String(year),
      movieReleaseTimestampMs: Date.parse(`${approxDate}T00:00:00+05:30`)
    };
  }

  return null;
}

/**
 * Classifies each drop into Telugu (te), English (en), and/or Hindi (hi)
 * using Unicode script, JustWatch audio tracks, TMDB original_language,
 * Crunchyroll Anime English sub/dub support, Netflix India pan-India audio awareness,
 * platform affinity, and production countries.
 */
function classifyLanguages(item) {
  const matched = new Set();
  let primary = null;
  let panIndiaNetflixAudio = false;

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

  // 5. Crunchyroll & Anime India support (English Sub/Dub always available on Crunchyroll India, plus TE/HI dubs)
  if (platforms.includes('cru')) {
    matched.add('en');
    if (!primary) primary = 'en';
  }

  // 6. Netflix India Pan-India handling:
  // JustWatch returns empty audioLanguages[] for ALL Netflix titles.
  const isNetflixWithoutAudio = platforms.includes('nfx') && audio.length === 0;
  const isSouthIndianScript = SOUTH_INDIAN_SCRIPTS.some((re) => re.test(item.originalTitle || ''));

  if (matched.size === 0 && isNetflixWithoutAudio && countries.includes('IN')) {
    if (isSouthIndianScript) {
      matched.add('te');
      matched.add('hi');
      primary = 'te';
      panIndiaNetflixAudio = true;
    } else if (!NON_TARGET_TITLE_CUES.test(titleText)) {
      matched.add('hi');
      matched.add('te');
      primary = 'hi';
      panIndiaNetflixAudio = true;
    }
  }

  // 7. Platform & production country heuristics when audioLanguages is empty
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
        if (platforms.includes('snx')) {
          return null;
        }
        matched.add('hi');
        primary = 'hi';
      } else if (
        countries.length === 0 &&
        audio.length === 0 &&
        /^[A-Za-z0-9\s:'"!?&.,\-–—()]+$/.test(item.originalTitle || '')
      ) {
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
    languageNames: orderedLanguages.map((l) => LANGUAGE_META[l].name),
    panIndiaAudio: panIndiaNetflixAudio || (matched.has('te') && matched.has('hi'))
  };
}

/**
 * Computes a combined rating + fame score for ordering well-known & high-rated
 * titles at the top within the selected time frame.
 */
function computeFameRatingScore(item) {
  const rating = Number(item.imdbScore || item.tmdbScore || 0);
  const votes = Number(item.imdbVotes || 0);
  const pop = Number(item.popularity || 0);

  const voteConf = votes > 0 ? Math.log10(votes + 1) : (pop > 0 ? Math.log10(pop * 15 + 1) : 0);
  const ratingPart = rating > 0 ? rating * 10 + rating * voteConf * 3.5 : 0;
  const popPart = pop > 0 ? Math.log10(pop + 1) * 14 : 0;
  const fameBonus = votes >= 5000 ? 18 : (votes >= 1000 ? 10 : 0);

  return Number((ratingPart + popPart + fameBonus).toFixed(2));
}

/**
 * Orchestrates live India OTT release fetching, strict 2-year movie/series release
 * filtering, Telugu/English/Hindi classification, IST drop stamping, and sorting
 * (default: Top Rated & Famous first, then newest release date).
 */
export async function getLiveIndiaReleases({ days = 14, tmdbApiKey = '', sort = 'famous' } = {}) {
  const clampedDays = Math.max(1, Math.min(30, Number(days) || 14));
  const sortMode = ['famous', 'release', 'ott'].includes(sort) ? sort : 'famous';
  const todayIST = getISTDateString();
  const twoYearCutoffDate = getTwoYearCutoffIST();

  const rawItems = await fetchJustWatchDailyReleases({ days: clampedDays });

  const effectiveTmdbKey = (tmdbApiKey || process.env.TMDB_API_KEY || '').trim();
  const { items: combinedItems, tmdbActive, tmdbAddedCount } = await enrichWithTmdb(
    rawItems,
    effectiveTmdbKey,
    clampedDays
  );

  const releases = [];
  let filteredOlderCount = 0;

  for (const item of combinedItems) {
    // Enforce strict 2-year release window + active India OTT launch
    const recency = evaluateReleaseRecency(item, twoYearCutoffDate, todayIST);
    if (!recency) {
      filteredOlderCount++;
      continue;
    }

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
    const genreTags = Array.isArray(cleanItem.genreTags) && cleanItem.genreTags.length > 0
      ? cleanItem.genreTags
      : deriveGenreTags(cleanItem);
    const fameScore = computeFameRatingScore(cleanItem);

    releases.push({
      ...cleanItem,
      genreTags,
      ...recency,
      ...langInfo,
      ...istMeta,
      fameScore
    });
  }

  // Sort: default 'famous' puts highest-rated & most famous first, then newest release date
  releases.sort((a, b) => {
    if (sortMode === 'famous') {
      if (b.fameScore !== a.fameScore) return b.fameScore - a.fameScore;
      if (b.movieReleaseTimestampMs !== a.movieReleaseTimestampMs) {
        return b.movieReleaseTimestampMs - a.movieReleaseTimestampMs;
      }
      return b.releaseTimestampMs - a.releaseTimestampMs;
    }
    if (sortMode === 'release') {
      if (b.movieReleaseTimestampMs !== a.movieReleaseTimestampMs) {
        return b.movieReleaseTimestampMs - a.movieReleaseTimestampMs;
      }
      if (b.fameScore !== a.fameScore) return b.fameScore - a.fameScore;
      return b.releaseTimestampMs - a.releaseTimestampMs;
    }
    // sortMode === 'ott'
    if (b.releaseTimestampMs !== a.releaseTimestampMs) {
      return b.releaseTimestampMs - a.releaseTimestampMs;
    }
    if (b.fameScore !== a.fameScore) return b.fameScore - a.fameScore;
    return b.movieReleaseTimestampMs - a.movieReleaseTimestampMs;
  });

  // Compute summary stats
  const platformCounts = Object.fromEntries(PLATFORMS.map((p) => [p.id, 0]));
  const genreCounts = Object.fromEntries(GENRE_CATALOG.map((g) => [g.id, 0]));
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
    for (const gt of rel.genreTags || []) {
      if (genreCounts[gt] !== undefined) genreCounts[gt]++;
    }
    const seenPlats = new Set();
    for (const offer of rel.offers) {
      if (!seenPlats.has(offer.platformId) && platformCounts[offer.platformId] !== undefined) {
        seenPlats.add(offer.platformId);
        platformCounts[offer.platformId]++;
      }
    }
  }

  const latestDropDateIST = releases.reduce(
    (max, r) => (r.releaseDateIST > max ? r.releaseDateIST : max),
    ''
  ) || todayIST;
  const latestDropCount = releases.filter((r) => r.releaseDateIST === latestDropDateIST).length;

  return {
    fetchedAt: formatISTNow(),
    country: 'IN',
    timezone: 'Asia/Kolkata (IST, UTC+05:30)',
    windowDays: clampedDays,
    sort: sortMode,
    twoYearCutoffDate,
    filteredOlderCount,
    source: tmdbActive ? 'JustWatch GraphQL (Live) + TMDB' : 'JustWatch GraphQL (Live · Zero-Key)',
    tmdbActive,
    tmdbAddedCount,
    totalCount: releases.length,
    todayCount,
    latestDropDateIST,
    latestDropCount,
    counts: {
      platforms: platformCounts,
      genres: genreCounts,
      languages: languageCounts,
      types: typeCounts
    },
    platforms: PLATFORMS.map(({ searchUrl, ...p }) => p),
    genresCatalog: GENRE_CATALOG,
    releases
  };
}
