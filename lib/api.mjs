import { randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import { col, row, nextId, settings, tx } from './db.mjs';
import { MAX_FOODS, newSeed, sha256, poisonAt, payout } from './fair.mjs';
import { token as testToken, stkPush, outcome, missing } from './mpesa.mjs';
import * as pay from './gateways.mjs';
import { feeOn, IDLE_MS } from './rules.mjs';

export class Fail extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }
const must = (cond, msg, status) => { if (!cond) throw new Fail(msg, status); };
const find = (name, filter, sort = { _id: -1 }, limit = 0, projection) => col(name).find(filter, { projection }).sort(sort).limit(limit).toArray().then((list) => list.map(row));
const whole = (v, msg) => { const n = Number(v); must(Number.isInteger(n) && n > 0, msg); return n; };

const phoneOf = (p) => { const m = String(p ?? '').replace(/\s/g, '').match(/^(?:\+?254|0)([17]\d{8})$/); must(m, 'Enter a valid Safaricom number'); return '254' + m[1]; };
const hashPin = (pin, salt = randomBytes(16).toString('hex')) => `${salt}:${scryptSync(pin, salt, 32).toString('hex')}`;
const pinOk = (pin, stored) => timingSafeEqual(Buffer.from(hashPin(pin, stored.split(':')[0])), Buffer.from(stored));

/** A game session never carries admin rights, even for the owner's own account. Admin sessions come only from adminLogin. */
export async function userFor(token, scope = 'game') {
  if (!token) return null;
  const s = await col('sessions').findOne({ _id: sha256(token), scope, expires: { $gt: Date.now() } });
  const u = s && row(await col('users').findOne({ _id: s.user_id }));
  return u && (scope !== 'admin' || u.admin) ? { ...u, scope } : null;
}
async function startSession(userId, scope = 'game', hours = 7 * 24) {
  const token = randomBytes(32).toString('hex');
  await col('sessions').deleteMany({ expires: { $lt: Date.now() } });
  await col('sessions').insertOne({ _id: sha256(token), user_id: userId, expires: Date.now() + hours * 3600e3, scope });
  return token;
}
export const log = async (adminId, action, detail = '', ip = '', session) => col('audit').insertOne({ _id: await nextId('audit'), admin_id: adminId, action, detail: String(detail).slice(0, 400), ip: String(ip).slice(0, 60), created: Date.now() }, { session });

/** Counts a sign-in attempt before the secret is checked, so parallel guesses cannot slip past the limit.
 *  The fifth attempt in a row locks the account for 15 minutes; success clears the count. */
async function attempt(userId, fails, lock) {
  const next = { $add: [{ $ifNull: [`$${fails}`, 0] }, 1] };
  const r = await col('users').updateOne({ _id: userId, $or: [{ [lock]: { $exists: false } }, { [lock]: { $lt: Date.now() } }] },
    [{ $set: { [lock]: { $cond: [{ $gte: [next, 5] }, Date.now() + 9e5, 0] }, [fails]: { $cond: [{ $gte: [next, 5] }, 0, next] } } }]);
  must(r.matchedCount === 1, 'Too many tries. Wait 15 minutes', 429);
}
const cleared = (userId, fails, lock) => col('users').updateOne({ _id: userId }, { $set: { [fails]: 0, [lock]: 0 } });

