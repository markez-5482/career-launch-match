import { createHash, randomBytes } from 'node:crypto';

/** Random URL-safe token. Only its SHA-256 hash is stored in the database. */
export function newToken(bytes = 32) {
  return randomBytes(bytes).toString('base64url');
}

export function hashToken(token) {
  return createHash('sha256').update(String(token)).digest();
}
