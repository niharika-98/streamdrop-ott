export const GENRE_CATALOG = [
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

export const GENRE_LABEL_MAP = Object.fromEntries(GENRE_CATALOG.map((g) => [g.id, g.label]));

/**
 * Derives normalized filterable genreTags (including composite tags like Anime & Rom-Com)
 * from JustWatch genre strings, platform offers, production countries, and audio tracks.
 */
export function deriveGenreTags({
  genres = [],
  offers = [],
  productionCountries = [],
  audioLanguages = [],
  title = '',
  synopsis = ''
} = {}) {
  const tags = new Set();
  const rawLower = genres.map((g) => String(g || '').toLowerCase());
  const text = `${title} ${synopsis}`.toLowerCase();

  let hasRomance = false;
  let hasComedy = false;
  let hasAnimation = false;

  for (const g of rawLower) {
    if (g.includes('action') || g.includes('adventure') || g.includes('war') || g.includes('western')) {
      tags.add('action');
    }
    if (g.includes('thriller') || g.includes('mystery')) {
      tags.add('thriller');
    }
    if (g.includes('comedy')) {
      tags.add('comedy');
      hasComedy = true;
    }
    if (g.includes('romance') || g.includes('romantic')) {
      tags.add('romance');
      hasRomance = true;
    }
    if (g.includes('drama')) {
      tags.add('drama');
    }
    if (g.includes('science-fiction') || g.includes('sci-fi') || g.includes('scifi')) {
      tags.add('scifi');
    }
    if (g.includes('fantasy')) {
      tags.add('fantasy');
    }
    if (g.includes('crime')) {
      tags.add('crime');
    }
    if (g.includes('horror')) {
      tags.add('horror');
    }
    if (g.includes('animation') || g.includes('anime')) {
      tags.add('animation');
      hasAnimation = true;
    }
    if (g.includes('kids') || g.includes('family')) {
      tags.add('family');
    }
    if (g.includes('documentary') || g.includes('history')) {
      tags.add('documentary');
    }
    if (g.includes('reality') || g.includes('talk')) {
      tags.add('reality');
    }
    if (g.includes('sport') || g.includes('music')) {
      tags.add('sports');
    }
  }

  // Composite tag: Rom-Com (Romance + Comedy, or explicit rom-com mention)
  if ((hasRomance && hasComedy) || /\b(rom-?com|romantic comedy)\b/i.test(text)) {
    tags.add('romcom');
  }

  // Composite tag: Anime (Crunchyroll OR Japanese animation OR explicit anime cue)
  const onCrunchyroll = (offers || []).some((o) => o.platformId === 'cru');
  const isJapanOrigin =
    (productionCountries || []).includes('JP') || (audioLanguages || []).includes('ja');
  if (onCrunchyroll || (hasAnimation && isJapanOrigin) || /\banime\b/i.test(text)) {
    tags.add('anime');
    if (onCrunchyroll) tags.add('animation');
  }

  // Return ordered according to GENRE_CATALOG priority (Anime & Rom-Com lead cleanly)
  return GENRE_CATALOG.map((g) => g.id).filter((id) => tags.has(id));
}
