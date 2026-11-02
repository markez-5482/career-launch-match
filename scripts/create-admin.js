// Creates (or promotes) an admin account.  Usage: npm run create-admin -- you@school.edu "Your Name"
import readline from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { pool } from '../src/db.js';
import { hashPassword, passwordProblem } from '../src/security/passwords.js';

const [email, ...nameParts] = process.argv.slice(2);
if (!email || !email.includes('@')) {
  console.log('Usage: npm run create-admin -- you@example.com "Your Name"');
  process.exit(1);
}
const rl = readline.createInterface({ input: stdin, output: stdout });
const password = await rl.question('Choose a password (10+ characters): ');
rl.close();
const problem = passwordProblem(password, { email });
if (problem) { console.error(problem); process.exit(1); }
const hash = await hashPassword(password);
const { rows: [u] } = await pool.query(
  `insert into users (email, password_hash, role, full_name, email_verified_at) values ($1, $2, 'admin', $3, now())
   on conflict (lower(email)) do update set role = 'admin', password_hash = excluded.password_hash returning id`,
  [email.trim(), hash, nameParts.join(' ') || 'Admin']);
await pool.query('insert into notification_prefs (user_id) values ($1) on conflict do nothing', [u.id]);
console.log(`✔ ${email} is an admin. Sign in at /login`);
await pool.end();
