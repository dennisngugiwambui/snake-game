import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

// Tests need the MySQL from `npm run db:up`. They make a throwaway database and drop it afterwards.
// Without permission to create one, set TEST_DATABASE_URL to an empty database: its tables are dropped afterwards.
try { process.loadEnvFile('.env.local'); } catch { /* variables may come from the environment */ }
const given = process.env.TEST_DATABASE_URL;
const url = new URL(given || process.env.DATABASE_ADMIN_URL || process.env.DATABASE_URL);
const name = given ? url.pathname.slice(1) : `snaketest_${process.pid}`;
if (!given) {
  const { default: mysql } = await import('mysql2/promise');
  const server = await mysql.createConnection({ host: url.hostname, port: Number(url.port) || 3306, user: url.username, password: url.password, allowPublicKeyRetrieval: ['127.0.0.1', 'localhost'].includes(url.hostname) });
  await server.query(`CREATE DATABASE ${name}`);
  await server.end();
  url.pathname = `/${name}`;
}
process.env.DATABASE_URL = url.href;
const api = await import('./api.mjs');
const { codeAt, stepAt } = await import('./totp.mjs');
const { userFor, grantAdmin, adminLogin, login, confirmDeposit } = api;
const { pool, q, one } = await import('./db.mjs');
/** Signs up, then agrees to the terms as the next screen does, when the test says `terms: true`. */
const register = async (body) => {
  const token = await api.register(body);
  if (body.terms) await api.handle('POST', 'accept-terms', await userFor(token), {});
  return token;
};
const { applySchema, TABLES } = await import('./schema.mjs');
const wipe = async () => { if (given) for (const table of Object.keys(TABLES)) await q(`DROP TABLE IF EXISTS ${table}`); };
before(async () => { await wipe(); await applySchema(); });
after(async () => { await wipe(); if (!given) await q(`DROP DATABASE ${name}`); await pool.end(); });
/** handle() with the signed-in user looked up first, as the web route does it. */
const handle = async (method, route, user, body) => api.handle(method, route, await user, body);
/** Move the open rounds into the past, as if the snake had taken its time to reach the apple. */
const wait = () => q("UPDATE rounds SET created = 0, ate = 0 WHERE status = 'active'");
const poison = (n) => q("UPDATE rounds SET poison_at = ? WHERE status = 'active'", [n]);
/** KSh 50 of demo money, as if the owner had issued it. */
const gift = async (token) => q('UPDATE users SET practice = 5000, demo_until = ?, demo_granted = 1 WHERE id = ?', [Date.now() + 864e5, (await userFor(token)).id]);

test('practice and real money never mix', async () => {
  const token = await register({ name: 'Test', phone: '0700000009', pin: '123456', adult: true, terms: true });
  const call = (route, body = {}) => handle('POST', route, userFor(token), body);
  await assert.rejects(call('start', { stake: 20 }), /demo has ended/, 'signing up gives nothing');
  assert.equal((await userFor(token)).practice, 0);
  await gift(token);
  let s = await call('start', { stake: 20, mode: 'practice' });
  assert.equal(s.user.practice, 3000, 'one stake from the issued demo');
  assert.equal(s.user.balance, 0);
  assert.equal(s.round.practice, true);
  assert.ok(!('poisonAt' in s.round) && !('seed' in s.round), 'an open round must not reveal the poison');
  await assert.rejects(call('admin/player', { id: 1 }), /Not allowed/);
  await assert.rejects(call('eat', { n: 1 }), /Too fast/);
  await poison(2);
  await wait(); s = await call('eat', { n: 1 });
  assert.equal(s.round.foods, 1);
  await wait(); s = await call('eat', { n: 2 });
  assert.deepEqual([s.round, s.ended.status], [null, 'poisoned']);
  await assert.rejects(call('deposit', { amount: 100 }), /not available/);
  assert.equal((await userFor(token)).balance, 0, 'no payment method, no money');
  await assert.rejects(call('start', { stake: 20, mode: 'real' }), /Not enough balance/);
  await assert.rejects(call('withdraw', { amount: 100 }), /Not enough balance/);
});

