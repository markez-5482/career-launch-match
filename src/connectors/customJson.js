// Custom JSON API connector: for businesses with their own jobs API.
// You tell it where the list of jobs is in the response and which field holds what.
import { z } from 'zod';
import { safeFetchJson } from '../security/safeFetch.js';
import { htmlToText, firstSentences, safeUrl, toDate, toDateInZone, cleanString } from '../lib/text.js';
import { parseLocationText } from '../lib/geo.js';
import { inferCategory } from '../lib/categories.js';

const path = z.string().trim().max(120).regex(/^[A-Za-z0-9_$\-. ]*$/, 'Use dot paths like "attributes.title"').default('');

/** get(obj, "a.b.0.c") */
export function getPath(obj, p) {
  if (!p) return undefined;
  return String(p).split('.').reduce((acc, key) => (acc === null || acc === undefined ? undefined : acc[key.trim()]), obj);
}

const MAPPING_KEYS = [
  ['id', 'Job ID', 'id'], ['title', 'Title', 'title'], ['company', 'Company name', 'company.name'], ['location', 'Location', 'location'],
  ['description', 'Description', 'description'], ['applyUrl', 'Apply link', 'url'], ['postedAt', 'Posted date', 'created_at'],
  ['closesAt', 'Closing date', 'expires_at'], ['jobType', 'Job type (intern/entry level)', 'employment_type'], ['remote', 'Remote flag', 'remote'],
  ['payMin', 'Pay minimum', 'salary.min'], ['payMax', 'Pay maximum', 'salary.max'], ['payPeriod', 'Pay period', 'salary.period'],
];

export const customJson = {
  provider: 'custom_json',
  label: 'Custom JSON API',
  description: 'Any job API that returns JSON. Map its fields once and it imports on a schedule.',
  docsUrl: null,
  secretFields: [{ key: 'authHeaderValue', label: 'Auth header value (optional)', help: 'e.g. "Bearer abc123". Stored encrypted.' }],
  mappingKeys: MAPPING_KEYS,
  configSchema: z.object({
    url: z.string().trim().url('Enter the full API address, starting with https://').max(2000),
    itemsPath: path,
    authHeaderName: z.string().trim().max(60).regex(/^[A-Za-z0-9-]*$/, 'Header names use letters, numbers and dashes').default(''),
    defaultCompanyName: z.string().trim().max(200).default(''),
    defaultJobType: z.enum(['', 'internship', 'entry_level']).default(''),
    mapping: z.object(Object.fromEntries(MAPPING_KEYS.map(([k]) => [k, path]))).partial().default({}),
  }),
  configFields: [
    { key: 'url', label: 'API address (URL)', placeholder: 'https://api.example.com/v1/jobs' },
    { key: 'itemsPath', label: 'Where the job list is', placeholder: 'data.jobs (blank if the response is the list)' },
    { key: 'authHeaderName', label: 'Auth header name (optional)', placeholder: 'Authorization or X-API-Key' },
    { key: 'defaultCompanyName', label: 'Company name', placeholder: 'Used when the feed has no company field' },
    { key: 'defaultJobType', label: 'Treat jobs as', type: 'select', options: [['', 'Detect automatically'], ['internship', 'Internships'], ['entry_level', 'Entry level']] },
    { key: 'mapping', label: 'Field mapping', type: 'mapping' },
  ],

  async fetchJobs({ config, secret, fetchImpl, preview = false }) {
    const headers = {};
    if (config.authHeaderName && secret?.authHeaderValue) headers[config.authHeaderName] = secret.authHeaderValue;
    const data = await safeFetchJson(config.url, { headers, fetchImpl, retries: preview ? 0 : 2 });
    const list = config.itemsPath ? getPath(data, config.itemsPath) : data;
    if (!Array.isArray(list)) {
      const keys = data && typeof data === 'object' ? Object.keys(data).slice(0, 8).join(', ') : typeof data;
      throw new Error(`Couldn't find a list of jobs${config.itemsPath ? ` at "${config.itemsPath}"` : ''}. Top-level fields: ${keys}`);
    }
    return list.map((item) => ({ item, __conf: config }));
  },

  normalize({ item, __conf: config }, ctx = {}) {
    const m = { ...Object.fromEntries(MAPPING_KEYS.map(([k, , d]) => [k, d])), ...Object.fromEntries(Object.entries(config.mapping || {}).filter(([, v]) => v)) };
    const get = (k) => getPath(item, m[k]);
    const rawLoc = get('location');
    const locTexts = Array.isArray(rawLoc) ? rawLoc.map((x) => (typeof x === 'object' ? x?.name || x?.city || JSON.stringify(x) : x)) : [typeof rawLoc === 'object' && rawLoc ? rawLoc.name || [rawLoc.city, rawLoc.state].filter(Boolean).join(', ') : rawLoc];
    const locations = locTexts.filter(Boolean).map((t) => parseLocationText(String(t)));
    const remoteFlag = get('remote');
    const remote = remoteFlag === true || /^(true|yes|remote)$/i.test(String(remoteFlag ?? '')) || (locations.length > 0 && locations.every((l) => l.remote));
    const typeText = String(get('jobType') ?? '');
    const title = cleanString(get('title'), 200);
    const description = htmlToText(get('description'));
    const id = get('id');
    const periodText = String(get('payPeriod') ?? '').toLowerCase();
    return {
      externalId: `c${ctx.connectionId ?? 'preview'}:${id ?? title}`,
      title,
      companyName: cleanString(get('company') || config.defaultCompanyName, 200),
      description,
      summary: firstSentences(description, 300),
      applyUrl: safeUrl(get('applyUrl')),
      postedAt: toDate(get('postedAt')),
      closesAt: toDateInZone(get('closesAt'), 'America/New_York'), // a date alone means 11:59 pm Eastern that day
      locations: locations.filter((l) => !l.remote || locations.length === 1).map(({ remote: _r, ...l }) => l),
      workplace: remote ? 'remote' : /hybrid/i.test(locTexts.join(' ')) ? 'hybrid' : 'onsite',
      payMin: Number(get('payMin')) > 0 ? Number(get('payMin')) : null,
      payMax: Number(get('payMax')) > 0 ? Number(get('payMax')) : null,
      payPeriod: /hour/.test(periodText) ? 'hour' : /week/.test(periodText) ? 'week' : /month/.test(periodText) ? 'month' : /year|annual/.test(periodText) ? 'year' : null,
      hiringPaths: [], lowGrade: null,
      jobTypeHint: /intern|co-?op/i.test(typeText) ? 'internship' : /entry|junior|graduate|new grad/i.test(typeText) ? 'entry_level' : config.defaultJobType || null,
      category: inferCategory(title),
      majors: [],
      requiredDocuments: null,
    };
  },
};
