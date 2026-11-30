import { Router } from 'express';
import { z } from 'zod';
import { pool, tx } from '../db.js';
import { parse, httpError, id, camel } from '../http.js';
import { requireUser } from '../middleware/auth.js';
import { CATEGORIES } from '../data/skills.js';
import { describeConnectors } from '../connectors/index.js';
import { prepareJob, upsertJob, replaceJobDetails } from '../services/jobStore.js';
import { previewConnection } from '../services/importer.js';
import { connectionInput, validateConfig, serializeConnection, previewSecret, secretForSave } from '../services/connections.js';
import { toDateInZone } from '../lib/text.js';
import { readResumeFile } from '../services/resumes.js';
import { notify } from '../services/notifications.js';
import { safeUrl } from '../lib/text.js';

const EMPLOYER_STATUSES = ['new', 'reviewing', 'interview', 'offer', 'declined'];

async function companyFor(db, userId) {
  const { rows: [c] } = await db.query(
    `select c.* from companies c join company_members m on m.company_id = c.id where m.user_id = $1 order by c.id limit 1`, [userId]);
  if (!c) throw httpError(404, 'No company is linked to this account.');
  return c;
}

const jobBody = z.object({
  title: z.string().trim().min(3, 'Add a job title').max(150),
  jobType: z.enum(['internship', 'entry_level']),
  workplace: z.enum(['onsite', 'hybrid', 'remote']),
  zip: z.string().trim().regex(/^(\d{5})?$/, 'Enter a 5-digit ZIP code').default(''),
  category: z.enum(CATEGORIES).nullable().optional(),
  description: z.string().trim().min(80, 'Describe the role in at least a few sentences (80+ characters)').max(20000),
  payMin: z.coerce.number().min(0).max(1000000).nullable().optional(),
  payMax: z.coerce.number().min(0).max(1000000).nullable().optional(),
  payPeriod: z.enum(['hour', 'week', 'month', 'year']).nullable().optional(),
  applyMethod: z.enum(['in_platform', 'external']),
  applyUrl: z.string().trim().max(1000).default(''),
  closesOn: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/).default(''),
  publish: z.boolean().default(true),
});