test('payment methods: default, player choice, and a KCB deposit credited once', async () => {
  const token = await register({ name: 'Payer', phone: '0700000008', pin: '123456', adult: true, terms: true });
  await register({ name: 'Owner', phone: '0700000005', pin: '123456', adult: true, terms: true });
  const password = await grantAdmin('0700000005'), boss = await adminLogin({ phone: '0700000005', password });
  const admin = (route, body = {}) => handle('POST', route, userFor(boss, 'admin'), body);
  const common = { appUrl: 'https://example.test', consumerKey: 'k', consumerSecret: 's', enabled: true };
  await admin('admin/method', { ...common, label: 'Till', provider: 'till', shortcode: '600000', till: '123456', passkey: 'p' });
  let d = await admin('admin/method', { ...common, label: 'KCB', provider: 'kcb', account: '1234567' });
  assert.deepEqual(d.methods.map((m) => m.isDefault), [true, false]);
  assert.ok(!('consumerSecret' in d.methods[0]), 'secrets stay out of the polled data');
  const kcb = d.methods[1].id;
  assert.equal((await admin('admin/method/secrets', { id: kcb })).secrets.consumerSecret, 's');
  await assert.rejects(handle('POST', 'admin/method/secrets', userFor(token), { id: kcb }), /Not allowed/);
  await assert.rejects(admin('admin/method', { ...common, label: 'Half', provider: 'till' }), /To switch this on/);

  const real = globalThis.fetch;
  globalThis.fetch = async (url) => ({ status: 200, json: async () => (url.includes('/token') ? { access_token: 't' } : { response: { ResponseCode: '0', CheckoutRequestID: 'ws_1' } }) });
  try {
    await assert.rejects(handle('POST', 'deposit', userFor(token), { amount: 50, method: kcb }), /not available/, 'sandbox methods take nobody’s money');
    await admin('admin/method', { id: kcb, env: 'live', kcbBase: 'https://example.test', reset: true });
    await handle('POST', 'deposit', userFor(token), { amount: 50, method: kcb });
  } finally { globalThis.fetch = real; }
  const result = (value) => ({ CheckoutRequestID: 'ws_1', ResultCode: 0, CallbackMetadata: { Item: [{ Name: 'Amount', Value: value }] } });
  await confirmDeposit('ws_1');
  await confirmDeposit('ws_1', result(5000));
  assert.equal((await userFor(token)).balance, 0);
  await confirmDeposit('ws_1', result(50));
  await confirmDeposit('ws_1', result(50));
  assert.equal((await userFor(token)).balance, 5000);
  for (const m of d.methods) await admin('admin/method/delete', { id: m.id });
});

test('owner controls a player: limits, wallet, PIN', async () => {
  const token = await register({ name: 'Limited', phone: '0700000004', pin: '123456', adult: true, terms: true });
  await register({ name: 'Chief', phone: '0700000003', pin: '123456', adult: true, terms: true });
  const password = await grantAdmin('0700000003'), boss = await adminLogin({ phone: '0700000003', password });
  const admin = (route, body = {}) => handle('POST', route, userFor(boss, 'admin'), body);
  const id = (await userFor(token)).id;
  await admin('admin/player/edit', { id, name: 'Limited', minStake: 50, maxStake: 60 });
  await assert.rejects(handle('POST', 'start', userFor(token), { stake: 20 }), /Stake must be 50 to 60/);
  await admin('admin/player/adjust', { id, amount: 300, reason: 'Goodwill' });
  assert.equal((await userFor(token)).balance, 30000);
  await assert.rejects(admin('admin/player/adjust', { id, amount: -301, reason: 'Too much' }), /below zero/);
  const { pin } = await admin('admin/pin', { id });
  assert.match(pin, /^\d{6}$/);
  assert.equal(await userFor(token), null, 'old sessions end');
});

test('demo access ends on its date and only an admin can grant more', async () => {
  const token = await register({ name: 'Demo', phone: '0700000007', pin: '123456', adult: true, terms: true });
  await register({ name: 'Boss', phone: '0700000006', pin: '123456', adult: true, terms: true });
  const password = await grantAdmin('0700000006'), boss = await adminLogin({ phone: '0700000006', password });
  const as = (t) => (route, body = {}) => handle('POST', route, t === boss ? userFor(t, 'admin') : userFor(t), body);
  const id = (await userFor(token)).id, until = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
  await assert.rejects(as(token)('admin/demo', { id, amount: 5, until }), /Not allowed/);
  await as(boss)('admin/demo', { id, amount: 0 });
  await assert.rejects(as(token)('start', { stake: 20 }), /demo has ended/);
  await assert.rejects(as(boss)('admin/demo', { id, amount: 100, until: '2020-01-01' }), /today or later/);
  await as(boss)('admin/demo', { id, amount: 100, until });
  assert.equal((await as(token)('start', { stake: 20 })).user.practice, 8000);
  await as(boss)('admin/suspend', { id, blocked: true });
  await assert.rejects(as(token)('deposit', { amount: 100 }), /suspended/);
});

