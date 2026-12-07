// First-run help for students:
//  • "Your first steps" checklist on the home page (ticks itself off as they go)
//  • a welcome tour that points at each part of the site
//  • short "show me how" guides that open on the right page (/profile?guide=resume, /jobs?guide=save …)
import { api } from './api.js';
import { session, refreshMe } from './state.js';
import { esc, icon, busy, toast, toastError } from './ui.js';
import { navigate } from './router.js';
import { startGuide } from './components/guide.js';

const navItem = (href) => () => [...document.querySelectorAll(`[data-nav="${href}"]`)];

export function checklistSteps(me) {
  const p = me.profile || {};
  const c = me.counts || {};
  return [
    { key: 'account', title: 'Create your account', text: 'Done. Welcome aboard!', done: true },
    { key: 'resume', title: 'Add your resume', text: 'We read your skills from it, so your job matches get better.', done: (p.resumes || 0) > 0, action: { label: 'Add my resume', href: '/profile?guide=resume' } },
    { key: 'details', title: 'Add your school, major and graduation year', text: 'Employers look for these, and they sharpen your matches.', done: !!(p.school && p.major && p.gradYear), action: { label: 'Add my details', href: '/profile?guide=details' } },
    { key: 'save', title: 'Save a job you like', text: 'Saved jobs are kept in one list, and we remind you before they close.', done: (c.saved || 0) > 0, action: { label: 'Find a job to save', href: '/jobs?guide=save' } },
    { key: 'apply', title: 'Apply to a job (or track one)', text: 'Every application goes into your tracker so you never lose track.', done: (c.applications || 0) > 0, action: { label: 'Show me how', href: '/jobs?guide=apply' } },
    { key: 'email', title: 'Confirm your email', text: `Click the link we sent to ${me.user.email} so reminders reach you.`, done: !!me.user.emailVerified, action: { label: 'Send the email again', run: 'resend' } },
  ];
}

export function checklistHtml(me) {
  const steps = checklistSteps(me);
  const done = steps.filter((s) => s.done).length;
  const nextKey = steps.find((s) => !s.done)?.key;
  const pct = Math.round((100 * done) / steps.length);
  const allDone = done === steps.length;
  return `<section class="card onboard" id="firstSteps" aria-labelledby="h-first">
    <div class="onboard-head">
      <div><p class="eyebrow">Start here</p><h2 id="h-first">${allDone ? 'You’re all set!' : 'Your first steps'}</h2>
        <p class="muted small">${allDone ? 'You finished every step. Keep applying, and we’ll remind you when to follow up.' : 'Do these in order. Click the green button and we’ll show you exactly what to do.'}</p></div>
      <div class="onboard-tools"><button type="button" class="btn btn-ghost btn-sm" data-onboard="tour">${icon('compass')}Take the tour</button><button type="button" class="btn btn-ghost btn-sm" data-onboard="hide">Hide</button></div>
    </div>
    <div class="onboard-progress"><div class="onboard-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${steps.length}" aria-valuenow="${done}" aria-label="Steps done"><span style="width:${pct}%"></span></div><strong class="small">${done} of ${steps.length} done</strong></div>
    <ol class="onboard-steps">
      ${steps.map((s, i) => `<li class="onboard-step${s.done ? ' is-done' : ''}${s.key === nextKey ? ' is-next' : ''}" data-step="${s.key}">
        <span class="num" aria-hidden="true">${s.done ? icon('check') : i + 1}</span>
        <div><h3>${esc(s.title)}${s.done ? '<span class="sr-only"> (done)</span>' : ''}</h3><p class="muted small">${esc(s.text)}</p></div>
        ${!s.done && s.action ? (s.action.href
    ? `<a class="btn ${s.key === nextKey ? 'btn-primary' : 'btn-outline'} btn-sm" href="${s.action.href}">${esc(s.action.label)}</a>`
    : `<button type="button" class="btn ${s.key === nextKey ? 'btn-primary' : 'btn-outline'} btn-sm" data-onboard="${s.action.run}">${esc(s.action.label)}</button>`) : ''}
      </li>`).join('')}
    </ol>
  </section>`;
}

