import { PLATFORMS } from '../config/platforms.js';
import { GENRE_CATALOG, deriveGenreTags } from '../config/genres.js';
import { buildISTDropMeta, formatISTNow, getISTDateString, nowInIST } from '../utils/ist.js';
import { fetchJustWatchDailyReleases } from './justwatch.js';
import { enrichWithTmdb } from './tmdb.js';

const TARGET_LANGUAGES = ['te', 'en', 'hi'];
const ENGLISH_COUNTRIES = new Set(['US', 'GB', 'UK', 'AU', 'CA', 'NZ', 'IE']);
const FOREIGN_MAJOR_COUNTRIES = new Set([
  'US', 'GB', 'UK', 'AU', 'CA', 'NZ', 'IE',
  'JP', 'KR', 'CN', 'TW', 'HK',
  'FR', 'DE', 'ES', 'IT', 'PT', 'RU', 'SE', 'NO', 'DK', 'FI', 'NL', 'PL', 'TR', 'MX', 'BR', 'AR'
]);

const SOUTH_AUDIO_CODES = new Set(['te', 'ta', 'ml', 'kn']);
const NORTH_REGIONAL_AUDIO_CODES = new Set(['bn', 'mr', 'pa', 'gu', 'or', 'as']);

const SOUTH_INDIAN_SCRIPTS = [
  /[\u0C00-\u0C7F]/, // Telugu
  /[\u0B80-\u0BFF]/, // Tamil
  /[\u0D00-\u0D7F]/, // Malayalam
  /[\u0C80-\u0CFF]/  // Kannada
];

