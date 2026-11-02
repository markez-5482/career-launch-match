// Sessions: an httpOnly cookie holds a random token; the database stores only its hash.
import { config } from '../config.js';
import { pool } from '../db.js';
import { HttpError, parseCookies } from '../http.js';
import { newToken, hashToken } from '../security/tokens.js';

export const SESSION_COOKIE = 'clm_session';

export async function createSession(res, req, userId, db = pool) {
  const token = newToken();
  const expires = new Date(Date.now() + config.sessionDays * 86400000);
  await db.query(
    'insert into sessions (user_id, token_hash, expires_at, user_agent, ip) values ($1, $2, $3, $4, $5)',
    [userId, hashToken(token), expires, String(req.get('user-agent') || '').slice(0, 300), req.ip]);
  await db.query('update users set last_login_at = now() where id = $1', [userId]);
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: 'lax', secure: config.isProd, path: '/', expires,
  });
}

export async function destroySession(req, res, db = pool) {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (token) await db.query('delete from sessions where token_hash = $1', [hashToken(token)]);
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

/** Loads req.user from the session cookie (if any). Never throws for missing sessions. */
export function loadUser(db = pool) {
  return async (req, _res, next) => {
    req.user = null;
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (!token) return next();
    const { rows: [u] } = await db.query(
      `select u.id, u.email, u.role, u.full_name, u.timezone, u.email_verified_at, s.id as session_id
         from sessions s join users u on u.id = s.user_id
        where s.token_hash = $1 and s.expires_at > now() and u.is_active`, [hashToken(token)]);
    if (u) req.user = { id: u.id, email: u.email, role: u.role, fullName: u.full_name, timezone: u.timezone, emailVerified: !!u.email_verified_at, sessionId: u.session_id };
    next();
  };
}

export function requireUser(...roles) {
  return (req, _res, next) => {
    if (!req.user) throw new HttpError(401, 'Please sign in to continue.');
    if (roles.length && !roles.includes(req.user.role)) throw new HttpError(403, 'Your account type can’t do that.');
    next();
  };
}

/**
 * CSRF protection for cookie-based auth: every state-changing API request must carry a custom header
 * (browsers won't send it cross-site without CORS, which we never enable) and, if present, a same-site Origin.
 */
export function csrfGuard(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-clm-request') !== '1') throw new HttpError(403, 'Request blocked (missing security header). Refresh the page and try again.');
  const origin = req.get('origin');
  if (origin) {
    const host = req.get('host');
    let ok = false;
    try { const o = new URL(origin); ok = o.host === host || o.origin === new URL(config.publicUrl).origin; } catch { ok = false; }
    if (!ok) throw new HttpError(403, 'Request blocked (cross-site).');
  }
  next();
}
