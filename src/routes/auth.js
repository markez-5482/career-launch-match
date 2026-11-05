import { Router } from 'express';
import { z } from 'zod';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { config } from '../config.js';
import { pool, tx } from '../db.js';
import { parse, httpError } from '../http.js';
import { hashPassword, verifyPassword, passwordProblem } from '../security/passwords.js';
import { newToken, hashToken } from '../security/tokens.js';
import { createSession, destroySession, requireUser } from '../middleware/auth.js';
import { queueEmail, renderEmail } from '../services/mailer.js';
import { deleteResumeFile } from '../services/resumes.js';
import { formatUsPhone, PHONE_MESSAGE } from '../lib/phone.js';

const email = z.string().trim().toLowerCase().email('Enter a valid email address').max(200);
// Limits that stop password guessing without blocking a whole campus that shares one Wi-Fi address
const MIN15 = 15 * 60 * 1000;
const ip = (req) => ipKeyGenerator(req.ip || '');
const emailOf = (req) => String(req.body?.email || '').trim().toLowerCase().slice(0, 200);
const limiter = (windowMs, limit, keyGenerator, extra = {}) => rateLimit({
  windowMs, limit: config.isTest ? 1000 : limit, keyGenerator, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { error: 'Too many attempts. Wait a few minutes and try again.' }, ...extra,
});
// Sign-in: 10 wrong passwords per account per address, 100 per address; correct sign-ins don't count
const loginPerAccount = limiter(MIN15, 10, (req) => `${ip(req)}|${emailOf(req)}`, { skipSuccessfulRequests: true });
const loginPerAddress = limiter(MIN15, 100, ip, { skipSuccessfulRequests: true });
const signupLimit = limiter(60 * 60 * 1000, 100, ip);
const forgotPerAccount = limiter(60 * 60 * 1000, 5, (req) => `${ip(req)}|${emailOf(req)}`);
const forgotPerAddress = limiter(MIN15, 30, ip);
const resetLimit = limiter(MIN15, 20, ip);
const accountLimit = limiter(MIN15, 10, (req) => `u:${req.user?.id || ip(req)}`);

async function sendVerification(db, user) {
  const token = newToken();
  await db.query("delete from auth_tokens where user_id = $1 and kind = 'verify_email' and used_at is null", [user.id]);
  await db.query(
    "insert into auth_tokens (user_id, kind, token_hash, expires_at) values ($1, 'verify_email', $2, now() + interval '3 days')",
    [user.id, hashToken(token)]);
  const { text, html } = renderEmail({
    heading: 'Confirm your email',
    paragraphs: [`Hi ${user.full_name.split(' ')[0] || 'there'}, welcome to Career Launch Match.`, 'Confirm your email so we can send you application reminders and deadline alerts.'],
    button: { label: 'Confirm my email', url: `${config.publicUrl}/verify-email?token=${token}` },
    footer: 'If you didn’t create this account, you can ignore this email.',
  });
  await queueEmail(db, { userId: user.id, to: user.email, subject: 'Confirm your Career Launch Match email', text, html });
}

export async function getMe(db, user) {
  if (!user) return { user: null };
  const out = { user: { id: user.id, email: user.email, role: user.role, fullName: user.fullName, emailVerified: user.emailVerified } };
  const { rows: [{ unread }] } = await db.query('select count(*)::int as unread from notifications where user_id = $1 and read_at is null', [user.id]);
  out.unreadNotifications = unread;
  if (user.role === 'student') {
    const { rows: [p] } = await db.query(
      `select p.zip, p.major, p.school, p.grad_year, p.tour_done_at, p.checklist_hidden_at,
              (select count(*)::int from student_skills where user_id = $1) as skills,
              (select count(*)::int from resumes where user_id = $1) as resumes
         from student_profiles p where p.user_id = $1`, [user.id]);
    out.profile = p ? {
      zip: p.zip, major: p.major, school: p.school, gradYear: p.grad_year, skills: p.skills, resumes: p.resumes,
      tourDone: !!p.tour_done_at, checklistHidden: !!p.checklist_hidden_at,
    } : null;
    const { rows: [c] } = await db.query(
      `select (select count(*)::int from saved_jobs where user_id = $1) as saved,
              (select count(*)::int from applications where user_id = $1) as applications`, [user.id]);
    out.counts = c;
  }
  if (user.role === 'employer') {
    const { rows: [co] } = await db.query(
      `select c.id, c.name, c.status from companies c join company_members m on m.company_id = c.id where m.user_id = $1 limit 1`, [user.id]);
    out.company = co || null;
    if (co) {
      const { rows: [n] } = await db.query(
        `select count(*)::int as n from applications a join jobs j on j.id = a.job_id
          where j.company_id = $1 and a.via_platform and a.employer_status = 'new' and a.status <> 'withdrawn'`, [co.id]);
      out.newApplicants = n.n;
    }
  }
  return out;
}