/** Makes an existing account an owner. Only reachable from the server (admin.mjs), never from the website. */
export async function grantAdmin(phone) {
  const u = row(await col('users').findOne({ phone: phoneOf(phone) }));
  must(u, 'No account has that number. Create it in the game first');
  const password = randomBytes(12).toString('base64url');
  await tx(async (session) => {
    await col('users').updateOne({ _id: u.id }, { $set: { admin: 1, admin_password: hashPin(password), admin_fails: 0, admin_locked: 0 } }, { session });
    await col('sessions').deleteMany({ user_id: u.id }, { session });
    await log(u.id, 'admin access granted on the server', '', '', session);
  });
  return password;
}
export async function adminLogin({ phone, password }, ip = '') {
  const u = row(await col('users').findOne({ phone: phoneOf(phone) }));
  const owner = !!(u?.admin && u.admin_password);
  if (owner) await attempt(u.id, 'admin_fails', 'admin_locked');
  if (!owner || !pinOk(String(password ?? '').slice(0, 200), u.admin_password)) {
    if (owner) await log(u.id, 'failed admin sign-in', '', ip);
    throw new Fail('Wrong number or password', 401); // the same answer whether or not the number is an owner's
  }
  await cleared(u.id, 'admin_fails', 'admin_locked');
  await log(u.id, 'admin signed in', '', ip);
  return startSession(u.id, 'admin', 8);
}
async function changePassword(u, { current, next }) {
  must(pinOk(String(current ?? '').slice(0, 200), u.admin_password), 'Your current password is wrong');
  next = String(next ?? '');
  must(next.length >= 12 && next.length <= 100, 'Use at least 12 characters');
  await tx(async (session) => {
    await col('users').updateOne({ _id: u.id }, { $set: { admin_password: hashPin(next) } }, { session });
    await col('sessions').deleteMany({ user_id: u.id, scope: 'admin' }, { session });
  });
  return startSession(u.id, 'admin', 8);
}

/** What cashing out pays. A free stake is the house's money, so only the winnings above it are paid. */
const winnings = (r, foods) => Math.max(0, payout(r.stake, foods, r.step, r.rtp) - (r.free ? r.stake : 0));
const publicRound = (r) => r && ({ id: r.id, stake: r.stake, step: r.step, rtp: r.rtp, foods: r.foods, status: r.status, hash: r.hash,
  clientSeed: r.client_seed, paid: r.paid, practice: !!r.demo, free: !!r.free, value: winnings(r, r.foods),
  ...(r.status === 'active' ? {} : { seed: r.seed, poisonAt: r.poison_at }) });

const appName = async () => (await pay.config()).appName || 'Snake Stake';
/** Stake limits for one player: their own if the owner set any, otherwise the house limits. */
const limits = (u, s) => ({ ...s, minStake: u.min_stake ?? s.minStake, maxStake: u.max_stake ?? s.maxStake });
/** The only settings a player's browser is sent. The level and the odds stay with the owner. */
const PLAYER_SETTINGS = ['minStake', 'maxStake', 'minDeposit', 'maxDeposit', 'minWithdraw', 'maxWithdraw', 'withdrawFee'];
/** The demo is for people who have not put money in yet: real money closes it. The owner can still give one person a new one. */
const invested = (u) => !!u.invested || u.balance > 0;
const demoBarred = (u) => invested(u) && !u.demo_granted;
/** Runs once, the first time real money reaches an account. */
const closeDemo = (userId, session) => col('users').updateOne({ _id: userId, invested: { $ne: 1 } }, { $set: { invested: 1, practice: 0, demo_until: 0, demo_granted: 0 } }, { session });
/** Free stakes the player can use now, or null. */
const freeOf = (u) => (u.free_count > 0 && u.free_until > Date.now() ? { rounds: u.free_count, stake: u.free_stake, until: u.free_until } : null);
const demoOver = (u, s) => !(u.demo_until > Date.now()) || u.practice < s.minStake * 100;

