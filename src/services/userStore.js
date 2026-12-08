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

export function sanitizeLibrary(raw) {
  const lib = emptyLibrary();
  if (!raw || typeof raw !== 'object') return lib;
  for (const key of ['wishlist', 'liked', 'watched']) {
    if (raw[key] && typeof raw[key] === 'object' && !Array.isArray(raw[key])) {
      lib[key] = raw[key];
    }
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
