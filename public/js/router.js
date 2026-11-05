// Client-side routing with real URLs (/jobs/12, /profile...). The server sends index.html for every page.
import { routingStart, routingEnd } from './reveal.js';
const routes = [];
let notFound = null;
let current = null;
let onBeforeRender = null;
let onAfterRender = null;

export function route(pattern, handler, opts = {}) {
  const keys = [];
  const re = new RegExp(`^${pattern.replace(/\//g, '\\/').replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; })}\\/?$`);
  routes.push({ re, keys, handler, opts });
}
export const setNotFound = (h) => { notFound = h; };
export const setBeforeRender = (fn) => { onBeforeRender = fn; };
export const setAfterRender = (fn) => { onAfterRender = fn; };

export function navigate(url, { replace = false } = {}) {
  if (replace) history.replaceState({}, '', url); else history.pushState({}, '', url);
  render();
}

export function currentPath() { return location.pathname; }

export async function render() {
  routingStart();
  try { await renderRoute(); } finally { routingEnd(); }
}

async function renderRoute() {
  const path = location.pathname;
  const query = new URLSearchParams(location.search);
  for (const r of routes) {
    const m = path.match(r.re);
    if (!m) continue;
    const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    const ctx = { path, params, query, opts: r.opts };
    if (onBeforeRender && (await onBeforeRender(ctx)) === false) return;
    current = ctx;
    await r.handler(ctx);
    if (current === ctx) onAfterRender?.(ctx);
    return;
  }
  current = { path, params: {}, query, opts: {} };
  if (onBeforeRender) await onBeforeRender(current);
  notFound?.(current);
}

export function startRouter() {
  window.addEventListener('popstate', render);
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest('a[href]');
    if (!a || a.target || a.hasAttribute('download') || a.dataset.native !== undefined) return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
    e.preventDefault();
    if (url.pathname === location.pathname && url.search === location.search) { if (url.hash) location.hash = url.hash; return; }
    navigate(url.pathname + url.search + url.hash);
  });
  return render();
}

export const getCurrent = () => current;
