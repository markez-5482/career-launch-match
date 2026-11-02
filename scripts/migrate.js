// Applies every .sql file in db/migrations that hasn't been applied yet, in order.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from '../src/config.js';
import { pool } from '../src/db.js';

export async function migrate(p = pool, { quiet = false } = {}) {
  await p.query(`create table if not exists schema_migrations (
    version text primary key, applied_at timestamptz not null default now())`);
  const dir = path.join(ROOT, 'db', 'migrations');
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  const { rows } = await p.query('select version from schema_migrations');
  const done = new Set(rows.map((r) => r.version));
  let applied = 0;
  for (const file of files) {
    if (done.has(file)) continue;
    const sql = readFileSync(path.join(dir, file), 'utf8');
    const client = await p.connect();
    try {
      await client.query('begin');
      await client.query(sql);
      await client.query('insert into schema_migrations (version) values ($1)', [file]);
      await client.query('commit');
      applied++;
      if (!quiet) console.log(`  applied ${file}`);
    } catch (err) {
      await client.query('rollback');
      throw new Error(`Migration ${file} failed: ${err.message}`);
    } finally {
      client.release();
    }
  }
  if (!quiet) console.log(applied ? `Migrations complete (${applied} applied).` : 'Database is already up to date.');
  return applied;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  migrate()
    .then(() => pool.end())
    .catch((err) => { console.error(err.message); process.exit(1); });
}
