// Admin: overview, API connections (where USAJOBS and business APIs plug in), company approvals, jobs, email outbox.
import { api, qs } from '../api.js';
import { frame, setTopbarTitle } from '../layout.js';
import { navigate } from '../router.js';
import { esc, icon, setTitle, emptyState, statusBadge, timeAgo, fmtDate, toast, toastError, busy, confirmDialog, debounce } from '../ui.js';
import { renderConnectionForm } from '../components/connectionForm.js';

const PROVIDER = { usajobs: 'USAJOBS', themuse: 'The Muse', greenhouse: 'Greenhouse', lever: 'Lever', custom_json: 'Custom JSON API' };
const every = (m) => (m < 60 ? `${m} min` : m < 1440 ? `${m / 60} hours` : m === 1440 ? 'day' : `${Math.round(m / 1440)} days`);

function head(eyebrow, title, text, actions = '') {
  return `<div class="page-head"><div><p class="eyebrow">${eyebrow}</p><h1 tabindex="-1">${title}</h1>${text ? `<p>${text}</p>` : ''}</div>${actions ? `<div class="page-actions">${actions}</div>` : ''}</div>`;
}

export async function adminOverview() {
  setTitle('Admin'); const main = frame('app'); setTopbarTitle('Overview');
  main.innerHTML = `<div class="view">${head('Admin', 'Site overview', 'Everything that needs your attention, in one place.')}<div id="ov"><div class="skeleton" style="height:300px"></div></div></div>`;
  main.querySelector('h1').focus({ preventScroll: true });
  const o = await api.get('/admin/overview');
  const setup = [
    [o.setup.secretKey, 'Encryption key set', 'CLM_SECRET_KEY protects saved API keys.'],
    [o.activeConnections > 0, 'At least one job API is active', o.activeConnections ? `${o.activeConnections} active` : '<a href="/admin/connections">Add your USAJOBS key</a> to start importing jobs.'],
    [o.setup.smtp, 'Email sending configured', o.setup.smtp ? 'Reminders are being emailed.' : 'Development mode: emails go to the <a href="/admin/outbox">outbox</a>. Add SMTP settings in .env before launch.'],
    [!o.setup.publicUrl.includes('localhost'), 'Public web address set', `PUBLIC_URL is ${esc(o.setup.publicUrl)}`],
  ];
  main.querySelector('#ov').innerHTML = `
    <div class="stats">
      <a class="stat-tile" href="/admin/jobs?status=open"><strong>${o.openJobs}</strong><span>open jobs</span></a>
      <div class="stat-tile"><strong>${o.students}</strong><span>students</span></div>
      <div class="stat-tile"><strong>${o.applications}</strong><span>tracked applications</span></div>
      <a class="stat-tile" href="/admin/companies"><strong>${o.employers}</strong><span>employer accounts</span></a>
    </div>
    ${o.pendingCompanies || o.pendingConnections || o.pendingJobs ? `<div class="banner banner-warn" style="margin-top:18px"><span class="banner-icon">${icon('shield')}</span><p><strong>Waiting for review:</strong> ${[o.pendingCompanies && `<a href="/admin/companies?status=pending">${o.pendingCompanies} compan${o.pendingCompanies === 1 ? 'y' : 'ies'}</a>`, o.pendingConnections && `<a href="/admin/connections">${o.pendingConnections} job feed${o.pendingConnections === 1 ? '' : 's'}</a>`, o.pendingJobs && `${o.pendingJobs} job${o.pendingJobs === 1 ? '' : 's'} from unapproved companies`].filter(Boolean).join(' · ')}</p></div>` : ''}
    <div class="grid-2" style="margin-top:18px">
      <section class="card"><h2 style="font-size:1.1rem;margin-bottom:12px">Launch checklist</h2><ul class="setup-list">${setup.map(([ok, t, d]) => `<li><span class="${ok ? 'ok' : 'todo'}">${icon(ok ? 'check' : 'info')}</span><span><strong>${t}</strong><br><span class="muted small">${d}</span></span></li>`).join('')}</ul></section>
      <section class="card"><h2 style="font-size:1.1rem;margin-bottom:12px">Open jobs by source</h2>${o.jobsBySource.length ? `<ul class="setup-list">${o.jobsBySource.map((s) => `<li><span style="flex:1">${esc(PROVIDER[s.source] || s.source.replace(/^./, (c) => c.toUpperCase()))}</span><strong>${s.n}</strong></li>`).join('')}</ul>` : '<p class="muted">No jobs yet.</p>'}</section>
    </div>
    <section style="margin-top:18px"><div class="section-head"><h2>Recent imports</h2><a class="btn btn-outline btn-sm" href="/admin/connections">${icon('plug')}API connections</a></div>
      ${o.recentRuns.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Connection</th><th>When</th><th>Result</th><th class="num">Fetched</th><th class="num">Added</th><th class="num">Updated</th><th class="num">Skipped</th></tr></thead><tbody>
      ${o.recentRuns.map((r) => `<tr><td><a href="/admin/connections/${r.connectionId}">${esc(r.name)}</a></td><td>${timeAgo(r.startedAt)}</td><td>${statusBadge(r.status)}${r.errorMessage ? `<br><span class="small muted">${esc(r.errorMessage.slice(0, 120))}</span>` : ''}</td><td class="num">${r.fetched}</td><td class="num">${r.inserted}</td><td class="num">${r.updated}</td><td class="num">${r.skipped}</td></tr>`).join('')}
      </tbody></table></div>` : emptyState({ iconName: 'plug', title: 'No imports yet', text: 'Add your USAJOBS key and run the connection to import jobs.', actions: '<a class="btn btn-primary" href="/admin/connections">Set up USAJOBS</a>' })}</section>`;
}

export async function adminConnections() {
  setTitle('API connections'); const main = frame('app'); setTopbarTitle('API connections');
  main.innerHTML = `<div class="view">${head('Admin', 'API connections', 'Outside job sources that feed the site. Each one is checked on a schedule, and only student-eligible jobs are imported.', `<a class="btn btn-primary" href="/admin/connections/new">${icon('plus')}Add an API</a>`)}<h2 class="sr-only">Your connections</h2><div id="list" class="conn-grid"><div class="skeleton" style="height:180px"></div></div></div>`;
  main.querySelector('h1').focus({ preventScroll: true });
  const conns = await api.get('/admin/connections');
  const box = main.querySelector('#list');
  if (!conns.length) { box.outerHTML = emptyState({ iconName: 'plug', title: 'No connections yet', actions: '<a class="btn btn-primary" href="/admin/connections/new">Add an API</a>' }); return; }
  box.innerHTML = conns.map((c) => `<article class="conn-card">
    <div class="row"><span class="chip">${icon('plug')}${esc(PROVIDER[c.provider])}</span>${statusBadge(c.status, c.status === 'pending_review' ? 'Needs review' : null)}</div>
    <h3><a href="/admin/connections/${c.id}" style="color:inherit">${esc(c.name)}</a></h3>
    <p class="muted small">${c.companyName ? `From ${esc(c.companyName)} · ` : 'Platform source · '}every ${every(c.scheduleMinutes)}${c.openJobs !== undefined ? ` · ${c.openJobs} open jobs` : ''}</p>
    <p class="small">${c.lastRunAt ? `Last run ${timeAgo(c.lastRunAt)}: ${statusBadge(c.lastRunStatus || 'success')}` : '<span class="muted">Never run</span>'}${c.lastError ? `<br><span class="muted">${esc(c.lastError.slice(0, 140))}</span>` : ''}</p>
    ${c.provider === 'usajobs' && !c.secretSaved ? `<div class="key-slot"><strong>${icon('shield')} Add your USAJOBS key</strong><p class="muted small" style="margin-top:4px">Open this connection, paste your key, test it, then turn it on.</p></div>` : ''}
    <div class="row" style="margin-top:auto"><a class="btn btn-outline btn-sm" href="/admin/connections/${c.id}">${c.status === 'pending_review' ? 'Review' : 'Open'}</a></div>
  </article>`).join('');
}

export async function adminConnectionNew() {
  setTitle('Add an API'); const main = frame('app'); setTopbarTitle('Add an API');
  main.innerHTML = `<div class="view" style="max-width:980px">${head('API connections', 'Add an outside job API', 'Use this for USAJOBS, a company’s Greenhouse or Lever board, or any JSON jobs API. Test it first to see exactly what will come in.')}<section class="card" id="formBox"></section></div>`;
  main.querySelector('h1').focus({ preventScroll: true });
  const connectors = await api.get('/admin/connectors');
  renderConnectionForm(main.querySelector('#formBox'), { connectors, mode: 'admin', onSaved: (c) => navigate(`/admin/connections/${c.id}`) });
}

export async function adminConnectionDetail(ctx) {
  const id = Number(ctx.params.id);
  setTitle('API connection'); const main = frame('app'); setTopbarTitle('API connection');
  main.innerHTML = '<div class="skeleton" style="height:500px"></div>';
  const [c, connectors] = await Promise.all([api.get(`/admin/connections/${id}`), api.get('/admin/connectors')]);
  const pending = c.status === 'pending_review' || c.status === 'rejected';
  main.innerHTML = `<div class="view" style="max-width:1080px">
    <a href="/admin/connections" class="btn btn-link btn-sm" style="padding-left:0;align-self:flex-start">${icon('back')}All connections</a>
    ${head(`${esc(PROVIDER[c.provider])}${c.companyName ? ` · from ${esc(c.companyName)}` : ''}`, esc(c.name), `${statusBadge(c.status, c.status === 'pending_review' ? 'Needs review' : null)} · checks every ${every(c.scheduleMinutes)} · ${c.openJobs} open jobs${c.nextRunAt && c.status === 'active' ? ` · next run ${new Date(c.nextRunAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''}`,
    pending ? `<button type="button" class="btn btn-outline" data-review="reject">Reject</button><button type="button" class="btn btn-primary" data-review="approve">${icon('check')}Approve and turn on</button>`
      : `<button type="button" class="btn btn-outline" data-toggle>${c.status === 'active' ? 'Pause' : `${icon('play')}Turn on`}</button><button type="button" class="btn btn-primary" data-run>${icon('play')}Run now</button>`)}
    ${c.provider === 'usajobs' && !c.secretSaved ? `<div class="banner"><span class="banner-icon">${icon('shield')}</span><p><strong>Step 1:</strong> paste your USAJOBS key and registered email below. <strong>Step 2:</strong> click Test connection. <strong>Step 3:</strong> Save, then Turn on (or Run now).</p></div>` : ''}
    ${c.provider === 'themuse' && !c.lastRunAt ? `<div class="banner"><span class="banner-icon">${icon('info')}</span><p><strong>No key needed.</strong> Click <strong>Test connection</strong> below to preview the jobs, then <strong>Turn on</strong> (or Run now).</p></div>` : ''}
    <div id="runOut" aria-live="polite"></div>
    <section class="card"><h2 style="font-size:1.1rem;margin-bottom:14px">Settings</h2><div id="formBox"></div></section>
    <section><div class="section-head"><h2>Import history</h2></div><div id="runs"></div></section>
    <section class="card" style="border-color:color-mix(in srgb,var(--danger) 30%,var(--border))"><div class="row"><div class="spacer"><strong>Delete this connection</strong><p class="muted small">Its jobs will be closed and the saved key erased.</p></div><button type="button" class="btn btn-danger" data-delete>${icon('trash')}Delete</button></div></section>
  </div>`;
  main.querySelector('h1').focus({ preventScroll: true });
  renderConnectionForm(main.querySelector('#formBox'), { connectors, connection: c, mode: 'admin', onSaved: () => adminConnectionDetail(ctx) });
  const runs = main.querySelector('#runs');
  runs.innerHTML = c.runs.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Started</th><th>Trigger</th><th>Result</th><th class="num">Fetched</th><th class="num">Eligible</th><th class="num">Added</th><th class="num">Updated</th><th class="num">Closed</th><th class="num">Skipped</th></tr></thead><tbody>
    ${c.runs.map((r) => `<tr><td>${new Date(r.startedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</td><td>${esc(r.trigger)}</td><td>${statusBadge(r.status)}${r.errorMessage ? `<br><span class="small muted">${esc(r.errorMessage)}</span>` : ''}
      ${r.skipSamples?.length ? `<details><summary class="small muted" style="cursor:pointer">Skipped examples</summary><ul class="small muted" style="margin:6px 0 0;padding-left:18px">${r.skipSamples.slice(0, 10).map((s) => `<li>${esc(s.title)}: ${esc(s.reason)}</li>`).join('')}</ul></details>` : ''}</td>
      <td class="num">${r.fetched}</td><td class="num">${r.eligible}</td><td class="num">${r.inserted}</td><td class="num">${r.updated}</td><td class="num">${r.closed}</td><td class="num">${r.skipped}</td></tr>`).join('')}
  </tbody></table></div>` : '<p class="muted">No runs yet. Use Run now, or turn the connection on and it will run within a minute.</p>';

  main.addEventListener('click', async (e) => {
    try {
      const run = e.target.closest('[data-run]');
      if (run) {
        const out = main.querySelector('#runOut');
        const show = (cls, ic, html) => { out.innerHTML = `<div class="banner ${cls}"><span class="banner-icon">${icon(ic)}</span><p>${html}</p></div>`; };
        // The import keeps running on the server; this page checks the history every few seconds
        const started = await busy(run, () => api.post(`/admin/connections/${id}/run`, { background: true }), 'Starting…');
        run.disabled = true;
        show('', 'info', '<strong>Import running…</strong> Big imports can take a minute or two. You can leave this page; it keeps going.');
        const t0 = Date.now();
        let r = null;
        while (main.isConnected && Date.now() - t0 < 10 * 60 * 1000) {
          const fresh = await api.get(`/admin/connections/${id}`);
          r = fresh.runs.find((x) => x.id === started.runId);
          if (r && r.status !== 'running') break;
          await new Promise((ok) => setTimeout(ok, 3000));
        }
        if (!main.isConnected) return;
        if (!r || r.status === 'running') { show('banner-warn', 'info', 'Still running. Check the import history again in a few minutes.'); run.disabled = false; return; }
        if (r.status === 'failed') show('banner-warn', 'info', `<strong>Import failed:</strong> ${esc(r.errorMessage || 'Unknown error')}`);
        else show('banner-success', 'check', `<strong>Import finished.</strong> ${r.fetched} fetched · ${r.eligible} open to students · ${r.inserted} new · ${r.updated} updated · ${r.closed} closed · ${r.skipped} skipped`);
        // Refresh the history a moment later, but only if you're still on this page
        setTimeout(() => { if (main.isConnected) adminConnectionDetail(ctx); }, 4000);
      }
      const tog = e.target.closest('[data-toggle]');
      if (tog) {
        await busy(tog, () => api.post(`/admin/connections/${id}/status`, { status: c.status === 'active' ? 'paused' : 'active' }));
        toast(c.status === 'active' ? 'Paused.' : 'Turned on. The first import starts within a minute.');
        adminConnectionDetail(ctx);
      }
      const rev = e.target.closest('[data-review]');
      if (rev) { await busy(rev, () => api.post(`/admin/connections/${id}/review`, { decision: rev.dataset.review })); toast(rev.dataset.review === 'approve' ? 'Approved and turned on.' : 'Rejected.'); adminConnectionDetail(ctx); }
      if (e.target.closest('[data-delete]') && await confirmDialog({ title: 'Delete this connection?', text: 'Its open jobs will be closed and its saved key erased.', confirm: 'Delete', danger: true })) {
        await api.del(`/admin/connections/${id}`); toast('Connection deleted.'); navigate('/admin/connections');
      }
    } catch (err) { toastError(err); }
  });
}

export async function adminCompanies(ctx) {
  setTitle('Companies'); const main = frame('app'); setTopbarTitle('Companies');
  const status = ctx.query.get('status') || '';
  main.innerHTML = `<div class="view">${head('Admin', 'Companies', 'Approve employers before their jobs go live. Check that the website is real and the person works there.')}
    <div class="segmented" role="group" aria-label="Filter">${[['', 'All'], ['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['suspended', 'Suspended']].map(([v, l]) => `<button type="button" data-st="${v}" aria-pressed="${v === status}">${l}</button>`).join('')}</div>
    <div id="list" class="stack"></div></div>`;
  main.querySelector('h1').focus({ preventScroll: true });
  const rows = await api.get(`/admin/companies${qs({ status })}`);
  main.querySelector('#list').innerHTML = rows.length ? rows.map((co) => `<article class="card card-tight"><div class="row" style="align-items:flex-start">
      <div class="spacer"><div class="row"><strong>${esc(co.name)}</strong>${statusBadge(co.status)}</div>
        <p class="muted small" style="margin-top:4px">${co.website ? `<a href="${esc(co.website)}" target="_blank" rel="noopener">${esc(co.website)}</a> · ` : ''}Owner: ${esc(co.ownerName || '?')} (${esc(co.ownerEmail || 'no email')}) · signed up ${fmtDate(co.createdAt)} · ${co.jobs} jobs</p>
        ${co.reviewNote ? `<p class="small muted">Note: ${esc(co.reviewNote)}</p>` : ''}</div>
      <div class="row">${co.status !== 'approved' ? `<button type="button" class="btn btn-primary btn-sm" data-decide="approved" data-id="${co.id}">${icon('check')}Approve</button>` : ''}
        ${co.status === 'pending' ? `<button type="button" class="btn btn-outline btn-sm" data-decide="rejected" data-id="${co.id}">Reject</button>` : ''}
        ${co.status === 'approved' ? `<button type="button" class="btn btn-danger btn-sm" data-decide="suspended" data-id="${co.id}">Suspend</button>` : ''}</div>
    </div></article>`).join('') : emptyState({ iconName: 'building', title: 'No companies here' });
  main.addEventListener('click', async (e) => {
    const st = e.target.closest('[data-st]');
    if (st) { navigate(`/admin/companies${qs({ status: st.dataset.st })}`); return; }
    const d = e.target.closest('[data-decide]');
    if (!d) return;
    const note = d.dataset.decide === 'approved' ? '' : window.prompt('Optional note to the employer (why):', '') ?? null;
    if (note === null) return;
    try { await busy(d, () => api.post(`/admin/companies/${d.dataset.id}/review`, { decision: d.dataset.decide, note })); toast('Saved.'); adminCompanies(ctx); } catch (err) { toastError(err); }
  });
}

export async function adminJobs(ctx) {
  setTitle('Jobs'); const main = frame('app'); setTopbarTitle('Jobs');
  let status = ctx.query.get('status') || '';
  let q = '';
  main.innerHTML = `<div class="view">${head('Admin', 'Jobs', 'Every listing, from every source. Remove anything that shouldn’t be on the site.')}
    <div class="row"><input class="input" style="max-width:340px" type="search" placeholder="Search title or company" id="q" aria-label="Search title or company"><select class="input" style="max-width:200px" id="st" aria-label="Filter by status">${[['', 'All statuses'], ['open', 'Open'], ['pending_review', 'Pending review'], ['closed', 'Closed'], ['removed', 'Removed'], ['draft', 'Draft']].map(([v, l]) => `<option value="${v}" ${v === status ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <div id="list"></div></div>`;
  main.querySelector('h1').focus({ preventScroll: true });
  const load = async () => {
    const rows = await api.get(`/admin/jobs${qs({ q, status })}`);
    main.querySelector('#list').innerHTML = rows.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Job</th><th>Source</th><th>Status</th><th>Why it’s listed</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>
      ${rows.map((j) => `<tr><td><a href="/jobs/${j.id}"><strong>${esc(j.title)}</strong></a><br><span class="muted small">${esc(j.companyName)} · ${esc(j.location || j.workplace)}</span></td><td>${esc(PROVIDER[j.source] || j.source)}</td><td>${statusBadge(j.status)}</td><td class="small muted">${esc(j.eligibilityReason)}</td>
        <td>${j.status === 'removed' ? `<button type="button" class="btn btn-outline btn-sm" data-set="open" data-id="${j.id}">Restore</button>` : `<button type="button" class="btn btn-danger btn-sm" data-set="removed" data-id="${j.id}">Remove</button>`}</td></tr>`).join('')}
    </tbody></table></div>` : emptyState({ iconName: 'briefcase', title: 'No jobs match' });
  };
  load();
  main.querySelector('#q').addEventListener('input', debounce((e) => { q = e.target.value.trim(); load(); }, 300));
  main.querySelector('#st').addEventListener('change', (e) => { status = e.target.value; load(); });
  main.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-set]');
    if (b) { try { await busy(b, () => api.post(`/admin/jobs/${b.dataset.id}/status`, { status: b.dataset.set })); toast(b.dataset.set === 'removed' ? 'Job removed from the site.' : 'Job restored.'); load(); } catch (err) { toastError(err); } }
  });
}

export async function adminOutbox() {
  setTitle('Email outbox'); const main = frame('app'); setTopbarTitle('Email outbox');
  main.innerHTML = `<div class="view">${head('Admin', 'Email outbox', 'Every email the site sends. Without SMTP settings, emails are marked “logged” and kept here so you can test reminders, confirmations and password resets.')}<div id="list" class="stack"></div></div>`;
  main.querySelector('h1').focus({ preventScroll: true });
  const rows = await api.get('/admin/outbox');
  main.querySelector('#list').innerHTML = rows.length ? rows.map((m) => `<details class="box"><summary><span class="row" style="display:inline-flex">${statusBadge(m.status)} <strong>${esc(m.subject)}</strong> <span class="muted small">to ${esc(m.toEmail)} · ${timeAgo(m.createdAt)}</span></span></summary>
    <div><pre class="mail">${esc(m.textBody).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" data-native>$1</a>')}</pre>${m.lastError ? `<p class="small" style="color:var(--danger)">${esc(m.lastError)}</p>` : ''}</div></details>`).join('') : emptyState({ iconName: 'mail', title: 'No emails yet' });
}
