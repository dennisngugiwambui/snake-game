import { randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import { q, one, insert, tx, settings, writeDoc } from './db.mjs';
import { MAX_FOODS, newSeed, sha256, poisonAt, payout } from './fair.mjs';
import { token as testToken, stkPush, outcome, missing } from './mpesa.mjs';
import * as pay from './gateways.mjs';
import * as cup from './tournaments.mjs';
import * as promo from './promotions.mjs';
import QRCode from 'qrcode';
import { newSecret, matchStep, otpUri } from './totp.mjs';
import { feeOn, IDLE_MS } from './rules.mjs';

export class Fail extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }
export const must = (cond, msg, status) => { if (!cond) throw new Fail(msg, status); };
export const whole = (v, msg) => { const n = Number(v); must(Number.isInteger(n) && n > 0, msg); return n; };

const phoneOf = (p) => { const m = String(p ?? '').replace(/\s/g, '').match(/^(?:\+?254|0)([17]\d{8})$/); must(m, 'Enter a valid Safaricom number'); return '254' + m[1]; };
const hashPin = (pin, salt = randomBytes(16).toString('hex')) => `${salt}:${scryptSync(pin, salt, 32).toString('hex')}`;
const pinOk = (pin, stored) => timingSafeEqual(Buffer.from(hashPin(pin, stored.split(':')[0])), Buffer.from(stored));

/** An account is a player or an admin, never both: a player session opens only the game, an admin session only the dashboard. */
export async function userFor(token, scope = 'game') {
  if (!token) return null;
  const u = await one('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.scope = ? AND s.expires > ?', [sha256(token), scope, Date.now()]);
  return u && !!u.admin === (scope === 'admin') ? { ...u, scope } : null;
}
async function startSession(userId, scope = 'game', hours = 7 * 24) {
  const token = randomBytes(32).toString('hex');
  await q('DELETE FROM sessions WHERE expires < ?', [Date.now()]);
  await insert('sessions', { id: sha256(token), user_id: userId, expires: Date.now() + hours * 3600e3, scope });
  return token;
}
export const log = (adminId, action, detail = '', ip = '', on) => insert('audit', { admin_id: adminId, action, detail: String(detail).slice(0, 400), ip: String(ip).slice(0, 60), created: Date.now() }, on);

/** Counts a sign-in attempt before the secret is checked, so parallel guesses cannot slip past the limit.
 *  The fifth attempt in a row locks the account for 15 minutes; success clears the count. */
async function attempt(userId, fails, lock) {
  // The lock is set first: assignments run left to right, and both must see the old count.
  const r = await q(`UPDATE users SET ${lock} = IF(${fails} + 1 >= 5, ?, 0), ${fails} = IF(${fails} + 1 >= 5, 0, ${fails} + 1) WHERE id = ? AND ${lock} < ?`, [Date.now() + 9e5, userId, Date.now()]);
  must(r.affectedRows === 1, 'Too many tries. Wait 15 minutes', 429);
}
const cleared = (userId, fails, lock) => q(`UPDATE users SET ${fails} = 0, ${lock} = 0 WHERE id = ?`, [userId]);
const byPhone = (phone) => one('SELECT * FROM users WHERE phone = ?', [phoneOf(phone)]);

/** Makes an existing account an owner. Only reachable from the server (admin.mjs), never from the website. */
export async function grantAdmin(phone) {
  const u = await byPhone(phone);
  must(u, 'No account has that number. Create it in the game first');
  // An admin cannot play, so an account with anything at stake as a player cannot become one.
  const held = u.balance > 0 || (await one("SELECT 1 AS x FROM withdrawals WHERE user_id = ? AND status = 'pending' UNION SELECT 1 FROM rounds WHERE user_id = ? AND status = 'active' UNION SELECT 1 FROM entries e JOIN tournaments t ON t.id = e.tournament_id WHERE e.user_id = ? AND t.status = 'open'", [u.id, u.id, u.id]));
  must(u.admin || !held, 'This number is a player with money or a game in progress. Use a separate number for the admin');
  const password = randomBytes(12).toString('base64url');
  await tx(async (on) => {
    await q('UPDATE users SET admin = 1, admin_password = ?, admin_fails = 0, admin_locked = 0, totp_on = 0, totp_secret = NULL WHERE id = ?', [hashPin(password), u.id], on);
    await q('DELETE FROM sessions WHERE user_id = ?', [u.id], on);
    await log(u.id, 'admin access granted on the server', '', '', on);
  });
  return password;
}
/** A code works once: the step it came from must be newer than the last one used. */
async function useCode(u, code) {
  const step = matchStep(u.totp_secret, code);
  return !!step && (await q('UPDATE users SET totp_step = ? WHERE id = ? AND totp_step < ?', [step, u.id, step])).affectedRows === 1;
}
export async function adminLogin({ phone, password, code }, ip = '') {
  const u = await byPhone(phone);
  const owner = !!(u?.admin && u.admin_password);
  if (owner) await attempt(u.id, 'admin_fails', 'admin_locked');
  if (!owner || !pinOk(String(password ?? '').slice(0, 200), u.admin_password)) {
    if (owner) await log(u.id, 'failed admin sign-in', '', ip);
    throw new Fail('Wrong number or password', 401); // the same answer whether or not the number is an owner's
  }
  if (u.totp_on) { // asked only after the password is right; the failed tries above count wrong codes too
    must(code, 'Enter the 6-digit code from Google Authenticator', 428);
    if (!(await useCode(u, code))) {
      await log(u.id, 'failed two-factor code', '', ip);
      throw new Fail('That code is wrong or already used. Wait for the next one', 428);
    }
  }
  await cleared(u.id, 'admin_fails', 'admin_locked');
  await log(u.id, 'admin signed in', '', ip);
  return startSession(u.id, 'admin', 8);
}
async function changePassword(u, { current, next }) {
  must(pinOk(String(current ?? '').slice(0, 200), u.admin_password), 'Your current password is wrong');
  next = String(next ?? '');
  must(next.length >= 12 && next.length <= 100, 'Use at least 12 characters');
  await tx(async (on) => {
    await q('UPDATE users SET admin_password = ? WHERE id = ?', [hashPin(next), u.id], on);
    await q("DELETE FROM sessions WHERE user_id = ? AND scope = 'admin'", [u.id], on);
  });
  return startSession(u.id, 'admin', 8);
}

