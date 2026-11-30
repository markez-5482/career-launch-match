import '../helpers/env.js';
import { test, before, after } from 'node:test';
import { existsSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { pool, resetDatabase, startApp, client, makePdf } from '../helpers/harness.js';
import { mockFetch, usajobsVolunteerItem, NEXT_YEAR } from '../helpers/fixtures.js';
import { runReminders } from '../../src/services/reminders.js';
import { sendQueuedEmails } from '../../src/services/mailer.js';
import { tick } from '../../src/services/scheduler.js';

let app;
before(async () => { await resetDatabase(); app = await startApp(mockFetch()); });
after(async () => { await app.close(); await pool.end(); });

const signupStudent = async (c, email = 'maya@school.edu') => {
  const r = await c.post('/api/auth/signup', { role: 'student', fullName: 'Maya Torres', email, phone: '404-555-0142', zip: '30303', password: 'blue-river-forest-77', acceptTerms: true });
  assert.equal(r.status, 201, JSON.stringify(r.data));
};

test('security basics: CSRF header, auth, roles, bad input', async () => {
  const c = client(app.base);
  const noHeader = await c.post('/api/auth/login', { email: 'student@clm.test', password: 'x' }, { csrf: false });
  assert.equal(noHeader.status, 403);
  const crossSite = await c.post('/api/auth/login', { email: 'a@b.co', password: 'x' }, { headers: { origin: 'https://evil.example' } });
  assert.equal(crossSite.status, 403);
  assert.equal((await c.get('/api/me/profile')).status, 401);
  const bad = await c.post('/api/auth/login', { email: 'student@clm.test', password: 'wrong-password-1' });
  assert.equal(bad.status, 401);
  await c.login('student@clm.test');
  assert.equal((await c.get('/api/admin/overview')).status, 403);
  assert.equal((await c.get('/api/employer/me')).status, 403);
  const weak = await client(app.base).post('/api/auth/signup', { role: 'student', fullName: 'Al', email: 'al@x.edu', phone: '(404) 555-0100', zip: '30303', password: 'short', acceptTerms: true });
  assert.equal(weak.status, 400);
  assert.match(weak.data.error, /10 characters/);
  const html = await fetch(`${app.base}/jobs/5`);
  assert.equal(html.headers.get('content-type').includes('text/html'), true);
  assert.match(html.headers.get('content-security-policy'), /default-src 'self'/);
});

test('website ↔ server: broken links, big requests and missing fields get clear answers', async () => {
  const c = client(app.base);
  const loose = await c.get('/api/jobs?radius=abc&page=-5&pageSize=9999&type=bogus');
  assert.equal(loose.status, 200, 'a broken shared link still searches');
  const bad = await c.get('/api/jobs/abc');
  assert.deepEqual([bad.status, bad.data.error], [404, 'That job isn’t available.']);
  assert.equal((await c.get('/api/jobs/99999999999999999999')).status, 404);
  const big = await c.post('/api/auth/login', { email: 'x@y.org', password: 'p'.repeat(1_200_000) });
  assert.equal(big.status, 413);
  assert.match(big.data.error, /too large/);
  const empty = await c.post('/api/auth/login', {});
  assert.equal(empty.data.fields.email, 'This is required.');
  const missingFile = await fetch(`${app.base}/js/nope.js`);
  assert.deepEqual([missingFile.status, await missingFile.text()], [404, 'Not found']);
});

test('student sign-up asks for phone and ZIP code; employers don’t need them', async () => {
  const base = { role: 'student', fullName: 'Jordan Lee', email: 'jordan@school.edu', password: 'green-maple-trail-42', acceptTerms: true };
  const missing = await client(app.base).post('/api/auth/signup', base);
  assert.equal(missing.status, 400);
  assert.ok(missing.data.fields.phone && missing.data.fields.zip, JSON.stringify(missing.data));
  const unknownZip = await client(app.base).post('/api/auth/signup', { ...base, phone: '(919) 555-0101', zip: '00000' });
  assert.match(unknownZip.data.fields.zip, /recognize/);
  const shortPhone = await client(app.base).post('/api/auth/signup', { ...base, phone: '555-0101', zip: '27601' });
  assert.match(shortPhone.data.fields.phone, /10-digit/);
  const ok = await client(app.base).post('/api/auth/signup', { ...base, phone: '+1 919.555.0101', zip: '27601' });
  assert.equal(ok.status, 201, JSON.stringify(ok.data));
  const row = (await pool.query("select p.zip, p.phone from student_profiles p join users u on u.id = p.user_id where u.email = 'jordan@school.edu'")).rows[0];
  assert.deepEqual(row, { zip: '27601', phone: '(919) 555-0101' });
  const emp = await client(app.base).post('/api/auth/signup', { role: 'employer', fullName: 'Pat Kim', email: 'pat@acme-tools.example', password: 'silver-harbor-lamp-18', companyName: 'Acme Tools Co', acceptTerms: true });
  assert.equal(emp.status, 201, JSON.stringify(emp.data));
});

test('student: sign up, build profile, search nearby jobs with scores', async () => {
  const c = client(app.base);
  await signupStudent(c);
  const me = await c.get('/api/auth/me');
  assert.equal(me.data.user.role, 'student');
  assert.equal(me.data.user.emailVerified, false);
  const outbox = await pool.query("select subject from email_outbox where to_email = 'maya@school.edu'");
  assert.match(outbox.rows[0].subject, /Confirm/);

  // Sign-up saved the ZIP code (jobs near you right away) and a tidy phone number
  const start = (await c.get('/api/me/profile')).data;
  assert.equal(start.zip, '30303');
  assert.equal(start.zipLabel, 'Atlanta, GA');
  assert.equal(start.phone, '(404) 555-0142');
  // First-run help: the tour starts once, and the checklist can be hidden and brought back
  assert.deepEqual([me.data.profile.tourDone, me.data.profile.checklistHidden], [false, false]);
  assert.deepEqual((await c.post('/api/me/onboarding', { tourDone: true })).data, { tourDone: true, checklistHidden: false });
  assert.deepEqual((await c.post('/api/me/onboarding', { checklistHidden: true })).data, { tourDone: true, checklistHidden: true });
  assert.deepEqual((await c.post('/api/me/onboarding', { checklistHidden: false })).data, { tourDone: true, checklistHidden: false });
  assert.equal((await c.get('/api/auth/me')).data.profile.tourDone, true);
  assert.equal((await client(app.base).post('/api/me/onboarding', { tourDone: true })).status, 401, 'needs a signed-in student');
  const badPhone = await c.put('/api/me/profile', { fullName: 'Maya Torres', phone: '12345' });
  assert.equal(badPhone.status, 400);
  assert.match(badPhone.data.fields.phone, /10-digit/);

  const badZip = await c.put('/api/me/profile', { fullName: 'Maya Torres', zip: '00000' });
  assert.equal(badZip.status, 400);
  const prof = await c.put('/api/me/profile', {
    fullName: 'Maya Torres', school: 'Georgia Tech', major: 'Computer Science', degreeLevel: 'bachelor', gradYear: 2027,
    zip: '30332', radiusMiles: 25, openToRemote: true, jobTypes: ['internship', 'entry_level'], interests: ['Data & Analytics'], linkedinUrl: 'linkedin.com/in/maya',
  });
  assert.equal(prof.status, 200, JSON.stringify(prof.data));
  assert.equal(prof.data.zipLabel, 'Atlanta, GA');
  assert.equal(prof.data.linkedinUrl, 'https://linkedin.com/in/maya');
  const meta = await c.get('/api/meta');
  const ids = meta.data.skills.filter((s) => ['SQL', 'Tableau', 'Python', 'Excel'].includes(s.name)).map((s) => s.id);
  const sk = await c.put('/api/me/profile/skills', { skillIds: ids });
  assert.equal(sk.data.skills.length, 4);

  const near = await c.get('/api/jobs');
  assert.equal(near.status, 200);
  assert.equal(near.data.origin.zip, '30332');
  const titles = near.data.jobs.map((j) => j.title);
  assert.ok(titles.includes('Junior Data Analyst'), titles.join(', '));
  assert.ok(!titles.includes('UX Design Intern'), 'remote jobs based elsewhere are not mixed into a ZIP search');
  assert.ok(near.data.remoteCount >= 1, 'they are counted so the page can offer them');
  assert.equal(near.data.origin.radius, 25, 'the profile distance is used');
  assert.ok(!titles.includes('Financial Analyst Intern'), 'Chicago is outside 25 miles');
  assert.equal(near.data.jobs[0].title, 'Junior Data Analyst', 'best match first');
  // 4 of the job's 6 skills (27/40) + interest 20 + type 15 + location 15 + major 10 = 87
  assert.equal(near.data.jobs[0].match.score, 87);
  assert.equal(near.data.jobs[0].match.label, 'Great match');
  assert.ok(near.data.jobs[0].distanceMiles <= 5);

  const wide = await c.get('/api/jobs?zip=60601&radius=50&type=internship');
  assert.deepEqual(wide.data.jobs.map((j) => j.title).sort(), ['Financial Analyst Intern'], 'only jobs inside 50 miles of Chicago');
  const kw = await c.get('/api/jobs?q=tableau&workplace=onsite');
  assert.equal(kw.data.jobs.length, 1);
  const anon = await client(app.base).get('/api/jobs?q=intern');
  assert.ok(anon.data.jobs.length >= 4);
  assert.equal(anon.data.jobs[0].match, null, 'no scores when signed out');

  const detail = await c.get(`/api/jobs/${near.data.jobs[0].id}`);
  const have = detail.data.skills.filter((s) => s.have).length;
  assert.equal(detail.data.match.parts.find((p) => p.key === 'skills').points, Math.round((40 * have) / detail.data.skills.length));
  assert.equal(detail.data.match.parts.length, 5);
  assert.ok(detail.data.eligibilityReason);

  const remoteOnly = await c.get('/api/jobs?workplace=remote');
  assert.ok(remoteOnly.data.jobs.some((j) => j.title === 'UX Design Intern'), '"Remote only" lists remote jobs');
  assert.ok(remoteOnly.data.jobs.every((j) => j.workplace === 'remote'));
  assert.equal(remoteOnly.data.workplace, 'remote');
  assert.equal((await c.put('/api/me/profile', { fullName: 'Maya Torres', zip: '30332', radiusMiles: 75 })).data.radiusMiles, 75, 'any distance from 1 to 500 miles');
  assert.equal((await c.put('/api/me/profile', { fullName: 'Maya Torres', zip: '30332', radiusMiles: 600 })).status, 400);
});

test('distance search: only jobs inside the radius, 100 miles by default, clear answers for unknown ZIP codes', async () => {
  // Shapes the importers really save: a Muse job listed "Phoenix, AZ; Flexible / Remote" (remote, based in Phoenix),
  // a remote job only for Arizona residents, an on-site Phoenix job, and a remote job based in Raleigh.
  const mk = async (title, workplace, label, lat, lng, state) => {
    const { rows: [j] } = await pool.query(`insert into jobs (source, company_name, title, job_type, eligibility_reason, workplace, status, posted_at)
      values ('custom_json', 'Desert Co', $1, 'internship', 'Internship or co-op role', $2, 'open', now()) returning id`, [title, workplace]);
    await pool.query('insert into job_locations (job_id, label, state, lat, lng) values ($1, $2, $3, $4, $5)', [j.id, label, state, lat, lng]);
    return j.id;
  };
  const phxRemote = await mk('Phoenix Flexible Intern', 'remote', 'Phoenix, AZ', 33.4484, -112.074, 'AZ');
  await mk('Arizona Residents Remote Intern', 'remote', 'Remote - Arizona', null, null, 'AZ');
  await mk('Phoenix On-site Intern', 'onsite', 'Phoenix, AZ', 33.4484, -112.074, 'AZ');
  const raleighRemote = await mk('Raleigh-based Remote Intern', 'remote', 'Raleigh, NC', 35.7796, -78.6382, 'NC');

  const anon = client(app.base);
  const wf = await anon.get('/api/jobs?zip=27587&pageSize=50'); // Wake Forest, NC
  assert.equal(wf.status, 200);
  assert.equal(wf.data.origin.city, 'Wake Forest');
  assert.equal(wf.data.origin.radius, 100, '100 miles by default');
  const titles = wf.data.jobs.map((j) => j.title);
  assert.ok(!titles.some((t) => /Phoenix|Arizona/.test(t)), `no Arizona jobs near Wake Forest: ${titles.join(', ')}`);
  assert.ok(titles.includes('Raleigh-based Remote Intern'), 'a remote job based nearby is listed');
  assert.ok(wf.data.jobs.every((j) => j.distanceMiles != null && j.distanceMiles <= 100), 'every job is inside the radius');
  assert.ok(wf.data.remoteCount >= 2, 'remote jobs based elsewhere are counted');

  const narrow = await anon.get('/api/jobs?zip=27587&radius=10');
  assert.equal(narrow.data.origin.radius, 10);
  assert.ok(narrow.data.jobs.every((j) => j.distanceMiles <= 10));
  assert.equal((await anon.get('/api/jobs?zip=27587&radius=75')).data.origin.radius, 75, 'any distance can be typed');

  const ncRemote = (await anon.get('/api/jobs?zip=27587&workplace=remote&pageSize=50')).data.jobs.map((j) => j.title);
  assert.ok(ncRemote.includes('Phoenix Flexible Intern'), 'work-from-anywhere jobs are under Remote only');
  assert.ok(!ncRemote.includes('Arizona Residents Remote Intern'), 'remote jobs only for another state are left out');
  const azRemote = (await anon.get('/api/jobs?zip=85001&workplace=remote&pageSize=50')).data.jobs.map((j) => j.title);
  assert.ok(azRemote.includes('Arizona Residents Remote Intern'), 'and shown to students in that state');

  assert.equal((await anon.get('/api/jobs?zip=27587&radius=12.5')).data.origin.radius, 13, 'a decimal distance is rounded');
  assert.equal((await anon.get('/api/jobs?zip=27587&radius=900')).data.origin.radius, 500, 'too far becomes the 500-mile limit');
  const lastPage = await anon.get('/api/jobs?zip=27587&page=50');
  assert.equal(lastPage.data.page, 1, 'a page past the end shows the last page');
  assert.ok(lastPage.data.jobs.length > 0);
  assert.equal((await anon.get('/api/jobs?q=intern%00')).status, 200, 'a hidden null character no longer breaks search');

  const bad = await anon.get('/api/jobs?zip=00000');
  assert.equal(bad.status, 400, 'an unknown ZIP no longer turns the distance limit off');
  assert.match(bad.data.fields.zip, /don’t recognize the ZIP code 00000/);

  const d = await anon.get(`/api/jobs/${raleighRemote}?zip=27587`);
  assert.ok(d.data.distanceMiles > 5 && d.data.distanceMiles < 25, 'details measure from the ZIP that was searched');
  assert.equal((await anon.get(`/api/jobs/${phxRemote}?zip=bogus`)).status, 200, 'a bad ZIP in the details link is ignored');
  await pool.query(`delete from jobs where company_name = 'Desert Co'`);
});

test('resumes: upload PDF, suggested skills, apply them, reject bad files, privacy', async () => {
  const c = client(app.base);
  await c.login('student@clm.test');
  const fd = new FormData();
  fd.append('label', 'Data resume');
  fd.append('file', new Blob([makePdf('Jordan Lee\nSkills: Python, Tableau, Statistics, Power BI\nlinkedin.com/in/jordanlee\n(404) 555-0123')], { type: 'application/pdf' }), 'resume.pdf');
  const up = await c.post('/api/me/resumes', fd);
  assert.equal(up.status, 201, JSON.stringify(up.data));
  assert.equal(up.data.isDefault, true);
  const names = up.data.suggestedSkills.map((s) => s.name).sort();
  assert.deepEqual(names, ['Power BI', 'Statistics', 'Tableau']);
  assert.ok(up.data.alreadyHave >= 1, 'Python already on profile');
  assert.equal(up.data.suggestedFields.linkedinUrl, 'https://linkedin.com/in/jordanlee');
  const applied = await c.post(`/api/me/resumes/${up.data.id}/apply`, { skillIds: up.data.suggestedSkills.map((s) => s.id), fields: up.data.suggestedFields });
  assert.ok(applied.data.skills.some((s) => s.name === 'Tableau' && s.source === 'resume'));
  assert.equal(applied.data.phone, '(404) 555-0123');

  const txt = new FormData();
  txt.append('file', new Blob(['just text'], { type: 'text/plain' }), 'notes.txt');
  assert.equal((await c.post('/api/me/resumes', txt)).status, 400);

  // The file is stored in the database (hosts like Heroku wipe their disk on restart), never in the storage folder
  const stored = (await pool.query('select f.user_id, length(f.data) as bytes from resume_files f join resumes r on r.storage_key = f.storage_key where r.id = $1', [up.data.id])).rows[0];
  assert.ok(stored && stored.bytes > 500, 'resume saved in the database');
  assert.ok(!existsSync(path.join(process.env.STORAGE_DIR, 'resumes')), 'nothing written to disk');
  const file = await c.get(`/api/me/resumes/${up.data.id}/file`, { raw: true });
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('content-type'), 'application/pdf');
  const other = client(app.base);
  await signupStudent(other, 'other@school.edu');
  assert.equal((await other.get(`/api/me/resumes/${up.data.id}/file`)).status, 404, 'cannot read someone else’s resume');
});

