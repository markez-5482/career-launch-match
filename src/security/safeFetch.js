// Fetches outside URLs (business job feeds) safely:
// - only http/https, standard ports
// - blocks private, loopback and cloud-metadata addresses, checked at connect time (stops DNS tricks)
// - time and size limits, limited redirects
import { Agent, fetch as undiciFetch } from 'undici';
import dns from 'node:dns';
import net from 'node:net';
import { config } from '../config.js';

const BLOCKED_V4 = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 4], ['240.0.0.0', 4],
];
const v4ToInt = (ip) => ip.split('.').reduce((n, o) => (n << 8) + Number(o), 0) >>> 0;

export function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) {
    const n = v4ToInt(ip);
    return BLOCKED_V4.some(([base, bits]) => (n >>> (32 - bits)) === (v4ToInt(base) >>> (32 - bits)));
  }
  if (net.isIPv6(ip)) {
    const s = ip.toLowerCase();
    if (s === '::' || s === '::1') return true;
    if (s.startsWith('::ffff:')) return isPrivateAddress(s.slice(7));
    if (/^f[cd]/.test(s) || /^fe[89ab]/.test(s) || s.startsWith('ff')) return true;
    return false;
  }
  return true;
}

function guardedLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err);
    const list = Array.isArray(addresses) ? addresses : [{ address: addresses, family: options.family || 4 }];
    if (!config.allowPrivateFeedUrls) {
      const bad = list.find((a) => isPrivateAddress(a.address));
      if (bad) return callback(new Error(`Blocked address for ${hostname}: private or internal networks are not allowed`));
    }
    if (options.all) return callback(null, list);
    return callback(null, list[0].address, list[0].family);
  });
}

const agent = new Agent({ connect: { lookup: guardedLookup, timeout: 10_000 }, headersTimeout: 20_000, bodyTimeout: 30_000 });

export class FetchError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

export function assertAllowedUrl(raw) {
  let u;
  try { u = new URL(String(raw)); } catch { throw new FetchError('That is not a valid web address.'); }
  if (!['https:', 'http:'].includes(u.protocol)) throw new FetchError('Only http and https addresses are allowed.');
  if (u.protocol === 'http:' && config.isProd && !config.allowPrivateFeedUrls) throw new FetchError('Use an https:// address.');
  if (u.username || u.password) throw new FetchError('Put credentials in the auth fields, not in the URL.');
  if (u.port && !['80', '443', '8080', '8443'].includes(u.port)) throw new FetchError('That port is not allowed.');
  if (!config.allowPrivateFeedUrls && (net.isIP(u.hostname.replace(/^\[|\]$/g, '')) && isPrivateAddress(u.hostname.replace(/^\[|\]$/g, '')))) {
    throw new FetchError('Private or internal network addresses are not allowed.');
  }
  if (!config.allowPrivateFeedUrls && /^(localhost|.*\.local|.*\.internal|metadata\.google\.internal)$/i.test(u.hostname)) {
    throw new FetchError('Private or internal network addresses are not allowed.');
  }
  return u;
}

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const RETRY_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

function statusMessage(status, statusText) {
  if (status === 401 || status === 403) return `The job site refused the request (${status}). Check the API key and any required email.`;
  if (status === 404) return 'The job site answered 404 (not found). Check the address or board name.';
  if (status === 429) return 'The job site says there were too many requests. It will try again later; a lower page count also helps.';
  if (status >= 500) return `The job site is having trouble right now (${status}). It will try again soon.`;
  return `The job site answered ${status} ${statusText || ''}`.trim() + '.';
}

/** One request with a time limit, size limit and safe redirects. */
async function fetchOnce(rawUrl, { headers, maxBytes, timeoutMs, fetchImpl }) {
  let url = assertAllowedUrl(rawUrl);
  const doFetch = fetchImpl || ((u, opts) => undiciFetch(u, { ...opts, dispatcher: agent }));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let res;
    for (let hop = 0; hop < 4; hop++) {
      res = await doFetch(url.href, {
        headers: { Accept: 'application/json', 'User-Agent': 'CareerLaunchMatch/2.0 (+job-import)', ...headers },
        redirect: 'manual',
        signal: controller.signal,
      });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        url = assertAllowedUrl(new URL(res.headers.get('location'), url).href);
        continue;
      }
      break;
    }
    if (!res.ok) {
      const e = new FetchError(statusMessage(res.status, res.statusText), res.status);
      e.retryAfter = res.headers.get('retry-after');
      throw e;
    }
    const len = Number(res.headers.get('content-length') || 0);
    if (len && len > maxBytes) throw new FetchError('The response is too large.');
    const reader = res.body?.getReader ? res.body.getReader() : null;
    let text;
    if (reader) {
      const chunks = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > maxBytes) { controller.abort(); throw new FetchError('The response is too large.'); }
        chunks.push(value);
      }
      text = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
    } else {
      text = await res.text();
    }
    try { return JSON.parse(text); } catch { throw new FetchError('The job site sent something that isn’t JSON. Check the address.'); }
  } catch (err) {
    if (err.name === 'AbortError') { const e = new FetchError(`The job site didn’t answer within ${Math.round(timeoutMs / 1000)} seconds.`); e.transient = true; throw e; }
    if (err instanceof FetchError) throw err;
    const e = new FetchError(`Couldn’t reach the job site (${err.cause?.code || err.cause?.message || err.message || 'network error'}).`);
    e.transient = true; // dropped connections and DNS hiccups are usually temporary
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch JSON from an outside URL with safety limits.
 * Temporary problems (time-outs, dropped connections, 429 and 5xx answers) are retried a couple of times,
 * waiting a little longer each time and honoring Retry-After. Tests ("Test connection") pass retries: 0
 * so they stay inside a web host's 30-second request limit.
 * @returns parsed JSON
 */
export async function safeFetchJson(rawUrl, { headers = {}, maxBytes = 15 * 1024 * 1024, timeoutMs = 20_000, fetchImpl, retries = 2, retryDelaysMs = [1500, 4000] } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fetchOnce(rawUrl, { headers, maxBytes, timeoutMs, fetchImpl });
    } catch (err) {
      const temporary = err.transient || RETRY_STATUS.has(err.status);
      if (!temporary || attempt >= retries) throw err;
      const base = retryDelaysMs[Math.min(attempt, retryDelaysMs.length - 1)];
      const asked = Number(err.retryAfter) * 1000;
      await sleep(Number.isFinite(asked) && asked > 0 ? Math.min(asked, 10_000) : base);
    }
  }
}
