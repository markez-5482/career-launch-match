// Job search (list + details pane, like the big job sites) and the single job page.
import { api, qs } from '../api.js';
import { session, role, getMeta } from '../state.js';
import { frame, setTopbarTitle } from '../layout.js';
import { navigate } from '../router.js';
import { esc, icon, setTitle, emptyState, debounce, toast, toastError, $ } from '../ui.js';
import { jobCard, jobDetailHtml, bindJobActions, resultsSummary } from '../components/jobs.js';

const wide = () => window.matchMedia('(min-width: 1181px)').matches;

export async function jobSearch(ctx) {
  setTitle('Find jobs');
  const signedIn = !!session.me?.user && ['student', 'admin'].includes(role());
  const main = frame(signedIn ? 'app' : 'public');
  setTopbarTitle('Find jobs');
  const meta = await getMeta();
  const q = ctx.query;
  let zipDefault = q.get('zip') || '';
  if (!zipDefault && role() !== 'student') { try { zipDefault = localStorage.getItem('clm.zip') || ''; } catch { /* ignore */ } }
  const state = {
    q: q.get('q') || '', zip: zipDefault, radius: q.get('radius') || '', type: q.get('type') || '', workplace: q.get('workplace') || 'any',
    category: q.get('category') || '', sort: q.get('sort') || '', page: Number(q.get('page') || 1), selected: Number(q.get('job') || 0) || null,
  };
  const page = signedIn ? main : (() => { const d = document.createElement('div'); d.className = 'page'; main.appendChild(d); return d; })();
  page.innerHTML = `<div class="view">
    <div class="page-head"><div><p class="eyebrow">Internships & entry-level jobs</p><h1 tabindex="-1">Find your next opportunity</h1></div></div>
    <form class="card card-tight" id="searchForm" role="search">
      <div class="search-bar">
        <label class="field"><span>Role, skill or company</span><input name="q" type="search" value="${esc(state.q)}" placeholder="e.g. data analyst, Python, NASA" autocomplete="off"></label>
        <label class="field"><span>ZIP code</span><input name="zip" inputmode="numeric" maxlength="5" value="${esc(state.zip)}" placeholder="${role() === 'student' ? 'Your profile ZIP' : 'e.g. 30303'}"></label>
        <label class="field"><span>Distance</span><select name="radius"><option value="">${role() === 'student' ? 'My preference' : '50 miles'}</option>${meta.radiusOptions.map((r) => `<option value="${r}" ${String(r) === state.radius ? 'selected' : ''}>${r} miles</option>`).join('')}</select></label>
        <button class="btn btn-primary btn-lg" type="submit">${icon('search')}Search</button>
      </div>
      <div class="filters">
        <select name="type" aria-label="Job type"><option value="">All job types</option><option value="internship" ${state.type === 'internship' ? 'selected' : ''}>Internships</option><option value="entry_level" ${state.type === 'entry_level' ? 'selected' : ''}>Entry level</option></select>
        <select name="workplace" aria-label="Workplace"><option value="any">On-site, hybrid & remote</option><option value="remote" ${state.workplace === 'remote' ? 'selected' : ''}>Remote only</option><option value="onsite" ${state.workplace === 'onsite' ? 'selected' : ''}>On-site & hybrid only</option></select>
        <select name="category" aria-label="Career field"><option value="">All career fields</option>${meta.categories.map((c) => `<option ${c === state.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
        <select name="sort" aria-label="Sort">${(role() === 'student'
    ? [['', 'Best match'], ['newest', 'Newest'], ['closing', 'Closing soonest'], ['distance', 'Closest']]
    : [['', 'Newest'], ['closing', 'Closing soonest'], ['distance', 'Closest']]).map(([v, l]) => `<option value="${v}" ${v === state.sort ? 'selected' : ''}>Sort: ${l}</option>`).join('')}</select>
        <button type="button" class="link-btn" id="clearAll">Clear filters</button>
      </div>
    </form>
    <div class="results-meta" aria-live="polite"><span id="resultCount">Searching…</span></div>
    <div class="split">
      <div><h2 class="sr-only">Search results</h2><div class="job-list" id="jobList"></div><div class="pager" id="pager"></div></div>
      <aside class="detail-pane" id="detail" aria-label="Job details"></aside>
    </div>
  </div>`;
  page.querySelector('h1').focus({ preventScroll: true });
  const form = page.querySelector('#searchForm');
  const list = page.querySelector('#jobList');
  const detail = page.querySelector('#detail');
  const cache = new Map();
  let lastResult = null;

  let searchSeq = 0; // only the newest search may draw its results
  const syncUrl = () => {
    if (!page.isConnected) return; // you've moved to another page; leave its address alone
    const url = `/jobs${qs({ q: state.q, zip: state.zip, radius: state.radius, type: state.type, workplace: state.workplace === 'any' ? '' : state.workplace, category: state.category, sort: state.sort, page: state.page > 1 ? state.page : '', job: state.selected || '' })}`;
    history.replaceState({}, '', url);
  };

  async function showDetail(id, { focus = false } = {}) {
    state.selected = id;
    list.querySelectorAll('.job-card').forEach((c) => c.setAttribute('aria-current', String(Number(c.dataset.job) === id)));
    syncUrl();
    if (!wide()) return;
    detail.innerHTML = '<div class="skeleton" style="height:420px;margin:16px"></div>';
    try {
      const job = cache.get(id) || await api.get(`/jobs/${id}`);
      cache.set(id, job);
      if (state.selected !== id || !page.isConnected) return;
      detail.innerHTML = jobDetailHtml(job);
      detail.scrollTop = 0;
      if (focus) detail.querySelector('h2')?.focus({ preventScroll: true });
    } catch (err) { if (state.selected === id) detail.innerHTML = `<div style="padding:24px">${emptyState({ title: 'Couldn’t load this job', text: esc(err.message) })}</div>`; }
  }

  async function load() {
    const seq = ++searchSeq;
    const countEl = page.querySelector('#resultCount');
    countEl.textContent = 'Searching…';
    list.setAttribute('aria-busy', 'true');
    list.innerHTML = Array.from({ length: 4 }, () => '<div class="skeleton" style="height:150px"></div>').join('');
    try {
      const r = await api.get(`/jobs${qs({ q: state.q, zip: state.zip, radius: state.radius, type: state.type, workplace: state.workplace, category: state.category, sort: state.sort, page: state.page })}`);
      if (seq !== searchSeq || !page.isConnected) return; // a newer search started, or you left the page
      list.removeAttribute('aria-busy');
      lastResult = r;
      countEl.innerHTML = `${esc(resultsSummary(r))}${role() === 'student' && !r.origin ? ' · <a href="/profile">Add your ZIP code</a> to see distance' : ''}`;
      if (!r.jobs.length) {
        list.innerHTML = emptyState({
          iconName: 'search', title: 'No student-eligible jobs match yet',
          text: r.origin ? 'Try a bigger distance, a broader keyword, or include remote jobs.' : 'Try a broader keyword or different filters.',
          actions: `<button type="button" class="btn btn-outline" data-widen>Search 250 miles</button><a class="btn btn-primary" href="https://www.usajobs.gov/search/results/?hp=student${state.q ? `&k=${encodeURIComponent(state.q)}` : ''}" target="_blank" rel="noopener">Search USAJOBS directly ${icon('external')}</a>`,
        });
        detail.innerHTML = '';
        page.querySelector('#pager').innerHTML = '';
        return;
      }
      list.innerHTML = r.jobs.map((j) => jobCard(j, { selected: j.id === state.selected })).join('');
      const pages = Math.ceil(r.total / r.pageSize);
      page.querySelector('#pager').innerHTML = pages > 1 ? `
        <button type="button" class="btn btn-outline btn-sm" data-page="${r.page - 1}" ${r.page <= 1 ? 'disabled' : ''}>${icon('back')}Previous</button>
        <span class="muted small">Page ${r.page} of ${pages}</span>
        <button type="button" class="btn btn-outline btn-sm" data-page="${r.page + 1}" ${r.page >= pages ? 'disabled' : ''}>Next${icon('arrow')}</button>` : '';
      const keep = r.jobs.find((j) => j.id === state.selected);
      if (wide()) showDetail(keep ? keep.id : r.jobs[0].id);
    } catch (err) {
      if (seq !== searchSeq || !page.isConnected) return;
      list.removeAttribute('aria-busy');
      list.innerHTML = emptyState({ title: 'Search didn’t work', text: esc(err.message), actions: '<button type="button" class="btn btn-primary" data-retry>Try again</button>' });
      countEl.textContent = '';
    }
  }

  const readForm = () => {
    const f = new FormData(form);
    Object.assign(state, { q: String(f.get('q') || '').trim(), zip: String(f.get('zip') || '').trim(), radius: f.get('radius') || '', type: f.get('type') || '', workplace: f.get('workplace') || 'any', category: f.get('category') || '', sort: f.get('sort') || '', page: 1 });
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    readForm();
    if (state.zip && !/^\d{5}$/.test(state.zip)) { toast('Enter a 5-digit ZIP code', { error: true }); return; }
    try { if (state.zip) localStorage.setItem('clm.zip', state.zip); } catch { /* ignore */ }
    state.selected = null; syncUrl(); load();
  });
  form.addEventListener('change', (e) => { if (e.target.tagName === 'SELECT') { readForm(); state.selected = null; syncUrl(); load(); } });
  form.querySelector('[name=q]').addEventListener('input', debounce(() => { readForm(); if (!state.zip || /^\d{5}$/.test(state.zip)) { syncUrl(); load(); } }, 400));
  page.querySelector('#clearAll').addEventListener('click', () => { form.reset(); form.querySelectorAll('input').forEach((i) => { i.value = ''; }); readForm(); state.selected = null; syncUrl(); load(); });

  page.addEventListener('click', (e) => {
    const pg = e.target.closest('[data-page]');
    if (pg) { state.page = Number(pg.dataset.page); syncUrl(); load(); window.scrollTo({ top: 0 }); return; }
    if (e.target.closest('[data-widen]')) { form.querySelector('[name=radius]').value = '250'; readForm(); syncUrl(); load(); return; }
    if (e.target.closest('[data-retry]')) { load(); return; }
    const title = e.target.closest('[data-open-job]');
    const card = e.target.closest('.job-card');
    if (card && !e.target.closest('button') && (title || !e.target.closest('a'))) {
      if (wide()) { e.preventDefault(); showDetail(Number(card.dataset.job), { focus: !!title }); }
      else { e.preventDefault(); navigate(`/jobs/${card.dataset.job}`); }
    }
  });
  bindJobActions(page, {
    getJob: async (id) => cache.get(id) || api.get(`/jobs/${id}`),
    onChange: async (id, patch) => {
      const j = lastResult?.jobs.find((x) => x.id === id);
      if (j) Object.assign(j, patch);
      cache.delete(id);
      if (patch.application && state.selected === id) showDetail(id);
      if (patch.application && j) { const el = list.querySelector(`[data-job="${id}"]`); if (el) el.outerHTML = jobCard(j, { selected: state.selected === id }); }
    },
  });
  load();
}

export async function jobPage(ctx) {
  const id = Number(ctx.params.id);
  const signedIn = !!session.me?.user && ['student', 'admin'].includes(role());
  const main = frame(signedIn ? 'app' : 'public');
  setTopbarTitle('Job details');
  const wrap = document.createElement('div');
  wrap.className = signedIn ? 'view' : 'page view';
  main.appendChild(wrap);
  wrap.innerHTML = '<div class="skeleton" style="height:480px"></div>';
  let job;
  try { job = await api.get(`/jobs/${id}`); } catch (err) {
    setTitle('Job not found');
    wrap.innerHTML = emptyState({ iconName: 'briefcase', title: 'This job isn’t available', text: esc(err.message), actions: '<a class="btn btn-primary" href="/jobs">Browse jobs</a>' });
    return;
  }
  setTitle(`${job.title} at ${job.companyName}`);
  const render = () => { wrap.innerHTML = `<div class="card" style="padding:0">${jobDetailHtml(job, { headingTag: 'h1', showBack: true })}</div>`; };
  render();
  wrap.querySelector('h1').focus({ preventScroll: true });
  bindJobActions(wrap, {
    getJob: async () => job,
    onChange: async (_id, patch) => { if (patch.application) { job = await api.get(`/jobs/${id}`); render(); } else Object.assign(job, patch); },
  });
  if (ctx.query.get('apply') && role() === 'student') $('[data-quick-apply],[data-apply-external]', wrap)?.click();
}