export function bindChecklist(root, { onHide } = {}) {
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-onboard]');
    if (!b) return;
    const what = b.dataset.onboard;
    try {
      if (what === 'tour') startWelcomeTour();
      if (what === 'resend') { await busy(b, () => api.post('/auth/resend-verification')); toast(`Sent! Check ${session.me.user.email} (and your spam folder).`); }
      if (what === 'hide') {
        await api.post('/me/onboarding', { checklistHidden: true });
        if (session.me.profile) session.me.profile.checklistHidden = true;
        onHide?.();
        toast('Checklist hidden. Bring it back any time with “How this site works”.');
      }
    } catch (err) { toastError(err); }
  });
}

async function markTourDone() {
  try {
    await api.post('/me/onboarding', { tourDone: true });
    if (session.me?.profile) session.me.profile.tourDone = true;
  } catch { /* not important enough to bother the student */ }
}

/** The welcome tour: where everything is, in plain words. Runs once after sign-up and any time from "How this site works". */
export function startWelcomeTour() {
  const first = (session.me?.user?.fullName || '').split(' ')[0];
  startGuide([
    { title: `Welcome${first ? `, ${first}` : ''}!`, text: 'This quick tour shows you where everything is. It takes about a minute. You can stop any time.', nextLabel: 'Start the tour' },
    { target: '#firstSteps', title: 'Start here', text: 'This is your to-do list. Do the steps in order. Each one has a button that takes you to the right page, and it checks itself off when you finish.', optional: true },
    { target: '#topJobs', title: 'Your best matches', text: 'These jobs fit your skills and are close to your ZIP code. The percent shows how good a match each one is. Click a job to read it.' },
    { target: navItem('/jobs'), title: 'Find jobs', text: 'Click here any time to search all internships and entry-level jobs near you.' },
    { target: navItem('/profile'), title: 'Profile & resumes', text: 'Add your resume, school and major here. The more you add, the better your matches.' },
    { target: navItem('/saved'), title: 'Saved jobs', text: 'Click the bookmark on any job to keep it here for later.' },
    { target: navItem('/tracker'), title: 'Application tracker', text: 'Every job you apply to lands here. We remind you when it’s time to follow up.' },
    { target: '.topbar .bell', title: 'Notifications', text: 'Reminders and updates show up here. We email them to you too.', optional: true },
    { target: '.user-chip', title: 'Your account', text: 'Click your name to change email settings or your password, or to sign out.', optional: true },
    // Finish on the exact step to do next, with a button that starts it, so nobody has to figure out where to start
    { target: '#firstSteps .onboard-step.is-next', wait: 800, title: 'You’re ready!',
      text: 'Explore your matches, and we’ll remind you when it’s time to follow up.',
      load: () => {
        const next = session.me?.user ? checklistSteps(session.me).find((s) => !s.done) : null;
        const go = next && stepAction(next);
        if (!go) return {};
        return {
          text: `Start with this highlighted step: ${next.title.toLowerCase()}. We’ll show you exactly what to click.`,
          actions: [{ label: 'Got it' }, { label: go.label, primary: true, run: go.run }],
        };
      } },
  ], {
    name: 'Welcome tour', doneLabel: 'Got it', skipLabel: 'Skip tour',
    onDone: (completed, action) => {
      markTourDone();
      if (action?.run) return action.run();
      document.querySelector('#firstSteps .onboard-step.is-next .btn')?.focus({ preventScroll: true });
    },
  });
}

