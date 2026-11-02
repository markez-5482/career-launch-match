// The Muse public jobs API (https://www.themuse.com/developers/api/v2).
// Works without a key (about 500 requests an hour); a free key raises the limit.
// We only ask for the "Internship" and "Entry Level" levels, and the student filter still checks every job.
import { z } from 'zod';
import { safeFetchJson } from '../security/safeFetch.js';
import { htmlToText, firstSentences, safeUrl, toDate, cleanString } from '../lib/text.js';
import { parseLocationText } from '../lib/geo.js';
import { inferCategory } from '../lib/categories.js';

const BASE = 'https://www.themuse.com/api/public/jobs';
const LEVELS = ['Internship', 'Entry Level'];
const MAX_PAGE = 99; // The Muse refuses pages past 99 (20 jobs a page)

export const themuse = {
  provider: 'themuse',
  label: 'The Muse',
  description: 'Internships and entry-level jobs from thousands of companies. Works without a key.',
  docsUrl: 'https://www.themuse.com/developers/api/v2',
  adminOnly: true,
  secretFields: [{ key: 'apiKey', label: 'API key (optional)', help: 'Not required. A free key from The Muse raises the hourly limit.' }],
  configSchema: z.object({
    levels: z.array(z.enum(LEVELS)).min(1, 'Pick at least one level').default(LEVELS),
    locations: z.string().trim().max(500).default(''),
    categories: z.string().trim().max(500).default(''),
    usOnly: z.boolean().default(true),
    maxPages: z.coerce.number().int().min(1).max(MAX_PAGE + 1).default(10),
  }),
  configFields: [
    { key: 'levels', label: 'Job levels', type: 'multi', options: [['Internship', 'Internships'], ['Entry Level', 'Entry level']], default: LEVELS },
    { key: 'locations', label: 'Locations (optional)', placeholder: 'Atlanta, GA; Flexible / Remote', help: 'Separate with semicolons, written the way The Muse writes them. Leave blank for everywhere.' },
    { key: 'categories', label: 'Categories (optional)', placeholder: 'Software Engineering; Data and Analytics', help: 'Separate with semicolons. Leave blank for all fields.' },
    { key: 'usOnly', label: 'U.S. and remote jobs only', type: 'checkbox', default: true },
    { key: 'maxPages', label: 'Pages per level per run (20 jobs a page)', type: 'number', default: 10 },
  ],

  async fetchJobs({ config, secret, fetchImpl }) {
    const list = (s) => String(s || '').split(';').map((x) => x.trim()).filter(Boolean);
    const byId = new Map();
    // One search per level, so every job is tagged with the level it came from (and each level gets its own page budget)
    for (const level of config.levels?.length ? config.levels : LEVELS) {
      let page = 0;
      let first = 0; // the first page number the API accepts
      let lastPage = Math.min(config.maxPages, MAX_PAGE + 1) - 1;
      while (page <= lastPage) {
        const params = new URLSearchParams({ page: String(page), descending: 'true' });
        params.append('level', level);
        for (const l of list(config.locations)) params.append('location', l);
        for (const c of list(config.categories)) params.append('category', c);
        if (secret?.apiKey) params.set('api_key', secret.apiKey);
        let data;
        try {
          data = await safeFetchJson(`${BASE}?${params}`, { fetchImpl });
        } catch (err) {
          // Pages start at 0; if the API ever starts counting at 1, try again from page 1
          if (page === 0 && err.status >= 400 && err.status < 500 && err.status !== 401 && err.status !== 403 && err.status !== 429) { page = 1; first = 1; lastPage = Math.min(lastPage + 1, MAX_PAGE); continue; }
          if (err.status === 429) throw new Error('The Muse says too many requests this hour. Lower “Pages per level”, add a free API key, or try again later.');
          throw err;
        }
        const results = Array.isArray(data?.results) ? data.results : [];
        for (const j of results) {
          const key = String(j.id);
          const prev = byId.get(key);
          if (prev) prev.__levels.push(level); else byId.set(key, { ...j, __levels: [level], __usOnly: config.usOnly !== false });
        }
        const pageCount = Number(data?.page_count);
        if (!results.length || (Number.isFinite(pageCount) && page - first + 1 >= pageCount)) break;
        page++;
      }
    }
    return [...byId.values()];
  },

  normalize(j) {
    const description = htmlToText(j.contents || '');
    const names = (j.locations || []).map((l) => cleanString(l?.name, 200)).filter(Boolean);
    const parsed = names.map((name) => ({ ...parseLocationText(name), remote: /remote|flexible|anywhere/i.test(name) }));
    const us = parsed.filter((l) => l.remote || l.state);
    const remote = parsed.some((l) => l.remote); // "Flexible / Remote" next to a city means you can work from anywhere
    const levels = [...(j.levels || []).map((l) => `${l?.name || ''} ${l?.short_name || ''}`), ...(j.__levels || [])].join(' ');
    const categories = (j.categories || []).map((c) => c?.name).filter(Boolean);
    const intern = /intern/i.test(levels) || /\b(intern|internship|co-?op)\b/i.test(j.name || '');
    const entry = /entry/i.test(levels);

    // Keep U.S. locations (and remote). A job only offered abroad is skipped with a clear reason.
    const keep = j.__usOnly === false ? parsed : us;
    const skipReason = j.__usOnly !== false && parsed.length > 0 && us.length === 0 ? 'Only offered outside the U.S.' : null;
    return {
      externalId: String(j.id ?? ''),
      title: cleanString(j.name, 200),
      companyName: cleanString(j.company?.name || 'Company on The Muse', 200),
      description,
      summary: firstSentences(description, 300),
      applyUrl: safeUrl(j.refs?.landing_page),
      postedAt: toDate(j.publication_date),
      closesAt: null,
      locations: keep.filter((l) => !l.remote).map(({ remote: _r, ...l }) => l),
      workplace: remote ? 'remote' : 'onsite',
      payMin: null, payMax: null, payPeriod: null,
      hiringPaths: [], lowGrade: null,
      jobTypeHint: intern ? 'internship' : entry ? 'entry_level' : null,
      category: inferCategory(j.name) || inferCategory(categories.join(' ')),
      majors: [],
      requiredDocuments: null,
      skipReason,
    };
  },
};
