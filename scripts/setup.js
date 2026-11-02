// First-time setup: creates .env with a fresh encryption key and prints the database commands to run.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envPath = path.join(root, '.env');
mkdirSync(path.join(root, 'storage', 'resumes'), { recursive: true });

if (existsSync(envPath)) {
  console.log('.env already exists, so it was left unchanged.');
  const env = readFileSync(envPath, 'utf8');
  if (!/^CLM_SECRET_KEY=.+$/m.test(env)) console.log('⚠ CLM_SECRET_KEY is empty in .env. Add one with:  node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'base64\'))"');
  process.exit(0);
}

const dbPassword = randomBytes(18).toString('base64url');
let env = readFileSync(path.join(root, '.env.example'), 'utf8');
env = env.replace(/^CLM_SECRET_KEY=.*$/m, `CLM_SECRET_KEY=${randomBytes(32).toString('base64')}`);
env = env.replace(/^DATABASE_URL=.*$/m, `DATABASE_URL=postgres://clm:${dbPassword}@localhost:5432/career_launch_match`);
writeFileSync(envPath, env, { mode: 0o600 });

console.log(`
✔ Created .env with a new encryption key.

Next, create the database user and database. On Linux run:

  sudo -u postgres psql -c "CREATE USER clm WITH PASSWORD '${dbPassword}';"
  sudo -u postgres psql -c "CREATE DATABASE career_launch_match OWNER clm;"

Then:

  npm run migrate        # builds the tables
  npm run seed -- --demo # loads ZIP codes, skills, and demo accounts/jobs
  npm run dev            # starts the site at http://localhost:3000
`);