/** Set up, turn on or turn off the authenticator. Turning it on or off signs out every other dashboard. */
export async function twoFactor(u, step, { password, code }) {
  const checkPassword = () => must(pinOk(String(password ?? '').slice(0, 200), u.admin_password), 'Your password is wrong');
  if (step === 'setup') {
    checkPassword();
    must(!u.totp_on, 'Two-factor sign-in is already on');
    const secret = newSecret();
    await q('UPDATE users SET totp_secret = ? WHERE id = ?', [secret, u.id]);
    return { secret, qr: await QRCode.toDataURL(otpUri(secret, u.phone, await appName()), { margin: 1, width: 400 }) };
  }
  if (step === 'enable') {
    must(!u.totp_on && u.totp_secret, 'Start the setup first');
    must(await useCode(u, code), 'That code is wrong. Check the newest one in the app');
    await q('UPDATE users SET totp_on = 1 WHERE id = ?', [u.id]);
  } else {
    must(step === 'disable', 'Not found', 404);
    checkPassword();
    must(u.totp_on && await useCode(u, code), 'That code is wrong or already used');
    await q('UPDATE users SET totp_on = 0, totp_secret = NULL WHERE id = ?', [u.id]);
  }
  await q("DELETE FROM sessions WHERE user_id = ? AND scope = 'admin'", [u.id]);
  return { token: await startSession(u.id, 'admin', 8) };
}

/** What cashing out pays. A free stake is the house's money, so only the winnings above it are paid. */
const winnings = (r, foods) => Math.max(0, payout(r.stake, foods, r.step, r.rtp) - (r.free ? r.stake : 0));
const publicRound = (r) => r && ({ id: r.id, stake: r.stake, step: r.step, rtp: r.rtp, foods: r.foods, status: r.status, hash: r.hash,
  clientSeed: r.client_seed, paid: r.paid, tournament: r.tournament_id ?? null, practice: !!r.demo, free: !!r.free, autoAt: r.auto_at || null, value: winnings(r, r.foods),
  ...(r.status === 'active' ? {} : { seed: r.seed, poisonAt: r.poison_at }) });

const appName = async () => (await pay.config()).appName || 'Snake Arena';
/** Stake limits for one player: their own if the owner set any, otherwise the house limits. */
const limits = (u, s) => ({ ...s, minStake: u.min_stake ?? s.minStake, maxStake: u.max_stake ?? s.maxStake });
/** The only settings a player's browser is sent. The level and the odds stay with the owner. */
const PLAYER_SETTINGS = ['minStake', 'maxStake', 'minDeposit', 'maxDeposit', 'minWithdraw', 'maxWithdraw', 'withdrawFee', 'referralRate'];
/** Demo money exists only where the owner issued it: real money never brings any, and never takes an issued one away. */
const invested = (u) => !!u.invested || u.balance > 0;
const demoBarred = (u) => invested(u) && !u.demo_granted;
/** Runs once, the first time real money reaches an account. */
export const markInvested = (userId, on) => q('UPDATE users SET invested = 1 WHERE id = ?', [userId], on);
/** Free stakes the player can use now, or null. */
const freeOf = (u) => (u.free_count > 0 && u.free_until > Date.now() ? { rounds: u.free_count, stake: u.free_stake, until: u.free_until } : null);
const demoOver = (u, s) => !(u.demo_until > Date.now()) || u.practice < s.minStake * 100;

const userRow = (id, on) => one('SELECT * FROM users WHERE id = ?', [id], on);
const openRound = (userId, on) => one("SELECT * FROM rounds WHERE user_id = ? AND status = 'active'", [userId], on);
/** Makes one player's money changes take turns. Always the first lock taken, so two of them cannot wait on each other. */
export const lockUser = (userId, on) => one('SELECT id FROM users WHERE id = ? FOR UPDATE', [userId], on);
/** A player's newest rows. `table` and `order` are fixed names from this file. */
const newest = (table, userId, limit, order = 'id DESC', and = '') => q(`SELECT * FROM ${table} WHERE user_id = ? ${and} ORDER BY ${order} LIMIT ?`, [userId, limit]);

