// About, employer landing, privacy, terms and "not found" pages.
import { session } from '../state.js';
import { frame } from '../layout.js';
import { icon, setTitle, emptyState } from '../ui.js';

function page(html) {
  const main = frame(session.me?.user ? 'public' : 'public');
  main.innerHTML = `<div class="page view">${html}</div>`;
  main.querySelector('h1')?.focus({ preventScroll: true });
  return main;
}

export function aboutPage() {
  setTitle('How it works');
  page(`<div class="page-head"><div><p class="eyebrow">How it works</p><h1 tabindex="-1">Built for students, from the first search to the offer</h1><p>Career Launch Match brings internships and entry-level jobs from public sources and employers into one place, and only shows roles you can realistically get.</p></div></div>
  <div class="grid-2" style="margin-top:8px">
    <section class="card"><h2 style="font-size:1.1rem;margin-bottom:8px">${icon('shield')} Only student-eligible jobs</h2><p class="muted">Every listing is checked before it appears. We skip senior titles, roles that need 3+ years of experience, high federal grade levels, and jobs that require an existing security clearance. Each job tells you why it qualifies.</p></section>
    <section class="card"><h2 style="font-size:1.1rem;margin-bottom:8px">${icon('pin')} Jobs near you</h2><p class="muted">Enter your ZIP code and choose how far you’ll travel: 100 miles unless you pick another distance, up to 500. You’ll only see jobs inside that distance, and remote jobs are one click away with the “Remote only” filter.</p></section>
    <section class="card"><h2 style="font-size:1.1rem;margin-bottom:8px">${icon('sparkle')} Match scores that explain themselves</h2><p class="muted">Scores add up your skills, career interests, job type, distance and major. Open any job to see exactly where the points came from, and which skills to build.</p></section>
    <section class="card"><h2 style="font-size:1.1rem;margin-bottom:8px">${icon('bell')} Reminders that keep you moving</h2><p class="muted">When you apply, we set a follow-up date. We email you when it arrives, and a few days before saved jobs close.</p></section>
  </div>
  <section class="card" style="margin-top:16px"><h2 style="font-size:1.1rem;margin-bottom:8px">Where jobs come from</h2><p class="muted">Federal internships and recent-graduate roles come from the official USAJOBS API. Other listings come from verified employers who post directly or connect their careers feed. Always apply through the official posting, and never pay to apply for a job.</p></section>
  <div class="row" style="margin-top:20px"><a class="btn btn-primary btn-lg" href="/signup">Create your free account</a><a class="btn btn-outline btn-lg" href="/jobs">Browse jobs</a></div>`);
}

export function employersPage() {
  setTitle('For employers');
  page(`<div class="page-head"><div><p class="eyebrow">For employers</p><h1 tabindex="-1">Hire interns and new grads who are ready to start</h1><p>Post roles for free, or connect the careers system you already use.</p></div><div class="page-actions"><a class="btn btn-primary btn-lg" href="/signup?role=employer">Create an employer account</a></div></div>
  <div class="grid-3" style="margin-top:8px">
    <section class="card"><h2 style="font-size:1.05rem;margin-bottom:8px">${icon('edit')} Post in minutes</h2><p class="muted">Write a listing, pick quick apply or your own application link, and you’re live once your company is approved.</p></section>
    <section class="card"><h2 style="font-size:1.05rem;margin-bottom:8px">${icon('plug')} Or connect your API</h2><p class="muted">Greenhouse and Lever boards connect with just your board name. Any JSON jobs API works too: map the fields once, test it, and we import on a schedule.</p></section>
    <section class="card"><h2 style="font-size:1.05rem;margin-bottom:8px">${icon('users')} Review applicants</h2><p class="muted">See each student’s school, major, skills, note and resume. Status updates notify the student automatically.</p></section>
  </div>
  <section class="card" style="margin-top:16px"><h2 style="font-size:1.05rem;margin-bottom:8px">What we list</h2><p class="muted">Internships, co-ops, apprenticeships and entry-level roles that need 0–2 years of experience. Listings for senior roles are automatically filtered out, even when they come through a connected feed.</p></section>`);
}

export function privacyPage() {
  setTitle('Privacy');
  page(`<article class="legal"><p class="eyebrow">Privacy Policy</p><h1 tabindex="-1">Privacy Policy</h1>
  <div class="banner banner-warn" style="margin:16px 0"><span class="banner-icon">${icon('info')}</span><p><strong>Template.</strong> This describes what the software does. Have it reviewed and add your organization’s name and contact details before launch.</p></div>
  <h2>What we collect</h2><ul><li>Account details: name, email and a securely hashed password. Students also give a phone number and ZIP code when they sign up.</li><li>Profile details you choose to add: school, major, graduation year, interests, skills, and LinkedIn or portfolio links.</li><li>Resumes you upload, and the text and skills we read from them.</li><li>Jobs you save and applications you track, including your notes and dates.</li><li>For employers: company details, job postings and connected feed settings. API keys are stored encrypted.</li></ul>
  <h2>How we use it</h2><ul><li>To show jobs near you and calculate match scores.</li><li>To send reminders and updates you can turn off on the Email settings page.</li><li>To share your application with an employer, but only when you apply to that employer through quick apply.</li></ul>
  <h2>What we don’t do</h2><ul><li>We don’t sell your information.</li><li>We don’t show your profile to employers unless you apply to them.</li></ul>
  <h2>Your choices</h2><p>You can edit your profile, delete resumes, change email settings, or permanently delete your account at any time from Account & security.</p>
  <h2>Cookies</h2><p>We use one essential cookie to keep you signed in. We don’t use advertising or tracking cookies.</p></article>`);
}

export function termsPage() {
  setTitle('Terms');
  page(`<article class="legal"><p class="eyebrow">Terms of Use</p><h1 tabindex="-1">Terms of Use</h1>
  <div class="banner banner-warn" style="margin:16px 0"><span class="banner-icon">${icon('info')}</span><p><strong>Template.</strong> Have these terms reviewed before launch.</p></div>
  <h2>Using Career Launch Match</h2><p>Use the site to find and track opportunities and to recruit students honestly. Don’t post false, misleading or discriminatory listings, and don’t charge applicants fees.</p>
  <h2>Job listings</h2><p>Listings come from employers and public sources such as USAJOBS. We check that roles appear open to students and recent graduates, but we don’t guarantee any listing, and we are not the employer. Always apply through the official posting. Federal listings come from USAJOBS; Career Launch Match is not operated or endorsed by the U.S. Office of Personnel Management.</p>
  <h2>Employers</h2><p>Employer accounts and connected feeds are reviewed and can be suspended. You are responsible for your listings and for how you handle applicant information.</p>
  <h2>Accounts</h2><p>Keep your password private. You can delete your account at any time.</p></article>`);
}

export function notFoundPage() {
  setTitle('Page not found');
  const main = frame(session.me?.user ? 'app' : 'public');
  main.innerHTML = `<div class="${session.me?.user ? '' : 'page '}view">${emptyState({ iconName: 'compass', level: 1, title: 'We couldn’t find that page', text: 'The link may be old, or the page may have moved.', actions: '<a class="btn btn-primary" href="/">Go home</a><a class="btn btn-outline" href="/jobs">Find jobs</a>' })}</div>`;
}
