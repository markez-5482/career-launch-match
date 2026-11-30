// Profile adjuster: details, preferences, skills and saved resumes (with skill auto-fill).
import { api } from '../api.js';
import { getMeta, refreshMe } from '../state.js';
import { frame, setTopbarTitle } from '../layout.js';
import { esc, icon, setTitle, formData, showErrors, clearErrors, busy, toast, toastError, initials, confirmDialog, fmtDate, openModal, $, $$ } from '../ui.js';

export async function profilePage(ctx) {
  setTitle('Profile & resumes');
  const main = frame('app');
  setTopbarTitle('Profile & resumes');
  main.innerHTML = '<div class="skeleton" style="height:600px"></div>';
  const [meta, profile, resumes] = await Promise.all([getMeta(), api.get('/me/profile'), api.get('/me/resumes')]);
  let p = profile;
  let skillIds = p.skills.map((s) => s.id);
  const skillSource = new Map(p.skills.map((s) => [s.id, s.source]));
  const skillById = new Map(meta.skills.map((s) => [s.id, s]));
  const years = []; for (let y = new Date().getFullYear() - 4; y <= new Date().getFullYear() + 6; y++) years.push(y);

  main.innerHTML = `<div class="view">
    <div class="page-head"><div><p class="eyebrow">Your profile</p><h1 tabindex="-1">Tell us what you’re looking for</h1><p>Your profile powers every match score and the jobs we show near you. Employers see it only when you apply to them.</p></div></div>
    ${ctx.query.get('welcome') ? `<div class="banner banner-success"><span class="banner-icon">${icon('sparkle')}</span><p><strong>Welcome to Career Launch Match!</strong> Start with your resume. We’ll read your skills from it. Then add your ZIP code to see jobs near you.</p></div>` : ''}
    <div class="profile-grid">
      <div class="stack" style="gap:20px">
        <section class="card" id="resumes" aria-labelledby="h-res">
          <div class="section-head"><div><h2 id="h-res">Resumes</h2><p>Keep up to 10 versions (PDF or Word). Your default is used for quick apply.</p></div></div>
          <label class="dropzone" id="drop">
            ${icon('upload')}<strong>Upload a resume</strong><span class="muted small">Drag a PDF or .docx here, or click to choose · up to 5 MB</span>
            <input type="file" id="resumeFile" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" class="sr-only">
          </label>
          <div id="found" style="margin-top:14px" hidden></div>
          <ul class="resume-list" id="resumeList" style="margin-top:14px"></ul>
        </section>

        <form class="card form" id="profileForm" novalidate aria-labelledby="h-det">
          <h2 id="h-det" style="font-size:1.15rem">Profile details</h2>
          <div class="form-grid">
            <label class="field"><span>Full name</span><input name="fullName" value="${esc(p.fullName)}" autocomplete="name" maxlength="100"></label>
            <label class="field"><span>Headline <span class="hint">(optional)</span></span><input name="headline" value="${esc(p.headline)}" maxlength="140" placeholder="e.g. CS junior who loves data"></label>
            <label class="field"><span>School</span><input name="school" value="${esc(p.school)}" maxlength="150" placeholder="Your college or university"></label>
            <label class="field"><span>Major</span><input name="major" value="${esc(p.major)}" maxlength="120" placeholder="e.g. Computer Science"></label>
            <label class="field"><span>Degree</span><select name="degreeLevel"><option value="">Select</option>${meta.degreeLevels.map(([v, l]) => `<option value="${v}" ${v === p.degreeLevel ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
            <label class="field"><span>Graduation year</span><select name="gradYear"><option value="">Select</option>${years.map((y) => `<option ${y === p.gradYear ? 'selected' : ''}>${y}</option>`).join('')}</select></label>
          </div>
          <hr class="divider" style="margin:4px 0">
          <h3 style="font-size:1rem">Where and what kind of work</h3>
          <div class="form-grid">
            <label class="field"><span>Home ZIP code</span><input name="zip" value="${esc(p.zip)}" inputmode="numeric" maxlength="5" placeholder="e.g. 30303"><span class="hint" id="zipHint">${esc(p.zipLabel || 'We use this to find jobs near you.')}</span></label>
            <label class="field"><span>How far will you travel?</span><select name="radiusMiles">${[...new Set([...meta.radiusOptions, p.radiusMiles])].sort((a, b) => a - b).map((r) => `<option value="${r}" ${r === p.radiusMiles ? 'selected' : ''}>Within ${r} miles</option>`).join('')}</select></label>
          </div>
          <label class="check"><input type="checkbox" name="openToRemote" ${p.openToRemote ? 'checked' : ''}><span>I’m open to remote jobs</span></label>
          <fieldset class="chip-group"><legend>I’m looking for</legend><div class="chip-options">
            <label class="chip-check"><input type="checkbox" name="jobTypes" value="internship" ${p.jobTypes.includes('internship') ? 'checked' : ''}><span>Internships & co-ops</span></label>
            <label class="chip-check"><input type="checkbox" name="jobTypes" value="entry_level" ${p.jobTypes.includes('entry_level') ? 'checked' : ''}><span>Entry-level jobs</span></label>
          </div></fieldset>
          <fieldset class="chip-group"><legend>Career interests</legend><div class="chip-options">
            ${meta.categories.map((c) => `<label class="chip-check"><input type="checkbox" name="interests" value="${esc(c)}" ${p.interests.includes(c) ? 'checked' : ''}><span>${esc(c)}</span></label>`).join('')}
          </div></fieldset>
          <hr class="divider" style="margin:4px 0">
          <h3 style="font-size:1rem">Contact & links <span class="hint">(shared only with employers you apply to)</span></h3>
          <div class="form-grid">
            <label class="field"><span>Phone</span><input name="phone" value="${esc(p.phone)}" autocomplete="tel" maxlength="30"></label>
            <label class="field"><span>LinkedIn</span><input name="linkedinUrl" value="${esc(p.linkedinUrl)}" placeholder="linkedin.com/in/you" maxlength="300"></label>
            <label class="field span-2"><span>Portfolio or GitHub</span><input name="portfolioUrl" value="${esc(p.portfolioUrl)}" placeholder="github.com/you" maxlength="300"></label>
          </div>
          <p class="form-error" hidden></p>
          <div class="form-actions"><button type="submit" class="btn btn-primary btn-lg">Save profile</button><span class="muted small" id="savedNote"></span></div>
        </form>

        <section class="card" aria-labelledby="h-sk">
          <div class="section-head"><div><h2 id="h-sk">Skills</h2><p>Skills from your resume are purple. Changes save automatically.</p></div><span class="chip" id="skillCount"></span></div>
          <div class="suggest">
            <div class="tag-input" id="skillBox"><span id="skillTags" style="display:contents"></span>
              <input id="skillInput" role="combobox" aria-expanded="false" aria-controls="skillSuggest" aria-autocomplete="list" placeholder="Type a skill, e.g. Excel" autocomplete="off" aria-label="Add a skill"></div>
            <ul class="suggest-list" id="skillSuggest" role="listbox" hidden></ul>
          </div>
        </section>
      </div>
      <aside class="card summary-card" id="summary" aria-label="Profile summary"></aside>
    </div>
  </div>`;
  main.querySelector('h1').focus({ preventScroll: true });
  if (location.hash === '#resumes') main.querySelector('#resumes').scrollIntoView({ block: 'start' });

  // ---------- Summary ----------
  const renderSummary = () => {
    const c = p.completeness;
    main.querySelector('#summary').innerHTML = `
      <div class="summary-top"><span class="avatar avatar-lg">${esc(initials(p.fullName, 'ME'))}</span>
        <div><h2>${esc(p.fullName)}</h2><p class="muted small">${esc([p.major, p.school].filter(Boolean).join(' · ') || p.headline || 'Add your school and major')}</p></div></div>
      <div class="progress-wrap">
        <div class="progress-label"><span>Profile ${c.pct}% complete</span><span class="muted">${c.checks.filter((x) => x.done).length} of ${c.checks.length}</span></div>
        <div class="progress" role="progressbar" aria-label="Profile completeness" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${c.pct}"><span style="width:${c.pct}%"></span></div>
        <ul class="checklist">${c.checks.map((x) => `<li class="${x.done ? 'done' : ''}"><span class="dot">${x.done ? icon('check') : ''}</span>${esc(x.label)}${x.done ? '<span class="sr-only"> (done)</span>' : ''}</li>`).join('')}</ul>
      </div>
      <div class="progress-wrap"><a class="btn btn-outline btn-block" href="/jobs">${icon('compass')}See my matches</a></div>`;
  };
  renderSummary();

  // ---------- Profile form ----------
  const form = main.querySelector('#profileForm');
  const zipInput = form.querySelector('[name=zip]');
  zipInput.addEventListener('change', async () => {
    const v = zipInput.value.trim();
    const hint = main.querySelector('#zipHint');
    if (!/^\d{5}$/.test(v)) { hint.textContent = v ? 'Enter 5 digits' : 'We use this to find jobs near you.'; return; }
    try { const z = await api.get(`/zip/${v}`); hint.textContent = `${z.city}, ${z.state}`; } catch { hint.textContent = 'We don’t recognize that ZIP code.'; }
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(form);
    const d = formData(form);
    const body = { ...d, gradYear: d.gradYear ? Number(d.gradYear) : null, radiusMiles: Number(d.radiusMiles), jobTypes: d.jobTypes, interests: d.interests, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone };
    try {
      p = await busy(form.querySelector('[type=submit]'), () => api.put('/me/profile', body), 'Saving…');
      renderSummary();
      try { if (p.zip) localStorage.setItem('clm.zip', p.zip); } catch { /* ignore */ }
      main.querySelector('#savedNote').textContent = `Saved ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
      toast('Profile saved. Your matches are updated.', { action: 'See matches', onAction: () => { history.pushState({}, '', '/jobs'); dispatchEvent(new PopStateEvent('popstate')); } });
      refreshMe();
    } catch (err) { showErrors(form, err); }
  });

  // ---------- Skills ----------
  const input = main.querySelector('#skillInput');
  const list = main.querySelector('#skillSuggest');
  let options = [];
  let active = -1;
  const renderTags = () => {
    main.querySelector('#skillTags').innerHTML = skillIds.map((id) => {
      const s = skillById.get(id);
      return s ? `<span class="tag${skillSource.get(id) === 'resume' ? ' from-resume' : ''}">${esc(s.name)}<button type="button" data-remove-skill="${id}" aria-label="Remove ${esc(s.name)}">${icon('x')}</button></span>` : '';
    }).join('');
    main.querySelector('#skillCount').textContent = `${skillIds.length} skill${skillIds.length === 1 ? '' : 's'}`;
  };
  renderTags();
  const saveSkills = async () => {
    try { p = await api.put('/me/profile/skills', { skillIds }); renderSummary(); } catch (err) { toastError(err); }
  };
  const showSuggest = () => {
    const term = input.value.trim().toLowerCase();
    const have = new Set(skillIds);
    options = term ? meta.skills.filter((s) => !have.has(s.id) && s.name.toLowerCase().includes(term))
      .sort((a, b) => Number(!a.name.toLowerCase().startsWith(term)) - Number(!b.name.toLowerCase().startsWith(term)) || a.name.localeCompare(b.name)).slice(0, 8) : [];
    active = options.length ? 0 : -1;
    list.innerHTML = options.length ? options.map((s, i) => `<li role="option" id="sk-opt-${s.id}" data-add-skill="${s.id}" aria-selected="${i === active}">${esc(s.name)}<small>${esc(s.category)}</small></li>`).join('')
      : term ? '<li aria-disabled="true"><span class="muted">No matching skill. Try another word.</span></li>' : '';
    list.hidden = !term;
    input.setAttribute('aria-expanded', String(!list.hidden));
    input.setAttribute('aria-activedescendant', options[active] ? `sk-opt-${options[active].id}` : '');
  };
  const addSkill = (id) => {
    if (!skillIds.includes(id)) { skillIds.push(id); skillSource.set(id, 'manual'); renderTags(); saveSkills(); }
    input.value = ''; showSuggest(); input.focus();
  };
  input.addEventListener('input', showSuggest);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!options.length) return;
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
      $$('[role=option]', list).forEach((li, i) => li.setAttribute('aria-selected', String(i === active)));
      input.setAttribute('aria-activedescendant', `sk-opt-${options[active].id}`);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (options[active]) addSkill(options[active].id);
    } else if (e.key === 'Escape') { list.hidden = true; input.setAttribute('aria-expanded', 'false'); }
    else if (e.key === 'Backspace' && !input.value && skillIds.length) { skillIds.pop(); renderTags(); saveSkills(); }
  });
  input.addEventListener('blur', () => setTimeout(() => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); }, 150));
  list.addEventListener('mousedown', (e) => { const li = e.target.closest('[data-add-skill]'); if (li) { e.preventDefault(); addSkill(Number(li.dataset.addSkill)); } });
  main.querySelector('#skillBox').addEventListener('click', (e) => {
    const rm = e.target.closest('[data-remove-skill]');
    if (rm) { skillIds = skillIds.filter((id) => id !== Number(rm.dataset.removeSkill)); renderTags(); saveSkills(); input.focus(); return; }
    if (e.target === e.currentTarget) input.focus();
  });

  // ---------- Resumes ----------
  let resumeRows = resumes;
  const renderResumes = () => {
    main.querySelector('#resumeList').innerHTML = resumeRows.map((r) => `
      <li class="resume-item ${r.mimeType.includes('word') ? 'docx' : ''}">
        <span class="file-icon">${icon('file')}</span>
        <div><strong>${esc(r.label)} ${r.isDefault ? '<span class="default-pill">DEFAULT</span>' : ''}</strong>
          <span class="muted small">${esc(r.originalFilename)} · ${Math.max(1, Math.round(r.sizeBytes / 1024))} KB · added ${fmtDate(r.createdAt)}${r.textLength < 50 ? ' · <span style="color:var(--warn)">couldn’t read text (scanned?)</span>' : ` · ${r.extractedSkillIds.length} skills found`}</span></div>
        <div class="row" style="gap:6px">
          ${r.textLength >= 50 ? `<button type="button" class="btn btn-outline btn-sm" data-review="${r.id}">${icon('sparkle')}Resume check</button>` : ''}
          <a class="icon-btn sm" href="/api/me/resumes/${r.id}/file" target="_blank" rel="noopener" aria-label="View ${esc(r.label)}" title="View">${icon('external')}</a>
          ${r.isDefault ? '' : `<button type="button" class="icon-btn sm" data-default="${r.id}" aria-label="Make ${esc(r.label)} the default" title="Make default">${icon('star')}</button>`}
          <button type="button" class="icon-btn sm" data-rename="${r.id}" aria-label="Rename ${esc(r.label)}" title="Rename">${icon('edit')}</button>
          <button type="button" class="icon-btn sm" data-del-resume="${r.id}" aria-label="Delete ${esc(r.label)}" title="Delete">${icon('trash')}</button>
        </div>
      </li>`).join('');
  };
  renderResumes();
  const reloadResumes = async () => { resumeRows = await api.get('/me/resumes'); renderResumes(); p = await api.get('/me/profile'); renderSummary(); };

  const showFound = (res) => {
    const box = main.querySelector('#found');
    const fields = Object.entries(res.suggestedFields || {});
    if (!res.readable) {
      box.hidden = false;
      box.innerHTML = `<div class="banner banner-warn"><span class="banner-icon">${icon('info')}</span><p>Saved, but we couldn’t read the text. It may be a scanned image. Employers can still open it; add your skills below by hand.</p></div>`;
      return;
    }
    if (!res.suggestedSkills.length && !fields.length) {
      box.hidden = false;
      box.innerHTML = `<div class="banner banner-success"><span class="banner-icon">${icon('check')}</span><p>Resume saved. Your profile already has every skill we found in it${res.alreadyHave ? ` (${res.alreadyHave})` : ''}.</p><button type="button" class="btn btn-outline btn-sm" data-review="${res.id}">${icon('sparkle')}Run resume check</button></div>`;
      box.querySelector('[data-review]').addEventListener('click', () => openReview(res.id));
      return;
    }
    const label = { phone: 'Phone', linkedinUrl: 'LinkedIn', portfolioUrl: 'Portfolio / GitHub' };
    box.hidden = false;
    box.innerHTML = `<form class="found-skills" id="foundForm">
      <h3>${icon('sparkle')} We found ${res.suggestedSkills.length} new skill${res.suggestedSkills.length === 1 ? '' : 's'} in your resume</h3>
      <p class="muted small" style="margin-bottom:10px">Uncheck anything that doesn’t fit, then add them to your profile.</p>
      <div class="chip-options">${res.suggestedSkills.map((s) => `<label class="chip-check"><input type="checkbox" name="skill" value="${s.id}" checked><span>${esc(s.name)}</span></label>`).join('')}</div>
      ${fields.length ? `<div class="stack" style="gap:6px;margin-top:12px">${fields.map(([k, v]) => `<label class="check"><input type="checkbox" name="field" value="${k}" checked><span>Add ${label[k]}: <strong>${esc(v)}</strong></span></label>`).join('')}</div>` : ''}
      <div class="row" style="margin-top:14px"><button type="submit" class="btn btn-primary">Add to my profile</button><button type="button" class="btn btn-ghost" data-dismiss-found>Skip</button></div>
    </form>`;
    box.querySelector('[data-dismiss-found]').addEventListener('click', () => { box.hidden = true; });
    box.querySelector('#foundForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.currentTarget;
      const chosen = $$('[name=skill]:checked', f).map((x) => Number(x.value));
      const chosenFields = Object.fromEntries($$('[name=field]:checked', f).map((x) => [x.value, res.suggestedFields[x.value]]));
      try {
        p = await busy(f.querySelector('[type=submit]'), () => api.post(`/me/resumes/${res.id}/apply`, { skillIds: chosen, fields: chosenFields }), 'Adding…');
        skillIds = p.skills.map((s) => s.id);
        p.skills.forEach((s) => skillSource.set(s.id, s.source));
        renderTags(); renderSummary();
        for (const [k, v] of Object.entries(chosenFields)) { const el = form.querySelector(`[name=${k}]`); if (el && !el.value) el.value = v; }
        box.innerHTML = `<div class="banner banner-success"><span class="banner-icon">${icon('check')}</span><p>Added ${chosen.length} skill${chosen.length === 1 ? '' : 's'} to your profile. Your match scores are updated.</p><button type="button" class="btn btn-outline btn-sm" data-review="${res.id}">${icon('sparkle')}Run resume check</button></div>`;
        box.querySelector('[data-review]').addEventListener('click', () => openReview(res.id));
        refreshMe();
      } catch (err) { toastError(err); }
    });
  };

  async function openReview(resumeId) {
    let r;
    try { r = await api.get(`/me/resumes/${resumeId}/review`); } catch (err) { toastError(err); return; }
    const tier = r.score >= 85 ? 'great' : r.score >= 65 ? 'good' : r.score >= 45 ? 'fair' : 'low';
    const todo = r.checks.filter((c) => !c.ok);
    await openModal(`<div class="modal-inner">
      <header class="modal-head"><div><p class="eyebrow">Resume check</p><h2>${esc(r.resumeLabel)}</h2></div><button type="button" class="icon-btn sm plain" data-close aria-label="Close">${icon('x')}</button></header>
      <div class="modal-body">
        <div class="score-panel"><div class="score score-${tier} score-xl" role="img" aria-label="Resume score ${r.score} out of 100"><span class="ring" style="--p:${r.score}"><b>${r.score}</b></span></div>
          <div><strong>${esc(r.label)}</strong><p>${todo.length ? `Fix the ${todo.length} item${todo.length === 1 ? '' : 's'} below to strengthen it.` : 'Nice work. Your resume covers everything we check for.'} We found ${r.skillCount} skill${r.skillCount === 1 ? '' : 's'} and ${r.words} words.</p></div></div>
        <ul class="checklist">${r.checks.map((c) => `<li class="${c.ok ? 'done' : ''}"><span class="dot">${c.ok ? icon('check') : ''}</span><span><strong>${esc(c.label)}</strong>${c.tip ? `<br><span class="muted small">${esc(c.tip)}</span>` : ''}</span></li>`).join('')}</ul>
        ${r.inDemand.skills.length ? `<hr class="divider" style="margin:6px 0"><h3 style="font-size:1rem">Skills employers are asking for</h3>
          <p class="muted small">Most common in open ${esc(r.inDemand.basedOn.join(', '))} jobs on Career Launch Match, and not on your profile yet.</p>
          <ul class="stack" style="gap:8px;list-style:none;margin:6px 0 0;padding:0">${r.inDemand.skills.map((s) => `<li class="row"><span class="spacer"><strong>${esc(s.name)}</strong> <span class="muted small">· in ${s.share}% of these jobs</span></span>
            <a class="btn btn-ghost btn-sm" href="${esc(s.learnUrl)}" target="_blank" rel="noopener">Learn it ${icon('external')}</a>
            <button type="button" class="btn btn-outline btn-sm" data-have="${s.id}">I have this</button></li>`).join('')}</ul>` : ''}
        <p class="muted small">This check looks for what U.S. employers expect on student resumes. It doesn’t judge your experience. Only you can decide what to include.</p>
      </div>
      <footer class="modal-foot"><button type="button" class="btn btn-primary" data-close>Done</button></footer></div>`, {
      onOpen: (dlg) => dlg.addEventListener('click', (e) => {
        const b = e.target.closest('[data-have]');
        if (!b) return;
        const sid = Number(b.dataset.have);
        if (!skillIds.includes(sid)) { skillIds.push(sid); skillSource.set(sid, 'manual'); renderTags(); saveSkills(); }
        b.outerHTML = `<span class="chip chip-success">${icon('check')}Added</span>`;
      }),
    });
  }

  const upload = async (file) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return toast('That file is over 5 MB.', { error: true });
    const fd = new FormData();
    fd.append('file', file);
    const drop = main.querySelector('#drop');
    drop.style.opacity = '.6';
    drop.querySelector('strong').textContent = 'Reading your resume…';
    try {
      const res = await api.post('/me/resumes', fd);
      await reloadResumes();
      showFound(res);
      toast('Resume uploaded.');
      refreshMe();
    } catch (err) { toastError(err); } finally {
      drop.style.opacity = '';
      drop.querySelector('strong').textContent = 'Upload a resume';
      main.querySelector('#resumeFile').value = '';
    }
  };
  main.querySelector('#resumeFile').addEventListener('change', (e) => upload(e.target.files[0]));
  const drop = main.querySelector('#drop');
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('drag'); }));
  drop.addEventListener('drop', (e) => upload(e.dataTransfer.files[0]));

  main.querySelector('#resumeList').addEventListener('click', async (e) => {
    const rev = e.target.closest('[data-review]');
    if (rev) { openReview(Number(rev.dataset.review)); return; }
    const def = e.target.closest('[data-default]');
    const del = e.target.closest('[data-del-resume]');
    const ren = e.target.closest('[data-rename]');
    try {
      if (def) { await api.patch(`/me/resumes/${def.dataset.default}`, { isDefault: true }); await reloadResumes(); toast('Default resume updated.'); }
      if (ren) {
        const r = resumeRows.find((x) => x.id === Number(ren.dataset.rename));
        const label = window.prompt('Name this resume', r.label);
        if (label && label.trim()) { await api.patch(`/me/resumes/${r.id}`, { label: label.trim() }); await reloadResumes(); }
      }
      if (del) {
        const r = resumeRows.find((x) => x.id === Number(del.dataset.delResume));
        if (await confirmDialog({ title: 'Delete this resume?', text: `“${r.label}” will be permanently deleted. Employers you already sent it to won’t be able to open it anymore.`, confirm: 'Delete', danger: true })) {
          await api.del(`/me/resumes/${r.id}`); await reloadResumes(); toast('Resume deleted.'); refreshMe();
        }
      }
    } catch (err) { toastError(err); }
  });
}
