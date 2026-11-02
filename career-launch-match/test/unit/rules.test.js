import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkEligibility, minYearsRequired } from '../../src/lib/eligibility.js';
import { buildSkillMatcher } from '../../src/lib/skills.js';
import { SKILLS } from '../../src/data/skills.js';
import { htmlToText, firstSentences } from '../../src/lib/text.js';
import { parseLocationText, milesBetween } from '../../src/lib/geo.js';
import { scoreJob } from '../../src/lib/scoring.js';
import { inferCategory } from '../../src/lib/categories.js';
import { usajobs } from '../../src/connectors/usajobs.js';
import { usajobsItem, usajobsVolunteerItem, mockFetch } from '../helpers/fixtures.js';
import { themuse } from '../../src/connectors/themuse.js';

const ok = (job) => checkEligibility(job);

test('eligibility: internships and entry-level roles pass', () => {
  assert.equal(ok({ title: 'Software Engineering Intern' }).jobType, 'internship');
  assert.equal(ok({ title: 'Summer 2027 Co-op, Mechanical' }).eligible, true);
  assert.equal(ok({ title: 'Data Analyst, New Grad' }).jobType, 'entry_level');
  assert.equal(ok({ title: 'Junior Web Developer' }).jobType, 'entry_level');
  assert.equal(ok({ title: 'Associate Consultant' }).jobType, 'entry_level');
  assert.equal(ok({ title: 'IT Specialist', hiringPaths: ['student'] }).jobType, 'internship');
  assert.equal(ok({ title: 'Management Analyst', hiringPaths: ['public', 'graduates'] }).jobType, 'entry_level');
  assert.equal(ok({ title: 'Biological Science Technician', lowGrade: '5' }).eligible, true);
  assert.equal(ok({ title: 'Marketing Coordinator', jobTypeHint: 'entry_level', description: '0-1 years of experience' }).eligible, true);
  assert.equal(ok({ title: 'Engineer I' }).eligible, true);
});

test('eligibility: senior or experienced roles are blocked', () => {
  assert.equal(ok({ title: 'Senior Software Engineer' }).eligible, false);
  assert.equal(ok({ title: 'Engineering Manager' }).eligible, false);
  assert.equal(ok({ title: 'Data Analyst III' }).eligible, false);
  assert.equal(ok({ title: 'Junior Developer', description: 'Requires 5+ years of professional experience' }).eligible, false);
  assert.equal(ok({ title: 'Analyst', lowGrade: '12' }).eligible, false);
  assert.equal(ok({ title: 'Accountant' }).eligible, false);
  assert.equal(ok({ title: 'Coordinator', jobTypeHint: 'entry_level', description: 'Minimum of 3 years of related experience.' }).eligible, false);
  assert.equal(ok({ title: 'Cyber Analyst', description: 'Must hold an active TS/SCI clearance', jobTypeHint: 'entry_level' }).eligible, false);
  // An intern title still wins over "lead" in a team name
  assert.equal(ok({ title: 'Product Design Intern' }).eligible, true);
});

test('eligibility: USAJOBS hiring paths (from a real response)', () => {
  // Open to students AND the public: a regular entry-level job, not an internship
  assert.equal(ok({ title: 'Human Resources Specialist', hiringPaths: ['graduates', 'student', 'public'], lowGrade: '7' }).jobType, 'entry_level');
  assert.equal(ok({ title: 'Logistics Management Specialist', hiringPaths: ['student', 'public'], lowGrade: '9' }).jobType, 'entry_level');
  // Student-only postings are internships
  assert.equal(ok({ title: 'Student Volunteer', hiringPaths: ['student'], lowGrade: '00' }).jobType, 'internship');
  assert.equal(ok({ title: 'Student Trainee (Compliance and Policy)', hiringPaths: ['native', 'student'], lowGrade: '2' }).jobType, 'internship');
  assert.equal(ok({ title: 'Law Student Research Assistant', hiringPaths: ['student'] }).eligible, true);
  // Still blocked on a student path: senior titles, senior grades, lots of experience
  assert.equal(ok({ title: 'Supervisory Program Analyst', hiringPaths: ['graduates'] }).eligible, false);
  assert.equal(ok({ title: 'Program Analyst', hiringPaths: ['graduates'], lowGrade: '12' }).eligible, false);
  assert.equal(ok({ title: 'Budget Analyst', hiringPaths: ['student', 'public'], description: 'at least 3 years of specialized experience' }).eligible, false);
});

