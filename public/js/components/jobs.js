// Job cards, job details and the apply / save / track actions shared by several pages.
import { api } from '../api.js';
import { session, refreshMe, role } from '../state.js';
import { updateCounts } from '../layout.js';
import {
  esc, icon, orgLogo, scoreBadge, money, closesText, daysUntil, timeAgo, fmtDate, TYPE_LABEL, WORKPLACE_LABEL, STATUS_LABEL,
  toast, toastError, openModal, closeModal, busy, plural,
} from '../ui.js';

export function locationText(job) {
  // Remote jobs just say "Remote" in lists; where the company is based shows once the posting is opened
  if (job.workplace === 'remote') return 'Remote';
  const list = job.locations || [];
  const first = typeof list[0] === 'string' ? list[0] : list[0]?.label;
  if (!first) return job.workplace === 'remote' ? 'Remote' : 'Location not listed';
  const more = (job.locationCount || list.length) - 1;
  return `${first}${more > 0 ? ` + ${more} more` : ''}`;
}

export function jobCard(job, { selected = false, compact = false } = {}) {
  const due = job.closesAt ? daysUntil(new Date(job.closesAt)) : null;
  const isNew = job.postedAt && Date.now() - new Date(job.postedAt).getTime() < 3 * 86400000;
  const pay = money(job.payMin, job.payMax, job.payPeriod);
  const status = job.application?.status;
  return `<article class="job-card" data-job="${job.id}" aria-current="${selected}" aria-labelledby="jt-${job.id}">
    ${isNew ? '<span class="new-tag">NEW</span>' : ''}
    <div class="job-head">
      ${orgLogo(job.companyName)}
      <div>
        <h3><a class="job-title" id="jt-${job.id}" href="/jobs/${job.id}" data-open-job="${job.id}">${esc(job.title)}</a></h3>
        <p class="job-org">${esc(job.companyName)} · ${esc(locationText(job))}${job.distanceMiles != null && job.workplace !== 'remote' ? ` · ${job.distanceMiles} mi` : ''}</p>
      </div>
      ${role() === 'student' ? scoreBadge(job.match) : ''}
    </div>
    ${compact ? '' : `<p class="job-summary">${esc(job.summary || '')}</p>`}
    <ul class="job-meta chip-list" aria-label="Job details">
      <li class="chip ${job.jobType === 'internship' ? 'chip-violet' : 'chip-primary'}">${icon('briefcase')}${TYPE_LABEL[job.jobType]}</li>
      ${job.workplace !== 'onsite' ? `<li class="chip">${icon('pin')}${WORKPLACE_LABEL[job.workplace]}</li>` : ''}
      ${pay ? `<li class="chip">${icon('dollar')}${esc(pay)}</li>` : ''}
      ${job.closesAt ? `<li class="chip ${due !== null && due <= 7 ? 'chip-warn' : ''}">${icon('clock')}${closesText(job.closesAt)}</li>` : ''}
      ${job.applyMethod === 'in_platform' ? `<li class="chip chip-success">${icon('rocket')}Quick apply</li>` : ''}
      ${status ? `<li class="chip chip-success">${icon('check')}${STATUS_LABEL[status]}</li>` : ''}
    </ul>
    ${!compact && job.skills?.length ? `<ul class="chip-list" aria-label="Skills">${job.skills.slice(0, 6).map((s) => `<li class="skill${s.have ? ' skill-have' : ''}">${s.have ? `${icon('check')}<span class="sr-only">You have </span>` : ''}${esc(s.name)}</li>`).join('')}</ul>` : ''}
    ${role() === 'student' ? `<div class="row" style="justify-content:space-between">
      <span class="muted small">${job.postedAt ? `Posted ${timeAgo(job.postedAt)}` : ''}</span>
      <button type="button" class="icon-btn sm${job.saved ? ' is-on' : ''}" data-save="${job.id}" aria-pressed="${!!job.saved}" aria-label="${job.saved ? 'Remove from saved' : 'Save job'}: ${esc(job.title)}" title="${job.saved ? 'Saved' : 'Save'}">${icon('bookmark')}</button>
    </div>` : ''}
  </article>`;
}

