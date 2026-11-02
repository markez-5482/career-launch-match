// Writes jobs into the database. Used by API imports and by employers posting jobs.
import { geocode } from '../lib/geo.js';
import { getSkillCatalog } from './catalog.js';
import { checkEligibility } from '../lib/eligibility.js';
import { inferCategory } from '../lib/categories.js';
import { truncate } from '../lib/text.js';

/**
 * Turn a normalized job into a database-ready record, or explain why it's skipped.
 * @returns {{ ok: true, job } | { ok: false, reason }}
 */
export async function prepareJob(db, n, { geoCache, companyName } = {}) {
  if (!n.title) return { ok: false, reason: 'Missing job title' };
  if (n.skipReason) return { ok: false, reason: n.skipReason }; // the connector already knows (e.g. only offered abroad)
  const verdict = checkEligibility({ title: n.title, description: n.description, jobTypeHint: n.jobTypeHint, hiringPaths: n.hiringPaths, lowGrade: n.lowGrade, payPlan: n.payPlan });
  if (!verdict.eligible) return { ok: false, reason: verdict.reason };
  if (n.closesAt && n.closesAt.getTime() < Date.now() - 24 * 3600 * 1000) return { ok: false, reason: 'Application window already closed' };

  const catalog = await getSkillCatalog(db);
  const skillIds = [...catalog.match(`${n.title}\n${n.description}`)];
  const locations = [];
  for (const loc of n.locations || []) {
    if (!loc || (!loc.label && !loc.city)) continue;
    locations.push(await geocode(db, { label: loc.label || [loc.city, loc.state].filter(Boolean).join(', '), city: loc.city || null, state: loc.state || null, zip: loc.zip || null, lat: loc.lat ?? null, lng: loc.lng ?? null }, geoCache));
  }
  if (!locations.length && n.workplace === 'remote') locations.push({ label: 'Remote (U.S.)', city: null, state: null, zip: null, lat: null, lng: null });

  return {
    ok: true,
    job: {
      externalId: n.externalId ? String(n.externalId).slice(0, 300) : null,
      title: n.title,
      companyName: companyName || n.companyName || 'Unknown employer',
      summary: n.summary ? truncate(n.summary, 400) : null,
      description: String(n.description || '').slice(0, 60000),
      jobType: verdict.jobType,
      eligibilityReason: verdict.reason,
      workplace: n.workplace || 'onsite',
      category: n.category || inferCategory(n.title) || inferCategory(String(n.description || '').slice(0, 400)),
      majors: n.majors || [],
      payMin: n.payMin ?? null, payMax: n.payMax ?? null, payPeriod: n.payPeriod ?? null,
      applyUrl: n.applyUrl || null,
      requiredDocuments: n.requiredDocuments || null,
      postedAt: n.postedAt || null,
      closesAt: n.closesAt || null,
      locations,
      skillIds,
    },
  };
}

/** Insert or update one job (matched on source + external_id) with its locations and skills. */
export async function upsertJob(client, job, { source, connectionId = null, companyId = null, applyMethod = 'external', status = 'open', createdBy = null }) {
  const { rows: [row] } = await client.query(
    `insert into jobs (source, connection_id, external_id, company_id, company_name, title, summary, description, job_type, workplace,
                       category, majors, pay_min, pay_max, pay_period, apply_url, apply_method, required_documents, eligibility_reason,
                       posted_at, closes_at, status, created_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)
     on conflict (source, external_id) do update set
       connection_id = excluded.connection_id, company_id = coalesce(excluded.company_id, jobs.company_id),
       company_name = excluded.company_name, title = excluded.title, summary = excluded.summary, description = excluded.description,
       job_type = excluded.job_type, workplace = excluded.workplace, category = excluded.category, majors = excluded.majors,
       pay_min = excluded.pay_min, pay_max = excluded.pay_max, pay_period = excluded.pay_period, apply_url = excluded.apply_url,
       required_documents = excluded.required_documents, eligibility_reason = excluded.eligibility_reason,
       posted_at = coalesce(excluded.posted_at, jobs.posted_at), closes_at = excluded.closes_at,
       status = case when jobs.status in ('removed', 'draft') then jobs.status else excluded.status end,
       last_seen_at = now(), updated_at = now()
     returning id, (xmax = 0) as inserted`,
    [source, connectionId, job.externalId, companyId, job.companyName, job.title, job.summary, job.description, job.jobType, job.workplace,
      job.category, job.majors, job.payMin, job.payMax, job.payPeriod, job.applyUrl, applyMethod, job.requiredDocuments, job.eligibilityReason,
      job.postedAt, job.closesAt, status, createdBy],
  );
  await replaceJobDetails(client, row.id, job);
  return row;
}

export async function replaceJobDetails(client, jobId, job) {
  await client.query('delete from job_locations where job_id = $1', [jobId]);
  for (const l of job.locations || []) {
    await client.query(
      'insert into job_locations (job_id, label, city, state, zip, lat, lng) values ($1,$2,$3,$4,$5,$6,$7)',
      [jobId, String(l.label || 'Location not listed').slice(0, 200), l.city, l.state, l.zip, l.lat, l.lng],
    );
  }
  await client.query('delete from job_skills where job_id = $1', [jobId]);
  if (job.skillIds?.length) {
    await client.query('insert into job_skills (job_id, skill_id) select $1, unnest($2::int[]) on conflict do nothing', [jobId, job.skillIds]);
  }
}
