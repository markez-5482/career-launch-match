// Saved jobs and the application tracker (pipeline, follow-ups, notes, history).
import { api } from '../api.js';
import { session } from '../state.js';
import { frame, setTopbarTitle, updateCounts } from '../layout.js';
import { navigate } from '../router.js';
import {
  esc, icon, setTitle, emptyState, fmtDate, daysUntil, fromISODate, toISODate, plural, STATUS_LABEL, toast, toastError,
  openModal, closeModal, formData, showErrors, busy, confirmDialog, timeAgo,
} from '../ui.js';
import { jobCard, bindJobActions } from '../components/jobs.js';

export async function savedPage() {
  setTitle('Saved jobs');
  const main = frame('app');
  setTopbarTitle('Saved jobs');
  main.innerHTML = `<div class="view">
    <div class="page-head"><div><p class="eyebrow">Saved jobs</p><h1 tabindex="-1">Keep your best options together</h1><p>We’ll remind you a few days before any of these close.</p></div></div>
    <h2 class="sr-only">Your saved jobs</h2><div class="grid-2" id="savedList"><div class="skeleton" style="height:180px"></div></div></div>`;
  main.querySelector('h1').focus({ preventScroll: true });
  const box = main.querySelector('#savedList');
  const ids = await api.get('/me/saved');
  if (!ids.length) {
    box.outerHTML = emptyState({ iconName: 'bookmark', title: 'No saved jobs yet', text: 'Tap the bookmark on any job to keep it here.', actions: '<a class="btn btn-primary" href="/jobs">Find jobs</a>' });
    return;
  }
  const jobs = (await Promise.all(ids.map((id) => api.get(`/jobs/${id}`).catch(() => null)))).filter(Boolean);
  box.innerHTML = jobs.map((j) => jobCard({ ...j, locations: j.locations.map((l) => l.label), summary: j.summary || j.description?.slice(0, 200) })).join('');
  box.addEventListener('click', (e) => { const c = e.target.closest('[data-job]'); if (c && !e.target.closest('a,button')) navigate(`/jobs/${c.dataset.job}`); });
  bindJobActions(box, {
    getJob: (id) => api.get(`/jobs/${id}`),
    onChange: (id, patch) => { if (patch.saved === false) box.querySelector(`[data-job="${id}"]`)?.remove(); if (!box.children.length) savedPage(); },
  });
}

const STATUSES = ['interested', 'applied', 'interview', 'offer', 'rejected', 'withdrawn'];

function dueBadge(a) {
  const closed = ['offer', 'rejected', 'withdrawn'].includes(a.status);
  if (!a.nextActionOn) return closed ? '' : `<span class="due">${icon('calendar')}No follow-up set</span>`;
  const n = daysUntil(fromISODate(a.nextActionOn));
  const when = fmtDate(a.nextActionOn);
  const note = a.nextActionNote ? `${esc(a.nextActionNote)} · ` : '';
  if (n < 0) return `<span class="due due-late">${icon('clock')}${note}Overdue · ${when}</span>`;
  if (n === 0) return `<span class="due due-soon">${icon('clock')}${note}Today</span>`;
  if (n <= 3) return `<span class="due due-soon">${icon('clock')}${note}In ${plural(n, 'day', 'days')} · ${when}</span>`;
  return `<span class="due">${icon('calendar')}${note}${when}</span>`;
}

function sortApps(a, b) {
  const closed = (x) => ['offer', 'rejected', 'withdrawn'].includes(x.status);
  if (closed(a) !== closed(b)) return closed(a) ? 1 : -1;
  if (a.nextActionOn && b.nextActionOn) return a.nextActionOn.localeCompare(b.nextActionOn);
  if (a.nextActionOn || b.nextActionOn) return a.nextActionOn ? -1 : 1;
  return new Date(b.updatedAt) - new Date(a.updatedAt);
}

