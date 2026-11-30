import { Router } from 'express';
import { z } from 'zod';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { config } from '../config.js';
import { pool, tx } from '../db.js';
import { parse, httpError, id, camel } from '../http.js';
import { requireUser } from '../middleware/auth.js';
import { CATEGORIES } from '../data/skills.js';
import { getSkillCatalog } from '../services/catalog.js';
import { detectType, extractText, saveResumeFile, readResumeFile, deleteResumeFile, extractLinks } from '../services/resumes.js';
import { formatUsPhone, PHONE_MESSAGE } from '../lib/phone.js';
import { safeUrl } from '../lib/text.js';
import { notify } from '../services/notifications.js';
import { reviewResumeText, inDemandSkills } from '../services/resumeReview.js';

const STATUSES = ['interested', 'applied', 'interview', 'offer', 'rejected', 'withdrawn'];
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a valid date');
const optUrl = z.string().trim().max(300).transform((v) => (v ? safeUrl(/^https?:\/\//i.test(v) ? v : `https://${v}`) : '')).optional();

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxResumeBytes, files: 1 } });
const uploadLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many uploads. Try again later.' } });

async function profilePayload(db, userId) {
  const { rows: [p] } = await db.query(
    `select p.*, u.full_name, u.email, u.email_verified_at, z.city as zip_city, z.state as zip_state
       from users u left join student_profiles p on p.user_id = u.id left join zip_codes z on z.zip = p.zip where u.id = $1`, [userId]);
  const { rows: skills } = await db.query(
    'select s.id, s.name, s.category, ss.source from student_skills ss join skills s on s.id = ss.skill_id where ss.user_id = $1 order by ss.added_at, s.name', [userId]);
  const checks = [
    ['Add your school', !!p.school], ['Add your major', !!p.major], ['Add your graduation year', !!p.grad_year],
    ['Add your ZIP code', !!p.zip], ['Add at least 3 skills', skills.length >= 3], ['Pick a career interest', (p.interests || []).length > 0],
  ];
  const { rows: [{ n: resumeCount }] } = await db.query('select count(*)::int as n from resumes where user_id = $1', [userId]);
  checks.push(['Upload a resume', resumeCount > 0]);
  const done = checks.filter(([, d]) => d).length;
  return {
    fullName: p.full_name, email: p.email, emailVerified: !!p.email_verified_at,
    headline: p.headline || '', school: p.school || '', major: p.major || '', degreeLevel: p.degree_level || '', gradYear: p.grad_year || null,
    zip: p.zip || '', zipLabel: p.zip_city ? `${p.zip_city}, ${p.zip_state}` : '', radiusMiles: p.search_radius_miles ?? 100,
    openToRemote: p.open_to_remote ?? true, jobTypes: p.job_types || ['internship', 'entry_level'], interests: p.interests || [],
    phone: p.phone || '', linkedinUrl: p.linkedin_url || '', portfolioUrl: p.portfolio_url || '',
    skills: skills.map((s) => ({ id: s.id, name: s.name, category: s.category, source: s.source })),
    completeness: { pct: Math.round((100 * done) / checks.length), checks: checks.map(([label, d]) => ({ label, done: d })) },
  };
}

async function addEvent(db, applicationId, kind, { from = null, to = null, detail = null } = {}) {
  await db.query('insert into application_events (application_id, kind, from_status, to_status, detail) values ($1,$2,$3,$4,$5)', [applicationId, kind, from, to, detail]);
}