// Short guides that open on the page where the work happens.
// Each one ends on a card that offers the next step right there, so nobody has to go back to the home page
// to keep going. After saving a job, that means applying to the same job.
const GUIDE_PAGE = { resume: '/profile', details: '/profile', save: '/jobs', apply: '/jobs' };
const APPLY_BUTTON = '.jd [data-quick-apply], .jd [data-apply-external]';
const visible = (sel) => [...document.querySelectorAll(sel)].some((el) => el.getClientRects().length > 0);

/** Open a guide: right here if we're already on its page, otherwise go to the page and it opens there. */
function openGuide(href) {
  const url = new URL(href, location.origin);
  const name = url.searchParams.get('guide');
  if (name && url.pathname === location.pathname && GUIDE_PAGE[name] === url.pathname) startPageGuide(name);
  else navigate(url.pathname + url.search);
}

async function resendEmail() {
  try {
    await api.post('/auth/resend-verification');
    toast(`Sent! Check ${session.me.user.email} (and your spam folder).`);
  } catch (err) { toastError(err); }
}

/** The button that starts a checklist step, as { label, run }. */
function stepAction(step) {
  if (step.key === 'apply' && visible(APPLY_BUTTON)) return { label: 'Apply to this job', run: () => startPageGuide('apply', { startAt: 1 }) };
  if (step.action?.href) return { label: step.action.label, run: () => openGuide(step.action.href) };
  if (step.action?.run === 'resend') return { label: 'Email me the link again', run: resendEmail };
  return null;
}

/** What to offer when a guide ends: the step that naturally comes next, else the next one not done yet. */
function nextStep(steps, key) {
  const i = steps.findIndex((s) => s.key === key);
  const after = steps.slice(i + 1);
  if (key === 'save') { // they just saved a job, so applying to it comes next, even if they've applied to another one before
    const apply = steps.find((s) => s.key === 'apply');
    if (apply && visible(APPLY_BUTTON)) return apply;
  }
  return after.find((s) => !s.done) || steps.slice(0, Math.max(0, i)).find((s) => !s.done) || null;
}

function takeApplyAfterResume() {
  try {
    const v = JSON.parse(sessionStorage.getItem('clm.applyAfterResume') || 'null');
    sessionStorage.removeItem('clm.applyAfterResume');
    return v && /^\/jobs\/\d+\?apply=1$/.test(v.href) ? v : null;
  } catch { return null; }
}

function finishCard(key) {
  return {
    title: 'Nice work!',
    text: 'This step is done.',
    back: false,
    load: async () => {
      await refreshMe();
      if (!session.me?.user) return {};
      const steps = checklistSteps(session.me);
      const here = steps.find((s) => s.key === key);
      const waiting = key === 'resume' && here?.done ? takeApplyAfterResume() : null;
      if (waiting) { // they came here from Quick apply: take them back to finish that application
        return {
          text: `You finished “${here.title}.” Now you can finish applying to ${waiting.title}.`,
          actions: [{ label: 'Back to my steps' }, { label: 'Finish applying', primary: true, run: () => navigate(waiting.href) }],
        };
      }
      const next = nextStep(steps, key);
      const go = next && stepAction(next);
      const doneText = here?.done ? `You finished “${here.title}.”` : 'That’s how it works. This step checks itself off once you finish it.';
      if (!go) {
        return {
          title: here?.done ? 'Nice work!' : 'That’s how it works',
          text: `${doneText} ${steps.every((s) => s.done) ? 'You finished every step. Keep applying, and we’ll remind you when to follow up.' : ''}`.trim(),
          actions: [{ label: 'Back to my steps', primary: true }],
        };
      }
      const nextText = key === 'save' && next.key === 'apply' && go.label === 'Apply to this job'
        ? 'Ready to apply? We’ll walk you through applying to the job you just saved.'
        : next.key === 'email' ? `${steps.filter((s) => !s.done).length === 1 ? 'Last step' : 'Next up'}: confirm your email. Click the link we sent to ${session.me.user.email}.`
          : `Next up: ${next.title.toLowerCase()}.`;
      return {
        title: here?.done ? 'Nice work!' : 'That’s how it works',
        text: `${doneText} ${nextText}`,
        actions: [{ label: 'Back to my steps' }, { label: go.label, primary: true, run: go.run }],
      };
    },
  };
}

