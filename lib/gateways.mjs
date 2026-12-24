// The owner's saved payment methods. Players pick from the enabled ones; the default is used unless they choose another.
import { col, row, tx, nextId } from './db.mjs';
import { FIELDS, SECRETS, missing } from './mpesa.mjs';

export const PROVIDERS = ['paybill', 'till', 'kcb'];
export const config = async (session) => row(await col('meta').findOne({ _id: 'config' }, { session, projection: { _id: 0 } })) ?? {};
export const setConfig = (key, value, session) => col('meta').updateOne({ _id: 'config' }, { $set: { [key]: value } }, { upsert: true, session });

const open = (doc) => doc && { ...doc.fields, id: doc._id, label: doc.label, provider: doc.provider, env: doc.env, enabled: !!doc.enabled, isDefault: !!doc.is_default };
/** Removed methods stay readable, so a payment already on its way can still be confirmed. */
export const gateway = async (id) => open(await col('gateways').findOne({ _id: Number(id) }));
export const gateways = async () => (await col('gateways').find({ deleted: 0 }).sort({ _id: 1 }).toArray()).map(open);
export const enabled = async () => (await gateways()).filter((g) => g.enabled);
export const wentLive = async () => (await config()).wentLive === 'yes';

/** off: deposits add test money. unavailable: was live, nothing enabled. sandbox / live: real prompts. */
export async function paymentMode() {
  const on = await enabled();
  if (on.length) return on.some((g) => g.env === 'live') ? 'live' : 'sandbox';
  return (await wentLive()) ? 'unavailable' : 'off';
}
/** What a player may know about each method. */
export const publicMethods = async () => (await enabled()).map((g) => ({ id: g.id, label: g.label, provider: g.provider, env: g.env, isDefault: g.isDefault,
  number: g.provider === 'till' ? g.till : g.provider === 'paybill' ? g.shortcode : g.account }));
/** The owner's list. Secrets are left out of the polled data; they are fetched when the owner asks to see them. */
export const adminMethods = async () => (await gateways()).map((g) => ({ ...Object.fromEntries(Object.entries(g).filter(([k]) => !SECRETS.includes(k))), saved: SECRETS.filter((k) => g[k]), missing: missing(g) }));
export const secretsOf = async (id) => { const g = await gateway(id); return g ? Object.fromEntries(SECRETS.map((k) => [k, g[k] ?? ''])) : null; };

/** Keeps exactly one default among the enabled methods. */
async function fixDefault(session, prefer) {
  const rows = await col('gateways').find({ enabled: 1, deleted: 0 }, { session }).sort({ _id: 1 }).toArray();
  const pick = rows.find((r) => r._id === prefer) ?? rows.find((r) => r.is_default) ?? rows[0];
  await col('gateways').updateMany({}, { $set: { is_default: 0 } }, { session });
  if (pick) await col('gateways').updateOne({ _id: pick._id }, { $set: { is_default: 1 } }, { session });
}
/** Validates and stores one method. Returns an error message, or nothing. */
export async function save(body, makeSecret) {
  const id = body.id ? Number(body.id) : null, old = id ? await gateway(id) : null;
  if (id && !old) return 'That payment method no longer exists';
  const g = { ...old, label: String(body.label ?? old?.label ?? '').trim(), provider: body.provider ?? old?.provider, env: body.env ?? old?.env ?? 'sandbox', enabled: body.enabled ?? old?.enabled ?? false };
  for (const k of FIELDS) {
    const v = body[k] === undefined ? undefined : String(body[k]).trim();
    if (v?.length > 500) return `${k} is too long`;
    if (v !== undefined && (v || !SECRETS.includes(k))) g[k] = v; // a blank secret keeps the saved one
  }
  if (g.label.length < 2 || g.label.length > 30) return 'Give the method a name of 2 to 30 characters';
  if (!PROVIDERS.includes(g.provider)) return 'Choose a provider';
  if (!['sandbox', 'live'].includes(g.env)) return 'Choose sandbox or live';
  if (g.appUrl && !/^https:\/\/[^\s?#]+$/.test(g.appUrl)) return 'The public address must start with https://';
  if (g.kcbBase && !/^https:\/\/[^\s?#]+$/.test(g.kcbBase)) return 'The KCB live address must start with https://';
  if (!id && (await gateways()).length >= 10) return 'You can save up to 10 payment methods';
  if (g.enabled && missing(g).length) return `To switch this on, add: ${missing(g).join(', ')}`;
  // After the system has taken real money, a sandbox method would hand out withdrawable balance for nothing.
  if (g.enabled && g.env === 'sandbox' && ((await wentLive()) || (await enabled()).some((x) => x.env === 'live' && x.id !== id))) return 'Sandbox methods cannot be switched on once you take real money';
  const goingLive = g.enabled && g.env === 'live' && !(await wentLive());
  if (goingLive && body.reset !== 'on' && body.reset !== true) return 'Tick the box to clear test money before going live';
  const saved = id ?? await nextId('gateways');
  await tx(async (session) => {
    const fields = Object.fromEntries(FIELDS.map((k) => [k, g[k] ?? '']));
    const values = { label: g.label, provider: g.provider, env: g.env, fields, enabled: g.enabled ? 1 : 0 };
    if (id) await col('gateways').updateOne({ _id: id }, { $set: values }, { session });
    else await col('gateways').insertOne({ _id: saved, ...values, is_default: 0, deleted: 0 }, { session });
    if (!(await config(session)).callbackSecret) await setConfig('callbackSecret', makeSecret(), session);
    if (goingLive) {
      // Test money must never become withdrawable: history is kept, marked as test.
      await col('users').updateMany({}, { $set: { balance: 0, invested: 0 } }, { session });
      await col('rounds').updateMany({ status: 'active', demo: 0 }, { $set: { status: 'void' } }, { session });
      await col('rounds').updateMany({}, { $set: { demo: 1 } }, { session });
      await col('deposits').updateMany({}, { $set: { status: 'test' } }, { session });
      await col('withdrawals').updateMany({}, { $set: { status: 'void' } }, { session });
      await col('gateways').updateMany({ env: 'sandbox' }, { $set: { enabled: 0 } }, { session });
      await setConfig('wentLive', 'yes', session);
    }
    await fixDefault(session, body.isDefault ? saved : undefined);
  });
}
export async function setDefault(id) {
  if (!(await gateway(id))?.enabled) return 'Switch the method on first';
  await tx((session) => fixDefault(session, Number(id)));
}
export async function remove(id) {
  await tx(async (session) => { await col('gateways').updateOne({ _id: Number(id) }, { $set: { deleted: 1, enabled: 0 } }, { session }); await fixDefault(session); });
}
