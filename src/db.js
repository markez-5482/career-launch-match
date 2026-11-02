import pg from 'pg';
import { config } from './config.js';

// Return BIGINT ids as JS numbers (safe up to 9 quadrillion) and NUMERIC as numbers
pg.types.setTypeParser(20, (v) => (v === null ? null : Number(v)));
pg.types.setTypeParser(1700, (v) => (v === null ? null : Number(v)));
// Keep DATE columns as 'YYYY-MM-DD' strings so they never shift with time zones
pg.types.setTypeParser(1082, (v) => v);

export function createPool(connectionString = config.databaseUrl, { ssl = config.databaseSsl } = {}) {
  let cs = connectionString;
  if (ssl) {
    // Hosted databases use certificates Node can't check by itself; the connection is still encrypted.
    // (sslmode in the URL would override this setting, so it's removed.)
    const u = new URL(cs);
    u.searchParams.delete('sslmode');
    cs = u.toString();
  }
  const pool = new pg.Pool({ connectionString: cs, max: 10, idleTimeoutMillis: 30000, ...(ssl ? { ssl: { rejectUnauthorized: false } } : {}) });
  pool.on('error', (err) => console.error('[db] idle client error', err.message));
  return pool;
}

export const pool = createPool();

export const query = (text, params) => pool.query(text, params);

/** Run fn inside a transaction. fn receives a client with .query */
export async function tx(fn, p = pool) {
  const client = await p.connect();
  try {
    await client.query('begin');
    const result = await fn(client);
    await client.query('commit');
    return result;
  } catch (err) {
    try { await client.query('rollback'); } catch { /* ignore */ }
    throw err;
  } finally {
    client.release();
  }
}
