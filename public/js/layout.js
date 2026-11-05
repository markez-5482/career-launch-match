// Page frames: the public site (logged out) and the signed-in app (sidebar + top bar + mobile tabs).
import { $, $$, esc, icon, initials } from './ui.js';
import { withThemeReveal } from './reveal.js';
import { session, refreshMe } from './state.js';
import { api } from './api.js';
import { navigate } from './router.js';

const NAV = {
  student: [
    ['/', 'home', 'Home'], ['/jobs', 'compass', 'Find jobs'], ['/profile', 'user', 'Profile & resumes'],
    ['/saved', 'bookmark', 'Saved jobs', 'saved'], ['/tracker', 'list', 'Application tracker', 'applications'], ['/notifications', 'bell', 'Notifications', 'unread'],
  ],
  employer: [
    ['/employer', 'home', 'Dashboard'], ['/employer/jobs', 'briefcase', 'Job postings'], ['/employer/applicants', 'users', 'Applicants', 'newApplicants'],
    ['/employer/feeds', 'plug', 'Job feed (API)'], ['/employer/company', 'building', 'Company profile'], ['/notifications', 'bell', 'Notifications', 'unread'],
  ],
  admin: [
    ['/admin', 'chart', 'Overview'], ['/admin/connections', 'plug', 'API connections'], ['/admin/companies', 'building', 'Companies'],
    ['/admin/jobs', 'briefcase', 'Jobs'], ['/admin/outbox', 'mail', 'Email outbox'], ['/jobs', 'compass', 'Browse as visitor'], ['/notifications', 'bell', 'Notifications', 'unread'],
  ],
};
const MOBILE = {
  student: [['/', 'home', 'Home'], ['/jobs', 'compass', 'Jobs'], ['/saved', 'bookmark', 'Saved', 'saved'], ['/tracker', 'list', 'Tracker', 'applications'], ['/profile', 'user', 'Profile']],
  employer: [['/employer', 'home', 'Home'], ['/employer/jobs', 'briefcase', 'Jobs'], ['/employer/applicants', 'users', 'Applicants', 'newApplicants'], ['/employer/feeds', 'plug', 'Feed']],
  admin: [['/admin', 'chart', 'Overview'], ['/admin/connections', 'plug', 'APIs'], ['/admin/companies', 'building', 'Companies'], ['/admin/jobs', 'briefcase', 'Jobs']],
};

let mounted = null;

function counts() {
  const me = session.me || {};
  return { saved: me.counts?.saved || 0, applications: me.counts?.applications || 0, unread: me.unreadNotifications || 0, newApplicants: me.newApplicants || 0 };
}

function themeIsDark() {
  const t = document.documentElement.getAttribute('data-theme');
  return t ? t === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
}
function themeButton() {
  const dark = themeIsDark();
  return `<button type="button" class="icon-btn" data-theme-toggle aria-label="${dark ? 'Switch to light mode' : 'Switch to dark mode'}" title="${dark ? 'Light mode' : 'Dark mode'}">${icon(dark ? 'sun' : 'moon')}</button>`;
}
function toggleTheme(button) {
  const next = themeIsDark() ? 'light' : 'dark';
  withThemeReveal(button, () => {
    document.documentElement.setAttribute('data-theme', next);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', next === 'dark' ? '#120C1C' : '#E8E6EE');
    try { localStorage.setItem('clm.theme', next); } catch { /* ignore */ }
    $$('[data-theme-toggle]').forEach((b) => { b.outerHTML = themeButton(); });
  });
}

function publicShell() {
  const u = session.me?.user;
  return `
  <header class="site-nav"><div class="site-nav-inner">
    <a class="brand" href="/"><span class="brand-mark">CLM</span><span>Career Launch Match</span></a>
    <nav class="site-links" aria-label="Main">
      <a href="/jobs" data-nav="/jobs">Find jobs</a>
      <a href="/employers" data-nav="/employers">For employers</a>
      <a href="/about" data-nav="/about">How it works</a>
    </nav>
    <div class="site-actions">
      ${themeButton()}
      ${u ? `<a class="btn btn-primary" href="${u.role === 'student' ? '/' : `/${u.role}`}">Go to dashboard</a>`
    : `<a class="btn btn-ghost" href="/login">Sign in</a><a class="btn btn-primary" href="/#join">Get started</a>`}
    </div>
  </div></header>
  <main id="main" tabindex="-1"></main>
  <footer class="site-footer"><div class="site-footer-inner">
    <a class="brand" href="/"><span class="brand-mark">CLM</span><span>Career Launch Match</span></a>
    <nav class="footer-links" aria-label="Footer"><a href="/jobs">Find jobs</a><a href="/employers">For employers</a><a href="/about">How it works</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a></nav>
    <span>Listings come from employers and public sources like USAJOBS. Always apply through the official posting.</span>
  </div></footer>`;
}

function navLinks(list, c) {
  return list.map(([href, ic, label, key]) => {
    const n = key ? c[key] : 0;
    return `<a href="${href}" data-nav="${href}">${icon(ic)}<span>${label}</span>${key ? `<span class="nav-count${key === 'unread' || key === 'newApplicants' ? ' hot' : ''}" data-count="${key}" ${n ? '' : 'hidden'}>${n}</span>` : ''}</a>`;
  }).join('');
}

