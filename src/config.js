// Central configuration. Values come from environment variables (see .env.example).
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Load .env automatically when present (Node 20.12+ has this built in)
const envFile = path.join(ROOT, process.env.CLM_ENV_FILE || '.env');
if (existsSync(envFile) && typeof process.loadEnvFile === 'function') {
  try { process.loadEnvFile(envFile); } catch { /* ignore malformed file; real env vars still apply */ }
}

const env = process.env;
const int = (v, d) => (v === undefined || v === '' ? d : Number.parseInt(v, 10));
const bool = (v, d) => (v === undefined || v === '' ? d : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase()));

export const config = {
  env: env.NODE_ENV || 'development',
  isProd: env.NODE_ENV === 'production',
  isTest: env.NODE_ENV === 'test',
  port: int(env.PORT, 3000),
  // The site's public address. Render provides its own (RENDER_EXTERNAL_URL) until you add a domain.
  publicUrl: (env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || `http://localhost:${int(env.PORT, 3000)}`).replace(/\/+$/, ''),
  databaseUrl: env.DATABASE_URL || 'postgres://clm:clm@localhost:5432/career_launch_match',
  // Hosted databases (Heroku, Render, DigitalOcean) need an encrypted connection.
  // DATABASE_SSL=true/false forces it; by default it's on in production when the database isn't on this machine.
  databaseSsl: env.DATABASE_SSL ? bool(env.DATABASE_SSL, false)
    : env.NODE_ENV === 'production' && !/@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(env.DATABASE_URL || ''),
  // 32-byte key (base64) used to encrypt API keys stored in the database
  secretKey: env.CLM_SECRET_KEY || '',
  sessionDays: int(env.SESSION_DAYS, 30),
  storageDir: path.resolve(ROOT, env.STORAGE_DIR || 'storage'),
  maxResumeBytes: int(env.MAX_RESUME_MB, 5) * 1024 * 1024,
  schedulerEnabled: bool(env.SCHEDULER_ENABLED, env.NODE_ENV !== 'test'),
  schedulerTickSeconds: int(env.SCHEDULER_TICK_SECONDS, 60),
  // Outside job APIs. These are fallbacks; keys can also be entered in Admin > API connections.
  usajobs: {
    apiKey: env.USAJOBS_API_KEY || '',
    email: env.USAJOBS_EMAIL || '',
  },
  // Email (any SMTP provider). Leave SMTP_HOST empty to keep emails in the dev outbox instead of sending.
  smtp: {
    host: env.SMTP_HOST || '',
    port: int(env.SMTP_PORT, 587),
    secure: bool(env.SMTP_SECURE, false),
    user: env.SMTP_USER || '',
    pass: env.SMTP_PASS || '',
    from: env.MAIL_FROM || 'Career Launch Match <no-reply@localhost>',
  },
  // Allow business feed URLs on private networks (only for local testing)
  allowPrivateFeedUrls: bool(env.ALLOW_PRIVATE_FEED_URLS, false),
  // Behind a host's router (Heroku sets DYNO) the visitor's real address and https come from forwarded headers
  trustProxy: bool(env.TRUST_PROXY, !!(env.DYNO || env.RENDER)),
  // Send http visitors to https. Render does this itself; Heroku needs the site to do it.
  forceHttps: bool(env.FORCE_HTTPS, !!env.DYNO),
};
