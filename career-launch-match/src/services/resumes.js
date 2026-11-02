// Resume files: validate, store privately on disk, extract text, and suggest skills/links for the profile.
import { mkdir, writeFile, unlink, readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import mammoth from 'mammoth';
import { PDFParse } from 'pdf-parse';
import { config } from '../config.js';
import { HttpError } from '../http.js';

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

export async function saveResumeFile(userId, buf, type) {
  const key = path.join('resumes', String(userId), `${randomUUID()}.${type.ext}`);
  const full = storagePath(key);
  await mkdir(path.dirname(full), { recursive: true, mode: 0o700 });
  await writeFile(full, buf, { mode: 0o600 });
  return key;
}

export async function readResumeFile(key) { return readFile(storagePath(key)); }

export async function deleteResumeFile(key) {
  try { await unlink(storagePath(key)); } catch { /* already gone */ }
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
