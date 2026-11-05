// Runs an API connection: fetch → normalize → student-eligibility filter → save → close jobs that disappeared.
import { pool, tx } from '../db.js';
import { getConnector } from '../connectors/index.js';
import { decryptSecret } from '../security/secrets.js';
import { prepareJob, upsertJob } from './jobStore.js';

const MAX_SKIP_SAMPLES = 25;

function summarizeReasons(skips) {
  const counts = new Map();
  for (const s of skips) counts.set(s.reason, (counts.get(s.reason) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([reason, count]) => ({ reason, count }));
}

/**
 * Dry run: shows what a connection would import, without saving anything.
 */
export async function previewConnection({ provider, config, secret, connectionId = null, fetchImpl, db = pool, limit = 25 }) {
  const connector = getConnector(provider);
  const parsed = connector.configSchema.parse(config || {});
  // A test only reads the first pages, so it finishes well inside a web host's 30-second request limit
  const raw = await connector.fetchJobs({ config: parsed, secret, fetchImpl, preview: true });
  const previewNote = connector.previewNote ? connector.previewNote(parsed) : null;
  const geoCache = new Map();
  const items = [];
  const skips = [];
  let eligible = 0;
  let errors = 0;
  for (const r of raw) {
    let n;
    try { n = connector.normalize(r, { connectionId }); } catch (e) { errors++; skips.push({ title: '(unreadable item)', reason: `Couldn't read item: ${e.message}` }); continue; }
    const result = await prepareJob(db, n, { geoCache });
    if (result.ok) {
      eligible++;
      if (items.length < limit) {
        const j = result.job;
        items.push({
          eligible: true, title: j.title, companyName: j.companyName, jobType: j.jobType, reason: j.eligibilityReason,
          location: j.locations.map((l) => l.label).slice(0, 3).join(' · ') || (j.workplace === 'remote' ? 'Remote' : 'Not listed'),
          workplace: j.workplace, category: j.category, skills: j.skillIds.length, applyUrl: j.applyUrl,
          closesAt: j.closesAt, postedAt: j.postedAt, geocoded: j.locations.some((l) => l.lat != null),
        });
      }
    } else {
      skips.push({ title: n.title || '(no title)', reason: result.reason });
      if (items.length < limit) {
        items.push({ eligible: false, title: n.title || '(no title)', companyName: n.companyName, reason: result.reason, postedAt: n.postedAt || null,
          location: (n.locations || []).map((l) => l.label).filter(Boolean).slice(0, 3).join(' · ') });
      }
    }
  }
  const rawSample = raw.slice(0, 10).map((r) => {
    if (r && typeof r === 'object' && 'item' in r && '__conf' in r) return r.item; // custom JSON: drop our wrapper (and its settings)
    const rest = Object.fromEntries(Object.entries(r || {}).filter(([k]) => !k.startsWith('__'))); // drop our own helper fields
    return rest;
  });
  return { fetched: raw.length, eligible, skipped: skips.length, errors, items, skipReasons: summarizeReasons(skips), rawSample, previewNote };
}

/**
 * Real run: saves eligible jobs and records an import_runs row.
 */
export async function runConnection(connectionId, { trigger = 'manual', fetchImpl, db = pool, onStarted } = {}) {
  const lockClient = await db.connect();
  let runId = null;
  try {
    const { rows: [{ locked }] } = await lockClient.query("select pg_try_advisory_lock(hashtext('clm-import'), $1::int) as locked", [connectionId]);
    if (!locked) {
      const e = new Error('This connection is already running. Try again in a minute.');
      e.status = 409;
      throw e;
    }
    const { rows: [conn] } = await db.query(
      `select c.*, co.name as company_name, co.status as company_status
         from api_connections c left join companies co on co.id = c.company_id where c.id = $1`, [connectionId]);
    if (!conn) throw Object.assign(new Error('Connection not found'), { status: 404 });

    const { rows: [run] } = await db.query('insert into import_runs (connection_id, trigger) values ($1, $2) returning id, started_at', [connectionId, trigger]);
    runId = run.id;
    onStarted?.(runId);
    const stats = { fetched: 0, eligible: 0, inserted: 0, updated: 0, skipped: 0, closed: 0, errors: 0 };
    const skips = [];
    let fatal = null;

    try {
      const connector = getConnector(conn.provider);
      const parsed = connector.configSchema.parse(conn.config || {});
      const secret = conn.secret_ciphertext ? decryptSecret(conn.secret_ciphertext) : null;
      const raw = await connector.fetchJobs({ config: parsed, secret, fetchImpl });
      stats.fetched = raw.length;
      const geoCache = new Map();
      const prepared = [];
      for (const r of raw) {
        try {
          const n = connector.normalize(r, { connectionId });
          const result = await prepareJob(db, n, { geoCache, companyName: conn.company_id ? conn.company_name : null });
          if (result.ok) prepared.push(result.job);
          else { stats.skipped++; if (skips.length < MAX_SKIP_SAMPLES) skips.push({ title: n.title || '(no title)', reason: result.reason }); }
        } catch (e) {
          stats.errors++;
          if (skips.length < MAX_SKIP_SAMPLES) skips.push({ title: '(unreadable item)', reason: e.message.slice(0, 200) });
        }
      }
      stats.eligible = prepared.length;
      const status = conn.company_id && conn.company_status !== 'approved' ? 'pending_review' : 'open';
      const source = conn.provider;
      // Save in batches of 100 per transaction
      for (let i = 0; i < prepared.length; i += 100) {
        await tx(async (client) => {
          for (const job of prepared.slice(i, i + 100)) {
            const row = await upsertJob(client, job, { source, connectionId, companyId: conn.company_id, status });
            if (row.inserted) stats.inserted++; else stats.updated++;
          }
        }, db);
      }
      // Jobs from this connection that weren't in the feed this time have been taken down
      if (stats.fetched > 0 && stats.errors < stats.fetched) {
        const { rowCount } = await db.query(
          `update jobs set status = 'closed', updated_at = now()
             where connection_id = $1 and status in ('open', 'pending_review') and last_seen_at < $2`,
          [connectionId, run.started_at]);
        stats.closed = rowCount;
      }
    } catch (e) {
      fatal = e;
    }

    const runStatus = fatal ? 'failed' : stats.errors ? 'partial' : 'success';
    const errorMessage = fatal ? String(fatal.message || fatal).slice(0, 1000) : null;
    await db.query(
      `update import_runs set status = $2, finished_at = now(), fetched = $3, eligible = $4, inserted = $5, updated = $6,
              skipped = $7, closed = $8, errors = $9, error_message = $10, skip_samples = $11 where id = $1`,
      [runId, runStatus, stats.fetched, stats.eligible, stats.inserted, stats.updated, stats.skipped, stats.closed, stats.errors, errorMessage, JSON.stringify(skips)]);
    await db.query(
      // A failed run (job site down, timed out) tries again in 30 minutes instead of waiting a whole cycle
      `update api_connections set last_run_at = now(), last_run_status = $2, last_error = $3,
              next_run_at = now() + make_interval(mins => case when $2 = 'failed' then least(schedule_minutes, 30) else schedule_minutes end),
              updated_at = now() where id = $1`,
      [connectionId, runStatus, errorMessage]);
    return { runId, status: runStatus, error: errorMessage, ...stats, skipReasons: summarizeReasons(skips) };
  } finally {
    try { await lockClient.query("select pg_advisory_unlock(hashtext('clm-import'), $1::int)", [connectionId]); } catch { /* ignore */ }
    lockClient.release();
  }
}

/** Mark jobs whose closing date has passed as closed. */
export async function closeExpiredJobs(db = pool) {
  const { rowCount } = await db.query(`update jobs set status = 'closed', updated_at = now() where status = 'open' and closes_at < now()`);
  return rowCount;
}
