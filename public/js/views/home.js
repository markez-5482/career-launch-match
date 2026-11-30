import { api, qs } from '../api.js';
import { session, refreshMe } from '../state.js';
import { frame, setTopbarTitle, updateCounts } from '../layout.js';
import { navigate } from '../router.js';
import { esc, icon, setTitle, emptyState, plural, fmtDate, daysUntil, toast, toastError, busy } from '../ui.js';
import { jobCard, bindJobActions } from '../components/jobs.js';
import { mountJoin } from '../components/join.js';
import { checklistHtml, bindChecklist, startWelcomeTour } from '../onboarding.js';
import { stagger, countUp } from '../reveal.js';

// Career fields for the scrolling strip under the hero (same names the job filter uses)
const FIELDS = ['Software & IT', 'Healthcare', 'Business & Finance', 'Engineering', 'Data & Analytics', 'Design & Creative',
  'Marketing & Communications', 'Science & Environment', 'Cybersecurity', 'Education & Community', 'Government & Public Service', 'Operations & Logistics'];

// "How it works" cards. The small pictures are drawings of the site, not real data.
const bars = [38, 52, 44, 70, 58, 84, 66, 92, 74];
const STEPS = [
  { color: 'var(--mint)', tab: 'Fill in one form', title: 'One form, about a minute',
    text: 'Your resume, name, email, phone and ZIP code. We read your skills straight from your resume, so you don’t type them twice.',
    mock: `<div class="mock-panel"><p class="mock-cap">Create your account</p>
      <div class="mock-file">${icon('file')}<span>resume.pdf</span>${icon('check')}</div>
      <div class="mock-input"><span>ZIP code</span><b>30303</b></div><div class="mock-input"><span>Skills found</span><b>8</b></div>
      <div class="mock-btn">Create my account</div></div>` },
  { color: 'var(--lilac)', tab: 'Follow your first steps', title: 'A checklist that checks itself off',
    text: 'A one-minute tour shows you where everything is. Each step has a button that takes you to the right page.',
    mock: `<div class="mock-panel"><p class="mock-cap">Your first steps <span>2 of 6</span></p><div class="mock-bar"><span style="width:33%"></span></div>
      <ul class="mock-checks"><li class="done">Create your account</li><li class="done">Add your resume</li><li class="next">Add your school and major</li><li>Save a job you like</li></ul></div>` },
  { color: '#FFD166', tab: 'Apply with help', title: 'Matches that explain themselves',
    text: 'Every job gets a match score from your skills, major and distance. Quick-apply with your saved resume, or get a checklist for the official site.',
    mock: `<div class="mock-panel mock-match"><div class="mock-ring"><span>86%</span></div><div><p class="mock-cap">Example match</p>
      <p class="mock-row">${icon('check')}Skills you have</p><p class="mock-row">${icon('check')}Fits your major</p><p class="mock-row">${icon('pin')}12 miles away</p></div></div>` },
  { color: 'var(--coral)', tab: 'Never miss a follow-up', title: 'Reminders, right on time',
    text: 'We remind you by email and in the app 7 days after you apply, and before saved jobs close. You choose the timing.',
    mock: `<div class="mock-panel"><div class="mock-toggle-row"><div><p class="mock-cap">Follow-up reminder</p><p class="mock-sub">7 days after you apply</p></div><span class="mock-toggle"></span></div>
      <div class="mock-chart">${bars.map((h, i) => `<span style="--h:${h}%;--d:${i}"></span>`).join('')}</div><p class="mock-sub">Applications sent, by week</p></div>` },
];

const lastZip = () => { try { return localStorage.getItem('clm.zip') || ''; } catch { return ''; } };