async function state(userId) {
  const u = await userRow(userId), s = limits(u, await settings());
  const round = publicRound(await openRound(userId)) ?? null;
  // No demo issued, or a finished one on a real-money account: the game shows nothing about it.
  const over = demoOver(u, s), demoClosed = !round?.practice && (!u.demo_until || demoBarred(u) || (invested(u) && over));
  const [messages, history, deposits, withdrawals, adjustments, methods] = await Promise.all([
    newest('withdrawals', userId, 20, 'id DESC', 'AND unread = 1'),
    newest('rounds', userId, 20, 'id DESC', "AND status <> 'active' AND tournament_id IS NULL"),
    newest('deposits', userId, 20, 'created DESC, id DESC'), newest('withdrawals', userId, 20, 'created DESC, id DESC'), newest('adjustments', userId, 20, 'created DESC, id DESC'),
    pay.publicMethods(),
  ]);
  const [tournaments, cupMoney, results] = await Promise.all([cup.forPlayer(userId), cup.money(userId), cup.results(userId)]);
  const entry = (type, t, extra) => ({ type, id: t.id, amount: t.amount, status: t.status, created: t.created, note: null, ref: null, fee: 0, ...extra });
  const referrals = await one('SELECT COUNT(*) AS joined FROM users WHERE referrer_id = ?', [userId]);
  referrals.earned = (await one('SELECT COALESCE(SUM(amount), 0) AS earned FROM adjustments WHERE user_id = ? AND admin_id = 0', [userId])).earned;
  return { promo: round ? null : await promo.nextFor(u), referrals, tournaments, results, appName: await appName(), settings: Object.fromEntries(PLAYER_SETTINGS.map((k) => [k, s[k]])), paymentMode: await pay.paymentMode(), methods: methods.filter((m) => m.env === 'live'), round,
    user: { code: u.id, locked: Math.min(u.locked, u.balance), name: u.name, phone: u.phone, balance: u.balance, practice: demoClosed ? 0 : u.practice, invested: invested(u), demoClosed, free: freeOf(u), blocked: !!u.blocked, terms: !!u.terms_at, offers: !u.no_offers,
      demoUntil: u.demo_until, demoOver: round?.practice ? false : demoClosed || over },
    messages: messages.map((m) => ({ id: m.id, amount: m.amount, fee: m.fee, status: m.status, note: m.note ?? null, ref: m.ref ?? null })),
    history: history.map(publicRound),
    transactions: [...deposits.map((t) => entry('deposit', t)), ...withdrawals.map((t) => entry('withdrawal', t, { note: t.note ?? null, ref: t.ref ?? null, fee: t.fee ?? 0 })),
      ...adjustments.map((t) => entry('adjustment', t, { status: 'paid', note: t.reason })), ...cupMoney].sort((a, b) => b.created - a.created).slice(0, 20) };
}

/** Turns a clash with a unique key into the message a person should read. */
export const unique = (message) => (e) => { if (e?.errno === 1062) throw new Fail(message); throw e; };

async function createUser({ name, phone, pin }, termsAt = 0) {
  name = String(name ?? '').trim();
  must(name.length >= 2 && name.length <= 40, 'Enter a name of 2 to 40 characters');
  must(/^\d{6}$/.test(pin), 'PIN must be 6 digits');
  const p = phoneOf(phone), taken = 'That number already has an account';
  must(!(await one('SELECT id FROM users WHERE phone = ?', [p])), taken);
  return insert('users', { name, phone: p, pin: hashPin(pin), terms_at: termsAt, created: Date.now() }).catch(unique(taken));
}
export async function register(body) {
  must(body.adult === true, 'You must be 18 or older');
  const id = await createUser(body); // the terms are read and agreed to next, before the game opens
  // An unknown or mistyped code never stops someone joining.
  const code = Number(body.ref);
  if (Number.isSafeInteger(code) && code > 0 && code !== id && await one('SELECT id FROM users WHERE id = ? AND admin = 0', [code]))
    await q('UPDATE users SET referrer_id = ? WHERE id = ?', [code, id]);
  return startSession(id);
}
const newPin = () => String(randomInt(0, 1e6)).padStart(6, '0');
/** The owner signs someone up. The PIN is made here and shown once. */
async function addPlayer({ name, phone, adult }) {
  must(adult === true, 'Confirm the player is 18 or older');
  const pin = newPin();
  await createUser({ name, phone, pin });
  return pin;
}

export async function login({ phone, pin }) {
  const u = await byPhone(phone);
  if (u) await attempt(u.id, 'fails', 'locked_until');
  if (!u || u.admin || !pinOk(String(pin ?? ''), u.pin)) throw new Fail('Wrong number or PIN', 401);
  await cleared(u.id, 'fails', 'locked_until');
  return startSession(u.id);
}
/** The one sign-in. The account's role decides which secret is checked and which dashboard opens. */
export async function signIn({ phone, secret, code }, ip = '') {
  const admin = !!(await byPhone(phone))?.admin;
  try {
    return { role: admin ? 'admin' : 'player', token: admin ? await adminLogin({ phone, password: secret, code }, ip) : await login({ phone, pin: secret }) };
  } catch (e) {
    // The same words either way, so nobody learns which numbers are admins.
    if (e instanceof Fail && e.status === 401) throw new Fail('Wrong number, PIN or password', 401);
    throw e;
  }
}
/** An unfinished round is a lost one: the stake was taken when it started, and nothing is paid back. */
const forfeit = (userId, on) => q("UPDATE rounds SET status = 'abandoned' WHERE user_id = ? AND status = 'active'", [userId], on);
/** Closes every round whose player has been gone too long. Run before anything reads or changes a round. */
const lapse = () => q("UPDATE rounds SET status = 'abandoned' WHERE status = 'active' AND seen_at < ?", [Date.now() - IDLE_MS]);
/** Signing out of the game ends the session, and with it any round still open. */
export async function logout(token) {
  const id = sha256(token ?? '');
  const s = await one('SELECT * FROM sessions WHERE id = ?', [id]);
  await q('DELETE FROM sessions WHERE id = ?', [id]);
  if (s?.scope === 'game') await forfeit(s.user_id);
}
/** The open game says it is still there. */
async function ping(u) {
  const r = await q("UPDATE rounds SET seen_at = ? WHERE user_id = ? AND status = 'active'", [Date.now(), u.id]);
  return { active: r.affectedRows === 1 };
}

// Practice and real money are separate fields; nothing ever moves between them.
const wallet = (practice) => (practice ? 'practice' : 'balance');
/** The check and the change are one step, so a balance can never be spent twice or go below zero. `w` is one of two fixed names. */
export async function debit(userId, amount, practice, on) {
  const w = wallet(practice);
  must((await q(`UPDATE users SET ${w} = ${w} - ? WHERE id = ? AND ${w} >= ?`, [amount, userId, amount], on)).affectedRows === 1, 'Not enough balance');
}
export const credit = (userId, amount, practice, on) => q(`UPDATE users SET ${wallet(practice)} = ${wallet(practice)} + ? WHERE id = ?`, [amount, userId], on);

