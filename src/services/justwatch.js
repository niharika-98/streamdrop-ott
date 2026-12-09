import { JW_SHORT_NAMES, JW_ALIAS_MAP, REGIONAL_JW_SHORT_NAMES, PLATFORM_BY_ID, buildDirectLinks } from '../config/platforms.js';
import { deriveGenreTags } from '../config/genres.js';
import { getRecentISTDates } from '../utils/ist.js';

const JUSTWATCH_ENDPOINT = 'https://apis.justwatch.com/graphql';
const JUSTWATCH_IMAGE_BASE = 'https://images.justwatch.com';

const NEW_TITLES_BY_DATE_QUERY = `
  query StreamDropNewTitlesByDate(
    $country: Country!
    $language: Language!
    $date: Date!
    $first: Int!
    $filter: TitleFilter
  ) {
    newTitles(country: $country, date: $date, first: $first, filter: $filter) {
      totalCount
      edges {
        node {
          __typename
          id
          objectId
          objectType
          ... on Season {
            show {
              id
              objectId
              content(country: $country, language: $language) {
                title
                originalTitle
                fullPath
                shortDescription
                originalReleaseYear
                originalReleaseDate
                posterUrl
                backdrops { backdropUrl }
                genres { shortName translation(language: $language) }
                scoring { imdbScore imdbVotes tmdbScore tmdbPopularity }
                externalIds { imdbId tmdbId }
                ageCertification
                productionCountries
                clips { provider externalId name }
              }
            }
          }
          content(country: $country, language: $language) {
            title
            fullPath
            shortDescription
            originalReleaseYear
            originalReleaseDate
            runtime
            posterUrl
            backdrops { backdropUrl }
            genres { shortName translation(language: $language) }
            scoring { imdbScore imdbVotes tmdbScore tmdbPopularity }
            externalIds { imdbId tmdbId }
            isReleased
            ... on MovieContent {
              originalTitle
              ageCertification
              productionCountries
              clips { provider externalId name }
              credits { role name }
            }
            ... on SeasonContent {
              seasonNumber
              credits { role name }
            }
          }
          offers(country: $country, platform: WEB) {
            monetizationType
            presentationType
            standardWebURL
            deeplinkAndroid: deeplinkURL(platform: ANDROID)
            deeplinkIos: deeplinkURL(platform: IOS)
            audioLanguages
            subtitleLanguages
            package {
              packageId
              clearName
              shortName
            }
          }
        }
      }
    }
  }
`;

const REGIONAL_RECENT_QUERY = `
  query StreamDropRegionalRecent(
    $country: Country!
    $language: Language!
    $first: Int!
    $filter: TitleFilter
  ) {
    newTitles(country: $country, first: $first, filter: $filter) {
      totalCount
      edges {
        node {
          __typename
          id
          objectId
          objectType
          ... on Season {
            show {
              id
              objectId
              content(country: $country, language: $language) {
                title
                originalTitle
                fullPath
                shortDescription
                originalReleaseYear
                originalReleaseDate
                posterUrl
                backdrops { backdropUrl }
                genres { shortName translation(language: $language) }
                scoring { imdbScore imdbVotes tmdbScore tmdbPopularity }
                externalIds { imdbId tmdbId }
                ageCertification
                productionCountries
                clips { provider externalId name }
              }
            }
          }
          content(country: $country, language: $language) {
            title
            fullPath
            shortDescription
            originalReleaseYear
            originalReleaseDate
            runtime
            posterUrl
            backdrops { backdropUrl }
            genres { shortName translation(language: $language) }
            scoring { imdbScore imdbVotes tmdbScore tmdbPopularity }
            externalIds { imdbId tmdbId }
            isReleased
            ... on MovieContent {
              originalTitle
              ageCertification
              productionCountries
              clips { provider externalId name }
              credits { role name }
            }
            ... on SeasonContent {
              seasonNumber
              credits { role name }
            }
          }
          offers(country: $country, platform: WEB) {
            monetizationType
            presentationType
            standardWebURL
            deeplinkAndroid: deeplinkURL(platform: ANDROID)
            deeplinkIos: deeplinkURL(platform: IOS)
            audioLanguages
            subtitleLanguages
            package {
              packageId
              clearName
              shortName
            }
          }
        }
      }
    }
  }
`;