test('tracker: save, apply, auto follow-up date, history, reminders and email', async () => {
  const c = client(app.base);
  await c.login('student@clm.test');
  const jobs = (await c.get('/api/jobs?q=cybersecurity&zip=20001&radius=25')).data.jobs;
  const job = jobs[0];
  assert.equal((await c.put(`/api/me/saved/${job.id}`)).status, 200);
  assert.deepEqual((await c.get('/api/me/saved')).data, [job.id]);
  const created = await c.post('/api/me/applications', { jobId: job.id, status: 'interested' });
  assert.equal(created.status, 201);
  assert.equal((await c.post('/api/me/applications', { jobId: job.id })).status, 409, 'no duplicates');
  const upd = await c.patch(`/api/me/applications/${created.data.id}`, { status: 'applied', notes: 'Sent resume' });
  assert.equal(upd.data.status, 'applied');
  assert.ok(upd.data.nextActionOn, 'follow-up date set automatically');
  const custom = await c.post('/api/me/applications', { title: 'IT Specialist', companyName: 'NASA', link: 'usajobs.gov/job/1', status: 'interview' });
  assert.equal(custom.data.link, 'https://usajobs.gov/job/1');
  const events = await c.get(`/api/me/applications/${created.data.id}/events`);
  assert.deepEqual(events.data.map((e) => e.kind), ['created', 'status', 'note']);

  // Make the follow-up due today and run reminders twice: only one notification, one email
  // "today" in the student's own time zone (the server's UTC date can already be tomorrow in the evening)
  await pool.query(`update applications a set next_action_on = (now() at time zone u.timezone)::date
                      from users u where u.id = a.user_id and a.id = $1`, [created.data.id]);
  const n1 = await runReminders(pool);
  const n2 = await runReminders(pool);
  assert.ok(n1 >= 1);
  assert.equal(n2, 0, 'reminders are not repeated');
  const notes = (await c.get('/api/notifications')).data;
  assert.ok(notes.some((n) => n.kind === 'followup' && n.title.startsWith('Follow up')));
  const me = await c.get('/api/auth/me');
  assert.ok(me.data.unreadNotifications >= 1);
  const { rows } = await pool.query("select subject, status from email_outbox where to_email = 'student@clm.test' order by id");
  assert.ok(rows.some((r) => r.subject.startsWith('Follow up')));
  const sent = await sendQueuedEmails(pool);
  assert.ok(sent.logged >= 1, 'dev mode logs emails instead of sending');
  await c.post('/api/notifications/read', { all: true });
  assert.equal((await c.get('/api/auth/me')).data.unreadNotifications, 0);

  // Turn off follow-up emails: notification still appears, no email queued
  await c.put('/api/notifications/prefs', { emailFollowups: false, emailDeadlines: true, emailStatus: true, deadlineDays: 3, followupDays: 7 });
  await pool.query('update applications set next_action_on = current_date - 1 where id = $1', [custom.data.id]);
  const before = (await pool.query('select count(*)::int as n from email_outbox')).rows[0].n;
  await runReminders(pool);
  const after = (await pool.query('select count(*)::int as n from email_outbox')).rows[0].n;
  assert.equal(after, before);

  const csv = await c.get('/api/me/applications.csv', { raw: true });
  const text = await csv.text();
  assert.match(text, /"Cybersecurity Intern"/);
});