export function authRoutes(db = pool) {
  const r = Router();

  r.get('/me', async (req, res) => res.json(await getMe(db, req.user)));

  r.post('/signup', signupLimit, async (req, res) => {
    const body = parse(z.object({
      role: z.enum(['student', 'employer']),
      fullName: z.string().trim().min(2, 'Enter your name').max(100),
      email,
      password: z.string().min(1, 'Choose a password').max(200),
      companyName: z.string().trim().max(150).optional(),
      companyWebsite: z.string().trim().max(300).optional(),
      // Students: where they live (for jobs nearby) and how employers can reach them
      zip: z.string().trim().max(10).optional(),
      phone: z.string().trim().max(30).optional(),
      acceptTerms: z.literal(true, { message: 'Please accept the terms to continue' }),
    }), req.body);
    // Check everything at once so the form can mark every field that needs fixing
    const fields = {};
    let phone = null;
    if (body.role === 'student') {
      phone = formatUsPhone(body.phone);
      if (!phone) fields.phone = PHONE_MESSAGE;
      if (!/^\d{5}$/.test(body.zip || '')) fields.zip = 'Enter your 5-digit ZIP code';
      else {
        const { rowCount } = await db.query('select 1 from zip_codes where zip = $1', [body.zip]);
        if (!rowCount) fields.zip = 'We don’t recognize that ZIP code';
      }
    }
    if (body.role === 'employer' && (!body.companyName || body.companyName.length < 2)) fields.companyName = 'Enter your company name';
    const problem = passwordProblem(body.password, { email: body.email, name: body.fullName });
    if (problem) fields.password = problem;
    if (Object.keys(fields).length) throw httpError(400, Object.values(fields)[0], { fields });
    const { rows: existing } = await db.query('select 1 from users where lower(email) = $1', [body.email]);
    if (existing.length) throw httpError(409, 'An account with that email already exists. Try signing in.', { fields: { email: 'Already registered' } });

    const hash = await hashPassword(body.password);
    const user = await tx(async (c) => {
      const { rows: [u] } = await c.query(
        'insert into users (email, password_hash, role, full_name) values ($1, $2, $3, $4) returning id, email, full_name, role',
        [body.email, hash, body.role, body.fullName]);
      await c.query('insert into notification_prefs (user_id) values ($1)', [u.id]);
      if (body.role === 'student') {
        await c.query('insert into student_profiles (user_id, zip, phone) values ($1, $2, $3)', [u.id, body.zip, phone]);
      } else {
        const { rows: dup } = await c.query('select id from companies where lower(name) = lower($1)', [body.companyName]);
        if (dup.length) throw httpError(409, 'That company already has an account. Ask its owner to invite you, or contact support.', { fields: { companyName: 'Already registered' } });
        let website = body.companyWebsite || null;
        if (website && !/^https?:\/\//i.test(website)) website = `https://${website}`;
        const { rows: [co] } = await c.query(
          'insert into companies (name, website, created_by) values ($1, $2, $3) returning id', [body.companyName, website, u.id]);
        await c.query("insert into company_members (company_id, user_id, role) values ($1, $2, 'owner')", [co.id, u.id]);
      }
      await sendVerification(c, u);
      return u;
    }, db);
    await createSession(res, req, user.id, db);
    res.status(201).json({ ok: true, role: user.role });
  });

  r.post('/login', loginPerAddress, loginPerAccount, async (req, res) => {
    const body = parse(z.object({ email, password: z.string().min(1, 'Enter your password').max(200) }), req.body);
    const { rows: [u] } = await db.query('select id, password_hash, is_active from users where lower(email) = $1', [body.email]);
    // Always run a hash check so response time doesn't reveal whether the email exists
    const valid = await verifyPassword(body.password, u?.password_hash || 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAA');
    if (!u || !valid) throw httpError(401, 'That email and password don’t match.');
    if (!u.is_active) throw httpError(403, 'This account is turned off. Contact support.');
    await createSession(res, req, u.id, db);
    res.json({ ok: true });
  });

  r.post('/logout', async (req, res) => {
    await destroySession(req, res, db);
    res.json({ ok: true });
  });

  r.post('/verify-email', async (req, res) => {
    const { token } = parse(z.object({ token: z.string().min(10).max(200) }), req.body);
    const { rows: [t] } = await db.query(
      "update auth_tokens set used_at = now() where token_hash = $1 and kind = 'verify_email' and used_at is null and expires_at > now() returning user_id",
      [hashToken(token)]);
    if (!t) throw httpError(400, 'That link is expired or already used. Sign in and request a new one.');
    await db.query('update users set email_verified_at = coalesce(email_verified_at, now()) where id = $1', [t.user_id]);
    res.json({ ok: true });
  });

  r.post('/resend-verification', requireUser(), accountLimit, async (req, res) => {
    if (req.user.emailVerified) return res.json({ ok: true, alreadyVerified: true });
    const { rows: [u] } = await db.query('select id, email, full_name from users where id = $1', [req.user.id]);
    await sendVerification(db, u);
    res.json({ ok: true });
  });

  r.post('/forgot-password', forgotPerAddress, forgotPerAccount, async (req, res) => {
    const body = parse(z.object({ email }), req.body);
    const { rows: [u] } = await db.query('select id, email, full_name from users where lower(email) = $1 and is_active', [body.email]);
    if (u) {
      const token = newToken();
      await db.query("update auth_tokens set used_at = now() where user_id = $1 and kind = 'reset_password' and used_at is null", [u.id]);
      await db.query("insert into auth_tokens (user_id, kind, token_hash, expires_at) values ($1, 'reset_password', $2, now() + interval '1 hour')", [u.id, hashToken(token)]);
      const { text, html } = renderEmail({
        heading: 'Reset your password',
        paragraphs: ['Someone asked to reset the password for this account. The link works for one hour.'],
        button: { label: 'Choose a new password', url: `${config.publicUrl}/reset-password?token=${token}` },
        footer: 'If you didn’t ask for this, ignore this email. Your password won’t change.',
      });
      await queueEmail(db, { userId: u.id, to: u.email, subject: 'Reset your Career Launch Match password', text, html });
    }
    res.json({ ok: true }); // same answer either way, so emails can't be discovered
  });

  r.post('/reset-password', resetLimit, async (req, res) => {
    const body = parse(z.object({ token: z.string().min(10).max(200), password: z.string().max(200) }), req.body);
    const { rows: [t] } = await db.query(
      `select t.id, u.id as user_id, u.email, u.full_name from auth_tokens t join users u on u.id = t.user_id
        where t.token_hash = $1 and t.kind = 'reset_password' and t.used_at is null and t.expires_at > now()`, [hashToken(body.token)]);
    if (!t) throw httpError(400, 'That reset link is expired or already used. Request a new one.');
    const problem = passwordProblem(body.password, { email: t.email, name: t.full_name });
    if (problem) throw httpError(400, problem, { fields: { password: problem } });
    const hash = await hashPassword(body.password);
    await tx(async (c) => {
      await c.query('update auth_tokens set used_at = now() where id = $1', [t.id]);
      await c.query('update users set password_hash = $2, email_verified_at = coalesce(email_verified_at, now()) where id = $1', [t.user_id, hash]);
      await c.query('delete from sessions where user_id = $1', [t.user_id]); // sign out everywhere
    }, db);
    res.json({ ok: true });
  });

  r.post('/change-password', requireUser(), accountLimit, async (req, res) => {
    const body = parse(z.object({ currentPassword: z.string().min(1).max(200), newPassword: z.string().max(200) }), req.body);
    const { rows: [u] } = await db.query('select password_hash from users where id = $1', [req.user.id]);
    if (!(await verifyPassword(body.currentPassword, u.password_hash))) throw httpError(400, 'Your current password is incorrect.', { fields: { currentPassword: 'Incorrect' } });
    const problem = passwordProblem(body.newPassword, { email: req.user.email, name: req.user.fullName });
    if (problem) throw httpError(400, problem, { fields: { newPassword: problem } });
    await db.query('update users set password_hash = $2 where id = $1', [req.user.id, await hashPassword(body.newPassword)]);
    await db.query('delete from sessions where user_id = $1 and id <> $2', [req.user.id, req.user.sessionId]);
    res.json({ ok: true });
  });

  r.delete('/account', requireUser(), accountLimit, async (req, res) => {
    const body = parse(z.object({ password: z.string().min(1, 'Enter your password to confirm').max(200) }), req.body);
    const { rows: [u] } = await db.query('select password_hash from users where id = $1', [req.user.id]);
    if (!(await verifyPassword(body.password, u.password_hash))) throw httpError(400, 'Password is incorrect.', { fields: { password: 'Incorrect' } });
    if (req.user.role === 'admin') {
      const { rows: [{ n }] } = await db.query("select count(*)::int as n from users where role = 'admin' and is_active");
      if (n <= 1) throw httpError(400, 'You are the only admin. Create another admin before deleting this account.');
    }
    const { rows: files } = await db.query('select storage_key from resumes where user_id = $1', [req.user.id]);
    await db.query('delete from users where id = $1', [req.user.id]);
    await Promise.all(files.map((f) => deleteResumeFile(f.storage_key, db)));
    res.clearCookie('clm_session', { path: '/' });
    res.json({ ok: true });
  });

  return r;
}
