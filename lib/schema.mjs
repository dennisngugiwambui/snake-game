// Every table, the rules each row must meet, the indexes and the default settings.
// Safe to run again at any time; it never removes data.
import { q, readDoc, writeDoc } from './db.mjs';

export const DEFAULTS = { rtp: 90, step: 10, minStake: 10, maxStake: 500, minWithdraw: 100, maxWithdraw: 70000, minDeposit: 10, maxDeposit: 70000, firstRisk: 10, withdrawFee: 10, referralRate: 10 };

const id = 'id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY';
const ref = 'BIGINT UNSIGNED NOT NULL';
const num = 'BIGINT NOT NULL DEFAULT 0';
const money = (name) => `${name} BIGINT NOT NULL DEFAULT 0 CHECK (${name} >= 0)`; // cents
const oneOf = (name, values) => `${name} VARCHAR(12) NOT NULL CHECK (${name} IN (${values.map((v) => `'${v}'`).join(',')}))`;

/** Children come after the tables they point at. */
export const TABLES = {
  meta: ['doc VARCHAR(20) NOT NULL', 'k VARCHAR(40) NOT NULL', 'v TEXT NOT NULL', 'PRIMARY KEY (doc, k)'],
  users: [id, 'name VARCHAR(80) NOT NULL', "phone CHAR(12) NOT NULL UNIQUE CHECK (phone REGEXP '^254[17][0-9]{8}$')", 'pin VARCHAR(200) NOT NULL', money('balance'), money('practice'),
    `demo_until ${num}`, `demo_granted ${num}`, `invested ${num}`, `free_count ${num}`, money('free_stake'), `free_until ${num}`, 'min_stake BIGINT NULL', 'max_stake BIGINT NULL',
    `admin ${num}`, 'admin_password VARCHAR(200) NULL', `blocked ${num}`, `fails ${num}`, `locked_until ${num}`, `admin_fails ${num}`, `admin_locked ${num}`, `prompted ${num}`, `terms_at ${num}`, `no_offers ${num}`, 'totp_secret VARCHAR(64) NULL', `totp_on ${num}`, `totp_step ${num}`, 'referrer_id BIGINT UNSIGNED NULL', money('locked'), `created ${num}`],
  sessions: ['id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY', `user_id ${ref}`, `expires ${num}`, oneOf('scope', ['game', 'admin']), 'KEY (user_id)', 'KEY (expires)'],
  // open_user is filled only while a round is being played, so the unique key allows one open round each.
  rounds: [id, `user_id ${ref}`, money('stake'), 'rtp DOUBLE NOT NULL', 'step DOUBLE NOT NULL', 'risk DOUBLE NOT NULL', 'seed VARCHAR(128) NOT NULL', 'hash CHAR(64) NOT NULL', 'client_seed VARCHAR(64) NOT NULL',
    `poison_at ${num}`, `foods ${num}`, `ate ${num}`, money('paid'), oneOf('status', ['active', 'cashed', 'poisoned', 'crashed', 'bitten', 'abandoned', 'void']), `created ${num}`, `seen_at ${num}`, `demo ${num}`, `free ${num}`, `auto_at ${num}`,
    "open_user BIGINT UNSIGNED AS (CASE WHEN status = 'active' THEN user_id END) STORED", 'UNIQUE KEY one_active (open_user)', 'KEY (user_id, id)', 'KEY (demo, created)', 'KEY (status, seen_at)'],
  deposits: [id, `user_id ${ref}`, money('amount'), 'checkout VARCHAR(120) CHARACTER SET ascii COLLATE ascii_bin NULL UNIQUE', `gateway_id ${num}`,
    oneOf('status', ['pending', 'paid', 'failed', 'test']), `created ${num}`, 'KEY (user_id, id)', 'KEY (status, created)'],
  withdrawals: [id, `user_id ${ref}`, money('amount'), money('fee'), oneOf('status', ['pending', 'paid', 'rejected', 'void']), 'ref VARCHAR(20) NULL', 'note VARCHAR(400) NULL', 'resolved BIGINT NULL', `unread ${num}`, `created ${num}`,
    "open_user BIGINT UNSIGNED AS (CASE WHEN status = 'pending' THEN user_id END) STORED", 'UNIQUE KEY one_pending (open_user)', 'KEY (user_id, id)'],
  gateways: [id, 'label VARCHAR(60) NOT NULL', oneOf('provider', ['paybill', 'till', 'kcb']), oneOf('env', ['sandbox', 'live']), 'fields TEXT NOT NULL', `enabled ${num}`, `is_default ${num}`, `deleted ${num}`],
  adjustments: [id, `user_id ${ref}`, `admin_id ${ref}`, 'amount BIGINT NOT NULL', 'reason VARCHAR(240) NOT NULL', `created ${num}`, 'KEY (user_id, id)'],
  tournaments: [id, 'name VARCHAR(80) NOT NULL', money('fee'), money('prize'), 'split VARCHAR(60) NOT NULL', `tries ${num}`, `starts ${num}`, `ends ${num}`,
    oneOf('status', ['open', 'paid', 'cancelled']), `resolved ${num}`, `created ${num}`],
  entries: [id, `tournament_id ${ref}`, `user_id ${ref}`, money('fee'), money('prize'), `disqualified ${num}`, `seen ${num}`, `created ${num}`, 'UNIQUE KEY one_place (tournament_id, user_id)', 'KEY (user_id, id)'],
  promotions: [id, 'title VARCHAR(80) NOT NULL', 'body VARCHAR(300) NOT NULL', 'button VARCHAR(30) NOT NULL', oneOf('action', ['none', 'play', 'deposit', 'cups']), oneOf('style', ['modal', 'toast']),
    oneOf('audience', ['all', 'selected', 'new', 'never', 'depositors', 'away']), `days ${num}`, 'ids TEXT NOT NULL', `starts ${num}`, `ends ${num}`, `from_hour ${num}`, `to_hour ${num}`, 'weekdays VARCHAR(7) NOT NULL',
    `every_hours ${num}`, `max_shows ${num}`, `priority ${num}`, 'enabled BIGINT NOT NULL DEFAULT 1', 'image MEDIUMTEXT NULL', `created ${num}`],
  promo_views: [`promo_id ${ref}`, `user_id ${ref}`, `shows ${num}`, `shown ${num}`, `clicked ${num}`, 'PRIMARY KEY (promo_id, user_id)', 'KEY (user_id)'],
  audit: [id, `admin_id ${ref}`, 'action VARCHAR(80) NOT NULL', 'detail VARCHAR(800) NOT NULL', 'ip VARCHAR(60) NOT NULL', `created ${num}`],
};