/** The apple at which the multiplier first reaches the player's target, or 0 for no automatic cash-out. */
function autoApple(target, rtp, step) {
  if (target === undefined || target === null || target === '') return 0;
  const x = Number(target);
  must(Number.isFinite(x) && x >= 1.01 && x <= 1000, 'Auto cash-out must be 1.01× to 1000×');
  return Math.min(MAX_FOODS, Math.max(1, Math.ceil((x - rtp) / step - 1e-9) + 1));
}

async function start(u, { stake, clientSeed, mode, tournament, autoCash }) {
  if (tournament) return startRun(u, tournament, clientSeed);
  const free = mode === 'free', demo = mode === 'real' || free ? 0 : 1;
  const s = limits(u, await settings());
  must(!u.blocked, 'Your account is suspended. Contact support', 403);
  // A free stake is the amount the owner chose, whatever the browser asks for.
  if (free) must(freeOf(u), 'You have no free stake to use', 402);
  const ksh = free ? u.free_stake / 100 : whole(stake, 'Enter a stake');
  must(free || (ksh >= s.minStake && ksh <= s.maxStake), `Stake must be ${s.minStake} to ${s.maxStake}`);
  must(!demo || !demoBarred(u), 'The demo is closed on this account. Play with real money');
  must(!demo || u.demo_until > Date.now(), 'Your demo has ended. Deposit to keep playing', 402);
  const cs = String(clientSeed ?? '').slice(0, 64) || newSeed().slice(0, 16);
  const busy = 'Finish your current round first';
  await tx(async (on) => {
    await lockUser(u.id, on);
    must(!(await openRound(u.id, on)), busy);
    if (free) {
      const used = await q('UPDATE users SET free_count = free_count - 1 WHERE id = ? AND free_count > 0 AND free_stake = ? AND free_until > ?', [u.id, ksh * 100, Date.now()], on);
      must(used.affectedRows === 1, 'You have no free stake to use', 402);
    } else {
      await debit(u.id, ksh * 100, demo, on);
      if (!demo) {
        await markInvested(u.id, on);
        await q('UPDATE users SET locked = GREATEST(locked - ?, 0) WHERE id = ?', [ksh * 100, u.id], on);
      }
    }
    // Some rounds are lost on the first apple; the others pay more, so the average paid back stays the same.
    const seed = newSeed(), risk = s.firstRisk / 100, rtp = s.rtp / 100 / (1 - risk), step = s.step / 100 / (1 - risk);
    const auto_at = autoApple(autoCash, rtp, step); // a bad target throws, and the stake is returned with the transaction
    await insert('rounds', { user_id: u.id, stake: ksh * 100, rtp, step, risk, seed, hash: sha256(seed), client_seed: cs,
      poison_at: poisonAt(seed, cs, rtp, step, risk), status: 'active', created: Date.now(), seen_at: Date.now(), demo, free: free ? 1 : 0, auto_at }, on);
  }).catch(unique(busy));
}
/** A tournament run: no stake, no poisoned apple, and the apples eaten are the score. */
async function startRun(u, tournament, clientSeed) {
  must(!u.blocked, 'Your account is suspended. Contact support', 403);
  const busy = 'Finish your current round first';
  await tx(async (on) => {
    await lockUser(u.id, on);
    must(!(await openRound(u.id, on)), busy);
    const t = await cup.mayPlay(u.id, tournament, on);
    const seed = newSeed();
    await insert('rounds', { user_id: u.id, tournament_id: t.id, stake: 0, rtp: 0, step: 0, risk: 0, seed, hash: sha256(seed), client_seed: String(clientSeed ?? '').slice(0, 64) || newSeed().slice(0, 16),
      poison_at: 0, status: 'active', created: Date.now(), seen_at: Date.now() }, on);
  }).catch(unique(busy));
}
const active = async (u, on) => { const r = await openRound(u.id, on); must(r, 'No active round', 409); return r; };
/** Changes a round only while it is still open, so it can be finished once. */
async function update(r, set, on) {
  must((await q("UPDATE rounds SET ? WHERE id = ? AND status = 'active'", [set, r.id], on)).affectedRows === 1, 'No active round', 409);
  return { ...r, ...set };
}
async function settle(r, foods, on) {
  const paid = winnings(r, foods);
  const done = await update(r, { status: 'cashed', foods, paid }, on);
  await credit(r.user_id, paid, r.demo, on);
  return done;
}
/** n is the food number the client thinks it is eating; a repeated request is ignored. */
function eat(u, { n }) {
  return tx(async (on) => {
    await lockUser(u.id, on);
    const r = await active(u, on);
    if (n !== r.foods + 1) return {};
    // The snake needs several moves to reach an apple. Anything quicker is a script calling the API.
    must(Date.now() - (r.ate || r.created) >= 300, 'Too fast', 429);
    // An apple eaten after the closing time does not count.
    if (r.tournament_id && !(await cup.isLive(r.tournament_id, on))) return { ended: publicRound(await update(r, { status: 'abandoned' }, on)) };
    if (n === r.poison_at) return { ended: publicRound(await update(r, { status: 'poisoned' }, on)) };
    if (n >= MAX_FOODS || (r.auto_at && n >= r.auto_at)) return { ended: publicRound(await settle(r, n, on)) };
    await update(r, { foods: n, ate: Date.now(), seen_at: Date.now() }, on);
    return {};
  });
}
/** The snake ran into itself: the round is over and the stake is lost. */
async function bite(u) { return { ended: publicRound(await update(await active(u), { status: 'bitten' })) }; }

function cashout(u) {
  return tx(async (on) => {
    await lockUser(u.id, on);
    const r = await active(u, on);
    must(r.foods >= 1, 'Eat at least one food first');
    return { ended: publicRound(await settle(r, r.foods, on)) };
  });
}