async function state(userId) {
  const u = row(await col('users').findOne({ _id: userId })), s = limits(u, await settings());
  const round = publicRound(row(await col('rounds').findOne({ user_id: userId, status: 'active' }))) ?? null;
  const mine = { user_id: userId };
  // No demo at all, or one that real money has replaced: the game shows nothing about it.
  const over = demoOver(u, s), demoClosed = !round?.practice && (!u.demo_until || demoBarred(u) || (invested(u) && over));
  const [messages, history, deposits, withdrawals, adjustments, methods] = await Promise.all([
    find('withdrawals', { ...mine, unread: 1 }, { _id: -1 }, 20),
    find('rounds', { ...mine, status: { $ne: 'active' } }, { _id: -1 }, 20),
    find('deposits', mine, { created: -1 }, 20), find('withdrawals', mine, { created: -1 }, 20), find('adjustments', mine, { created: -1 }, 20),
    pay.publicMethods(),
  ]);
  const entry = (type, t, extra) => ({ type, id: t.id, amount: t.amount, status: t.status, created: t.created, note: null, ref: null, fee: 0, ...extra });
  return { appName: await appName(), settings: Object.fromEntries(PLAYER_SETTINGS.map((k) => [k, s[k]])), paymentMode: await pay.paymentMode(), methods: methods.filter((m) => u.admin || m.env === 'live'), round,
    user: { name: u.name, phone: u.phone, balance: u.balance, practice: demoClosed ? 0 : u.practice, invested: invested(u), demoClosed, free: freeOf(u), admin: !!u.admin, blocked: !!u.blocked,
      demoUntil: u.demo_until, demoOver: round?.practice ? false : demoClosed || over },
    messages: messages.map((m) => ({ id: m.id, amount: m.amount, fee: m.fee, status: m.status, note: m.note ?? null, ref: m.ref ?? null })),
    history: history.map(publicRound),
    transactions: [...deposits.map((t) => entry('deposit', t)), ...withdrawals.map((t) => entry('withdrawal', t, { note: t.note ?? null, ref: t.ref ?? null, fee: t.fee ?? 0 })),
      ...adjustments.map((t) => entry('adjustment', t, { status: 'paid', note: t.reason }))].sort((a, b) => b.created - a.created).slice(0, 20) };
}

/** Turns a clash with a unique index into the message a person should read. */
const unique = (message) => (e) => { if (e?.code === 11000) throw new Fail(message); throw e; };

async function createUser({ name, phone, pin }) {
  name = String(name ?? '').trim();
  must(name.length >= 2 && name.length <= 40, 'Enter a name of 2 to 40 characters');
  must(/^\d{6}$/.test(pin), 'PIN must be 6 digits');
  const p = phoneOf(phone), taken = 'That number already has an account';
  must(!(await col('users').findOne({ phone: p })), taken);
  const s = await settings(), id = await nextId('users');
  await col('users').insertOne({ _id: id, name, phone: p, pin: hashPin(pin), balance: 0, practice: s.demoOn ? s.demoAmount * 100 : 0, demo_until: s.demoOn && s.demoDays ? Date.now() + s.demoDays * 864e5 : 0,
    admin: 0, blocked: 0, fails: 0, locked_until: 0, admin_fails: 0, admin_locked: 0, created: Date.now() }).catch(unique(taken));
  return id;
}
export async function register(body) {
  must(body.adult === true, 'You must be 18 or older');
  return startSession(await createUser(body));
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
  const u = row(await col('users').findOne({ phone: phoneOf(phone) }));
  if (u) await attempt(u.id, 'fails', 'locked_until');
  if (!u || !pinOk(String(pin ?? ''), u.pin)) throw new Fail('Wrong number or PIN', 401);
  await cleared(u.id, 'fails', 'locked_until');
  return startSession(u.id);
}
/** An unfinished round is a lost one: the stake was taken when it started, and nothing is paid back. */
const forfeit = (filter, session) => col('rounds').updateMany({ ...filter, status: 'active' }, { $set: { status: 'abandoned' } }, { session });
/** Closes every round whose player has been gone too long. Run before anything reads or changes a round. */
const lapse = () => forfeit({ seen_at: { $not: { $gte: Date.now() - IDLE_MS } } });
/** Signing out of the game ends the session, and with it any round still open. */
export async function logout(token) {
  const s = await col('sessions').findOneAndDelete({ _id: sha256(token ?? '') });
  if (s?.scope === 'game') await forfeit({ user_id: s.user_id });
}
/** The open game says it is still there. */
async function ping(u) {
  const r = await col('rounds').updateOne({ user_id: u.id, status: 'active' }, { $set: { seen_at: Date.now() } });
  return { active: r.matchedCount === 1 };
}

// Practice and real money are separate fields; nothing ever moves between them.
const wallet = (practice) => (practice ? 'practice' : 'balance');
/** The filter and the change are one step, so a balance can never be spent twice or go below zero. */
async function debit(userId, amount, practice, session) {
  const w = wallet(practice);
  must((await col('users').updateOne({ _id: userId, [w]: { $gte: amount } }, { $inc: { [w]: -amount } }, { session })).matchedCount === 1, 'Not enough balance');
}
const credit = (userId, amount, practice, session) => col('users').updateOne({ _id: userId }, { $inc: { [wallet(practice)]: amount } }, { session });

