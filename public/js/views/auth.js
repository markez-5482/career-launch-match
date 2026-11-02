// Sign in, sign up, password reset and email confirmation pages.
import { api } from '../api.js';
import { refreshMe } from '../state.js';
import { frame, resetFrame } from '../layout.js';
import { navigate } from '../router.js';
import { esc, icon, setTitle, formData, showErrors, clearErrors, busy, toast } from '../ui.js';

function safeNext(n) { return n && n.startsWith('/') && !n.startsWith('//') ? n : null; }

function shell(html) {
  const main = frame('public');
  main.innerHTML = `<div class="auth-wrap"><div class="card auth-card view">${html}</div></div>`;
  main.querySelector('h1')?.focus({ preventScroll: true });
  return main;
}

async function afterAuth(next) {
  const me = await refreshMe();
  resetFrame();
  const home = me.user?.role === 'student' ? '/' : `/${me.user?.role}`;
  navigate(safeNext(next) || home, { replace: true });
}

export function login(ctx) {
  setTitle('Sign in');
  const next = ctx.query.get('next');
  const main = shell(`
    <h1 tabindex="-1">Welcome back</h1>
    <p class="muted" style="margin-bottom:20px">Sign in to see your matches, tracker and reminders.</p>
    <form class="form" novalidate>
      <label class="field"><span>Email</span><input name="email" type="email" autocomplete="email" required></label>
      <label class="field"><span>Password</span><input name="password" type="password" autocomplete="current-password" required></label>
      <p class="form-error" hidden></p>
      <button class="btn btn-primary btn-lg btn-block" type="submit">Sign in</button>
      <div class="row" style="justify-content:space-between"><a href="/forgot-password" class="small">Forgot password?</a><span class="small muted">New here? <a href="/signup${next ? `?next=${encodeURIComponent(next)}` : ''}">Create an account</a></span></div>
    </form>`);
  const form = main.querySelector('form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(form);
    try {
      await busy(form.querySelector('[type=submit]'), () => api.post('/auth/login', formData(form)), 'Signing in…');
      await afterAuth(next);
    } catch (err) { showErrors(form, err); }
  });
}

export function signup(ctx) {
  setTitle('Create your account');
  const next = ctx.query.get('next');
  let roleChoice = ctx.query.get('role') === 'employer' ? 'employer' : 'student';
  const main = shell(`
    <h1 tabindex="-1">Create your free account</h1>
    <p class="muted" style="margin-bottom:18px">Takes about a minute.</p>
    <form class="form" novalidate>
      <div class="role-pick" role="group" aria-label="Account type">
        <button type="button" data-role="student" aria-pressed="${roleChoice === 'student'}"><strong>${icon('user')} I’m a student</strong><small>Find internships and entry-level jobs</small></button>
        <button type="button" data-role="employer" aria-pressed="${roleChoice === 'employer'}"><strong>${icon('building')} I’m hiring</strong><small>Post jobs or connect your job feed</small></button>
      </div>
      <label class="field"><span>Full name</span><input name="fullName" autocomplete="name" required maxlength="100"></label>
      <label class="field"><span>Email</span><input name="email" type="email" autocomplete="email" required><span class="hint" data-student-only>Any email works. You don’t need a .edu address.</span></label>
      <div data-employer-only class="form" style="gap:16px">
        <label class="field"><span>Company name</span><input name="companyName" autocomplete="organization" maxlength="150"></label>
        <label class="field"><span>Company website</span><input name="companyWebsite" placeholder="example.com" maxlength="300"><span class="hint">We review every company before its jobs go live.</span></label>
      </div>
      <label class="field"><span>Password</span><input name="password" type="password" autocomplete="new-password" minlength="10" required><span class="hint">At least 10 characters. A short phrase works well.</span></label>
      <label class="check"><input type="checkbox" name="acceptTerms"><span>I agree to the <a href="/terms" target="_blank">Terms</a> and <a href="/privacy" target="_blank">Privacy Policy</a>.</span></label>
      <p class="form-error" hidden></p>
      <button class="btn btn-primary btn-lg btn-block" type="submit">Create account</button>
      <p class="small muted" style="text-align:center">Already have an account? <a href="/login">Sign in</a></p>
    </form>`);
  const form = main.querySelector('form');
  const applyRole = () => {
    form.querySelectorAll('[data-role]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.role === roleChoice)));
    form.querySelector('[data-employer-only]').hidden = roleChoice !== 'employer';
    form.querySelector('[data-student-only]').hidden = roleChoice !== 'student';
  };
  applyRole();
  form.addEventListener('click', (e) => { const b = e.target.closest('[data-role]'); if (b) { roleChoice = b.dataset.role; applyRole(); } });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(form);
    const d = formData(form);
    if (!d.acceptTerms) return showErrors(form, { message: 'Please accept the terms to continue.', fields: { acceptTerms: 'Required' } });
    try {
      await busy(form.querySelector('[type=submit]'), () => api.post('/auth/signup', { ...d, role: roleChoice, acceptTerms: true }), 'Creating account…');
      toast(roleChoice === 'student' ? 'Welcome! Start by adding your ZIP code and resume.' : 'Account created. We’ll review your company shortly.');
      await afterAuth(next || (roleChoice === 'student' ? '/profile?welcome=1' : '/employer'));
    } catch (err) { showErrors(form, err); }
  });
}