export function employerRoutes(db = pool, { fetchImpl } = {}) {
  const r = Router();
  r.use(requireUser('employer'));

  r.get('/me', async (req, res) => {
    const c = await companyFor(db, req.user.id);
    const { rows: [stats] } = await db.query(
      `select (select count(*)::int from jobs where company_id = $1 and status = 'open') as open_jobs,
              (select count(*)::int from jobs where company_id = $1 and status in ('pending_review', 'draft')) as pending_jobs,
              (select count(*)::int from applications a join jobs j on j.id = a.job_id where j.company_id = $1 and a.via_platform) as applicants,
              (select count(*)::int from applications a join jobs j on j.id = a.job_id where j.company_id = $1 and a.via_platform and a.employer_status = 'new') as new_applicants`, [c.id]);
    res.json({ company: { id: c.id, name: c.name, website: c.website, description: c.description, hqZip: c.hq_zip, status: c.status, reviewNote: c.review_note }, stats: camel(stats) });
  });

  r.put('/company', async (req, res) => {
    const c = await companyFor(db, req.user.id);
    const b = parse(z.object({
      website: z.string().trim().max(300).default(''),
      description: z.string().trim().max(3000).default(''),
      hqZip: z.string().trim().regex(/^(\d{5})?$/, 'Enter a 5-digit ZIP code').default(''),
    }), req.body);
    const website = b.website ? safeUrl(/^https?:\/\//i.test(b.website) ? b.website : `https://${b.website}`) : null;
    if (b.website && !website) throw httpError(400, 'Enter a valid website.', { fields: { website: 'Invalid' } });
    if (b.hqZip) {
      const { rowCount } = await db.query('select 1 from zip_codes where zip = $1', [b.hqZip]);
      if (!rowCount) throw httpError(400, 'We don’t recognize that ZIP code.', { fields: { hqZip: 'Unknown ZIP' } });
    }
    await db.query('update companies set website = $2, description = $3, hq_zip = $4 where id = $1', [c.id, website, b.description || null, b.hqZip || null]);
    res.json({ ok: true });
  });

  // ---------- Jobs posted by this company ----------
  r.get('/jobs', async (req, res) => {
    const c = await companyFor(db, req.user.id);
    const { rows } = await db.query(
      `select j.id, j.title, j.job_type, j.workplace, j.status, j.source, j.posted_at, j.closes_at, j.apply_method, j.created_at,
              (select string_agg(label, ' · ') from job_locations where job_id = j.id) as location,
              (select count(*)::int from applications a where a.job_id = j.id and a.via_platform) as applicants
         from jobs j where j.company_id = $1 and j.status <> 'removed' order by j.created_at desc`, [c.id]);
    res.json(rows.map(camel));
  });

  r.get('/jobs/:id', async (req, res) => {
    const c = await companyFor(db, req.user.id);
    const { rows: [j] } = await db.query(
      `select j.*, (select zip from job_locations where job_id = j.id order by id limit 1) as zip from jobs j where j.id = $1 and j.company_id = $2 and j.source = 'employer'`,
      [parse(id, req.params.id), c.id]);
    if (!j) throw httpError(404, 'Job not found.');
    res.json({
      id: j.id, title: j.title, jobType: j.job_type, workplace: j.workplace, zip: j.zip || '', category: j.category, description: j.description,
      payMin: j.pay_min, payMax: j.pay_max, payPeriod: j.pay_period, applyMethod: j.apply_method, applyUrl: safeUrl(j.apply_url),
      closesOn: j.closes_at ? new Date(j.closes_at).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) : '', status: j.status, // the same calendar day it was saved as
    });
  });

  async function saveJob(req, existingId = null) {
    const c = await companyFor(db, req.user.id);
    const b = parse(jobBody, req.body);
    if (b.workplace !== 'remote' && !b.zip) throw httpError(400, 'Add the ZIP code where the job is located.', { fields: { zip: 'Required for on-site and hybrid jobs' } });
    let applyUrl = null;
    if (b.applyMethod === 'external') {
      applyUrl = safeUrl(/^https?:\/\//i.test(b.applyUrl) ? b.applyUrl : `https://${b.applyUrl}`);
      if (!b.applyUrl || !applyUrl) throw httpError(400, 'Add the link where students apply.', { fields: { applyUrl: 'Required for external applications' } });
    }
    if (b.payMin && b.payMax && b.payMax < b.payMin) throw httpError(400, 'Maximum pay should be at least the minimum.', { fields: { payMax: 'Too low' } });
    // Open until 11:59 pm Eastern on the closing day (the server's own clock is UTC), so it shows as that day in every U.S. time zone
    const closesAt = b.closesOn ? toDateInZone(b.closesOn, 'America/New_York') : null;
    if (closesAt && closesAt < new Date()) throw httpError(400, 'The closing date has already passed.', { fields: { closesOn: 'In the past' } });
    const prepared = await prepareJob(db, {
      externalId: null, title: b.title, companyName: c.name, description: b.description, summary: null, applyUrl,
      postedAt: new Date(), closesAt, locations: b.workplace === 'remote' ? [] : [{ zip: b.zip, label: b.zip }],
      workplace: b.workplace, payMin: b.payMin || null, payMax: b.payMax || null, payPeriod: (b.payMin || b.payMax) ? b.payPeriod || 'hour' : null,
      jobTypeHint: b.jobType, hiringPaths: [], lowGrade: null, category: b.category || null, majors: [],
    }, { companyName: c.name });
    if (!prepared.ok) {
      throw httpError(400, `This listing doesn’t look open to students: ${prepared.reason}. Career Launch Match only lists internships and entry-level roles (0–2 years of experience).`);
    }
    const job = prepared.job;
    // Label locations "City, ST" instead of the raw ZIP
    job.locations = job.locations.map((l) => ({ ...l, label: l.city ? `${l.city}, ${l.state}` : l.label }));
    job.jobType = b.jobType;
    const status = !b.publish ? 'draft' : c.status === 'approved' ? 'open' : 'pending_review';
    return tx(async (client) => {
      if (existingId) {
        const { rows: [cur] } = await client.query("select id, status from jobs where id = $1 and company_id = $2 and source = 'employer'", [existingId, c.id]);
        if (!cur) throw httpError(404, 'Job not found.');
        const nextStatus = cur.status === 'closed' && b.publish ? status : !b.publish ? 'draft' : status;
        await client.query(
          `update jobs set title = $2, summary = $3, description = $4, job_type = $5, workplace = $6, category = $7, pay_min = $8, pay_max = $9,
                  pay_period = $10, apply_url = $11, apply_method = $12, eligibility_reason = $13, closes_at = $14, status = $15, updated_at = now(),
                  posted_at = case when status <> 'open' and $15 = 'open' then now() else posted_at end
            where id = $1`,
          [existingId, job.title, job.summary, job.description, job.jobType, job.workplace, job.category, job.payMin, job.payMax, job.payPeriod,
            applyUrl, b.applyMethod, job.eligibilityReason, closesAt, nextStatus]);
        await replaceJobDetails(client, existingId, job);
        return { id: existingId, status: nextStatus };
      }
      job.externalId = `emp-${c.id}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      const row = await upsertJob(client, job, { source: 'employer', companyId: c.id, applyMethod: b.applyMethod, status, createdBy: req.user.id });
      return { id: row.id, status };
    }, db);
  }

  r.post('/jobs', async (req, res) => res.status(201).json(await saveJob(req)));
  r.put('/jobs/:id', async (req, res) => res.json(await saveJob(req, parse(id, req.params.id))));

  r.post('/jobs/:id/close', async (req, res) => {
    const c = await companyFor(db, req.user.id);
    const { rowCount } = await db.query("update jobs set status = 'closed', updated_at = now() where id = $1 and company_id = $2 and status in ('open', 'pending_review', 'draft')", [parse(id, req.params.id), c.id]);
    if (!rowCount) throw httpError(404, 'Job not found.');
    res.json({ ok: true });
  });

  // ---------- Applicants (quick apply) ----------
  r.get('/applicants', async (req, res) => {
    const c = await companyFor(db, req.user.id);
    const jobId = req.query.jobId ? parse(id, req.query.jobId) : null;
    const { rows } = await db.query(
      `select a.id, a.job_id, a.title, a.applied_at, a.employer_status, a.cover_note, a.resume_id,
              u.full_name, u.email, p.school, p.major, p.degree_level, p.grad_year, p.linkedin_url, p.portfolio_url, p.phone,
              z.city, z.state, r.label as resume_label, r.original_filename,
              array(select s.name from student_skills ss join skills s on s.id = ss.skill_id where ss.user_id = u.id order by s.name) as skills
         from applications a join jobs j on j.id = a.job_id join users u on u.id = a.user_id
         left join student_profiles p on p.user_id = u.id left join zip_codes z on z.zip = p.zip
         left join resumes r on r.id = a.resume_id
        where j.company_id = $1 and a.via_platform and a.status <> 'withdrawn' and ($2::bigint is null or a.job_id = $2)
        order by a.applied_at desc`, [c.id, jobId]);
    res.json(rows.map(camel));
  });

  r.patch('/applicants/:id', async (req, res) => {
    const c = await companyFor(db, req.user.id);
    const appId = parse(id, req.params.id);
    const b = parse(z.object({ employerStatus: z.enum(EMPLOYER_STATUSES) }), req.body);
    const { rows: [a] } = await db.query(
      `select a.id, a.user_id, a.title, a.employer_status from applications a join jobs j on j.id = a.job_id
        where a.id = $1 and j.company_id = $2 and a.via_platform`, [appId, c.id]);
    if (!a) throw httpError(404, 'Applicant not found.');
    if (a.employer_status === b.employerStatus) return res.json({ ok: true });
    await tx(async (client) => {
      const studentStatus = { interview: 'interview', offer: 'offer', declined: 'rejected' }[b.employerStatus];
      await client.query(
        `update applications set employer_status = $2, status = coalesce($3, status), updated_at = now(),
                next_action_on = case when $3 in ('offer', 'rejected') then null else next_action_on end where id = $1`,
        [appId, b.employerStatus, studentStatus || null]);
      await client.query("insert into application_events (application_id, kind, detail) values ($1, 'employer_status', $2)", [appId, `${c.name} marked your application: ${b.employerStatus}`]);
      const messages = {
        reviewing: [`${c.name} is reviewing your application`, 'Your application is being looked at. Keep an eye on your email.'],
        interview: [`${c.name} wants to interview you!`, 'Check your email for interview details, and start preparing.'],
        offer: [`You have an offer from ${c.name}!`, 'Congratulations! Check your email for the details.'],
        declined: [`Update on your ${a.title} application`, `${c.name} decided not to move forward. Keep going. There are more matches waiting.`],
      };
      if (messages[b.employerStatus]) {
        await notify(client, a.user_id, {
          kind: 'status', title: messages[b.employerStatus][0], body: messages[b.employerStatus][1], link: `/tracker?app=${appId}`,
          dedupeKey: `status:${appId}:${b.employerStatus}`, emailPref: 'email_status', buttonLabel: 'View your application',
        });
      }
    }, db);
    res.json({ ok: true });
  });

  r.get('/applicants/:id/resume', async (req, res) => {
    const c = await companyFor(db, req.user.id);
    const { rows: [row] } = await db.query(
      `select r.storage_key, r.mime_type, r.original_filename from applications a join jobs j on j.id = a.job_id join resumes r on r.id = a.resume_id
        where a.id = $1 and j.company_id = $2 and a.via_platform`, [parse(id, req.params.id), c.id]);
    if (!row) throw httpError(404, 'Resume not found.');
    await db.query("update applications set employer_status = 'reviewing' where id = $1 and employer_status = 'new'", [parse(id, req.params.id)]);
    res.set({ 'Content-Type': row.mime_type, 'Content-Disposition': `inline; filename="${row.original_filename.replace(/[^\w.\- ]+/g, '_')}"`, 'Cache-Control': 'private, no-store' });
    res.send(await readResumeFile(row.storage_key, db));
  });

  // ---------- Job feed connections (reviewed by an admin before they go live) ----------
  r.get('/connectors', (_req, res) => res.json(describeConnectors({ employer: true })));

  r.get('/connections', async (req, res) => {
    const c = await companyFor(db, req.user.id);
    const { rows } = await db.query('select * from api_connections where company_id = $1 order by created_at desc', [c.id]);
    res.json(rows.map(serializeConnection));
  });

  r.post('/connections/preview', async (req, res) => {
    const c = await companyFor(db, req.user.id);
    const b = parse(connectionInput.pick({ provider: true, config: true, secret: true }).extend({ connectionId: id.optional() }), req.body);
    if (b.provider === 'usajobs' || b.provider === 'themuse') throw httpError(400, 'Choose your company’s job board.');
    const config = validateConfig(b.provider, b.config);
    let saved = null;
    if (b.connectionId) ({ rows: [saved] } = await db.query('select secret_ciphertext from api_connections where id = $1 and company_id = $2', [b.connectionId, c.id]));
    const { rawSample: _raw, ...preview } = await previewConnection({ provider: b.provider, config, secret: previewSecret(b.provider, b.secret, saved?.secret_ciphertext), fetchImpl, db });
    res.json(preview);
  });

  r.post('/connections', async (req, res) => {
    const c = await companyFor(db, req.user.id);
    const b = parse(connectionInput, req.body);
    if (b.provider === 'usajobs' || b.provider === 'themuse') throw httpError(400, 'Choose your company’s job board.');
    const config = validateConfig(b.provider, b.config);
    const { rows: [{ n }] } = await db.query('select count(*)::int as n from api_connections where company_id = $1', [c.id]);
    if (n >= 5) throw httpError(400, 'A company can have up to 5 feed connections.');
    const { rows: [row] } = await db.query(
      `insert into api_connections (name, provider, company_id, config, secret_ciphertext, status, schedule_minutes, created_by)
       values ($1,$2,$3,$4,$5,'pending_review',$6,$7) returning *`,
      [b.name, b.provider, c.id, config, secretForSave(b.provider, b.secret, false, null), Math.max(360, b.scheduleMinutes), req.user.id]);
    const { rows: admins } = await db.query("select id from users where role = 'admin' and is_active");
    for (const a of admins) {
      await notify(db, a.id, { kind: 'review', title: `${c.name} connected a job feed`, body: `${b.name} (${b.provider}) is waiting for review.`, link: `/admin/connections/${row.id}`, dedupeKey: `conn-review:${row.id}` });
    }
    res.status(201).json(serializeConnection(row));
  });

  r.delete('/connections/:id', async (req, res) => {
    const c = await companyFor(db, req.user.id);
    const connId = parse(id, req.params.id);
    const { rowCount: exists } = await db.query('select 1 from api_connections where id = $1 and company_id = $2', [connId, c.id]);
    if (!exists) throw httpError(404, 'Connection not found.');
    await db.query("update jobs set status = 'closed', updated_at = now() where connection_id = $1 and status in ('open', 'pending_review')", [connId]);
    await db.query('delete from api_connections where id = $1 and company_id = $2', [connId, c.id]);
    res.json({ ok: true });
  });

  return r;
}
