// Sign in, sign up, password reset and email confirmation pages.
import { api } from '../api.js';
import { refreshMe } from '../state.js';
import { frame } from '../layout.js';
import { navigate } from '../router.js';
import { esc, icon, setTitle, formData, showErrors, clearErrors, busy, toast } from '../ui.js';
import { mountJoin, afterAuth } from '../components/join.js';

function shell(html) {
  const main = frame('public');
  main.innerHTML = `<div class="auth-wrap"><div class="card auth-card view">${html}</div></div>`;
  main.querySelector('h1')?.focus({ preventScroll: true });
  return main;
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
      <div class="row" style="justify-content:space-between"><a href="/forgot-password" class="small">Forgot password?</a></div>
    </form>
    <div class="auth-alt">
      <div><strong>New to Career Launch Match?</strong><p class="muted small">Upload your resume, add your ZIP code and get matched with jobs near you in about a minute.</p></div>
      <a class="btn btn-outline btn-block" href="/signup${next ? `?next=${encodeURIComponent(next)}` : ''}">${icon('upload')}Create your free account</a>
    </div>`);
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
    <p class="muted" id="signupLead" style="margin-bottom:18px"></p>
    <div class="role-pick" role="group" aria-label="Account type">
      <button type="button" data-role="student"><strong>${icon('user')} I’m a student</strong><small>Find internships and entry-level jobs</small></button>
      <button type="button" data-role="employer"><strong>${icon('building')} I’m hiring</strong><small>Post jobs or connect your job feed</small></button>
    </div>
    <div id="roleBox" style="margin-top:18px"></div>`);
  const box = main.querySelector('#roleBox');
  const show = () => {
    main.querySelectorAll('[data-role]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.role === roleChoice)));
    main.querySelector('#signupLead').textContent = roleChoice === 'student'
      ? 'Add your resume and ZIP code, and we’ll show internships and entry-level jobs near you in about a minute.'
      : 'Post internships and entry-level roles, or connect your job feed.';
    if (roleChoice === 'student') mountJoin(box, { next, inlineSignin: false, showHead: false, employerLink: false });
    else employerForm(box, next);
  };
  main.querySelector('.role-pick').addEventListener('click', (e) => { const b = e.target.closest('[data-role]'); if (b && b.dataset.role !== roleChoice) { roleChoice = b.dataset.role; show(); } });
  show();
}

function employerForm(box, next) {
  box.innerHTML = `
    <form class="form" novalidate aria-label="Create your employer account">
      <label class="field"><span>Full name</span><input name="fullName" autocomplete="name" required maxlength="100"></label>
      <label class="field"><span>Work email</span><input name="email" type="email" autocomplete="email" required></label>
      <label class="field"><span>Company name</span><input name="companyName" autocomplete="organization" maxlength="150"></label>
      <label class="field"><span>Company website</span><input name="companyWebsite" placeholder="example.com" maxlength="300"><span class="hint">We review every company before its jobs go live.</span></label>
      <label class="field"><span>Password</span><input name="password" type="password" autocomplete="new-password" minlength="10" required><span class="hint">At least 10 characters. A short phrase works well.</span></label>
      <label class="check"><input type="checkbox" name="acceptTerms"><span>I agree to the <a href="/terms" target="_blank">Terms</a> and <a href="/privacy" target="_blank">Privacy Policy</a>.</span></label>
      <p class="form-error" hidden></p>
      <button class="btn btn-primary btn-lg btn-block" type="submit">Create employer account</button>
      <p class="small muted" style="text-align:center">Already have an account? <a href="/login">Sign in</a></p>
    </form>`;
  const form = box.querySelector('form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(form);
    const d = formData(form);
    if (!d.acceptTerms) return showErrors(form, { message: 'Please accept the terms to continue.', fields: { acceptTerms: 'Required' } });
    try {
      await busy(form.querySelector('[type=submit]'), () => api.post('/auth/signup', {
        role: 'employer', fullName: d.fullName, email: d.email, companyName: d.companyName, companyWebsite: d.companyWebsite, password: d.password, acceptTerms: true,
      }), 'Creating account…');
      toast('Account created. We’ll review your company shortly.');
      await afterAuth(next || '/employer');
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
