import { api, qs } from '../api.js';
import { session, refreshMe } from '../state.js';
import { frame, setTopbarTitle, updateCounts } from '../layout.js';
import { navigate } from '../router.js';
import { esc, icon, setTitle, emptyState, plural, fmtDate, daysUntil, toast, toastError, busy } from '../ui.js';
import { jobCard, bindJobActions } from '../components/jobs.js';
import { mountJoin } from '../components/join.js';
import { checklistHtml, bindChecklist, startWelcomeTour } from '../onboarding.js';

const lastZip = () => { try { return localStorage.getItem('clm.zip') || ''; } catch { return ''; } };

export async function landing() {
  setTitle('');
  const main = frame('public');
  main.innerHTML = `
  <div class="page view">
    <section class="hero hero-join" aria-labelledby="heroTitle">
      <div class="hero-copy">
        <p class="eyebrow">Internships · Co-ops · Entry-level jobs</p>
        <h1 tabindex="-1" id="heroTitle">Launch your career with roles that fit you.</h1>
        <p class="lead">Fill in one short form and we’ll match you with internships and entry-level jobs near you, all ones students can actually get.</p>
        <ol class="hero-how">
          <li><span class="hero-num">1</span><div><strong>Fill in the form</strong><span>Your resume, name, email, phone and ZIP code.</span></div></li>
          <li><span class="hero-num">2</span><div><strong>See your matches</strong><span>Jobs near you, ranked by how well they fit.</span></div></li>
          <li><span class="hero-num">3</span><div><strong>Follow your steps</strong><span>A short tour and a checklist show you exactly what to click.</span></div></li>
        </ol>
        <div class="hero-trust"><span>${icon('shield')}Only student-eligible jobs</span><span>${icon('bell')}Follow-up reminders</span><span>${icon('star')}Free for students</span></div>
      </div>
      <div class="join-card" id="join" tabindex="-1"></div>
    </section>
    <div class="home-stats" id="homeStats">${['', '', '', ''].map(() => '<div class="stat-tile skeleton" style="height:76px"></div>').join('')}</div>

    <section class="home-section" aria-labelledby="h-browse">
      <div class="section-head"><div><h2 id="h-browse">Just looking?</h2><p>Search jobs near any ZIP code. You don’t need an account to browse.</p></div></div>
      <form class="hero-search browse-search" id="heroSearch" role="search">
        <label class="search-in">${icon('search')}<span class="sr-only">Role, skill or company</span><input name="q" placeholder="Role, skill or company" autocomplete="off"></label>
        <label class="search-in">${icon('pin')}<span class="sr-only">ZIP code</span><input name="zip" inputmode="numeric" maxlength="5" pattern="\\d{5}" placeholder="ZIP code" value="${esc(lastZip())}"></label>
        <button class="btn btn-primary btn-lg" type="submit">Find jobs</button>
      </form>
    </section>

    <section class="home-section" aria-labelledby="h-fresh">
      <div class="section-head"><div><h2 id="h-fresh">Fresh opportunities</h2><p>New internships and entry-level roles, updated automatically every day.</p></div>
        <a class="btn btn-outline" href="/jobs">Browse all jobs ${icon('arrow')}</a></div>
      <div class="grid-3" id="freshJobs"></div>
    </section>

    <section class="home-section" aria-labelledby="h-how">
      <h2 id="h-how">How Career Launch Match works</h2>
      <p class="muted">Four steps from “where do I start?” to “I got the offer.”</p>
      <div class="steps">
        <div class="step"><div class="step-icon">${icon('user')}</div><h3>Fill in one form</h3><p>Your resume, name, email, phone and ZIP code. We pull your skills out of your resume automatically.</p></div>
        <div class="step"><div class="step-icon">${icon('compass')}</div><h3>Follow your first steps</h3><p>A one-minute tour and a checklist show you exactly what to click, and jobs near you are matched with a score that explains itself.</p></div>
        <div class="step"><div class="step-icon">${icon('rocket')}</div><h3>Apply with help</h3><p>Quick-apply with your saved resume, or get a checklist before applying on the official site. Every application lands in your tracker.</p></div>
        <div class="step"><div class="step-icon">${icon('bell')}</div><h3>Never miss a follow-up</h3><p>We remind you by email and in the app when it’s time to follow up and before saved jobs close.</p></div>
      </div>
    </section>

    <section class="home-section employer-cta" aria-labelledby="h-emp">
      <div>
        <p class="eyebrow">For employers</p>
        <h2 id="h-emp" style="font-size:1.6rem">Reach students who are ready to start.</h2>
        <ul>
          <li>${icon('check')}<span>Post internships and entry-level roles in minutes, or connect your Greenhouse, Lever or custom jobs API.</span></li>
          <li>${icon('check')}<span>Receive applications with resumes, skills and school info in one place.</span></li>
          <li>${icon('check')}<span>Every company is reviewed, so students can trust what they see.</span></li>
        </ul>
        <div class="row" style="margin-top:18px"><a class="btn btn-primary" href="/signup?role=employer">Create an employer account</a><a class="btn btn-ghost" href="/employers">Learn more</a></div>
      </div>
      <div class="cta-art" aria-hidden="true">
        <div class="mini">${icon('plug')}<span><strong>API connected</strong><br><span class="muted">42 internships imported today</span></span></div>
        <div class="mini">${icon('users')}<span><strong>3 new applicants</strong><br><span class="muted">Lab Research Intern</span></span></div>
        <div class="mini">${icon('shield')}<span><strong>Verified company</strong><br><span class="muted">Approved by Career Launch Match</span></span></div>
      </div>
    </section>
  </div>`;
  mountJoin(main.querySelector('#join'), { inlineSignin: true });
  if (location.hash === '#join') {
    // "Get started" brings people straight to the form
    const join = main.querySelector('#join');
    join.scrollIntoView({ block: 'start' });
    join.querySelector('input[name=fullName]')?.focus({ preventScroll: true });
  } else {
    main.querySelector('h1').focus({ preventScroll: true });
  }

  main.querySelector('#heroSearch').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const zip = String(f.get('zip') || '').trim();
    if (zip && !/^\d{5}$/.test(zip)) return toast('Enter a 5-digit ZIP code', { error: true });
    try { if (zip) localStorage.setItem('clm.zip', zip); } catch { /* ignore */ }
    navigate(`/jobs${qs({ q: String(f.get('q') || '').trim(), zip })}`);
  });

  try {
    const s = await api.get('/stats');
    main.querySelector('#homeStats').innerHTML = `
      <a class="stat-tile" href="/jobs"><strong>${s.openJobs.toLocaleString()}</strong><span>open roles for students</span></a>
      <a class="stat-tile" href="/jobs?type=internship"><strong>${s.internships.toLocaleString()}</strong><span>internships</span></a>
      <a class="stat-tile" href="/jobs?type=entry_level"><strong>${s.entryLevel.toLocaleString()}</strong><span>entry-level jobs</span></a>
      <a class="stat-tile" href="/jobs?workplace=remote"><strong>${s.remote.toLocaleString()}</strong><span>remote roles</span></a>`;
    const r = await api.get(`/jobs${qs({ sort: 'newest', pageSize: 6, zip: lastZip(), radius: lastZip() ? 100 : '' })}`);
    const box = main.querySelector('#freshJobs');
    box.innerHTML = r.jobs.length ? r.jobs.map((j) => jobCard(j, { compact: true })).join('') : emptyState({ iconName: 'briefcase', title: 'New listings are on the way', text: 'Check back soon.' });
    box.addEventListener('click', (e) => { const c = e.target.closest('[data-job]'); if (c && !e.target.closest('a,button')) navigate(`/jobs/${c.dataset.job}`); });
  } catch (err) { toastError(err); }
}