// Where the job is, on the opened posting. Remote jobs lead with "Remote" and then say where the company is based.
function detailLocation(job) {
  const labels = (job.locations || []).map((l) => l.label);
  if (job.workplace === 'remote') {
    const based = labels.filter((l) => !/\b(remote|anywhere)\b/i.test(l));
    if (based.length) return `<strong>Remote</strong> · based in ${esc(based.slice(0, 3).join(' · '))}${based.length > 3 ? ` + ${based.length - 3} more` : ''}`;
    return `<strong>${esc(labels.find((l) => /remote/i.test(l)) || 'Remote')}</strong>`;
  }
  const text = labels.slice(0, 3).join(' · ') || WORKPLACE_LABEL[job.workplace];
  return `${esc(text)}${labels.length > 3 ? ` + ${labels.length - 3} more` : ''}${job.distanceMiles != null ? ` · ${job.distanceMiles} miles from you` : ''}`;
}

function factorsHtml(match) {
  return `<div class="factors">${match.parts.map((f) => `<div class="factor">
    <div class="factor-top"><span>${esc(f.label)}</span><span>${f.points} / ${f.max}</span></div>
    <div class="bar" aria-hidden="true"><span class="${f.points === f.max ? 'full' : ''}" style="width:${(f.points / f.max) * 100}%"></span></div>
    <p>${esc(f.detail)}</p></div>`).join('')}</div>`;
}

function applyButton(job) {
  if (job.status !== 'open') return '<span class="chip chip-danger">No longer accepting applications</span>';
  const app = job.application;
  if (app && (app.viaPlatform || ['applied', 'interview', 'offer'].includes(app.status))) {
    return `<a class="btn btn-success" href="/tracker?app=${app.id}">${icon('check')}${STATUS_LABEL[app.status]} · View in tracker</a>`;
  }
  if (!session.me?.user) return `<a class="btn btn-primary btn-lg" href="/signup?next=/jobs/${job.id}">${icon('rocket')}Sign up to apply</a>`;
  if (role() !== 'student') return '';
  if (job.applyMethod === 'in_platform') return `<button type="button" class="btn btn-primary btn-lg" data-quick-apply="${job.id}">${icon('rocket')}Quick apply</button>`;
  if (!job.applyUrl) return '';
  const host = (() => { try { return new URL(job.applyUrl).hostname.replace(/^www\./, ''); } catch { return 'employer site'; } })();
  return `<button type="button" class="btn btn-primary btn-lg" data-apply-external="${job.id}">${icon('external')}Apply on ${esc(host.includes('usajobs') ? 'USAJOBS' : host.includes('themuse') ? 'The Muse' : host)}</button>`;
}

