// Password hashing with scrypt (built into Node, memory-hard, no native modules needed).
import { scrypt as _scrypt, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(_scrypt);
const N = 16384, R = 8, P = 1, KEYLEN = 64;

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scrypt(String(password).normalize('NFKC'), salt, KEYLEN, { N, r: R, p: P, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password, stored) {
  try {
    const [algo, n, r, p, saltB64, keyB64] = String(stored).split('$');
    if (algo !== 'scrypt') return false;
    const expected = Buffer.from(keyB64, 'base64');
    const key = await scrypt(String(password).normalize('NFKC'), Buffer.from(saltB64, 'base64'), expected.length, {
      N: Number(n), r: Number(r), p: Number(p), maxmem: 64 * 1024 * 1024,
    });
    return key.length === expected.length && timingSafeEqual(key, expected);
  } catch {
    return false;
  }
}

/** Returns a message describing what's wrong, or null if the password is acceptable. */
export function passwordProblem(password, { email, name } = {}) {
  const pw = String(password || '');
  if (pw.length < 10) return 'Use at least 10 characters.';
  if (pw.length > 200) return 'Use 200 characters or fewer.';
  const lower = pw.toLowerCase();
  if (email && lower.includes(String(email).split('@')[0].toLowerCase()) && String(email).split('@')[0].length >= 4) return "Don't include your email name in your password.";
  if (/^(.)\1+$/.test(pw)) return 'Avoid repeating one character.';
  const common = ['password', '1234567890', 'qwertyuiop', 'letmein', 'iloveyou', 'welcome1', 'careerlaunch'];
  if (common.some((c) => lower.includes(c))) return 'That password is too easy to guess.';
  if (name && name.length >= 4 && lower.includes(name.toLowerCase().split(' ')[0])) return "Don't include your name in your password.";
  return null;
}