async function deposit(u, { amount, method }) {
  const ksh = whole(amount, 'Enter an amount');
  const s = await settings();
  must(!u.blocked, 'Your account is suspended. Contact support', 403);
  must(ksh >= s.minDeposit && ksh <= s.maxDeposit, `Deposit KSh ${s.minDeposit} to ${s.maxDeposit.toLocaleString('en-KE')}`);
  // Money only ever enters a wallet after a payment provider confirms it, and only through a live method.
  const on = (await pay.enabled()).filter((x) => x.env === 'live');
  const g = method ? on.find((x) => x.id === Number(method)) : on.find((x) => x.isDefault) ?? on[0];
  must(g, on.length ? 'That payment method is not available' : 'Deposits are not available right now', 503);
  // One prompt a minute. Claimed before sending, so two taps at once cannot both send one.
  const claim = await q('UPDATE users SET prompted = ? WHERE id = ? AND prompted < ?', [Date.now(), u.id, Date.now() - 60000]);
  must(claim.affectedRows === 1, 'Wait a minute before the next prompt', 429);
  let checkout;
  try { checkout = await stkPush(g, (await pay.config()).callbackSecret, u.phone, ksh); } catch (e) {
    await q('UPDATE users SET prompted = 0 WHERE id = ?', [u.id]);
    console.error(`STK push failed (${g.label}):`, e.message);
    throw new Fail('M-Pesa did not accept the request', 502);
  }
  const id = await insert('deposits', { user_id: u.id, amount: ksh * 100, checkout, gateway_id: g.id, status: 'pending', created: Date.now() });
  return { depositId: id };
}
export async function confirmDeposit(checkout, callback) {
  const d = await one("SELECT * FROM deposits WHERE checkout = ? AND status = 'pending'", [String(checkout ?? '')]);
  const g = d && await pay.gateway(d.gateway_id);
  if (!g) return;
  const ok = await outcome(g, d, callback);
  if (ok === null) return;
  await tx(async (on) => {
    await lockUser(d.user_id, on);
    const changed = (await q("UPDATE deposits SET status = ? WHERE id = ? AND status = 'pending'", [ok ? 'paid' : 'failed', d.id], on)).affectedRows;
    if (changed && ok) { await credit(d.user_id, d.amount, false, on); await markInvested(d.user_id, on); await rewardReferrer(d, on); }
  });
}
/** The referrer's share of a friend's first deposit. It can be staked at once, and withdrawn only after it has been. */
async function rewardReferrer(d, on) {
  const friend = await userRow(d.user_id, on);
  if (!friend.referrer_id) return;
  if ((await one("SELECT COUNT(*) AS n FROM deposits WHERE user_id = ? AND status = 'paid'", [d.user_id], on)).n !== 1) return;
  const bonus = Math.floor(d.amount * (await settings(on)).referralRate / 100);
  if (bonus <= 0) return;
  const paid = await q('UPDATE users SET balance = balance + ?, locked = locked + ?, invested = 1 WHERE id = ? AND admin = 0 AND blocked = 0', [bonus, bonus, friend.referrer_id], on);
  // admin_id 0 marks money the system added, not an owner.
  if (paid.affectedRows) await insert('adjustments', { user_id: friend.referrer_id, admin_id: 0, amount: bonus, reason: 'Referral bonus', created: Date.now() }, on);
}
async function withdraw(u, { amount }) {
  const s = await settings(), ksh = whole(amount, 'Enter an amount');
  must(ksh >= s.minWithdraw, `Minimum withdrawal is KSh ${s.minWithdraw}`);
  must(ksh <= s.maxWithdraw, `Maximum withdrawal is KSh ${s.maxWithdraw.toLocaleString('en-KE')}`);
  const waiting = 'You already have a pending withdrawal';
  await tx(async (on) => {
    await lockUser(u.id, on);
    must(!(await one("SELECT id FROM withdrawals WHERE user_id = ? AND status = 'pending'", [u.id], on)), waiting);
    const { balance, locked } = await userRow(u.id, on);
    must(!locked || balance < ksh * 100 || balance - locked >= ksh * 100, 'Referral bonus must be staked before it can be withdrawn');
    await debit(u.id, ksh * 100, false, on);
    await insert('withdrawals', { user_id: u.id, amount: ksh * 100, fee: feeOn(ksh * 100, s.withdrawFee), status: 'pending', created: Date.now() }, on);
  }).catch(unique(waiting));
  return {};
}