test('batch decisions are all or nothing, and the player gets the comment', async () => {
  await register({ name: 'Batch', phone: '0700000002', pin: '123456', adult: true, terms: true });
  const password = await grantAdmin('0700000002'), boss = await adminLogin({ phone: '0700000002', password });
  const admin = (route, body = {}) => handle('POST', route, userFor(boss, 'admin'), body);
  const players = [];
  for (const phone of ['0700000011', '0700000012']) players.push(await register({ name: 'Payee', phone, pin: '123456', adult: true, terms: true }));
  const ids = [];
  for (const t of players) {
    await admin('admin/player/adjust', { id: (await userFor(t)).id, amount: 200, reason: 'Float' });
    const s = await handle('POST', 'withdraw', userFor(t), { amount: 100 });
    ids.push(s.transactions.find((x) => x.type === 'withdrawal').id);
  }
  await assert.rejects(admin('admin/withdrawal', { ids: [...ids, 999999], action: 'rejected' }), /Nothing was changed/);
  assert.equal((await userFor(players[0])).balance, 10000, 'nothing was refunded');
  await admin('admin/withdrawal', { ids, action: 'comment', note: 'Paying tonight' });
  let s = await handle('GET', 'me', userFor(players[0]), {});
  assert.deepEqual([s.messages[0].status, s.messages[0].note], ['pending', 'Paying tonight']);
  assert.equal((await handle('POST', 'seen', userFor(players[0]), {})).messages.length, 0);
  await admin('admin/withdrawal', { ids, action: 'rejected', note: 'Wrong number' });
  for (const t of players) assert.equal((await userFor(t)).balance, 20000);
  s = await handle('GET', 'me', userFor(players[1]), {});
  assert.equal(s.messages[0].note, 'Wrong number');
  await handle('POST', 'start', userFor(players[1]), { stake: 20, mode: 'real' });
  await assert.rejects(handle('POST', 'start', userFor(players[1]), { stake: 500, mode: 'real' }), /Finish your current round/);
});

test('a self-bite ends the round and loses the stake', async () => {
  const t = await register({ name: 'Biter', phone: '0700000013', pin: '123456', adult: true, terms: true });
  await gift(t);
  await handle('POST', 'start', userFor(t), { stake: 20 });
  await poison(9);
  await wait(); await handle('POST', 'eat', userFor(t), { n: 1 });
  const before = (await userFor(t)).practice;
  const s = await handle('POST', 'bite', userFor(t), {});
  assert.deepEqual([s.ended.status, s.ended.paid, s.round], ['bitten', 0, null]);
  assert.equal((await userFor(t)).practice, before, 'nothing is paid back');
  await assert.rejects(handle('POST', 'cashout', userFor(t), {}), /No active round/);
});

test('withdrawals follow the owner’s limits and fee, and a rejection returns everything', async () => {
  await register({ name: 'Fees', phone: '0700000021', pin: '123456', adult: true, terms: true });
  const password = await grantAdmin('0700000021'), boss = await adminLogin({ phone: '0700000021', password });
  const admin = (route, body = {}) => handle('POST', route, userFor(boss, 'admin'), body);
  const t = await register({ name: 'Cashing', phone: '0700000022', pin: '123456', adult: true, terms: true });
  const id = (await userFor(t)).id, take = (amount) => handle('POST', 'withdraw', userFor(t), { amount });
  await admin('admin/settings', { minWithdraw: 100, maxWithdraw: 300, withdrawFee: 10 });
  await admin('admin/player/adjust', { id, amount: 500, reason: 'Float' });
  await assert.rejects(take(90), /Minimum withdrawal/);
  await assert.rejects(take(301), /Maximum withdrawal/);
  let s = await take(200);
  const w = s.transactions.find((x) => x.type === 'withdrawal');
  assert.deepEqual([w.amount, w.fee, s.user.balance], [20000, 2000, 30000]);
  await admin('admin/withdrawal', { ids: [w.id], action: 'rejected' });
  assert.equal((await userFor(t)).balance, 50000, 'the fee comes back too');
  s = await take(100);
  const d = await admin('admin/withdrawal', { ids: [s.transactions.find((x) => x.status === 'pending').id], action: 'paid' });
  assert.equal(d.stats.fees, 1000);
});