test('admin: add USAJOBS key, test, run import, re-run closes removed jobs', async () => {
  const c = client(app.base);
  await c.login('admin@clm.test');
  const list = (await c.get('/api/admin/connections')).data;
  const usa = list.find((x) => x.provider === 'usajobs');
  assert.equal(usa.status, 'paused');
  assert.equal(usa.secretSaved, false);

  const wrong = await c.post('/api/admin/connections/preview', { provider: 'usajobs', config: { ...usa.config, email: 'me@school.edu' }, secret: { apiKey: 'nope' } });
  assert.equal(wrong.status, 400);
  assert.match(wrong.data.error, /401/);

  // USAJOBS rejects requests without the registered email, so saving without it is refused (with a message on the field)
  const noEmail = await c.put(`/api/admin/connections/${usa.id}`, { name: usa.name, config: { ...usa.config, email: '' }, secret: { apiKey: 'test-usajobs-key' }, scheduleMinutes: 720 });
  assert.equal(noEmail.status, 400);
  assert.match(noEmail.data.fields['config.email'], /email you registered/);

  const saved = await c.put(`/api/admin/connections/${usa.id}`, { name: usa.name, config: { ...usa.config, email: 'me@school.edu' }, secret: { apiKey: 'test-usajobs-key' }, scheduleMinutes: 720, status: 'active' });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.equal(saved.data.secretSaved, true);
  assert.equal(saved.data.secretMask.apiKey, '••••-key');
  assert.ok(!JSON.stringify(saved.data).includes('test-usajobs-key'), 'key never sent back');
  const raw = (await pool.query('select secret_ciphertext from api_connections where id = $1', [usa.id])).rows[0].secret_ciphertext;
  assert.ok(raw.startsWith('v1.') && !raw.includes('test-usajobs-key'), 'stored encrypted');

  const preview = await c.post('/api/admin/connections/preview', { provider: 'usajobs', config: saved.data.config, connectionId: usa.id });
  assert.equal(preview.status, 200, JSON.stringify(preview.data));
  assert.equal(preview.data.fetched, 2, 'student + graduate searches, merged');
  assert.equal(preview.data.eligible, 2);
  assert.ok(preview.data.rawSample.length === 2 && preview.data.rawSample[0].MatchedObjectDescriptor, 'raw sample for download');
  assert.ok(!JSON.stringify(preview.data.rawSample).includes('test-usajobs-key'), 'no key in the sample');
  const hp = app.fetchImpl.calls.slice(-2).map((c) => new URL(c.url).searchParams.get('HiringPath'));
  assert.deepEqual(hp, ['student', 'graduates'], 'one search per hiring path');
  assert.equal(app.fetchImpl.calls.at(-1).headers['User-Agent'], 'me@school.edu');
  // Including the public path brings in more jobs, and the filter skips the ones students can't get
  const wider = await c.post('/api/admin/connections/preview', { provider: 'usajobs', config: { ...saved.data.config, hiringPaths: ['student', 'graduates', 'public'] }, connectionId: usa.id });
  assert.equal(wider.data.fetched, 4);
  assert.equal(wider.data.eligible, 2);
  assert.deepEqual(wider.data.skipReasons.map((s) => s.reason).sort(), ['Requires 3+ years of experience', 'Senior-level title ("Supervisory")'].sort());

  // Pause / turn on only changes the status: the saved email and key stay put
  const paused = await c.post(`/api/admin/connections/${usa.id}/status`, { status: 'paused' });
  assert.equal(paused.status, 200, JSON.stringify(paused.data));
  assert.equal(paused.data.status, 'paused');
  const resumed = (await c.post(`/api/admin/connections/${usa.id}/status`, { status: 'active' })).data;
  assert.equal(resumed.status, 'active');
  assert.equal(resumed.config.email, 'me@school.edu');
  assert.equal(resumed.secretSaved, true);

  const run = await c.post(`/api/admin/connections/${usa.id}/run`);
  assert.equal(run.status, 200, JSON.stringify(run.data));
  assert.equal(run.data.status, 'success');
  assert.equal(run.data.inserted, 2);
  const fed = (await pool.query("select title, job_type, workplace, category, apply_url, (select count(*) from job_skills where job_id = jobs.id)::int as skills from jobs where source = 'usajobs' order by title")).rows;
  assert.deepEqual(fed.map((j) => [j.title, j.job_type, j.workplace]), [
    ['IT Specialist (Recent Graduate)', 'entry_level', 'remote'],
    ['Student Trainee (Information Technology)', 'internship', 'onsite'],
  ]);
  assert.ok(fed.every((j) => j.category === 'Software & IT' && j.apply_url.startsWith('https://www.usajobs.gov')));
  assert.ok(fed[1].skills >= 3);

  // The student near Atlanta now sees the federal internship
  const s = client(app.base);
  await s.login('student@clm.test');
  const found = (await s.get('/api/jobs?q=student trainee')).data.jobs;
  assert.equal(found[0].title, 'Student Trainee (Information Technology)');
  assert.ok(found[0].distanceMiles < 5);

  // Second run: one job disappeared from the feed -> it is closed
  app.fetchImpl.state.usajobs = app.fetchImpl.state.usajobs.filter((i) => i.MatchedObjectId !== '800002');
  const run2 = (await c.post(`/api/admin/connections/${usa.id}/run`)).data;
  assert.equal(run2.updated, 1);
  assert.equal(run2.closed, 1);

  // Real USAJOBS shapes: an unpaid student volunteer job, remote, sent with 0,0 coordinates
  app.fetchImpl.state.usajobs = [...app.fetchImpl.state.usajobs, usajobsVolunteerItem('800009')];
  const run3 = (await c.post(`/api/admin/connections/${usa.id}/run`)).data;
  assert.equal(run3.status, 'success', JSON.stringify(run3));
  assert.equal(run3.inserted, 1);
  const vol = (await pool.query(
    `select j.job_type, j.pay_period, j.pay_min, j.category, j.workplace, l.label, l.lat, l.lng
       from jobs j join job_locations l on l.job_id = j.id where j.source = 'usajobs' and j.external_id = '800009'`)).rows[0];
  assert.deepEqual(vol, { job_type: 'internship', pay_period: 'unpaid', pay_min: null, category: 'Government & Public Service', workplace: 'remote', label: 'Remote (anywhere in the U.S.)', lat: null, lng: null });

  const detail = (await c.get(`/api/admin/connections/${usa.id}`)).data;
  assert.equal(detail.runs.length, 3);
  assert.equal(detail.lastRunStatus, 'success');
});