export const PAGE_GUIDES = {
  resume: [
    { target: '#drop', title: 'Upload your resume', text: 'Click this box and pick your resume file (PDF or Word). You can also drag the file onto the box.', do: 'Click the highlighted box', advanceWhen: '#foundForm, #found .banner-success' },
    { target: '#foundForm button[type=submit]', title: 'Add the skills we found', text: 'We read these skills from your resume. Click this button to add them to your profile.', do: 'Click “Add” to save the skills', advanceWhen: '#found .banner-success', optional: true, wait: 2500 },
    { target: '#resumeList', title: 'Your resume is saved', text: 'It’s listed here. You can keep up to 10 versions, and your default one is used when you apply.' },
    finishCard('resume'),
  ],
  details: [
    { target: '[name=school]', title: 'Type your school', text: 'Type the name of your college or university.' },
    { target: '[name=major]', title: 'Type your major', text: 'For example: Computer Science, Nursing or Marketing.' },
    { target: '[name=gradYear]', title: 'Pick your graduation year', text: 'Choose the year you expect to graduate.' },
    { target: '#profileForm button[type=submit]', title: 'Save', text: 'Click Save. Your job matches update right away.', do: 'Click the highlighted button', advanceWhen: '#savedNote:not(:empty)' },
    finishCard('details'),
  ],
  save: [
    { target: '#jobList .job-card', title: 'Pick a job', text: 'These are jobs near you. Click any job to read about it.', do: 'Click the highlighted job', advanceOnClick: true },
    { target: '.jd [data-save]', title: 'Save it', text: 'Click Save. The job goes into your Saved jobs list so you can come back to it.', do: 'Click Save', advanceWhen: '.jd [data-save][aria-pressed="true"]' },
    { target: navItem('/saved'), title: 'Find it later', text: 'Your saved jobs are always here. We remind you before they close.' },
    finishCard('save'),
  ],
  apply: [
    { target: '#jobList .job-card', title: 'Pick a job', text: 'Click a job you’d like to apply to.', do: 'Click the highlighted job', advanceOnClick: true },
    { target: APPLY_BUTTON, title: 'Apply', text: 'Click Apply. “Quick apply” sends your saved resume in one click. For other jobs we open the official site and give you a short checklist.', do: 'Click the highlighted button', advanceWhen: '.jd a[href^="/tracker?app="]' },
    { target: '.jd [data-track]', title: 'Applied somewhere else?', text: 'Click Track to add a job to your tracker without applying here.', optional: true },
    { target: navItem('/tracker'), title: 'Your tracker', text: 'Every application shows up here. We remind you when it’s time to follow up.' },
    finishCard('apply'),
  ],
};

export function startPageGuide(name, { startAt = 0 } = {}) {
  const steps = PAGE_GUIDES[name];
  if (!steps) return;
  startGuide(steps, {
    name: 'Show me how',
    skipLabel: 'Stop',
    doneLabel: 'Back to my steps',
    startAt,
    onDone: async (completed, action) => {
      if (action?.run) return action.run();
      if (completed) { await refreshMe(); navigate('/'); }
    },
  });
}

/** Called after every page loads: opens a guide when the address asks for one (?guide=…). */
export function runGuideFromAddress(ctx) {
  const name = ctx.query.get('guide');
  if (!name || session.me?.user?.role !== 'student') return;
  const q = new URLSearchParams(location.search);
  q.delete('guide');
  history.replaceState({}, '', location.pathname + (q.toString() ? `?${q}` : '')); // a refresh shouldn't restart it
  startPageGuide(name);
}