test('the dashboard cannot be reached from the game, and nothing on the website creates an owner', async () => {
  process.env.ADMIN_PHONE = '254700000031';
  const t = await register({ name: 'Sneaky', phone: '0700000031', pin: '123456', adult: true, terms: true });
  assert.equal((await userFor(t)).admin, 0, 'a chosen phone number grants nothing');
  assert.equal(await userFor(t, 'admin'), null);
  await assert.rejects(adminLogin({ phone: '0700000031', password: '123456' }), /Wrong number or password/);
  const password = await grantAdmin('0700000031');
  assert.equal(await userFor(t), null, 'becoming an admin ends the player session');
  await assert.rejects(login({ phone: '0700000031', pin: '123456' }), /Wrong number or PIN/, 'an admin cannot play');
  await assert.rejects(api.signIn({ phone: '0700000031', secret: '123456' }), /Wrong number, PIN or password/, 'the PIN does not open the dashboard');
  const admitted = await api.signIn({ phone: '0700000031', secret: password });
  assert.deepEqual([admitted.role, await userFor(admitted.token)], ['admin', null]);
  const plain = await register({ name: 'Player', phone: '0700000033', pin: '123456', adult: true, terms: true });
  const signed = await api.signIn({ phone: '0700000033', secret: '123456' });
  assert.deepEqual([signed.role, await userFor(signed.token, 'admin')], ['player', null]);
  for (const route of ['admin/settings', 'admin/player/adjust', 'admin/method/secrets']) await assert.rejects(handle('POST', route, userFor(plain), {}), /Not allowed/);
  await q('UPDATE users SET balance = 100 WHERE phone = ?', ['254700000033']);
  await assert.rejects(grantAdmin('0700000033'), /separate number/, 'a player with money stays a player');
  const boss = await userFor(await adminLogin({ phone: '0700000031', password }), 'admin');
  await assert.rejects(handle('POST', 'admin/player/adjust', boss, { id: boss.id, amount: 100, reason: 'For me' }), /cannot be adjusted/);
  const made = await handle('POST', 'admin/player/create', boss, { name: 'Walk In', phone: '0700000032', adult: true });
  assert.match(made.pin, /^\d{6}$/);
  assert.ok(await login({ phone: '0700000032', pin: made.pin }));
  assert.ok(made.audit.some((a) => a.action === 'player/create') && !JSON.stringify(made.audit).includes(made.pin), 'logged, without the PIN');
  for (let i = 0; i < 5; i++) await assert.rejects(adminLogin({ phone: '0700000031', password: 'guess' }), /Wrong number or password/);
  await assert.rejects(adminLogin({ phone: '0700000031', password }), /Too many tries/);
});

test('simultaneous requests cannot spend the same money twice', async () => {
  const t = await register({ name: 'Racer', phone: '0700000041', pin: '123456', adult: true, terms: true });
  await gift(t);
  const user = await userFor(t);
  await q('UPDATE users SET balance = 10000 WHERE id = ?', [user.id]);
  const tally = async (jobs) => (await Promise.allSettled(jobs)).filter((r) => r.status === 'fulfilled').length;
  const five = (route, body) => Array.from({ length: 5 }, () => api.handle('POST', route, user, body));
  assert.equal(await tally(five('withdraw', { amount: 100 })), 1);
  assert.equal((await userFor(t)).balance, 0);
  assert.equal(await tally(five('start', { stake: 20 })), 1);
  assert.equal((await userFor(t)).practice, 3000, 'one stake taken');
  await poison(9); await wait(); await api.handle('POST', 'eat', user, { n: 1 });
  assert.equal(await tally(five('cashout', {})), 1);
  const rounds = await q('SELECT * FROM rounds WHERE user_id = ?', [user.id]);
  assert.deepEqual(rounds.map((r) => r.status), ['cashed']);
  assert.equal((await userFor(t)).practice, 3000 + rounds[0].paid, 'paid once');
  assert.equal(await tally(Array.from({ length: 12 }, () => login({ phone: '0700000041', pin: '000000' }))), 0);
  await assert.rejects(login({ phone: '0700000041', pin: '123456' }), /Too many tries/);
});