function appShell(r) {
  const u = session.me.user;
  const c = counts();
  const company = session.me.company;
  return `
  <div class="app">
    <aside class="sidebar">
      <a class="brand" href="${r === 'student' ? '/' : `/${r}`}"><span class="brand-mark">CLM</span><span>Career Launch Match</span></a>
      <nav class="side-nav" aria-label="Main">${navLinks(NAV[r], c)}</nav>
      <div class="side-card">
        ${r === 'employer' && company ? `<p class="eyebrow">Your company</p><strong>${esc(company.name)}</strong><p class="muted small" style="margin-top:4px">${company.status === 'approved' ? 'Approved, listings are live' : company.status === 'pending' ? 'Waiting for approval' : esc(company.status)}</p>`
    : r === 'admin' ? '<p class="eyebrow">Admin</p><strong>Site management</strong><p class="muted small" style="margin-top:4px">Connections, approvals and email.</p>'
      : '<p class="eyebrow">Tip</p><strong>Upload your resume</strong><p class="muted small" style="margin-top:4px">We’ll read your skills and sharpen every match score.</p>'}
      </div>
    </aside>
    <div class="main-col">
      <header class="topbar">
        <a class="brand mobile-brand" href="${r === 'student' ? '/' : `/${r}`}"><span class="brand-mark">CLM</span></a>
        <div class="topbar-title" id="topbarTitle"></div>
        <div class="topbar-actions">
          <a class="icon-btn bell" href="/notifications" aria-label="Notifications">${icon('bell')}<span class="dot" data-count="unread" ${c.unread ? '' : 'hidden'}>${c.unread}</span></a>
          ${themeButton()}
          <div class="menu">
            <button type="button" class="user-chip" data-menu aria-haspopup="true" aria-expanded="false">
              <span class="user-text"><strong>${esc(u.fullName.split(' ')[0] || 'Account')}</strong><small>${esc(r)}</small></span>
              <span class="avatar">${esc(initials(u.fullName, 'ME'))}</span>
            </button>
            <div class="menu-panel" hidden>
              <div class="muted small" style="padding:8px 10px">${esc(u.email)}</div><hr>
              ${r === 'student' ? `<a href="/profile">${icon('user')}Profile & resumes</a><a href="/?tour=1">${icon('compass')}How this site works</a>` : ''}
              <a href="/account">${icon('shield')}Account & security</a>
              <a href="/notifications/settings">${icon('bell')}Email settings</a>
              <hr><button type="button" data-logout>${icon('logout')}Sign out</button>
            </div>
          </div>
        </div>
      </header>
      <main id="main" tabindex="-1"></main>
    </div>
  </div>
  <nav class="bottom-nav" aria-label="Main">${MOBILE[r].map(([href, ic, label, key]) => `<a href="${href}" data-nav="${href}">${icon(ic)}${label}${key ? `<b class="badge" data-count="${key}" ${c[key] ? '' : 'hidden'}>${c[key]}</b>` : ''}</a>`).join('')}</nav>`;
}

/** Make sure the right frame is on screen; returns the <main> element to render into. */
export function frame(kind) {
  const r = session.me?.user?.role;
  const key = kind === 'app' && r ? `app:${r}:${session.me.user.id}` : 'public';
  const app = $('#app');
  if (mounted !== key) {
    app.innerHTML = key === 'public' ? publicShell() : appShell(r);
    mounted = key;
  }
  // Swap in a fresh <main> on every page so handlers from the previous page can't fire again
  const prev = $('#main');
  const main = prev.cloneNode(false);
  prev.replaceWith(main);
  highlightNav();
  closeMenus();
  return main;
}

export function resetFrame() { mounted = null; }

export function highlightNav() {
  const path = location.pathname;
  $$('[data-nav]').forEach((a) => {
    const href = a.dataset.nav;
    const on = href === '/' ? path === '/' : href === '/employer' || href === '/admin' ? path === href : path === href || path.startsWith(`${href}/`);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
}

export function setTopbarTitle(t) { const el = $('#topbarTitle'); if (el) el.textContent = t; }

export function updateCounts() {
  const c = counts();
  $$('[data-count]').forEach((el) => { const n = c[el.dataset.count] || 0; el.textContent = n > 99 ? '99+' : n; el.hidden = !n; });
}

function closeMenus() {
  $$('.menu-panel').forEach((p) => { p.hidden = true; });
  $$('[data-menu]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
}

export function installGlobalHandlers() {
  document.addEventListener('click', async (e) => {
    const themeBtn = e.target.closest('[data-theme-toggle]');
    if (themeBtn) return toggleTheme(themeBtn);
    const menuBtn = e.target.closest('[data-menu]');
    if (menuBtn) {
      const panel = menuBtn.nextElementSibling;
      const open = panel.hidden;
      closeMenus();
      panel.hidden = !open;
      menuBtn.setAttribute('aria-expanded', String(open));
      return;
    }
    if (!e.target.closest('.menu-panel')) closeMenus();
    if (e.target.closest('[data-logout]')) {
      await api.post('/auth/logout').catch(() => {});
      await refreshMe();
      resetFrame();
      navigate('/');
    }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenus(); });
}