const RANGES = { rtp: [30, 97], step: [1, 50], minStake: [10, 100000], maxStake: [10, 100000], minWithdraw: [10, 100000], minDeposit: [1, 150000], maxDeposit: [1, 150000], firstRisk: [0, 30], withdrawFee: [0, 50], maxWithdraw: [10, 1000000], referralRate: [0, 50] };
async function saveSettings(body) {
  const next = { ...await settings() };
  for (const [k, [lo, hi]] of Object.entries(RANGES)) {
    if (body[k] === undefined) continue;
    const v = Number(body[k]);
    must(Number.isFinite(v) && v >= lo && v <= hi, `${k} must be ${lo} to ${hi}`);
    next[k] = v;
  }
  must(next.minStake <= next.maxStake, 'Minimum stake is above the maximum');
  must(next.minWithdraw <= next.maxWithdraw, 'Minimum withdrawal is above the maximum');
  must(next.minDeposit <= next.maxDeposit, 'Minimum deposit is above the maximum');
  const name = body.appName === undefined ? null : String(body.appName).trim();
  must(name === null || (name.length >= 2 && name.length <= 30), 'Name must be 2 to 30 characters');
  await tx(async (on) => {
    await writeDoc('settings', Object.fromEntries(Object.keys(RANGES).map((k) => [k, next[k]])), on);
    if (name) await pay.setConfig('appName', name, on);
  });
}
/** Payment method actions. All of them need the admin session; none of them asks for the PIN again. */
async function methods(route, body) {
  if (route === 'admin/method/secrets') { const s = await pay.secretsOf(body.id); must(s, 'Not found', 404); return { secrets: s }; }
  if (route === 'admin/method/test') {
    const g = await pay.gateway(body.id);
    must(g, 'Not found', 404);
    must(!missing(g).filter((k) => k !== 'appUrl').length, `Add these first: ${missing(g).join(', ')}`);
    try { await testToken(g); } catch (e) { throw new Fail(e.message, 502); }
    return { ok: true };
  }
  let error;
  if (route === 'admin/method') error = await pay.save(body, newSeed);
  else if (route === 'admin/method/default') error = await pay.setDefault(body.id);
  else if (route === 'admin/method/delete') await pay.remove(body.id);
  else must(false, 'Not found', 404);
  must(!error, error);
}
const byUser = async (sql) => new Map((await q(sql)).map((r) => [r.user_id, r]));
/** Money figures are real-wallet only: demo rounds never appear in them. Only paid deposits count as money received. */
async function adminData(me) {
  const real = "demo = 0 AND tournament_id IS NULL AND status <> 'active'";
  const [people, dep, rnd, wd, gates, withdrawals, deposits, audit] = await Promise.all([
    q('SELECT * FROM users ORDER BY id DESC'),
    byUser("SELECT user_id, SUM(amount) AS deposited FROM deposits WHERE status = 'paid' GROUP BY user_id"),
    byUser(`SELECT user_id, SUM(IF(${real} AND free = 0, stake, 0)) AS staked, SUM(IF(demo = 0, paid, 0)) AS won, SUM(IF(${real}, 1, 0)) AS rounds, SUM(IF(demo = 1, 1, 0)) AS demoRounds, MAX(created) AS lastPlayed FROM rounds GROUP BY user_id`),
    byUser("SELECT user_id, SUM(IF(status = 'paid', amount, 0)) AS withdrawn, SUM(IF(status = 'pending', amount, 0)) AS pending, SUM(IF(status = 'paid', fee, 0)) AS fees FROM withdrawals GROUP BY user_id"),
    q('SELECT id, label FROM gateways'),
    q("SELECT * FROM withdrawals ORDER BY status = 'pending' DESC, id DESC LIMIT 500"),
    q('SELECT * FROM deposits ORDER BY id DESC LIMIT 500'), q('SELECT * FROM audit ORDER BY id DESC LIMIT 300'),
  ]);
  const person = new Map(people.map((u) => [u.id, u])), label = new Map(gates.map((g) => [g.id, g.label]));
  const users = people.map((u) => {
    const d = dep.get(u.id), r = rnd.get(u.id), w = wd.get(u.id);
    return { id: u.id, name: u.name, phone: u.phone, balance: u.balance, admin: u.admin, blocked: u.blocked, noOffers: !!u.no_offers, practice: u.practice, demoUntil: u.demo_until, created: u.created,
      invested: invested(u), free: freeOf(u), minStake: u.min_stake ?? null, maxStake: u.max_stake ?? null, deposited: d?.deposited ?? 0, staked: r?.staked ?? 0, won: r?.won ?? 0, rounds: r?.rounds ?? 0,
      demoRounds: r?.demoRounds ?? 0, withdrawn: w?.withdrawn ?? 0, pending: w?.pending ?? 0, lastPlayed: r?.lastPlayed ?? null };
  });
  const sum = (map, key) => [...map.values()].reduce((n, r) => n + r[key], 0);
  return { me: { twoFactor: !!(await userRow(me.id)).totp_on }, tournaments: await cup.forAdmin(), promotions: await promo.forAdmin(), appName: await appName(), settings: await settings(), paymentMode: await pay.paymentMode(), wentLive: await pay.wentLive(), methods: await pay.adminMethods(), users,
    withdrawals: withdrawals.filter((w) => person.has(w.user_id)).map((w) => ({ id: w.id, userId: w.user_id, amount: w.amount, fee: w.fee, status: w.status, created: w.created,
      resolved: w.resolved, ref: w.ref, note: w.note, name: person.get(w.user_id).name, phone: person.get(w.user_id).phone })),
    deposits: deposits.filter((d) => person.has(d.user_id)).map((d) => ({ id: d.id, amount: d.amount, status: d.status, created: d.created,
      name: person.get(d.user_id).name, phone: person.get(d.user_id).phone, method: label.get(d.gateway_id) ?? null })),
    series: await series(14),
    audit: audit.map((a) => ({ id: a.id, action: a.action, detail: a.detail, ip: a.ip, created: a.created, name: person.get(a.admin_id)?.name ?? null })),
    stats: { rounds: sum(rnd, 'rounds'), staked: sum(rnd, 'staked'), paid: sum(rnd, 'won'), fees: sum(wd, 'fees') } };
}
/** Daily totals in Kenyan time, oldest first, with empty days included. */
async function series(days) {
  const EAT = 3 * 3600e3, key = (t) => new Date(t + EAT).toISOString().slice(0, 10);
  const out = Array.from({ length: days }, (_, i) => ({ day: key(Date.now() - (days - 1 - i) * 864e5), deposits: 0, staked: 0, paid: 0 }));
  const by = new Map(out.map((d) => [d.day, d])), since = Date.now() - days * 864e5;
  for (const d of await q("SELECT amount, created FROM deposits WHERE status = 'paid' AND created > ?", [since])) { const x = by.get(key(d.created)); if (x) x.deposits += d.amount; }
  for (const r of await q("SELECT stake, paid, free, created FROM rounds WHERE demo = 0 AND tournament_id IS NULL AND status IN ('cashed','poisoned','crashed','bitten','abandoned') AND created > ?", [since])) { const x = by.get(key(r.created)); if (x) { x.staked += r.free ? 0 : r.stake; x.paid += r.paid; } }
  return out;
}
/** The last moment of a chosen day, Kenyan time. */
function endOf(until, what) {
  must(/^\d{4}-\d{2}-\d{2}$/.test(until), `Choose the last day of the ${what}`);
  const end = Date.parse(`${until}T23:59:59+03:00`);
  must(end > Date.now(), 'The end date must be today or later');
  return end;
}
/** The players the owner picked. All of them must exist. */
export async function picked(id, ids) {
  const list = [...new Set((Array.isArray(ids) ? ids : [id]).map((v) => whole(v, 'Unknown player')))];
  must(list.length >= 1 && list.length <= 500, 'Choose 1 to 500 players');
  const found = await q('SELECT * FROM users WHERE id IN (?)', [list]);
  must(found.length === list.length, 'Unknown player', 404);
  must(found.every((u) => !u.admin), 'An admin account cannot play or receive rewards');
  return found;
}
/** Set a demo balance and the last day it can be used; amount 0 ends it.
 *  Only for picked players, and it works even after they have used real money. */
