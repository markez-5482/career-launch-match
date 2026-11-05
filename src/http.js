// HTTP helpers shared by all routes.
import { z } from 'zod';

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const httpError = (status, message, details) => new HttpError(status, message, details);

// Zod's built-in messages ("Invalid input: expected string, received undefined") read like code.
// Messages written in a schema are kept; the built-in ones are turned into plain English.
const BUILT_IN = /^(Invalid input|Invalid option|Too big|Too small|Invalid (string|email|url|format|date|number))/;
export function friendlyIssue(issue) {
  if (!BUILT_IN.test(issue.message || '')) return issue.message;
  const kind = issue.origin || issue.expected;
  switch (issue.code) {
    case 'invalid_type':
      if (/received undefined|received null/.test(issue.message)) return 'This is required.';
      if (issue.expected === 'number' || issue.expected === 'int') return 'Enter a number.';
      if (issue.expected === 'boolean') return 'Choose yes or no.';
      if (issue.expected === 'array') return 'Choose from the list.';
      return 'Check this value.';
    case 'too_small':
      if (kind === 'string') return Number(issue.minimum) <= 1 ? 'This is required.' : `Use at least ${issue.minimum} characters.`;
      if (kind === 'array' || kind === 'set') return `Choose at least ${issue.minimum}.`;
      return `Enter ${issue.minimum} or more.`;
    case 'too_big':
      if (kind === 'string') return `Keep this under ${Number(issue.maximum) + 1} characters.`;
      if (kind === 'array' || kind === 'set') return `Choose up to ${issue.maximum}.`;
      return `Enter ${issue.maximum} or less.`;
    case 'invalid_value': return 'Choose one of the listed options.';
    case 'invalid_format': return issue.format === 'email' ? 'Enter a valid email address.' : 'Check the format of this value.';
    default: return 'Check this value.';
  }
}

/** Validate input with a zod schema; throws a 400 with friendly field messages. */
export function parse(schema, data) {
  const r = schema.safeParse(data ?? {});
  if (r.success) return r.data;
  const fields = {};
  for (const issue of r.error.issues) {
    const key = issue.path.join('.') || '_';
    if (!fields[key]) fields[key] = friendlyIssue(issue);
  }
  const first = Object.values(fields)[0] || 'Check the form and try again.';
  throw new HttpError(400, first, { fields });
}

export const id = z.coerce.number().int().positive();

/** For links people can type or share (like /jobs/12): a bad id means "not found", not "invalid input". */
export function idOr404(value, message = 'Not found.') {
  const r = id.max(2147483647).safeParse(value);
  if (!r.success) throw new HttpError(404, message);
  return r.data;
}

/** Map snake_case DB rows to camelCase for the API */
export function camel(row) {
  if (!row) return row;
  const out = {};
  for (const [k, v] of Object.entries(row)) out[k.replace(/_([a-z])/g, (_, c) => c.toUpperCase())] = v;
  return out;
}

export function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (k) {
      try { out[k] = decodeURIComponent(part.slice(i + 1).trim()); } catch { out[k] = part.slice(i + 1).trim(); }
    }
  }
  return out;
}
