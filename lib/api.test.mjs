import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

// Tests run in their own throwaway database, which is dropped afterwards. Needs the MongoDB from `npm run db:up`.
try { process.loadEnvFile('.env.local'); } catch { /* variables may come from the environment */ }
const url = new URL(process.env.MONGODB_ADMIN_URI || process.env.MONGODB_URI);
url.pathname = `/snaketest_${process.pid}`;
process.env.MONGODB_URI = url.href;
const api = await import('./api.mjs');
const { register, userFor, grantAdmin, adminLogin, login, confirmDeposit } = api;
const { client, col, db } = await import('./db.mjs');
const { applySchema } = await import('./schema.mjs');
before(() => applySchema(db));
after(async () => { await db.dropDatabase(); await client.close(); });
/** handle() with the signed-in user looked up first, as the web route does it. */
const handle = async (method, route, user, body) => api.handle(method, route, await user, body);
/** Move the open rounds into the past, as if the snake had taken its time to reach the apple. */
const wait = () => col('rounds').updateMany({ status: 'active' }, { $set: { created: 0, ate: 0 } });
const poison = (n) => col('rounds').updateMany({ status: 'active' }, { $set: { poison_at: n } });

test('practice and real money never mix', async () => {
  const token = await register({ name: 'Test', phone: '0700000009', pin: '123456', adult: true });
  const call = (route, body = {}) => handle('POST', route, userFor(token), body);
  let s = await call('start', { stake: 20, mode: 'practice' });
  assert.equal(s.user.practice, 3000, 'the demo starts at KSh 50');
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
  const token = await register({ name: 'Payer', phone: '0700000008', pin: '123456', adult: true });
  await register({ name: 'Owner', phone: '0700000005', pin: '123456', adult: true });
  const password = await grantAdmin('0700000005'), playing = await login({ phone: '0700000005', pin: '123456' }), boss = await adminLogin({ phone: '0700000005', password });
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
    await assert.rejects(handle('POST', 'deposit', userFor(token), { amount: 50, method: kcb }), /not available/, 'sandbox is for the owner only');
    await handle('POST', 'deposit', userFor(playing), { amount: 50, method: kcb });
  } finally { globalThis.fetch = real; }
  const result = (value) => ({ CheckoutRequestID: 'ws_1', ResultCode: 0, CallbackMetadata: { Item: [{ Name: 'Amount', Value: value }] } });
  await confirmDeposit('ws_1');
  await confirmDeposit('ws_1', result(5000));
  assert.equal((await userFor(playing)).balance, 0);
  await confirmDeposit('ws_1', result(50));
  await confirmDeposit('ws_1', result(50));
  assert.equal((await userFor(playing)).balance, 5000);
  for (const m of d.methods) await admin('admin/method/delete', { id: m.id });
});

test('owner controls a player: limits, wallet, PIN', async () => {
  const token = await register({ name: 'Limited', phone: '0700000004', pin: '123456', adult: true });
  await register({ name: 'Chief', phone: '0700000003', pin: '123456', adult: true });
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
  const token = await register({ name: 'Demo', phone: '0700000007', pin: '123456', adult: true });
  await register({ name: 'Boss', phone: '0700000006', pin: '123456', adult: true });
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
  await register({ name: 'Batch', phone: '0700000002', pin: '123456', adult: true });
  const password = await grantAdmin('0700000002'), boss = await adminLogin({ phone: '0700000002', password });
  const admin = (route, body = {}) => handle('POST', route, userFor(boss, 'admin'), body);
  const players = [];
  for (const phone of ['0700000011', '0700000012']) players.push(await register({ name: 'Payee', phone, pin: '123456', adult: true }));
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
  const t = await register({ name: 'Biter', phone: '0700000013', pin: '123456', adult: true });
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
  await register({ name: 'Fees', phone: '0700000021', pin: '123456', adult: true });
  const password = await grantAdmin('0700000021'), boss = await adminLogin({ phone: '0700000021', password });
  const admin = (route, body = {}) => handle('POST', route, userFor(boss, 'admin'), body);
  const t = await register({ name: 'Cashing', phone: '0700000022', pin: '123456', adult: true });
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
  const t = await register({ name: 'Sneaky', phone: '0700000031', pin: '123456', adult: true });
  assert.equal((await userFor(t)).admin, 0, 'a chosen phone number grants nothing');
  assert.equal(await userFor(t, 'admin'), null);
  await assert.rejects(adminLogin({ phone: '0700000031', password: '123456' }), /Wrong number or password/);
  const password = await grantAdmin('0700000031');
  const game = await login({ phone: '0700000031', pin: '123456' });
  for (const route of ['admin/settings', 'admin/player/adjust', 'admin/method/secrets']) await assert.rejects(handle('POST', route, userFor(game), {}), /Not allowed/);
  assert.equal(await userFor(game, 'admin'), null, 'even the owner gets no admin rights from a game sign-in');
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
  const t = await register({ name: 'Racer', phone: '0700000041', pin: '123456', adult: true });
  const user = await userFor(t);
  await col('users').updateOne({ _id: user.id }, { $set: { balance: 10000 } });
  const tally = async (jobs) => (await Promise.allSettled(jobs)).filter((r) => r.status === 'fulfilled').length;
  const five = (route, body) => Array.from({ length: 5 }, () => api.handle('POST', route, user, body));
  assert.equal(await tally(five('withdraw', { amount: 100 })), 1);
  assert.equal((await userFor(t)).balance, 0);
  assert.equal(await tally(five('start', { stake: 20 })), 1);
  assert.equal((await userFor(t)).practice, 3000, 'one stake taken');
  await poison(9); await wait(); await api.handle('POST', 'eat', user, { n: 1 });
  assert.equal(await tally(five('cashout', {})), 1);
  const rounds = await col('rounds').find({ user_id: user.id }).toArray();
  assert.deepEqual(rounds.map((r) => r.status), ['cashed']);
  assert.equal((await userFor(t)).practice, 3000 + rounds[0].paid, 'paid once');
  assert.equal(await tally(Array.from({ length: 12 }, () => login({ phone: '0700000041', pin: '000000' }))), 0);
  await assert.rejects(login({ phone: '0700000041', pin: '123456' }), /Too many tries/);
});