async function grantDemo({ id, ids, amount, until }) {
  const ksh = Number(amount);
  must(Number.isInteger(ksh) && ksh >= 0 && ksh <= 1000000, 'Demo amount must be 0 to 1,000,000');
  const end = ksh > 0 ? endOf(until, 'demo') : 0;
  const set = { practice: ksh * 100, demo_until: end };
  const people = await picked(id, ids), house = await settings();
  if (ksh > 0) must(people.every((u) => ksh >= limits(u, house).minStake), 'The demo must cover at least one minimum stake');
  await tx(async (on) => {
    for (const u of people) await q('UPDATE users SET ?, invested = ? WHERE id = ?', [{ ...set, demo_granted: ksh > 0 ? 1 : 0 }, invested(u) ? 1 : 0, u.id], on);
  });
}
/** Free stakes for picked players: so many rounds at so much each, until a date. 0 rounds takes them back. */
async function grantFree({ id, ids, stake, rounds, until }) {
  const count = Number(rounds), ksh = Number(stake);
  must(Number.isInteger(count) && count >= 0 && count <= 100, 'Choose 0 to 100 free rounds');
  must(count === 0 || (Number.isInteger(ksh) && ksh >= 10 && ksh <= 10000), 'A free stake is KSh 10 to 10,000');
  const end = count ? endOf(until, 'free stake') : 0, people = await picked(id, ids);
  await q('UPDATE users SET free_count = ?, free_stake = ?, free_until = ? WHERE id IN (?)', [count, count ? ksh * 100 : 0, end, people.map((u) => u.id)]);
}
const player = async (id) => { const p = await userRow(whole(id, 'Unknown player')); must(p, 'Unknown player', 404); return p; };
/** Name, and stake limits that override the house ones. An empty limit goes back to the house value. */
async function editPlayer({ id, name, minStake, maxStake }) {
  const p = await player(id), s = await settings();
  name = String(name ?? '').trim();
  must(name.length >= 2 && name.length <= 40, 'Name must be 2 to 40 characters');
  const lim = (v) => (v === '' || v === undefined || v === null ? null : whole(v, 'Stake limits must be whole shillings'));
  const lo = lim(minStake), hi = lim(maxStake);
  must(lo === null || (lo >= 10 && lo <= 100000), 'Minimum stake is 10 to 100,000');
  must(hi === null || (hi >= 10 && hi <= 100000), 'Maximum stake is 10 to 100,000');
  must((lo ?? s.minStake) <= (hi ?? s.maxStake), 'Minimum stake is above the maximum');
  await q('UPDATE users SET name = ?, min_stake = ?, max_stake = ? WHERE id = ?', [name, lo, hi, p.id]);
}
async function resetPin(u, { id }) {
  const p = await player(id);
  must(!p.admin, 'Owner accounts are managed on the server');
  const pin = newPin();
  await tx(async (on) => {
    await q('UPDATE users SET pin = ?, fails = 0, locked_until = 0 WHERE id = ?', [hashPin(pin), p.id], on);
    await q('DELETE FROM sessions WHERE user_id = ?', [p.id], on);
    await forfeit(p.id, on);
  });
  return { pin };
}
async function signOutPlayer(u, { id }) {
  const p = await player(id);
  must(p.id !== u.id, 'Use Sign out for your own account');
  await q('DELETE FROM sessions WHERE user_id = ?', [p.id]);
  await forfeit(p.id);
}
/** Add to or take from a real wallet. Every change is recorded with who did it and why, and the player sees it. */
async function adjust(u, { id, amount, reason }) {
  const p = await player(id), ksh = Number(amount);
  must(!p.admin, 'Owner wallets cannot be adjusted');
  reason = String(reason ?? '').trim();
  must(Number.isInteger(ksh) && ksh !== 0 && Math.abs(ksh) <= 1000000, 'Enter an amount between -1,000,000 and 1,000,000');
  must(reason.length >= 3 && reason.length <= 120, 'Give a reason of 3 to 120 characters');
  await tx(async (on) => {
    await lockUser(p.id, on);
    const r = await q('UPDATE users SET balance = balance + ? WHERE id = ? AND balance >= ?', [ksh * 100, p.id, -ksh * 100], on);
    must(r.affectedRows === 1, 'That would take the balance below zero');
    if (ksh > 0) await markInvested(p.id, on);
    await insert('adjustments', { user_id: p.id, admin_id: u.id, amount: ksh * 100, reason, created: Date.now() }, on);
  });
}
async function suspend(u, { id, blocked }) {
  const p = await player(id);
  must(!p.admin, 'Owner accounts cannot be suspended');
  await q('UPDATE users SET blocked = ? WHERE id = ?', [blocked ? 1 : 0, p.id]);
}
/** One player's activity. Seeds are never selected: an open round's seed would reveal its poisoned apple. */
async function playerDetail({ id }) {
  const who = whole(id, 'Unknown player');
  const [rounds, deposits, adjustments] = await Promise.all([
    q('SELECT id, free, stake, foods, status, paid, demo, created FROM rounds WHERE tournament_id IS NULL AND user_id = ? ORDER BY id DESC LIMIT 50', [who]),
    q('SELECT id, amount, status, created FROM deposits WHERE user_id = ? ORDER BY id DESC LIMIT 50', [who]),
    q('SELECT id, amount, reason, created FROM adjustments WHERE user_id = ? ORDER BY id DESC LIMIT 50', [who]),
  ]);
  return { rounds, deposits, adjustments };
}
/** Approve, reject or just comment on one or many waiting requests. All of them change, or none do. */
async function resolve({ ids, action, note, refs }) {
  must(['paid', 'rejected', 'comment'].includes(action), 'Unknown action');
  must(Array.isArray(ids) && ids.length >= 1 && ids.length <= 200, 'Choose 1 to 200 requests');
  note = String(note ?? '').trim();
  must(note.length <= 200, 'Keep the comment under 200 characters');
  must(action !== 'comment' || note, 'Write a comment first');
  await tx(async (on) => {
    for (const id of new Set(ids.map(Number))) {
      const ref = String(refs?.[id] ?? '').trim().toUpperCase();
      must(!ref || /^[A-Z0-9]{6,20}$/.test(ref), 'An M-Pesa code is 6 to 20 letters and numbers');
      const set = action === 'comment' ? { note, unread: 1 } : { status: action, ref: action === 'paid' ? ref || null : null, note: note || null, resolved: Date.now(), unread: 1 };
      const w = await one("SELECT * FROM withdrawals WHERE id = ? AND status = 'pending' FOR UPDATE", [id], on);
      must(w, 'One of these was already handled. Nothing was changed', 409);
      await q('UPDATE withdrawals SET ? WHERE id = ?', [set, id], on);
      if (action === 'rejected') await credit(w.user_id, w.amount, false, on);
    }
  });
}
/** Recorded once: when this player agreed to the terms. */
const acceptTerms = async (u) => { await q('UPDATE users SET terms_at = ? WHERE id = ? AND terms_at = 0', [Date.now(), u.id]); };
/** What a player cannot do before agreeing. Withdrawing is never held back. */
const NEEDS_TERMS = ['start', 'deposit', 'join'];
/** The player has read their messages. */
const seen = async (u) => { await q('UPDATE withdrawals SET unread = 0 WHERE user_id = ?', [u.id]); };