async function editApplication(existing, resumes) {
  const a = existing || { status: 'interested' };
  const custom = !a.jobId;
  const in7 = toISODate(new Date(Date.now() + 7 * 86400000));
  return openModal(`
    <form class="modal-inner" novalidate>
      <header class="modal-head"><div><p class="eyebrow">Application tracker</p><h2>${existing ? 'Update application' : 'Track a job you found elsewhere'}</h2>
        ${existing && !custom ? `<p class="muted small">${esc(a.title)} · ${esc(a.companyName)}</p>` : ''}</div>
        <button type="button" class="icon-btn sm plain" data-close aria-label="Close">${icon('x')}</button></header>
      <div class="modal-body">
        ${custom ? `<label class="field"><span>Job title</span><input name="title" value="${esc(a.title || '')}" maxlength="200" placeholder="e.g. IT Specialist (Pathways intern)"></label>
          <div class="form-grid"><label class="field"><span>Organization</span><input name="companyName" value="${esc(a.companyName || '')}" maxlength="200"></label>
          <label class="field"><span>Location</span><input name="locationLabel" value="${esc(a.locationLabel || '')}" maxlength="200"></label></div>
          <label class="field"><span>Posting link <span class="hint">(optional)</span></span><input name="link" value="${esc(a.link || '')}" placeholder="https://www.usajobs.gov/job/…"></label>` : ''}
        <div class="form-grid">
          <label class="field"><span>Status</span><select name="status">${STATUSES.map((s) => `<option value="${s}" ${s === a.status ? 'selected' : ''}>${STATUS_LABEL[s]}</option>`).join('')}</select></label>
          <label class="field"><span>Resume used</span><select name="resumeId"><option value="">None</option>${resumes.map((r) => `<option value="${r.id}" ${r.id === a.resumeId ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}</select></label>
        </div>
        <div class="form-grid">
          <label class="field"><span>Next step date</span><input type="date" name="nextActionOn" value="${esc(a.nextActionOn || '')}"><span class="hint">We’ll remind you that day. <button type="button" class="link-btn" data-in7>In 1 week</button></span></label>
          <label class="field"><span>Next step</span><input name="nextActionNote" value="${esc(a.nextActionNote || '')}" maxlength="300" placeholder="e.g. Email the recruiter"></label>
        </div>
        <label class="field"><span>Notes</span><textarea name="notes" maxlength="5000" placeholder="Contacts, interview prep, documents to send…">${esc(a.notes || '')}</textarea></label>
        <p class="form-error" hidden></p>
      </div>
      <footer class="modal-foot"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="submit" class="btn btn-primary">${existing ? 'Save changes' : 'Add to tracker'}</button></footer>
    </form>`, {
    onOpen: (dlg) => {
      const form = dlg.querySelector('form');
      dlg.querySelector('[data-in7]').addEventListener('click', () => { form.nextActionOn.value = in7; if (!form.nextActionNote.value) form.nextActionNote.value = 'Follow up with the recruiter'; });
      (form.title || form.status).focus();
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const d = formData(form);
        const body = { ...d, resumeId: d.resumeId ? Number(d.resumeId) : null, nextActionOn: d.nextActionOn || null, nextActionNote: d.nextActionNote || null };
        try {
          const saved = await busy(form.querySelector('[type=submit]'), () => (existing ? api.patch(`/me/applications/${existing.id}`, body) : api.post('/me/applications', body)), 'Saving…');
          closeModal(dlg, saved);
        } catch (err) { showErrors(form, err); }
      });
    },
  });
}

export async function trackerPage(ctx) {
  setTitle('Application tracker');
  const main = frame('app');
  setTopbarTitle('Application tracker');
  main.innerHTML = `<div class="view">
    <div class="page-head"><div><p class="eyebrow">Application tracker</p><h1 tabindex="-1">Know what happens next</h1><p>Every application from interest to decision, with reminders when it’s time to follow up.</p></div>
      <div class="page-actions"><a class="btn btn-outline" href="/api/me/applications.csv" data-native download>${icon('download')}Export CSV</a><button type="button" class="btn btn-primary" data-add>${icon('plus')}Track a job</button></div></div>
    <div class="pipeline" id="pipeline" role="group" aria-label="Filter by status"></div>
    <p class="muted" id="trackSummary"></p>
    <h2 class="sr-only">Your applications</h2><div class="track-list" id="trackList"></div></div>`;
  main.querySelector('h1').focus({ preventScroll: true });
  let apps = await api.get('/me/applications');
  const resumes = await api.get('/me/resumes').catch(() => []);
  let filter = 'all';
  const highlight = Number(ctx.query.get('app') || 0);

  const render = () => {
    const counts = Object.fromEntries(STATUSES.map((s) => [s, apps.filter((a) => a.status === s).length]));
    main.querySelector('#pipeline').innerHTML = [['all', 'All', apps.length], ['interested', 'Interested', counts.interested], ['applied', 'Applied', counts.applied], ['interview', 'Interview', counts.interview], ['offer', 'Offer', counts.offer], ['rejected', 'Closed', counts.rejected + counts.withdrawn]]
      .map(([k, l, n]) => `<button type="button" class="stage s-${k}" data-filter="${k}" aria-pressed="${filter === k}"><strong>${n}</strong><span>${l}</span></button>`).join('');
    const active = apps.filter((a) => !['offer', 'rejected', 'withdrawn'].includes(a.status));
    const due = active.filter((a) => a.nextActionOn && daysUntil(fromISODate(a.nextActionOn)) <= 3).length;
    main.querySelector('#trackSummary').textContent = apps.length ? `${plural(active.length, 'active application', 'active applications')}${due ? ` · ${plural(due, 'follow-up', 'follow-ups')} due within 3 days` : ''}` : '';
    const list = apps.filter((a) => filter === 'all' || a.status === filter || (filter === 'rejected' && a.status === 'withdrawn')).sort(sortApps);
    const box = main.querySelector('#trackList');
    if (!apps.length) {
      box.innerHTML = emptyState({ iconName: 'list', title: 'Your tracker is empty', text: 'Apply or tap “Track” on any job, or add a job you found somewhere else.', actions: `<a class="btn btn-outline" href="/jobs">Find jobs</a><button type="button" class="btn btn-primary" data-add>${icon('plus')}Track a job</button>` });
      return;
    }
    if (!list.length) { box.innerHTML = emptyState({ iconName: 'list', title: 'Nothing here yet', text: 'Change an application’s status and it will show up here.' }); return; }
    box.innerHTML = list.map((a) => `
      <article class="track-card s-${a.status}${a.id === highlight ? ' highlight' : ''}" id="app-${a.id}" aria-labelledby="at-${a.id}">
        <div>
          <h3 id="at-${a.id}">${a.jobId ? `<a href="/jobs/${a.jobId}" style="color:inherit">${esc(a.title)}</a>` : esc(a.title)}</h3>
          <p class="job-org">${esc([a.companyName, a.locationLabel].filter(Boolean).join(' · '))}${a.viaPlatform ? ' · <span class="chip chip-success" style="padding:1px 8px">Sent with quick apply</span>' : ''}</p>
          <div class="track-meta">
            <label class="sr-only" for="st-${a.id}">Status for ${esc(a.title)}</label>
            <select class="status-select" id="st-${a.id}" data-status="${a.id}">${STATUSES.map((s) => `<option value="${s}" ${s === a.status ? 'selected' : ''}>${STATUS_LABEL[s]}</option>`).join('')}</select>
            ${dueBadge(a)}
            ${a.jobStatus === 'closed' && a.status === 'interested' ? '<span class="chip chip-danger">Posting closed</span>' : ''}
            ${a.resumeLabel ? `<span class="chip">${icon('file')}${esc(a.resumeLabel)}</span>` : ''}
          </div>
          ${a.employerStatus && a.employerStatus !== 'new' ? `<div class="employer-said">${icon('building')}${esc(a.companyName)}: ${esc({ reviewing: 'reviewing your application', interview: 'wants to interview you', offer: 'made you an offer', declined: 'not moving forward' }[a.employerStatus] || a.employerStatus)}</div>` : ''}
          ${a.notes ? `<p class="track-notes">${esc(a.notes)}</p>` : ''}
          <details style="margin-top:10px"><summary class="small muted" style="cursor:pointer" data-history="${a.id}">History · updated ${timeAgo(a.updatedAt)}</summary><ul class="timeline" id="hist-${a.id}"></ul></details>
        </div>
        <div class="track-actions">
          ${a.link ? `<a class="icon-btn sm" href="${esc(a.link)}" target="_blank" rel="noopener" aria-label="Open posting" title="Open posting">${icon('external')}</a>` : ''}
          <button type="button" class="icon-btn sm" data-edit="${a.id}" aria-label="Edit ${esc(a.title)}" title="Edit">${icon('edit')}</button>
          ${a.viaPlatform ? '' : `<button type="button" class="icon-btn sm" data-del="${a.id}" aria-label="Remove ${esc(a.title)}" title="Remove">${icon('trash')}</button>`}
        </div>
      </article>`).join('');
    if (highlight) main.querySelector(`#app-${highlight}`)?.scrollIntoView({ block: 'center' });
  };
  render();

  const replace = (a) => { apps = apps.map((x) => (x.id === a.id ? a : x)); render(); };
  main.addEventListener('change', async (e) => {
    const sel = e.target.closest('[data-status]');
    if (!sel) return;
    try {
      const a = await api.patch(`/me/applications/${sel.dataset.status}`, { status: sel.value });
      replace(a);
      document.getElementById(`st-${a.id}`)?.focus();
      toast(a.status === 'offer' ? `Congratulations on the offer from ${a.companyName || 'them'}! 🎉` : a.status === 'applied' && a.nextActionOn ? `Marked applied. Follow-up reminder set for ${fmtDate(a.nextActionOn)}.` : `Moved to ${STATUS_LABEL[a.status]}`);
    } catch (err) { toastError(err); render(); }
  });
  main.addEventListener('click', async (e) => {
    const f = e.target.closest('[data-filter]');
    if (f) { filter = f.dataset.filter; render(); return; }
    if (e.target.closest('[data-add]')) {
      const a = await editApplication(null, resumes);
      if (a) { apps.unshift(a); if (session.me?.counts) session.me.counts.applications += 1; updateCounts(); render(); toast(`Added ${a.title} to your tracker`); }
      return;
    }
    const ed = e.target.closest('[data-edit]');
    if (ed) { const a = await editApplication(apps.find((x) => x.id === Number(ed.dataset.edit)), resumes); if (a) { replace(a); toast('Application updated'); } return; }
    const del = e.target.closest('[data-del]');
    if (del) {
      const a = apps.find((x) => x.id === Number(del.dataset.del));
      if (await confirmDialog({ title: 'Remove from tracker?', text: `${a.title} and its notes will be deleted.`, confirm: 'Remove', danger: true })) {
        try { await api.del(`/me/applications/${a.id}`); apps = apps.filter((x) => x.id !== a.id); if (session.me?.counts) session.me.counts.applications -= 1; updateCounts(); render(); toast('Removed'); } catch (err) { toastError(err); }
      }
      return;
    }
    const h = e.target.closest('[data-history]');
    if (h) {
      const ul = main.querySelector(`#hist-${h.dataset.history}`);
      if (ul.dataset.loaded) return;
      ul.dataset.loaded = '1';
      const events = await api.get(`/me/applications/${h.dataset.history}/events`).catch(() => []);
      const text = (ev) => ev.kind === 'created' ? `Added as ${STATUS_LABEL[ev.toStatus] || ev.toStatus}` : ev.kind === 'status' ? `${STATUS_LABEL[ev.fromStatus] || ev.fromStatus} → ${STATUS_LABEL[ev.toStatus] || ev.toStatus}` : ev.detail || ev.kind;
      ul.innerHTML = events.map((ev) => `<li><strong>${esc(text(ev))}</strong> · ${new Date(ev.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</li>`).join('') || '<li>No history yet</li>';
    }
  });
}