test('admin: The Muse works without a key, pages through results, and keeps only U.S. student jobs', async () => {
  const c = client(app.base);
  await c.login('admin@clm.test');
  const muse = (await c.get('/api/admin/connections')).data.find((x) => x.provider === 'themuse');
  assert.ok(muse, 'The Muse connection is created by the database update');
  assert.equal(muse.status, 'paused');
  assert.deepEqual(muse.config.levels, ['Internship', 'Entry Level']);
  assert.deepEqual([muse.config.maxAgeDays, muse.config.maxPages], [180, 25], 'database update moved it to the new defaults');

  const before = app.fetchImpl.calls.length;
  const preview = (await c.post('/api/admin/connections/preview', { provider: 'themuse', config: muse.config, connectionId: muse.id })).data;
  assert.equal(preview.fetched, 5, 'both levels, every page');
  assert.match(preview.previewNote, /first 3 pages/, 'tests read only the first pages');
  assert.equal(preview.eligible, 3);
  assert.deepEqual(preview.skipReasons.map((s) => s.reason).sort(), ['Only offered outside the U.S.', 'Requires 4+ years of experience'].sort());
  const urls = app.fetchImpl.calls.slice(before).map((x) => new URL(x.url));
  assert.deepEqual(urls.map((u) => `${u.searchParams.get('level')}:${u.searchParams.get('page')}`), ['Internship:0', 'Internship:1', 'Entry Level:0']);
  assert.ok(urls.every((u) => !u.searchParams.has('api_key')), 'no key needed');
  assert.ok(preview.rawSample.every((r) => !Object.keys(r).some((k) => k.startsWith('__'))), 'sample has only The Muse’s own fields');

  // An optional key is sent as api_key and stored encrypted
  const saved = (await c.put(`/api/admin/connections/${muse.id}`, { name: muse.name, config: muse.config, secret: { apiKey: 'muse-key-123' }, scheduleMinutes: 720 })).data;
  assert.equal(saved.secretSaved, true);
  // Run now answers right away (hosts cut off web requests after 30 seconds) and the import finishes in the background
  const bg = await c.post(`/api/admin/connections/${muse.id}/run`, { background: true });
  assert.equal(bg.status, 202, JSON.stringify(bg.data));
  let run = null;
  for (let i = 0; i < 50 && (!run || run.status === 'running'); i++) {
    run = (await c.get(`/api/admin/connections/${muse.id}`)).data.runs.find((r) => r.id === bg.data.runId);
    if (!run || run.status === 'running') await new Promise((ok) => setTimeout(ok, 100));
  }
  assert.equal(run.status, 'success', JSON.stringify(run));
  assert.equal(run.inserted, 3);
  assert.equal(new URL(app.fetchImpl.calls.at(-1).url).searchParams.get('api_key'), 'muse-key-123');

  const rows = (await pool.query(
    `select j.title, j.job_type, j.workplace, j.category, j.apply_url, (select string_agg(label, ' | ' order by label) from job_locations where job_id = j.id) as loc
       from jobs j where j.source = 'themuse' order by j.title`)).rows;
  assert.deepEqual(rows.map((r) => [r.title, r.job_type, r.workplace, r.loc]), [
    ['Data Analyst', 'entry_level', 'remote', 'New York, NY'],
    ['Marketing Intern', 'internship', 'remote', 'Remote (U.S.)'],
    ['Software Engineering Intern', 'internship', 'onsite', 'Atlanta, GA'],
  ]);
  assert.ok(rows.every((r) => r.apply_url.startsWith('https://www.themuse.com/jobs/')));
  assert.deepEqual(rows.map((r) => r.category), ['Data & Analytics', 'Marketing & Communications', 'Software & IT']);

  // Employers can't add The Muse as "their" feed
  const e = client(app.base);
  await e.login('employer@clm.test');
  assert.ok(!(await e.get('/api/employer/connectors')).data?.some?.((x) => x.provider === 'themuse'));
});

