// Location helpers: ZIP lookups, US state names, and distance math.

export const US_STATES = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware',
  DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa',
  KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota',
  MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey',
  NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon',
  PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah',
  VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming', PR: 'Puerto Rico',
};
const NAME_TO_CODE = Object.fromEntries(Object.entries(US_STATES).map(([c, n]) => [n.toLowerCase(), c]));

export function stateCode(v) {
  if (!v) return null;
  const s = String(v).trim();
  if (s.length === 2 && US_STATES[s.toUpperCase()]) return s.toUpperCase();
  return NAME_TO_CODE[s.toLowerCase()] || null;
}

const EARTH_MILES = 3958.8;
export function milesBetween(lat1, lng1, lat2, lng2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_MILES * Math.asin(Math.min(1, Math.sqrt(a)));
}

export const isZip = (v) => /^\d{5}$/.test(String(v ?? '').trim());

/**
 * Parse a free-text location like "Atlanta, GA", "Denver, Colorado 80202", "Remote", "Washington, DC 20001".
 * Returns { label, city, state, zip, remote }
 */
export function parseLocationText(text) {
  const label = String(text ?? '').replace(/\s+/g, ' ').trim();
  const out = { label: label || 'Location not listed', city: null, state: null, zip: null, remote: false };
  if (!label) return out;
  if (/\b(remote|anywhere|work from home|telework|virtual)\b/i.test(label)) out.remote = true;
  const zip = label.match(/\b(\d{5})(?:-\d{4})?\b/);
  if (zip) out.zip = zip[1];
  const parts = label.replace(/\b\d{5}(?:-\d{4})?\b/, '').split(/[,;|]/).map((p) => p.trim()).filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i--) {
    const code = stateCode(parts[i]);
    if (code) {
      out.state = code;
      if (i > 0 && !/remote/i.test(parts[i - 1])) out.city = parts[i - 1];
      break;
    }
  }
  if (!out.state && parts.length === 1 && !out.remote) out.city = parts[0];
  // Remote jobs limited to one state are written many ways: "Remote - Arizona", "Arizona (Remote)", "Remote - US: AZ".
  // Knowing the state lets the search leave them out for students who live somewhere else.
  if (out.remote && !out.state) {
    const words = ` ${label.toLowerCase().replace(/[^a-z]+/g, ' ')} `;
    const name = STATE_NAMES_LONGEST_FIRST.find((n) => words.includes(` ${n} `));
    const code = name ? NAME_TO_CODE[name] : label.split(/[^A-Za-z]+/).find((t) => t.length === 2 && t === t.toUpperCase() && US_STATES[t]);
    if (code) out.state = code;
  }
  return out;
}
const STATE_NAMES_LONGEST_FIRST = Object.keys(NAME_TO_CODE).sort((a, b) => b.length - a.length); // "west virginia" before "virginia"

/**
 * Fill in lat/lng for a location using the zip_codes table (by ZIP, else by city+state).
 * `db` is anything with .query()
 */
export async function geocode(db, loc, cache = new Map()) {
  if (loc.lat != null && loc.lng != null) return loc;
  const key = loc.zip ? `z:${loc.zip}` : loc.city && loc.state ? `c:${loc.city.toLowerCase()}|${loc.state}` : null;
  if (!key) return loc;
  if (!cache.has(key)) {
    let row = null;
    if (loc.zip) {
      ({ rows: [row] } = await db.query('select city, state, lat, lng from zip_codes where zip = $1', [loc.zip]));
    } else {
      ({ rows: [row] } = await db.query(
        `select min(city) as city, min(state) as state, avg(lat) as lat, avg(lng) as lng
           from zip_codes where lower(city) = lower($1) and state = $2 having count(*) > 0`,
        [loc.city, loc.state],
      ));
    }
    cache.set(key, row || null);
  }
  const hit = cache.get(key);
  if (!hit) return loc;
  return { ...loc, city: loc.city || hit.city, state: loc.state || hit.state, lat: Number(hit.lat), lng: Number(hit.lng) };
}