export async function landing() {
  setTitle('');
  const main = frame('public');
  main.innerHTML = `
  <div class="page view">
    <section class="hero hero-join" aria-labelledby="heroTitle">
      <div class="hero-art" aria-hidden="true">
        <div class="signal-rings">${[0, 1, 2, 3, 4].map((k) => `<span style="--k:${k}"></span>`).join('')}</div>
        <span class="shape shape-glow"></span><span class="shape shape-quarter"></span><span class="shape shape-square"></span>
        <span class="shape shape-dot"></span><span class="shape shape-bars"></span>
      </div>
      <div class="hero-copy">
        <p class="hero-kicker"><span class="kicker-dot"></span>Internships, co-ops and entry-level jobs</p>
        <h1 tabindex="-1" id="heroTitle">Launch your career with roles that <mark>fit you.</mark></h1>
        <p class="lead">Fill in one short form and we’ll match you with internships and entry-level jobs near you, all ones students can actually get.</p>
        <ol class="hero-how">
          <li><span class="hero-num">1</span><div><strong>Fill in the form</strong><span>Your resume, name, email, phone and ZIP code.</span></div></li>
          <li><span class="hero-num">2</span><div><strong>See your matches</strong><span>Jobs near you, ranked by how well they fit.</span></div></li>
          <li><span class="hero-num">3</span><div><strong>Follow your steps</strong><span>A short tour and a checklist show you exactly what to click.</span></div></li>
        </ol>
        <div class="hero-trust"><span>${icon('shield')}Only student-eligible jobs</span><span>${icon('bell')}Follow-up reminders</span><span>${icon('star')}Free for students</span></div>
      </div>
      <div class="join-wrap">
        <div class="float-card fc-1" aria-hidden="true" hidden><span class="fc-icon">${icon('briefcase')}</span><span><strong data-fc="openJobs">0</strong><span class="muted">open roles for students</span></span></div>
        <div class="float-card fc-2" aria-hidden="true" hidden><span class="fc-icon">${icon('sparkle')}</span><span><strong data-fc="newThisWeek">0</strong><span class="muted">new this week</span></span></div>
        <div class="float-card fc-3" aria-hidden="true"><span class="fc-icon">${icon('shield')}</span><span><b>Student-eligible only</b><br><span class="muted">Every job is checked</span></span></div>
        <div class="join-card" id="join" tabindex="-1"></div>
      </div>
    </section>
    <div class="field-ticker" aria-label="Career fields you can search">
      <p class="ticker-label">Search by field</p>
      <div class="ticker-window"><div class="ticker-track">${[0, 1].map((copy) => `<ul ${copy ? 'aria-hidden="true"' : ''}>${FIELDS.map((f) => `<li><a href="/jobs?category=${encodeURIComponent(f)}" ${copy ? 'tabindex="-1"' : ''}>${esc(f)}</a></li>`).join('')}</ul>`).join('')}</div></div>
    </div>

    <section class="home-section" aria-labelledby="h-numbers">
      <div class="center-head" data-reveal="scan"><h2 id="h-numbers">Built for people still earning their degree</h2>
        <p class="muted">Every listing is checked before you see it. No senior roles, no “5+ years required.”</p></div>
      <div class="bento" id="homeStats">
        <a class="bento-card is-ink" href="/jobs" data-reveal style="--i:0"><strong data-stat="openJobs">–</strong><span class="bento-label">open roles for students</span>
          <span class="bento-note">Internships, co-ops and entry-level jobs, updated every day.</span><span class="bento-word" aria-hidden="true">OPEN</span></a>
        <a class="bento-card" href="/jobs?type=internship" data-reveal style="--i:1"><strong data-stat="internships">–</strong><span class="bento-label">internships</span>
          <ul class="bento-list"><li>Near your ZIP code or remote</li><li>Co-ops and summer programs</li><li>Pay shown when employers list it</li></ul><span class="bento-word is-side" aria-hidden="true">INTERN</span></a>
        <a class="bento-card" href="/jobs?type=entry_level" data-reveal style="--i:2"><strong data-stat="entryLevel">–</strong><span class="bento-label">entry-level jobs</span>
          <ul class="bento-list"><li>New-grad and student programs</li><li>Federal student pathways</li><li>No years-of-experience walls</li></ul><span class="bento-word" aria-hidden="true">ENTRY</span></a>
        <a class="bento-card is-ink" href="/jobs?workplace=remote" data-reveal style="--i:3"><strong data-stat="remote">–</strong><span class="bento-label">remote roles</span>
          <span class="bento-note">Work from your dorm, your hometown or anywhere in the U.S.</span><span class="bento-word" aria-hidden="true">REMOTE</span></a>
      </div>
    </section>

    <section class="home-section" aria-labelledby="h-browse">
      <div class="section-head" data-reveal="scan"><div><h2 id="h-browse">Just looking?</h2><p>Search jobs near any ZIP code. You don’t need an account to browse.</p></div></div>
      <form class="hero-search browse-search" id="heroSearch" role="search" data-reveal>
        <label class="search-in">${icon('search')}<span class="sr-only">Role, skill or company</span><input name="q" placeholder="Role, skill or company" autocomplete="off"></label>
        <label class="search-in">${icon('pin')}<span class="sr-only">ZIP code</span><input name="zip" inputmode="numeric" maxlength="5" pattern="\\d{5}" placeholder="ZIP code" value="${esc(lastZip())}"></label>
        <button class="btn btn-primary btn-lg" type="submit">Find jobs</button>
      </form>
    </section>

    <section class="home-section" aria-labelledby="h-fresh">
      <div class="section-head" data-reveal="scan"><div><h2 id="h-fresh">Fresh opportunities</h2><p>New internships and entry-level roles, updated automatically every day.</p></div>
        <a class="btn btn-outline" href="/jobs">Browse all jobs</a></div>
      <div class="grid-3" id="freshJobs"></div>
    </section>

    <section class="stack-section" aria-labelledby="h-how">
      <div class="center-head" data-reveal="scan"><p class="hero-kicker"><span class="kicker-dot"></span>How it works</p>
        <h2 id="h-how">We walk you through it, one step at a time.</h2>
        <p>From “where do I start?” to “I got the offer.” Each step tells you exactly what to click.</p>
        <a class="btn btn-primary" href="/#join">Start step 1</a></div>
      <ol class="stack-cards">${STEPS.map((st, n) => `
        <li class="stack-card" data-reveal style="--n:${n};--c:${st.color}">
          <div class="stack-tab"><span class="stack-sq"></span><span>Step ${n + 1}</span><b>${st.tab}</b></div>
          <div class="stack-body">
            <div class="stack-copy"><h3>${st.title}</h3><p>${st.text}</p></div>
            <div class="stack-mock" aria-hidden="true">${st.mock}</div>
          </div>
        </li>`).join('')}
      </ol>
    </section>

    <section class="home-section employer-cta" aria-labelledby="h-emp" data-reveal>
      <div>
        <p class="eyebrow">For employers</p>
        <h2 id="h-emp">Reach students who are ready to start.</h2>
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
    for (const el of main.querySelectorAll('[data-stat]')) {
      el.dataset.n = s[el.dataset.stat] ?? 0;
      el.textContent = Number(el.dataset.n).toLocaleString(); // counts up when it scrolls into view
    }
    // Floating cards around the sign-up form show the same live numbers
    for (const el of main.querySelectorAll('[data-fc]')) {
      const n = s[el.dataset.fc];
      if (!n) continue; // nothing worth showing (e.g. no new jobs this week)
      el.closest('.float-card').hidden = false;
      countUp(el, n, 1200);
    }
    // Newest jobs near the last ZIP searched; if there are none nearby (or that ZIP isn't valid), the newest anywhere
    let r = lastZip() ? await api.get(`/jobs${qs({ sort: 'newest', pageSize: 6, zip: lastZip() })}`).catch(() => null) : null;
    if (!r?.jobs.length) r = await api.get(`/jobs${qs({ sort: 'newest', pageSize: 6 })}`);
    const box = main.querySelector('#freshJobs');
    box.innerHTML = r.jobs.length ? r.jobs.map((j) => jobCard(j, { compact: true })).join('') : emptyState({ iconName: 'briefcase', title: 'New listings are on the way', text: 'Check back soon.' });
    stagger(box, { every: 3 });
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
    <div class="page-head" data-reveal="scan"><div><p class="eyebrow">${new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</p><h1 tabindex="-1">${greet}${first ? `, ${esc(first)}` : ''}.</h1><p>Here’s what needs your attention today.</p></div>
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
  stagger(main.querySelector('#dashStats'), { every: 4 });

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
    const o = matches.origin;
    top.innerHTML = emptyState({
      iconName: 'pin', title: o ? 'No results found within this area' : 'No matches yet',
      text: o ? `No student-eligible jobs within ${o.radius} miles of ${esc(o.city)}, ${esc(o.state)} right now. Choose a longer distance on your profile, or look at remote jobs.` : 'Add your ZIP code to see jobs near you.',
      actions: `<a class="btn btn-primary" href="/profile">Update profile</a>${o && matches.remoteCount ? `<a class="btn btn-outline" href="/jobs?workplace=remote">See ${esc(plural(matches.remoteCount, 'remote job', 'remote jobs'))}</a>` : ''}`,
    });
  } else {
    if (!matches.jobs[0].match?.personalized) main.querySelector('#topSub').textContent = 'Add skills or upload a resume to personalize these.';
    top.innerHTML = matches.jobs.map((j) => jobCard(j)).join('');
    stagger(top, { every: 2 });
  }
  top.addEventListener('click', (e) => { const c = e.target.closest('[data-job]'); if (c && !e.target.closest('a,button')) navigate(`/jobs/${c.dataset.job}`); });
  bindJobActions(top, { getJob: (id) => api.get(`/jobs/${id}`) });
}
