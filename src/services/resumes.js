// Resume files: validate, store privately in the database, extract text, and suggest skills/links for the profile.
import { unlink, readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import mammoth from 'mammoth';
import { PDFParse } from 'pdf-parse';
import { config } from '../config.js';
import { HttpError } from '../http.js';
import { pool } from '../db.js';

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export function detectType(buf) {
  if (buf.length > 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-') return { ext: 'pdf', mime: 'application/pdf' };
  if (buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04 && buf.includes(Buffer.from('word/'))) {
    return { ext: 'docx', mime: DOCX_MIME };
  }
  return null;
}

const MAX_UNZIPPED_BYTES = 40 * 1024 * 1024; // a real resume unzips to well under 5 MB
const PARSE_TIME_LIMIT_MS = 20_000;
const PDF_PAGES = 10; // resumes are 1–3 pages; reading more only costs time

/**
 * How big a .docx gets once unzipped, from the zip's own table of contents (without unzipping).
 * Returns Infinity when the table is missing or says "very large", so "zip bombs" are refused.
 */
export function unzippedSize(buf) {
  const start = Math.max(0, buf.length - 65_557);
  let eocd = -1;
  for (let i = buf.length - 22; i >= start; i--) { if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; } }
  if (eocd < 0) return Infinity;
  const entries = buf.readUInt16LE(eocd + 10);
  let at = buf.readUInt32LE(eocd + 16);
  let total = 0;
  for (let n = 0; n < entries; n++) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) return Infinity;
    const size = buf.readUInt32LE(at + 24);
    if (size === 0xffffffff) return Infinity; // ZIP64: far bigger than any resume
    total += size;
    at += 46 + buf.readUInt16LE(at + 28) + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  return total;
}

const withTimeLimit = (promise, onTimeout) => {
  let timer;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => { timer = setTimeout(() => { onTimeout?.(); reject(new Error('Reading the file took too long.')); }, PARSE_TIME_LIMIT_MS); }),
  ]);
};

/** Text from a resume. Unreadable, oversized-when-unzipped or very slow files give '' (the file is still saved). */
export async function extractText(buf, type) {
  try {
    if (type.ext === 'pdf') {
      const parser = new PDFParse({ data: new Uint8Array(buf) });
      try {
        return (await withTimeLimit(parser.getText({ first: PDF_PAGES }), () => parser.destroy().catch(() => {}))).text || '';
      } finally { await parser.destroy().catch(() => {}); }
    }
    if (unzippedSize(buf) > MAX_UNZIPPED_BYTES) return '';
    const { value } = await withTimeLimit(mammoth.extractRawText({ buffer: buf }));
    return value || '';
  } catch {
    return '';
  }
}

export function storagePath(key) {
  const full = path.resolve(config.storageDir, key);
  if (!full.startsWith(path.resolve(config.storageDir) + path.sep)) throw new HttpError(400, 'Bad file path');
  return full;
}

// Files are kept in the resume_files table (not on disk), so hosts with temporary disks never lose them.
export async function saveResumeFile(userId, buf, type, db = pool) {
  const key = path.posix.join('resumes', String(userId), `${randomUUID()}.${type.ext}`);
  await db.query('insert into resume_files (storage_key, user_id, data) values ($1, $2, $3)', [key, userId, buf]);
  return key;
}

export async function readResumeFile(key, db = pool) {
  const { rows: [row] } = await db.query('select data from resume_files where storage_key = $1', [key]);
  if (row) return row.data;
  try { return await readFile(storagePath(key)); } // uploaded before version 2.6 (saved on disk)
  catch { throw new HttpError(404, 'That resume file is missing.'); }
}

export async function deleteResumeFile(key, db = pool) {
  await db.query('delete from resume_files where storage_key = $1', [key]);
  try { await unlink(storagePath(key)); } catch { /* not on disk */ }
}

/** Pull contact links out of resume text so we can offer to pre-fill the profile. */
export function extractLinks(text) {
  const t = String(text || '');
  const linkedin = t.match(/(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[A-Za-z0-9_%-]+\/?/i)?.[0];
  const github = t.match(/(?:https?:\/\/)?(?:www\.)?github\.com\/[A-Za-z0-9_-]+\/?/i)?.[0];
  const phone = t.match(/(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/)?.[0];
  const withProto = (u) => (u ? (u.startsWith('http') ? u : `https://${u}`) : null);
  return { linkedinUrl: withProto(linkedin), portfolioUrl: withProto(github), phone: phone || null };
}
