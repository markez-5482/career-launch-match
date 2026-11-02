// Finds known skills inside free text (job descriptions, resumes).
import { normalizeForMatch } from './text.js';

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Short or ambiguous terms only count when written exactly like this (e.g. "R" but not "r", "HR" but not "hr")
const STRICT_FORMS = {
  c: ['C'], r: ['R'], go: ['Go'], ts: ['TS'], js: ['JS'], ml: ['ML'], hr: ['HR'], ux: ['UX'], sem: ['SEM'],
  oop: ['OOP'], apis: ['APIs', 'APIS'], lan: ['LAN'], wan: ['WAN'], dns: ['DNS'], swift: ['Swift'], rust: ['Rust'], ruby: ['Ruby'],
};

/**
 * Build a matcher from rows of { id, name, aliases }.
 * Returns { match(text) -> Set<skillId> , byId }
 */
export function buildSkillMatcher(skills) {
  const entries = [];
  for (const s of skills) {
    const terms = [s.name, ...(s.aliases || [])];
    for (const term of terms) {
      const t = term.toLowerCase().trim();
      if (!t) continue;
      const forms = STRICT_FORMS[t];
      const strict = !!forms;
      // Boundaries: not touching another letter, digit, or symbol that belongs to a word (node.js, c++, c#)
      const re = new RegExp(`(?<![a-z0-9+#.])${escapeRe(t)}(?![a-z0-9+#]|\\.[a-z0-9])`, 'g');
      const caseRe = strict ? new RegExp(`(?<![A-Za-z0-9+#.])(?:${forms.map(escapeRe).join('|')})(?![A-Za-z0-9+#]|\\.[A-Za-z0-9])`) : null;
      entries.push({ id: s.id, term: t, re, caseRe, strict });
    }
  }
  const byId = new Map(skills.map((s) => [s.id, s]));

  function match(text) {
    const found = new Set();
    if (!text) return found;
    const raw = String(text);
    const norm = normalizeForMatch(raw);
    for (const e of entries) {
      if (found.has(e.id)) continue;
      e.re.lastIndex = 0;
      if (!e.re.test(norm)) continue;
      if (e.strict) {
        // Single letters / common words: require the exact original capitalization (e.g. "R", "Go", "C")
        // and, for one-letter languages, a programming context nearby.
        if (!e.caseRe.test(raw)) continue;
        if (e.term.length === 1 && !/(programming|language|languages|coding|code|software|developer|statistical|python|java|c\+\+|sql)/i.test(raw)) continue;
        if (e.term === 'go' && !/(golang|go programming|in go\b|go,|go and|and go\b|go\/|, go\b)/i.test(raw)) continue;
      }
      found.add(e.id);
    }
    return found;
  }

  return { match, byId };
}