test('a round survives a refresh, and is lost if it is not finished', async () => {
  const t = await register({ name: 'Leaver', phone: '0700000051', pin: '123456', adult: true, terms: true });
  await gift(t);
  const call = (route, body = {}) => handle('POST', route, userFor(t), body);
  const away = (ms) => q("UPDATE rounds SET seen_at = ? WHERE status = 'active'", [Date.now() - ms]);
  await call('start', { stake: 20 }); await poison(9); await wait(); await call('eat', { n: 1 });
  await away(60000);
  assert.equal((await handle('GET', 'me', userFor(t), {})).round.foods, 1, 'still there after a short absence');
  assert.deepEqual(await call('ping'), { active: true });
  await away(121000);
  assert.deepEqual(await call('ping'), { active: false }, 'a late return cannot revive it');
  let s = await handle('GET', 'me', userFor(t), {});
  assert.deepEqual([s.round, s.history[0].status, s.history[0].paid], [null, 'abandoned', 0]);
  await assert.rejects(call('cashout'), /No active round/);

  await call('start', { stake: 20 });
  const id = (await userFor(t)).id;
  await api.logout(t);
  assert.equal((await one('SELECT status FROM rounds WHERE user_id = ? ORDER BY id DESC LIMIT 1', [id])).status, 'abandoned', 'signing out ends it');
});

test('an issued demo survives real money, and the player is never sent the level or the odds', async () => {
  await register({ name: 'Keeper', phone: '0719990061', pin: '123456', adult: true, terms: true });
  const boss = await adminLogin({ phone: '0719990061', password: await grantAdmin('0719990061') });
  const admin = async (route, body) => api.handle('POST', route, await userFor(boss, 'admin'), body);
  const t = await register({ name: 'Investor', phone: '0700000062', pin: '123456', adult: true, terms: true });
  const call = (route, body = {}) => handle('POST', route, userFor(t), body);
  const me = () => handle('GET', 'me', userFor(t), {});
  let s = await me();
  assert.deepEqual([s.user.invested, s.user.demoClosed, s.user.practice], [false, true, 0]);
  for (const k of ['rtp', 'step', 'firstRisk']) assert.ok(!(k in s.settings), `${k} is not sent`);
  const id = (await userFor(t)).id;
  await assert.rejects(admin('admin/demo', { all: true, amount: 50, until: '2099-01-01' }), /Unknown player/, 'demo only goes to picked players');
  await admin('admin/demo', { ids: [id], amount: 50, until: '2099-01-01' });
  await admin('admin/player/adjust', { id, amount: 20, reason: 'First money' });
  s = await me();
  assert.deepEqual([s.user.invested, s.user.demoClosed, s.user.practice], [true, false, 5000]);
  await call('start', { stake: 20, mode: 'real' });
  await poison(1); await wait(); await call('eat', { n: 1 });
  s = await me();
  assert.deepEqual([s.user.balance, s.user.practice], [0, 5000], 'real rounds leave the demo alone');
  assert.ok(!('risk' in s.history[0]));
  assert.equal((await call('start', { stake: 20 })).round.practice, true);
  await admin('admin/demo', { ids: [id], amount: 0 });
  assert.equal((await me()).user.practice, 0);
});

test('free stakes: only for picked players, only the winnings are paid, and each is used once', async () => {
  await register({ name: 'Giver', phone: '0722991001', pin: '123456', adult: true, terms: true });
  const boss = await adminLogin({ phone: '0722991001', password: await grantAdmin('0722991001') });
  const admin = async (route, body) => api.handle('POST', route, await userFor(boss, 'admin'), body);
  const lucky = await register({ name: 'Lucky', phone: '0722991002', pin: '123456', adult: true, terms: true });
  const other = await register({ name: 'Other', phone: '0722991003', pin: '123456', adult: true, terms: true });
  const as = (t) => (route, body = {}) => handle('POST', route, userFor(t), body);
  const id = (await userFor(lucky)).id;
  await assert.rejects(as(lucky)('admin/free', { ids: [id], stake: 20, rounds: 1, until: '2099-01-01' }), /Not allowed/);
  await admin('admin/free', { ids: [id], stake: 100, rounds: 2, until: '2099-01-01' });
  await assert.rejects(as(other)('start', { mode: 'free' }), /no free stake/);

  let s = await as(lucky)('start', { mode: 'free', stake: 9999 });
  assert.deepEqual([s.round.stake, s.round.free, s.user.free.rounds, s.user.balance], [10000, true, 1, 0], 'the owner’s amount, nothing taken');
  await poison(50); await wait(); await as(lucky)('eat', { n: 1 });
  await wait(); s = await as(lucky)('eat', { n: 2 });
  const value = s.round.value;
  s = await as(lucky)('cashout');
  assert.ok(value > 0 && s.ended.paid === value);
  assert.equal(s.user.balance, value, 'winnings only, without the stake');

  const user = await userFor(lucky);
  const tries = await Promise.allSettled(Array.from({ length: 5 }, () => api.handle('POST', 'start', user, { mode: 'free' })));
  assert.equal(tries.filter((r) => r.status === 'fulfilled').length, 1);
  await poison(1); await wait(); s = await as(lucky)('eat', { n: 1 });
  assert.deepEqual([s.user.balance, s.user.free], [value, null], 'a lost free round costs nothing');
  await assert.rejects(as(lucky)('start', { mode: 'free' }), /no free stake/);
  const d = await admin('admin/demo', { ids: [id], amount: 0 });
  const row = d.users.find((u) => u.id === id);
  assert.deepEqual([row.staked, row.won], [0, value], 'free stakes are not counted as money received');
});

