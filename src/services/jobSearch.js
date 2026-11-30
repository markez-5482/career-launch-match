// Job search: keyword + ZIP/radius + filters in SQL, then personalized match scores in JS.
import { pool } from '../db.js';
import { scoreJob, scoreLabel } from '../lib/scoring.js';
import { getSkillCatalog } from './catalog.js';
import { truncate, safeUrl } from '../lib/text.js';
import { httpError } from '../http.js';

// Distance search: 100 miles unless the student or the search asks for something else (1 to 500 miles).
export const DEFAULT_RADIUS = 100;
export const MAX_RADIUS = 500;
export const RADIUS_OPTIONS = [10, 25, 50, 100, 150, 250, 500];
const clampRadius = (r) => Math.min(MAX_RADIUS, Math.max(1, Math.round(Number(r) || DEFAULT_RADIUS)));

const HAVERSINE = (latA, lngA, latB, lngB) =>
  `(3958.8 * 2 * asin(least(1, sqrt(power(sin(radians(${latB} - ${latA}) / 2), 2) + cos(radians(${latA})) * cos(radians(${latB})) * power(sin(radians(${lngB} - ${lngA}) / 2), 2)))))`;

/** Everything the scorer needs to know about a student. */
export async function loadStudentContext(db, userId) {
  if (!userId) return null;
  const { rows: [p] } = await db.query(
    `select p.*, z.lat, z.lng, z.city as zip_city, z.state as zip_state,
            array(select skill_id from student_skills where user_id = p.user_id) as skill_ids
       from student_profiles p left join zip_codes z on z.zip = p.zip where p.user_id = $1`, [userId]);
  if (!p) return { skillIds: [], interests: [], jobTypes: ['internship', 'entry_level'], hasLocation: false };
  return {
    skillIds: p.skill_ids || [], interests: p.interests || [], jobTypes: p.job_types || [], major: p.major || '',
    zip: p.zip, lat: p.lat, lng: p.lng, radiusMiles: p.search_radius_miles, openToRemote: p.open_to_remote,
    hasLocation: p.lat != null, city: p.zip_city, state: p.zip_state,
  };
}

const CARD_COLUMNS = `j.id, j.title, j.company_name, j.company_id, j.summary, j.job_type, j.workplace, j.category, j.majors,
  j.pay_min, j.pay_max, j.pay_period, j.posted_at, j.closes_at, j.apply_method, j.source, j.apply_url,
  left(j.description, 1200) as description_head,
  array(select skill_id from job_skills where job_id = j.id) as skill_ids,
  array(select label from job_locations where job_id = j.id order by id limit 3) as location_labels,
  (select count(*)::int from job_locations where job_id = j.id) as location_count`;

export function toCard(row, ctx, catalog, extra = {}) {
  const scored = scoreJob({
    jobType: row.job_type, workplace: row.workplace, category: row.category, majors: row.majors,
    skillIds: row.skill_ids, distanceMiles: row.distance_miles, title: row.title, description: row.description_head,
  }, ctx);
  const have = new Set(ctx?.skillIds || []);
  return {
    id: row.id, title: row.title, companyName: row.company_name, companyId: row.company_id,
    summary: truncate(row.summary || row.description_head || '', 220),
    jobType: row.job_type, workplace: row.workplace, category: row.category,
    payMin: row.pay_min, payMax: row.pay_max, payPeriod: row.pay_period,
    postedAt: row.posted_at, closesAt: row.closes_at, applyMethod: row.apply_method, source: row.source,
    locations: row.location_labels, locationCount: row.location_count,
    distanceMiles: row.distance_miles == null ? null : Math.round(row.distance_miles),
    skills: (row.skill_ids || []).map((sid) => ({ id: sid, name: catalog.byId.get(sid)?.name, have: have.has(sid) })).filter((s) => s.name)
      .sort((a, b) => Number(b.have) - Number(a.have)).slice(0, 8),
    match: ctx ? { score: scored.score, label: scoreLabel(scored.score), personalized: scored.personalized } : null,
    ...extra,
  };
}

/**
 * @param {object} p { q, zip, radius, types[], workplace: 'any'|'remote'|'onsite', category, sort, page, pageSize, userId }
 */