test('admin: Greenhouse and custom JSON connections with mapping and auth header', async () => {
  const c = client(app.base);
  await c.login('admin@clm.test');
  const gh = await c.post('/api/admin/connections', { name: 'Acme careers', provider: 'greenhouse', config: { boardToken: 'acme' }, scheduleMinutes: 1440 });
  assert.equal(gh.status, 201, JSON.stringify(gh.data));
  const ghRun = (await c.post(`/api/admin/connections/${gh.data.id}/run`)).data;
  assert.equal(ghRun.fetched, 3);
  assert.equal(ghRun.inserted, 2);
  const { rows: ghJobs } = await pool.query("select title, company_name, workplace, job_type from jobs where source = 'greenhouse' order by title");
  assert.deepEqual(ghJobs.map((j) => [j.title, j.company_name, j.workplace, j.job_type]), [
    ['Data Analyst, New Grad', 'Acme Robotics', 'remote', 'entry_level'],
    [`Software Engineering Intern (Summer ${NEXT_YEAR})`, 'Acme Robotics', 'onsite', 'internship'],
  ]);

  const badMap = await c.post('/api/admin/connections/preview', { provider: 'custom_json', config: { url: 'https://feeds.brightside.example/jobs', itemsPath: 'data.wrong', authHeaderName: 'X-Api-Key' }, secret: { authHeaderValue: 'secret-123' } });
  assert.equal(badMap.status, 400);
  assert.match(badMap.data.error, /Top-level fields: data/);
  const customCfg = {
    url: 'https://feeds.brightside.example/jobs', itemsPath: 'data.results', authHeaderName: 'X-Api-Key', defaultCompanyName: '',
    mapping: { id: 'ref', title: 'name', company: 'org.title', location: 'place', description: 'body', applyUrl: 'link', jobType: 'kind' },
  };
  const prev = await c.post('/api/admin/connections/preview', { provider: 'custom_json', config: customCfg, secret: { authHeaderValue: 'secret-123' } });
  assert.equal(prev.status, 200, JSON.stringify(prev.data));
  assert.equal(prev.data.eligible, 1);
  assert.equal(prev.data.items.find((i) => i.eligible).companyName, 'Brightside Co');
  const created = await c.post('/api/admin/connections', { name: 'Brightside API', provider: 'custom_json', config: customCfg, secret: { authHeaderValue: 'secret-123' } });
  const run = (await c.post(`/api/admin/connections/${created.data.id}/run`)).data;
  assert.equal(run.inserted, 1);
  // Editing without retyping the secret keeps it
  // A failed import tries again in 30 minutes, not a whole day later
  const broken = await c.post('/api/admin/connections', { name: 'Typo board', provider: 'greenhouse', config: { boardToken: 'not-a-board' }, scheduleMinutes: 1440 });
  const failedRun = (await c.post(`/api/admin/connections/${broken.data.id}/run`)).data;
  assert.equal(failedRun.status, 'failed');
  assert.match(failedRun.error, /no public job board named “not-a-board”/);
  const { rows: [nr] } = await pool.query('select extract(epoch from next_run_at - now())::int as secs from api_connections where id = $1', [broken.data.id]);
  assert.ok(nr.secs > 25 * 60 && nr.secs <= 30 * 60, `next try in ${nr.secs}s`);
  await c.del(`/api/admin/connections/${broken.data.id}`);

  const edited = await c.put(`/api/admin/connections/${created.data.id}`, { name: 'Brightside API v2', config: customCfg, scheduleMinutes: 360 });
  assert.equal(edited.data.secretSaved, true);
  assert.equal((await c.post(`/api/admin/connections/${created.data.id}/run`)).data.status, 'success');
});

