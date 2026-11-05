// Talks to the server. Every change request carries the security header the server requires.
// Handles the things that go wrong between the browser and the server:
//  • no answer → gives up after a time limit instead of spinning forever
//  • a dropped connection or a server restart → page loads (GET) are retried once
//  • the sign-in expired → tells the app so it can send the person to sign in again
//  • an error page that isn't JSON (e.g. the host's "application error" page) → a plain message
export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.status = status;
    this.fields = data?.fields || {};
    this.data = data || {};
  }
}

const TIME_LIMIT_MS = 30_000;
const UPLOAD_TIME_LIMIT_MS = 120_000;
const RETRYABLE = new Set([502, 503, 504]);
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

function messageFor(status, data) {
  if (data?.error) return data.error;
  if (status === 401) return 'Please sign in to continue.';
  if (status === 404) return 'That page or item wasn’t found.';
  if (status === 413) return 'That file or text is too large.';
  if (status === 429) return 'Too many requests. Wait a few seconds and try again.';
  if (RETRYABLE.has(status)) return 'The server is restarting or busy. Try again in a moment.';
  return `Something went wrong (${status}). Try again.`;
}

async function once(method, url, body) {
  const opts = { method, credentials: 'same-origin', headers: { Accept: 'application/json' } };
  if (method !== 'GET') opts.headers['X-CLM-Request'] = '1';
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const controller = new AbortController();
  const limit = body instanceof FormData ? UPLOAD_TIME_LIMIT_MS : TIME_LIMIT_MS;
  const timer = setTimeout(() => controller.abort(), limit);
  opts.signal = controller.signal;
  let res;
  try {
    res = await fetch(`/api${url}`, opts);
  } catch (err) {
    clearTimeout(timer);
    if (err.name === 'AbortError') throw new ApiError('The server took too long to answer. Try again.', 0, { timeout: true });
    throw new ApiError(navigator.onLine === false ? 'You’re offline. Reconnect to the internet and try again.' : 'Can’t reach the server. Check your connection and try again.', 0, { network: true });
  }
  let text = '';
  try { text = await res.text(); } catch { /* connection dropped mid-answer */ } finally { clearTimeout(timer); }
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) throw new ApiError(messageFor(res.status, data), res.status, data);
  return data;
}

async function request(method, url, body) {
  try {
    return await once(method, url, body);
  } catch (err) {
    // Reading is safe to repeat: try page loads once more after a short pause
    if (method === 'GET' && (err.data?.network || RETRYABLE.has(err.status))) {
      await sleep(900);
      return once(method, url, body);
    }
    // The session ran out (or was signed out elsewhere) while the page still thinks you're signed in
    if (err.status === 401 && !url.startsWith('/auth/')) window.dispatchEvent(new CustomEvent('clm:signed-out'));
    throw err;
  }
}

export const api = {
  get: (url) => request('GET', url),
  post: (url, body = {}) => request('POST', url, body),
  put: (url, body = {}) => request('PUT', url, body),
  patch: (url, body = {}) => request('PATCH', url, body),
  del: (url, body) => request('DELETE', url, body),
};

export function qs(params) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
}