export function forgotPassword() {
  setTitle('Reset your password');
  const main = shell(`
    <h1 tabindex="-1">Reset your password</h1>
    <p class="muted" style="margin-bottom:18px">Enter your email and we’ll send a link to choose a new password.</p>
    <form class="form" novalidate>
      <label class="field"><span>Email</span><input name="email" type="email" autocomplete="email" required></label>
      <p class="form-error" hidden></p>
      <button class="btn btn-primary btn-lg btn-block" type="submit">Send reset link</button>
      <p class="small" style="text-align:center"><a href="/login">Back to sign in</a></p>
    </form>`);
  const form = main.querySelector('form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await busy(form.querySelector('[type=submit]'), () => api.post('/auth/forgot-password', formData(form)), 'Sending…');
      form.outerHTML = `<div class="banner banner-success"><span class="banner-icon">${icon('mail')}</span><p>If that email has an account, a reset link is on its way. It works for one hour.</p></div>`;
    } catch (err) { showErrors(form, err); }
  });
}

export function resetPassword(ctx) {
  setTitle('Choose a new password');
  const token = ctx.query.get('token') || '';
  const main = shell(`
    <h1 tabindex="-1">Choose a new password</h1>
    <form class="form" novalidate style="margin-top:16px">
      <label class="field"><span>New password</span><input name="password" type="password" autocomplete="new-password" minlength="10" required><span class="hint">At least 10 characters.</span></label>
      <p class="form-error" hidden></p>
      <button class="btn btn-primary btn-lg btn-block" type="submit">Save password</button>
    </form>`);
  const form = main.querySelector('form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await busy(form.querySelector('[type=submit]'), () => api.post('/auth/reset-password', { token, password: formData(form).password }), 'Saving…');
      toast('Password updated. Sign in with your new password.');
      navigate('/login', { replace: true });
    } catch (err) { showErrors(form, err); }
  });
}

export async function verifyEmail(ctx) {
  setTitle('Confirm your email');
  const main = shell('<h1 tabindex="-1">Confirming your email…</h1>');
  try {
    await api.post('/auth/verify-email', { token: ctx.query.get('token') || '' });
    await refreshMe();
    main.querySelector('.auth-card').innerHTML = `<h1 tabindex="-1">Email confirmed ${icon('check')}</h1><p class="muted" style="margin:10px 0 18px">You’ll now get follow-up reminders and deadline alerts.</p><a class="btn btn-primary btn-block" href="/">Continue</a>`;
  } catch (err) {
    main.querySelector('.auth-card').innerHTML = `<h1 tabindex="-1">That link didn’t work</h1><p class="muted" style="margin:10px 0 18px">${esc(err.message)}</p><a class="btn btn-primary btn-block" href="/login">Sign in</a>`;
  }
}
