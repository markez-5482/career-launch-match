// Shared logic for creating, editing and showing API connections (used by admin and employer routes).
import { z } from 'zod';
import { getConnector } from '../connectors/index.js';
import { encryptSecret, decryptSecret, maskSecret } from '../security/secrets.js';
import { httpError, camel } from '../http.js';

export const connectionInput = z.object({
  name: z.string().trim().min(2, 'Give the connection a name').max(120),
  provider: z.enum(['usajobs', 'themuse', 'greenhouse', 'lever', 'custom_json']),
  config: z.record(z.string(), z.any()).default({}),
  secret: z.record(z.string(), z.string().max(2000)).optional(),
  clearSecret: z.boolean().optional(),
  scheduleMinutes: z.coerce.number().int().min(15).max(10080).default(1440),
});

/** Validate provider config; throws 400 with the first problem */
export function validateConfig(provider, config) {
  const connector = getConnector(provider);
  const r = connector.configSchema.safeParse(config || {});
  if (!r.success) {
    const issue = r.error.issues[0];
    throw httpError(400, issue.message, { fields: { [`config.${issue.path.join('.')}`]: issue.message } });
  }
  return r.data;
}

/** Keep only known, non-empty secret fields */
export function cleanSecret(provider, secret) {
  if (!secret) return null;
  const connector = getConnector(provider);
  const allowed = new Set(connector.secretFields.map((f) => f.key));
  const out = Object.fromEntries(Object.entries(secret).filter(([k, v]) => allowed.has(k) && String(v).trim()).map(([k, v]) => [k, String(v).trim()]));
  return Object.keys(out).length ? out : null;
}

export function serializeConnection(row) {
  let secretMask = {};
  if (row.secret_ciphertext) {
    try {
      const s = decryptSecret(row.secret_ciphertext) || {};
      secretMask = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, maskSecret(v)]));
    } catch { secretMask = { _error: 'Saved key can’t be read (CLM_SECRET_KEY changed). Re-enter it.' }; }
  }
  const c = camel(row);
  delete c.secretCiphertext;
  return { ...c, secretSaved: !!row.secret_ciphertext, secretMask };
}

/** Resolve which secret to use for a preview: the typed one, else the saved one */
export function previewSecret(provider, typed, savedCiphertext) {
  const t = cleanSecret(provider, typed);
  if (t) return t;
  if (savedCiphertext) { try { return decryptSecret(savedCiphertext); } catch { return null; } }
  return null;
}

export function secretForSave(provider, secret, clearSecret, existingCiphertext) {
  if (clearSecret) return null;
  const s = cleanSecret(provider, secret);
  if (!s) return existingCiphertext ?? null;
  // Merge with existing secret fields so partial updates don't wipe other fields
  let merged = s;
  if (existingCiphertext) { try { merged = { ...decryptSecret(existingCiphertext), ...s }; } catch { merged = s; } }
  return encryptSecret(merged);
}
