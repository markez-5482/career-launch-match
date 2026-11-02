// Checks everything the site needs and explains how to fix what's wrong.  Run: npm run doctor
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT, config } from '../src/config.js';
import { dbErrorHelp } from '../src/dbErrors.js';

const quiet = process.argv.includes('--quiet');
let problems = 0;
const ok = (m) => { if (!quiet) console.log(`  \x1b[32m✔\x1b[0m ${m}`); };
const bad = (m, fix) => { problems++; console.log(`  \x1b[31m✖\x1b[0m ${m}${fix ? `\n      → ${fix}` : ''}`); };
const warn = (m, fix) => { if (!quiet) console.log(`  \x1b[33m!\x1b[0m ${m}${fix ? `\n      → ${fix}` : ''}`); };

if (!quiet) console.log('\nCareer Launch Match: health check\n');

const [maj, min] = process.versions.node.split('.').map(Number);
if (maj > 20 || (maj === 20 && min >= 12)) ok(`Node.js ${process.versions.node}`);
else bad(`Node.js ${process.versions.node} is too old`, 'Run: bash install.sh   (installs Node.js 22)');

if (!existsSync(path.join(ROOT, 'node_modules', 'express'))) bad('Libraries are not installed', 'Run: npm install');
else ok('Libraries installed');

if (!existsSync(path.join(ROOT, '.env'))) bad('No .env settings file', 'Run: bash install.sh   (or npm run setup)');
else {
  ok('.env found');
  const env = readFileSync(path.join(ROOT, '.env'), 'utf8');
  if (!/^CLM_SECRET_KEY=.{40,}$/m.test(env)) bad('CLM_SECRET_KEY is empty', 'Run: npm run setup   or add a key (see README)');
}

const pg = (await import('pg')).default;
const client = new pg.Client({ connectionString: config.databaseUrl, connectionTimeoutMillis: 5000 });
try {
  await client.connect();
  ok(`Connected to PostgreSQL (${new URL(config.databaseUrl).pathname.slice(1)})`);
  const { rows: [m] } = await client.query("select to_regclass('public.schema_migrations') is not null as has");
  if (!m.has) bad('Tables are not created yet', 'Run: npm run migrate');
  else {
    ok('Tables created');
    const { rows: [c] } = await client.query(`select (select count(*)::int from zip_codes) as zips, (select count(*)::int from skills) as skills,
      (select count(*)::int from users where role = 'admin') as admins, (select count(*)::int from jobs where status = 'open') as jobs,
      (select count(*)::int from api_connections where provider = 'usajobs' and (secret_ciphertext is not null) ) as usa_key,
      (select status from api_connections where provider = 'usajobs' and company_id is null limit 1) as usa_status`);
    if (c.zips < 1000 || c.skills < 50) bad('ZIP codes and skills are not loaded', 'Run: npm run seed -- --demo');
    else ok(`${c.zips.toLocaleString()} ZIP codes and ${c.skills} skills loaded`);
    if (!c.admins) warn('No admin account yet', 'Run: npm run create-admin -- you@example.com "Your Name"');
    else ok(`${c.admins} admin account${c.admins === 1 ? '' : 's'}`);
    ok(`${c.jobs} open job${c.jobs === 1 ? '' : 's'}`);
    if (!c.usa_key && !config.usajobs.apiKey) warn('USAJOBS key not added yet', 'Sign in as admin → API connections → USAJOBS');
    else ok(`USAJOBS key saved (connection is ${c.usa_status || 'missing'})`);
  }
} catch (err) {
  bad(`Can’t use the database: ${err.message}`, dbErrorHelp(err));
} finally {
  await client.end().catch(() => {});
}

if (!config.smtp.host) warn('Email is in development mode (emails go to Admin → Email outbox)', 'Add SMTP settings in .env when you’re ready to send real email');
if (!quiet) console.log(problems ? `\n${problems} problem${problems === 1 ? '' : 's'} to fix.\n` : '\nEverything looks good. Start the site with: npm run dev\n');
process.exit(problems ? 1 : 0);
