// The "join" card students see first: one form for resume, name, email, phone, ZIP code and password,
// with a sign-in form one click away at the bottom for people who already have an account.
// Used on the home page (first thing visitors see) and on /signup.
import { api } from '../api.js';
import { refreshMe } from '../state.js';
import { resetFrame } from '../layout.js';
import { navigate } from '../router.js';
import { esc, icon, formData, showErrors, clearErrors, busy, toast } from '../ui.js';

const MAX_RESUME = 5 * 1024 * 1024;
const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const savedZip = () => { try { return localStorage.getItem('clm.zip') || ''; } catch { return ''; } };
export const formatPhone = (v) => {
  let d = String(v || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1);
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : v;
};

export function safeNext(n) { return n && n.startsWith('/') && !n.startsWith('//') ? n : null; }

export async function afterAuth(next) {
  const me = await refreshMe();
  resetFrame();
  const home = me.user?.role === 'student' ? '/' : `/${me.user?.role}`;
  navigate(safeNext(next) || home, { replace: true });
}

function signupHtml({ showHead, inlineSignin, next, employerLink }) {
  const signinLink = inlineSignin
    ? '<button type="button" class="link-btn" data-join-mode="signin">Sign in</button>'
    : `<a href="/login${next ? `?next=${encodeURIComponent(next)}` : ''}">Sign in</a>`;
  return `
    ${showHead ? `<div class="join-head"><h2 id="joinTitle">Create your free student account</h2>
      <p class="muted small">One form, about a minute. Your resume and ZIP code let us match you with jobs right away.</p></div>` : ''}
    <form class="form join-form" novalidate ${showHead ? 'aria-labelledby="joinTitle"' : 'aria-label="Create your student account"'}>
      <div class="field">
        <span>1. Your resume <span class="hint">(PDF or Word)</span></span>
        <label class="dropzone dropzone-sm" id="signupDrop">
          ${icon('upload')}<strong>Upload your resume</strong><span class="muted small">Click to choose, or drag the file here · up to 5 MB</span>
          <input type="file" id="signupResume" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" class="sr-only">
        </label>
        <div class="file-pick" id="filePick" hidden></div>
        <span class="hint">We read your skills from it. No resume yet? Leave this empty and add one later.</span>
      </div>
      <label class="field"><span>2. Full name</span><input name="fullName" autocomplete="name" required maxlength="100" placeholder="First and last name"></label>
      <label class="field"><span>3. Email</span><input name="email" type="email" autocomplete="email" required placeholder="you@example.com"><span class="hint">Any email works. You don’t need a .edu address.</span></label>
      <div class="form-grid">
        <label class="field"><span>4. Phone number</span><input name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="30" placeholder="(555) 867-5309"><span class="hint">Only shared with employers you apply to.</span></label>
        <label class="field"><span>5. ZIP code</span><input name="zip" inputmode="numeric" autocomplete="postal-code" maxlength="5" placeholder="e.g. 30303" value="${esc(savedZip())}"><span class="hint" id="signupZipHint">We show jobs near you.</span></label>
      </div>
      <label class="field"><span>6. Create a password</span><input name="password" type="password" autocomplete="new-password" minlength="10" required><span class="hint">At least 10 characters. A short phrase works well.</span></label>
      <label class="check"><input type="checkbox" name="acceptTerms"><span>I agree to the <a href="/terms" target="_blank">Terms</a> and <a href="/privacy" target="_blank">Privacy Policy</a>.</span></label>
      <p class="form-error" hidden></p>
      <button class="btn btn-primary btn-lg btn-block" type="submit">Create my account</button>
    </form>
    <div class="join-alt"><span>Already have an account?</span> ${signinLink}</div>
    ${employerLink ? '<p class="join-emp small muted">Hiring? <a href="/signup?role=employer">Create an employer account</a></p>' : ''}`;
}

function signinHtml() {
  return `
    <div class="join-head"><h2 id="joinTitle">Welcome back</h2><p class="muted small">Sign in to see your matches, tracker and reminders.</p></div>
    <form class="form join-form" novalidate aria-labelledby="joinTitle">
      <label class="field"><span>Email</span><input name="email" type="email" autocomplete="email" required></label>
      <label class="field"><span>Password</span><input name="password" type="password" autocomplete="current-password" required></label>
      <p class="form-error" hidden></p>
      <button class="btn btn-primary btn-lg btn-block" type="submit">Sign in</button>
      <a href="/forgot-password" class="small">Forgot password?</a>
    </form>
    <div class="join-alt"><span>New here?</span> <button type="button" class="link-btn" data-join-mode="signup">Create your free account</button></div>`;
}

function bindSignin(host, { next }) {
  const form = host.querySelector('form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(form);
    try {
      await busy(form.querySelector('[type=submit]'), () => api.post('/auth/login', formData(form)), 'Signing in…');
      await afterAuth(next);
    } catch (err) { showErrors(form, err); }
  });
}

