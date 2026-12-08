import app from '../src/app.js';

/**
 * Vercel Serverless Express Adapter.
 * Rewrites in vercel.json route /api/* directly to this handler.
 */
export default function handler(req, res) {
  return app(req, res);
}
