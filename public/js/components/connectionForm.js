// The form for adding or editing an outside job API (USAJOBS, The Muse, Greenhouse, Lever, custom JSON),
// with a "Test connection" preview that shows exactly which jobs would be imported and why others are skipped.
import { api } from '../api.js';
import { esc, icon, formData, showErrors, clearErrors, busy, toast, $$, fmtDate } from '../ui.js';

const SCHEDULES = [[60, 'Every hour'], [360, 'Every 6 hours'], [720, 'Every 12 hours'], [1440, 'Once a day'], [10080, 'Once a week']];

function fieldHtml(f, value) {
  const name = `config.${f.key}`;
  const help = f.help ? `<span class="hint">${esc(f.help)}</span>` : '';
  switch (f.type) {
    case 'checkbox': return `<label class="check span-2"><input type="checkbox" name="${name}" ${value ? 'checked' : ''}><span>${esc(f.label)}</span></label>`;
    case 'select': return `<label class="field"><span>${esc(f.label)}</span><select name="${name}">${f.options.map(([v, l]) => `<option value="${esc(v)}" ${String(value ?? '') === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>${help}</label>`;
    case 'multi': return `<fieldset class="chip-group span-2"><legend>${esc(f.label)}</legend><div class="chip-options">${f.options.map(([v, l]) => `<label class="chip-check"><input type="checkbox" name="${name}" value="${esc(v)}" ${(value || []).includes(v) ? 'checked' : ''}><span>${esc(l)}</span></label>`).join('')}</div>${help}</fieldset>`;
    case 'mapping': return '';
    default: return `<label class="field"><span>${esc(f.label)}</span><input name="${name}" type="${f.type === 'number' ? 'number' : f.type === 'email' ? 'email' : 'text'}" value="${esc(value ?? '')}" placeholder="${esc(f.placeholder || '')}" autocomplete="off">${help}</label>`;
  }
}

function mappingHtml(connector, mapping = {}) {
  if (!connector.mappingKeys) return '';
  return `<details class="box span-2" ${Object.keys(mapping).length ? 'open' : ''}><summary>Field mapping: tell us which field in your API holds each value</summary><div>
    <p class="muted small" style="margin-bottom:10px">Use dot paths for nested fields, like <code>company.name</code> or <code>locations.0.city</code>. Leave blank to use the suggested name.</p>
    <div class="mapping">${connector.mappingKeys.map(([k, label, def]) => `<label class="field"><span>${esc(label)}</span><input name="mapping.${k}" value="${esc(mapping[k] || '')}" placeholder="${esc(def)}" autocomplete="off"></label>`).join('')}</div></div></details>`;
}

function previewHtml(r) {
  return `<div class="stack">
    <div class="preview-sum">
      <span class="chip chip-primary">${r.fetched} job${r.fetched === 1 ? '' : 's'} returned</span>
      <span class="chip chip-success">${icon('check')}${r.eligible} open to students</span>
      <span class="chip">${r.skipped} skipped</span>
      ${r.errors ? `<span class="chip chip-danger">${r.errors} unreadable</span>` : ''}
      ${r.rawSample?.length ? `<button type="button" class="btn btn-outline btn-sm" data-download-sample>${icon('download')}Download sample (${r.rawSample.length} jobs, no key)</button>` : ''}
    </div>
    ${r.previewNote ? `<p class="muted small">${icon('info')} ${esc(r.previewNote)}</p>` : ''}
    ${r.skipReasons.length ? `<div class="note">${icon('info')}<span><strong>Why jobs were skipped:</strong> ${r.skipReasons.map((s) => `${esc(s.reason)} (${s.count})`).join(' · ')}</span></div>` : ''}
    ${r.items.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Job</th><th>Location</th><th>Result</th></tr></thead><tbody>
      ${r.items.map((i) => `<tr><td><strong>${esc(i.title)}</strong><br><span class="muted small">${esc(i.companyName || '')}</span></td>
        <td class="small">${esc(i.location || '')}${i.eligible && !i.geocoded && i.workplace !== 'remote' ? '<br><span class="muted">(no map location)</span>' : ''}${i.postedAt ? `<br><span class="muted">posted ${fmtDate(i.postedAt)}</span>` : ''}</td>
        <td class="small">${i.eligible ? `<span class="ok-cell">✓ ${i.jobType === 'internship' ? 'Internship' : 'Entry level'}</span><br><span class="muted">${esc(i.reason)}${i.skills ? ` · ${i.skills} skills` : ''}${i.closesAt ? ` · closes ${fmtDate(i.closesAt)}` : ''}</span>` : `<span class="no-cell">✕ Skipped</span><br><span class="muted">${esc(i.reason)}</span>`}</td></tr>`).join('')}
    </tbody></table></div>` : '<p class="muted">The API answered but returned no jobs. Try different search settings.</p>'}
  </div>`;
}

/**
 * @param container element to render into
 * @param opts { connectors, connection?, mode: 'admin'|'employer', onSaved(conn) }
 */
export function renderConnectionForm(container, { connectors, connection = null, mode = 'admin', onSaved }) {
  let provider = connection?.provider || null;
  const base = mode === 'admin' ? '/admin/connections' : '/employer/connections';

  const render = () => {
    const c = connectors.find((x) => x.provider === provider);
    const cfg = connection?.config || {};
    container.innerHTML = `
      ${connection ? '' : `<div class="stack" style="margin-bottom:18px"><p class="field-label">1. Choose the kind of API</p><div class="provider-pick" role="group" aria-label="API type">
        ${connectors.map((x) => `<button type="button" data-provider="${x.provider}" aria-pressed="${x.provider === provider}"><strong>${esc(x.label)}</strong><small>${esc(x.description)}</small></button>`).join('')}
      </div></div>`}
      ${c ? `<form class="form" novalidate>
        ${connection ? '' : '<p class="field-label">2. Fill in the details</p>'}
        <div class="form-grid">
          <label class="field span-2"><span>Connection name</span><input name="name" value="${esc(connection?.name || (c.provider === 'usajobs' ? 'USAJOBS: students and recent graduates' : c.provider === 'themuse' ? 'The Muse: internships and entry-level jobs' : ''))}" maxlength="120" placeholder="e.g. Acme careers page"></label>
          ${c.secretFields.length ? `<div class="key-slot span-2"><h3>${icon('shield')}${c.provider === 'usajobs' ? 'Your USAJOBS API key goes here' : c.provider === 'themuse' ? 'API key (optional: it works without one)' : 'API key or password'}</h3>
            <p class="muted small" style="margin-bottom:12px">Stored encrypted in the database and never shown again in full.${c.provider === 'usajobs' ? ' Don’t have one? <a href="https://developer.usajobs.gov/apirequest/" target="_blank" rel="noopener">Request a free key</a>. You can also put it in the .env file as USAJOBS_API_KEY.' : c.provider === 'themuse' ? ' Leave it blank to start. A free key from The Muse only raises how many pages you can load per hour.' : ''}</p>
            <div class="form-grid">${c.secretFields.map((s) => `<label class="field"><span>${esc(s.label)}</span>
              <input name="secret.${s.key}" type="password" autocomplete="new-password" spellcheck="false" placeholder="${connection?.secretMask?.[s.key] ? `Saved (${esc(connection.secretMask[s.key])}). Leave blank to keep it.` : 'Paste it here'}">
              ${s.help ? `<span class="hint">${esc(s.help)}</span>` : ''}</label>`).join('')}
              ${connection?.secretSaved ? '<label class="check span-2"><input type="checkbox" name="clearSecret"><span>Remove the saved key</span></label>' : ''}
            </div></div>` : ''}
          ${c.configFields.map((f) => fieldHtml(f, cfg[f.key] ?? f.default ?? (f.type === 'multi' && c.provider === 'usajobs' ? ['student', 'graduates'] : undefined))).join('')}
          ${mappingHtml(c, cfg.mapping)}
          <label class="field"><span>Check for new jobs</span><select name="scheduleMinutes">${SCHEDULES.filter(([m]) => mode === 'admin' || m >= 360).map(([m, l]) => `<option value="${m}" ${m === (connection?.scheduleMinutes || (c.provider === 'usajobs' || c.provider === 'themuse' ? 720 : 1440)) ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        </div>
        ${c.docsUrl ? `<p class="small muted">${icon('info')} <a href="${esc(c.docsUrl)}" target="_blank" rel="noopener">${esc(c.label)} documentation</a></p>` : ''}
        <p class="form-error" hidden></p>
        <div class="form-actions">
          <button type="button" class="btn btn-outline" data-test>${icon('play')}Test connection</button>
          <button type="submit" class="btn btn-primary">${connection ? 'Save changes' : mode === 'admin' ? 'Save connection' : 'Submit for review'}</button>
          <span class="muted small">Testing doesn’t save anything.</span>
        </div>
        <div id="previewOut" aria-live="polite"></div>
      </form>` : ''}`;
  };

  const collect = (form) => {
    const c = connectors.find((x) => x.provider === provider);
    const d = formData(form);
    const config = {};
    for (const f of c.configFields) {
      if (f.type === 'mapping') continue;
      const name = `config.${f.key}`;
      if (f.type === 'checkbox') config[f.key] = !!d[name];
      else if (f.type === 'multi') config[f.key] = $$(`[name="${name}"]:checked`, form).map((x) => x.value);
      else if (f.type === 'number') { if (d[name] !== '') config[f.key] = Number(d[name]); }
      else config[f.key] = d[name] ?? '';
    }
    if (c.mappingKeys) config.mapping = Object.fromEntries(c.mappingKeys.map(([k]) => [k, d[`mapping.${k}`] || '']).filter(([, v]) => v));
    const secret = Object.fromEntries(c.secretFields.map((s) => [s.key, d[`secret.${s.key}`] || '']).filter(([, v]) => v));
    return { name: d.name, provider, config, secret, clearSecret: !!d.clearSecret, scheduleMinutes: Number(d.scheduleMinutes) };
  };

  render();
  container.addEventListener('click', async (e) => {
    const pick = e.target.closest('[data-provider]');
    if (pick) { provider = pick.dataset.provider; render(); container.querySelector('[name=name]')?.focus(); return; }
    const test = e.target.closest('[data-test]');
    if (test) {
      const form = container.querySelector('form');
      clearErrors(form);
      const body = collect(form);
      const out = container.querySelector('#previewOut');
      try {
        const r = await busy(test, () => api.post(`${base}/preview`, { provider: body.provider, config: body.config, secret: body.secret, connectionId: connection?.id }), 'Testing…');
        out.innerHTML = `<hr class="divider"><h3 style="font-size:1rem;margin-bottom:10px">Test results</h3>${previewHtml(r)}`;
        out.querySelector('[data-download-sample]')?.addEventListener('click', () => {
          const blob = new Blob([JSON.stringify({ provider: body.provider, testedAt: new Date().toISOString(), summary: { fetched: r.fetched, eligible: r.eligible, skipped: r.skipped, skipReasons: r.skipReasons }, sample: r.rawSample }, null, 2)], { type: 'application/json' });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = `${body.provider}-sample-${new Date().toISOString().slice(0, 10)}.json`;
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        });
        out.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch (err) { out.innerHTML = ''; showErrors(form, err); }
    }
  });
  container.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    clearErrors(form);
    const body = collect(form);
    try {
      const saved = await busy(form.querySelector('[type=submit]'), () => (connection
        ? api.put(`${base}/${connection.id}`, body)
        : api.post(base, body)), 'Saving…');
      toast(connection ? 'Connection saved.' : mode === 'admin' ? 'Connection added. It will run within a minute.' : 'Submitted! An admin will review your feed shortly.');
      onSaved?.(saved);
    } catch (err) { showErrors(form, err); }
  });
}