test('summaries keep abbreviations like U.S. intact', () => {
  assert.equal(firstSentences('The U.S. Government Accountability Office is independent. We work for Congress.', 70), 'The U.S. Government Accountability Office is independent.');
});

test('USAJOBS normalizer handles unpaid, remote and placeholder pay', () => {
  const vol = usajobs.normalize(usajobsVolunteerItem());
  assert.equal(vol.payPeriod, 'unpaid');
  assert.equal(vol.payMin, null);
  assert.equal(vol.workplace, 'remote');
  assert.deepEqual([vol.locations[0].label, vol.locations[0].lat, vol.locations[0].lng, vol.locations[0].state], ['Remote (anywhere in the U.S.)', null, null, null]);
  assert.equal(vol.category, 'Government & Public Service');
  assert.match(vol.description, /Unpaid \(without compensation\)/);
  assert.doesNotMatch(vol.description, /Security clearance/);

  const intern = usajobsItem({ id: '1', title: 'Morale, Well-being, and Recreation Internship', location: 'Kodiak, Alaska', lat: 57.79, lng: -152.39 });
  Object.assign(intern.MatchedObjectDescriptor, {
    PositionRemuneration: [{ MinimumRange: '0.01', MaximumRange: '18.0', RateIntervalCode: 'PH', Description: 'Per Hour' }],
    PositionOfferingType: [{ Name: 'Internships', Code: '15327' }],
  });
  intern.MatchedObjectDescriptor.UserArea.Details.SecurityClearance = 'Secret';
  const n = usajobs.normalize(intern);
  assert.deepEqual([n.payMin, n.payMax, n.payPeriod, n.jobTypeHint], [null, 18, 'hour', 'internship']);
  assert.match(n.description, /Security clearance: Secret/);
  assert.equal(n.locations[0].label, 'Kodiak, Alaska');

  // The repeated "Learn more about this agency" line is removed from the summary
  const dod = usajobsItem({ id: '2', title: 'Logistics Management Specialist', location: 'Hanscom AFB, Massachusetts', lat: 42.45, lng: -71.27,
    summary: 'Click on "Learn more about this agency" button below for IMPORTANT additional information. The primary purpose of this position is to serve in logistics.' });
  assert.equal(usajobs.normalize(dod).summary, 'The primary purpose of this position is to serve in logistics.');
});

test('career fields match whole words and word stems', () => {
  assert.equal(inferCategory('Marketing Intern'), 'Marketing & Communications');
  assert.equal(inferCategory('Finance Intern'), 'Business & Finance');
  assert.equal(inferCategory('Nursing Assistant'), 'Healthcare');
  assert.equal(inferCategory('Chemistry Lab Assistant'), 'Science & Environment');
  // ...without over-matching short words
  assert.equal(inferCategory('Hospitality Associate'), null);
  assert.equal(inferCategory('Lawn Care Associate'), null);
  assert.equal(inferCategory('Civilian Pay Technician'), null);
});

test('The Muse: falls back to page 1 if page 0 is refused', async () => {
  const inner = mockFetch();
  const oneBased = async (url, opts) => {
    const u = new URL(url);
    if (u.searchParams.get('page') === '0') return new Response('{"error":"page must be >= 1"}', { status: 400, headers: { 'content-type': 'application/json' } });
    u.searchParams.set('page', String(Number(u.searchParams.get('page')) - 1)); // serve the fixtures as if pages started at 1
    return inner(u.toString(), opts);
  };
  const jobs = await themuse.fetchJobs({ config: { levels: ['Internship'], locations: '', categories: '', usOnly: true, maxPages: 5 }, fetchImpl: oneBased });
  assert.equal(jobs.length, 3);
});