export async function studentHome(ctx) {
  setTitle('Home');
  const main = frame('app');
  setTopbarTitle('Home');
  const askedForTour = ctx?.query.get('tour');
  if (askedForTour) {
    history.replaceState({}, '', '/');
    await api.post('/me/onboarding', { checklistHidden: false }).catch(() => {});
  }
  const me = await refreshMe(); // fresh counts so the checklist ticks off the right steps
  updateCounts();
  const showChecklist = !me.profile?.checklistHidden;
  const first = (me.user.fullName || '').split(' ')[0];
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  main.innerHTML = `<div class="view">
    <div class="page-head"><div><p class="eyebrow">${new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</p><h1 tabindex="-1">${greet}${first ? `, ${esc(first)}` : ''}.</h1><p>Here’s what needs your attention today.</p></div>
      <div class="page-actions"><button type="button" class="btn btn-outline" data-help>${icon('compass')}How this site works</button><a class="btn btn-primary" href="/jobs">${icon('search')}Find jobs</a></div></div>
    <div id="banners" class="stack"></div>
    <div id="onboardBox">${showChecklist ? checklistHtml(me) : ''}</div>
    <div class="stats" id="dashStats"></div>
    <section class="card" aria-labelledby="h-next"><div class="section-head"><div><h2 id="h-next">Next up</h2><p>Follow-ups and deadlines from your tracker and saved jobs.</p></div><a class="btn btn-outline btn-sm" href="/tracker">Open tracker</a></div><div id="nextUp" class="stack"></div></section>
    <section aria-labelledby="h-top"><div class="section-head"><div><h2 id="h-top">Top matches for you</h2><p id="topSub">Ranked by your skills, interests, location and major.</p></div><a class="btn btn-outline btn-sm" href="/jobs">See all matches</a></div>
      <div class="grid-2" id="topJobs"></div></section>
  </div>`;
  main.querySelector('h1').focus({ preventScroll: true });

  main.querySelector('[data-help]').addEventListener('click', () => startWelcomeTour());
  bindChecklist(main.querySelector('#onboardBox'), { onHide: () => { main.querySelector('#onboardBox').innerHTML = ''; } });
  if (askedForTour || !me.profile?.tourDone) startWelcomeTour();

  const banners = main.querySelector('#banners');
  if (!me.user.emailVerified && !showChecklist) {
    banners.insertAdjacentHTML('beforeend', `<div class="banner banner-warn"><span class="banner-icon">${icon('mail')}</span><p><strong>Confirm your email</strong> so reminders and deadline alerts can reach you at ${esc(me.user.email)}.</p><button type="button" class="btn btn-outline btn-sm" id="resend">Resend email</button></div>`);
    banners.querySelector('#resend').addEventListener('click', (e) => busy(e.currentTarget, () => api.post('/auth/resend-verification')).then(() => toast('Confirmation email sent.')).catch(toastError));
  }
  const [profile, apps, matches] = await Promise.all([api.get('/me/profile'), api.get('/me/applications'), api.get('/jobs?sort=match&pageSize=4')]).catch((err) => { toastError(err); return [null, [], { jobs: [] }]; });
  if (profile && profile.completeness.pct < 80 && !showChecklist) {
    const todo = profile.completeness.checks.filter((c) => !c.done).map((c) => c.label.toLowerCase());
    banners.insertAdjacentHTML('beforeend', `<div class="banner"><span class="banner-icon">${icon('sparkle')}</span><p><strong>Your profile is ${profile.completeness.pct}% complete.</strong> ${esc(todo.slice(0, 2).join(' and ').replace(/^./, (c) => c.toUpperCase()))} to sharpen your matches.</p><a class="btn btn-primary btn-sm" href="/profile">Finish profile</a></div>`);
  }
  const count = (s) => apps.filter((a) => a.status === s).length;
  main.querySelector('#dashStats').innerHTML = `
    <a class="stat-tile" href="/saved"><strong>${me.counts?.saved ?? 0}</strong><span>saved jobs</span></a>
    <a class="stat-tile" href="/tracker"><strong>${count('applied')}</strong><span>applications sent</span></a>
    <a class="stat-tile" href="/tracker"><strong>${count('interview')}</strong><span>interviews</span></a>
    <a class="stat-tile" href="/tracker"><strong>${count('offer')}</strong><span>offers</span></a>`;

  const items = [];
  for (const a of apps) {
    if (a.nextActionOn && !['offer', 'rejected', 'withdrawn'].includes(a.status)) {
      const n = daysUntil(new Date(`${a.nextActionOn}T12:00:00`));
      if (n <= 14) items.push({ n, html: `<a class="banner ${n < 0 ? 'banner-warn' : ''}" href="/tracker?app=${a.id}" style="text-decoration:none;color:inherit"><span class="banner-icon">${icon('calendar')}</span><p><strong>${esc(a.nextActionNote || 'Next step')}</strong>: ${esc(a.title)}${a.companyName ? ` at ${esc(a.companyName)}` : ''}<br><span class="muted small">${n < 0 ? `Overdue by ${plural(-n, 'day', 'days')}` : n === 0 ? 'Due today' : `In ${plural(n, 'day', 'days')}`} · ${fmtDate(a.nextActionOn)}</span></p>${icon('arrow')}</a>` });
    }
    if (a.status === 'interested' && a.jobClosesAt) {
      const n = daysUntil(new Date(a.jobClosesAt));
      if (n >= 0 && n <= 7) items.push({ n, html: `<a class="banner banner-warn" href="/jobs/${a.jobId}" style="text-decoration:none;color:inherit"><span class="banner-icon">${icon('clock')}</span><p><strong>${esc(a.title)} closes ${n === 0 ? 'today' : `in ${plural(n, 'day', 'days')}`}</strong><br><span class="muted small">You marked it Interested. Apply before ${fmtDate(a.jobClosesAt)}.</span></p>${icon('arrow')}</a>` });
    }
  }
  items.sort((a, b) => a.n - b.n);
  main.querySelector('#nextUp').innerHTML = items.length ? items.slice(0, 5).map((i) => i.html).join('')
    : `<p class="muted">Nothing due in the next two weeks. ${apps.length ? 'Nice work staying on top of things.' : 'Save or track a job to get reminders.'}</p>`;

  const top = main.querySelector('#topJobs');
  if (!matches.jobs.length) {
    top.innerHTML = emptyState({ iconName: 'pin', title: 'No matches near you yet', text: profile?.zip ? 'Try a wider search distance on your profile, or include remote jobs.' : 'Add your ZIP code to see jobs near you.', actions: '<a class="btn btn-primary" href="/profile">Update profile</a>' });
  } else {
    if (!matches.jobs[0].match?.personalized) main.querySelector('#topSub').textContent = 'Add skills or upload a resume to personalize these.';
    top.innerHTML = matches.jobs.map((j) => jobCard(j)).join('');
  }
  top.addEventListener('click', (e) => { const c = e.target.closest('[data-job]'); if (c && !e.target.closest('a,button')) navigate(`/jobs/${c.dataset.job}`); });
  bindJobActions(top, { getJob: (id) => api.get(`/jobs/${id}`) });
}
