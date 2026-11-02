// Applies the saved light/dark choice before the page paints (prevents a flash).
try {
  var t = localStorage.getItem('clm.theme');
  if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
} catch (e) { /* storage blocked */ }

