import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { db, settings, tx } from './db.mjs';
import { MAX_FOODS, newSeed, sha256, poisonAt, payout } from './fair.mjs';
import { mpesaOn, stkPush, stkQuery } from './mpesa.mjs';

export class Fail extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }
const must = (cond, msg, status) => { if (!cond) throw new Fail(msg, status); };
const one = (sql, ...a) => db.prepare(sql).get(...a);
const run = (sql, ...a) => db.prepare(sql).run(...a);
const all = (sql, ...a) => db.prepare(sql).all(...a);
const whole = (v, msg) => { const n = Number(v); must(Number.isInteger(n) && n > 0, msg); return n; };

const phoneOf = (p) => { const m = String(p ?? '').replace(/\s/g, '').match(/^(?:\+?254|0)([17]\d{8})$/); must(m, 'Enter a valid Safaricom number'); return '254' + m[1]; };
const hashPin = (pin, salt = randomBytes(16).toString('hex')) => `${salt}:${scryptSync(pin, salt, 32).toString('hex')}`;
const pinOk = (pin, stored) => timingSafeEqual(Buffer.from(hashPin(pin, stored.split(':')[0])), Buffer.from(stored));

export function userFor(token) {
  if (!token) return null;
  return one('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?', sha256(token), Date.now()) ?? null;
}
function startSession(userId) {
  const token = randomBytes(32).toString('hex');
  run('INSERT INTO sessions VALUES(?,?,?)', sha256(token), userId, Date.now() + 7 * 864e5);
  return token;
}
const publicRound = (r) => r && ({ id: r.id, stake: r.stake, step: r.step, rtp: r.rtp, foods: r.foods, status: r.status, hash: r.hash,
  clientSeed: r.client_seed, paid: r.paid, value: payout(r.stake, r.foods, r.step),
  ...(r.status === 'active' ? {} : { seed: r.seed, poisonAt: r.poison_at }) });

function state(userId) {
  const u = one('SELECT * FROM users WHERE id=?', userId);
  return { user: { name: u.name, phone: u.phone, balance: u.balance, admin: !!u.admin }, settings: settings(), demo: !mpesaOn(),
    round: publicRound(one("SELECT * FROM rounds WHERE user_id=? AND status='active'", userId)) ?? null,
    history: all("SELECT * FROM rounds WHERE user_id=? AND status<>'active' ORDER BY id DESC LIMIT 8", userId).map(publicRound),
    withdrawals: all('SELECT id,amount,status FROM withdrawals WHERE user_id=? ORDER BY id DESC LIMIT 5', userId) };
}

export function register({ name, phone, pin, adult }) {
  name = String(name ?? '').trim();
  must(name.length >= 2 && name.length <= 40, 'Enter your name');
  must(/^\d{6}$/.test(pin), 'PIN must be 6 digits');
  must(adult === true, 'You must be 18 or older');
  const p = phoneOf(phone);
  must(!one('SELECT 1 FROM users WHERE phone=?', p), 'That number already has an account');
  const r = run('INSERT INTO users(name,phone,pin,admin) VALUES(?,?,?,?)', name, p, hashPin(pin), p === process.env.ADMIN_PHONE ? 1 : 0);
  return startSession(Number(r.lastInsertRowid));
}
export function login({ phone, pin }) {
  const u = one('SELECT * FROM users WHERE phone=?', phoneOf(phone));
  must(!u || u.locked_until < Date.now(), 'Too many tries. Wait 15 minutes', 429);
  if (!u || !pinOk(String(pin ?? ''), u.pin)) {
    if (u) run('UPDATE users SET fails=CASE WHEN fails>=4 THEN 0 ELSE fails+1 END, locked_until=CASE WHEN fails>=4 THEN ? ELSE 0 END WHERE id=?', Date.now() + 9e5, u.id);
    throw new Fail('Wrong number or PIN', 401);
  }
  run('UPDATE users SET fails=0 WHERE id=?', u.id);
  return startSession(u.id);
}
export const logout = (token) => run('DELETE FROM sessions WHERE token=?', sha256(token ?? ''));

const debit = (userId, amount) => must(run('UPDATE users SET balance=balance-? WHERE id=? AND balance>=?', amount, userId, amount).changes === 1, 'Not enough balance');
const credit = (userId, amount) => run('UPDATE users SET balance=balance+? WHERE id=?', amount, userId);

function start(u, { stake, clientSeed }) {
  const s = settings();
  const ksh = whole(stake, 'Enter a stake');
  must(ksh >= s.minStake && ksh <= s.maxStake, `Stake must be ${s.minStake} to ${s.maxStake}`);
  const cs = String(clientSeed ?? '').slice(0, 64) || newSeed().slice(0, 16);
  tx(() => {
    must(!one("SELECT 1 FROM rounds WHERE user_id=? AND status='active'", u.id), 'Finish your current round first');
    debit(u.id, ksh * 100);
    const seed = newSeed(), rtp = s.rtp / 100, step = s.step / 100;
    run('INSERT INTO rounds(user_id,stake,rtp,step,seed,hash,client_seed,poison_at,created) VALUES(?,?,?,?,?,?,?,?,?)',
      u.id, ksh * 100, rtp, step, seed, sha256(seed), cs, poisonAt(seed, cs, rtp, step), Date.now());
  });
}
const active = (u) => { const r = one("SELECT * FROM rounds WHERE user_id=? AND status='active'", u.id); must(r, 'No active round', 409); return r; };
function settle(r, foods) {
  const paid = payout(r.stake, foods, r.step);
  run("UPDATE rounds SET status='cashed', foods=?, paid=? WHERE id=?", foods, paid, r.id);
  credit(r.user_id, paid);
}
/** n is the food number the client thinks it is eating; a repeated request is ignored. */
function eat(u, { n }) {
  return tx(() => {
    const r = active(u);
    if (n !== r.foods + 1) return {};
    if (n === r.poison_at) { run("UPDATE rounds SET status='poisoned' WHERE id=?", r.id); return { ended: publicRound(one('SELECT * FROM rounds WHERE id=?', r.id)) }; }
    if (n >= MAX_FOODS) { settle(r, n); return { ended: publicRound(one('SELECT * FROM rounds WHERE id=?', r.id)) }; }
    run('UPDATE rounds SET foods=? WHERE id=?', n, r.id);
    return {};
  });
}
function cashout(u) {
  return tx(() => {
    const r = active(u);
    must(r.foods >= 1, 'Eat at least one food first');
    settle(r, r.foods);
    return { ended: publicRound(one('SELECT * FROM rounds WHERE id=?', r.id)) };
  });
}

