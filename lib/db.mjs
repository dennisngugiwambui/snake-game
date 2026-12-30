// MySQL / MariaDB connection. The tables are created by `npm run db:setup`.
import mysql from 'mysql2/promise';

if (!process.env.DATABASE_URL) try { process.loadEnvFile('.env.local'); } catch { /* no file: the variables come from the environment */ }

function connect() {
  const u = new URL(process.env.DATABASE_URL || 'mysql://snakestake@127.0.0.1:3309/snakestake');
  const socketPath = u.searchParams.get('socket');
  const pool = mysql.createPool({
    ...(socketPath ? { socketPath } : { host: u.hostname, port: Number(u.port) || 3306 }),
    user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), database: u.pathname.slice(1),
    // MySQL 8 hands out its password key in the clear without TLS; accept that only when the server is this computer.
    ...(['127.0.0.1', 'localhost'].includes(u.hostname) ? { allowPublicKeyRetrieval: true } : {}),
    charset: 'utf8mb4', connectionLimit: 8, decimalNumbers: true, // SUM() comes back as a number
  });
  // Each statement sees what others have committed; rows that matter are locked explicitly.
  pool.pool.on('connection', (c) => c.query('SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED'));
  return pool;
}
export const pool = globalThis.__mysql ?? (globalThis.__mysql = connect());

/** Rows for a SELECT, or { affectedRows, insertId } for a change. affectedRows counts matched rows. Pass `on` inside tx(). */
export const q = async (sql, params = [], on = pool) => (await on.query(sql, params))[0];
export const one = async (sql, params, on) => (await q(sql, params, on))[0] ?? null;
/** Inserts one row and returns its id. */
export const insert = async (table, data, on) => (await q(`INSERT INTO ${table} SET ?`, [data], on)).insertId;

/** All or nothing. After a deadlock fn is run again, so it changes only the database, always through `on`. */
export async function tx(fn) {
  for (let attempt = 1; ; attempt++) {
    const on = await pool.getConnection();
    try {
      await on.beginTransaction();
      const out = await fn(on);
      await on.commit();
      return out;
    } catch (e) {
      await on.rollback().catch(() => {});
      if (attempt >= 5 || (e.errno !== 1213 && e.errno !== 1205)) throw e;
    } finally { on.release(); }
  }
}

/** A named group of values, such as the settings, as one object. */
export const readDoc = async (doc, on) => Object.fromEntries((await q('SELECT k, v FROM meta WHERE doc = ?', [doc], on)).map((r) => [r.k, JSON.parse(r.v)]));
export async function writeDoc(doc, values, on) {
  for (const [k, value] of Object.entries(values)) {
    const v = JSON.stringify(value);
    await q('INSERT INTO meta (doc, k, v) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE v = ?', [doc, k, v, v], on);
  }
}
export const settings = (on) => readDoc('settings', on);

let checked;
/** The unique keys are what stop double spending, so the app refuses to run against an unprepared database. */
export function ready() {
  checked ??= readDoc('schema').then((s) => { if (!(s.version >= 10)) throw new Error('The database is not set up. Run: npm run db:setup'); })
    .catch((e) => { checked = undefined; throw e.code === 'ER_NO_SUCH_TABLE' ? new Error('The database is not set up. Run: npm run db:setup') : e; });
  return checked;
}