async function queryJustWatch(query, variables, timeoutMs = 8500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(JUSTWATCH_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
      },
      body: JSON.stringify({ query, variables }),
      cache: 'no-store',
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(`JustWatch HTTP ${response.status}`);
    }

    const json = await response.json();
    if (json.errors && !json.data) {
      throw new Error(json.errors[0]?.message || 'JustWatch GraphQL error');
    }
    return json.data;
  } finally {
    clearTimeout(timer);
  }
}

function resolveJustWatchImage(template, profile = 's592') {
  if (!template) return null;
  if (/^https?:\/\//.test(template)) return template;
  return `${JUSTWATCH_IMAGE_BASE}${template
    .replace('{profile}', profile)
    .replace('{format}', 'jpg')}`;
}

const QUALITY_RANK = { _4K: 4, HD: 3, SD: 2, BLURAY: 3 };
const MONETIZATION_RANK = { FLATRATE: 4, FREE: 3, ADS: 2, RENT: 1, BUY: 0 };

function normalizeOffers(rawOffers = [], title = '') {
  const byPlatform = new Map();
  const allAudio = new Set();
  const allSubtitles = new Set();

  for (const offer of rawOffers) {
    const rawShort = offer?.package?.shortName;
    const platformId = JW_ALIAS_MAP[rawShort];
    if (!platformId || !PLATFORM_BY_ID[platformId]) continue;

    const mon = offer.monetizationType || 'FLATRATE';
    if (!['FLATRATE', 'FREE', 'ADS'].includes(mon)) continue;

    for (const lang of offer.audioLanguages || []) {
      if (lang) allAudio.add(lang.toLowerCase().slice(0, 2));
    }
    for (const sub of offer.subtitleLanguages || []) {
      if (sub) allSubtitles.add(sub.toLowerCase().slice(0, 2));
    }

    const qualityRank = QUALITY_RANK[offer.presentationType] || 1;
    const monRank = MONETIZATION_RANK[mon] || 0;
    const existing = byPlatform.get(platformId);

    if (
      !existing ||
      monRank > existing._monRank ||
      (monRank === existing._monRank && qualityRank > existing._qualityRank) ||
      (!existing.hasExactTitleUrl && offer.standardWebURL)
    ) {
      const links = buildDirectLinks({
        platformId,
        webUrl: offer.standardWebURL,
        deeplinkAndroid: offer.deeplinkAndroid,
        deeplinkIos: offer.deeplinkIos,
        title
      });

      const plat = PLATFORM_BY_ID[platformId];
      byPlatform.set(platformId, {
        platformId,
        platformName: plat.name,
        shortLabel: plat.shortLabel,
        color: plat.color,
        textColor: plat.textColor,
        monetizationType: mon,
        quality: offer.presentationType === '_4K' ? '4K' : (offer.presentationType || 'HD'),
        audioLanguages: [...new Set((offer.audioLanguages || []).map((l) => l.toLowerCase().slice(0, 2)))],
        subtitleLanguages: [...new Set((offer.subtitleLanguages || []).map((l) => l.toLowerCase().slice(0, 2)))],
        ...links,
        _qualityRank: qualityRank,
        _monRank: monRank
      });
    } else if (existing) {
      // Merge audio languages across SD/HD/4K entries of same offer
      const mergedAudio = new Set([
        ...existing.audioLanguages,
        ...(offer.audioLanguages || []).map((l) => l.toLowerCase().slice(0, 2))
      ]);
      existing.audioLanguages = [...mergedAudio];
    }
  }

  const offers = [...byPlatform.values()].map(({ _qualityRank, _monRank, ...rest }) => rest);
  return {
    offers,
    audioLanguages: [...allAudio],
    subtitleLanguages: [...allSubtitles]
  };
}

function normalizeNode(node, dropDateIST, orderIndex) {
  if (!node) return null;
  const isSeason = node.__typename === 'Season' || node.objectType === 'SHOW_SEASON';
  const showContent = isSeason ? node.show?.content : null;
  const content = node.content || {};

  // Only include titles actually released & launched on OTT
  if (content.isReleased === false) return null;

  const baseTitle = isSeason ? (showContent?.title || content.title) : content.title;
  if (!baseTitle) return null;

  const seasonNumber = content.seasonNumber || null;
  const seasonLabel = isSeason
    ? (seasonNumber ? `Season ${seasonNumber}` : (content.title && content.title !== baseTitle ? content.title : 'New Season'))
    : null;

  const displayTitle = seasonLabel ? `${baseTitle} · ${seasonLabel}` : baseTitle;
  const originalTitle = (isSeason ? showContent?.originalTitle : content.originalTitle) || baseTitle;

  const { offers, audioLanguages, subtitleLanguages } = normalizeOffers(node.offers, baseTitle);
  if (offers.length === 0) return null;

  const posterUrl = resolveJustWatchImage(content.posterUrl || showContent?.posterUrl, 's592');
  const backdropUrl = resolveJustWatchImage(
    content.backdrops?.[0]?.backdropUrl || showContent?.backdrops?.[0]?.backdropUrl,
    's1440'
  );

  const genres = (content.genres?.length ? content.genres : showContent?.genres || [])
    .map((g) => g.translation || g.shortName)
    .filter(Boolean)
    .slice(0, 4);

  const scoring = content.scoring?.imdbScore || content.scoring?.tmdbScore
    ? content.scoring
    : (showContent?.scoring || {});

  const credits = content.credits || [];
  const cast = credits.filter((c) => c.role === 'ACTOR').map((c) => c.name).slice(0, 6);
  const directors = credits.filter((c) => c.role === 'DIRECTOR').map((c) => c.name).slice(0, 2);

  const clips = (content.clips?.length ? content.clips : showContent?.clips || []);
  const ytClip = clips.find((c) => c.provider === 'YOUTUBE' && c.externalId);

  const productionCountries = (
    content.productionCountries?.length
      ? content.productionCountries
      : (showContent?.productionCountries || [])
  ).map((c) => String(c).toUpperCase());

  const ext = content.externalIds || {};
  const showExt = showContent?.externalIds || {};
  const rawTmdbId = ext.tmdbId || showExt.tmdbId || null;
  const tmdbId = rawTmdbId ? String(rawTmdbId).split(':')[0] : null;
  const imdbId = ext.imdbId || showExt.imdbId || null;

  const fullPath = content.fullPath || showContent?.fullPath || null;
  const releaseYear = content.originalReleaseYear || showContent?.originalReleaseYear || null;
  const originalReleaseDate = content.originalReleaseDate || showContent?.originalReleaseDate || null;
  const synopsis = content.shortDescription || showContent?.shortDescription || '';
  const genreTags = deriveGenreTags({
    genres,
    offers,
    productionCountries,
    audioLanguages,
    title: baseTitle,
    synopsis
  });

  return {
    id: `jw-${node.id}`,
    source: 'justwatch',
    type: isSeason ? 'series' : 'movie',
    title: baseTitle,
    seasonLabel,
    displayTitle,
    originalTitle,
    synopsis,
    releaseYear,
    originalReleaseDate,
    runtimeMinutes: content.runtime || null,
    ageCertification: content.ageCertification || showContent?.ageCertification || null,
    posterUrl,
    backdropUrl,
    genres,
    genreTags,
    imdbScore: scoring?.imdbScore ? Number(Number(scoring.imdbScore).toFixed(1)) : null,
    imdbVotes: scoring?.imdbVotes || null,
    tmdbScore: scoring?.tmdbScore ? Number(Number(scoring.tmdbScore).toFixed(1)) : null,
    popularity: scoring?.tmdbPopularity || 0,
    cast,
    directors,
    trailerUrl: ytClip ? `https://www.youtube.com/watch?v=${ytClip.externalId}` : null,
    productionCountries,
    audioLanguages,
    subtitleLanguages,
    offers,
    primaryPlatformId: offers[0].platformId,
    externalIds: { imdbId, tmdbId },
    justwatchUrl: fullPath ? `https://www.justwatch.com${fullPath}` : null,
    dropDateIST,
    _orderIndex: orderIndex
  };
}

/**
 * Fetches live daily India OTT releases from JustWatch GraphQL by IST calendar date.
 */
export async function fetchJustWatchDailyReleases({ days = 14 } = {}) {
  const dates = getRecentISTDates(days);
  const filter = {
    packages: JW_SHORT_NAMES,
    monetizationTypes: ['FLATRATE', 'FREE', 'ADS']
  };

  // Batch requests (concurrency = 7) with first=100 so busy days (60-95 drops) never truncate titles
  const byDateResults = [];
  const batchSize = 7;

  for (let i = 0; i < dates.length; i += batchSize) {
    const batch = dates.slice(i, i + batchSize);
    const settled = await Promise.allSettled(
      batch.map((date) =>
        queryJustWatch(NEW_TITLES_BY_DATE_QUERY, {
          country: 'IN',
          language: 'en',
          date,
          first: 100,
          filter
        }).then((data) => ({ date, edges: data?.newTitles?.edges || [] }))
      )
    );

    for (const res of settled) {
      if (res.status === 'fulfilled') {
        byDateResults.push(res.value);
      }
    }
  }

  // Also fetch regional & anime OTT supplements in parallel so Aha, Sun NXT, ZEE5, SonyLIV, Apple TV+ & Crunchyroll stay richly represented
  let regionalEdges = [];
  const regionalBatches = await Promise.allSettled([
    queryJustWatch(REGIONAL_RECENT_QUERY, {
      country: 'IN',
      language: 'en',
      first: 30,
      filter: {
        packages: ['zee', 'snl', 'atp'],
        monetizationTypes: ['FLATRATE', 'FREE', 'ADS']
      }
    }, 6500),
    queryJustWatch(REGIONAL_RECENT_QUERY, {
      country: 'IN',
      language: 'en',
      first: 30,
      filter: {
        packages: ['aha', 'snx'],
        monetizationTypes: ['FLATRATE', 'FREE', 'ADS']
      }
    }, 6500),
    queryJustWatch(REGIONAL_RECENT_QUERY, {
      country: 'IN',
      language: 'en',
      first: 35,
      filter: {
        packages: ['cru'],
        monetizationTypes: ['FLATRATE', 'FREE', 'ADS']
      }
    }, 6500)
  ]);

  for (const r of regionalBatches) {
    if (r.status === 'fulfilled' && r.value?.newTitles?.edges) {
      regionalEdges.push(...r.value.newTitles.edges);
    }
  }

  const deduped = new Map();

  // Process newest date first so deduplication preserves the newest IST drop date
  for (const { date, edges } of byDateResults) {
    edges.forEach((edge, idx) => {
      const item = normalizeNode(edge?.node, date, idx);
      if (!item) return;
      if (!deduped.has(item.id)) {
        deduped.set(item.id, item);
      }
    });
  }

  // Merge regional supplement entries not already in the daily feed
  const oldestDateInWindow = dates[dates.length - 1];
  regionalEdges.forEach((edge, idx) => {
    const node = edge?.node;
    if (!node) return;
    const rawDate = node?.content?.originalReleaseDate;
    const fallbackDate =
      rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) && rawDate <= dates[0] && rawDate >= oldestDateInWindow
        ? rawDate
        : dates[Math.min(dates.length - 1, Math.floor(idx / 5) + 1)];

    const item = normalizeNode(node, fallbackDate, 30 + idx);
    if (!item) return;
    if (!deduped.has(item.id)) {
      deduped.set(item.id, item);
    }
  });

  return [...deduped.values()];
}

