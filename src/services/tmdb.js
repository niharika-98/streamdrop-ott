import { PLATFORM_BY_ID, buildDirectLinks } from '../config/platforms.js';
import { getISTDateString, getRecentISTDates } from '../utils/ist.js';

const TMDB_BASE = 'https://api.themoviedb.org/3';
const TMDB_IMG_BASE = 'https://image.tmdb.org/t/p';

function buildTmdbRequest(path, apiKey, params = {}) {
  const url = new URL(`${TMDB_BASE}${path}`);
  const isBearer = apiKey.length > 45 && apiKey.includes('.');
  const headers = { Accept: 'application/json' };

  if (isBearer) {
    headers.Authorization = `Bearer ${apiKey}`;
  } else {
    url.searchParams.set('api_key', apiKey);
  }

  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') {
      url.searchParams.set(k, String(v));
    }
  }

  return { url: url.toString(), headers };
}

async function tmdbFetch(path, apiKey, params = {}, timeoutMs = 5000) {
  const { url, headers } = buildTmdbRequest(path, apiKey, params);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, { headers, cache: 'no-store', signal: controller.signal });
    if (!res.ok) {
      throw new Error(`TMDB HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function verifyTmdbKey(apiKey) {
  if (!apiKey || typeof apiKey !== 'string' || apiKey.trim().length < 10) {
    return { valid: false, message: 'Please enter a valid TMDB v3 API key or v4 Read Access Token.' };
  }
  try {
    const data = await tmdbFetch('/configuration', apiKey.trim(), {}, 5000);
    return {
      valid: Boolean(data?.images?.secure_base_url),
      message: 'TMDB API key verified. Enhanced metadata & ETV Win discovery enabled.'
    };
  } catch (err) {
    return {
      valid: false,
      message: `TMDB verification failed (${err.message}). Check your API key or Read Access Token.`
    };
  }
}

/**
 * Optional TMDB enhancement:
 * 1. Fetches live India OTT releases for ETV Win (provider 2315) & regional Telugu/Hindi providers.
 * 2. Enriches newest JustWatch items with TMDB original_language, trailers, and crisp artwork.
 */
export async function enrichWithTmdb(items, apiKey, days = 14) {
  const cleanKey = (apiKey || '').trim();
  if (!cleanKey) return { items, tmdbActive: false, tmdbAddedCount: 0 };

  const recentDates = getRecentISTDates(days);
  const minDate = recentDates[recentDates.length - 1];
  const maxDate = getISTDateString();

  // 1. Discover ETV Win + Aha + Sun NXT India catalog via TMDB Watch Providers (IN)
  const extraProviders = [
    { platformId: 'etv', tmdbId: 2315, defaultLang: 'te' },
    { platformId: 'aha', tmdbId: 532, defaultLang: 'te' },
    { platformId: 'snx', tmdbId: 309, defaultLang: 'te' }
  ];

  const existingTmdbIds = new Set(items.map((it) => it.externalIds?.tmdbId).filter(Boolean));
  const tmdbDiscovered = [];

  await Promise.allSettled(
    extraProviders.flatMap((prov) =>
      ['movie', 'tv'].map(async (mediaType) => {
        try {
          const endpoint = mediaType === 'movie' ? '/discover/movie' : '/discover/tv';
          const data = await tmdbFetch(endpoint, cleanKey, {
            watch_region: 'IN',
            with_watch_providers: prov.tmdbId,
            sort_by: mediaType === 'movie' ? 'primary_release_date.desc' : 'first_air_date.desc',
            'primary_release_date.gte': mediaType === 'movie' ? minDate : undefined,
            'primary_release_date.lte': mediaType === 'movie' ? maxDate : undefined,
            'first_air_date.gte': mediaType === 'tv' ? minDate : undefined,
            'first_air_date.lte': mediaType === 'tv' ? maxDate : undefined,
            page: 1
          }, 4500);

          const plat = PLATFORM_BY_ID[prov.platformId];
          for (const r of (data?.results || []).slice(0, 8)) {
            const idStr = String(r.id);
            if (existingTmdbIds.has(idStr)) continue;
            const origLang = (r.original_language || prov.defaultLang).toLowerCase();
            if (!['te', 'en', 'hi'].includes(origLang)) continue;

            const title = r.title || r.name;
            if (!title) continue;
            const rawDate = r.release_date || r.first_air_date || '';
            if (!rawDate || rawDate < minDate || rawDate > maxDate) continue;
            const dropDate = rawDate;

            const links = buildDirectLinks({
              platformId: prov.platformId,
              webUrl: plat.searchUrl(title),
              title
            });

            existingTmdbIds.add(idStr);
            tmdbDiscovered.push({
              id: `tmdb-${mediaType}-${r.id}`,
              source: 'tmdb',
              type: mediaType === 'tv' ? 'series' : 'movie',
              title,
              seasonLabel: mediaType === 'tv' ? 'Web Series' : null,
              displayTitle: title,
              originalTitle: r.original_title || r.original_name || title,
              synopsis: r.overview || '',
              releaseYear: rawDate ? Number(rawDate.slice(0, 4)) : null,
              originalReleaseDate: rawDate || null,
              runtimeMinutes: null,
              ageCertification: null,
              posterUrl: r.poster_path ? `${TMDB_IMG_BASE}/w500${r.poster_path}` : null,
              backdropUrl: r.backdrop_path ? `${TMDB_IMG_BASE}/w1280${r.backdrop_path}` : null,
              genres: [],
              imdbScore: null,
              imdbVotes: null,
              tmdbScore: r.vote_average ? Number(Number(r.vote_average).toFixed(1)) : null,
              popularity: r.popularity || 0,
              cast: [],
              directors: [],
              trailerUrl: null,
              productionCountries: origLang === 'en' ? ['US'] : ['IN'],
              audioLanguages: [origLang],
              subtitleLanguages: ['en'],
              tmdbOriginalLanguage: origLang,
              offers: [
                {
                  platformId: prov.platformId,
                  platformName: plat.name,
                  shortLabel: plat.shortLabel,
                  color: plat.color,
                  textColor: plat.textColor,
                  monetizationType: 'FLATRATE',
                  quality: 'HD',
                  audioLanguages: [origLang],
                  subtitleLanguages: ['en'],
                  ...links
                }
              ],
              primaryPlatformId: prov.platformId,
              externalIds: { imdbId: null, tmdbId: idStr },
              justwatchUrl: null,
              dropDateIST: dropDate,
              _orderIndex: 15
            });
          }
        } catch {
          // Skip provider quietly if TMDB fails
        }
      })
    )
  );

  // 2. Enrich top 18 JustWatch titles that have a tmdbId (original_language, trailer, missing artwork)
  const toEnrich = items.filter((it) => it.externalIds?.tmdbId).slice(0, 18);
  await Promise.allSettled(
    toEnrich.map(async (item) => {
      try {
        const path = item.type === 'series'
          ? `/tv/${item.externalIds.tmdbId}`
          : `/movie/${item.externalIds.tmdbId}`;
        const detail = await tmdbFetch(path, cleanKey, { append_to_response: 'videos' }, 3500);
        if (detail?.original_language) {
          item.tmdbOriginalLanguage = detail.original_language.toLowerCase().slice(0, 2);
        }
        if (!item.posterUrl && detail?.poster_path) {
          item.posterUrl = `${TMDB_IMG_BASE}/w500${detail.poster_path}`;
        }
        if (!item.backdropUrl && detail?.backdrop_path) {
          item.backdropUrl = `${TMDB_IMG_BASE}/w1280${detail.backdrop_path}`;
        }
        if (!item.synopsis && detail?.overview) {
          item.synopsis = detail.overview;
        }
        if (!item.trailerUrl && detail?.videos?.results?.length) {
          const trailer = detail.videos.results.find(
            (v) => v.site === 'YouTube' && (v.type === 'Trailer' || v.type === 'Teaser')
          );
          if (trailer?.key) {
            item.trailerUrl = `https://www.youtube.com/watch?v=${trailer.key}`;
          }
        }
      } catch {
        // Non-fatal
      }
    })
  );

  return {
    items: [...items, ...tmdbDiscovered],
    tmdbActive: true,
    tmdbAddedCount: tmdbDiscovered.length
  };
}
