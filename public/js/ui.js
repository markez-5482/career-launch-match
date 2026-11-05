// Shared UI helpers: escaping, icons, formatting, toasts, dialogs, forms.
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const icon = (name, cls = '') => `<svg class="i ${cls}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

export function initials(name, fallback = '•') {
  const w = String(name || '').trim().split(/\s+/).filter((x) => /^[a-z0-9]/i.test(x));
  if (!w.length) return fallback;
  return (w[0][0] + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase();
}
export const hueFor = (s) => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };
export const orgLogo = (name, cls = '') => `<span class="org-logo ${cls}" style="--h:${hueFor(name)}" aria-hidden="true">${esc(initials(name))}</span>`;

const DAY = 86400000;
const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
export const daysUntil = (d) => Math.round((startOfDay(d) - startOfDay(new Date())) / DAY);
export const fromISODate = (s) => { if (!s) return null; const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
export const toISODate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function fmtDate(v, opts = {}) {
  if (!v) return '';
  const d = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? fromISODate(v) : new Date(v);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined, ...opts });
}
export function timeAgo(v) {
  if (!v) return '';
  const s = (Date.now() - new Date(v).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`;
  const d = Math.floor(s / 86400);
  return d === 1 ? 'yesterday' : d < 30 ? `${d} days ago` : fmtDate(v);
}
export function closesText(v) {
  if (!v) return '';
  const n = daysUntil(new Date(v));
  if (n < 0) return 'Closed';
  if (n === 0) return 'Closes today';
  if (n === 1) return 'Closes tomorrow';
  if (n <= 30) return `Closes in ${n} days`;
  return `Closes ${fmtDate(v)}`;
}
export function money(min, max, period) {
  if (period === 'unpaid') return 'Unpaid';
  if (!min && !max) return '';
  if (!min && max) return `Up to ${money(max, null, period)}`;
  const unit = { hour: '/hr', week: '/wk', month: '/mo', year: '/yr' }[period] || '';
  const f = (n) => (period === 'hour' ? `$${Number(n).toFixed(Number(n) % 1 ? 2 : 0)}` : `$${Math.round(Number(n)).toLocaleString()}`);
  if (min && max && Number(min) !== Number(max)) return `${f(min)}–${f(max)}${unit}`;
  return `${f(min || max)}${unit}`;
}
export const TYPE_LABEL = { internship: 'Internship', entry_level: 'Entry level' };
export const WORKPLACE_LABEL = { onsite: 'On-site', hybrid: 'Hybrid', remote: 'Remote' };
export const STATUS_LABEL = { interested: 'Interested', applied: 'Applied', interview: 'Interview', offer: 'Offer', rejected: 'Rejected', withdrawn: 'Withdrawn' };

export function scoreBadge(match, xl = false) {
  if (!match || !match.personalized) {
    return `<div class="score score-none${xl ? ' score-xl' : ''}" role="img" aria-label="Not scored yet"><span class="ring" style="--p:0"><b>–</b></span><span class="score-label">Not scored yet</span></div>`;
  }
  const tier = match.score >= 80 ? 'great' : match.score >= 60 ? 'good' : match.score >= 40 ? 'fair' : 'low';
  return `<div class="score score-${tier}${xl ? ' score-xl' : ''}" role="img" aria-label="${match.score} percent, ${esc(match.label)}"><span class="ring" style="--p:${match.score}"><b>${match.score}%</b></span><span class="score-label">${esc(match.label)}</span></div>`;
}

export function emptyState({ iconName = 'info', title, text = '', actions = '', level = 3 }) {
  return `<div class="empty"><div class="empty-icon">${icon(iconName)}</div><h${level}${level === 1 ? ' tabindex="-1"' : ''}>${title}</h${level}>${text ? `<p>${text}</p>` : ''}${actions ? `<div class="empty-actions">${actions}</div>` : ''}</div>`;
}

export const statusBadge = (status, label) => `<span class="badge-status st-${esc(status)}">${esc(label || String(status).replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()))}</span>`;