test('employer: sign up, pending review, post job, approval, quick apply, applicant review', async () => {
  const e = client(app.base);
  const su = await e.post('/api/auth/signup', { role: 'employer', fullName: 'Sam Park', email: 'sam@greenleaf.example', password: 'green-leaf-hiring-9', companyName: 'Greenleaf Labs', companyWebsite: 'greenleaf.example', acceptTerms: true });
  assert.equal(su.status, 201, JSON.stringify(su.data));
  const me = (await e.get('/api/employer/me')).data;
  assert.equal(me.company.status, 'pending');
  assert.equal(me.company.website, 'https://greenleaf.example');

  const senior = await e.post('/api/employer/jobs', { title: 'Senior Lab Manager', jobType: 'entry_level', workplace: 'onsite', zip: '30303', description: 'Lead the lab team. Requires 8 years of experience managing laboratory operations and staff across sites.', applyMethod: 'in_platform' });
  assert.equal(senior.status, 400);
  assert.match(senior.data.error, /doesn’t look open to students/);
  const post = await e.post('/api/employer/jobs', {
    title: 'Lab Research Intern', jobType: 'internship', workplace: 'onsite', zip: '30303', category: 'Science & Environment',
    description: 'Help our research team run experiments, record data in Excel and present findings. Biology or Chemistry students welcome. Training provided.',
    payMin: 20, payMax: 22, payPeriod: 'hour', applyMethod: 'in_platform', closesOn: new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10),
  });
  assert.equal(post.status, 201, JSON.stringify(post.data));
  assert.equal(post.data.status, 'pending_review', 'hidden until the company is approved');
  const s = client(app.base);
  await s.login('student@clm.test');
  assert.equal((await s.get(`/api/jobs/${post.data.id}`)).status, 404);

  const admin = client(app.base);
  await admin.login('admin@clm.test');
  const pending = (await admin.get('/api/admin/companies?status=pending')).data;
  const co = pending.find((x) => x.name === 'Greenleaf Labs');
  assert.equal((await admin.post(`/api/admin/companies/${co.id}/review`, { decision: 'approved' })).status, 200);
  const live = await s.get(`/api/jobs/${post.data.id}`);
  assert.equal(live.status, 200);
  assert.equal(live.data.applyMethod, 'in_platform');
  assert.equal(live.data.locations[0].label, 'Atlanta, GA');

  const resumeId = (await s.get('/api/me/resumes')).data[0].id;
  const qa = await s.post('/api/me/applications/quick-apply', { jobId: post.data.id, resumeId, coverNote: 'I love lab work.' });
  assert.equal(qa.status, 201, JSON.stringify(qa.data));
  assert.equal(qa.data.status, 'applied');
  assert.equal((await s.post('/api/me/applications/quick-apply', { jobId: post.data.id, resumeId })).status, 409);
  assert.equal((await s.del(`/api/me/applications/${qa.data.id}`)).status, 400, 'platform applications can only be withdrawn');

  const applicants = (await e.get('/api/employer/applicants')).data;
  assert.equal(applicants.length, 1);
  assert.equal(applicants[0].fullName, 'Jordan Lee');
  assert.ok(applicants[0].skills.includes('Python'));
  const resume = await e.get(`/api/employer/applicants/${applicants[0].id}/resume`, { raw: true });
  assert.equal(resume.status, 200);
  const other = client(app.base);
  await other.login('employer@clm.test');
  assert.equal((await other.get(`/api/employer/applicants/${applicants[0].id}/resume`)).status, 404, 'other companies cannot see it');

  assert.equal((await e.patch(`/api/employer/applicants/${applicants[0].id}`, { employerStatus: 'interview' })).status, 200);
  const app2 = (await s.get('/api/me/applications')).data.find((a) => a.id === qa.data.id);
  assert.equal(app2.status, 'interview');
  assert.equal(app2.employerStatus, 'interview');
  const notes = (await s.get('/api/notifications')).data;
  assert.ok(notes.some((n) => n.title === 'Greenleaf Labs wants to interview you!'));
});