/** The player's own choice about promotions. */
const offers = async (u, { on }) => { await q('UPDATE users SET no_offers = ? WHERE id = ?', [on ? 0 : 1, u.id]); };

/** What goes in the log: the request without any secret. */
const HIDDEN = ['image', 'consumerKey', 'consumerSecret', 'passkey', 'password', 'current', 'next', 'pin'];
const summary = (body) => JSON.stringify(Object.fromEntries(Object.entries(body ?? {}).filter(([k, v]) => !HIDDEN.includes(k) && v !== '' && v !== undefined)));

export { changePassword };
export async function handle(method, route, u, body, ip = '') {
  must(u, 'Sign in first', 401);
  await lapse();
  if (route === 'ping' && method === 'POST') return ping(u);
  if (route === 'me' && method === 'GET') {
    for (const d of await q("SELECT checkout FROM deposits WHERE user_id = ? AND status = 'pending' AND created < ?", [u.id, Date.now() - 15000])) await confirmDeposit(d.checkout).catch(() => {});
    return state(u.id);
  }
  if (route.startsWith('admin')) {
    must(u.admin && u.scope === 'admin', 'Not allowed', 403);
    const audit = () => method === 'POST' && log(u.id, route.replace('admin/', ''), summary(body), ip);
    if (method === 'POST' && route === 'admin/player') return playerDetail(body);
    if (method === 'POST' && route.startsWith('admin/method')) { const out = await methods(route, body); await audit(); if (out) return out; }
    else if (method === 'POST' && route === 'admin/pin') { const out = await resetPin(u, body); await audit(); return { ...out, ...await adminData(u) }; }
    else if (method === 'POST' && route === 'admin/player/create') { const pin = await addPlayer(body); await audit(); return { pin, ...await adminData(u) }; }
    else if (method === 'POST' && route === 'admin/player/edit') await editPlayer(body);
    else if (method === 'POST' && route === 'admin/player/signout') await signOutPlayer(u, body);
    else if (method === 'POST' && route === 'admin/player/adjust') await adjust(u, body);
    else if (method === 'POST' && route === 'admin/settings') await saveSettings(body);
    else if (method === 'POST' && route === 'admin/withdrawal') await resolve(body);
    else if (method === 'POST' && route === 'admin/demo') await grantDemo(body);
    else if (method === 'POST' && route === 'admin/free') await grantFree(body);
    else if (method === 'POST' && route === 'admin/suspend') await suspend(u, body);
    else if (method === 'POST' && route === 'admin/tournament') await cup.create(body);
    else if (method === 'POST' && route === 'admin/tournament/invite') await cup.invite(body);
    else if (method === 'POST' && route === 'admin/tournament/disqualify') await cup.disqualify(body);
    else if (method === 'POST' && route === 'admin/tournament/pay') await cup.payOut(body);
    else if (method === 'POST' && route === 'admin/tournament/cancel') await cup.cancel(body);
    else if (method === 'POST' && route === 'admin/promotion') await promo.save(body);
    else if (method === 'POST' && route === 'admin/promotion/toggle') await promo.toggle(body);
    else if (method === 'POST' && route === 'admin/promotion/delete') await promo.remove(body);
    else must(method === 'GET' && route === 'admin', 'Not found', 404);
    if (!route.startsWith('admin/method')) await audit();
    return adminData(u);
  }
  const actions = { start, eat, bite, cashout, deposit, withdraw, seen, join: cup.join, 'result-seen': cup.resultSeen, 'promo-seen': promo.shown, 'promo-click': promo.clicked, offers, 'accept-terms': acceptTerms };
  must(method === 'POST' && Object.hasOwn(actions, route), 'Not found', 404);
  must(u.terms_at || !NEEDS_TERMS.includes(route), 'Accept the terms and conditions first', 403);
  const extra = (await actions[route](u, body)) ?? {};
  return { ...await state(u.id), ...extra };
}