async function deposit(u, { amount }) {
  const ksh = whole(amount, 'Enter an amount');
  must(ksh >= 10 && ksh <= 70000, 'Deposit 10 to 70,000');
  if (!mpesaOn()) {
    tx(() => { run("INSERT INTO deposits(user_id,amount,status,created) VALUES(?,?,'demo',?)", u.id, ksh * 100, Date.now()); credit(u.id, ksh * 100); });
    return { message: 'Demo money added' };
  }
  const last = one('SELECT created FROM deposits WHERE user_id=? ORDER BY id DESC', u.id);
  must(!last || Date.now() - last.created > 60000, 'Wait a minute before the next prompt', 429);
  const res = await stkPush(u.phone, ksh);
  must(res.ResponseCode === '0', 'M-Pesa did not accept the request', 502);
  run('INSERT INTO deposits(user_id,amount,checkout,created) VALUES(?,?,?,?)', u.id, ksh * 100, res.CheckoutRequestID, Date.now());
  return { message: 'Check your phone for the M-Pesa prompt' };
}
/** The callback body is not trusted: we ask Safaricom for the result before crediting. */
export async function confirmDeposit(checkout) {
  const d = one("SELECT * FROM deposits WHERE checkout=? AND status='pending'", String(checkout ?? ''));
  if (!d) return;
  const q = await stkQuery(d.checkout);
  if (q.ResultCode === undefined) return;
  tx(() => {
    const ok = String(q.ResultCode) === '0';
    if (run("UPDATE deposits SET status=? WHERE id=? AND status='pending'", ok ? 'paid' : 'failed', d.id).changes && ok) credit(d.user_id, d.amount);
  });
}
function withdraw(u, { amount }) {
  const s = settings(), ksh = whole(amount, 'Enter an amount');
  must(ksh >= s.minWithdraw, `Minimum withdrawal is KSh ${s.minWithdraw}`);
  tx(() => {
    must(!one("SELECT 1 FROM withdrawals WHERE user_id=? AND status='pending'", u.id), 'You already have a pending withdrawal');
    debit(u.id, ksh * 100);
    run('INSERT INTO withdrawals(user_id,amount,created) VALUES(?,?,?)', u.id, ksh * 100, Date.now());
  });
  return { message: 'Withdrawal requested' };
}

const RANGES = { rtp: [30, 97], step: [1, 2], minStake: [10, 100000], maxStake: [10, 100000], minWithdraw: [10, 100000] };
function saveSettings(body) {
  const next = { ...settings() };
  for (const [k, [lo, hi]] of Object.entries(RANGES)) {
    const v = Number(body[k]);
    must(Number.isFinite(v) && v >= lo && v <= hi, `${k} must be ${lo} to ${hi}`);
    next[k] = v;
  }
  must(next.minStake <= next.maxStake, 'Minimum stake is above the maximum');
  tx(() => { for (const k of Object.keys(RANGES)) run('UPDATE settings SET value=? WHERE key=?', next[k], k); });
}
const adminData = () => ({
  settings: settings(),
  stats: one("SELECT COUNT(*) rounds, COALESCE(SUM(stake),0) staked, COALESCE(SUM(paid),0) paid FROM rounds WHERE status<>'active'"),
  pending: all("SELECT w.id,w.amount,u.name,u.phone FROM withdrawals w JOIN users u ON u.id=w.user_id WHERE w.status='pending' ORDER BY w.id"),
});
function resolve({ id, action }) {
  must(action === 'paid' || action === 'rejected', 'Unknown action');
  tx(() => {
    const w = one("SELECT * FROM withdrawals WHERE id=? AND status='pending'", Number(id));
    must(w, 'Already handled', 409);
    run('UPDATE withdrawals SET status=? WHERE id=?', action, w.id);
    if (action === 'rejected') credit(w.user_id, w.amount);
  });
}

export async function handle(method, route, u, body) {
  must(u, 'Sign in first', 401);
  if (route === 'me' && method === 'GET') {
    for (const d of all("SELECT checkout FROM deposits WHERE user_id=? AND status='pending' AND created<?", u.id, Date.now() - 15000)) await confirmDeposit(d.checkout).catch(() => {});
    return state(u.id);
  }
  if (route.startsWith('admin')) {
    must(u.admin, 'Not allowed', 403);
    if (method === 'POST' && route === 'admin/settings') saveSettings(body);
    else if (method === 'POST' && route === 'admin/withdrawal') resolve(body);
    else must(method === 'GET' && route === 'admin', 'Not found', 404);
    return adminData();
  }
  const actions = { start, eat, cashout, deposit, withdraw };
  must(method === 'POST' && Object.hasOwn(actions, route), 'Not found', 404);
  const extra = (await actions[route](u, body)) ?? {};
  return { ...state(u.id), ...extra };
}
