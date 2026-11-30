// Job search (list + details pane, like the big job sites) and the single job page.
import { api, qs } from '../api.js';
import { session, role, getMeta } from '../state.js';
import { frame, setTopbarTitle } from '../layout.js';
import { navigate } from '../router.js';
import { esc, icon, setTitle, emptyState, debounce, toast, toastError, plural, $ } from '../ui.js';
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
        <label class="field"><span>Distance (miles)</span><input name="radius" type="number" inputmode="numeric" min="1" max="${meta.maxRadius || 500}" step="1" list="radiusChoices" value="${esc(state.radius)}" placeholder="${role() === 'student' ? 'Your preference' : String(meta.defaultRadius || 100)}" aria-describedby="radiusHint"><datalist id="radiusChoices">${meta.radiusOptions.map((r) => `<option value="${r}"></option>`).join('')}</datalist><small class="sr-only" id="radiusHint">Any distance from 1 to ${meta.maxRadius || 500} miles. ${role() === 'student' ? 'Leave blank to use the distance on your profile.' : `Leave blank for ${meta.defaultRadius || 100} miles.`}</small></label>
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

  // Details for a job are worked out from the ZIP and distance you searched with, so they match the list
  const detailQuery = () => (lastResult?.origin ? qs({ zip: lastResult.origin.zip, radius: lastResult.origin.radius }) : '');
  const MAX_R = meta.maxRadius || 500;
  const radiusOk = (v) => !v || (/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= MAX_R);
  const zipField = form.querySelector('[name=zip]');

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
      const job = cache.get(id) || await api.get(`/jobs/${id}${detailQuery()}`);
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
      zipField.removeAttribute('aria-invalid');
      lastResult = r;
      cache.clear();
      if (r.page !== state.page) { state.page = r.page; syncUrl(); } // an old link to a page that no longer exists
      page.querySelector('.split').classList.toggle('split-empty', !r.jobs.length); // a "no results" message uses the full width
      const remoteLink = r.remoteCount ? ` · <button type="button" class="link-btn" data-remote>${esc(plural(r.remoteCount, 'remote job', 'remote jobs'))} you can do from anywhere</button>` : '';
      countEl.innerHTML = `${esc(resultsSummary(r))}${remoteLink}${role() === 'student' && !r.origin && state.workplace !== 'remote' ? ' · <a href="/profile">Add your ZIP code</a> to see jobs near you' : ''}`;
      if (!r.jobs.length) {
        const filtered = state.q || state.type || state.category || state.workplace !== 'any';
        const bigger = r.origin && r.origin.radius < 250 ? 250 : r.origin && r.origin.radius < MAX_R ? MAX_R : null;
        list.innerHTML = r.origin && state.workplace !== 'remote' ? emptyState({
          iconName: 'pin', title: 'No results found within this area',
          text: `There are no student-eligible jobs${filtered ? ' that match your search' : ''} within ${r.origin.radius} miles of ${esc(r.origin.city)}, ${esc(r.origin.state)} (${esc(r.origin.zip)}) right now.`,
          actions: [
            bigger ? `<button type="button" class="btn btn-primary" data-widen="${bigger}">Search within ${bigger} miles</button>` : '',
            r.remoteCount ? `<button type="button" class="btn btn-outline" data-remote>Show ${esc(plural(r.remoteCount, 'remote job', 'remote jobs'))}</button>` : '',
            filtered ? '<button type="button" class="btn btn-ghost" data-clear>Clear filters</button>' : '',
          ].join(''),
        }) : emptyState({
          iconName: 'search', title: state.workplace === 'remote' ? 'No remote jobs match yet' : 'No student-eligible jobs match yet',
          text: 'Try a broader keyword or different filters.',
          actions: `<a class="btn btn-outline" href="https://www.usajobs.gov/search/results/?hp=student${state.q ? `&k=${encodeURIComponent(state.q)}` : ''}" target="_blank" rel="noopener">Search USAJOBS directly ${icon('external')}</a>`,
        });
        detail.innerHTML = '';
        page.querySelector('#pager').innerHTML = '';
        list.querySelector('.empty h2, .empty h3')?.setAttribute('tabindex', '-1');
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
      countEl.textContent = '';
      detail.innerHTML = '';
      page.querySelector('#pager').innerHTML = '';
      page.querySelector('.split').classList.add('split-empty');
      if (err.status === 400 && err.data?.fields?.zip) {
        try { if (localStorage.getItem('clm.zip') === state.zip) localStorage.removeItem('clm.zip'); } catch { /* ignore */ }
        zipField.setAttribute('aria-invalid', 'true');
        list.innerHTML = emptyState({ iconName: 'pin', title: 'We don’t recognize that ZIP code', text: esc(err.message) });
        zipField.focus();
        return;
      }
      list.innerHTML = emptyState({ title: 'Search didn’t work', text: esc(err.message), actions: '<button type="button" class="btn btn-primary" data-retry>Try again</button>' });
    }
  }

  const readForm = () => {
    const f = new FormData(form);
    Object.assign(state, { q: String(f.get('q') || '').trim(), zip: String(f.get('zip') || '').trim(), radius: f.get('radius') || '', type: f.get('type') || '', workplace: f.get('workplace') || 'any', category: f.get('category') || '', sort: f.get('sort') || '', page: 1 });
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    readForm();
    if (state.zip && !/^\d{5}$/.test(state.zip)) { toast('Enter a 5-digit ZIP code', { error: true }); zipField.focus(); return; }
    if (!radiusOk(state.radius)) { toast(`Enter a distance from 1 to ${MAX_R} miles`, { error: true }); form.querySelector('[name=radius]').focus(); return; }
    try { if (state.zip) localStorage.setItem('clm.zip', state.zip); } catch { /* ignore */ }
    state.selected = null; syncUrl(); load();
  });
  form.addEventListener('change', (e) => {
    const isRadius = e.target.name === 'radius';
    if (e.target.tagName !== 'SELECT' && !isRadius) return;
    readForm();
    if (isRadius && !radiusOk(state.radius)) { toast(`Enter a distance from 1 to ${MAX_R} miles`, { error: true }); return; }
    if (state.zip && !/^\d{5}$/.test(state.zip)) return;
    state.selected = null; syncUrl(); load();
  });
  form.querySelector('[name=q]').addEventListener('input', debounce(() => { readForm(); if ((!state.zip || /^\d{5}$/.test(state.zip)) && radiusOk(state.radius)) { syncUrl(); load(); } }, 400));
  page.querySelector('#clearAll').addEventListener('click', () => { form.reset(); form.querySelectorAll('input').forEach((i) => { i.value = ''; }); readForm(); state.selected = null; syncUrl(); load(); });

  page.addEventListener('click', (e) => {
    const pg = e.target.closest('[data-page]');
    if (pg) { state.page = Number(pg.dataset.page); syncUrl(); load(); window.scrollTo({ top: 0 }); return; }
    const widen = e.target.closest('[data-widen]');
    if (widen) { form.querySelector('[name=radius]').value = widen.dataset.widen || '250'; readForm(); state.selected = null; syncUrl(); load(); return; }
    if (e.target.closest('[data-remote]')) { form.querySelector('[name=workplace]').value = 'remote'; readForm(); state.selected = null; syncUrl(); load(); window.scrollTo({ top: 0 }); return; }
    if (e.target.closest('[data-clear]')) {
      for (const n of ['q', 'type', 'category']) form.querySelector(`[name=${n}]`).value = '';
      form.querySelector('[name=workplace]').value = 'any';
      readForm(); state.selected = null; syncUrl(); load(); return;
    }
    if (e.target.closest('[data-retry]')) { load(); return; }
    const title = e.target.closest('[data-open-job]');
    const card = e.target.closest('.job-card');
    if (card && !e.target.closest('button') && (title || !e.target.closest('a'))) {
      if (wide()) { e.preventDefault(); showDetail(Number(card.dataset.job), { focus: !!title }); }
      else { e.preventDefault(); navigate(`/jobs/${card.dataset.job}${detailQuery()}`); } // phones: the job page measures from the ZIP you searched
    }
  });
  bindJobActions(page, {
    getJob: async (id) => cache.get(id) || api.get(`/jobs/${id}${detailQuery()}`),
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
  const from = qs({ zip: ctx.query.get('zip') || '', radius: ctx.query.get('radius') || '' }); // the ZIP you searched from, if any
  try { job = await api.get(`/jobs/${id}${from}`); } catch (err) {
    setTitle('Job not found');
    wrap.innerHTML = emptyState({ iconName: 'briefcase', title: 'This job isn’t available', text: esc(err.message), actions: '<a class="btn btn-primary" href="/jobs">Browse jobs</a>', level: 1 });
    return;
  }
  setTitle(`${job.title} at ${job.companyName}`);
  const render = () => { wrap.innerHTML = `<div class="card" style="padding:0">${jobDetailHtml(job, { headingTag: 'h1', showBack: true })}</div>`; };
  render();
  wrap.querySelector('h1').focus({ preventScroll: true });
  bindJobActions(wrap, {
    getJob: async () => job,
    onChange: async (_id, patch) => { if (patch.application) { job = await api.get(`/jobs/${id}${from}`); render(); } else Object.assign(job, patch); },
  });
  if (ctx.query.get('apply') && role() === 'student') $('[data-quick-apply],[data-apply-external]', wrap)?.click();
}
