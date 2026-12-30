// The owner's saved payment methods. Players pick from the enabled ones; the default is used unless they choose another.
import { q, one, insert, tx, readDoc, writeDoc } from './db.mjs';
import { FIELDS, SECRETS, missing } from './mpesa.mjs';

export const PROVIDERS = ['paybill', 'till', 'kcb'];
export const config = (on) => readDoc('config', on);
export const businessName = async () => (await config()).appName || 'Snake Arena';
export const setConfig = (key, value, on) => writeDoc('config', { [key]: value }, on);

const open = (g) => g && { ...JSON.parse(g.fields), id: g.id, label: g.label, provider: g.provider, env: g.env, enabled: !!g.enabled, isDefault: !!g.is_default };
/** Removed methods stay readable, so a payment already on its way can still be confirmed. */
export const gateway = async (id) => open(await one('SELECT * FROM gateways WHERE id = ?', [Number(id) || 0]));
export const gateways = async () => (await q('SELECT * FROM gateways WHERE deleted = 0 ORDER BY id')).map(open);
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
async function fixDefault(on, prefer) {
  const rows = await q('SELECT id, is_default FROM gateways WHERE enabled = 1 AND deleted = 0 ORDER BY id', [], on);
  const pick = rows.find((r) => r.id === prefer) ?? rows.find((r) => r.is_default) ?? rows[0];
  await q('UPDATE gateways SET is_default = IF(id = ?, 1, 0)', [pick?.id ?? 0], on);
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
  await tx(async (on) => {
    const values = { label: g.label, provider: g.provider, env: g.env, fields: JSON.stringify(Object.fromEntries(FIELDS.map((k) => [k, g[k] ?? '']))), enabled: g.enabled ? 1 : 0 };
    let saved = id;
    if (id) await q('UPDATE gateways SET ? WHERE id = ?', [values, id], on);
    else saved = await insert('gateways', values, on);
    if (!(await config(on)).callbackSecret) await setConfig('callbackSecret', makeSecret(), on);
    if (goingLive) {
      // Test money must never become withdrawable: history is kept, marked as test.
      await q('UPDATE users SET balance = 0, invested = 0', [], on);
      await q("UPDATE rounds SET status = 'void' WHERE status = 'active' AND demo = 0", [], on);
      await q('UPDATE rounds SET demo = 1', [], on);
      await q("UPDATE deposits SET status = 'test'", [], on);
      await q("UPDATE withdrawals SET status = 'void'", [], on);
      await q("UPDATE gateways SET enabled = 0 WHERE env = 'sandbox'", [], on);
      await setConfig('wentLive', 'yes', on);
    }
    await fixDefault(on, body.isDefault ? saved : undefined);
  });
}
export async function setDefault(id) {
  if (!(await gateway(id))?.enabled) return 'Switch the method on first';
  await tx((on) => fixDefault(on, Number(id)));
}
export async function remove(id) {
  await tx(async (on) => { await q('UPDATE gateways SET deleted = 1, enabled = 0 WHERE id = ?', [Number(id) || 0], on); await fixDefault(on); });
}