export function jobDetailHtml(job, { headingTag = 'h2', showBack = false } = {}) {
  const pay = money(job.payMin, job.payMax, job.payPeriod);
  const due = job.closesAt ? daysUntil(new Date(job.closesAt)) : null;
  const isStudent = role() === 'student';
  const have = job.skills.filter((s) => s.have);
  const missing = job.skills.filter((s) => !s.have);
  return `<article class="jd" data-job-detail="${job.id}">
    <header class="jd-head">
      ${orgLogo(job.companyName, 'lg')}
      <div>
        ${showBack ? `<a href="/jobs" class="btn btn-link btn-sm" style="padding-left:0;margin-bottom:6px">${icon('back')}All jobs</a>` : ''}
        <${headingTag} tabindex="-1">${esc(job.title)}</${headingTag}>
        <p class="job-org" style="font-size:.95rem">${esc(job.companyName)}${job.company?.website ? ` · <a href="${esc(job.company.website)}" target="_blank" rel="noopener">Website</a>` : ''}</p>
        <p class="job-org">${icon('pin')} ${detailLocation(job)}</p>
        <div class="jd-actions">
          ${applyButton(job)}
          ${isStudent ? `<button type="button" class="btn btn-outline${job.saved ? ' is-on' : ''}" data-save="${job.id}" aria-pressed="${!!job.saved}">${icon('bookmark')}${job.saved ? 'Saved' : 'Save'}</button>` : ''}
          ${isStudent && !job.application ? `<button type="button" class="btn btn-ghost" data-track="${job.id}">${icon('plus')}Track</button>` : ''}
        </div>
      </div>
    </header>
    <div class="jd-body">
      ${due !== null && due >= 0 && due <= 7 ? `<div class="banner banner-warn"><span class="banner-icon">${icon('clock')}</span><p><strong>${closesText(job.closesAt)}.</strong> Applications close ${fmtDate(job.closesAt)}. Don’t wait.</p></div>` : ''}
      <div class="eligible-box">${icon('shield')}<div><strong>Open to students and recent grads</strong><span>${esc(job.eligibilityReason)}</span></div></div>
      ${isStudent && job.match ? `<section aria-label="Match score" class="score-panel">
          ${scoreBadge(job.match, true)}
          <div><strong>${job.match.personalized ? `${esc(job.match.label)} · ${job.match.score}%` : 'Not scored yet'}</strong>
          <p>${job.match.personalized ? 'Here’s how your profile adds up for this role.' : 'Add skills, interests or upload a resume to get a real match score.'} <a href="/profile">${job.match.personalized ? 'Improve your profile' : 'Complete your profile'}</a></p></div>
        </section>
        ${job.match.personalized ? `<section><h3>Why this score</h3>${factorsHtml(job.match)}</section>` : ''}` : ''}
      ${job.skills.length ? `<section><h3>Skills in this posting</h3>
        ${isStudent && have.length ? `<p class="small muted" style="margin-bottom:6px">You have</p><ul class="chip-list" style="margin-bottom:12px">${have.map((s) => `<li class="skill skill-have">${icon('check')}${esc(s.name)}</li>`).join('')}</ul>` : ''}
        ${missing.length ? `${isStudent && have.length ? '<p class="small muted" style="margin-bottom:6px">Skills to build or highlight</p>' : ''}<ul class="chip-list">${missing.map((s) => `<li class="skill skill-gap">${esc(s.name)}</li>`).join('')}</ul>` : ''}
      </section>` : ''}
      <section><h3>Key details</h3><div class="facts">
        <div class="fact"><small>Job type</small><strong>${TYPE_LABEL[job.jobType]}</strong></div>
        <div class="fact"><small>Workplace</small><strong>${WORKPLACE_LABEL[job.workplace]}</strong></div>
        <div class="fact"><small>Pay</small><strong>${esc(pay || 'Not listed')}</strong></div>
        <div class="fact"><small>Applications close</small><strong>${job.closesAt ? fmtDate(job.closesAt) : 'Not listed'}</strong></div>
        <div class="fact"><small>Posted</small><strong>${job.postedAt ? fmtDate(job.postedAt) : 'Recently'}</strong></div>
        <div class="fact"><small>Field</small><strong>${esc(job.category || 'General')}</strong></div>
      </div></section>
      <section><h3>About the role</h3><div class="jd-desc">${esc(job.description || job.summary || 'No description provided.')}</div></section>
      ${job.requiredDocuments ? `<section><h3>Documents you may need</h3><div class="jd-desc small">${esc(job.requiredDocuments)}</div></section>` : ''}
      ${job.company?.description ? `<section><h3>About ${esc(job.companyName)}</h3><p class="muted">${esc(job.company.description)}</p></section>` : ''}
      <p class="note">${icon('info')}<span>${job.source === 'usajobs' ? 'Source: USAJOBS (official federal listing). Career Launch Match is not operated or endorsed by the U.S. Office of Personnel Management. Apply through the official announcement.' : job.source === 'themuse' ? 'Source: The Muse. Apply through the original posting.' : job.source === 'sample' ? 'Sample listing for demonstration.' : 'Always apply through the official posting and never pay to apply.'}</span></p>
    </div>
  </article>`;
}

// ---------- Actions ----------
export async function toggleSave(jobId, isSaved) {
  if (isSaved) await api.del(`/me/saved/${jobId}`); else await api.put(`/me/saved/${jobId}`);
  if (session.me?.counts) session.me.counts.saved += isSaved ? -1 : 1;
  updateCounts();
  toast(isSaved ? 'Removed from saved jobs' : 'Saved. We’ll remind you before it closes.');
  return !isSaved;
}

export async function trackJob(jobId) {
  try {
    const a = await api.post('/me/applications', { jobId, status: 'interested' });
    if (session.me?.counts) session.me.counts.applications += 1;
    updateCounts();
    toast('Added to your tracker as Interested', { action: 'View tracker', onAction: () => { window.history.pushState({}, '', `/tracker?app=${a.id}`); window.dispatchEvent(new PopStateEvent('popstate')); } });
    return a;
  } catch (err) {
    if (err.status === 409) { toast('This job is already in your tracker.'); return null; }
    throw err;
  }
}