test('tournaments: fee taken once, no poison, best run ranks, prizes paid once after the end, cancel refunds', async () => {
  const player = async (phone, name) => register({ name, phone, pin: '123456', adult: true, terms: true });
  const a = await player('0799990061', 'Asha Wanjiku'), b = await player('0799990062', 'Brian'), c = await player('0799990063', 'Carol');
  await player('0799990060', 'Host');
  const boss = await adminLogin({ phone: '0799990060', password: await grantAdmin('0799990060') });
  const admin = (route, body) => handle('POST', route, userFor(boss, 'admin'), body);
  const call = (token, route, body = {}) => handle('POST', route, userFor(token), body);
  const idOf = async (token) => (await userFor(token)).id;
  for (const t of [a, b]) await q('UPDATE users SET balance = 50000 WHERE id = ?', [await idOf(t)]);
  const stamp = (ms) => new Date(ms + 3 * 3600e3).toISOString().slice(0, 16);
  const make = { name: 'Friday cup', fee: 200, prize: 5000, split: '60,40', tries: 2, starts: stamp(Date.now() - 3600e3), ends: stamp(Date.now() + 86400e3) };
  await assert.rejects(call(a, 'admin/tournament', make), /Not allowed/);
  await assert.rejects(admin('admin/tournament', { ...make, split: '80,40' }), /100 or less/);
  const id = (await admin('admin/tournament', make)).tournaments[0].id;

  await assert.rejects(call(a, 'start', { tournament: id }), /Enter the tournament first/);
  await assert.rejects(call(c, 'join', { tournament: id }), /Not enough balance/);
  const joined = await Promise.allSettled([call(a, 'join', { tournament: id }), call(a, 'join', { tournament: id })]);
  assert.equal(joined.filter((r) => r.status === 'fulfilled').length, 1, 'two taps take one fee');
  assert.equal((await userFor(a)).balance, 30000);
  await call(b, 'join', { tournament: id });
  await admin('admin/tournament/invite', { tournament: id, ids: [await idOf(c)] });
  assert.equal((await userFor(c)).balance, 0, 'an invited player pays nothing');

  const run = async (token, apples, end) => {
    const s = await call(token, 'start', { tournament: id });
    assert.deepEqual([s.round.tournament, s.round.stake], [id, 0]);
    for (let n = 1; n <= apples; n++) { await wait(); assert.equal((await call(token, 'eat', { n })).round.foods, n, 'no apple is poisoned'); }
    return call(token, end);
  };
  await run(a, 3, 'bite');
  await run(a, 1, 'cashout');
  await assert.rejects(call(a, 'start', { tournament: id }), /used all your runs/);
  await run(b, 5, 'bite');
  await run(c, 2, 'bite');

  let view = (await handle('GET', 'me', userFor(a))).tournaments[0];
  assert.deepEqual([view.me.rank, view.me.score, view.me.winning], [2, 3, 200000]);
  assert.ok(!('top' in view) && !('players' in view), 'only their own score and position');
  assert.ok(!/Brian|Carol|Asha|999006|XXXXX/.test(JSON.stringify(view)), 'nothing about other players reaches a player');
  assert.equal((await handle('GET', 'me', userFor(a))).history.length, 0, 'runs stay out of the money history');

  await assert.rejects(admin('admin/tournament/pay', { tournament: id }), /Wait until/);
  await admin('admin/tournament/disqualify', { tournament: id, id: await idOf(b), on: true });
  await q('UPDATE tournaments SET ends = ? WHERE id = ?', [Date.now() - 1, id]);
  const paid = await Promise.allSettled([admin('admin/tournament/pay', { tournament: id }), admin('admin/tournament/pay', { tournament: id })]);
  assert.equal(paid.filter((r) => r.status === 'fulfilled').length, 1, 'prizes are paid once');
  assert.deepEqual([(await userFor(a)).balance, (await userFor(c)).balance, (await userFor(b)).balance], [330000, 200000, 30000]);

  const news = async (token) => (await handle('GET', 'me', userFor(token))).results;
  const [won, lost] = [(await news(c))[0], (await news(b))[0]];
  assert.deepEqual([won.me.prize, won.me.rank, lost.me.prize, lost.me.disqualified], [200000, 2, 0, true]);
  assert.ok(!('winners' in won) && !/Brian|Carol|Asha|999006|XXXXX/.test(JSON.stringify(won)));
  await call(c, 'result-seen', { tournament: id });
  assert.deepEqual([(await news(c)).length, (await news(b)).length], [0, 1], 'told once, and each for themselves');

  const second = (await admin('admin/tournament', { ...make, name: 'Called off' })).tournaments.find((t) => t.name === 'Called off').id;
  await call(b, 'join', { tournament: second });
  await admin('admin/tournament/cancel', { tournament: second });
  await assert.rejects(admin('admin/tournament/cancel', { tournament: second }), /closed/);
  assert.equal((await userFor(b)).balance, 30000, 'the fee came back');
});

