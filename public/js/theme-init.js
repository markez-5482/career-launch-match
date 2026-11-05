// Applies the light/dark choice before the page paints (prevents a flash).
// Career Launch Match is dark-first: night mode unless the person picked light.
try {
  var t = localStorage.getItem('clm.theme');
  document.documentElement.setAttribute('data-theme', t === 'light' ? 'light' : 'dark');
} catch (e) { document.documentElement.setAttribute('data-theme', 'dark'); }
