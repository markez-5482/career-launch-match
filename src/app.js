// Builds the Express app. Kept separate from server.js so tests can create it with their own database.
import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import { config, ROOT } from './config.js';
import { pool as defaultPool } from './db.js';
import { HttpError } from './http.js';
import { loadUser, csrfGuard } from './middleware/auth.js';
import { authRoutes } from './routes/auth.js';
import { publicRoutes } from './routes/public.js';
import { studentRoutes, notificationRoutes } from './routes/student.js';
import { employerRoutes } from './routes/employer.js';
import { adminRoutes } from './routes/admin.js';

export function createApp({ db = defaultPool, fetchImpl } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy ? 1 : false);
  // Once the site has its own domain (PUBLIC_URL), send visitors from the host's default address there
  const canonical = (() => { try { return new URL(config.publicUrl); } catch { return null; } })();
  if (config.isProd && canonical && !/\.herokuapp\.com$|\.onrender\.com$|localhost/.test(canonical.hostname)) {
    app.use((req, res, next) => {
      if ((req.method === 'GET' || req.method === 'HEAD') && /\.herokuapp\.com$|\.onrender\.com$/.test(req.hostname) && req.path !== '/healthz') {
        return res.redirect(301, `${canonical.origin}${req.originalUrl}`);
      }
      next();
    });
  }

  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'default-src': ["'self'"],
        'script-src': ["'self'"],
        'style-src': ["'self'", "'unsafe-inline'"],
        'font-src': ["'self'", 'data:'],
        'img-src': ["'self'", 'data:'],
        'connect-src': ["'self'"],
        'frame-src': ["'self'"],
        'frame-ancestors': ["'none'"],
        'form-action': ["'self'"],
        'object-src': ["'none'"],
        'upgrade-insecure-requests': config.isProd ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
    strictTransportSecurity: config.isProd,
  }));

  app.get('/healthz', async (_req, res) => {
    try { await db.query('select 1'); res.json({ ok: true }); } catch { res.status(503).json({ ok: false }); }
  });

  // ---------- API ----------
  const api = express.Router();
  api.use(express.json({ limit: '1mb' }));
  api.use(rateLimit({ windowMs: 60 * 1000, limit: 300, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many requests. Slow down a little.' } }));
  api.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  api.use(loadUser(db));
  api.use(csrfGuard);
  api.use('/auth', authRoutes(db));
  api.use('/', publicRoutes(db));
  api.use('/me', studentRoutes(db));
  api.use('/notifications', notificationRoutes(db));
  api.use('/employer', employerRoutes(db, { fetchImpl }));
  api.use('/admin', adminRoutes(db, { fetchImpl }));
  api.use((_req, _res, next) => next(new HttpError(404, 'Not found')));
  app.use('/api', api);

  // ---------- Website (single-page app) ----------
  const publicDir = path.join(ROOT, 'public');
  app.use(express.static(publicDir, { index: false, maxAge: config.isProd ? '1h' : 0 }));
  app.get('/{*splat}', (req, res, next) => {
    if (path.extname(req.path)) return next(); // missing asset -> 404
    res.set('Cache-Control', 'no-cache');
    res.sendFile(path.join(publicDir, 'index.html'));
  });
  app.use((_req, res) => res.status(404).type('text/plain').send('Not found')); // missing files

  // ---------- Errors ----------
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    const status = err.status || err.statusCode || 500;
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request body is not valid JSON.' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'That request is too large. Shorten the text or use a smaller file.' });
    if (status >= 500) {
      console.error(`[error] ${req.method} ${req.originalUrl}`, err);
      return res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
    }
    if (!req.originalUrl.startsWith('/api')) return res.status(status).send('Not found');
    res.status(status).json({ error: err.message, ...(err.details || {}) });
  });

  return app;
}
