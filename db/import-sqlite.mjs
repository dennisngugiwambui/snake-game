// Copies an existing SQLite database (data/app.db) into MongoDB, keeping ids. The SQLite file is only read.
// Run once: npm run db:import
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { client, col, ready, tx } from '../lib/db.mjs';

const file = process.argv[2] ?? 'data/app.db';
if (!existsSync(file)) { console.error(`${file} not found. Nothing to import.`); process.exit(1); }
await ready();
if (await col('users').countDocuments()) { console.error('MongoDB already has accounts, so nothing was imported.'); await client.close(); process.exit(1); }

const sql = new DatabaseSync(file, { readOnly: true });
const read = (table) => sql.prepare(`SELECT * FROM ${table}`).all().map((r) => ({ ...r }));
// All of it arrives, or none of it does.
const counts = {};
await tx(async (session) => {
  for (const table of ['users', 'rounds', 'deposits', 'withdrawals', 'gateways', 'adjustments', 'audit']) {
    const docs = read(table).map(({ id, ...r }) => ({ _id: id, ...r, ...(table === 'gateways' ? { fields: JSON.parse(r.fields) } : {}) }));
    // A column that was never filled is left out, as it is for new documents.
    for (const d of docs) for (const [k, v] of Object.entries(d)) if (v === null) delete d[k];
    if (docs.length) await col(table).insertMany(docs, { session });
    await col('counters').updateOne({ _id: table }, { $set: { seq: docs.reduce((max, d) => Math.max(max, d._id), 0) } }, { upsert: true, session });
    counts[table] = docs.length;
  }
  const sessions = read('sessions').map(({ token, ...r }) => ({ _id: token, ...r }));
  if (sessions.length) await col('sessions').insertMany(sessions, { session });
  for (const [id, table] of [['settings', 'settings'], ['config', 'config']]) {
    const values = Object.fromEntries(read(table).map((r) => [r.key, r.value]));
    if (Object.keys(values).length) await col('meta').updateOne({ _id: id }, { $set: values }, { upsert: true, session });
  }
});
console.table(counts);
sql.close();
await client.close();
console.log('Import finished.');
