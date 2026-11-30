// Small text helpers shared by connectors, skill extraction and eligibility rules.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', bull: '•', hellip: '…' };

export function decodeEntities(s) {
  return String(s ?? '').replace(/&(#x?[0-9a-f]+|[a-z0-9]+);/gi, (m, code) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? Number.parseInt(code.slice(2), 16) : Number.parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[code.toLowerCase()] ?? m;
  });
}

/** Convert an HTML fragment (often entity-escaped, like Greenhouse) into readable plain text. */
export function htmlToText(input) {
  if (!input) return '';
  let s = String(input);
  if (/&lt;\/?[a-z]/i.test(s)) s = decodeEntities(s); // double-escaped HTML
  s = s
    .replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, ' ')
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*li[^>]*>/gi, '\n• ')
    .replace(/<\s*\/\s*(p|div|h[1-6]|li|ul|ol|tr|section)\s*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  s = decodeEntities(s);
  return s.replace(/[ \t\f\v ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Lowercase, collapse whitespace; keeps characters that matter for skills like + # . / */
export function normalizeForMatch(s) {
  return ` ${String(s ?? '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9+#./\s-]+/g, ' ').replace(/\s+/g, ' ').trim()} `;
}

export function truncate(s, n) {
  const t = String(s ?? '').trim();
  if (t.length <= n) return t;
  const cut = t.slice(0, n);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > n * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[.,;:\s]+$/, '')}…`;
}

export function firstSentences(s, maxChars = 280) {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  // Split after . ! ? followed by a space, but keep abbreviations like "U.S.", "e.g." or "Dr." with their sentence
  const ABBR = /(?:\b(?:[A-Za-z]\.){1,3}|\b(?:Dr|Mr|Mrs|Ms|St|No|Inc|Jr|Sr|vs|etc|Co|Corp|Dept|Ft|Mt|approx)\.)$/;
  const sentences = [];
  for (const part of t.split(/(?<=[.!?])\s+/)) {
    if (sentences.length && ABBR.test(sentences[sentences.length - 1])) sentences[sentences.length - 1] += ` ${part}`;
    else sentences.push(part);
  }
  let out = '';
  for (const sentence of sentences) {
    const next = out ? `${out} ${sentence}` : sentence;
    if (next.length > maxChars) break;
    out = next;
  }
  return (out || truncate(t, maxChars)).trim();
}

export function cleanString(v, max = 500) {
  if (v === null || v === undefined) return '';
  return String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);
}

/** Only allow http(s) links; returns '' for anything else (javascript:, data:, etc.) */
export function safeUrl(v) {
  if (!v) return '';
  try {
    const u = new URL(String(v).trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
  } catch {
    return '';
  }
}

export function toDate(v) {
  if (v === null || v === undefined || v === '') return null;
  const d = typeof v === 'number' ? new Date(v) : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * A date or date-time with no time zone, read as local time in `timeZone`.
 * USAJOBS sends closing times like "2026-12-05T23:59:59.997" that mean 11:59 pm Eastern. Read as server time (UTC on
 * Render), jobs closed about 5 hours early. A date alone ("2026-12-05") means the end of that day.
 */
export function toDateInZone(v, timeZone = 'America/New_York') {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v).trim();
  if (typeof v === 'number' || /(z|[+-]\d\d:?\d\d)$/i.test(s)) return toDate(v); // already says its time zone
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3})\d*)?)?)?$/);
  if (!m) return toDate(v);
  const [, y, mo, d, h, mi, se, ms] = m;
  const day = new Date(Date.UTC(+y, +mo - 1, +d));
  if (day.getUTCMonth() !== +mo - 1 || day.getUTCDate() !== +d) return null; // e.g. February 30
  const dateOnly = h === undefined;
  const wall = Date.UTC(+y, +mo - 1, +d, dateOnly ? 23 : +h, dateOnly ? 59 : +mi, dateOnly ? 59 : +(se || 0), dateOnly ? 0 : +(ms || '0').padEnd(3, '0'));
  if (Number.isNaN(wall)) return null;
  return new Date(wall - zoneOffsetMs(wall, timeZone));
}
function zoneOffsetMs(utcMs, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(new Date(utcMs)).map((p) => [p.type, p.value]));
  return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second) - Math.floor(utcMs / 1000) * 1000;
}
