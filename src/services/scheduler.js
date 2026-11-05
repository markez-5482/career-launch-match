// Background work, once a minute: run due API imports, close expired jobs, send reminders and emails.
// A PostgreSQL advisory lock makes sure only one server does this even if you run several.
import { config } from '../config.js';
import { pool } from '../db.js';
import { runConnection, closeExpiredJobs } from './importer.js';
import { runReminders } from './reminders.js';
import { sendQueuedEmails } from './mailer.js';

let timer = null;
let running = false;
let lastCleanup = 0;

export async function tick(db = pool, { fetchImpl } = {}) {
  if (running) return null;
  running = true;
  let client;
  try {
    client = await db.connect();
  } catch (err) {
    running = false; // the database was briefly unreachable: try again on the next tick instead of stopping for good
    throw err;
  }
  const summary = { imports: 0, closed: 0, reminders: 0, emails: null };
  try {
    const { rows: [{ locked }] } = await client.query("select pg_try_advisory_lock(hashtext('clm-scheduler')) as locked");
    if (!locked) return null;
    try {
      const { rows: due } = await db.query(
        `select id from api_connections where status = 'active' and (next_run_at is null or next_run_at <= now())
          order by next_run_at nulls first limit 3`);
      for (const { id } of due) {
        try { await runConnection(id, { trigger: 'schedule', fetchImpl, db }); summary.imports++; } catch (err) {
          if (err.status === 409) continue; // someone clicked Run now; that run will set the next time
          console.error(`[scheduler] import ${id} failed:`, err.message);
          await db.query('update api_connections set next_run_at = now() + interval \'30 minutes\', last_error = $2 where id = $1', [id, err.message]);
        }
      }
      summary.closed = await closeExpiredJobs(db);
      summary.reminders = await runReminders(db);
      summary.emails = await sendQueuedEmails(db);
      if (Date.now() - lastCleanup > 6 * 3600 * 1000) {
        await db.query('delete from sessions where expires_at < now()');
        await db.query("delete from auth_tokens where expires_at < now() - interval '7 days'");
        lastCleanup = Date.now();
      }
    } finally {
      await client.query("select pg_advisory_unlock(hashtext('clm-scheduler'))");
    }
    return summary;
  } finally {
    client.release();
    running = false;
  }
}

export function startScheduler() {
  if (!config.schedulerEnabled || timer) return;
  const run = () => tick().catch((err) => console.error('[scheduler]', err.message));
  setTimeout(run, 5000);
  timer = setInterval(run, config.schedulerTickSeconds * 1000);
  timer.unref?.();
  console.log(`[scheduler] running every ${config.schedulerTickSeconds}s`);
}

export function stopScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
}
