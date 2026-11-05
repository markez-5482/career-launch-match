// Encrypts API keys before they are stored in the database (AES-256-GCM).
// The encryption key lives only in the CLM_SECRET_KEY environment variable, never in the database.
import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto';
import { config } from '../config.js';

function key() {
  const raw = config.secretKey;
  if (!raw) throw new Error('CLM_SECRET_KEY is not set. Run `npm run setup` to create one.');
  const buf = Buffer.from(raw, 'base64');
  if (buf.length === 32) return buf;
  // A long random value in another format (e.g. one a host generated) is turned into a 32-byte key
  if (raw.length >= 32) return createHash('sha256').update(raw).digest();
  throw new Error('CLM_SECRET_KEY must be 32 bytes, base64-encoded. Run `npm run setup` to create one.');
}

export function encryptSecret(value) {
  if (value === null || value === undefined || value === '') return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString('base64')}.${tag.toString('base64')}.${data.toString('base64')}`;
}

export function decryptSecret(stored) {
  if (!stored) return null;
  const [v, ivB64, tagB64, dataB64] = String(stored).split('.');
  if (v !== 'v1') throw new Error('Unknown secret format');
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const text = Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8');
  return JSON.parse(text);
}

/** "abcd1234wxyz" -> "••••wxyz" so the UI can show that a key is saved without revealing it */
export function maskSecret(value) {
  const s = String(value || '');
  if (!s) return '';
  return `••••${s.slice(-4)}`;
}