async function start(u, { stake, clientSeed, mode }) {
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
  const id = await nextId('rounds'), busy = 'Finish your current round first';
  await tx(async (session) => {
    must(!(await col('rounds').findOne({ user_id: u.id, status: 'active' }, { session })), busy);
    if (free) {
      const used = await col('users').updateOne({ _id: u.id, free_count: { $gt: 0 }, free_stake: ksh * 100, free_until: { $gt: Date.now() } }, { $inc: { free_count: -1 } }, { session });
      must(used.matchedCount === 1, 'You have no free stake to use', 402);
    } else {
      await debit(u.id, ksh * 100, demo, session);
      if (!demo) await closeDemo(u.id, session);
    }
    // Some rounds are lost on the first apple; the others pay more, so the average paid back stays the same.
    const seed = newSeed(), risk = s.firstRisk / 100, rtp = s.rtp / 100 / (1 - risk), step = s.step / 100 / (1 - risk);
    await col('rounds').insertOne({ _id: id, user_id: u.id, stake: ksh * 100, rtp, step, risk, seed, hash: sha256(seed), client_seed: cs,
      poison_at: poisonAt(seed, cs, rtp, step, risk), foods: 0, ate: 0, paid: 0, status: 'active', created: Date.now(), seen_at: Date.now(), demo, free: free ? 1 : 0 }, { session });
  }).catch(unique(busy));
}
const active = async (u, session) => { const r = row(await col('rounds').findOne({ user_id: u.id, status: 'active' }, { session })); must(r, 'No active round', 409); return r; };
/** Changes a round only while it is still open, so it can be finished once. */
async function update(r, set, session) {
  const doc = await col('rounds').findOneAndUpdate({ _id: r.id, status: 'active' }, { $set: set }, { session, returnDocument: 'after' });
  must(doc, 'No active round', 409);
  return row(doc);
}
async function settle(r, foods, session) {
  const paid = winnings(r, foods);
  const done = await update(r, { status: 'cashed', foods, paid }, session);
  await credit(r.user_id, paid, r.demo, session);
  return done;
}
/** n is the food number the client thinks it is eating; a repeated request is ignored. */
function eat(u, { n }) {
  return tx(async (session) => {
    const r = await active(u, session);
    if (n !== r.foods + 1) return {};
    // The snake needs several moves to reach an apple. Anything quicker is a script calling the API.
    must(Date.now() - (r.ate || r.created) >= 300, 'Too fast', 429);
    if (n === r.poison_at) return { ended: publicRound(await update(r, { status: 'poisoned' }, session)) };
    if (n >= MAX_FOODS) return { ended: publicRound(await settle(r, n, session)) };
    await update(r, { foods: n, ate: Date.now(), seen_at: Date.now() }, session);
    return {};
  });
}
/** The snake ran into itself: the round is over and the stake is lost. */
async function bite(u) { return { ended: publicRound(await update(await active(u), { status: 'bitten' })) }; }

function cashout(u) {
  return tx(async (session) => {
    const r = await active(u, session);
    must(r.foods >= 1, 'Eat at least one food first');
    return { ended: publicRound(await settle(r, r.foods, session)) };
  });
}