test('terms: agreed after signing up, needed to play, never to withdraw', async () => {
  const fresh = await register({ name: 'Fresh', phone: '0700000081', pin: '123456', adult: true });
  assert.equal((await handle('GET', 'me', userFor(fresh))).user.terms, false, 'a new account has agreed to nothing yet');
  const t = await register({ name: 'Agree', phone: '0700000082', pin: '123456', adult: true, terms: true });
  await q('UPDATE users SET terms_at = 0, balance = 20000 WHERE id = ?', [(await userFor(t)).id]); // an account the owner added
  const call = (route, body = {}) => handle('POST', route, userFor(t), body);
  for (const route of ['start', 'deposit', 'join']) await assert.rejects(call(route, { stake: 20, mode: 'real' }), /terms/);
  await call('withdraw', { amount: 100 });
  assert.equal((await call('accept-terms')).user.terms, true);
  await call('start', { stake: 20, mode: 'real' });
});

test('auto cash-out: the server pays at the chosen multiplier', async () => {
  const t = await register({ name: 'Auto', phone: '0700000083', pin: '123456', adult: true, terms: true });
  await gift(t);
  const call = (route, body = {}) => handle('POST', route, userFor(t), body);
  await assert.rejects(call('start', { stake: 20, autoCash: 0.5 }), /Auto cash-out/);
  assert.equal((await userFor(t)).practice, 5000, 'a refused round takes nothing');
  let s = await call('start', { stake: 20, autoCash: 1.15 });
  const { rtp, step, autoAt } = s.round;
  assert.ok(rtp + step * (autoAt - 1) >= 1.15 - 1e-9 && (autoAt === 1 || rtp + step * (autoAt - 2) < 1.15));
  await poison(201);
  for (let n = 1; n <= autoAt; n++) { await wait(); s = await call('eat', { n }); }
  assert.deepEqual([s.round, s.ended.status, s.ended.foods], [null, 'cashed', autoAt]);
  assert.equal(s.user.practice, 3000 + s.ended.paid);
});

test('two-factor: the admin needs a fresh code as well as the password', async () => {
  await register({ name: 'Guard', phone: '0700000091', pin: '123456', adult: true, terms: true });
  const password = await grantAdmin('0700000091');
  const me = async () => userFor(await adminLogin({ phone: '0700000091', password, code: undefined }), 'admin');
  const boss = await me();
  await assert.rejects(api.twoFactor(boss, 'setup', { password: 'wrong' }), /password is wrong/);
  const { secret, qr } = await api.twoFactor(boss, 'setup', { password });
  assert.ok(qr.startsWith('data:image/png') && /^[A-Z2-7]{32}$/.test(secret));
  const pending = await one('SELECT * FROM users WHERE id = ?', [boss.id]);
  await assert.rejects(api.twoFactor(pending, 'enable', { code: '000000x' }), /wrong/);
  await api.twoFactor(pending, 'enable', { code: codeAt(secret, stepAt() - 1) });
  await assert.rejects(adminLogin({ phone: '0700000091', password }), (e) => e.status === 428);
  await assert.rejects(adminLogin({ phone: '0700000091', password, code: codeAt(secret, stepAt() - 1) }), /already used/);
  assert.ok(await adminLogin({ phone: '0700000091', password, code: codeAt(secret, stepAt()) }));
  await assert.rejects(api.signIn({ phone: '0700000091', secret: 'wrong' }), /Wrong number, PIN or password/, 'no hint without the password');
  const reset = await grantAdmin('0700000091');
  assert.ok(await adminLogin({ phone: '0700000091', password: reset }), 'a server reset turns it off');
});

