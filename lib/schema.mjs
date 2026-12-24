// The database script: every collection, the rules each document must meet, the indexes and the default settings.
// Safe to run again at any time; it never removes data.
const number = { bsonType: 'number' }, money = { bsonType: 'number', minimum: 0 }, text = { bsonType: 'string' };
const rule = (required, properties) => ({ $jsonSchema: { bsonType: 'object', required, properties } });

export const DEFAULTS = { rtp: 90, step: 10, minStake: 10, maxStake: 500, minWithdraw: 100, maxWithdraw: 70000, minDeposit: 10, maxDeposit: 70000, demoAmount: 50, demoDays: 7, demoOn: 1, firstRisk: 10, withdrawFee: 10 };

export const COLLECTIONS = {
  users: {
    validator: rule(['name', 'phone', 'pin', 'balance', 'practice'], { name: text, phone: { bsonType: 'string', pattern: '^254[17][0-9]{8}$' }, pin: text, balance: money, practice: money }),
    indexes: [[{ phone: 1 }, { unique: true }]],
  },
  sessions: { validator: rule(['user_id', 'expires', 'scope'], { user_id: number, expires: number, scope: { enum: ['game', 'admin'] } }), indexes: [[{ user_id: 1 }], [{ expires: 1 }]] },
  rounds: {
    validator: rule(['user_id', 'stake', 'seed', 'hash', 'poison_at', 'status', 'demo'], { user_id: number, stake: money, paid: money, status: { enum: ['active', 'cashed', 'poisoned', 'crashed', 'bitten', 'abandoned', 'void'] } }),
    indexes: [[{ user_id: 1 }, { unique: true, partialFilterExpression: { status: 'active' }, name: 'one_active' }], [{ user_id: 1, _id: -1 }], [{ demo: 1, created: 1 }]],
  },
  deposits: {
    validator: rule(['user_id', 'amount', 'status', 'created'], { user_id: number, amount: money, status: { enum: ['pending', 'paid', 'failed', 'test', 'demo'] /* demo: practice money from the first version */ } }),
    indexes: [[{ checkout: 1 }, { unique: true, partialFilterExpression: { checkout: { $type: 'string' } } }], [{ user_id: 1, _id: -1 }], [{ status: 1, created: 1 }]],
  },
  withdrawals: {
    validator: rule(['user_id', 'amount', 'status', 'created'], { user_id: number, amount: money, fee: money, status: { enum: ['pending', 'paid', 'rejected', 'void'] } }),
    indexes: [[{ user_id: 1 }, { unique: true, partialFilterExpression: { status: 'pending' }, name: 'one_pending' }], [{ user_id: 1, _id: -1 }]],
  },
  gateways: { validator: rule(['label', 'provider', 'env'], { provider: { enum: ['paybill', 'till', 'kcb'] }, env: { enum: ['sandbox', 'live'] } }) },
  adjustments: { validator: rule(['user_id', 'admin_id', 'amount', 'reason'], { user_id: number, amount: number, reason: text }), indexes: [[{ user_id: 1, _id: -1 }]] },
  audit: { validator: rule(['action', 'created'], { action: text }) },
  counters: {},
  meta: {},
};

export async function applySchema(db) {
  const existing = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));
  for (const [name, { validator, indexes = [] }] of Object.entries(COLLECTIONS)) {
    if (!existing.has(name)) await db.createCollection(name, validator ? { validator } : {});
    else if (validator) await db.command({ collMod: name, validator });
    for (const [keys, options] of indexes) await db.collection(name).createIndex(keys, options);
  }
  const meta = db.collection('meta');
  const have = (await meta.findOne({ _id: 'settings' })) ?? {};
  const added = Object.fromEntries(Object.entries(DEFAULTS).filter(([k]) => have[k] === undefined));
  if (Object.keys(added).length) await meta.updateOne({ _id: 'settings' }, { $set: added }, { upsert: true });
  if (!(await meta.findOne({ _id: 'config' }))) await meta.insertOne({ _id: 'config' });
  // Accounts that already hold, paid in or played real money no longer have a demo.
  const [paid, played] = await Promise.all([db.collection('deposits').distinct('user_id', { status: 'paid' }), db.collection('rounds').distinct('user_id', { demo: 0 })]);
  await db.collection('users').updateMany({ invested: { $ne: 1 }, $or: [{ balance: { $gt: 0 } }, { _id: { $in: [...paid, ...played] } }] }, { $set: { invested: 1, practice: 0, demo_until: 0 } });
  await meta.updateOne({ _id: 'schema' }, { $set: { version: 4 } }, { upsert: true });
}