test('a round survives a refresh, and is lost if it is not finished', async () => {
  const t = await register({ name: 'Leaver', phone: '0700000051', pin: '123456', adult: true });
  const call = (route, body = {}) => handle('POST', route, userFor(t), body);
  const away = (ms) => col('rounds').updateMany({ status: 'active' }, { $set: { seen_at: Date.now() - ms } });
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
  assert.equal((await col('rounds').findOne({ user_id: id }, { sort: { _id: -1 } })).status, 'abandoned', 'signing out ends it');
});

test('real money closes the demo, and the player is never sent the level or the odds', async () => {
  await register({ name: 'Keeper', phone: '0700000061', pin: '123456', adult: true });
  const boss = await adminLogin({ phone: '0700000061', password: await grantAdmin('0700000061') });
  const admin = async (route, body) => api.handle('POST', route, await userFor(boss, 'admin'), body);
  const t = await register({ name: 'Investor', phone: '0700000062', pin: '123456', adult: true });
  const call = (route, body = {}) => handle('POST', route, userFor(t), body);
  const me = () => handle('GET', 'me', userFor(t), {});
  let s = await me();
  assert.deepEqual([s.user.invested, s.user.demoOver], [false, false]);
  for (const k of ['rtp', 'step', 'firstRisk', 'demoAmount']) assert.ok(!(k in s.settings), `${k} is not sent`);
  const id = (await userFor(t)).id;
  await admin('admin/player/adjust', { id, amount: 20, reason: 'First money' });
  s = await me();
  assert.deepEqual([s.user.invested, s.user.demoOver, s.user.practice], [true, true, 0]);
  await assert.rejects(call('start', { stake: 20 }), /demo is closed/);
  await call('start', { stake: 20, mode: 'real' });
  await poison(1); await wait(); await call('eat', { n: 1 });
  s = await me();
  assert.deepEqual([s.user.balance, s.user.invested], [0, true], 'losing it all does not bring the demo back');
  assert.ok(!('risk' in s.history[0]));
  await admin('admin/demo', { all: true, amount: 50, until: '2099-01-01' });
  assert.equal((await me()).user.demoClosed, true, '"everyone" leaves real-money players alone');
  await admin('admin/demo', { ids: [id], amount: 50, until: '2099-01-01' });
  s = await me();
  assert.deepEqual([s.user.demoClosed, s.user.practice], [false, 5000], 'the owner can give one person a new demo');
  assert.equal((await call('start', { stake: 20 })).round.practice, true);
});

test('free stakes: only for picked players, only the winnings are paid, and each is used once', async () => {
  await register({ name: 'Giver', phone: '0700000071', pin: '123456', adult: true });
  const boss = await adminLogin({ phone: '0700000071', password: await grantAdmin('0700000071') });
  const admin = async (route, body) => api.handle('POST', route, await userFor(boss, 'admin'), body);
  const lucky = await register({ name: 'Lucky', phone: '0700000072', pin: '123456', adult: true });
  const other = await register({ name: 'Other', phone: '0700000073', pin: '123456', adult: true });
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

test('the owner can switch the demo off for everyone and still give it to one player', async () => {
  await register({ name: 'Switcher', phone: '0700000081', pin: '123456', adult: true });
  const boss = await adminLogin({ phone: '0700000081', password: await grantAdmin('0700000081') });
  const admin = async (route, body) => api.handle('POST', route, await userFor(boss, 'admin'), body);
  const before = await register({ name: 'Before', phone: '0700000082', pin: '123456', adult: true });
  await admin('admin/settings', { demoOn: 0 });
  const after_ = await register({ name: 'After', phone: '0700000083', pin: '123456', adult: true });
  for (const t of [before, after_]) {
    const s = await handle('GET', 'me', userFor(t), {});
    assert.deepEqual([s.user.demoClosed, s.user.practice], [true, 0]);
    await assert.rejects(handle('POST', 'start', userFor(t), { stake: 20 }), /demo has ended/);
  }
  await admin('admin/demo', { ids: [(await userFor(after_)).id], amount: 80, until: '2099-01-01' });
  assert.equal((await handle('POST', 'start', userFor(after_), { stake: 20 })).user.practice, 6000);
  await admin('admin/settings', { demoOn: 1, demoAmount: 70 });
  const later = await register({ name: 'Later', phone: '0700000084', pin: '123456', adult: true });
  assert.equal((await handle('GET', 'me', userFor(later), {})).user.practice, 7000);
  await admin('admin/settings', { demoAmount: 50 });
});
