// Greenhouse public job board API (no key needed). Many companies host their careers page on Greenhouse.
// Board token = the name in https://boards.greenhouse.io/<token>
import { z } from 'zod';
import { safeFetchJson } from '../security/safeFetch.js';
import { htmlToText, firstSentences, safeUrl, toDate, cleanString } from '../lib/text.js';
import { parseLocationText } from '../lib/geo.js';
import { inferCategory } from '../lib/categories.js';

export const greenhouse = {
  provider: 'greenhouse',
  label: 'Greenhouse job board',
  description: 'Imports a company’s public Greenhouse careers page. No API key needed.',
  docsUrl: 'https://developers.greenhouse.io/job-board.html',
  secretFields: [],
  configSchema: z.object({
    // Accepts the name, or a pasted careers / API link (".../boards/stripe/jobs", "job-boards.greenhouse.io/stripe/jobs/123")
    boardToken: z.preprocess((v) => {
      const t = String(v ?? '').trim().replace(/^GET\s+/i, '').replace(/[{}]/g, '');
      const m = t.match(/greenhouse\.io\/(?:v1\/boards\/|embed\/job_board\?for=)?([a-z0-9_-]+)/i);
      return (m ? m[1] : t).replace(/[{}]/g, '').toLowerCase();
    }, z.string().regex(/^[a-z0-9_-]{2,80}$/i, 'Board name looks like "stripe" (from job-boards.greenhouse.io/stripe)')),
    companyName: z.string().trim().max(200).default(''),
  }),
  configFields: [
    { key: 'boardToken', label: 'Board name', placeholder: 'stripe', help: 'Type the name (like stripe), or paste a link to one of the company’s Greenhouse job pages.' },
    { key: 'companyName', label: 'Company name (optional)', placeholder: 'Uses the board’s name if blank' },
  ],

  async fetchJobs({ config, fetchImpl, preview = false }) {
    const token = encodeURIComponent(config.boardToken);
    let data;
    try {
      data = await safeFetchJson(`https://boards-api.greenhouse.io/v1/boards/${token}/jobs?content=true`, { fetchImpl, retries: preview ? 0 : 2 });
    } catch (err) {
      if (err.status === 404) {
        const e = new Error(`Greenhouse has no public job board named “${config.boardToken}”. Check the spelling, or the company may have turned its public board off.`);
        e.status = 404;
        throw e;
      }
      throw err;
    }
    let boardName = config.companyName;
    if (!boardName) {
      try { boardName = (await safeFetchJson(`https://boards-api.greenhouse.io/v1/boards/${token}`, { fetchImpl, retries: preview ? 0 : 2 }))?.name; } catch { /* optional */ }
    }
    return (data?.jobs || []).map((j) => ({ ...j, __company: boardName || config.boardToken, __token: config.boardToken }));
  },

  normalize(j) {
    const locText = j.location?.name || '';
    const pieces = locText.split(/\s*(?:;|\||\/| or )\s*/i).filter(Boolean);
    const locations = (pieces.length ? pieces : [locText]).map(parseLocationText);
    const remote = locations.length > 0 && locations.every((l) => l.remote);
    const hybrid = /hybrid/i.test(locText);
    const description = htmlToText(j.content);
    const departments = (j.departments || []).map((d) => d.name).join(', ');
    const meta = (j.metadata || []).map((m) => `${m.name}: ${Array.isArray(m.value) ? m.value.join(', ') : m.value ?? ''}`).join(' ');
    return {
      externalId: `${j.__token}:${j.id}`,
      title: cleanString(j.title, 200),
      companyName: cleanString(j.__company, 200),
      description,
      summary: firstSentences(description, 300),
      applyUrl: safeUrl(j.absolute_url),
      postedAt: toDate(j.first_published || j.updated_at),
      closesAt: null,
      locations: locations.filter((l) => !l.remote || locations.length === 1).map(({ remote: _r, ...l }) => l),
      workplace: remote ? 'remote' : hybrid ? 'hybrid' : 'onsite',
      payMin: null, payMax: null, payPeriod: null,
      hiringPaths: [], lowGrade: null,
      jobTypeHint: /intern|co-?op/i.test(`${j.title} ${meta}`) ? 'internship' : /entry|new grad|early career|university|campus/i.test(`${j.title} ${departments} ${meta}`) ? 'entry_level' : null,
      category: inferCategory(j.title, departments),
      majors: [],
      requiredDocuments: null,
    };
  },
};
