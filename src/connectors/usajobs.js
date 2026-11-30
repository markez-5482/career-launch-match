// USAJOBS Search API connector (federal jobs).
// Docs: https://developer.usajobs.gov/  Requires a free API key and the email you registered with.
import { z } from 'zod';
import { safeFetchJson } from '../security/safeFetch.js';
import { config as appConfig } from '../config.js';
import { htmlToText, firstSentences, safeUrl, toDateInZone, cleanString } from '../lib/text.js';
import { stateCode } from '../lib/geo.js';
import { categoryFromSeries, inferCategory } from '../lib/categories.js';

const BASE = 'https://data.usajobs.gov/api/search';

// Many agencies start every summary with the same line; it says nothing about the job
const BOILERPLATE = /^[^.]*\b(?:learn more about this agency|button below for important additional information)\b[^.]*\.\s*/i;
function stripBoilerplate(text) {
  let t = String(text || '').trim();
  for (let i = 0; i < 3 && BOILERPLATE.test(t); i++) t = t.replace(BOILERPLATE, '').trim();
  return t;
}

export const usajobs = {
  provider: 'usajobs',
  label: 'USAJOBS (federal jobs)',
  description: 'Federal internships and recent-graduate roles from the official USAJOBS Search API.',
  docsUrl: 'https://developer.usajobs.gov/',
  secretFields: [{ key: 'apiKey', label: 'Authorization key', help: 'The API key USAJOBS emailed you.' }],
  configSchema: z.object({
    email: z.string().trim().email('Enter the email address you used to request the API key').or(z.literal('')).default(''),
    keyword: z.string().trim().max(120).default(''),
    locationName: z.string().trim().max(120).default(''),
    hiringPaths: z.array(z.enum(['student', 'graduates', 'public', 'vet', 'fed-competitive'])).default(['student', 'graduates']),
    remoteOnly: z.boolean().default(false),
    datePosted: z.coerce.number().int().min(0).max(60).default(0),
    resultsPerPage: z.coerce.number().int().min(10).max(500).default(250),
    maxPages: z.coerce.number().int().min(1).max(40).default(4),
  }),
  configFields: [
    { key: 'email', label: 'Registered email', type: 'email', help: 'USAJOBS requires the email you signed up with (sent as the User-Agent).' },
    { key: 'keyword', label: 'Keyword (optional)', placeholder: 'e.g. information technology' },
    { key: 'locationName', label: 'Location (optional)', placeholder: 'e.g. Atlanta, Georgia' },
    { key: 'hiringPaths', label: 'Hiring paths', type: 'multi', options: [['student', 'Students'], ['graduates', 'Recent graduates'], ['public', 'U.S. public (filtered to entry level)']] },
    { key: 'remoteOnly', label: 'Remote jobs only', type: 'checkbox' },
    { key: 'datePosted', label: 'Posted within (days, 0 = any)', type: 'number' },
    { key: 'resultsPerPage', label: 'Results per page (max 500)', type: 'number' },
    { key: 'maxPages', label: 'Pages per run', type: 'number' },
  ],

  previewNote: (config) => (config.maxPages > 1 ? `The test reads the first page (up to ${config.resultsPerPage} jobs) of each hiring path. Run now reads up to ${config.maxPages} pages.` : null),

  async fetchJobs({ config, secret, fetchImpl, preview = false }) {
    const apiKey = secret?.apiKey || appConfig.usajobs.apiKey;
    const email = config.email || appConfig.usajobs.email;
    if (!apiKey) throw new Error('Add your USAJOBS authorization key (or set USAJOBS_API_KEY in .env).');
    if (!email) throw new Error('Add the email you registered with USAJOBS (or set USAJOBS_EMAIL in .env).');
    // Search each hiring path on its own and merge, so every job is tagged with the path it came from.
    const paths = config.hiringPaths?.length ? config.hiringPaths : [null];
    const byId = new Map();
    for (const path of paths) {
      for (let page = 1; page <= (preview ? 1 : config.maxPages); page++) {
        const params = new URLSearchParams({ ResultsPerPage: String(config.resultsPerPage), Page: String(page) });
        if (config.keyword) params.set('Keyword', config.keyword);
        if (config.locationName) params.set('LocationName', config.locationName);
        if (path) params.set('HiringPath', path);
        if (config.remoteOnly) params.set('RemoteIndicator', 'True');
        if (config.datePosted) params.set('DatePosted', String(config.datePosted));
        const data = await safeFetchJson(`${BASE}?${params}`, {
          headers: { 'User-Agent': email, 'Authorization-Key': apiKey },
          fetchImpl,
          retries: preview ? 0 : 2,
        });
        const result = data?.SearchResult || {};
        const batch = result.SearchResultItems || [];
        for (const item of batch) {
          const key = String(item.MatchedObjectId || item.MatchedObjectDescriptor?.PositionID || Math.random());
          const prev = byId.get(key);
          if (prev) { if (path) prev.__paths.push(path); } else byId.set(key, { ...item, __paths: path ? [path] : [] });
        }
        const pages = Number(result.UserArea?.NumberOfPages || 1);
        if (!batch.length || page >= pages) break;
      }
    }
    return [...byId.values()];
  },

  normalize(item) {
    const d = item.MatchedObjectDescriptor || item;
    const det = d.UserArea?.Details || {};
    const jobSummary = stripBoilerplate(htmlToText(det.JobSummary || ''));
    const duties = Array.isArray(det.MajorDuties) ? det.MajorDuties : det.MajorDuties ? [det.MajorDuties] : [];
    const keyReqs = Array.isArray(det.KeyRequirements) ? det.KeyRequirements : [];
    const who = det.WhoMayApply?.Name;
    const pay = (d.PositionRemuneration || [])[0] || {};
    const periodMap = { PA: 'year', PH: 'hour', PW: 'week', PM: 'month', BW: 'week' };
    const unpaid = pay.RateIntervalCode === 'WC' || /without compensation/i.test(pay.Description || '');
    const payMin = !unpaid && Number(pay.MinimumRange) >= 1 ? Number(pay.MinimumRange) : null; // ignore placeholder minimums like $0.01
    const payMax = !unpaid && Number(pay.MaximumRange) >= 1 ? Number(pay.MaximumRange) : null;

    const schedule = (d.PositionSchedule || [])[0]?.Name;
    const offering = (d.PositionOfferingType || [])[0]?.Name;
    const clearance = det.SecurityClearance && !/not required|none|other|n\/a/i.test(det.SecurityClearance) ? det.SecurityClearance : null;
    const facts = [
      schedule && `Schedule: ${htmlToText(schedule)}`,
      offering && `Appointment: ${htmlToText(offering)}`,
      clearance && `Security clearance: ${clearance} (you’ll go through the clearance process after an offer)`,
      unpaid && 'Pay: Unpaid (without compensation). Some schools offer academic credit.',
    ].filter(Boolean);
    const sections = [
      jobSummary && `About the job\n${jobSummary}`,
      facts.length && `Key facts\n${facts.map((f) => `• ${f}`).join('\n')}`,
      who && `Who may apply\n${htmlToText(who)}`,
      duties.length && `Duties\n${duties.map((x) => `• ${htmlToText(x)}`).join('\n')}`,
      d.QualificationSummary && `Qualifications\n${htmlToText(d.QualificationSummary)}`,
      det.Education && `Education\n${htmlToText(det.Education)}`,
      keyReqs.length && `Requirements\n${keyReqs.map((x) => `• ${htmlToText(x)}`).join('\n')}`,
    ].filter(Boolean);

    const coord = (v) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
    const locs = (d.PositionLocation || []).map((l) => {
      const raw = cleanString(l.LocationName || d.PositionLocationDisplay || '', 200);
      const remote = /remote|anywhere in the u\.?s/i.test(raw);
      let lat = coord(l.Latitude), lng = coord(l.Longitude);
      if (remote || (lat === 0 && lng === 0)) { lat = null; lng = null; } // USAJOBS sends 0,0 for "anywhere"
      return {
        label: remote ? 'Remote (anywhere in the U.S.)' : raw.replace(/, United States$/, ''),
        city: remote ? null : cleanString(String(l.CityName || '').split(',')[0], 100) || null,
        state: remote ? null : stateCode(l.CountrySubDivisionCode) || stateCode(String(l.CityName || '').split(',')[1]),
        zip: null, lat, lng, remote,
      };
    });
    const remote = det.RemoteIndicator === true || String(det.RemoteIndicator).toLowerCase() === 'true' || locs.some((l) => l.remote);
    const telework = det.TeleworkEligible === true || String(det.TeleworkEligible).toLowerCase() === 'true';

    const series = (d.JobCategory || [])[0]?.Code;
    // Hiring paths: the ones listed on the job, plus the path we searched (codes or names, e.g. "student" or "Students")
    const listed = (Array.isArray(det.HiringPath) ? det.HiringPath : det.HiringPath ? [det.HiringPath] : [])
      .map((p) => String(typeof p === 'object' ? p.Code || p.Name || '' : p).toLowerCase());
    const hiringPaths = [...new Set([...listed, ...(item.__paths || [])].map((p) => (/student/.test(p) ? 'student' : /graduat/.test(p) ? 'graduates' : p)))];

    return {
      externalId: String(item.MatchedObjectId || d.PositionID || ''),
      title: cleanString(d.PositionTitle, 200),
      companyName: cleanString(d.OrganizationName || d.DepartmentName || 'U.S. Federal Government', 200),
      description: sections.join('\n\n'),
      summary: firstSentences(jobSummary || htmlToText(d.QualificationSummary || ''), 300),
      applyUrl: safeUrl(d.PositionURI) || safeUrl((d.ApplyURI || [])[0]),
      postedAt: toDateInZone(d.PublicationStartDate, 'America/New_York'), // USAJOBS times are Eastern
      closesAt: toDateInZone(d.ApplicationCloseDate, 'America/New_York'),
      locations: locs.filter((l) => !l.remote || locs.length === 1).map(({ remote: _r, ...l }) => l),
      workplace: remote ? 'remote' : telework ? 'hybrid' : 'onsite',
      payMin, payMax, payPeriod: unpaid ? 'unpaid' : payMin || payMax ? periodMap[pay.RateIntervalCode] || null : null,
      hiringPaths,
      lowGrade: det.LowGrade ?? null,
      payPlan: (d.JobGrade || [])[0]?.Code || null,
      jobTypeHint: /intern/i.test(`${offering || ''} ${schedule || ''}`) ? 'internship' : null,
      category: categoryFromSeries(series) || inferCategory(d.PositionTitle) || 'Government & Public Service',
      majors: [],
      requiredDocuments: det.RequiredDocuments ? htmlToText(det.RequiredDocuments).slice(0, 3000) : null,
    };
  },
};