export async function searchJobs(p, db = pool) {
  const catalog = await getSkillCatalog(db);
  const ctx = await loadStudentContext(db, p.userId);
  const params = [];
  const add = (v) => { params.push(v); return `$${params.length}`; };

  // Where are we searching from? Explicit ZIP beats the profile ZIP.
  let origin = null;
  const zip = p.zip || ctx?.zip || null;
  if (zip) {
    const { rows: [z] } = await db.query('select zip, city, state, lat, lng from zip_codes where zip = $1', [zip]);
    if (z) origin = z;
    // A ZIP we can't place used to switch the distance limit off and show jobs from everywhere. Say so instead.
    else if (p.zip) {
      const msg = `We don’t recognize the ZIP code ${p.zip}. Check the 5 digits and try again.`;
      throw httpError(400, msg, { fields: { zip: msg } });
    }
  }
  const radius = clampRadius(p.radius || ctx?.radiusMiles || DEFAULT_RADIUS);
  const scoringCtx = ctx ? { ...ctx, ...(origin ? { lat: origin.lat, lng: origin.lng, hasLocation: true, radiusMiles: radius } : {}) } : null;

  // A job past its closing date stays out of search even before the scheduler marks it closed
  const where = [`j.status = 'open'`, 'j.duplicate_of is null', '(j.closes_at is null or j.closes_at >= now())'];
  if (p.q) {
    const qp = add(p.q);
    where.push(`(j.search_vector @@ websearch_to_tsquery('english', ${qp}) or j.title ilike '%' || ${add(p.q.replace(/[%_\\]/g, ''))} || '%' or j.company_name ilike '%' || ${add(p.q.replace(/[%_\\]/g, ''))} || '%')`);
  }
  const types = (p.types || []).filter((t) => ['internship', 'entry_level'].includes(t));
  if (types.length) where.push(`j.job_type = any(${add(types)})`);
  if (p.category) where.push(`j.category = ${add(p.category)}`);
  if (p.workplace === 'remote') where.push(`j.workplace = 'remote'`);
  if (p.workplace === 'onsite') where.push(`j.workplace in ('onsite', 'hybrid')`);

  let distanceSql = 'null::float8';
  let remoteSql = null;
  if (origin) {
    const lat = add(origin.lat), lng = add(origin.lng);
    distanceSql = `(select min(${HAVERSINE(lat, lng, 'l.lat', 'l.lng')}) from job_locations l where l.job_id = j.id and l.lat is not null)`;
    // "Remote - Arizona" usually means you must live in Arizona: leave out remote jobs whose only places are other states
    const st = add(origin.state);
    where.push(`not (j.workplace = 'remote'
      and exists (select 1 from job_locations l where l.job_id = j.id and l.label ~* '\\mremote\\M' and l.state is not null)
      and not exists (select 1 from job_locations l where l.job_id = j.id and (l.state is null or l.state = ${st} or l.label !~* '\\mremote\\M')))`);
    if (p.workplace !== 'remote') {
      const dLat = radius / 69;
      const dLng = radius / (69 * Math.max(0.2, Math.cos((origin.lat * Math.PI) / 180)));
      const rad = add(radius);
      const near = `exists (select 1 from job_locations l where l.job_id = j.id and l.lat between ${lat}::float8 - ${add(dLat)} and ${lat}::float8 + ${add(dLat)}
                   and l.lng between ${lng}::float8 - ${add(dLng)} and ${lng}::float8 + ${add(dLng)} and ${HAVERSINE(lat, lng, 'l.lat', 'l.lng')} <= ${rad})`;
      // Only jobs with a location inside the radius: on-site, hybrid, or remote jobs based nearby.
      // Remote jobs based anywhere else (for example "Phoenix, AZ; Flexible / Remote") are counted, not listed,
      // so the page can offer them as a separate "Remote only" search.
      if (p.workplace !== 'onsite') remoteSql = `select count(*)::int as n from jobs j where ${[...where, `j.workplace = 'remote'`, `not ${near}`].join(' and ')}`;
      where.push(near);
    }
  }

  const sql = `select ${CARD_COLUMNS}, ${distanceSql} as distance_miles
                 from jobs j where ${where.join(' and ')}
                order by j.posted_at desc nulls last, j.id desc limit 2000`;
  const [{ rows }, remote] = await Promise.all([db.query(sql, params), remoteSql ? db.query(remoteSql, params) : null]);

  let saved = new Set();
  const apps = new Map();
  if (p.userId && rows.length) {
    const ids = rows.map((r) => r.id);
    const [s, a] = await Promise.all([
      db.query('select job_id from saved_jobs where user_id = $1 and job_id = any($2)', [p.userId, ids]),
      db.query('select id, job_id, status from applications where user_id = $1 and job_id = any($2)', [p.userId, ids]),
    ]);
    saved = new Set(s.rows.map((r) => r.job_id));
    for (const r of a.rows) apps.set(r.job_id, { id: r.id, status: r.status });
  }

  const cards = rows.map((r) => toCard(r, scoringCtx, catalog, { saved: saved.has(r.id), application: apps.get(r.id) || null }));
  const t = (d) => (d ? new Date(d).getTime() : null);
  const sorters = {
    match: (a, b) => (b.match?.score ?? 0) - (a.match?.score ?? 0) || (t(a.closesAt) ?? 9e15) - (t(b.closesAt) ?? 9e15),
    newest: (a, b) => (t(b.postedAt) ?? 0) - (t(a.postedAt) ?? 0),
    closing: (a, b) => (t(a.closesAt) ?? 9e15) - (t(b.closesAt) ?? 9e15),
    distance: (a, b) => (a.distanceMiles ?? (a.workplace === 'remote' ? 0 : 9e9)) - (b.distanceMiles ?? (b.workplace === 'remote' ? 0 : 9e9)),
  };
  const sort = sorters[p.sort] ? p.sort : ctx ? 'match' : 'newest';
  cards.sort(sorters[sort]);
  const pageSize = Math.min(50, Math.max(1, p.pageSize || 20));
  // A saved link to page 5 of a search that now has 2 pages shows the last page instead of an empty list
  const page = Math.min(Math.max(1, p.page || 1), Math.max(1, Math.ceil(cards.length / pageSize)));
  return {
    total: cards.length, page, pageSize, sort, workplace: p.workplace || 'any',
    origin: origin ? { zip: origin.zip, city: origin.city, state: origin.state, radius } : null,
    remoteCount: remote ? remote.rows[0].n : 0,
    jobs: cards.slice((page - 1) * pageSize, page * pageSize),
  };
}

