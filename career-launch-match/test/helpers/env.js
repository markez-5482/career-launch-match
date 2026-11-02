// Must be imported FIRST in every integration test: points the app at the test database.
import { readFileSync, existsSync, mkdtempSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let mainUrl = process.env.DATABASE_URL;
if (!mainUrl && existsSync(path.join(root, '.env'))) {
  mainUrl = readFileSync(path.join(root, '.env'), 'utf8').match(/^DATABASE_URL=(.*)$/m)?.[1]?.trim();
}
const testUrl = process.env.TEST_DATABASE_URL || (mainUrl ? mainUrl.replace(/\/([^/?]+)(\?|$)/, '/$1_test$2') : '');
if (!testUrl) throw new Error('Set TEST_DATABASE_URL (or DATABASE_URL in .env) to run integration tests.');

process.env.DATABASE_URL = testUrl;
process.env.NODE_ENV = 'test';
process.env.SCHEDULER_ENABLED = 'false';
process.env.PUBLIC_URL = 'http://localhost:3999';
process.env.STORAGE_DIR = mkdtempSync(path.join(os.tmpdir(), 'clm-test-storage-'));
process.env.CLM_SECRET_KEY = process.env.CLM_SECRET_KEY || randomBytes(32).toString('base64');
process.env.SMTP_HOST = '';
process.env.USAJOBS_EMAIL = ''; // tests set the email on the connection itself
process.env.USAJOBS_API_KEY = '';
