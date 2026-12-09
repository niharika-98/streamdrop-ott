import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import compression from 'compression';
import { getLiveIndiaReleases } from './services/releases.js';
import { searchJustWatchIndia } from './services/justwatch.js';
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
import { createRateLimiter, securityHeaders } from './middleware/security.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(compression());
app.use(securityHeaders);

// Rate limiters per endpoint class
const authLimiter = createRateLimiter({
  name: 'auth',
  windowMs: 15 * 60 * 1000,
  max: 15,
  message: 'Too many sign-in attempts. Please wait a few minutes and try again.'
});
const searchLimiter = createRateLimiter({
  name: 'search',
  windowMs: 60 * 1000,
  max: 45,
  message: 'Searching too quickly. Please pause for a second.'
});
const releasesLimiter = createRateLimiter({
  name: 'releases',
  windowMs: 60 * 1000,
  max: 30,
  message: 'Too many refresh requests. Please wait a moment.'
});
const libraryLimiter = createRateLimiter({
  name: 'library',
  windowMs: 60 * 1000,
  max: 60
});

// Strict no-store headers on all API routes; lock down CORS to same-origin (or explicit ALLOWED_ORIGINS)
const ALLOWED_ORIGINS = new Set(
  (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
);

app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');

  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

const smallJson = express.json({ limit: '16kb' });
const libraryJson = express.json({ limit: '256kb' });

function sanitizeDisplayName(raw, fallbackEmail) {
  const cleaned = String(raw || '')
    .replace(/[<>"'`\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, 40);
  if (cleaned) return cleaned;
  return String(fallbackEmail || 'user').split('@')[0].slice(0, 32);
}

function extractBearerUser(req) {
  const auth = req.headers.authorization || '';
  const match = auth.match(/^Bearer\s+([A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+)$/i);
  if (!match) return null;
  return verifySessionToken(match[1]);
}

app.get('/api/health', (req, res) => {
  res.json({ ok: true, status: 'healthy' });
});

app.post('/api/auth/signup', authLimiter, smallJson, async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const password = String(req.body?.password || '');
    const name = sanitizeDisplayName(req.body?.name, email);

    if (!email || email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (password.length < 6 || password.length > 128) {
      return res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
    }

    const initialLibrary = emptyLibrary();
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
      cloudSync: syncMode !== 'device-sync'
    });
  } catch {
    res.status(500).json({ error: 'Unable to create account right now. Please try again.' });
  }
});

app.post('/api/auth/login', authLimiter, smallJson, async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const password = String(req.body?.password || '');

    if (!email || email.length > 120 || !password || password.length > 128) {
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
        cloudSync: true
      });
    }

    const name = sanitizeDisplayName(req.body?.name, email);
    const token = signSessionToken({ email, name });
    res.json({
      user: { email, name },
      token,
      library: null,
      cloudSync: false
    });
  } catch {
    res.status(500).json({ error: 'Unable to sign in right now. Please try again.' });
  }
});

app.get('/api/auth/me', libraryLimiter, async (req, res) => {
  const session = extractBearerUser(req);
  if (!session) return res.status(401).json({ error: 'Not signed in' });

  const syncMode = getSyncMode();
  let library = null;
  if (syncMode !== 'device-sync') {
    const record = await getUserRecord(session.email);
    library = record ? sanitizeLibrary(record.library) : emptyLibrary();
  }
  res.json({ user: session, library, cloudSync: syncMode !== 'device-sync' });
});

app.put('/api/user/library', libraryLimiter, libraryJson, async (req, res) => {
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
  res.json({ ok: true, cloudSync: syncMode !== 'device-sync' });
});

app.get('/api/releases', releasesLimiter, async (req, res) => {
  try {
    const days = Math.max(1, Math.min(30, parseInt(req.query.days, 10) || 14));
    const sort = ['famous', 'release', 'ott'].includes(req.query.sort) ? req.query.sort : 'famous';

    const data = await getLiveIndiaReleases({ days, sort });
    res.json(data);
  } catch (err) {
    console.error('[StreamDrop] /api/releases failed:', err?.message || err);
    res.status(502).json({
      error: 'Unable to load latest releases right now. Please try again shortly.'
    });
  }
});

app.get('/api/search', searchLimiter, async (req, res) => {
  try {
    const q = String(req.query.q || '')
      .replace(/[\u0000-\u001F\u007F]/g, '')
      .trim()
      .slice(0, 80);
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
    console.error('[StreamDrop] /api/search failed:', err?.message || err);
    res.status(502).json({
      error: 'Unable to search titles right now. Please try again.'
    });
  }
});

// Service Worker & Web Manifest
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
  dotfiles: 'ignore',
  setHeaders(res, filePath) {
    if (filePath.endsWith('.html') || filePath.endsWith('.css') || filePath.endsWith('.js')) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  }
}));

// SPA fallback for deep-linked URLs
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'Not found' });
  }
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

// Clean global error handler (never leaks stack traces or internal library errors)
app.use((err, req, res, _next) => {
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request payload is too large.' });
  }
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ error: 'Invalid request format.' });
  }
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});

export default app;
