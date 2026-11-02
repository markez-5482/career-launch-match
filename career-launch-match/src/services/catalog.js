// Cached skills list + matcher (skills rarely change; refreshed every 10 minutes).
import { pool } from '../db.js';
import { buildSkillMatcher } from '../lib/skills.js';

let cache = null;
let loadedAt = 0;

export async function getSkillCatalog(db = pool, { fresh = false } = {}) {
  if (!fresh && cache && Date.now() - loadedAt < 10 * 60 * 1000) return cache;
  const { rows } = await db.query('select id, name, category, aliases from skills order by name');
  const matcher = buildSkillMatcher(rows);
  cache = { skills: rows, byId: matcher.byId, match: matcher.match };
  loadedAt = Date.now();
  return cache;
}

export function resetSkillCatalog() { cache = null; }