const SEARCH_TITLES_QUERY = `
  query StreamDropSearchIndia(
    $country: Country!
    $language: Language!
    $first: Int!
    $filter: TitleFilter
  ) {
    popularTitles(country: $country, first: $first, filter: $filter) {
      edges {
        node {
          __typename
          id
          objectId
          objectType
          content(country: $country, language: $language) {
            title
            originalTitle
            fullPath
            shortDescription
            originalReleaseYear
            originalReleaseDate
            runtime
            ageCertification
            posterUrl
            backdrops { backdropUrl }
            genres { shortName translation(language: $language) }
            scoring { imdbScore imdbVotes tmdbScore tmdbPopularity }
            externalIds { imdbId tmdbId }
            credits { role name }
            clips { provider externalId name }
            ... on MovieContent { productionCountries }
            ... on ShowContent { productionCountries }
          }
          offers(country: $country, platform: WEB) {
            monetizationType
            presentationType
            standardWebURL
            deeplinkAndroid: deeplinkURL(platform: ANDROID)
            deeplinkIos: deeplinkURL(platform: IOS)
            audioLanguages
            subtitleLanguages
            package {
              packageId
              clearName
              shortName
            }
          }
        }
      }
    }
  }
`;

function formatSearchReleaseDate(dateStr, year) {
  if (dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${months[m - 1]} ${d}, ${y}`;
  }
  return year ? String(year) : null;
}

function normalizeSearchOffers(rawOffers = [], title = '') {
  // First try tracked India OTT subscription offers
  const primary = normalizeOffers(rawOffers, title);
  if (primary.offers.length > 0) return primary;

  // Fallback: include Rent/Buy or other India platforms so searched titles always show where to watch
  const byKey = new Map();
  const allAudio = new Set();
  const allSubtitles = new Set();

  for (const offer of rawOffers) {
    const mon = offer.monetizationType || 'FLATRATE';
    if (!['FLATRATE', 'FREE', 'ADS', 'RENT', 'BUY'].includes(mon)) continue;
    const rawShort = offer?.package?.shortName || 'ott';
    const mappedId = JW_ALIAS_MAP[rawShort];
    const plat = mappedId ? PLATFORM_BY_ID[mappedId] : null;
    const key = mappedId || rawShort;

    for (const lang of offer.audioLanguages || []) {
      if (lang) allAudio.add(lang.toLowerCase().slice(0, 2));
    }
    for (const sub of offer.subtitleLanguages || []) {
      if (sub) allSubtitles.add(sub.toLowerCase().slice(0, 2));
    }

    const qualityRank = QUALITY_RANK[offer.presentationType] || 1;
    const monRank = MONETIZATION_RANK[mon] || 0;
    const existing = byKey.get(key);

    if (!existing || monRank > existing._monRank || (monRank === existing._monRank && qualityRank > existing._qualityRank)) {
      const links = plat
        ? buildDirectLinks({
            platformId: plat.id,
            webUrl: offer.standardWebURL,
            deeplinkAndroid: offer.deeplinkAndroid,
            deeplinkIos: offer.deeplinkIos,
            title
          })
        : {
            webUrl: offer.standardWebURL || `https://www.justwatch.com/in/search?q=${encodeURIComponent(title)}`,
            appUri: offer.standardWebURL || `https://www.justwatch.com/in/search?q=${encodeURIComponent(title)}`,
            iosUri: offer.deeplinkIos || offer.standardWebURL,
            androidIntent: offer.deeplinkAndroid || offer.standardWebURL,
            hasExactTitleUrl: Boolean(offer.standardWebURL)
          };

      const labelSuffix = mon === 'RENT' ? ' (Rent)' : (mon === 'BUY' ? ' (Buy)' : '');
      byKey.set(key, {
        platformId: plat ? plat.id : rawShort,
        platformName: (plat ? plat.name : (offer.package?.clearName || 'OTT')) + labelSuffix,
        shortLabel: (plat ? plat.shortLabel : (offer.package?.clearName || 'OTT')) + labelSuffix,
        color: plat ? plat.color : '#2B2B36',
        textColor: plat ? plat.textColor : '#F5F3EE',
        monetizationType: mon,
        quality: offer.presentationType === '_4K' ? '4K' : (offer.presentationType || 'HD'),
        audioLanguages: [...new Set((offer.audioLanguages || []).map((l) => l.toLowerCase().slice(0, 2)))],
        subtitleLanguages: [...new Set((offer.subtitleLanguages || []).map((l) => l.toLowerCase().slice(0, 2)))],
        ...links,
        _qualityRank: qualityRank,
        _monRank: monRank
      });
    }
  }

  return {
    offers: [...byKey.values()].slice(0, 4).map(({ _qualityRank, _monRank, ...rest }) => rest),
    audioLanguages: [...allAudio],
    subtitleLanguages: [...allSubtitles]
  };
}

