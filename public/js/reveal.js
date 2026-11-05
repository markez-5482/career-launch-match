// Motion helpers for the Signal theme.
//  • Scroll reveals: anything marked data-reveal fades and rises in when it reaches the screen
//    (data-reveal="scan" wipes in from the left instead). New content is picked up automatically.
//  • stagger(): marks a list's items so they arrive one after another.
//  • Everything shows at once for people who ask their device for less motion, or on old browsers.
const reduce = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let io = null;

function watch(root) {
  if (!io) return;
  const list = root.matches?.('[data-reveal]:not(.is-in)') ? [root] : [];
  root.querySelectorAll?.('[data-reveal]:not(.is-in)').forEach((el) => list.push(el));
  for (const el of list) {
    if (el.dataset.revealWatched) continue;
    el.dataset.revealWatched = '1';
    io.observe(el);
  }
}

export function initReveal() {
  if (!('IntersectionObserver' in window) || reduce()) return; // content simply shows
  document.documentElement.classList.add('js');
  io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.classList.add('is-in');
      io.unobserve(e.target);
      // Big numbers count up as they arrive
      e.target.querySelectorAll('[data-n]').forEach((el) => countUp(el, el.dataset.n, 1100));
    }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
  // Pages are drawn by JavaScript, so watch for new content instead of scanning once
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; watch(document.body); });
  }).observe(document.body, { childList: true, subtree: true });
  watch(document.body);
}

/** Make the children of `box` arrive one after another as they scroll into view. */
export function stagger(box, { every = 6, kind = '' } = {}) {
  if (!box) return;
  [...box.children].forEach((el, i) => {
    if (el.dataset.reveal !== undefined) return;
    el.setAttribute('data-reveal', kind);
    el.style.setProperty('--i', String(i % every));
  });
}

/** Thin signal along the top of the window while a page is loading (only if it takes a moment). */
let routingTimer = 0;
export function routingStart() {
  clearTimeout(routingTimer);
  routingTimer = setTimeout(() => document.documentElement.classList.add('is-routing'), 120);
}
export function routingEnd() {
  clearTimeout(routingTimer);
  document.documentElement.classList.remove('is-routing');
}

/** Switch themes; where the browser supports it, the new theme opens as a circle from the button. */
export function withThemeReveal(button, change) {
  if (!document.startViewTransition || reduce()) { change(); return; }
  const r = button?.getBoundingClientRect();
  if (r) {
    document.documentElement.style.setProperty('--vt-x', `${Math.round(r.left + r.width / 2)}px`);
    document.documentElement.style.setProperty('--vt-y', `${Math.round(r.top + r.height / 2)}px`);
  }
  document.startViewTransition(change);
}

/** Count a number up from zero (used for the big stats). */
export function countUp(el, to, ms = 900) {
  if (!el) return;
  const end = Number(to) || 0;
  if (reduce() || end < 10) { el.textContent = end.toLocaleString(); return; }
  const t0 = performance.now();
  const tick = (t) => {
    const k = Math.min(1, (t - t0) / ms);
    const eased = 1 - (1 - k) ** 3;
    el.textContent = Math.round(end * eased).toLocaleString();
    if (k < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
