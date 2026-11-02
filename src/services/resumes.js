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

export async function extractText(buf, type) {
  try {
    if (type.ext === 'pdf') {
      const parser = new PDFParse({ data: new Uint8Array(buf) });
      try { return (await parser.getText()).text || ''; } finally { await parser.destroy(); }
    }
    const { value } = await mammoth.extractRawText({ buffer: buf });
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
