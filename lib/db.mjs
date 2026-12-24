// MongoDB connection. The schema (collections, rules, indexes) is created by `npm run db:setup`.
import { MongoClient } from 'mongodb';

if (!process.env.MONGODB_URI) try { process.loadEnvFile('.env.local'); } catch { /* no file: use the default below */ }
const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/snakestake?directConnection=true';
export const client = globalThis.__mongo ?? (globalThis.__mongo = new MongoClient(uri, { ignoreUndefined: true, serverSelectionTimeoutMS: 8000 }));
export const db = client.db();
export const col = (name) => db.collection(name);
/** A stored document as the rest of the app sees it: `id` rather than `_id`. */
export const row = (doc) => { if (!doc) return null; const { _id, ...rest } = doc; return { id: _id, ...rest }; };
/** Short whole-number ids. Taken outside transactions, so a retry may leave a gap but never a clash. */
export const nextId = async (name) => (await col('counters').findOneAndUpdate({ _id: name }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' })).seq;
/** All or nothing. MongoDB may run fn again after a write conflict, so fn changes only the database, always with its session. */
export const tx = (fn) => client.withSession((session) => session.withTransaction(() => fn(session)));
export const settings = async (session) => row(await col('meta').findOne({ _id: 'settings' }, { session, projection: { _id: 0 } }));

let checked;
/** The unique indexes are what stop double spending, so the app refuses to run against an unprepared database. */
export function ready() {
  checked ??= col('meta').findOne({ _id: 'schema' }).then((s) => { if (!(s?.version >= 4)) throw new Error('The database is not set up. Run: npm run db:setup'); })
    .catch((e) => { checked = undefined; throw e; });
  return checked;
}
