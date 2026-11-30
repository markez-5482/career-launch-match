// Builds the Express app. Kept separate from server.js so tests can create it with their own database.
import express from 'express';
import helmet from 'helmet';
import compression from 'compression';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import querystring from 'node:querystring';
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
  // PostgreSQL refuses the "null" character (%00) in text, which turned an odd search into an error page. Drop it.
  app.set('query parser', (str) => querystring.parse(String(str).replace(/%00/gi, '')));
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy ? 1 : false);
  // Live site: always use https (the host's router tells us how the visitor connected)
  if (config.isProd && config.trustProxy && config.forceHttps) {
    app.use((req, res, next) => {
      if (req.secure || req.path === '/healthz') return next();
      if (req.method === 'GET' || req.method === 'HEAD') return res.redirect(301, `https://${req.get('host')}${req.originalUrl}`);
      res.status(403).json({ error: 'Please use the https:// address.' });
    });
  }
  app.use(compression()); // smaller pages and scripts over the network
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
  api.use((req, _res, next) => { if (req.body && typeof req.body === 'object') req.body = dropNulls(req.body); next(); });
  api.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  api.use(loadUser(db));
  // Signed-in people each get their own allowance, so a whole campus on one Wi-Fi address isn't slowed down together
  api.use(rateLimit({
    windowMs: 60 * 1000, limit: (req) => (req.user ? 300 : 600), standardHeaders: 'draft-8', legacyHeaders: false,
    keyGenerator: (req) => (req.user ? `u:${req.user.id}` : `ip:${ipKeyGenerator(req.ip || '')}`),
    message: { error: 'Too many requests. Slow down a little.' },
  }));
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
  // The page shell, with this site's own address filled in (link previews need full addresses)
  let shellCache = null;
  const shell = () => {
    if (shellCache && config.isProd) return shellCache;
    shellCache = readFileSync(path.join(publicDir, 'index.html'), 'utf8').replaceAll('%PUBLIC_URL%', config.publicUrl);
    return shellCache;
  };

  // Search engines: public pages and open jobs are listed; private pages are left out
  const PRIVATE = ['/api/', '/admin', '/employer$', '/employer/', '/profile', '/saved', '/tracker', '/notifications', '/account', '/reset-password', '/verify-email'];
  app.get('/index.html', (_req, res) => res.redirect(301, '/'));
  app.get('/robots.txt', (_req, res) => {
    res.type('text/plain').set('Cache-Control', 'public, max-age=86400')
      .send(`User-agent: *\n${PRIVATE.map((p) => `Disallow: ${p}`).join('\n')}\n\nSitemap: ${config.publicUrl}/sitemap.xml\n`);
  });
  app.get('/sitemap.xml', async (_req, res, next) => {
    try {
      const { rows } = await db.query(
        `select id, to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD') as day from jobs
          where status = 'open' and duplicate_of is null order by updated_at desc limit 5000`);
      const url = (loc, day) => `<url><loc>${config.publicUrl}${loc}</loc>${day ? `<lastmod>${day}</lastmod>` : ''}</url>`;
      const body = ['/', '/jobs', '/about', '/employers', '/privacy', '/terms'].map((p) => url(p)).concat(rows.map((r) => url(`/jobs/${r.id}`, r.day)));
      res.type('application/xml').set('Cache-Control', 'public, max-age=3600')
        .send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${body.join('')}</urlset>\n`);
    } catch (err) { next(err); }
  });
  // Scripts and styles are re-checked on every visit (a quick "not changed" answer), so a new version is never
  // mixed with old files. Fonts and images rarely change and are kept for a week.
  app.use(express.static(publicDir, {
    index: false,
    setHeaders: (res, file) => {
      res.set('Cache-Control', /[\\/](fonts|img)[\\/]/.test(file) ? 'public, max-age=604800' : 'no-cache');
    },
  }));
  app.get('/{*splat}', (req, res, next) => {
    if (path.extname(req.path)) return next(); // missing asset -> 404
    res.set('Cache-Control', 'no-cache').type('html').send(shell());
  });
  app.use((_req, res) => res.status(404).type('text/plain').send('Not found')); // missing files

  // ---------- Errors ----------
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    const status = err.status || err.statusCode || 500;
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request body is not valid JSON.' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'That request is too large. Shorten the text or use a smaller file.' });
    if (err.code === '23505') return res.status(409).json({ error: 'That already exists. Refresh the page to see it.' });
    if (status >= 500) {
      console.error(`[error] ${req.method} ${req.originalUrl}`, err);
      return res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
    }
    if (!req.originalUrl.startsWith('/api')) return res.status(status).send('Not found');
    res.status(status).json({ error: err.message, ...(err.details || {}) });
  });

  return app;
}

// Removes the "null" character from every string in a request body (PostgreSQL can't store it)
function dropNulls(v) {
  if (typeof v === 'string') return v.includes('\u0000') ? v.replace(/\u0000/g, '') : v;
  if (Array.isArray(v)) return v.map(dropNulls);
  if (v && typeof v === 'object') { for (const k of Object.keys(v)) v[k] = dropNulls(v[k]); return v; }
  return v;
}