/**
 * Full job details with personal score breakdown.
 * opts.zip / opts.radius: the ZIP the student searched from, so the distance and score match the results list.
 */
export async function getJob(id, userId, db = pool, opts = {}) {
  const catalog = await getSkillCatalog(db);
  let ctx = await loadStudentContext(db, userId);
  if (opts.zip) {
    const { rows: [z] } = await db.query('select lat, lng from zip_codes where zip = $1', [opts.zip]);
    if (z) {
      const from = { lat: z.lat, lng: z.lng, hasLocation: true };
      ctx = ctx ? { ...ctx, ...from, radiusMiles: clampRadius(opts.radius || ctx.radiusMiles || DEFAULT_RADIUS) } : from;
    }
  } else if (ctx && opts.radius) ctx = { ...ctx, radiusMiles: clampRadius(opts.radius) };
  const params = [id];
  let distanceSql = 'null::float8';
  if (ctx?.lat != null) {
    params.push(ctx.lat, ctx.lng);
    distanceSql = `(select min(${HAVERSINE('$2', '$3', 'l.lat', 'l.lng')}) from job_locations l where l.job_id = j.id and l.lat is not null)`;
  }
  const scoreCtx = userId ? ctx : null; // visitors get a distance but no personal score
  const { rows: [j] } = await db.query(
    `select j.*, ${distanceSql} as distance_miles,
            array(select skill_id from job_skills where job_id = j.id) as skill_ids,
            co.website as company_website, co.description as company_description, co.status as company_status
       from jobs j left join companies co on co.id = j.company_id where j.id = $1`, params);
  if (!j) return null;
  const { rows: locations } = await db.query('select label, city, state, zip, lat, lng from job_locations where job_id = $1 order by id', [id]);
  const scored = scoreJob({
    jobType: j.job_type, workplace: j.workplace, category: j.category, majors: j.majors, skillIds: j.skill_ids,
    distanceMiles: j.distance_miles, title: j.title, description: j.description,
  }, scoreCtx);
  const skillName = (sid) => catalog.byId.get(sid)?.name;
  let saved = false, application = null;
  if (userId) {
    const [s, a] = await Promise.all([
      db.query('select 1 from saved_jobs where user_id = $1 and job_id = $2', [userId, id]),
      db.query('select id, status, via_platform, applied_at from applications where user_id = $1 and job_id = $2', [userId, id]),
    ]);
    saved = s.rowCount > 0;
    if (a.rows[0]) application = { id: a.rows[0].id, status: a.rows[0].status, viaPlatform: a.rows[0].via_platform, appliedAt: a.rows[0].applied_at };
  }
  return {
    id: j.id, title: j.title, companyName: j.company_name, companyId: j.company_id,
    company: j.company_id && j.company_status === 'approved' ? { website: j.company_website, description: j.company_description } : null,
    summary: j.summary, description: j.description, jobType: j.job_type, workplace: j.workplace, category: j.category,
    payMin: j.pay_min, payMax: j.pay_max, payPeriod: j.pay_period, applyUrl: safeUrl(j.apply_url) || null, applyMethod: j.apply_method,
    requiredDocuments: j.required_documents, eligibilityReason: j.eligibility_reason, source: j.source,
    postedAt: j.posted_at, closesAt: j.closes_at, status: j.status,
    locations: locations.map((l) => ({ label: l.label, city: l.city, state: l.state })),
    distanceMiles: j.distance_miles == null ? null : Math.round(j.distance_miles),
    skills: j.skill_ids.map((sid) => ({ id: sid, name: skillName(sid), have: (ctx?.skillIds || []).includes(sid) })).filter((s) => s.name),
    match: scoreCtx ? {
      score: scored.score, label: scoreLabel(scored.score), personalized: scored.personalized,
      parts: scored.parts.map(({ matchedIds: _m, missingIds: _x, ...rest }) => rest),
    } : null,
    saved, application,
  };
}
