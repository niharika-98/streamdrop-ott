import { JW_SHORT_NAMES, JW_ALIAS_MAP, REGIONAL_JW_SHORT_NAMES, PLATFORM_BY_ID, buildDirectLinks } from '../config/platforms.js';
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

  return {
    id: `jw-${node.id}`,
    source: 'justwatch',
    type: isSeason ? 'series' : 'movie',
    title: baseTitle,
    seasonLabel,
    displayTitle,
    originalTitle,
    synopsis: content.shortDescription || showContent?.shortDescription || '',
    releaseYear,
    originalReleaseDate,
    runtimeMinutes: content.runtime || null,
    ageCertification: content.ageCertification || showContent?.ageCertification || null,
    posterUrl,
    backdropUrl,
    genres,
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

  // Also fetch regional India OTT supplements in parallel so Aha, Sun NXT, ZEE5, SonyLIV & Apple TV+ stay richly represented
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