function inferSearchLanguages(content, audioLanguages) {
  const langs = [];
  const labelMap = { te: 'Telugu', en: 'English', hi: 'Hindi', ta: 'Tamil', ml: 'Malayalam', kn: 'Kannada' };
  const orig = content?.originalTitle || '';
  if (/[\u0C00-\u0C7F]/.test(orig)) langs.push('te');
  if (/[\u0900-\u097F]/.test(orig)) langs.push('hi');
  for (const l of audioLanguages || []) {
    if (['te', 'en', 'hi'].includes(l) && !langs.includes(l)) langs.push(l);
  }
  if (langs.length === 0) {
    const countries = (content?.productionCountries || []).map((c) => String(c).toUpperCase());
    if (countries.includes('IN')) langs.push('hi');
    else langs.push('en');
  }
  return {
    primaryLanguage: langs[0],
    languages: langs,
    languageNames: langs.map((l) => labelMap[l] || l.toUpperCase())
  };
}

/**
 * Fast single-request search across the entire JustWatch India catalog
 * (movies & web series from any year, across all India OTT platforms).
 */
export async function searchJustWatchIndia(searchQuery, { limit = 24 } = {}) {
  const cleanQ = String(searchQuery || '').trim();
  if (cleanQ.length < 2) return [];

  const data = await queryJustWatch(
    SEARCH_TITLES_QUERY,
    {
      country: 'IN',
      language: 'en',
      first: Math.min(30, Math.max(6, Number(limit) || 24)),
      filter: { searchQuery: cleanQ }
    },
    5000
  );

  const edges = data?.popularTitles?.edges || [];
  const results = [];

  for (const edge of edges) {
    const node = edge?.node;
    const content = node?.content;
    if (!node || !content?.title) continue;

    const isSeries = node.__typename === 'Show' || node.objectType === 'SHOW';
    const { offers, audioLanguages, subtitleLanguages } = normalizeSearchOffers(node.offers, content.title);

    const posterUrl = resolveJustWatchImage(content.posterUrl, 's592');
    const backdropUrl = resolveJustWatchImage(content.backdrops?.[0]?.backdropUrl, 's1440');
    const genres = (content.genres || []).map((g) => g.translation || g.shortName).filter(Boolean).slice(0, 4);
    const scoring = content.scoring || {};
    const credits = content.credits || [];
    const cast = credits.filter((c) => c.role === 'ACTOR').map((c) => c.name).slice(0, 6);
    const directors = credits.filter((c) => c.role === 'DIRECTOR').map((c) => c.name).slice(0, 2);
    const ytClip = (content.clips || []).find((c) => c.provider === 'YOUTUBE' && c.externalId);

    const releaseYear = content.originalReleaseYear || null;
    const exactDate = content.originalReleaseDate && /^\d{4}-\d{2}-\d{2}$/.test(content.originalReleaseDate)
      ? content.originalReleaseDate
      : (releaseYear ? `${releaseYear}-01-01` : null);
    const movieReleaseLabel = formatSearchReleaseDate(content.originalReleaseDate, releaseYear);
    const movieReleaseTimestampMs = exactDate ? Date.parse(`${exactDate}T00:00:00+05:30`) : 0;

    const imdbScore = scoring?.imdbScore ? Number(Number(scoring.imdbScore).toFixed(1)) : null;
    const imdbVotes = scoring?.imdbVotes || null;
    const tmdbScore = scoring?.tmdbScore ? Number(Number(scoring.tmdbScore).toFixed(1)) : null;
    const popularity = scoring?.tmdbPopularity || 0;

    const rating = Number(imdbScore || tmdbScore || 0);
    const votes = Number(imdbVotes || 0);
    const voteConf = votes > 0 ? Math.log10(votes + 1) : (popularity > 0 ? Math.log10(popularity * 15 + 1) : 0);
    const fameScore = Number(
      ((rating > 0 ? rating * 10 + rating * voteConf * 3.5 : 0) +
        (popularity > 0 ? Math.log10(popularity + 1) * 14 : 0) +
        (votes >= 5000 ? 18 : (votes >= 1000 ? 10 : 0))).toFixed(2)
    );

    const langInfo = inferSearchLanguages(content, audioLanguages);
    const fullPath = content.fullPath || null;
    const productionCountries = (content.productionCountries || []).map((c) => String(c).toUpperCase());
    const synopsis = content.shortDescription || '';
    const genreTags = deriveGenreTags({
      genres,
      offers,
      productionCountries,
      audioLanguages,
      title: content.title,
      synopsis
    });

    results.push({
      id: `jw-${node.id}`,
      source: 'justwatch-search',
      isCatalogSearch: true,
      type: isSeries ? 'series' : 'movie',
      title: content.title,
      seasonLabel: isSeries ? 'Web Series' : null,
      displayTitle: content.title,
      originalTitle: content.originalTitle || content.title,
      synopsis,
      releaseYear,
      originalReleaseDate: content.originalReleaseDate || null,
      movieReleaseDate: exactDate,
      movieReleaseLabel,
      movieReleaseTimestampMs,
      runtimeMinutes: content.runtime || null,
      ageCertification: content.ageCertification || null,
      posterUrl,
      backdropUrl,
      genres,
      genreTags,
      imdbScore,
      imdbVotes,
      tmdbScore,
      popularity,
      fameScore,
      cast,
      directors,
      trailerUrl: ytClip ? `https://www.youtube.com/watch?v=${ytClip.externalId}` : null,
      productionCountries,
      audioLanguages,
      subtitleLanguages,
      offers,
      primaryPlatformId: offers[0]?.platformId || null,
      externalIds: {
        imdbId: content.externalIds?.imdbId || null,
        tmdbId: content.externalIds?.tmdbId ? String(content.externalIds.tmdbId).split(':')[0] : null
      },
      justwatchUrl: fullPath ? `https://www.justwatch.com${fullPath}` : null,
      releaseDateIST: exactDate || '',
      releaseTimeIST: offers.length > 0 ? 'Streaming Now' : 'Catalog',
      shortDate: movieReleaseLabel || (releaseYear ? String(releaseYear) : 'Catalog'),
      dayLabel: movieReleaseLabel ? `Released · ${movieReleaseLabel}` : 'Catalog Match',
      releaseTimestampMs: movieReleaseTimestampMs,
      ...langInfo
    });
  }

  return results;
}
