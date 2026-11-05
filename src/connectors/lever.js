// Lever public postings API (no key needed). Site name = the name in https://jobs.lever.co/<site>
import { z } from 'zod';
import { safeFetchJson } from '../security/safeFetch.js';
import { htmlToText, firstSentences, safeUrl, toDate, cleanString } from '../lib/text.js';
import { parseLocationText } from '../lib/geo.js';
import { inferCategory } from '../lib/categories.js';

const PERIOD = { 'per-hour-wage': 'hour', 'per-week-salary': 'week', 'per-month-salary': 'month', 'per-year-salary': 'year' };

export const lever = {
  provider: 'lever',
  label: 'Lever job board',
  description: 'Imports a company’s public Lever careers page. No API key needed.',
  docsUrl: 'https://github.com/lever/postings-api',
  secretFields: [],
  configSchema: z.object({
    // Accepts the name or a pasted link ("jobs.lever.co/palantir", "api.lever.co/v0/postings/palantir")
    site: z.preprocess((v) => {
      const t = String(v ?? '').trim().replace(/[{}]/g, '');
      const m = t.match(/lever\.co\/(?:v0\/postings\/)?([a-z0-9_.-]+)/i);
      return (m ? m[1] : t).replace(/[{}]/g, '');
    }, z.string().regex(/^[a-z0-9_.-]{2,80}$/i, 'Site name looks like "palantir" (from jobs.lever.co/palantir)')),
    companyName: z.string().trim().max(200).default(''),
    region: z.enum(['us', 'eu']).default('us'),
  }),
  configFields: [
    { key: 'site', label: 'Lever site name', placeholder: 'palantir', help: 'Type the name (like palantir), or paste a link to one of the company’s jobs.lever.co pages.' },
    { key: 'companyName', label: 'Company name', placeholder: 'Acme Corp' },
    { key: 'region', label: 'Region', type: 'select', options: [['us', 'United States'], ['eu', 'Europe']] },
  ],

  async fetchJobs({ config, fetchImpl, preview = false }) {
    const host = config.region === 'eu' ? 'https://api.eu.lever.co' : 'https://api.lever.co';
    const data = await safeFetchJson(`${host}/v0/postings/${encodeURIComponent(config.site)}?mode=json`, { fetchImpl, retries: preview ? 0 : 2 });
    return (Array.isArray(data) ? data : []).map((p) => ({ ...p, __company: config.companyName || config.site, __site: config.site }));
  },

  normalize(p) {
    const cats = p.categories || {};
    const locTexts = Array.isArray(cats.allLocations) && cats.allLocations.length ? cats.allLocations : [cats.location || ''];
    const locations = locTexts.map(parseLocationText);
    const wt = String(p.workplaceType || '').toLowerCase();
    const lists = (p.lists || []).map((l) => `${l.text}\n${htmlToText(l.content)}`).join('\n\n');
    const description = [p.descriptionPlain || htmlToText(p.description), lists, p.additionalPlain || htmlToText(p.additional)].filter(Boolean).join('\n\n');
    const salary = p.salaryRange || {};
    const commitment = String(cats.commitment || '');
    return {
      externalId: `${p.__site}:${p.id}`,
      title: cleanString(p.text, 200),
      companyName: cleanString(p.__company, 200),
      description,
      summary: firstSentences(p.descriptionPlain || description, 300),
      applyUrl: safeUrl(p.hostedUrl) || safeUrl(p.applyUrl),
      postedAt: toDate(p.createdAt),
      closesAt: null,
      locations: locations.filter((l) => !l.remote || locations.length === 1).map(({ remote: _r, ...l }) => l),
      workplace: wt === 'remote' || locations.every((l) => l.remote) ? 'remote' : wt === 'hybrid' ? 'hybrid' : 'onsite',
      payMin: Number(salary.min) > 0 ? Number(salary.min) : null,
      payMax: Number(salary.max) > 0 ? Number(salary.max) : null,
      payPeriod: PERIOD[salary.interval] || null,
      hiringPaths: [], lowGrade: null,
      jobTypeHint: /intern|co-?op/i.test(`${p.text} ${commitment}`) ? 'internship' : /entry|new grad|early career|graduate/i.test(`${p.text} ${commitment} ${cats.team || ''}`) ? 'entry_level' : null,
      category: inferCategory(p.text, cats.team, cats.department),
      majors: [],
      requiredDocuments: null,
    };
  },
};
