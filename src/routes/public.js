import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { parse, httpError, idOr404 } from '../http.js';
import { CATEGORIES } from '../data/skills.js';
import { getSkillCatalog } from '../services/catalog.js';
import { searchJobs, getJob, RADIUS_OPTIONS, DEFAULT_RADIUS, MAX_RADIUS } from '../services/jobSearch.js';

const zip = z.string().trim().regex(/^\d{5}$/, 'Enter a 5-digit ZIP code');

export function publicRoutes(db = pool) {
  const r = Router();

  r.get('/meta', async (_req, res) => {
    const catalog = await getSkillCatalog(db);
    res.set('Cache-Control', 'public, max-age=300');
    res.json({
      categories: CATEGORIES,
      skills: catalog.skills.map((s) => ({ id: s.id, name: s.name, category: s.category })),
      radiusOptions: RADIUS_OPTIONS, defaultRadius: DEFAULT_RADIUS, maxRadius: MAX_RADIUS,
      degreeLevels: [['high_school', 'High school'], ['associate', 'Associate'], ['bachelor', 'Bachelor’s'], ['master', 'Master’s'], ['doctoral', 'Doctoral'], ['bootcamp', 'Bootcamp / certificate'], ['other', 'Other']],
    });
  });

  r.get('/stats', async (_req, res) => {
    const { rows: [s] } = await db.query(
      `select count(*)::int as open_jobs,
              count(*) filter (where job_type = 'internship')::int as internships,
              count(*) filter (where job_type = 'entry_level')::int as entry_level,
              count(*) filter (where workplace = 'remote')::int as remote,
              count(distinct company_name)::int as employers,
              count(*) filter (where coalesce(posted_at, first_seen_at) > now() - interval '7 days')::int as new_week
         from jobs where status = 'open' and duplicate_of is null`);
    res.set('Cache-Control', 'public, max-age=60');
    res.json({ openJobs: s.open_jobs, internships: s.internships, entryLevel: s.entry_level, remote: s.remote, employers: s.employers, newThisWeek: s.new_week });
  });

  r.get('/zip/:zip', async (req, res) => {
    const z5 = parse(zip, req.params.zip);
    const { rows: [z] } = await db.query('select zip, city, state from zip_codes where zip = $1', [z5]);
    if (!z) throw httpError(404, 'We don’t recognize that ZIP code.');
    res.json(z);
  });

  r.get('/jobs', async (req, res) => {
    const q = parse(z.object({
      // Filters come from the address bar and shared links, so anything unreadable falls back to the default
      q: z.string().trim().max(120).optional().default('').catch(''),
      zip: zip.optional().or(z.literal('')),
      // Any distance works: 12.5 rounds to 13, 0 becomes 1 and 900 becomes the 500-mile limit
      radius: z.coerce.number().refine(Number.isFinite).transform((v) => Math.min(MAX_RADIUS, Math.max(1, Math.round(v)))).optional().catch(undefined),
      type: z.enum(['', 'internship', 'entry_level']).optional().default('').catch(''),
      workplace: z.enum(['any', 'remote', 'onsite']).optional().default('any').catch('any'),
      category: z.string().trim().max(60).optional().default('').catch(''),
      sort: z.enum(['', 'match', 'newest', 'closing', 'distance']).optional().default('').catch(''),
      page: z.coerce.number().int().min(1).max(500).optional().default(1).catch(1),
      pageSize: z.coerce.number().int().min(1).max(50).optional().default(20).catch(20),
    }), req.query);
    const result = await searchJobs({
      q: q.q, zip: q.zip || null, radius: q.radius, types: q.type ? [q.type] : [], workplace: q.workplace,
      category: q.category || null, sort: q.sort, page: q.page, pageSize: q.pageSize,
      userId: req.user?.role === 'student' ? req.user.id : null,
    }, db);
    res.json(result);
  });

  r.get('/jobs/:id', async (req, res) => {
    const jobId = idOr404(req.params.id, 'That job isn’t available.');
    // The ZIP and distance the student searched with, so the details match the results list
    const from = parse(z.object({
      zip: z.string().trim().regex(/^\d{5}$/).optional().catch(undefined),
      radius: z.coerce.number().int().min(1).max(MAX_RADIUS).optional().catch(undefined),
    }), req.query);
    const job = await getJob(jobId, req.user?.role === 'student' ? req.user.id : null, db, from);
    const canSeeHidden = req.user?.role === 'admin';
    if (!job || (!canSeeHidden && !['open', 'closed'].includes(job.status))) throw httpError(404, 'That job isn’t available.');
    res.json(job);
  });

  return r;
}
