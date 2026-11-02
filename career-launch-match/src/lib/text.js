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