function addDays(dateStr, n) {
  const d = new Date(`${dateStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const todayIn = (tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'America/New_York' }).format(new Date());

export function studentRoutes(db = pool) {
  const r = Router();
  r.use(requireUser('student'));

  // ---------- Profile ----------
  r.get('/profile', async (req, res) => res.json(await profilePayload(db, req.user.id)));

  r.put('/profile', async (req, res) => {
    const b = parse(z.object({
      fullName: z.string().trim().min(2, 'Enter your name').max(100),
      headline: z.string().trim().max(140).default(''),
      school: z.string().trim().max(150).default(''),
      major: z.string().trim().max(120).default(''),
      degreeLevel: z.enum(['', 'high_school', 'associate', 'bachelor', 'master', 'doctoral', 'bootcamp', 'other']).default(''),
      gradYear: z.coerce.number().int().min(1990).max(2100).nullable().optional(),
      zip: z.string().trim().regex(/^(\d{5})?$/, 'Enter a 5-digit ZIP code').default(''),
      radiusMiles: z.coerce.number().int().min(1, 'Choose a distance from 1 to 500 miles').max(500, 'Choose a distance from 1 to 500 miles').default(100),
      openToRemote: z.boolean().default(true),
      jobTypes: z.array(z.enum(['internship', 'entry_level'])).min(1, 'Pick at least one job type').default(['internship', 'entry_level']),
      interests: z.array(z.enum(CATEGORIES)).max(12).default([]),
      phone: z.string().trim().max(30).default(''),
      linkedinUrl: optUrl,
      portfolioUrl: optUrl,
      timezone: z.string().trim().max(60).optional(),
    }), req.body);
    if (b.phone) {
      const formatted = formatUsPhone(b.phone);
      if (!formatted) throw httpError(400, PHONE_MESSAGE, { fields: { phone: PHONE_MESSAGE } });
      b.phone = formatted;
    }
    if (b.zip) {
      const { rowCount } = await db.query('select 1 from zip_codes where zip = $1', [b.zip]);
      if (!rowCount) throw httpError(400, 'We don’t recognize that ZIP code.', { fields: { zip: 'Unknown ZIP code' } });
    }
    let tz = null;
    if (b.timezone) { try { new Intl.DateTimeFormat('en', { timeZone: b.timezone }); tz = b.timezone; } catch { tz = null; } }
    await tx(async (c) => {
      await c.query('update users set full_name = $2, timezone = coalesce($3, timezone) where id = $1', [req.user.id, b.fullName, tz]);
      await c.query(
        `insert into student_profiles (user_id, headline, school, major, degree_level, grad_year, zip, search_radius_miles, open_to_remote,
                                       job_types, interests, phone, linkedin_url, portfolio_url, updated_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14, now())
         on conflict (user_id) do update set headline = excluded.headline, school = excluded.school, major = excluded.major,
           degree_level = excluded.degree_level, grad_year = excluded.grad_year, zip = excluded.zip, search_radius_miles = excluded.search_radius_miles,
           open_to_remote = excluded.open_to_remote, job_types = excluded.job_types, interests = excluded.interests, phone = excluded.phone,
           linkedin_url = excluded.linkedin_url, portfolio_url = excluded.portfolio_url, updated_at = now()`,
        [req.user.id, b.headline || null, b.school || null, b.major || null, b.degreeLevel || null, b.gradYear || null, b.zip || null,
          b.radiusMiles, b.openToRemote, b.jobTypes, b.interests, b.phone || null, b.linkedinUrl || null, b.portfolioUrl || null]);
    }, db);
    res.json(await profilePayload(db, req.user.id));
  });

  r.put('/profile/skills', async (req, res) => {
    const b = parse(z.object({ skillIds: z.array(z.coerce.number().int().positive()).max(150) }), req.body);
    const catalog = await getSkillCatalog(db);
    const ids = [...new Set(b.skillIds)].filter((sid) => catalog.byId.has(sid));
    await tx(async (c) => {
      await c.query('delete from student_skills where user_id = $1 and not (skill_id = any($2::int[]))', [req.user.id, ids]);
      await c.query("insert into student_skills (user_id, skill_id, source) select $1, unnest($2::int[]), 'manual' on conflict do nothing", [req.user.id, ids]);
    }, db);
    res.json(await profilePayload(db, req.user.id));
  });

  // ---------- Resumes ----------
  r.get('/resumes', async (req, res) => {
    const { rows } = await db.query(
      `select id, label, original_filename, mime_type, size_bytes, is_default, created_at, extracted_skill_ids, length(coalesce(extracted_text,'')) as text_length
         from resumes where user_id = $1 order by is_default desc, created_at desc`, [req.user.id]);
    res.json(rows.map((x) => camel(x)));
  });

  // First-run help: the guided tour and the "Your first steps" checklist on the home page
  r.post('/onboarding', async (req, res) => {
    const b = parse(z.object({ tourDone: z.boolean().optional(), checklistHidden: z.boolean().optional() }), req.body);
    const { rows: [p] } = await db.query(
      `update student_profiles set
         tour_done_at = case when $2::boolean is null then tour_done_at when $2 then coalesce(tour_done_at, now()) else null end,
         checklist_hidden_at = case when $3::boolean is null then checklist_hidden_at when $3 then coalesce(checklist_hidden_at, now()) else null end
       where user_id = $1 returning tour_done_at, checklist_hidden_at`,
      [req.user.id, b.tourDone ?? null, b.checklistHidden ?? null]);
    if (!p) throw httpError(404, 'Profile not found.');
    res.json({ tourDone: !!p.tour_done_at, checklistHidden: !!p.checklist_hidden_at });
  });

  r.post('/resumes', uploadLimit, (req, res, next) => {
    upload.single('file')(req, res, (err) => {
      if (err?.code === 'LIMIT_FILE_SIZE') return next(httpError(400, `That file is too big. The limit is ${Math.round(config.maxResumeBytes / 1048576)} MB.`));
      if (err) return next(httpError(400, 'Upload failed. Try again.'));
      next();
    });
  }, async (req, res) => {
    if (!req.file) throw httpError(400, 'Choose a PDF or Word (.docx) file.');
    const type = detectType(req.file.buffer);
    if (!type) throw httpError(400, 'Only PDF and Word (.docx) resumes are supported.');
    const { rows: [{ n }] } = await db.query('select count(*)::int as n from resumes where user_id = $1', [req.user.id]);
    if (n >= 10) throw httpError(400, 'You can keep up to 10 resumes. Delete an old one first.');
    const text = (await extractText(req.file.buffer, type)).slice(0, 100000);
    const catalog = await getSkillCatalog(db);
    const found = [...catalog.match(text)];
    const label = String(req.body?.label || '').trim().slice(0, 80) || req.file.originalname.replace(/\.[^.]+$/, '').slice(0, 80) || 'My resume';
    const key = await saveResumeFile(req.user.id, req.file.buffer, type, db);
    const { rows: [row] } = await db.query(
      `insert into resumes (user_id, label, original_filename, storage_key, mime_type, size_bytes, extracted_text, extracted_skill_ids, is_default)
       values ($1,$2,$3,$4,$5,$6,$7,$8, not exists (select 1 from resumes where user_id = $1)) returning id, is_default`,
      [req.user.id, label, req.file.originalname.slice(0, 200), key, type.mime, req.file.size, text || null, found]);
    const { rows: have } = await db.query('select skill_id from student_skills where user_id = $1', [req.user.id]);
    const haveSet = new Set(have.map((h) => h.skill_id));
    const { rows: [p] } = await db.query('select phone, linkedin_url, portfolio_url from student_profiles where user_id = $1', [req.user.id]);
    const links = extractLinks(text);
    res.status(201).json({
      id: row.id, isDefault: row.is_default, readable: text.length > 50,
      suggestedSkills: found.filter((sid) => !haveSet.has(sid)).map((sid) => ({ id: sid, name: catalog.byId.get(sid).name })),
      alreadyHave: found.filter((sid) => haveSet.has(sid)).length,
      suggestedFields: Object.fromEntries(Object.entries({
        phone: !p?.phone && links.phone, linkedinUrl: !p?.linkedin_url && links.linkedinUrl, portfolioUrl: !p?.portfolio_url && links.portfolioUrl,
      }).filter(([, v]) => v)),
    });
  });

  r.get('/resumes/:id/review', async (req, res) => {
    const resumeId = parse(id, req.params.id);
    const { rows: [resume] } = await db.query('select label, extracted_text, extracted_skill_ids from resumes where id = $1 and user_id = $2', [resumeId, req.user.id]);
    if (!resume) throw httpError(404, 'Resume not found.');
    if (!resume.extracted_text || resume.extracted_text.length < 50) {
      throw httpError(400, 'We couldn’t read the text in this resume (it may be a scanned image). Upload a PDF exported from Word or Google Docs.');
    }
    const review = reviewResumeText(resume.extracted_text, { skillCount: resume.extracted_skill_ids.length });
    res.json({ ...review, resumeLabel: resume.label, inDemand: await inDemandSkills(db, req.user.id) });
  });

  r.get('/skills/in-demand', async (req, res) => res.json(await inDemandSkills(db, req.user.id)));

  r.post('/resumes/:id/apply', async (req, res) => {
    const resumeId = parse(id, req.params.id);
    const b = parse(z.object({
      skillIds: z.array(z.coerce.number().int().positive()).max(150).default([]),
      fields: z.object({ phone: z.string().trim().max(30).optional(), linkedinUrl: optUrl, portfolioUrl: optUrl }).default({}),
    }), req.body);
    const { rows: [resume] } = await db.query('select extracted_skill_ids from resumes where id = $1 and user_id = $2', [resumeId, req.user.id]);
    if (!resume) throw httpError(404, 'Resume not found.');
    const allowed = b.skillIds.filter((sid) => resume.extracted_skill_ids.includes(sid));
    await db.query("insert into student_skills (user_id, skill_id, source) select $1, unnest($2::int[]), 'resume' on conflict do nothing", [req.user.id, allowed]);
    const f = b.fields;
    await db.query(
      `update student_profiles set phone = coalesce(nullif(phone, ''), $2), linkedin_url = coalesce(nullif(linkedin_url, ''), $3),
              portfolio_url = coalesce(nullif(portfolio_url, ''), $4), updated_at = now() where user_id = $1`,
      [req.user.id, f.phone || null, f.linkedinUrl || null, f.portfolioUrl || null]);
    res.json(await profilePayload(db, req.user.id));
  });

  r.patch('/resumes/:id', async (req, res) => {
    const resumeId = parse(id, req.params.id);
    const b = parse(z.object({ label: z.string().trim().min(1).max(80).optional(), isDefault: z.literal(true).optional() }), req.body);
    await tx(async (c) => {
      const { rowCount } = await c.query('select 1 from resumes where id = $1 and user_id = $2', [resumeId, req.user.id]);
      if (!rowCount) throw httpError(404, 'Resume not found.');
      if (b.label) await c.query('update resumes set label = $2 where id = $1', [resumeId, b.label]);
      if (b.isDefault) {
        await c.query('update resumes set is_default = false where user_id = $1 and is_default', [req.user.id]);
        await c.query('update resumes set is_default = true where id = $1', [resumeId]);
      }
    }, db);
    res.json({ ok: true });
  });

  r.delete('/resumes/:id', async (req, res) => {
    const resumeId = parse(id, req.params.id);
    const { rows: [row] } = await db.query('delete from resumes where id = $1 and user_id = $2 returning storage_key, is_default', [resumeId, req.user.id]);
    if (!row) throw httpError(404, 'Resume not found.');
    await deleteResumeFile(row.storage_key, db);
    if (row.is_default) {
      await db.query('update resumes set is_default = true where id = (select id from resumes where user_id = $1 order by created_at desc limit 1)', [req.user.id]);
    }
    res.json({ ok: true });
  });

  r.get('/resumes/:id/file', async (req, res) => {
    const resumeId = parse(id, req.params.id);
    const { rows: [row] } = await db.query('select storage_key, mime_type, original_filename from resumes where id = $1 and user_id = $2', [resumeId, req.user.id]);
    if (!row) throw httpError(404, 'Resume not found.');
    const buf = await readResumeFile(row.storage_key, db);
    res.set({
      'Content-Type': row.mime_type,
      'Content-Disposition': `${req.query.download ? 'attachment' : 'inline'}; filename="${row.original_filename.replace(/[^\w.\- ]+/g, '_')}"`,
      'Cache-Control': 'private, no-store',
    });
    res.send(buf);
  });

  // ---------- Saved jobs ----------
  r.get('/saved', async (req, res) => {
    const { rows } = await db.query('select job_id from saved_jobs where user_id = $1 order by created_at desc', [req.user.id]);
    res.json(rows.map((x) => x.job_id));
  });
  r.put('/saved/:jobId', async (req, res) => {
    const jobId = parse(id, req.params.jobId);
    const { rowCount } = await db.query("select 1 from jobs where id = $1 and status in ('open', 'closed')", [jobId]);
    if (!rowCount) throw httpError(404, 'That job isn’t available.');
    await db.query('insert into saved_jobs (user_id, job_id) values ($1, $2) on conflict do nothing', [req.user.id, jobId]);
    res.json({ ok: true });
  });
  r.delete('/saved/:jobId', async (req, res) => {
    await db.query('delete from saved_jobs where user_id = $1 and job_id = $2', [req.user.id, parse(id, req.params.jobId)]);
    res.json({ ok: true });
  });

  // ---------- Applications (tracker) ----------
  const appSelect = `select a.*, j.status as job_status, j.closes_at as job_closes_at, j.apply_url as job_apply_url, r.label as resume_label
                       from applications a left join jobs j on j.id = a.job_id left join resumes r on r.id = a.resume_id`;
  const appOut = (a) => ({
    id: a.id, jobId: a.job_id, title: a.title, companyName: a.company_name, locationLabel: a.location_label, link: safeUrl(a.link) || safeUrl(a.job_apply_url) || null,
    status: a.status, appliedAt: a.applied_at, nextActionOn: a.next_action_on, nextActionNote: a.next_action_note, notes: a.notes,
    resumeId: a.resume_id, resumeLabel: a.resume_label, viaPlatform: a.via_platform, coverNote: a.cover_note, employerStatus: a.employer_status,
    jobStatus: a.job_status, jobClosesAt: a.job_closes_at, createdAt: a.created_at, updatedAt: a.updated_at,
  });

  r.get('/applications', async (req, res) => {
    const { rows } = await db.query(`${appSelect} where a.user_id = $1 order by a.updated_at desc`, [req.user.id]);
    res.json(rows.map(appOut));
  });

  r.get('/applications/:id/events', async (req, res) => {
    const appId = parse(id, req.params.id);
    const { rows } = await db.query(
      `select e.at, e.kind, e.from_status, e.to_status, e.detail from application_events e join applications a on a.id = e.application_id
        where a.id = $1 and a.user_id = $2 order by e.at`, [appId, req.user.id]);
    res.json(rows.map(camel));
  });

  const appBody = z.object({
    jobId: id.optional(),
    title: z.string().trim().max(200).optional(),
    companyName: z.string().trim().max(200).optional(),
    locationLabel: z.string().trim().max(200).optional(),
    link: z.string().trim().max(1000).optional(),
    status: z.enum(STATUSES).default('interested'),
    nextActionOn: isoDate.nullable().optional(),
    nextActionNote: z.string().trim().max(300).nullable().optional(),
    notes: z.string().trim().max(5000).nullable().optional(),
    resumeId: id.nullable().optional(),
  });

  async function ownResume(resumeId, userId) {
    if (!resumeId) return null;
    const { rowCount } = await db.query('select 1 from resumes where id = $1 and user_id = $2', [resumeId, userId]);
    if (!rowCount) throw httpError(400, 'Choose one of your own resumes.');
    return resumeId;
  }

  r.post('/applications', async (req, res) => {
    const b = parse(appBody, req.body);
    let snapshot;
    if (b.jobId) {
      const { rows: [j] } = await db.query(
        `select j.id, j.title, j.company_name, j.apply_url, (select string_agg(label, ' · ') from (select label from job_locations where job_id = j.id order by id limit 2) x) as loc
           from jobs j where j.id = $1 and j.status in ('open', 'closed')`, [b.jobId]);
      if (!j) throw httpError(404, 'That job isn’t available.');
      const { rows: dup } = await db.query('select id from applications where user_id = $1 and job_id = $2', [req.user.id, b.jobId]);
      if (dup.length) throw httpError(409, 'This job is already in your tracker.', { applicationId: dup[0].id });
      snapshot = { title: j.title, companyName: j.company_name, locationLabel: j.loc, link: j.apply_url };
    } else {
      if (!b.title) throw httpError(400, 'Add a job title.', { fields: { title: 'Required' } });
      const link = b.link ? safeUrl(/^https?:\/\//i.test(b.link) ? b.link : `https://${b.link}`) : null;
      if (b.link && !link) throw httpError(400, 'That link doesn’t look like a web address.', { fields: { link: 'Invalid link' } });
      snapshot = { title: b.title, companyName: b.companyName || '', locationLabel: b.locationLabel || null, link };
    }
    const resumeId = await ownResume(b.resumeId, req.user.id);
    const applied = ['applied', 'interview', 'offer', 'rejected'].includes(b.status);
    let nextOn = b.nextActionOn ?? null;
    let nextNote = b.nextActionNote ?? null;
    if (b.status === 'applied' && !nextOn) {
      const { rows: [p] } = await db.query('select coalesce(followup_days, 7) as d from notification_prefs where user_id = $1', [req.user.id]);
      nextOn = addDays(todayIn(req.user.timezone), p?.d ?? 7);
      nextNote = nextNote || 'Send a short follow-up email to the recruiter';
    }
    const row = await tx(async (c) => {
      const { rows: [a] } = await c.query(
        `insert into applications (user_id, job_id, title, company_name, location_label, link, status, applied_at, next_action_on, next_action_note, notes, resume_id)
         values ($1,$2,$3,$4,$5,$6,$7, case when $8 then now() end, $9, $10, $11, $12) returning id`,
        [req.user.id, b.jobId || null, snapshot.title, snapshot.companyName, snapshot.locationLabel, snapshot.link, b.status, applied, nextOn, nextNote, b.notes || null, resumeId]);
      await addEvent(c, a.id, 'created', { to: b.status });
      return a;
    }, db);
    const { rows: [full] } = await db.query(`${appSelect} where a.id = $1`, [row.id]);
    res.status(201).json(appOut(full));
  });

  r.patch('/applications/:id', async (req, res) => {
    const appId = parse(id, req.params.id);
    const b = parse(appBody.partial().omit({ jobId: true }), req.body);
    const { rows: [cur] } = await db.query('select * from applications where id = $1 and user_id = $2', [appId, req.user.id]);
    if (!cur) throw httpError(404, 'Application not found.');
    if (b.title !== undefined && !b.title) throw httpError(400, 'Add a job title.', { fields: { title: 'Required' } });
    let link = cur.link;
    if (b.link !== undefined) {
      link = b.link ? safeUrl(/^https?:\/\//i.test(b.link) ? b.link : `https://${b.link}`) : null;
      if (b.link && !link) throw httpError(400, 'That link doesn’t look like a web address.', { fields: { link: 'Invalid link' } });
    }
    const resumeId = b.resumeId === undefined ? cur.resume_id : await ownResume(b.resumeId, req.user.id);
    const status = b.status ?? cur.status;
    let nextOn = b.nextActionOn === undefined ? cur.next_action_on : b.nextActionOn;
    let nextNote = b.nextActionNote === undefined ? cur.next_action_note : b.nextActionNote;
    const becameApplied = status === 'applied' && cur.status === 'interested';
    if (becameApplied && b.nextActionOn === undefined) {
      const { rows: [p] } = await db.query('select coalesce(followup_days, 7) as d from notification_prefs where user_id = $1', [req.user.id]);
      nextOn = addDays(todayIn(req.user.timezone), p?.d ?? 7);
      nextNote = 'Send a short follow-up email to the recruiter';
    }
    if (['offer', 'rejected', 'withdrawn'].includes(status) && b.nextActionOn === undefined) { nextOn = null; nextNote = null; }
    await tx(async (c) => {
      await c.query(
        `update applications set title = coalesce($3, title), company_name = coalesce($4, company_name), location_label = coalesce($5, location_label),
                link = $6, status = $7, applied_at = case when $7 in ('applied','interview','offer','rejected') then coalesce(applied_at, now()) else applied_at end,
                next_action_on = $8, next_action_note = $9, notes = coalesce($10, notes), resume_id = $11, updated_at = now()
          where id = $1 and user_id = $2`,
        [appId, req.user.id, b.title ?? null, b.companyName ?? null, b.locationLabel ?? null, link, status, nextOn, nextNote, b.notes === undefined ? null : b.notes ?? '', resumeId]);
      if (status !== cur.status) await addEvent(c, appId, 'status', { from: cur.status, to: status });
      if (b.notes !== undefined && (b.notes || '') !== (cur.notes || '')) await addEvent(c, appId, 'note', { detail: 'Notes updated' });
    }, db);
    const { rows: [full] } = await db.query(`${appSelect} where a.id = $1`, [appId]);
    res.json(appOut(full));
  });

  r.delete('/applications/:id', async (req, res) => {
    const appId = parse(id, req.params.id);
    const { rows: [row] } = await db.query('delete from applications where id = $1 and user_id = $2 and not via_platform returning id', [appId, req.user.id]);
    if (!row) {
      const { rowCount } = await db.query('select 1 from applications where id = $1 and user_id = $2', [appId, req.user.id]);
      if (rowCount) throw httpError(400, 'Applications sent through Career Launch Match can’t be deleted. Mark them Withdrawn instead.');
      throw httpError(404, 'Application not found.');
    }
    res.json({ ok: true });
  });

  // Quick apply to jobs that employers posted on this site
  r.post('/applications/quick-apply', async (req, res) => {
    const b = parse(z.object({ jobId: id, resumeId: id, coverNote: z.string().trim().max(3000).default('') }), req.body);
    const { rows: [j] } = await db.query(
      `select j.id, j.title, j.company_name, j.company_id, j.status, j.apply_method,
              (select string_agg(label, ' · ') from (select label from job_locations where job_id = j.id order by id limit 2) x) as loc
         from jobs j where j.id = $1`, [b.jobId]);
    if (!j || j.status !== 'open') throw httpError(404, 'This job is no longer taking applications.');
    if (j.apply_method !== 'in_platform') throw httpError(400, 'This job is applied to on the employer’s website.');
    await ownResume(b.resumeId, req.user.id);
    const { rows: [existing] } = await db.query('select id, via_platform from applications where user_id = $1 and job_id = $2', [req.user.id, b.jobId]);
    if (existing?.via_platform) throw httpError(409, 'You already applied to this job.');
    const { rows: [p] } = await db.query('select coalesce(followup_days, 7) as d from notification_prefs where user_id = $1', [req.user.id]);
    const followOn = addDays(todayIn(req.user.timezone), p?.d ?? 7);
    const appId = await tx(async (c) => {
      let aid;
      if (existing) {
        await c.query(
          `update applications set status = 'applied', applied_at = now(), via_platform = true, resume_id = $2, cover_note = $3, employer_status = 'new',
                  next_action_on = $4, next_action_note = 'Check for a reply from the employer', updated_at = now() where id = $1`,
          [existing.id, b.resumeId, b.coverNote || null, followOn]);
        aid = existing.id;
      } else {
        const { rows: [a] } = await c.query(
          `insert into applications (user_id, job_id, title, company_name, location_label, status, applied_at, via_platform, resume_id, cover_note, employer_status, next_action_on, next_action_note)
           values ($1,$2,$3,$4,$5,'applied', now(), true, $6, $7, 'new', $8, 'Check for a reply from the employer') returning id`,
          [req.user.id, j.id, j.title, j.company_name, j.loc, b.resumeId, b.coverNote || null, followOn]);
        aid = a.id;
      }
      await addEvent(c, aid, 'applied_in_platform', { to: 'applied', detail: 'Applied with Career Launch Match' });
      const { rows: members } = await c.query('select user_id from company_members where company_id = $1', [j.company_id]);
      for (const m of members) {
        await notify(c, m.user_id, {
          kind: 'new_applicant', title: `New applicant for ${j.title}`, body: `${req.user.fullName} applied through Career Launch Match.`,
          link: '/employer/applicants', dedupeKey: `applicant:${aid}`, emailPref: 'email_status', buttonLabel: 'Review applicants',
        });
      }
      return aid;
    }, db);
    const { rows: [full] } = await db.query(`${appSelect} where a.id = $1`, [appId]);
    res.status(201).json(appOut(full));
  });

  r.get('/applications.csv', async (req, res) => {
    const { rows } = await db.query(`${appSelect} where a.user_id = $1 order by a.updated_at desc`, [req.user.id]);
    const cell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
    const lines = [['Title', 'Company', 'Location', 'Status', 'Applied', 'Next step date', 'Next step', 'Notes', 'Link'].map(cell).join(',')];
    for (const a of rows.map(appOut)) {
      lines.push([a.title, a.companyName, a.locationLabel, a.status, a.appliedAt ? new Date(a.appliedAt).toISOString().slice(0, 10) : '', a.nextActionOn, a.nextActionNote, a.notes, a.link].map(cell).join(','));
    }
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="applications-${todayIn(req.user.timezone)}.csv"` });
    res.send(`﻿${lines.join('\r\n')}`);
  });

  return r;
}

// Notifications are shared by every account type
export function notificationRoutes(db = pool) {
  const r = Router();
  r.use(requireUser());
  r.get('/', async (req, res) => {
    const { rows } = await db.query(
      'select id, kind, title, body, link, created_at, read_at from notifications where user_id = $1 order by created_at desc limit 100', [req.user.id]);
    res.json(rows.map(camel));
  });
  r.post('/read', async (req, res) => {
    const b = parse(z.object({ ids: z.array(id).max(200).optional(), all: z.boolean().optional() }), req.body);
    if (b.all) await db.query('update notifications set read_at = now() where user_id = $1 and read_at is null', [req.user.id]);
    else if (b.ids?.length) await db.query('update notifications set read_at = now() where user_id = $1 and id = any($2) and read_at is null', [req.user.id, b.ids]);
    res.json({ ok: true });
  });
  r.get('/prefs', async (req, res) => {
    const { rows: [p] } = await db.query('insert into notification_prefs (user_id) values ($1) on conflict (user_id) do update set user_id = excluded.user_id returning *', [req.user.id]);
    res.json(camel(p));
  });
  r.put('/prefs', async (req, res) => {
    const b = parse(z.object({
      emailFollowups: z.boolean(), emailDeadlines: z.boolean(), emailStatus: z.boolean(),
      deadlineDays: z.coerce.number().int().min(1).max(14), followupDays: z.coerce.number().int().min(2).max(30),
    }), req.body);
    const { rows: [p] } = await db.query(
      `insert into notification_prefs (user_id, email_followups, email_deadlines, email_status, deadline_days, followup_days) values ($1,$2,$3,$4,$5,$6)
       on conflict (user_id) do update set email_followups = $2, email_deadlines = $3, email_status = $4, deadline_days = $5, followup_days = $6 returning *`,
      [req.user.id, b.emailFollowups, b.emailDeadlines, b.emailStatus, b.deadlineDays, b.followupDays]);
    res.json(camel(p));
  });
  return r;
}

export { CATEGORIES };
