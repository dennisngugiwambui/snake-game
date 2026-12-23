import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';

mkdirSync('data', { recursive: true });
export const db = globalThis.__db ?? (globalThis.__db = new DatabaseSync('data/app.db'));
db.exec(`
PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT UNIQUE NOT NULL, pin TEXT NOT NULL,
  balance INTEGER NOT NULL DEFAULT 0 CHECK(balance>=0), admin INTEGER NOT NULL DEFAULT 0, fails INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS rounds(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, stake INTEGER NOT NULL, rtp REAL NOT NULL, step REAL NOT NULL,
  seed TEXT NOT NULL, hash TEXT NOT NULL, client_seed TEXT NOT NULL, poison_at INTEGER NOT NULL, foods INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active', paid INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS one_active ON rounds(user_id) WHERE status='active';
CREATE TABLE IF NOT EXISTS deposits(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, amount INTEGER NOT NULL, checkout TEXT UNIQUE, status TEXT NOT NULL DEFAULT 'pending', created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS withdrawals(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, amount INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created INTEGER NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS one_pending ON withdrawals(user_id) WHERE status='pending';
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value REAL NOT NULL);
INSERT OR IGNORE INTO settings VALUES('rtp',30),('step',2),('minStake',10),('maxStake',500),('minWithdraw',100);
`);
export const settings = () => Object.fromEntries(db.prepare('SELECT key,value FROM settings').all().map((r) => [r.key, r.value]));
/** node:sqlite is synchronous, so nothing can interleave inside fn. */
export function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
