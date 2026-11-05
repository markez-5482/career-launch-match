// Entry point: loads the session, registers every page, and starts the router.
import { refreshMe, session, role } from './state.js';
import { route, setNotFound, setBeforeRender, setAfterRender, startRouter, navigate } from './router.js';
import { runGuideFromAddress } from './onboarding.js';
import { installGlobalHandlers, updateCounts, resetFrame } from './layout.js';
import { toast, toastError } from './ui.js';
import { initReveal } from './reveal.js';
import { landing, studentHome } from './views/home.js';
import { jobSearch, jobPage } from './views/jobs.js';
import { login, signup, forgotPassword, resetPassword, verifyEmail } from './views/auth.js';
import { profilePage } from './views/profile.js';
import { savedPage, trackerPage } from './views/tracker.js';
import { notificationsPage, emailSettingsPage, accountPage } from './views/account.js';
import { employerHome, employerJobs, employerJobForm, employerApplicants, employerFeeds, employerCompany } from './views/employer.js';
import { adminOverview, adminConnections, adminConnectionNew, adminConnectionDetail, adminCompanies, adminJobs, adminOutbox } from './views/admin.js';
import { aboutPage, employersPage, privacyPage, termsPage, notFoundPage } from './views/info.js';

const any = { auth: true };
const student = { auth: true, roles: ['student'] };
const employer = { auth: true, roles: ['employer'] };
const admin = { auth: true, roles: ['admin'] };

route('/', (ctx) => {
  const r = role();
  if (r === 'student') return studentHome(ctx);
  if (r === 'employer') return navigate('/employer', { replace: true });
  if (r === 'admin') return navigate('/admin', { replace: true });
  return landing(ctx);
});
route('/jobs', jobSearch);
route('/jobs/:id', jobPage);
route('/login', login, { guestOnly: true });
route('/signup', signup, { guestOnly: true });
route('/forgot-password', forgotPassword);
route('/reset-password', resetPassword);
route('/verify-email', verifyEmail);
route('/about', aboutPage);
route('/employers', employersPage);
route('/privacy', privacyPage);
route('/terms', termsPage);

route('/profile', profilePage, student);
route('/saved', savedPage, student);
route('/tracker', trackerPage, student);
route('/notifications', notificationsPage, any);
route('/notifications/settings', emailSettingsPage, any);
route('/account', accountPage, any);

route('/employer', employerHome, employer);
route('/employer/jobs', employerJobs, employer);
route('/employer/jobs/new', employerJobForm, employer);
route('/employer/jobs/:id/edit', employerJobForm, employer);
route('/employer/applicants', employerApplicants, employer);
route('/employer/feeds', employerFeeds, employer);
route('/employer/company', employerCompany, employer);

route('/admin', adminOverview, admin);
route('/admin/connections', adminConnections, admin);
route('/admin/connections/new', adminConnectionNew, admin);
route('/admin/connections/:id', adminConnectionDetail, admin);
route('/admin/companies', adminCompanies, admin);
route('/admin/jobs', adminJobs, admin);
route('/admin/outbox', adminOutbox, admin);

setNotFound(notFoundPage);

let renders = 0;
setBeforeRender(async (ctx) => {
  // Refresh counts (bell, saved, tracker) occasionally as people move around
  if (renders++ % 4 === 0 && renders > 1) refreshMe().then(updateCounts);
  const u = session.me?.user;
  if (ctx.opts.guestOnly && u) { navigate(u.role === 'student' ? '/' : `/${u.role}`, { replace: true }); return false; }
  if (ctx.opts.auth && !u) { navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`, { replace: true }); return false; }
  if (ctx.opts.roles && !ctx.opts.roles.includes(u.role)) { navigate(u.role === 'student' ? '/' : `/${u.role}`, { replace: true }); return false; }
  window.scrollTo(0, 0);
  return true;
});

// "Show me how" guides open on the page they belong to (/jobs?guide=save …)
setAfterRender(runGuideFromAddress);

window.addEventListener('unhandledrejection', (e) => { toastError(e.reason); });

// The sign-in ran out while a page was open: refresh what we know and send them to sign in again, back to this page after
let signingOut = false;
window.addEventListener('clm:signed-out', async () => {
  if (signingOut || !session.me?.user) return;
  signingOut = true;
  const me = await refreshMe();
  if (!me.user) {
    resetFrame();
    toast('You were signed out. Sign in again to keep going.', { error: true });
    navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`, { replace: true });
  }
  signingOut = false;
});
window.addEventListener('offline', () => toast('You’re offline. Changes won’t save until you reconnect.', { error: true }));
window.addEventListener('online', () => toast('You’re back online.'));

(async () => {
  installGlobalHandlers();
  initReveal();
  await refreshMe();
  await startRouter();
})();