test('authenticator codes match the RFC 6238 example', () => {
  assert.equal(codeAt('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', stepAt(59000)), '287082');
});

test('referrals: 10% of the first deposit only, and staked before it can be withdrawn', async () => {
  const join = async (phone, ref) => userFor(await register({ name: 'Ref', phone, pin: '123456', adult: true, terms: true, ref }));
  const boss = await join('0733555001');
  const friend = await join('0733555002', String(boss.id));
  await join('0733555003', 'nonsense');
  const gateway = await q("SELECT id FROM gateways WHERE provider = 'kcb'");
  const pay = async (checkout, ksh) => {
    await q("INSERT INTO deposits SET user_id = ?, amount = ?, checkout = ?, gateway_id = ?, status = 'pending', created = ?", [friend.id, ksh * 100, checkout, gateway[0].id, Date.now()]);
    await confirmDeposit(checkout, { CheckoutRequestID: checkout, ResultCode: 0, CallbackMetadata: { Item: [{ Name: 'Amount', Value: ksh }] } });
  };
  const row = () => one('SELECT balance, locked FROM users WHERE id = ?', [boss.id]);
  await pay('ref_1', 2000);
  await pay('ref_2', 2000);
  assert.deepEqual(await row(), { balance: 20000, locked: 20000 }, 'paid once, on the first deposit');
  const call = (route, body) => handle('POST', route, userFor(token), body);
  const token = await login({ phone: '0733555001', pin: '123456' });
  await assert.rejects(call('withdraw', { amount: 100 }), /must be staked/);
  await call('start', { stake: 200, mode: 'real' });
  assert.equal((await row()).locked, 0, 'staking releases it');
});

test('promotions reach the right players, at the right times, as often as allowed', async () => {
  const { inAudience, onNow, due } = await import('./audience.mjs');
  const base = { on: true, starts: 0, ends: 8e12, fromHour: 0, toHour: 0, weekdays: '0123456' };
  const noonEat = Date.parse('2026-12-31T12:00:00+03:00');
  assert.equal(onNow({ ...base, fromHour: 9, toHour: 17 }, noonEat), true);
  assert.equal(onNow({ ...base, fromHour: 22, toHour: 6 }, noonEat), false, 'overnight hours');
  assert.equal(onNow({ ...base, weekdays: '0' }, noonEat), false);
  assert.equal(inAudience({ audience: 'all', days: 7 }, { id: 1, noOffers: true }), false);
  assert.equal(due({ maxShows: 2, everyHours: 1 }, { shows: 2, shown: 0 }), false);

  const token = await register({ name: 'Promo', phone: '0700000077', pin: '123456', adult: true, terms: true });
  const other = await register({ name: 'Other', phone: '0700000078', pin: '123456', adult: true, terms: true });
  const call = (t, route, body = {}) => handle('POST', route, userFor(t), body);
  const me = (t) => handle('GET', 'me', userFor(t));
  const promos = await import('./promotions.mjs');
  const stamp = (ms) => new Date(ms + 3 * 3600e3).toISOString().slice(0, 16);
  await promos.save({ title: 'Weekend offer', body: 'Hello', button: 'Play now', action: 'play', style: 'modal', audience: 'selected', days: 7, ids: [(await userFor(token)).id],
    starts: stamp(Date.now() - 3600e3), ends: stamp(Date.now() + 864e5), fromHour: 0, toHour: 0, weekdays: '0123456', everyHours: 1, maxShows: 3, priority: 5 });
  const { id } = (await me(token)).promo;
  assert.equal((await me(other)).promo, null, 'only the players picked');
  await call(other, 'promo-seen', { promo: id });
  assert.equal((await call(token, 'promo-seen', { promo: id })).promo, null, 'not again straight away');
  assert.deepEqual((await promos.forAdmin()).map((p) => [p.players, p.shows]), [[1, 1]], 'a view that was not due is not counted');
  await q('UPDATE promo_views SET shown = 0');
  assert.equal((await me(token)).promo.id, id);
  assert.equal((await call(token, 'offers', { on: false })).promo, null, 'turned off by the player');
  await call(token, 'offers', { on: true });
  await call(token, 'promo-click', { promo: id });
  assert.equal((await me(token)).promo, null, 'not after pressing the button');
  await assert.rejects(call(token, 'admin/promotion', {}), /Not allowed/);
});
