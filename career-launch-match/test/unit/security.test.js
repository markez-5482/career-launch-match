import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPrivateAddress, assertAllowedUrl } from '../../src/security/safeFetch.js';
import { reviewResumeText } from '../../src/services/resumeReview.js';
import { hashPassword, verifyPassword, passwordProblem } from '../../src/security/passwords.js';

test('business feed URLs cannot reach private networks', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.0.10', '172.20.1.1', '169.254.169.254', '::1', 'fd00::1', '::ffff:127.0.0.1', '0.0.0.0']) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '140.82.112.3', '2606:4700::1111']) assert.equal(isPrivateAddress(ip), false, ip);
  assert.throws(() => assertAllowedUrl('http://169.254.169.254/latest/meta-data'), /Private/);
  assert.throws(() => assertAllowedUrl('http://localhost:3000/api'), /Private|port/);
  assert.throws(() => assertAllowedUrl('file:///etc/passwd'), /http/);
  assert.throws(() => assertAllowedUrl('https://user:pw@example.com/jobs'), /credentials/);
  assert.throws(() => assertAllowedUrl('https://example.com:22/jobs'), /port/);
  assert.equal(assertAllowedUrl('https://api.example.com/v1/jobs').hostname, 'api.example.com');
});

test('passwords are hashed and checked', async () => {
  const h = await hashPassword('blue-river-forest-77');
  assert.match(h, /^scrypt\$/);
  assert.equal(await verifyPassword('blue-river-forest-77', h), true);
  assert.equal(await verifyPassword('blue-river-forest-78', h), false);
  assert.ok(passwordProblem('short'));
  assert.ok(passwordProblem('password12345'));
  assert.equal(passwordProblem('blue-river-forest-77'), null);
});

test('resume check scores sections and gives tips', () => {
  const weak = reviewResumeText('Jordan Lee\njordan@x.edu\nI like computers and want a job.');
  assert.ok(weak.score < 40);
  assert.ok(weak.checks.find((c) => c.key === 'projects').tip);
  const strong = reviewResumeText(`Jordan Lee · jordan@school.edu · (404) 555-0123 · linkedin.com/in/jordan
EDUCATION Georgia State University, B.S. Computer Science, expected May 2027, GPA 3.6, Dean's List
EXPERIENCE IT Help Desk Assistant, campus: resolved 40 tickets a week; trained 12 student workers
PROJECTS Built a Tableau dashboard that cut report time 30%; developed a Python scraper; designed a budgeting app
SKILLS Python, SQL, Tableau, Excel
LEADERSHIP President, Data Science Club; volunteer tutor; organized hackathon; led study groups; analyzed survey data; improved onboarding
${'word '.repeat(220)}`);
  assert.ok(strong.score >= 90, `score ${strong.score}`);
  assert.equal(strong.checks.filter((c) => !c.ok).length, 0);
});
