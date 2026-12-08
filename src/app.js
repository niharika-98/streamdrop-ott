import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import compression from 'compression';
import { getLiveIndiaReleases } from './services/releases.js';
import { verifyTmdbKey } from './services/tmdb.js';
import { formatISTNow } from './utils/ist.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

const app = express();
app.disable('x-powered-by');
app.use(compression());
app.use(express.json({ limit: '64kb' }));

// Enforce strict no-store headers + CORS (for Capacitor native mobile app shells) on all API routes
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-TMDB-Key');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'StreamDrop India OTT',
    ist: formatISTNow(),
    serverTmdbConfigured: Boolean(process.env.TMDB_API_KEY)
  });
});

app.get('/api/releases', async (req, res) => {
  try {
    const days = Math.max(1, Math.min(30, parseInt(req.query.days, 10) || 14));
    const sort = req.query.sort === 'release' ? 'release' : 'ott';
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
