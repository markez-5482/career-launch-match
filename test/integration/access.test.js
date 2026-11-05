// Pre-launch access checks: one account must never see or change another account's data.
import '../helpers/env.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool, resetDatabase, startApp, client, makePdf } from '../helpers/harness.js';
import { mockFetch } from '../helpers/fixtures.js';

let app;
before(async () => { await resetDatabase(); app = await startApp(mockFetch()); });
after(async () => { await app.close(); await pool.end(); });

const signup = async (c, email, extra = {}) => {
  const r = await c.post('/api/auth/signup', { role: 'student', fullName: 'Test Student', email, phone: '404-555-0142', zip: '30303', password: 'blue-river-forest-77', acceptTerms: true, ...extra });
  assert.equal(r.status, 201, JSON.stringify(r.data));
};

test('students can’t reach each other’s resumes, applications or saved jobs', async () => {
  const a = client(app.base);
  const b = client(app.base);
  await signup(a, 'owner@school.edu');
  await signup(b, 'intruder@school.edu');

  const fd = new FormData();
  fd.append('file', new Blob([makePdf('Owner Resume\nPython SQL Excel')], { type: 'application/pdf' }), 'owner.pdf');
  const up = await a.post('/api/me/resumes', fd);
  assert.equal(up.status, 201, JSON.stringify(up.data));
  const rid = up.data.id;

  const { rows: [job] } = await pool.query("select id from jobs where status = 'open' order by id limit 1");
  const app1 = await a.post('/api/me/applications', { jobId: job.id, status: 'applied' });
  assert.ok([200, 201].includes(app1.status), JSON.stringify(app1.data));
  const aid = app1.data.id;

  // Every way B could touch A's things
  const tries = [
    ['GET', `/api/me/resumes/${rid}/file`], ['GET', `/api/me/resumes/${rid}/review`],
    ['PATCH', `/api/me/resumes/${rid}`, { label: 'hacked', isDefault: true }], ['POST', `/api/me/resumes/${rid}/apply`, { skillIds: [], fields: {} }],
    ['DELETE', `/api/me/resumes/${rid}`], ['GET', `/api/me/applications/${aid}/events`],
    ['PATCH', `/api/me/applications/${aid}`, { status: 'offer' }], ['DELETE', `/api/me/applications/${aid}`],
  ];
  for (const [m, url, body] of tries) {
    const r = await (m === 'GET' ? b.get(url) : m === 'PATCH' ? b.patch(url, body) : m === 'POST' ? b.post(url, body) : b.del(url, body));
    const emptyList = r.status === 200 && Array.isArray(r.data) && r.data.length === 0; // a filtered list shows nothing of A's
    assert.ok([403, 404].includes(r.status) || emptyList, `${m} ${url} should be refused, got ${r.status} ${JSON.stringify(r.data).slice(0, 120)}`);
  }
  // A's things are untouched
  const { rows: [still] } = await pool.query('select a.status, (select count(*)::int from resumes where id = $2) as resumes from applications a where a.id = $1', [aid, rid]);
  assert.deepEqual(still, { status: 'applied', resumes: 1 });
  assert.equal((await b.get('/api/me/applications')).data.applications?.length ?? (await b.get('/api/me/applications')).data.length, 0);

  // Signed-out visitors get nothing private
  const anon = client(app.base);
  assert.equal((await anon.get(`/api/me/resumes/${rid}/file`)).status, 401);
  assert.equal((await anon.get('/api/me/applications.csv')).status, 401);
});

test('employers only see their own applicants; students and employers can’t use admin tools', async () => {
  const s = client(app.base);
  await signup(s, 'applicant@school.edu');
  const e = client(app.base);
  await e.login('employer@clm.test');
  const other = client(app.base);
  const reg = await other.post('/api/auth/signup', { role: 'employer', fullName: 'Rival Recruiter', email: 'rival@rival.example', password: 'amber-castle-river-31', companyName: 'Rival Co', acceptTerms: true });
  assert.equal(reg.status, 201);

  const mine = await e.get('/api/employer/applicants');
  assert.equal(mine.status, 200);
  const theirs = await other.get('/api/employer/applicants');
  const list = theirs.data.applicants || theirs.data;
  assert.ok(Array.isArray(list) ? list.length === 0 : theirs.status === 403, 'a new company sees no one else’s applicants');

  const { rows: [anyApp] } = await pool.query('select id from applications order by id limit 1');
  if (anyApp) {
    assert.ok([403, 404].includes((await other.get(`/api/employer/applicants/${anyApp.id}/resume`)).status));
    assert.ok([403, 404].includes((await other.patch(`/api/employer/applicants/${anyApp.id}`, { employerStatus: 'reviewing' })).status));
  }
  const { rows: [demoJob] } = await pool.query("select j.id from jobs j join companies c on c.id = j.company_id join company_members m on m.company_id = c.id join users u on u.id = m.user_id where u.email = 'employer@clm.test' limit 1");
  if (demoJob) {
    assert.ok([403, 404].includes((await other.get(`/api/employer/jobs/${demoJob.id}`)).status));
    assert.ok([403, 404].includes((await other.post(`/api/employer/jobs/${demoJob.id}/close`)).status));
  }
  for (const c of [s, e, other]) {
    for (const url of ['/api/admin/overview', '/api/admin/connections', '/api/admin/outbox', '/api/admin/companies', '/api/admin/jobs']) {
      assert.equal((await c.get(url)).status, 403, url);
    }
  }
  assert.equal((await s.get('/api/employer/applicants')).status, 403);
});

