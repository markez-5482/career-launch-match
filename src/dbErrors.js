// Turns common PostgreSQL connection errors into plain-English fixes.
export function dbErrorHelp(err) {
  const code = err?.code;
  if (code === 'ECONNREFUSED' || /ECONNREFUSED/.test(err?.message || '')) return 'PostgreSQL isn’t running. Start it with:  sudo service postgresql start';
  if (code === 'ENOTFOUND') return 'The database host in DATABASE_URL (.env) can’t be found. Check the address.';
  if (code === '28P01') return 'The database password in .env doesn’t match. Run:  bash install.sh   (it resets the password to match .env)';
  if (code === '28000') return 'The database user in .env doesn’t exist yet. Run:  bash install.sh';
  if (code === '3D000') return 'The database in .env doesn’t exist yet. Run:  bash install.sh';
  if (code === '42501') return 'The database user doesn’t have permission. Run:  bash install.sh';
  if (/SASL|password must be a string/i.test(err?.message || '')) return 'DATABASE_URL in .env is missing its password. Run:  bash install.sh';
  return 'Run:  npm run doctor   for a full check.';
}