test('employer feed needs admin approval; scheduler runs due imports', async () => {
  const e = client(app.base);
  await e.login('employer@clm.test');
  const conn = await e.post('/api/employer/connections', { name: 'Our Greenhouse', provider: 'greenhouse', config: { boardToken: 'acme' } });
  assert.equal(conn.status, 201);
  assert.equal(conn.data.status, 'pending_review');
  assert.equal((await e.post('/api/employer/connections', { name: 'x', provider: 'usajobs', config: {} })).status, 400);
  const before = (await pool.query('select count(*)::int as n from import_runs where connection_id = $1', [conn.data.id])).rows[0].n;
  await tick(pool, { fetchImpl: app.fetchImpl });
  assert.equal((await pool.query('select count(*)::int as n from import_runs where connection_id = $1', [conn.data.id])).rows[0].n, before, 'not run before approval');
  const admin = client(app.base);
  await admin.login('admin@clm.test');
  await admin.post(`/api/admin/connections/${conn.data.id}/review`, { decision: 'approve' });
  const summary = await tick(pool, { fetchImpl: app.fetchImpl });
  assert.ok(summary.imports >= 1);
  const { rows } = await pool.query('select company_name, company_id from jobs where connection_id = $1', [conn.data.id]);
  assert.ok(rows.length >= 1);
  assert.ok(rows.every((r) => r.company_name === 'Northwind Health'), 'company name comes from the verified company, not the feed');
});

