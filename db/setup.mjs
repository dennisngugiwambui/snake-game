// The database script. Run: npm run db:setup
// Needs DATABASE_URL, for an empty or existing MySQL or MariaDB database that the user may create tables in.
import { pool, q } from '../lib/db.mjs';
import { applySchema } from '../lib/schema.mjs';

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
for (let i = 0; ; i++) {
  try { await q('SELECT 1'); break; } catch (e) {
    if (i >= 45) throw e;
    await sleep(2000); // a new container takes a little while to start
  }
}
await applySchema();
await pool.end();
console.log('Database ready: tables, rules, indexes and default settings are in place.');
