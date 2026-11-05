// Employer portal: dashboard, job postings, applicants, job feed (API) connection, company profile.
import { api, qs } from '../api.js';
import { session, getMeta, refreshMe } from '../state.js';
import { frame, setTopbarTitle } from '../layout.js';
import { navigate } from '../router.js';
import { esc, icon, setTitle, emptyState, statusBadge, timeAgo, fmtDate, toast, toastError, busy, confirmDialog, formData, showErrors, clearErrors, initials, TYPE_LABEL, WORKPLACE_LABEL } from '../ui.js';
import { renderConnectionForm } from '../components/connectionForm.js';

const head = (eyebrow, title, text, actions = '') => `<div class="page-head"><div><p class="eyebrow">${eyebrow}</p><h1 tabindex="-1">${title}</h1>${text ? `<p>${text}</p>` : ''}</div>${actions ? `<div class="page-actions">${actions}</div>` : ''}</div>`;

function statusBanner(company) {
  if (company.status === 'approved') return '';
  if (company.status === 'pending') return `<div class="banner banner-warn"><span class="banner-icon">${icon('shield')}</span><p><strong>Your company is being reviewed.</strong> You can post jobs and connect your feed now. Everything goes live as soon as we approve ${esc(company.name)}, usually within one business day.</p></div>`;
  return `<div class="banner banner-warn"><span class="banner-icon">${icon('info')}</span><p><strong>Your company account is ${esc(company.status)}.</strong> ${esc(company.reviewNote || 'Contact support for details.')}</p></div>`;
}

export async function employerHome() {
  setTitle('Employer dashboard'); const main = frame('app'); setTopbarTitle('Dashboard');
  main.innerHTML = '<div class="skeleton" style="height:400px"></div>';
  const { company, stats } = await api.get('/employer/me');
  const applicants = await api.get('/employer/applicants');
  main.innerHTML = `<div class="view">${head(esc(company.name), `Welcome, ${esc(session.me.user.fullName.split(' ')[0])}`, 'Reach students and recent graduates who are ready to start.', `<a class="btn btn-primary" href="/employer/jobs/new">${icon('plus')}Post a job</a>`)}
    ${statusBanner(company)}
    <div class="stats">
      <a class="stat-tile" href="/employer/jobs"><strong>${stats.openJobs}</strong><span>live jobs</span></a>
      <a class="stat-tile" href="/employer/jobs"><strong>${stats.pendingJobs}</strong><span>drafts / awaiting approval</span></a>
      <a class="stat-tile" href="/employer/applicants"><strong>${stats.applicants}</strong><span>applicants</span></a>
      <a class="stat-tile" href="/employer/applicants"><strong>${stats.newApplicants}</strong><span>new, not yet reviewed</span></a>
    </div>
    <div class="grid-2">
      <section class="card"><div class="section-head"><h2>Newest applicants</h2><a class="btn btn-outline btn-sm" href="/employer/applicants">See all</a></div>
        ${applicants.length ? `<div class="stack" style="gap:10px">${applicants.slice(0, 5).map((a) => `<a class="row" href="/employer/applicants?jobId=${a.jobId}" style="text-decoration:none;color:inherit"><span class="avatar">${esc(initials(a.fullName))}</span><span class="spacer"><strong>${esc(a.fullName)}</strong><br><span class="muted small">${esc(a.title)} · ${timeAgo(a.appliedAt)}</span></span>${a.employerStatus === 'new' ? '<span class="chip chip-primary">New</span>' : ''}</a>`).join('')}</div>` : '<p class="muted">No applicants yet. Students apply with one click to jobs you post here.</p>'}</section>
      <section class="card"><h2 style="font-size:1.1rem;margin-bottom:12px">Two ways to list jobs</h2>
        <ul class="setup-list">
          <li>${icon('edit')}<span><strong>Post jobs here</strong><br><span class="muted small">Write a listing and students quick-apply with their saved resume. <a href="/employer/jobs/new">Post a job</a></span></span></li>
          <li>${icon('plug')}<span><strong>Connect your job feed</strong><br><span class="muted small">Already on Greenhouse or Lever, or have your own jobs API? Connect it and we import your internships and entry-level roles automatically. <a href="/employer/feeds">Connect a feed</a></span></span></li>
        </ul></section>
    </div></div>`;
  main.querySelector('h1').focus({ preventScroll: true });
}