test('years of experience parsing', () => {
  assert.equal(minYearsRequired('at least 3 years of relevant experience'), 3);
  assert.equal(minYearsRequired('Requires 4+ years of B2B sales experience.'), 4);
  assert.equal(minYearsRequired('Pursuing a 4-year degree. Experience with Excel is a plus.'), null);
  assert.equal(minYearsRequired('1-2 years experience preferred; 5 years of experience for senior'), 1);
  assert.equal(minYearsRequired('must graduate within 2 years of experience'), null);
  assert.equal(minYearsRequired('no experience required'), null);
  assert.equal(minYearsRequired('You must have 1 year of specialized experience equivalent to GS-7'), 1);
  assert.equal(minYearsRequired('at least 3 years of specialized experience'), 3);
});

test('skill matcher finds skills without false positives', () => {
  const rows = SKILLS.map(([name, category, aliases], i) => ({ id: i + 1, name, category, aliases }));
  const m = buildSkillMatcher(rows);
  const names = (text) => [...m.match(text)].map((id) => m.byId.get(id).name).sort();
  assert.deepEqual(names('Experience with Python, SQL and Tableau dashboards'), ['Data visualization', 'Python', 'SQL', 'Tableau']);
  assert.ok(names('Comfortable with C++ and C# programming').includes('C++'));
  assert.ok(names('Comfortable with C++ and C# programming').includes('C#'));
  assert.ok(!names('Grade C or better in a writing class').includes('C'));
  assert.ok(!names('Ready to go to the office daily').includes('Go'));
  assert.ok(names('Statistical programming in R and Python').includes('R'));
  assert.ok(names('Built APIs in Node.js with Express').includes('Node.js'));
  assert.ok(!names('We are a node in a large network').includes('Node.js'));
  assert.ok(names('Proficient in MS Excel (pivot tables)').includes('Excel'));
});

test('html to text and location parsing', () => {
  assert.equal(htmlToText('&lt;p&gt;Hello &amp;amp; welcome&lt;/p&gt;&lt;ul&gt;&lt;li&gt;One&lt;/li&gt;&lt;/ul&gt;'), 'Hello & welcome\n\n• One');
  assert.deepEqual(parseLocationText('Atlanta, GA'), { label: 'Atlanta, GA', city: 'Atlanta', state: 'GA', zip: null, remote: false });
  assert.equal(parseLocationText('Remote - US').remote, true);
  assert.equal(parseLocationText('Denver, Colorado 80202').zip, '80202');
  assert.equal(parseLocationText('Denver, Colorado 80202').state, 'CO');
  const d = milesBetween(33.7525, -84.3888, 40.7484, -73.9967);
  assert.ok(d > 740 && d < 760);
});

test('scoring leaves out factors that do not apply', () => {
  const job = { jobType: 'internship', workplace: 'remote', skillIds: [], category: null };
  const s = scoreJob(job, { skillIds: [1], jobTypes: ['internship'], hasLocation: true });
  assert.equal(s.score, 100);
  const job2 = { jobType: 'entry_level', workplace: 'onsite', skillIds: [1, 2, 3, 4], category: 'Data & Analytics', distanceMiles: 10 };
  const s2 = scoreJob(job2, { skillIds: [1, 2], interests: ['Data & Analytics'], jobTypes: ['entry_level'], hasLocation: true, radiusMiles: 25 });
  assert.equal(s2.parts.find((p) => p.key === 'skills').points, 20);
  assert.equal(s2.score, Math.round((100 * (20 + 20 + 15 + 15)) / 90));
});