const FOREIGN_NON_INDIAN_SCRIPTS = [
  /[\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/, // Japanese / Chinese / Korean
  /[\u0400-\u04FF]/, // Cyrillic
  /[\u0600-\u06FF]/, // Arabic
  /[\u0E00-\u0E7F]/  // Thai
];

const NON_TARGET_INDIAN_SCRIPTS = [
  /[\u0980-\u09FF]/, // Bengali
  /[\u0A80-\u0AFF]/, // Gujarati
  /[\u0A00-\u0A7F]/  // Gurmukhi (Punjabi)
];

const TELUGU_SCRIPT = /[\u0C00-\u0C7F]/;
const DEVANAGARI_SCRIPT = /[\u0900-\u097F]/;

const NON_TARGET_TITLE_CUES = /\((tamil|malayalam|kannada|bengali|marathi|punjabi|gujarati|odia)\)/i;
const TELUGU_TITLE_CUES = /\((telugu)\)|\b(telugu|tollywood|etv|jabardasth|rudravanam|sankranthi|brahmotsavam|godavari|telangana|andhra|hyderabad|kutumbam|vimanam|kaagitham|podarillu|vadhala|jayammu)\b/i;
const SOUTH_INDIAN_CUES = /\b(tollywood|mollywood|kollywood|sandalwood|telugu|tamil|malayalam|kannada|godavari|andhra|telangana|hyderabad|chennai|kochi|kerala|bengaluru|kutumbam|vimanam|kaagitham|vadhala|podarillu|kuttram|mookuthi|rekhachithram|selvam|ghantasala|kandregula|puttaswamy|katukuri|damaraju|sripada|vuthaluru|venkatesh|nara rohith|nivetha|srinidhi|jagapati|avasara|karumanchi|bhargava|thiruvothu|thirumeni|manimegalai|vijayaraghavan|anaswara|asif ali|mahesh babu|prabhas|allu arjun|chiranjeevi|pawan kalyan|ram charan|nani|dhanush|suriya|karthi|vijay sethupathi|mammootty|mohanlal|fahadh|dulquer|yash|rishab shetty|rakshit shetty|reddy|naidu|sastry|menon|nair|pillai)\b/i;
const HINDI_TITLE_CUES = /\((hindi)\)|\b(kapil|kaun banega|crorepati|panchayat|mirzapur|pati patni|bareilly|saathi|ishq|pyaar|dil|duniya|zindagi|raaz|khiladi|mahabharat|ramayan|dharmayudh|bigg boss hindi|criminal justice|gullak|kota factory|family man|drishyam|sasural|kyunki|rishton|kehte|jatt|puttar|humnava|dhai chaal|shagun|shehnaaiyan|bewafaiyaan|narmada|bhavan|kasoor|keetanu|shatak|chudail|uttar|badalte|sarkar|mohabbat|kahaani|deewana|baaghi|singham|stree|bhool bhulaiyaa)\b/i;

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
 * Classifies each drop into Telugu (te), Hindi (hi), and/or English (en)
 * while enforcing regional origin rules:
 * - Telugu (te): South Indian origin ONLY (never foreign dubs or North Indian Hindi originals)
 * - Hindi (hi): Indian / North Indian origin ONLY (never foreign dubs or non-Hindi regional-only titles)
 * - English (en): Global / outside India allowed (Hollywood, international, Crunchyroll anime, Indian English)
 */
function classifyLanguages(item) {
  const matched = new Set();
  let primary = null;
  let panIndiaNetflixAudio = false;

  const titleText = `${item.title || ''} ${item.originalTitle || ''}`;
  const fullContextText = [
    item.title || '',
    item.originalTitle || '',
    item.synopsis || '',
    ...(item.cast || []),
    ...(item.directors || [])
  ].join(' ');
  const origTitle = item.originalTitle || '';
  const audio = item.audioLanguages || [];
  const countries = item.productionCountries || [];
  const platforms = (item.offers || []).map((o) => o.platformId);
  const tmdbOrig = item.tmdbOriginalLanguage;

  const hasTeluguScript = TELUGU_SCRIPT.test(titleText);
  const hasSouthScript = SOUTH_INDIAN_SCRIPTS.some((re) => re.test(titleText));
  const hasDevanagariScript = DEVANAGARI_SCRIPT.test(titleText);
  const hasIndianScript = hasSouthScript || hasDevanagariScript;
  const hasForeignScript = FOREIGN_NON_INDIAN_SCRIPTS.some((re) => re.test(origTitle));
  const hasNonTargetIndianScript = NON_TARGET_INDIAN_SCRIPTS.some((re) => re.test(origTitle));
  const hasNonTargetRegionalCue = NON_TARGET_TITLE_CUES.test(titleText);

  const hasSouthPlatform = platforms.includes('aha') || platforms.includes('etv') || platforms.includes('snx');
  const isCrunchyroll = platforms.includes('cru');
  const hasSouthAudio = audio.some((l) => SOUTH_AUDIO_CODES.has(l));
  const southAudioCount = audio.filter((l) => SOUTH_AUDIO_CODES.has(l)).length;
  const hasNorthRegionalAudio = audio.some((l) => NORTH_REGIONAL_AUDIO_CODES.has(l));
  const hasSouthCue = TELUGU_TITLE_CUES.test(titleText) || SOUTH_INDIAN_CUES.test(fullContextText);
  const hasHindiCue = HINDI_TITLE_CUES.test(titleText);

  // Determine whether this is an authentic Indian-origin production (not a foreign title dubbed in India)
  const isMixedForeignEnglishCoProd =
    countries.includes('IN') &&
    countries.some((c) => FOREIGN_MAJOR_COUNTRIES.has(c)) &&
    audio.includes('en') &&
    !hasIndianScript &&
    !hasSouthPlatform &&
    !hasSouthCue &&
    !hasHindiCue;

  const isIndianOrigin =
    !isCrunchyroll &&
    !isMixedForeignEnglishCoProd &&
    (
      hasIndianScript ||
      hasSouthPlatform ||
      countries.includes('IN') ||
      (countries.length === 0 && (hasSouthCue || hasHindiCue) && !hasForeignScript)
    );

  // Within Indian productions, distinguish North Indian / Hindi-original vs South Indian
  const isMarathiOnly = audio.length > 0 && audio.every((l) => l === 'mr');

  const isNorthIndianOrigin =
    isIndianOrigin &&
    !isMarathiOnly &&
    (
      hasDevanagariScript ||
      hasHindiCue ||
      tmdbOrig === 'hi' ||
      (audio.includes('hi') && !hasSouthAudio && !hasSouthScript && !hasSouthPlatform && !hasSouthCue) ||
      (audio.includes('hi') && hasNorthRegionalAudio && !hasSouthScript && !hasSouthPlatform && !hasSouthCue)
    );

  const isSouthIndianOrigin =
    isIndianOrigin &&
    !isNorthIndianOrigin &&
    (
      hasSouthScript ||
      hasSouthPlatform ||
      ['te', 'ta', 'ml', 'kn'].includes(tmdbOrig) ||
      hasSouthCue ||
      (hasSouthAudio && !audio.includes('hi') && !hasNorthRegionalAudio) ||
      (southAudioCount >= 2 && !hasNorthRegionalAudio)
    );

  // ---------------------------------------------------------------------------
  // 1. TELUGU (te) — strictly South Indian origin only
  // ---------------------------------------------------------------------------
  if (isSouthIndianOrigin) {
    const isNetflixSouth = platforms.includes('nfx') && audio.length === 0;
    const eligibleForTelugu =
      hasTeluguScript ||
      TELUGU_TITLE_CUES.test(titleText) ||
      tmdbOrig === 'te' ||
      audio.includes('te') ||
      ((platforms.includes('aha') || platforms.includes('etv')) && !hasNonTargetRegionalCue && (audio.length === 0 || audio.includes('te'))) ||
      isNetflixSouth;

    if (eligibleForTelugu) {
      matched.add('te');
      primary = 'te';
      if (isNetflixSouth) panIndiaNetflixAudio = true;
    }
  }

  // ---------------------------------------------------------------------------
  // 2. HINDI (hi) — strictly Indian / North Indian origin only (never foreign dubs)
  // ---------------------------------------------------------------------------
  if (isIndianOrigin && !isMarathiOnly) {
    const isNetflixIndianNoAudio = platforms.includes('nfx') && audio.length === 0;
    const hasExplicitNonHindiAudioOnly = audio.length > 0 && !audio.includes('hi');

    if (!hasExplicitNonHindiAudioOnly) {
      const eligibleForHindi =
        audio.includes('hi') ||
        (hasDevanagariScript && audio.length === 0) ||
        tmdbOrig === 'hi' ||
        (hasHindiCue && audio.length === 0) ||
        (isNetflixIndianNoAudio && !hasNonTargetRegionalCue && !hasNonTargetIndianScript) ||
        (audio.length === 0 && !isSouthIndianOrigin && !hasSouthPlatform && !hasNonTargetIndianScript && !hasNonTargetRegionalCue && !hasForeignScript);

      if (eligibleForHindi) {
        matched.add('hi');
        if (!primary || isNorthIndianOrigin) primary = 'hi';
        if (isNetflixIndianNoAudio && isSouthIndianOrigin) panIndiaNetflixAudio = true;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 3. ENGLISH (en) — global / outside India allowed + Crunchyroll anime
  // ---------------------------------------------------------------------------
  if (isCrunchyroll) {
    matched.add('en');
    if (!primary) primary = 'en';
  } else if (audio.includes('en') || tmdbOrig === 'en') {
    matched.add('en');
    if (!primary || !isIndianOrigin) primary = 'en';
  } else if (!isIndianOrigin && audio.length === 0 && !hasForeignScript && !hasNonTargetRegionalCue) {
    if (
      countries.some((c) => ENGLISH_COUNTRIES.has(c)) ||
      (countries.length === 0 && /^[A-Za-z0-9\s:'"!?&.,\-–—()]+$/.test(origTitle))
    ) {
      matched.add('en');
      if (!primary) primary = 'en';
    }
  }

  if (matched.size === 0) return null;

  // Determine cleanest primary language
  if (!primary) {
    if (isSouthIndianOrigin && matched.has('te')) primary = 'te';
    else if (isIndianOrigin && matched.has('hi')) primary = 'hi';
    else if (matched.has('en')) primary = 'en';
    else if (matched.has('hi')) primary = 'hi';
    else primary = 'te';
  }

  const orderedLanguages = [primary, ...TARGET_LANGUAGES.filter((l) => l !== primary && matched.has(l))];
  return {
    primaryLanguage: primary,
    languages: orderedLanguages,
    languageNames: orderedLanguages.map((l) => LANGUAGE_META[l].name),
    originRegion: isSouthIndianOrigin
      ? 'south-india'
      : (isNorthIndianOrigin ? 'north-india' : (isIndianOrigin ? 'india' : 'international')),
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

    const { _orderIndex, dropDateIST, tmdbOriginalLanguage, source: _src, justwatchUrl: _jw, externalIds: _ext, ...cleanItem } = item;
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
    platforms: PLATFORMS.map(({ searchUrl, jwShortName, jwPackageId, tmdbProviderId, ...p }) => p),
    genresCatalog: GENRE_CATALOG,
    releases
  };
}
