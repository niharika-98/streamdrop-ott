import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const LOCAL_DATA_FILE = path.resolve(__dirname, '..', '..', 'data', 'users.json');

const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
const HAS_CLOUD_KV = Boolean(KV_URL && KV_TOKEN);
const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);

export function getSyncMode() {
  if (HAS_CLOUD_KV) return 'cloud-kv';
  if (!IS_SERVERLESS) return 'server-file';
  return 'device-sync';
}

export function emptyLibrary() {
  return { wishlist: {}, liked: {}, watched: {} };
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const MAX_ITEMS_PER_BUCKET = 300;

function isSafeHttpsUrl(url) {
  if (typeof url !== 'string' || url.length > 1000) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'https:';
  } catch {
    return false;
  }
}

function sanitizeSavedRelease(id, raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const cleanId = String(id || raw.id || '').slice(0, 64);
  if (!cleanId || FORBIDDEN_KEYS.has(cleanId)) return null;

  const offers = Array.isArray(raw.offers)
    ? raw.offers.slice(0, 8).map((o) => {
        if (!o || typeof o !== 'object') return null;
        return {
          platformId: String(o.platformId || '').slice(0, 16),
          platformName: String(o.platformName || '').slice(0, 48),
          shortLabel: String(o.shortLabel || '').slice(0, 32),
          color: /^#[0-9a-fA-F]{3,8}$/.test(String(o.color || '')) ? String(o.color) : '#2B2B36',
          textColor: /^#[0-9a-fA-F]{3,8}$/.test(String(o.textColor || '')) ? String(o.textColor) : '#FFFFFF',
          monetizationType: String(o.monetizationType || 'FLATRATE').slice(0, 16),
          quality: String(o.quality || 'HD').slice(0, 8),
          webUrl: isSafeHttpsUrl(o.webUrl) ? o.webUrl : '',
          appUri: typeof o.appUri === 'string' ? o.appUri.slice(0, 500) : '',
          iosUri: typeof o.iosUri === 'string' ? o.iosUri.slice(0, 500) : '',
          androidIntent: typeof o.androidIntent === 'string' ? o.androidIntent.slice(0, 700) : ''
        };
      }).filter((o) => o && o.webUrl)
    : [];

  return {
    id: cleanId,
    type: raw.type === 'series' ? 'series' : 'movie',
    title: String(raw.title || '').slice(0, 140),
    seasonLabel: raw.seasonLabel ? String(raw.seasonLabel).slice(0, 48) : null,
    displayTitle: String(raw.displayTitle || raw.title || '').slice(0, 180),
    originalTitle: raw.originalTitle ? String(raw.originalTitle).slice(0, 160) : '',
    synopsis: String(raw.synopsis || '').slice(0, 600),
    releaseYear: Number.isFinite(Number(raw.releaseYear)) ? Number(raw.releaseYear) : null,
    movieReleaseDate: typeof raw.movieReleaseDate === 'string' ? raw.movieReleaseDate.slice(0, 16) : null,
    movieReleaseLabel: typeof raw.movieReleaseLabel === 'string' ? raw.movieReleaseLabel.slice(0, 32) : null,
    movieReleaseTimestampMs: Number.isFinite(Number(raw.movieReleaseTimestampMs)) ? Number(raw.movieReleaseTimestampMs) : 0,
    posterUrl: isSafeHttpsUrl(raw.posterUrl) ? raw.posterUrl : null,
    backdropUrl: isSafeHttpsUrl(raw.backdropUrl) ? raw.backdropUrl : null,
    genres: Array.isArray(raw.genres) ? raw.genres.slice(0, 6).map((g) => String(g).slice(0, 32)) : [],
    genreTags: Array.isArray(raw.genreTags) ? raw.genreTags.slice(0, 8).map((g) => String(g).slice(0, 24)) : [],
    imdbScore: Number.isFinite(Number(raw.imdbScore)) ? Number(raw.imdbScore) : null,
    imdbVotes: Number.isFinite(Number(raw.imdbVotes)) ? Number(raw.imdbVotes) : null,
    tmdbScore: Number.isFinite(Number(raw.tmdbScore)) ? Number(raw.tmdbScore) : null,
    fameScore: Number.isFinite(Number(raw.fameScore)) ? Number(raw.fameScore) : 0,
    languages: Array.isArray(raw.languages) ? raw.languages.slice(0, 4).map((l) => String(l).slice(0, 8)) : ['en'],
    languageNames: Array.isArray(raw.languageNames) ? raw.languageNames.slice(0, 4).map((l) => String(l).slice(0, 20)) : ['English'],
    offers,
    primaryPlatformId: offers[0]?.platformId || null,
    releaseDateIST: typeof raw.releaseDateIST === 'string' ? raw.releaseDateIST.slice(0, 16) : '',
    releaseTimeIST: typeof raw.releaseTimeIST === 'string' ? raw.releaseTimeIST.slice(0, 24) : '',
    shortDate: typeof raw.shortDate === 'string' ? raw.shortDate.slice(0, 24) : '',
    dayLabel: typeof raw.dayLabel === 'string' ? raw.dayLabel.slice(0, 40) : '',
    releaseTimestampMs: Number.isFinite(Number(raw.releaseTimestampMs)) ? Number(raw.releaseTimestampMs) : 0,
    _savedAt: Number.isFinite(Number(raw._savedAt)) ? Number(raw._savedAt) : Date.now()
  };
}

export function sanitizeLibrary(raw) {
  const lib = emptyLibrary();
  if (!raw || typeof raw !== 'object') return lib;
  for (const key of ['wishlist', 'liked', 'watched']) {
    const bucket = raw[key];
    if (!bucket || typeof bucket !== 'object' || Array.isArray(bucket)) continue;
    const cleanBucket = Object.create(null);
    let count = 0;
    for (const [itemId, itemVal] of Object.entries(bucket)) {
      if (count >= MAX_ITEMS_PER_BUCKET) break;
      if (FORBIDDEN_KEYS.has(itemId)) continue;
      const cleanItem = sanitizeSavedRelease(itemId, itemVal);
      if (cleanItem) {
        cleanBucket[cleanItem.id] = cleanItem;
        count++;
      }
    }
    lib[key] = { ...cleanBucket };
  }
  return lib;
}

async function kvCommand(args) {
  const res = await fetch(KV_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${KV_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(args),
    cache: 'no-store'
  });
  if (!res.ok) throw new Error(`KV HTTP ${res.status}`);
  const data = await res.json();
  return data.result;
}

async function readLocalDb() {
  try {
    const text = await fs.readFile(LOCAL_DATA_FILE, 'utf8');
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function writeLocalDb(db) {
  await fs.mkdir(path.dirname(LOCAL_DATA_FILE), { recursive: true });
  await fs.writeFile(LOCAL_DATA_FILE, JSON.stringify(db, null, 2), 'utf8');
}

export async function getUserRecord(email) {
  if (HAS_CLOUD_KV) {
    try {
      const raw = await kvCommand(['GET', `sd:user:${email}`]);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }
  if (!IS_SERVERLESS) {
    const db = await readLocalDb();
    return db[email] || null;
  }
  return null;
}

export async function saveUserRecord(email, record) {
  if (HAS_CLOUD_KV) {
    await kvCommand(['SET', `sd:user:${email}`, JSON.stringify(record)]);
    return true;
  }
  if (!IS_SERVERLESS) {
    const db = await readLocalDb();
    db[email] = record;
    await writeLocalDb(db);
    return true;
  }
  // On Vercel serverless without KV configured, client localStorage persists account state
  return false;
}
