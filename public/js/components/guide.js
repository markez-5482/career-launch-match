// Step-by-step guide. Dims the page, puts a bright outline around one thing at a time,
// and explains it in a small card with Back / Next. Steps can wait for the student to click
// the highlighted thing, or for something to appear (like "resume uploaded"), then move on by themselves.
import { esc, icon } from '../ui.js';

/**
 * A step: {
 *   target?: CSS selector | () => Element[]   (no target = a centered message)
 *   title, text, do?: short instruction ("Click the highlighted job")
 *   advanceOnClick?: true      move on when the highlighted thing is clicked
 *   advanceWhen?: selector     move on when this appears on the page
 *   optional?: true            skip the step if its target isn't on this screen
 *   nextLabel?, wait?: ms to wait for the target (default 4000)
 *   load?: async () => ({ title?, text?, actions? })   filled in just before the step shows
 *   actions?: [{ label, primary?, run? }]   buttons for the last step; the guide closes and run() is called
 *   back?: false               hide the Back button (a "you're done" card has nothing to go back to)
 * }
 */
let current = null;

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const isVisible = (el) => !!el && el.isConnected && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
function find(target) {
  if (!target) return null;
  const list = typeof target === 'function' ? [].concat(target() || []) : [...document.querySelectorAll(target)];
  return list.find(isVisible) || null;
}

export const guideRunning = () => !!current;

export function stopGuide(completed = false, action = null) {
  if (!current) return;
  const g = current;
  current = null;
  g.cleanup();
  g.root.remove();
  document.body.classList.remove('guide-on');
  if (g.returnFocus && document.contains(g.returnFocus)) g.returnFocus.focus({ preventScroll: true });
  g.onDone?.(completed, action);
}

