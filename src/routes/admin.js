import { Router } from 'express';
import { z } from 'zod';
import { pool, tx } from '../db.js';
import { parse, httpError, id, camel } from '../http.js';
import { requireUser } from '../middleware/auth.js';
import { describeConnectors } from '../connectors/index.js';
import { previewConnection, runConnection } from '../services/importer.js';
import { connectionInput, validateConfig, serializeConnection, previewSecret, secretForSave } from '../services/connections.js';
import { notify } from '../services/notifications.js';
import { config as appConfig } from '../config.js';

function requireUsajobsEmail(provider, config) {
  if (provider === 'usajobs' && !config.email && !appConfig.usajobs.email) {
    const msg = 'Add the email you registered with USAJOBS. USAJOBS rejects requests without it.';
    throw httpError(400, msg, { fields: { 'config.email': msg } });
  }
}

export function adminRoutes(db = pool, { fetchImpl } = {}) {
  const r = Router();
  r.use(requireUser('admin'));

  r.get('/overview', async (_req, res) => {
    const { rows: [o] } = await db.query(
      `select (select count(*)::int from users where role = 'student') as students,
              (select count(*)::int from users where role = 'employer') as employers,
              (select count(*)::int from jobs where status = 'open') as open_jobs,
              (select count(*)::int from jobs where status = 'pending_review') as pending_jobs,
              (select count(*)::int from companies where status = 'pending') as pending_companies,
              (select count(*)::int from api_connections where status = 'pending_review') as pending_connections,
              (select count(*)::int from api_connections where status = 'active') as active_connections,
              (select count(*)::int from applications) as applications,
              (select count(*)::int from email_outbox where status = 'queued') as queued_emails`);
    const { rows: bySource } = await db.query("select source, count(*)::int as n from jobs where status = 'open' group by source order by n desc");
    const { rows: runs } = await db.query(
      `select r.id, r.connection_id, c.name, r.status, r.started_at, r.finished_at, r.fetched, r.eligible, r.inserted, r.updated, r.skipped, r.closed, r.errors, r.error_message
         from import_runs r join api_connections c on c.id = r.connection_id order by r.started_at desc limit 8`);
    res.json({
      ...camel(o), jobsBySource: bySource, recentRuns: runs.map(camel),
      setup: { secretKey: !!appConfig.secretKey, smtp: !!appConfig.smtp.host, usajobsEnvKey: !!appConfig.usajobs.apiKey, publicUrl: appConfig.publicUrl },
    });
  });

  // ---------- API connections ----------
  r.get('/connectors', (_req, res) => res.json(describeConnectors()));

  r.get('/connections', async (_req, res) => {
    const { rows } = await db.query(
      `select c.*, co.name as company_name, (select count(*)::int from jobs j where j.connection_id = c.id and j.status = 'open') as open_jobs
         from api_connections c left join companies co on co.id = c.company_id order by (c.status = 'pending_review') desc, c.created_at`);
    res.json(rows.map(serializeConnection));
  });

  r.get('/connections/:id', async (req, res) => {
    const connId = parse(id, req.params.id);
    const { rows: [row] } = await db.query(
      `select c.*, co.name as company_name, (select count(*)::int from jobs j where j.connection_id = c.id and j.status = 'open') as open_jobs
         from api_connections c left join companies co on co.id = c.company_id where c.id = $1`, [connId]);
    if (!row) throw httpError(404, 'Connection not found.');
    const { rows: runs } = await db.query('select * from import_runs where connection_id = $1 order by started_at desc limit 20', [connId]);
    res.json({ ...serializeConnection(row), runs: runs.map(camel) });
  });

  r.post('/connections', async (req, res) => {
    const b = parse(connectionInput, req.body);
    const config = validateConfig(b.provider, b.config);
    requireUsajobsEmail(b.provider, config);
    const { rows: [row] } = await db.query(
      `insert into api_connections (name, provider, config, secret_ciphertext, status, schedule_minutes, next_run_at, created_by)
       values ($1,$2,$3,$4,'active',$5, now(), $6) returning *`,
      [b.name, b.provider, config, secretForSave(b.provider, b.secret, false, null), b.scheduleMinutes, req.user.id]);
    res.status(201).json(serializeConnection(row));
  });

  r.put('/connections/:id', async (req, res) => {
    const connId = parse(id, req.params.id);
    const b = parse(connectionInput.omit({ provider: true }).extend({ status: z.enum(['active', 'paused']).optional() }), req.body);
    const { rows: [cur] } = await db.query('select * from api_connections where id = $1', [connId]);
    if (!cur) throw httpError(404, 'Connection not found.');
    const config = validateConfig(cur.provider, b.config);
    requireUsajobsEmail(cur.provider, config);
    const status = b.status && cur.status !== 'pending_review' && cur.status !== 'rejected' ? b.status : cur.status;
    const { rows: [row] } = await db.query(
      `update api_connections set name = $2, config = $3, secret_ciphertext = $4, schedule_minutes = $5, status = $6, updated_at = now(),
              next_run_at = case when $6 = 'active' and status <> 'active' then now() else next_run_at end
        where id = $1 returning *`,
      [connId, b.name, config, secretForSave(cur.provider, b.secret, b.clearSecret, cur.secret_ciphertext), b.scheduleMinutes, status]);
    res.json(serializeConnection(row));
  });

  r.post('/connections/:id/status', async (req, res) => {
    const connId = parse(id, req.params.id);
    const b = parse(z.object({ status: z.enum(['active', 'paused']) }), req.body);
    const { rows: [row] } = await db.query(
      `update api_connections set status = $2, updated_at = now(),
              next_run_at = case when $2 = 'active' and status <> 'active' then now() else next_run_at end
        where id = $1 and status in ('active', 'paused') returning *`, [connId, b.status]);
    if (!row) throw httpError(404, 'Connection not found (or it still needs review).');
    res.json(serializeConnection(row));
  });

  r.delete('/connections/:id', async (req, res) => {
    const connId = parse(id, req.params.id);
    await db.query("update jobs set status = 'closed', updated_at = now() where connection_id = $1 and status = 'open'", [connId]);
    const { rowCount } = await db.query('delete from api_connections where id = $1', [connId]);
    if (!rowCount) throw httpError(404, 'Connection not found.');
    res.json({ ok: true });
  });

  r.post('/connections/preview', async (req, res) => {
    const b = parse(connectionInput.pick({ provider: true, config: true, secret: true }).extend({ connectionId: id.optional() }), req.body);
    const config = validateConfig(b.provider, b.config);
    let saved = null;
    if (b.connectionId) ({ rows: [saved] } = await db.query('select secret_ciphertext from api_connections where id = $1', [b.connectionId]));
    try {
      res.json(await previewConnection({ provider: b.provider, config, secret: previewSecret(b.provider, b.secret, saved?.secret_ciphertext), connectionId: b.connectionId, fetchImpl, db }));
    } catch (err) {
      throw httpError(400, `Test failed: ${err.message}`);
    }
  });

  r.post('/connections/:id/run', async (req, res) => {
    const connId = parse(id, req.params.id);
    const { rows: [cur] } = await db.query('select status from api_connections where id = $1', [connId]);
    if (!cur) throw httpError(404, 'Connection not found.');
    if (cur.status === 'pending_review' || cur.status === 'rejected') throw httpError(400, 'Approve this connection before running it.');
    if (req.body?.background) {
      // Big imports can take longer than a host allows for one web request (Heroku: 30 seconds),
      // so answer as soon as the run has started; the page watches the import history for the result.
      const started = await new Promise((resolve) => {
        runConnection(connId, { trigger: 'manual', fetchImpl, db, onStarted: (runId) => resolve({ runId }) })
          .then((r) => resolve({ runId: r.runId, result: r }), (error) => resolve({ error }));
      });
      if (started.error) throw started.error;
      return res.status(202).json({ runId: started.runId, status: started.result?.status || 'running' });
    }
    res.json(await runConnection(connId, { trigger: 'manual', fetchImpl, db }));
  });

  r.post('/connections/:id/review', async (req, res) => {
    const connId = parse(id, req.params.id);
    const b = parse(z.object({ decision: z.enum(['approve', 'reject']) }), req.body);
    const { rows: [row] } = await db.query(
      `update api_connections set status = $2, next_run_at = case when $2 = 'active' then now() else next_run_at end, updated_at = now()
        where id = $1 and status in ('pending_review', 'rejected', 'paused') returning *`,
      [connId, b.decision === 'approve' ? 'active' : 'rejected']);
    if (!row) throw httpError(404, 'Connection not found.');
    if (row.created_by) {
      await notify(db, row.created_by, {
        kind: 'review', title: b.decision === 'approve' ? `Your job feed "${row.name}" is approved` : `Your job feed "${row.name}" was not approved`,
        body: b.decision === 'approve' ? 'We’ll import your student-eligible jobs automatically.' : 'Contact support if you have questions.',
        link: '/employer/feeds', dedupeKey: `conn-decision:${connId}:${b.decision}`, emailPref: 'email_status',
      });
    }
    res.json(serializeConnection(row));
  });

  // ---------- Companies ----------
  r.get('/companies', async (req, res) => {
    const status = ['pending', 'approved', 'rejected', 'suspended'].includes(req.query.status) ? req.query.status : null;
    const { rows } = await db.query(
      `select c.*, u.full_name as owner_name, u.email as owner_email,
              (select count(*)::int from jobs j where j.company_id = c.id and j.status in ('open', 'pending_review')) as jobs
         from companies c left join users u on u.id = c.created_by
        where ($1::text is null or c.status = $1) order by (c.status = 'pending') desc, c.created_at desc limit 200`, [status]);
    res.json(rows.map(camel));
  });

  r.post('/companies/:id/review', async (req, res) => {
    const companyId = parse(id, req.params.id);
    const b = parse(z.object({ decision: z.enum(['approved', 'rejected', 'suspended']), note: z.string().trim().max(500).default('') }), req.body);
    const company = await tx(async (c) => {
      const { rows: [co] } = await c.query(
        'update companies set status = $2, review_note = $3, reviewed_at = now(), reviewed_by = $4 where id = $1 returning *',
        [companyId, b.decision, b.note || null, req.user.id]);
      if (!co) throw httpError(404, 'Company not found.');
      if (b.decision === 'approved') {
        await c.query("update jobs set status = 'open', posted_at = coalesce(posted_at, now()), updated_at = now() where company_id = $1 and status = 'pending_review'", [companyId]);
      } else {
        await c.query("update jobs set status = 'pending_review', updated_at = now() where company_id = $1 and status = 'open'", [companyId]);
      }
      const { rows: members } = await c.query('select user_id from company_members where company_id = $1', [companyId]);
      for (const m of members) {
        await notify(c, m.user_id, {
          kind: 'review',
          title: b.decision === 'approved' ? `${co.name} is approved. Your jobs are live!` : `${co.name}'s account needs attention`,
          body: b.decision === 'approved' ? 'Students can now find and apply to your listings.' : b.note || 'Contact support for details.',
          link: '/employer', dedupeKey: `company:${companyId}:${b.decision}:${Date.now()}`, emailPref: 'email_status',
        });
      }
      return co;
    }, db);
    res.json(camel(company));
  });

  // ---------- Jobs moderation ----------
  r.get('/jobs', async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 100);
    const status = ['open', 'closed', 'pending_review', 'removed', 'draft'].includes(req.query.status) ? req.query.status : null;
    const { rows } = await db.query(
      `select j.id, j.title, j.company_name, j.source, j.status, j.job_type, j.workplace, j.posted_at, j.closes_at, j.eligibility_reason,
              (select string_agg(label, ' · ') from (select label from job_locations where job_id = j.id order by id limit 2) x) as location
         from jobs j where ($1 = '' or j.title ilike '%' || $1 || '%' or j.company_name ilike '%' || $1 || '%') and ($2::text is null or j.status = $2)
        order by j.updated_at desc limit 200`, [q.replace(/[%_\\]/g, ''), status]);
    res.json(rows.map(camel));
  });

  r.post('/jobs/:id/status', async (req, res) => {
    const b = parse(z.object({ status: z.enum(['open', 'removed', 'closed']) }), req.body);
    const { rowCount } = await db.query('update jobs set status = $2, updated_at = now() where id = $1', [parse(id, req.params.id), b.status]);
    if (!rowCount) throw httpError(404, 'Job not found.');
    res.json({ ok: true });
  });

  // ---------- Email outbox ----------
  r.get('/outbox', async (_req, res) => {
    const { rows } = await db.query('select id, to_email, subject, text_body, status, attempts, last_error, created_at, sent_at from email_outbox order by created_at desc limit 100');
    res.json(rows.map(camel));
  });

  return r;
}
