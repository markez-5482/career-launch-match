// The links between this site and outside job APIs: retries, time limits and plain-English errors.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { safeFetchJson } from '../../src/security/safeFetch.js';
import { parse } from '../../src/http.js';
import { tick } from '../../src/services/scheduler.js';

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const fast = { retryDelaysMs: [5, 5] };

test('temporary job-site problems are retried, then succeed', async () => {
  let calls = 0;
  const fetchImpl = async () => (++calls < 3 ? json({ error: 'busy' }, 503) : json({ ok: true }));
  assert.deepEqual(await safeFetchJson('https://api.example.org/jobs', { fetchImpl, ...fast }), { ok: true });
  assert.equal(calls, 3);
});

test('tests (retries: 0) and permanent errors fail right away with a clear message', async () => {
  let calls = 0;
  const busy = async () => { calls++; return json({}, 503); };
  await assert.rejects(safeFetchJson('https://api.example.org/jobs', { fetchImpl: busy, retries: 0 }), /having trouble right now \(503\)/);
  assert.equal(calls, 1);
  calls = 0;
  const denied = async () => { calls++; return json({}, 401); };
  await assert.rejects(safeFetchJson('https://api.example.org/jobs', { fetchImpl: denied, ...fast }), /refused the request \(401\)\. Check the API key/);
  assert.equal(calls, 1, 'a wrong key is not retried');
});

test('too many requests waits as asked (Retry-After), and dropped connections are retried', async () => {
  let calls = 0;
  const limited = async () => (++calls === 1 ? json({}, 429, { 'retry-after': '0.01' }) : json({ page: 1 }));
  assert.deepEqual(await safeFetchJson('https://api.example.org/jobs', { fetchImpl: limited, ...fast }), { page: 1 });
  calls = 0;
  const flaky = async () => { if (++calls === 1) throw Object.assign(new Error('socket hang up'), { cause: { code: 'ECONNRESET' } }); return json([1]); };
  assert.deepEqual(await safeFetchJson('https://api.example.org/jobs', { fetchImpl: flaky, ...fast }), [1]);
});

test('a job site that never answers times out instead of hanging', async () => {
  const silent = (_url, { signal }) => new Promise((_ok, fail) => signal.addEventListener('abort', () => fail(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
  const t0 = Date.now();
  await assert.rejects(safeFetchJson('https://api.example.org/jobs', { fetchImpl: silent, timeoutMs: 1000, retries: 0 }), /didn’t answer within 1 seconds/);
  assert.ok(Date.now() - t0 < 3000);
});

test('form errors are plain English, and messages written in a schema are kept', () => {
  const schema = z.object({ email: z.string(), name: z.string().min(2, 'Enter your name'), age: z.coerce.number().int().max(120), bio: z.string().max(10), kind: z.enum(['a', 'b']) });
  try { parse(schema, { name: 'A', age: 'abc', bio: 'x'.repeat(20), kind: 'z' }); assert.fail('should throw'); } catch (err) {
    assert.deepEqual(err.details.fields, { email: 'This is required.', name: 'Enter your name', age: 'Enter a number.', bio: 'Keep this under 11 characters.', kind: 'Choose one of the listed options.' });
  }
});

test('the scheduler keeps running after the database was briefly unreachable', async () => {
  const down = { connect: async () => { throw new Error('connect ECONNREFUSED'); } };
  await assert.rejects(tick(down), /ECONNREFUSED/);
  await assert.rejects(tick(down), /ECONNREFUSED/, 'second tick still tries (it used to return early forever)');
});