// ---------- Toasts ----------
export function toast(message, opts = {}) {
  const host = $('#toasts');
  const parent = $$('dialog').find((d) => d.open) || document.body;
  if (host.parentElement !== parent) parent.appendChild(host);
  while (host.children.length >= 3) host.firstElementChild.remove();
  const el = document.createElement('div');
  el.className = `toast${opts.error ? ' error' : ''}`;
  el.innerHTML = `<span>${esc(message)}</span>`;
  let timer;
  const dismiss = () => { clearTimeout(timer); el.classList.add('out'); setTimeout(() => el.remove(), 200); };
  if (opts.action) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'toast-action'; b.textContent = opts.action;
    b.addEventListener('click', () => { dismiss(); opts.onAction?.(); });
    el.appendChild(b);
  }
  const x = document.createElement('button');
  x.type = 'button'; x.className = 'toast-close'; x.setAttribute('aria-label', 'Dismiss'); x.innerHTML = icon('x');
  x.addEventListener('click', dismiss);
  el.appendChild(x);
  host.appendChild(el);
  timer = setTimeout(dismiss, opts.action || opts.error ? 7000 : 3800);
}
export const toastError = (err) => toast(err?.message || String(err), { error: true });

// ---------- Dialogs ----------
/**
 * Opens a modal. `render(dialogEl)` should fill the dialog. Returns a promise that resolves with the close value.
 */
export function openModal(html, { wide = false, onOpen } = {}) {
  const dlg = document.createElement('dialog');
  dlg.className = `modal${wide ? ' wide' : ''}`;
  dlg.innerHTML = html;
  document.body.appendChild(dlg);
  const ret = document.activeElement;
  return new Promise((resolve) => {
    dlg.addEventListener('close', () => {
      const host = $('#toasts');
      if (dlg.contains(host)) document.body.appendChild(host);
      resolve(dlg._value !== undefined ? dlg._value : (dlg.returnValue || null));
      dlg.remove();
      if (ret && document.contains(ret)) ret.focus({ preventScroll: true });
    });
    dlg.addEventListener('click', (e) => {
      if (e.target.closest('[data-close]')) { e.preventDefault(); dlg._value = null; dlg.close(); }
    });
    dlg.showModal();
    onOpen?.(dlg);
  });
}
export function closeModal(dlg, value) { dlg._value = value; dlg.close(); }

export async function confirmDialog({ title, text, confirm = 'Confirm', danger = false }) {
  let result = false;
  await openModal(`
    <div class="modal-inner">
      <header class="modal-head"><h2>${esc(title)}</h2><button type="button" class="icon-btn sm plain" data-close aria-label="Close">${icon('x')}</button></header>
      <div class="modal-body"><p class="muted">${esc(text)}</p></div>
      <footer class="modal-foot"><button type="button" class="btn btn-ghost" data-close>Cancel</button>
      <button type="button" class="btn ${danger ? 'btn-danger-solid' : 'btn-primary'}" data-ok>${esc(confirm)}</button></footer>
    </div>`, {
    onOpen: (dlg) => { dlg.querySelector('[data-ok]').addEventListener('click', () => { result = true; dlg.close(); }); dlg.querySelector('[data-ok]').focus(); },
  });
  return result;
}

// ---------- Forms ----------
export function formData(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === 'checkbox') {
      if (form.querySelectorAll(`[name="${CSS.escape(el.name)}"]`).length > 1) { (out[el.name] ||= []); if (el.checked) out[el.name].push(el.value); }
      else out[el.name] = el.checked;
    } else if (el.type === 'radio') { if (el.checked) out[el.name] = el.value; }
    else out[el.name] = el.value;
  }
  return out;
}

export function clearErrors(form) {
  $$('[aria-invalid="true"]', form).forEach((el) => el.removeAttribute('aria-invalid'));
  $$('.field-error', form).forEach((el) => el.remove());
  const fe = $('.form-error', form);
  if (fe) { fe.hidden = true; fe.textContent = ''; }
}

export function showErrors(form, err) {
  clearErrors(form);
  const fields = err?.fields || {};
  let first = null;
  for (const [name, msg] of Object.entries(fields)) {
    const el = form.querySelector(`[name="${CSS.escape(name)}"]`);
    if (!el) continue;
    el.setAttribute('aria-invalid', 'true');
    const p = document.createElement('span');
    p.className = 'field-error';
    p.textContent = msg;
    el.closest('.field')?.appendChild(p);
    first ||= el;
  }
  const fe = $('.form-error', form);
  if (fe) { fe.textContent = err?.message || 'Something went wrong.'; fe.hidden = false; }
  else if (!first) toastError(err);
  (first || fe)?.focus?.();
}

/** Disable a button and show a spinner while `fn` runs */
export async function busy(btn, fn, label) {
  if (!btn) return fn();
  const html = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = `<span class="spinner" aria-hidden="true"></span>${esc(label || btn.textContent.trim())}`;
  try { return await fn(); } finally { if (document.contains(btn)) { btn.disabled = false; btn.innerHTML = html; } }
}

export function setTitle(t) { document.title = t ? `${t} | Career Launch Match` : 'Career Launch Match | Internships and early-career jobs for students'; }
