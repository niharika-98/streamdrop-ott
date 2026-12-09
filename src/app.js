import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import compression from 'compression';
import { getLiveIndiaReleases } from './services/releases.js';
import { searchJustWatchIndia } from './services/justwatch.js';
import { verifyTmdbKey } from './services/tmdb.js';
import {
  hashPassword,
  normalizeEmail,
  signSessionToken,
  verifyPassword,
  verifySessionToken
} from './services/auth.js';
import {
  emptyLibrary,
  getSyncMode,
  getUserRecord,
  sanitizeLibrary,
  saveUserRecord
} from './services/userStore.js';
import { formatISTNow } from './utils/ist.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

const app = express();
app.disable('x-powered-by');
app.use(compression());
app.use(express.json({ limit: '512kb' }));

// Enforce strict no-store headers + CORS (for Capacitor native mobile app shells) on all API routes
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-TMDB-Key, Authorization');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

function extractBearerUser(req) {
  const auth = req.headers.authorization || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  return verifySessionToken(match[1].trim());
}

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'StreamDrop India OTT',
    ist: formatISTNow(),
    syncMode: getSyncMode(),
    serverTmdbConfigured: Boolean(process.env.TMDB_API_KEY)
  });
});

app.post('/api/auth/signup', async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const password = String(req.body?.password || '');
    const name = String(req.body?.name || '').trim() || email.split('@')[0];
    const initialLibrary = sanitizeLibrary(req.body?.library);

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (password.length < 4) {
      return res.status(400).json({ error: 'Password must be at least 4 characters.' });
    }

    const syncMode = getSyncMode();
    if (syncMode !== 'device-sync') {
      const existing = await getUserRecord(email);
      if (existing) {
        return res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
      }
      await saveUserRecord(email, {
        email,
        name,
        passwordHash: hashPassword(password),
        library: initialLibrary,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
    }

    const token = signSessionToken({ email, name });
    res.json({
      user: { email, name },
      token,
      library: initialLibrary,
      syncMode
    });
  } catch (err) {
    res.status(500).json({ error: err?.message || 'Sign up failed' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const password = String(req.body?.password || '');

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const syncMode = getSyncMode();
    if (syncMode !== 'device-sync') {
      const record = await getUserRecord(email);
      if (!record || !verifyPassword(password, record.passwordHash)) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }
      const token = signSessionToken({ email: record.email, name: record.name });
      return res.json({
        user: { email: record.email, name: record.name },
        token,
        library: sanitizeLibrary(record.library),
        syncMode
      });
    }

    // Stateless Vercel mode without KV: client validates & merges local profile
    const name = String(req.body?.name || '').trim() || email.split('@')[0];
    const token = signSessionToken({ email, name });
    res.json({
      user: { email, name },
      token,
      library: null,
      syncMode
    });
  } catch (err) {
    res.status(500).json({ error: err?.message || 'Login failed' });
  }
});

app.get('/api/auth/me', async (req, res) => {
  const session = extractBearerUser(req);
  if (!session) return res.status(401).json({ error: 'Not signed in' });

  const syncMode = getSyncMode();
  let library = null;
  if (syncMode !== 'device-sync') {
    const record = await getUserRecord(session.email);
    library = record ? sanitizeLibrary(record.library) : emptyLibrary();
  }
  res.json({ user: session, library, syncMode });
});

app.put('/api/user/library', async (req, res) => {
  const session = extractBearerUser(req);
  if (!session) return res.status(401).json({ error: 'Sign in required' });

  const library = sanitizeLibrary(req.body?.library);
  const syncMode = getSyncMode();
  if (syncMode !== 'device-sync') {
    const record = await getUserRecord(session.email);
    if (record) {
      record.library = library;
      record.updatedAt = new Date().toISOString();
      await saveUserRecord(session.email, record);
    }
  }
  res.json({ ok: true, syncMode, updatedAt: new Date().toISOString() });
});

app.get('/api/releases', async (req, res) => {
  try {
    const days = Math.max(1, Math.min(30, parseInt(req.query.days, 10) || 14));
    const sort = ['famous', 'release', 'ott'].includes(req.query.sort) ? req.query.sort : 'famous';
    const tmdbApiKey = typeof req.headers['x-tmdb-key'] === 'string'
      ? req.headers['x-tmdb-key'].trim()
      : '';

    const data = await getLiveIndiaReleases({ days, tmdbApiKey, sort });
    res.json(data);
  } catch (err) {
    console.error('[StreamDrop] /api/releases failed:', err);
    res.status(502).json({
      error: 'Unable to fetch live India OTT drops from JustWatch right now.',
      detail: err?.message || 'Upstream error',
      fetchedAt: formatISTNow()
    });
  }
});

app.get('/api/search', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) {
      return res.json({ query: q, totalCount: 0, results: [] });
    }
    const results = await searchJustWatchIndia(q, { limit: 24 });
    res.json({
      query: q,
      totalCount: results.length,
      results
    });
  } catch (err) {
    console.error('[StreamDrop] /api/search failed:', err);
    res.status(502).json({
      error: 'Unable to search India OTT catalog right now.',
      detail: err?.message || 'Upstream error'
    });
  }
});

app.post('/api/tmdb/verify', async (req, res) => {
  try {
    const apiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
    const result = await verifyTmdbKey(apiKey);
    res.status(result.valid ? 200 : 400).json(result);
  } catch (err) {
    res.status(500).json({ valid: false, message: err?.message || 'Verification failed' });
  }
});

// Ensure Service Worker is never aggressively cached
app.get('/sw.js', (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Service-Worker-Allowed', '/');
  res.sendFile(path.join(PUBLIC_DIR, 'sw.js'));
});

app.get('/manifest.webmanifest', (req, res) => {
  res.type('application/manifest+json');
  res.sendFile(path.join(PUBLIC_DIR, 'manifest.webmanifest'));
});

// Static assets
app.use(express.static(PUBLIC_DIR, {
  index: 'index.html',
  maxAge: '1h',
  setHeaders(res, filePath) {
    if (filePath.endsWith('.html') || filePath.endsWith('.css') || filePath.endsWith('.js')) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  }
}));

// SPA fallback for deep-linked URLs
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'API route not found' });
  }
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

export default app;