/** External apply: open the official posting, then ask whether they applied so we can track and remind. */
export async function applyExternal(job) {
  if (/^https?:\/\//i.test(job.applyUrl || '')) window.open(job.applyUrl, '_blank', 'noopener');
  const have = job.skills.filter((s) => s.have).map((s) => s.name);
  const resumes = await api.get('/me/resumes').catch(() => []);
  const def = resumes.find((r) => r.isDefault);
  const answer = await openModal(`
    <div class="modal-inner">
      <header class="modal-head"><div><p class="eyebrow">Apply assist</p><h2>Did you apply to ${esc(job.title)}?</h2></div>
        <button type="button" class="icon-btn sm plain" data-close aria-label="Close">${icon('x')}</button></header>
      <div class="modal-body">
        <p class="muted">We opened the official posting in a new tab. Before you submit there:</p>
        <ul class="checklist">
          <li class="${def ? 'done' : ''}"><span class="dot">${def ? icon('check') : ''}</span>${def ? `Use your resume “${esc(def.label)}”` : '<span>Have a resume ready. <a href="/profile#resumes">Upload one</a></span>'}</li>
          <li class="${have.length ? 'done' : ''}"><span class="dot">${have.length ? icon('check') : ''}</span>${have.length ? `Highlight the skills they asked for: ${esc(have.slice(0, 5).join(', '))}` : 'Mention coursework or projects that match the duties'}</li>
          ${job.requiredDocuments ? `<li><span class="dot"></span>Gather the required documents (transcripts, forms) listed on the posting</li>` : ''}
          ${job.closesAt ? `<li><span class="dot"></span>Submit before ${fmtDate(job.closesAt)}</li>` : ''}
        </ul>
        <p class="muted small">If you mark it as applied, we’ll set a follow-up reminder for one week from today.</p>
      </div>
      <footer class="modal-foot">
        <button type="button" class="btn btn-ghost" data-close>Not yet</button>
        <button type="button" class="btn btn-outline" data-v="interested">Save as Interested</button>
        <button type="button" class="btn btn-primary" data-v="applied">${icon('check')}Yes, I applied</button>
      </footer>
    </div>`, {
    onOpen: (dlg) => dlg.querySelectorAll('[data-v]').forEach((b) => b.addEventListener('click', () => closeModal(dlg, b.dataset.v))),
  });
  if (!answer) return null;
  let app;
  if (job.application) app = await api.patch(`/me/applications/${job.application.id}`, { status: answer });
  else {
    app = await api.post('/me/applications', { jobId: job.id, status: answer, resumeId: def?.id || null });
    if (session.me?.counts) session.me.counts.applications += 1;
  }
  updateCounts();
  toast(answer === 'applied' ? `Nice work! Follow-up reminder set for ${fmtDate(app.nextActionOn)}.` : 'Saved to your tracker as Interested.');
  return app;
}

export async function quickApply(job) {
  const resumes = await api.get('/me/resumes');
  if (!resumes.length) {
    const go = await openModal(`<div class="modal-inner">
      <header class="modal-head"><h2>Add a resume first</h2><button type="button" class="icon-btn sm plain" data-close aria-label="Close">${icon('x')}</button></header>
      <div class="modal-body"><p class="muted">Quick apply sends your saved resume to ${esc(job.companyName)}. Upload a PDF or Word resume to your profile, then come back.</p></div>
      <footer class="modal-foot"><button type="button" class="btn btn-ghost" data-close>Cancel</button><a class="btn btn-primary" href="${role() === 'student' ? '/profile?guide=resume' : '/profile#resumes'}" data-go>Upload a resume</a></footer></div>`,
    { onOpen: (dlg) => dlg.querySelector('[data-go]').addEventListener('click', () => {
      // After the resume is uploaded, the resume walkthrough offers to bring the student back to finish this application
      try { sessionStorage.setItem('clm.applyAfterResume', JSON.stringify({ href: `/jobs/${job.id}?apply=1`, title: job.title })); } catch { /* ignore */ }
      closeModal(dlg, true);
    }) });
    return go ? 'redirect' : null;
  }
  return openModal(`
    <form class="modal-inner" novalidate>
      <header class="modal-head"><div><p class="eyebrow">Quick apply</p><h2>${esc(job.title)}</h2><p class="muted small">${esc(job.companyName)}</p></div>
        <button type="button" class="icon-btn sm plain" data-close aria-label="Close">${icon('x')}</button></header>
      <div class="modal-body">
        <fieldset class="chip-group"><legend>Resume to send</legend>
          <div class="stack" style="gap:8px">${resumes.map((r) => `<label class="check"><input type="radio" name="resumeId" value="${r.id}" ${r.isDefault ? 'checked' : ''}><span><strong>${esc(r.label)}</strong> <span class="muted small">· ${esc(r.originalFilename)}</span></span></label>`).join('')}</div>
        </fieldset>
        <label class="field"><span>Note to the employer <span class="hint">(optional)</span></span>
          <textarea name="coverNote" maxlength="3000" placeholder="One or two sentences on why you're interested and what you'd bring."></textarea></label>
        <p class="muted small">${esc(job.companyName)} will see your name, email, school, major, skills and the resume you choose.</p>
        <p class="form-error" hidden></p>
      </div>
      <footer class="modal-foot"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="submit" class="btn btn-primary">${icon('rocket')}Send application</button></footer>
    </form>`, {
    onOpen: (dlg) => {
      const form = dlg.querySelector('form');
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const data = new FormData(form);
        const btn = form.querySelector('[type=submit]');
        try {
          const app = await busy(btn, () => api.post('/me/applications/quick-apply', { jobId: job.id, resumeId: Number(data.get('resumeId')), coverNote: data.get('coverNote') || '' }), 'Sending…');
          if (!job.application && session.me?.counts) session.me.counts.applications += 1;
          updateCounts();
          closeModal(dlg, app);
          toast(`Application sent to ${job.companyName}! We’ll let you know when they respond.`);
        } catch (err) {
          const fe = form.querySelector('.form-error'); fe.textContent = err.message; fe.hidden = false;
        }
      });
    },
  });
}