export function startGuide(steps, { onDone, doneLabel = 'Done', skipLabel = 'Skip tour', name = 'Guide', startAt = 0 } = {}) {
  stopGuide(false);
  const root = document.createElement('div');
  root.className = 'guide';
  root.innerHTML = `<div class="guide-shade" hidden></div><div class="guide-spot" hidden></div>
    <div class="guide-tip" role="dialog" aria-modal="false" aria-label="${esc(name)}" tabindex="-1"></div>`;
  document.body.appendChild(root);
  document.body.classList.add('guide-on'); // moves pop-up messages out of the guide's way
  const shade = root.querySelector('.guide-shade');
  const spot = root.querySelector('.guide-spot');
  const tip = root.querySelector('.guide-tip');

  const first = Math.min(Math.max(0, startAt), steps.length - 1); // a guide picked up partway has nothing to go back to
  const g = { root, onDone, returnFocus: document.activeElement, i: -1, el: null, token: 0, raf: 0, stepCleanup: null, actions: [] };
  current = g;

  // Keep the outline and the card glued to the target while the page scrolls or changes size
  const place = () => {
    if (current !== g) return;
    const el = g.el && g.el.isConnected ? g.el : null;
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const tw = Math.min(380, vw - 24);
    tip.style.width = `${tw}px`;
    if (!el) {
      spot.hidden = true;
      shade.hidden = false;
      tip.style.left = `${Math.round((vw - tw) / 2)}px`;
      tip.style.top = `${Math.max(12, Math.round((vh - tip.offsetHeight) / 2))}px`;
    } else {
      shade.hidden = true;
      spot.hidden = false;
      const r = el.getBoundingClientRect();
      const pad = 6;
      Object.assign(spot.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
      const th = tip.offsetHeight;
      const below = r.bottom + pad + 12;
      const above = r.top - pad - 12 - th;
      let top;
      if (below + th <= vh - 12) top = below;
      else if (above >= 12) top = above;
      else top = r.top > vh / 2 ? 12 : vh - th - 12; // big target: put the card where there's more room
      let left = r.left + r.width / 2 - tw / 2;
      left = Math.max(12, Math.min(left, vw - tw - 12));
      tip.style.left = `${Math.round(left)}px`;
      tip.style.top = `${Math.round(Math.max(12, top))}px`;
    }
    g.raf = requestAnimationFrame(place);
  };

  const render = (i, total, step) => {
    const last = i === total - 1;
    g.actions = last && step.actions?.length ? step.actions : [];
    const buttons = g.actions.length
      ? g.actions.map((a, k) => `<button type="button" class="btn ${a.primary ? 'btn-primary' : 'btn-outline'} btn-sm" data-g="act" data-k="${k}">${esc(a.label)}</button>`).join('')
      : `<button type="button" class="btn btn-primary btn-sm" data-g="next">${esc(last ? doneLabel : step.nextLabel || 'Next')}</button>`;
    tip.innerHTML = `
      <p class="guide-count">${total > 1 ? `Step ${i + 1} of ${total}` : esc(name)}</p>
      <h3 class="guide-title">${esc(step.title)}</h3>
      <p class="guide-text">${esc(step.text)}</p>
      ${step.do ? `<p class="guide-do">${icon('arrow')}<span>${esc(step.do)}</span></p>` : ''}
      <div class="guide-actions">
        ${last ? '' : `<button type="button" class="btn btn-ghost btn-sm" data-g="skip">${esc(skipLabel)}</button>`}
        <span class="spacer"></span>
        ${i > first && step.back !== false ? '<button type="button" class="btn btn-outline btn-sm" data-g="back">Back</button>' : ''}
        ${buttons}
      </div>
      <div class="guide-dots" aria-hidden="true">${total > 1 ? steps.map((_, k) => `<span class="${k === i ? 'on' : k < i ? 'past' : ''}"></span>`).join('') : ''}</div>`;
    (tip.querySelector('[data-g="next"], [data-g="act"].btn-primary') || tip.querySelector('[data-g]'))?.focus({ preventScroll: true });
  };

  const show = async (i, dir = 1) => {
    if (current !== g) return;
    if (i < first) i = first;
    if (i >= steps.length) return stopGuide(true);
    g.stepCleanup?.(); g.stepCleanup = null;
    const token = ++g.token;
    const step = steps[i];
    g.i = i;
    g.el = null;
    let el = null;
    if (step.target) {
      // Wait a moment for pages that are still loading
      tip.innerHTML = '<p class="guide-text muted">One moment…</p>';
      const until = Date.now() + (step.wait ?? (step.optional ? 1500 : 4000));
      while (!(el = find(step.target)) && Date.now() < until) { await sleep(120); if (token !== g.token || current !== g) return; }
      if (!el && step.optional) return show(i + dir, dir);
      if (el) {
        const r = el.getBoundingClientRect();
        if (r.top < 70 || r.bottom > window.innerHeight - 20) el.scrollIntoView({ block: 'center', behavior: reduceMotion() ? 'auto' : 'smooth' });
      }
    }
    let view = step;
    if (step.load) {
      if (!step.target) tip.innerHTML = '<p class="guide-text muted">One moment…</p>';
      let extra = {};
      try { extra = (await step.load()) || {}; } catch { /* show the step as written */ }
      if (token !== g.token || current !== g) return;
      view = { ...step, ...extra };
    }
    g.el = el;
    render(i, steps.length, view);

    const offs = [];
    if (el && step.advanceOnClick) {
      const onClick = (e) => { if (el.contains(e.target)) setTimeout(() => { if (token === g.token) show(i + 1); }, 450); };
      document.addEventListener('click', onClick, true);
      offs.push(() => document.removeEventListener('click', onClick, true));
    }
    if (step.advanceWhen) {
      const timer = setInterval(() => { if (token === g.token && find(step.advanceWhen)) { clearInterval(timer); show(i + 1); } }, 250);
      offs.push(() => clearInterval(timer));
    }
    g.stepCleanup = () => offs.forEach((f) => f());
  };

  tip.addEventListener('click', (e) => {
    const b = e.target.closest('[data-g]');
    if (!b) return;
    if (b.dataset.g === 'next') show(g.i + 1, 1);
    else if (b.dataset.g === 'act') stopGuide(true, g.actions[Number(b.dataset.k)] || null);
    else if (b.dataset.g === 'back') show(g.i - 1, -1);
    else stopGuide(false);
  });
  const onKey = (e) => {
    if (current !== g) return;
    if (e.key === 'Escape') { e.preventDefault(); stopGuide(false); return; }
    if (!tip.contains(document.activeElement)) return; // don't steal arrow keys while someone is typing
    if (e.key === 'ArrowRight') show(g.i + 1, 1);
    if (e.key === 'ArrowLeft') show(g.i - 1, -1);
  };
  document.addEventListener('keydown', onKey);

  g.cleanup = () => {
    g.stepCleanup?.();
    cancelAnimationFrame(g.raf);
    document.removeEventListener('keydown', onKey);
  };
  g.raf = requestAnimationFrame(place);
  show(first);
}