export async function applySchema() {
  for (const [name, columns] of Object.entries(TABLES))
    await q(`CREATE TABLE IF NOT EXISTS ${name} (${columns.join(', ')}) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  // Columns added after the first release: an existing database gets them without losing anything.
  const added = await q("SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'rounds' AND column_name = 'tournament_id'");
  if (!added.length) await q('ALTER TABLE rounds ADD COLUMN tournament_id BIGINT UNSIGNED NULL, ADD KEY (tournament_id, user_id)');
  const told = await q("SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'entries' AND column_name = 'seen'");
  if (!told.length) await q('ALTER TABLE entries ADD COLUMN seen BIGINT NOT NULL DEFAULT 0');
  const terms = await q("SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'terms_at'");
  if (!terms.length) await q('ALTER TABLE users ADD COLUMN terms_at BIGINT NOT NULL DEFAULT 0');
  const auto = await q("SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'rounds' AND column_name = 'auto_at'");
  if (!auto.length) await q('ALTER TABLE rounds ADD COLUMN auto_at BIGINT NOT NULL DEFAULT 0');
  const otp = await q("SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'totp_on'");
  if (!otp.length) await q('ALTER TABLE users ADD COLUMN totp_secret VARCHAR(64) NULL, ADD COLUMN totp_on BIGINT NOT NULL DEFAULT 0, ADD COLUMN totp_step BIGINT NOT NULL DEFAULT 0');
  const refer = await q("SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'referrer_id'");
  if (!refer.length) await q('ALTER TABLE users ADD COLUMN referrer_id BIGINT UNSIGNED NULL, ADD COLUMN locked BIGINT NOT NULL DEFAULT 0, ADD KEY (referrer_id)');
  const offers = await q("SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'no_offers'");
  if (!offers.length) await q('ALTER TABLE users ADD COLUMN no_offers BIGINT NOT NULL DEFAULT 0');
  const have = await readDoc('settings');
  await writeDoc('settings', Object.fromEntries(Object.entries(DEFAULTS).filter(([k]) => have[k] === undefined)));
  await writeDoc('schema', { version: 11 });
}