const savingNow = new Set();

/** Wire save/apply/track buttons inside `root`. onChange(jobId) lets the page refresh. */
export function bindJobActions(root, { getJob, onChange }) {
  root.addEventListener('click', async (e) => {
    const save = e.target.closest('[data-save]');
    const track = e.target.closest('[data-track]');
    const ext = e.target.closest('[data-apply-external]');
    const quick = e.target.closest('[data-quick-apply]');
    try {
      if (save) {
        e.stopPropagation();
        const id = Number(save.dataset.save);
        if (savingNow.has(id)) return; // a fast double-click would save and unsave in the same moment
        savingNow.add(id);
        let now;
        try { now = await toggleSave(id, save.getAttribute('aria-pressed') === 'true'); } finally { savingNow.delete(id); }
        root.querySelectorAll(`[data-save="${id}"]`).forEach((b) => {
          b.setAttribute('aria-pressed', String(now));
          b.classList.toggle('is-on', now);
          if (b.classList.contains('btn')) b.innerHTML = `${icon('bookmark')}${now ? 'Saved' : 'Save'}`;
          else b.setAttribute('aria-label', now ? 'Remove from saved' : 'Save job');
        });
        onChange?.(id, { saved: now });
      } else if (track) {
        const a = await busy(track, () => trackJob(Number(track.dataset.track)));
        if (a) onChange?.(Number(track.dataset.track), { application: { id: a.id, status: a.status } });
      } else if (ext) {
        const job = await getJob(Number(ext.dataset.applyExternal));
        const a = await applyExternal(job);
        if (a) onChange?.(job.id, { application: { id: a.id, status: a.status } });
      } else if (quick) {
        const job = await getJob(Number(quick.dataset.quickApply));
        const a = await quickApply(job);
        if (a && a !== 'redirect') onChange?.(job.id, { application: { id: a.id, status: a.status, viaPlatform: true } });
      }
    } catch (err) { toastError(err); }
  });
}

export const resultsSummary = (r) => (r.workplace === 'remote'
  ? `${plural(r.total, 'remote job', 'remote jobs')} you can do from anywhere`
  : `${plural(r.total, 'job', 'jobs')}${r.origin ? ` within ${r.origin.radius} miles of ${r.origin.city}, ${r.origin.state} (${r.origin.zip})` : ''}`);
export { refreshMe };
