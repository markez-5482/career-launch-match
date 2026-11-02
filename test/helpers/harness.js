// Fresh test database + running app + a tiny cookie-keeping HTTP client.
import { pool } from '../../src/db.js';
import { migrate } from '../../scripts/migrate.js';
import { seedReference, seedDemo, DEMO_PASSWORD } from '../../scripts/seed.js';
import { createApp } from '../../src/app.js';
import { resetSkillCatalog } from '../../src/services/catalog.js';
import { mockFetch } from './fixtures.js';

export { pool, DEMO_PASSWORD };

export async function resetDatabase({ demo = true } = {}) {
  await pool.query('drop schema public cascade; create schema public;');
  resetSkillCatalog();
  await migrate(pool, { quiet: true });
  await seedReference(pool, { quiet: true });
  if (demo) await seedDemo(pool, { quiet: true });
}

export async function startApp(fetchImpl = mockFetch()) {
  const app = createApp({ db: pool, fetchImpl });
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, fetchImpl, close: () => new Promise((r) => server.close(r)) };
}

export function client(base) {
  let cookie = '';
  async function call(method, url, body, { raw = false, headers = {}, csrf = true } = {}) {
    const h = { ...headers };
    if (cookie) h.cookie = cookie;
    if (csrf) h['x-clm-request'] = '1';
    let payload = body;
    if (body !== undefined && !(body instanceof FormData)) { h['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(`${base}${url}`, { method, headers: h, body: payload, redirect: 'manual' });
    const set = res.headers.getSetCookie?.() || [];
    for (const c of set) {
      const [pair] = c.split(';');
      if (pair.startsWith('clm_session=')) cookie = pair.endsWith('=') ? '' : pair;
    }
    if (raw) return res;
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, headers: res.headers };
  }
  return {
    get: (u, o) => call('GET', u, undefined, o),
    post: (u, b, o) => call('POST', u, b, o),
    put: (u, b, o) => call('PUT', u, b, o),
    patch: (u, b, o) => call('PATCH', u, b, o),
    del: (u, b, o) => call('DELETE', u, b, o),
    get cookie() { return cookie; },
    async login(email, password = DEMO_PASSWORD) {
      const r = await call('POST', '/api/auth/login', { email, password });
      if (r.status !== 200) throw new Error(`login failed ${r.status} ${JSON.stringify(r.data)}`);
      return r;
    },
  };
}

/** Minimal valid one-page PDF containing the given text (for resume upload tests). */
export function makePdf(text) {
  const esc = (s) => s.replace(/[()\\]/g, (c) => `\\${c}`);
  const lines = text.split('\n');
  const stream = `BT /F1 11 Tf 50 750 Td 14 TL ${lines.map((l) => `(${esc(l)}) Tj T*`).join(' ')} ET`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