async function deposit(u, { amount, method }) {
  const ksh = whole(amount, 'Enter an amount');
  const s = await settings();
  must(!u.blocked, 'Your account is suspended. Contact support', 403);
  must(ksh >= s.minDeposit && ksh <= s.maxDeposit, `Deposit KSh ${s.minDeposit} to ${s.maxDeposit.toLocaleString('en-KE')}`);
  // Money only ever enters a wallet after a payment provider confirms it. Sandbox prompts are for the owner to test with.
  const on = (await pay.enabled()).filter((x) => u.admin || x.env === 'live');
  const g = method ? on.find((x) => x.id === Number(method)) : on.find((x) => x.isDefault) ?? on[0];
  must(g, on.length ? 'That payment method is not available' : 'Deposits are not available right now', 503);
  // One prompt a minute. Claimed before sending, so two taps at once cannot both send one.
  const claim = await col('users').updateOne({ _id: u.id, $or: [{ prompted: { $exists: false } }, { prompted: { $lt: Date.now() - 60000 } }] }, { $set: { prompted: Date.now() } });
  must(claim.matchedCount === 1, 'Wait a minute before the next prompt', 429);
  let checkout;
  try { checkout = await stkPush(g, (await pay.config()).callbackSecret, u.phone, ksh); } catch (e) {
    await col('users').updateOne({ _id: u.id }, { $set: { prompted: 0 } });
    console.error(`STK push failed (${g.label}):`, e.message);
    throw new Fail(u.admin ? `M-Pesa: ${e.message}` : 'M-Pesa did not accept the request', 502);
  }
  const id = await nextId('deposits');
  await col('deposits').insertOne({ _id: id, user_id: u.id, amount: ksh * 100, checkout, gateway_id: g.id, status: 'pending', created: Date.now() });
  return { depositId: id };
}
export async function confirmDeposit(checkout, callback) {
  const d = row(await col('deposits').findOne({ checkout: String(checkout ?? ''), status: 'pending' }));
  const g = d && await pay.gateway(d.gateway_id);
  if (!g) return;
  const ok = await outcome(g, d, callback);
  if (ok === null) return;
  await tx(async (session) => {
    const changed = (await col('deposits').updateOne({ _id: d.id, status: 'pending' }, { $set: { status: ok ? 'paid' : 'failed' } }, { session })).modifiedCount;
    if (changed && ok) { await credit(d.user_id, d.amount, false, session); await closeDemo(d.user_id, session); }
  });
}
async function withdraw(u, { amount }) {
  const s = await settings(), ksh = whole(amount, 'Enter an amount');
  must(ksh >= s.minWithdraw, `Minimum withdrawal is KSh ${s.minWithdraw}`);
  must(ksh <= s.maxWithdraw, `Maximum withdrawal is KSh ${s.maxWithdraw.toLocaleString('en-KE')}`);
  const id = await nextId('withdrawals'), waiting = 'You already have a pending withdrawal';
  await tx(async (session) => {
    must(!(await col('withdrawals').findOne({ user_id: u.id, status: 'pending' }, { session })), waiting);
    await debit(u.id, ksh * 100, false, session);
    await col('withdrawals').insertOne({ _id: id, user_id: u.id, amount: ksh * 100, fee: feeOn(ksh * 100, s.withdrawFee), status: 'pending', unread: 0, created: Date.now() }, { session });
  }).catch(unique(waiting));
  return {};
}