test('password reset and account deletion', async () => {
  const c = client(app.base);
  await signupStudent(c, 'reset.me@school.edu');
  await client(app.base).post('/api/auth/forgot-password', { email: 'reset.me@school.edu' });
  const { rows: [m] } = await pool.query("select text_body from email_outbox where to_email = 'reset.me@school.edu' and subject like 'Reset%'");
  const token = m.text_body.match(/token=([\w-]+)/)[1];
  const fresh = client(app.base);
  assert.equal((await fresh.post('/api/auth/reset-password', { token, password: 'new-strong-pass-42' })).status, 200);
  assert.equal((await fresh.post('/api/auth/reset-password', { token, password: 'another-pass-4242' })).status, 400, 'single use');
  assert.equal((await c.get('/api/me/profile')).status, 401, 'old sessions signed out');
  await fresh.login('reset.me@school.edu', 'new-strong-pass-42');
  assert.equal((await fresh.del('/api/auth/account', { password: 'new-strong-pass-42' })).status, 200);
  assert.equal((await pool.query("select count(*)::int as n from users where email = 'reset.me@school.edu'")).rows[0].n, 0);
});

test('resume check endpoint and in-demand skills', async () => {
  const c = client(app.base);
  await c.login('student@clm.test');
  const resumes = (await c.get('/api/me/resumes')).data;
  const r = await c.get(`/api/me/resumes/${resumes[0].id}/review`);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(r.data.score >= 0 && r.data.score <= 100);
  assert.ok(r.data.checks.length >= 10);
  assert.ok(Array.isArray(r.data.inDemand.skills));
  const mine = new Set((await c.get('/api/me/profile')).data.skills.map((s) => s.id));
  assert.ok(r.data.inDemand.skills.every((s) => !mine.has(s.id)), 'only skills the student is missing');
  const other = client(app.base);
  await other.login('employer@clm.test');
  assert.equal((await other.get(`/api/me/resumes/${resumes[0].id}/review`)).status, 403);
});