function bindSignup(host, { next }) {
  const form = host.querySelector('form');
  const submitBtn = form.querySelector('[type=submit]');
  const drop = form.querySelector('#signupDrop');
  const pick = form.querySelector('#filePick');
  let resumeFile = null;

  const setSubmitLabel = () => { submitBtn.textContent = resumeFile ? 'Create my account and read my resume' : 'Create my account'; };
  // Resume: choose, check and show it. It's uploaded right after the account is created.
  const showFile = () => {
    drop.hidden = !!resumeFile;
    pick.hidden = !resumeFile;
    pick.innerHTML = resumeFile ? `${icon('check')}<span class="file-pick-name"><strong>${esc(resumeFile.name)}</strong><span class="muted small">${fmtSize(resumeFile.size)} · ready to upload</span></span>
      <button type="button" class="btn btn-ghost btn-sm" data-file-remove>Remove</button>` : '';
    setSubmitLabel();
  };
  const chooseFile = (file) => {
    if (!file) return;
    if (!/\.(pdf|docx)$/i.test(file.name)) return showErrors(form, { message: 'Your resume needs to be a PDF or a Word (.docx) file.' });
    if (file.size > MAX_RESUME) return showErrors(form, { message: `That file is ${fmtSize(file.size)}. The limit is 5 MB.` });
    clearErrors(form);
    resumeFile = file;
    showFile();
  };
  form.querySelector('#signupResume').addEventListener('change', (e) => chooseFile(e.target.files[0]));
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('drag'); }));
  drop.addEventListener('drop', (e) => chooseFile(e.dataTransfer.files[0]));
  pick.addEventListener('click', (e) => {
    if (e.target.closest('[data-file-remove]')) { resumeFile = null; form.querySelector('#signupResume').value = ''; showFile(); }
  });

  // ZIP: show the city as soon as 5 digits are typed. Phone: tidy it when they leave the box.
  const zipInput = form.querySelector('[name=zip]');
  const zipHint = form.querySelector('#signupZipHint');
  let zipSeq = 0;
  const lookupZip = async () => {
    const z = zipInput.value.trim();
    const seq = ++zipSeq;
    if (!/^\d{5}$/.test(z)) { zipHint.textContent = 'We show jobs near you.'; return; }
    let text;
    try { const r = await api.get(`/zip/${z}`); text = `${r.city}, ${r.state}`; } catch (err) { text = err.status === 404 ? 'We don’t recognize that ZIP code.' : 'We’ll check this ZIP code when you sign up.'; }
    if (seq === zipSeq) zipHint.textContent = text; // ignore answers for ZIP codes typed earlier
  };
  zipInput.addEventListener('input', () => { zipInput.value = zipInput.value.replace(/\D/g, '').slice(0, 5); if (zipInput.value.length === 5) lookupZip(); });
  if (zipInput.value) lookupZip();
  const phoneInput = form.querySelector('[name=phone]');
  phoneInput.addEventListener('blur', () => { phoneInput.value = formatPhone(phoneInput.value); });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(form);
    const d = formData(form);
    if (!d.acceptTerms) return showErrors(form, { message: 'Please accept the terms to continue.', fields: { acceptTerms: 'Required' } });
    const body = { role: 'student', fullName: d.fullName, email: d.email, phone: d.phone, zip: d.zip, password: d.password, acceptTerms: true };
    try {
      await busy(submitBtn, () => api.post('/auth/signup', body), 'Creating your account…');
    } catch (err) { return showErrors(form, err); }
    try { localStorage.setItem('clm.zip', d.zip); } catch { /* ignore */ }
    const first = d.fullName.trim().split(/\s+/)[0];
    if (!resumeFile) {
      toast(`Welcome, ${first}! Your first steps are on your home page.`);
      return afterAuth(next || '/');
    }
    // The account is ready: upload the resume and add the skills found in it
    try {
      const added = await busy(submitBtn, async () => {
        const fd = new FormData();
        fd.append('file', resumeFile);
        const up = await api.post('/me/resumes', fd);
        const skillIds = (up.suggestedSkills || []).map((x) => x.id);
        await api.post(`/me/resumes/${up.id}/apply`, { skillIds, fields: up.suggestedFields || {} });
        return skillIds.length;
      }, 'Reading your resume…');
      toast(added ? `Welcome, ${first}! We added ${added} skill${added === 1 ? '' : 's'} from your resume.` : `Welcome, ${first}! Your resume is saved.`);
      await afterAuth(next || '/');
    } catch (err) {
      toast(`Your account is ready, but the resume didn’t upload: ${err.message} You can add it on your profile.`, { error: true });
      await afterAuth('/profile?guide=resume');
    }
  });
}

/**
 * Put the join card into `box`.
 * @param opts.mode 'signup' (default) or 'signin'
 * @param opts.inlineSignin true: "Sign in" swaps this card to a sign-in form. false: it links to /login.
 * @param opts.showHead show the card's own heading (off when the page already has one)
 */
export function mountJoin(box, { next = null, mode = 'signup', inlineSignin = true, showHead = true, employerLink = true } = {}) {
  const host = document.createElement('div');
  host.className = 'join';
  box.replaceChildren(host);
  const render = (m) => {
    host.dataset.mode = m;
    if (m === 'signin') { host.innerHTML = signinHtml(); bindSignin(host, { next }); } else { host.innerHTML = signupHtml({ showHead, inlineSignin, next, employerLink }); bindSignup(host, { next }); }
  };
  host.addEventListener('click', (e) => {
    const t = e.target.closest('[data-join-mode]');
    if (!t) return;
    render(t.dataset.joinMode);
    host.querySelector('input[name=email], input[name=fullName]')?.focus();
  });
  render(mode);
  return { setMode: render };
}