test('imported job text can’t inject code, and links must be web links', async () => {
  const { rows: [j] } = await pool.query("select id from jobs where status = 'open' order by id limit 1");
  await pool.query("update jobs set title = '<img src=x onerror=alert(1)>Intern', description = '<script>alert(1)</script>Hi', apply_url = 'javascript:alert(1)' where id = $1", [j.id]);
  const r = await client(app.base).get(`/api/jobs/${j.id}`);
  assert.equal(r.status, 200);
  // The API returns plain text; the page escapes it. A javascript: link must never be offered.
  const job = r.data.job || r.data;
  assert.ok(!/^javascript:/i.test(job.applyUrl || ''), `unsafe apply link returned: ${job.applyUrl}`);
});

test('the same job from two sources shows once; one company’s two postings both show', async () => {
  const { markDuplicates } = await import('../../src/services/importer.js');
  const ins = async (source, ext, company, title) => (await pool.query(
    `insert into jobs (source, external_id, company_name, title, job_type, eligibility_reason, status, apply_url)
     values ($1, $2, $3, $4, 'internship', 'test', 'open', 'https://example.com') returning id`, [source, ext, company, title])).rows[0].id;
  const gh = await ins('greenhouse', 'gh-1', 'Stripe', 'Software Engineer, Intern');
  const muse = await ins('themuse', 'm-1', 'Stripe, Inc', 'Software Engineer Intern');
  const gh2 = await ins('greenhouse', 'gh-2', 'Stripe', 'Software Engineer, Intern');
  await markDuplicates(pool);
  const dup = async (id) => (await pool.query('select duplicate_of from jobs where id = $1', [id])).rows[0].duplicate_of;
  assert.equal(await dup(muse), gh, 'the job-site copy points at the company’s own posting');
  assert.equal(await dup(gh), null);
  assert.equal(await dup(gh2), null, 'same company, same title, same source: both kept');
  const r = await client(app.base).get('/api/jobs?q=Stripe&pageSize=50');
  const ids = (r.data.jobs || []).map((j) => j.id);
  assert.ok(ids.includes(gh) && !ids.includes(muse), JSON.stringify(ids));
  // When the kept copy closes, the other one shows again
  await pool.query("update jobs set status = 'closed' where id in ($1, $2)", [gh, gh2]);
  await markDuplicates(pool);
  assert.equal(await dup(muse), null);
});

test('a connection the job site keeps refusing pauses itself after 3 tries', async () => {
  const { runConnection } = await import('../../src/services/importer.js');
  const { rows: [conn] } = await pool.query(
    `insert into api_connections (name, provider, config, status, schedule_minutes, next_run_at)
     values ('Typo board (Greenhouse)', 'greenhouse', '{"boardToken":"doordash-typo"}', 'active', 720, now()) returning id`);
  for (let i = 0; i < 3; i++) await runConnection(conn.id, { trigger: 'schedule', fetchImpl: app.fetchImpl, db: pool });
  const { rows: [after1] } = await pool.query('select status, last_error from api_connections where id = $1', [conn.id]);
  assert.equal(after1.status, 'paused');
  assert.match(after1.last_error, /Paused after 3 failed tries/);
});

test('search engines see public pages and open jobs, not private pages', async () => {
  const robots = await (await fetch(`${app.base}/robots.txt`)).text();
  assert.match(robots, /Disallow: \/admin/);
  assert.match(robots, /Disallow: \/employer\$/);
  assert.doesNotMatch(robots, /Disallow: \/employers/);
  const { rows: [open] } = await pool.query("select id from jobs where status = 'open' and duplicate_of is null limit 1");
  const sitemap = await (await fetch(`${app.base}/sitemap.xml`)).text();
  assert.ok(sitemap.includes(`/jobs/${open.id}</loc>`));
  const page = await (await fetch(`${app.base}/jobs`)).text();
  assert.match(page, /og:image" content="http[^"]+\/img\/social-card\.png"/);
  assert.doesNotMatch(page, /%PUBLIC_URL%/);
});