const RANGES = { rtp: [30, 97], step: [1, 50], minStake: [10, 100000], maxStake: [10, 100000], minWithdraw: [10, 100000], minDeposit: [1, 150000], maxDeposit: [1, 150000], demoAmount: [0, 1000000], demoDays: [0, 365], demoOn: [0, 1], firstRisk: [0, 30], withdrawFee: [0, 50], maxWithdraw: [10, 1000000] };
async function saveSettings(body) {
  const before = await settings(), next = { ...before };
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
  await tx(async (session) => {
    await col('meta').updateOne({ _id: 'settings' }, { $set: Object.fromEntries(Object.keys(RANGES).map((k) => [k, next[k]])) }, { session });
    if (name) await pay.setConfig('appName', name, session);
    // Switching the demo off takes it from every player now, not only from new ones.
    if (before.demoOn && !next.demoOn) await col('users').updateMany({ admin: 0 }, { $set: { practice: 0, demo_until: 0, demo_granted: 0 } }, { session });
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
const PAID_IN = { status: 'paid' }; // older test deposits are not money received
const total = (cond, value) => ({ $sum: { $cond: [cond, value, 0] } });
const is = (field, value) => ({ $eq: [`$${field}`, value] });
const byUser = async (name, group, match = {}) => new Map((await col(name).aggregate([{ $match: match }, { $group: { _id: '$user_id', ...group } }]).toArray()).map((r) => [r._id, r]));
/** Money figures are real-wallet only: demo rounds never appear in them. */
async function adminData() {
  const real = { $and: [is('demo', 0), { $ne: ['$status', 'active'] }] };
  const own = { $and: [...real.$and, { $ne: ['$free', 1] }] }; // staked with the player's own money
  const [people, dep, rnd, wd, gates, withdrawals, deposits, audit] = await Promise.all([
    find('users', {}, { _id: -1 }, 0, { pin: 0, admin_password: 0 }),
    byUser('deposits', { deposited: { $sum: '$amount' } }, PAID_IN),
    byUser('rounds', { staked: total(own, '$stake'), won: total(is('demo', 0), '$paid'), rounds: total(real, 1), demoRounds: total(is('demo', 1), 1), lastPlayed: { $max: '$created' } }),
    byUser('withdrawals', { withdrawn: total(is('status', 'paid'), '$amount'), pending: total(is('status', 'pending'), '$amount'), fees: total(is('status', 'paid'), '$fee') }),
    find('gateways', {}),
    col('withdrawals').aggregate([{ $addFields: { waiting: is('status', 'pending') } }, { $sort: { waiting: -1, _id: -1 } }, { $limit: 500 }]).toArray(),
    find('deposits', {}, { _id: -1 }, 500), find('audit', {}, { _id: -1 }, 300),
  ]);
  const person = new Map(people.map((u) => [u.id, u])), label = new Map(gates.map((g) => [g.id, g.label]));
  const users = people.map((u) => {
    const d = dep.get(u.id), r = rnd.get(u.id), w = wd.get(u.id);
    return { id: u.id, name: u.name, phone: u.phone, balance: u.balance, admin: u.admin, blocked: u.blocked, practice: u.practice, demoUntil: u.demo_until, created: u.created,
      invested: invested(u), free: freeOf(u), minStake: u.min_stake ?? null, maxStake: u.max_stake ?? null, deposited: d?.deposited ?? 0, staked: r?.staked ?? 0, won: r?.won ?? 0, rounds: r?.rounds ?? 0,
      demoRounds: r?.demoRounds ?? 0, withdrawn: w?.withdrawn ?? 0, pending: w?.pending ?? 0, lastPlayed: r?.lastPlayed ?? null };
  });
  const sum = (map, key) => [...map.values()].reduce((n, r) => n + r[key], 0);
  return { appName: await appName(), settings: await settings(), paymentMode: await pay.paymentMode(), wentLive: await pay.wentLive(), methods: await pay.adminMethods(), users,
    withdrawals: withdrawals.filter((w) => person.has(w.user_id)).map((w) => ({ id: w._id, userId: w.user_id, amount: w.amount, fee: w.fee ?? 0, status: w.status, created: w.created,
      resolved: w.resolved ?? null, ref: w.ref ?? null, note: w.note ?? null, name: person.get(w.user_id).name, phone: person.get(w.user_id).phone })),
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
  for (const d of await find('deposits', { ...PAID_IN, created: { $gt: since } })) { const x = by.get(key(d.created)); if (x) x.deposits += d.amount; }
  for (const r of await find('rounds', { demo: 0, status: { $in: ['cashed', 'poisoned', 'crashed', 'bitten', 'abandoned'] }, created: { $gt: since } })) { const x = by.get(key(r.created)); if (x) { x.staked += r.free ? 0 : r.stake; x.paid += r.paid; } }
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
async function picked(id, ids) {
  const list = [...new Set((Array.isArray(ids) ? ids : [id]).map((v) => whole(v, 'Unknown player')))];
  must(list.length >= 1 && list.length <= 500, 'Choose 1 to 500 players');
  const found = await find('users', { _id: { $in: list } });
  must(found.length === list.length, 'Unknown player', 404);
  return found;
}
/** Set a demo balance and the last day it can be used; amount 0 ends it.
 *  For picked players it works even after they have used real money. "Everyone" leaves those players alone. */
async function grantDemo({ id, ids, all: everyone, amount, until }) {
  const ksh = Number(amount);
  must(Number.isInteger(ksh) && ksh >= 0 && ksh <= 1000000, 'Demo amount must be 0 to 1,000,000');
  const end = ksh > 0 ? endOf(until, 'demo') : 0;
  const set = { practice: ksh * 100, demo_until: end };
  if (everyone === true) {
    await col('users').updateMany({ admin: 0, invested: { $ne: 1 }, balance: { $not: { $gt: 0 } } }, { $set: { ...set, demo_granted: 0 } });
    return;
  }
  const people = await picked(id, ids), house = await settings();
  if (ksh > 0) must(people.every((u) => ksh >= limits(u, house).minStake), 'The demo must cover at least one minimum stake');
  await tx(async (session) => {
    for (const u of people) await col('users').updateOne({ _id: u.id }, { $set: { ...set, demo_granted: ksh > 0 ? 1 : 0, ...(invested(u) ? { invested: 1 } : {}) } }, { session });
  });
}
/** Free stakes for picked players: so many rounds at so much each, until a date. 0 rounds takes them back. */
async function grantFree({ id, ids, stake, rounds, until }) {
  const count = Number(rounds), ksh = Number(stake);
  must(Number.isInteger(count) && count >= 0 && count <= 100, 'Choose 0 to 100 free rounds');
  must(count === 0 || (Number.isInteger(ksh) && ksh >= 10 && ksh <= 10000), 'A free stake is KSh 10 to 10,000');
  const end = count ? endOf(until, 'free stake') : 0, people = await picked(id, ids);
  await col('users').updateMany({ _id: { $in: people.map((u) => u.id) } }, { $set: { free_count: count, free_stake: count ? ksh * 100 : 0, free_until: end } });
}
const player = async (id) => { const p = row(await col('users').findOne({ _id: whole(id, 'Unknown player') })); must(p, 'Unknown player', 404); return p; };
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
  await col('users').updateOne({ _id: p.id }, { $set: { name, min_stake: lo, max_stake: hi } });
}
async function resetPin(u, { id }) {
  const p = await player(id);
  must(!p.admin, 'Owner accounts are managed on the server');
  const pin = newPin();
  await tx(async (session) => {
    await col('users').updateOne({ _id: p.id }, { $set: { pin: hashPin(pin), fails: 0, locked_until: 0 } }, { session });
    await col('sessions').deleteMany({ user_id: p.id }, { session });
    await forfeit({ user_id: p.id }, session);
  });
  return { pin };
}
async function signOutPlayer(u, { id }) {
  const p = await player(id);
  must(p.id !== u.id, 'Use Sign out for your own account');
  await col('sessions').deleteMany({ user_id: p.id });
  await forfeit({ user_id: p.id });
}
/** Add to or take from a real wallet. Every change is recorded with who did it and why, and the player sees it. */
async function adjust(u, { id, amount, reason }) {
  const p = await player(id), ksh = Number(amount);
  must(!p.admin, 'Owner wallets cannot be adjusted');
  reason = String(reason ?? '').trim();
  must(Number.isInteger(ksh) && ksh !== 0 && Math.abs(ksh) <= 1000000, 'Enter an amount between -1,000,000 and 1,000,000');
  must(reason.length >= 3 && reason.length <= 120, 'Give a reason of 3 to 120 characters');
  const entry = await nextId('adjustments');
  await tx(async (session) => {
    const r = await col('users').updateOne({ _id: p.id, balance: { $gte: -ksh * 100 } }, { $inc: { balance: ksh * 100 } }, { session });
    must(r.matchedCount === 1, 'That would take the balance below zero');
    if (ksh > 0) await closeDemo(p.id, session);
    await col('adjustments').insertOne({ _id: entry, user_id: p.id, admin_id: u.id, amount: ksh * 100, reason, created: Date.now() }, { session });
  });
}
async function suspend(u, { id, blocked }) {
  const p = await player(id);
  must(!p.admin, 'Owner accounts cannot be suspended');
  await col('users').updateOne({ _id: p.id }, { $set: { blocked: blocked ? 1 : 0 } });
}
/** One player's activity. Seeds are never selected: an open round's seed would reveal its poisoned apple. */
async function playerDetail({ id }) {
  const mine = { user_id: whole(id, 'Unknown player') };
  const [rounds, deposits, adjustments] = await Promise.all([
    find('rounds', mine, { _id: -1 }, 50, { free: 1, stake: 1, foods: 1, status: 1, paid: 1, demo: 1, created: 1 }),
    find('deposits', mine, { _id: -1 }, 50, { amount: 1, status: 1, created: 1 }),
    find('adjustments', mine, { _id: -1 }, 50, { amount: 1, reason: 1, created: 1 }),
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
  await tx(async (session) => {
    for (const id of new Set(ids.map(Number))) {
      const ref = String(refs?.[id] ?? '').trim().toUpperCase();
      must(!ref || /^[A-Z0-9]{6,20}$/.test(ref), 'An M-Pesa code is 6 to 20 letters and numbers');
      const set = action === 'comment' ? { note, unread: 1 } : { status: action, ref: action === 'paid' ? ref || null : null, note: note || null, resolved: Date.now(), unread: 1 };
      const w = await col('withdrawals').findOneAndUpdate({ _id: id, status: 'pending' }, { $set: set }, { session });
      must(w, 'One of these was already handled. Nothing was changed', 409);
      if (action === 'rejected') await credit(w.user_id, w.amount, false, session);
    }
  });
}
/** The player has read their messages. */
const seen = async (u) => { await col('withdrawals').updateMany({ user_id: u.id }, { $set: { unread: 0 } }); };

/** What goes in the log: the request without any secret. */
const HIDDEN = ['consumerKey', 'consumerSecret', 'passkey', 'password', 'current', 'next', 'pin'];
const summary = (body) => JSON.stringify(Object.fromEntries(Object.entries(body ?? {}).filter(([k, v]) => !HIDDEN.includes(k) && v !== '' && v !== undefined)));

export { changePassword };
export async function handle(method, route, u, body, ip = '') {
  must(u, 'Sign in first', 401);
  await lapse();
  if (route === 'ping' && method === 'POST') return ping(u);
  if (route === 'me' && method === 'GET') {
    for (const d of await find('deposits', { user_id: u.id, status: 'pending', created: { $lt: Date.now() - 15000 } })) await confirmDeposit(d.checkout).catch(() => {});
    return state(u.id);
  }
  if (route.startsWith('admin')) {
    must(u.admin && u.scope === 'admin', 'Not allowed', 403);
    const audit = () => method === 'POST' && log(u.id, route.replace('admin/', ''), summary(body), ip);
    if (method === 'POST' && route === 'admin/player') return playerDetail(body);
    if (method === 'POST' && route.startsWith('admin/method')) { const out = await methods(route, body); await audit(); if (out) return out; }
    else if (method === 'POST' && route === 'admin/pin') { const out = await resetPin(u, body); await audit(); return { ...out, ...await adminData() }; }
    else if (method === 'POST' && route === 'admin/player/create') { const pin = await addPlayer(body); await audit(); return { pin, ...await adminData() }; }
    else if (method === 'POST' && route === 'admin/player/edit') await editPlayer(body);
    else if (method === 'POST' && route === 'admin/player/signout') await signOutPlayer(u, body);
    else if (method === 'POST' && route === 'admin/player/adjust') await adjust(u, body);
    else if (method === 'POST' && route === 'admin/settings') await saveSettings(body);
    else if (method === 'POST' && route === 'admin/withdrawal') await resolve(body);
    else if (method === 'POST' && route === 'admin/demo') await grantDemo(body);
    else if (method === 'POST' && route === 'admin/free') await grantFree(body);
    else if (method === 'POST' && route === 'admin/suspend') await suspend(u, body);
    else must(method === 'GET' && route === 'admin', 'Not found', 404);
    if (!route.startsWith('admin/method')) await audit();
    return adminData();
  }
  const actions = { start, eat, bite, cashout, deposit, withdraw, seen };
  must(method === 'POST' && Object.hasOwn(actions, route), 'Not found', 404);
  const extra = (await actions[route](u, body)) ?? {};
  return { ...await state(u.id), ...extra };
}