export async function employerJobs() {
  setTitle('Job postings'); const main = frame('app'); setTopbarTitle('Job postings');
  main.innerHTML = `<div class="view">${head('Employer', 'Job postings', 'Jobs you posted here and jobs imported from your feed.', `<a class="btn btn-primary" href="/employer/jobs/new">${icon('plus')}Post a job</a>`)}<div id="list"></div></div>`;
  main.querySelector('h1').focus({ preventScroll: true });
  const jobs = await api.get('/employer/jobs');
  const box = main.querySelector('#list');
  box.innerHTML = jobs.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Job</th><th>Status</th><th>Closes</th><th class="num">Applicants</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>
    ${jobs.map((j) => `<tr><td><strong>${['open', 'closed'].includes(j.status) ? `<a href="/jobs/${j.id}">${esc(j.title)}</a>` : esc(j.title)}</strong><br><span class="muted small">${TYPE_LABEL[j.jobType]} · ${WORKPLACE_LABEL[j.workplace]}${j.location ? ` · ${esc(j.location)}` : ''}${j.source !== 'employer' ? ' · from your feed' : ''}</span></td>
      <td>${statusBadge(j.status, j.status === 'pending_review' ? 'Awaiting approval' : null)}</td><td>${j.closesAt ? fmtDate(j.closesAt) : '-'}</td>
      <td class="num">${j.applyMethod === 'in_platform' ? `<a href="/employer/applicants?jobId=${j.id}">${j.applicants}</a>` : '<span class="muted small">external</span>'}</td>
      <td><div class="row" style="justify-content:flex-end">${j.source === 'employer' ? `<a class="btn btn-outline btn-sm" href="/employer/jobs/${j.id}/edit">Edit</a>` : ''}${['open', 'pending_review', 'draft'].includes(j.status) ? `<button type="button" class="btn btn-ghost btn-sm" data-close-job="${j.id}">Close</button>` : ''}</div></td></tr>`).join('')}
  </tbody></table></div>` : emptyState({ iconName: 'briefcase', title: 'No jobs yet', text: 'Post your first internship or entry-level role. It takes about five minutes.', actions: '<a class="btn btn-primary" href="/employer/jobs/new">Post a job</a>' });
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-close-job]');
    if (b && await confirmDialog({ title: 'Close this job?', text: 'It will stop taking applications and disappear from search.', confirm: 'Close job' })) {
      try { await api.post(`/employer/jobs/${b.dataset.closeJob}/close`); toast('Job closed.'); employerJobs(); } catch (err) { toastError(err); }
    }
  });
}

export async function employerJobForm(ctx) {
  const editing = ctx.params.id ? Number(ctx.params.id) : null;
  setTitle(editing ? 'Edit job' : 'Post a job'); const main = frame('app'); setTopbarTitle(editing ? 'Edit job' : 'Post a job');
  const meta = await getMeta();
  const j = editing ? await api.get(`/employer/jobs/${editing}`) : { jobType: 'internship', workplace: 'onsite', applyMethod: 'in_platform', payPeriod: 'hour' };
  main.innerHTML = `<div class="view" style="max-width:860px">${head('Employer', editing ? 'Edit job' : 'Post an internship or entry-level job', 'Career Launch Match only lists roles students and recent grads can realistically get: internships, co-ops and jobs needing 0–2 years of experience.')}
    <form class="card form" novalidate>
      <label class="field"><span>Job title</span><input name="title" value="${esc(j.title || '')}" maxlength="150" placeholder="e.g. Marketing Intern (Summer 2027)"></label>
      <div class="form-grid">
        <label class="field"><span>Job type</span><select name="jobType"><option value="internship" ${j.jobType === 'internship' ? 'selected' : ''}>Internship / co-op</option><option value="entry_level" ${j.jobType === 'entry_level' ? 'selected' : ''}>Entry level (0–2 years)</option></select></label>
        <label class="field"><span>Career field</span><select name="category"><option value="">Choose</option>${meta.categories.map((c) => `<option ${c === j.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
        <label class="field"><span>Workplace</span><select name="workplace">${Object.entries(WORKPLACE_LABEL).map(([v, l]) => `<option value="${v}" ${v === j.workplace ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="field" data-zip><span>Job location ZIP code</span><input name="zip" value="${esc(j.zip || '')}" inputmode="numeric" maxlength="5"><span class="hint">Students search by distance from home.</span></label>
      </div>
      <label class="field"><span>Description</span><textarea name="description" rows="10" maxlength="20000" placeholder="What the intern will do, what they’ll learn, who should apply (majors, skills), schedule and dates.">${esc(j.description || '')}</textarea><span class="hint">Mention the skills you want (e.g. Excel, Python, social media). We use them to match students.</span></label>
      <div class="form-grid">
        <label class="field"><span>Pay from <span class="hint">(optional)</span></span><input name="payMin" type="number" min="0" step="0.01" value="${esc(j.payMin ?? '')}"></label>
        <label class="field"><span>Pay to</span><input name="payMax" type="number" min="0" step="0.01" value="${esc(j.payMax ?? '')}"></label>
        <label class="field"><span>Per</span><select name="payPeriod">${['hour', 'week', 'month', 'year'].map((p) => `<option value="${p}" ${p === j.payPeriod ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
        <label class="field"><span>Applications close <span class="hint">(optional)</span></span><input name="closesOn" type="date" value="${esc(j.closesOn || '')}"></label>
      </div>
      <fieldset class="chip-group"><legend>How should students apply?</legend><div class="stack" style="gap:8px">
        <label class="check"><input type="radio" name="applyMethod" value="in_platform" ${j.applyMethod === 'in_platform' ? 'checked' : ''}><span><strong>Quick apply on Career Launch Match</strong><br><span class="muted small">Students send their saved resume and a note. You review them under Applicants.</span></span></label>
        <label class="check"><input type="radio" name="applyMethod" value="external" ${j.applyMethod === 'external' ? 'checked' : ''}><span><strong>On our own careers site</strong><br><span class="muted small">We send students to your link and remind them to follow up.</span></span></label>
      </div></fieldset>
      <label class="field" data-url><span>Application link</span><input name="applyUrl" value="${esc(j.applyUrl || '')}" placeholder="https://careers.example.com/jobs/123"></label>
      <p class="form-error" hidden></p>
      <div class="form-actions"><button type="submit" class="btn btn-primary btn-lg" data-publish>${editing ? 'Save and publish' : 'Publish job'}</button><button type="submit" class="btn btn-outline" data-draft>Save as draft</button><a class="btn btn-ghost" href="/employer/jobs">Cancel</a></div>
    </form></div>`;
  main.querySelector('h1').focus({ preventScroll: true });
  const form = main.querySelector('form');
  const sync = () => {
    form.querySelector('[data-zip]').hidden = form.workplace.value === 'remote';
    form.querySelector('[data-url]').hidden = form.querySelector('[name=applyMethod]:checked')?.value !== 'external';
  };
  sync();
  form.addEventListener('change', sync);
  let publish = true;
  form.querySelector('[data-draft]').addEventListener('click', () => { publish = false; });
  form.querySelector('[data-publish]').addEventListener('click', () => { publish = true; });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(form);
    const d = formData(form);
    const body = { ...d, category: d.category || null, payMin: d.payMin ? Number(d.payMin) : null, payMax: d.payMax ? Number(d.payMax) : null, payPeriod: d.payMin || d.payMax ? d.payPeriod : null, zip: d.workplace === 'remote' ? '' : d.zip, publish };
    try {
      const r = await busy(e.submitter || form.querySelector('[data-publish]'), () => (editing ? api.put(`/employer/jobs/${editing}`, body) : api.post('/employer/jobs', body)), 'Saving…');
      toast(r.status === 'open' ? 'Your job is live!' : r.status === 'draft' ? 'Draft saved.' : 'Saved. It goes live once your company is approved.');
      navigate('/employer/jobs');
    } catch (err) { showErrors(form, err); }
  });
}

const EMP_STATUS = [['new', 'New'], ['reviewing', 'Reviewing'], ['interview', 'Interview'], ['offer', 'Offer'], ['declined', 'Not moving forward']];

export async function employerApplicants(ctx) {
  setTitle('Applicants'); const main = frame('app'); setTopbarTitle('Applicants');
  const jobId = ctx.query.get('jobId') || '';
  const [jobs, apps] = await Promise.all([api.get('/employer/jobs'), api.get(`/employer/applicants${qs({ jobId })}`)]);
  main.innerHTML = `<div class="view">${head('Employer', 'Applicants', 'Students who quick-applied to your jobs. Changing a status notifies the student.')}
    <div class="row"><label class="sr-only" for="jobFilter">Filter by job</label><select class="input" id="jobFilter" style="max-width:420px"><option value="">All jobs</option>${jobs.filter((j) => j.applyMethod === 'in_platform').map((j) => `<option value="${j.id}" ${String(j.id) === jobId ? 'selected' : ''}>${esc(j.title)} (${j.applicants})</option>`).join('')}</select></div>
    <h2 class="sr-only">Applicants</h2><div class="stack" id="list"></div></div>`;
  main.querySelector('h1').focus({ preventScroll: true });
  main.querySelector('#jobFilter').addEventListener('change', (e) => navigate(`/employer/applicants${qs({ jobId: e.target.value })}`));
  const box = main.querySelector('#list');
  box.innerHTML = apps.length ? apps.map((a) => `<article class="card" aria-labelledby="ap-${a.id}">
    <div class="row" style="align-items:flex-start">
      <span class="avatar avatar-lg">${esc(initials(a.fullName))}</span>
      <div class="spacer">
        <h3 id="ap-${a.id}" style="font-size:1.08rem">${esc(a.fullName)} ${a.employerStatus === 'new' ? '<span class="chip chip-primary">New</span>' : ''}</h3>
        <p class="muted small">${esc([a.major, a.school].filter(Boolean).join(' · ') || 'Student')}${a.gradYear ? ` · Class of ${a.gradYear}` : ''}${a.city ? ` · ${esc(a.city)}, ${esc(a.state)}` : ''}</p>
        <p class="small" style="margin-top:4px">Applied to <strong>${esc(a.title)}</strong> · ${timeAgo(a.appliedAt)}</p>
        <p class="small" style="margin-top:4px"><a href="mailto:${esc(a.email)}">${esc(a.email)}</a>${a.phone ? ` · ${esc(a.phone)}` : ''}${a.linkedinUrl ? ` · <a href="${esc(a.linkedinUrl)}" target="_blank" rel="noopener">LinkedIn</a>` : ''}${a.portfolioUrl ? ` · <a href="${esc(a.portfolioUrl)}" target="_blank" rel="noopener">Portfolio</a>` : ''}</p>
      </div>
      <label class="sr-only" for="es-${a.id}">Status</label>
      <select class="input" style="max-width:220px" id="es-${a.id}" data-emp-status="${a.id}">${EMP_STATUS.map(([v, l]) => `<option value="${v}" ${v === a.employerStatus ? 'selected' : ''}>${l}</option>`).join('')}</select>
    </div>
    ${a.coverNote ? `<blockquote class="note" style="margin:14px 0 0">${icon('mail')}<span>${esc(a.coverNote)}</span></blockquote>` : ''}
    ${a.skills?.length ? `<ul class="chip-list" style="margin-top:12px">${a.skills.slice(0, 14).map((s) => `<li class="skill">${esc(s)}</li>`).join('')}</ul>` : ''}
    <div class="row" style="margin-top:14px">${a.resumeId ? `<a class="btn btn-outline btn-sm" href="/api/employer/applicants/${a.id}/resume" target="_blank" rel="noopener">${icon('file')}Open resume${a.resumeLabel ? ` (${esc(a.resumeLabel)})` : ''}</a>` : '<span class="muted small">Resume was deleted by the student</span>'}</div>
  </article>`).join('') : emptyState({ iconName: 'users', title: 'No applicants yet', text: 'When students quick-apply to your jobs, they’ll appear here.', actions: '<a class="btn btn-primary" href="/employer/jobs/new">Post a job</a>' });
  box.addEventListener('change', async (e) => {
    const s = e.target.closest('[data-emp-status]');
    if (!s) return;
    try { await api.patch(`/employer/applicants/${s.dataset.empStatus}`, { employerStatus: s.value }); toast('Updated. The student has been notified.'); refreshMe(); } catch (err) { toastError(err); }
  });
}

export async function employerFeeds() {
  setTitle('Job feed'); const main = frame('app'); setTopbarTitle('Job feed (API)');
  const [conns, connectors] = await Promise.all([api.get('/employer/connections'), api.get('/employer/connectors')]);
  main.innerHTML = `<div class="view" style="max-width:1000px">${head('Employer', 'Connect your job feed', 'Import your internships and entry-level roles automatically from Greenhouse, Lever or your own jobs API. We only list roles that are open to students, and we always use your company name. New feeds are reviewed before they go live.')}
    <div class="stack" id="existing">${conns.map((c) => `<article class="card card-tight"><div class="row"><div class="spacer"><div class="row"><strong>${esc(c.name)}</strong>${statusBadge(c.status, c.status === 'pending_review' ? 'Waiting for review' : null)}</div>
      <p class="muted small" style="margin-top:4px">${esc(connectors.find((x) => x.provider === c.provider)?.label || c.provider)} · ${c.lastRunAt ? `last checked ${timeAgo(c.lastRunAt)} (${esc(c.lastRunStatus)})` : 'not run yet'}${c.lastError ? ` · ${esc(c.lastError.slice(0, 120))}` : ''}</p></div>
      <button type="button" class="btn btn-danger btn-sm" data-del="${c.id}">${icon('trash')}Remove</button></div></article>`).join('')}</div>
    <section class="card"><h2 style="font-size:1.1rem;margin-bottom:14px">${conns.length ? 'Add another feed' : 'Add your feed'}</h2><div id="formBox"></div></section></div>`;
  main.querySelector('h1').focus({ preventScroll: true });
  renderConnectionForm(main.querySelector('#formBox'), { connectors, mode: 'employer', onSaved: () => employerFeeds() });
  main.querySelector('#existing').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-del]');
    if (b && await confirmDialog({ title: 'Remove this feed?', text: 'Jobs imported from it will be closed.', confirm: 'Remove', danger: true })) {
      try { await api.del(`/employer/connections/${b.dataset.del}`); toast('Feed removed.'); employerFeeds(); } catch (err) { toastError(err); }
    }
  });
}

export async function employerCompany() {
  setTitle('Company profile'); const main = frame('app'); setTopbarTitle('Company profile');
  const { company } = await api.get('/employer/me');
  main.innerHTML = `<div class="view" style="max-width:760px">${head('Employer', esc(company.name), 'Students see this on your job listings.')}${statusBanner(company)}
    <form class="card form" novalidate>
      <label class="field"><span>Website</span><input name="website" value="${esc(company.website || '')}" placeholder="example.com"></label>
      <label class="field"><span>Headquarters ZIP code</span><input name="hqZip" value="${esc(company.hqZip || '')}" inputmode="numeric" maxlength="5"></label>
      <label class="field"><span>About the company</span><textarea name="description" maxlength="3000" placeholder="What you do, your culture, and what interns and new grads can expect.">${esc(company.description || '')}</textarea></label>
      <p class="form-error" hidden></p>
      <div class="form-actions"><button type="submit" class="btn btn-primary">Save</button></div>
    </form></div>`;
  main.querySelector('h1').focus({ preventScroll: true });
  const form = main.querySelector('form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await busy(form.querySelector('[type=submit]'), () => api.put('/employer/company', formData(form)), 'Saving…'); toast('Company profile saved.'); } catch (err) { showErrors(form, err); }
  });
}
