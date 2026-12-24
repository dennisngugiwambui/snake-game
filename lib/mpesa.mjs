// Talks to Safaricom Daraja (paybill or till) and KCB Buni. `g` is one saved payment method.
import { randomBytes } from 'node:crypto';

export const SECRETS = ['consumerKey', 'consumerSecret', 'passkey'];
export const FIELDS = ['appUrl', 'shortcode', 'till', 'account', 'kcbShared', 'kcbBase', ...SECRETS];

/** What is still missing before this method can send prompts. */
export function missing(g) {
  const need = ['appUrl', 'consumerKey', 'consumerSecret'];
  if (g.provider === 'paybill') need.push('shortcode', 'passkey');
  if (g.provider === 'till') need.push('shortcode', 'passkey', 'till');
  if (g.provider === 'kcb') need.push('account', ...(g.kcbShared === 'no' ? ['shortcode', 'passkey'] : []), ...(g.env === 'live' ? ['kcbBase'] : []));
  return need.filter((k) => !g[k]);
}

const base = (g) => (g.provider === 'kcb' ? (g.env === 'live' ? g.kcbBase : 'https://uat.buni.kcbgroup.com') : g.env === 'live' ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke').replace(/\/+$/, '');

/** Signs in to the payment API. Sends no money, so it doubles as the connection test. */
export async function token(g) {
  const kcb = g.provider === 'kcb';
  const res = await fetch(base(g) + (kcb ? '/token?grant_type=client_credentials' : '/oauth/v1/generate?grant_type=client_credentials'), {
    method: kcb ? 'POST' : 'GET', signal: AbortSignal.timeout(20000),
    headers: { Authorization: `Basic ${Buffer.from(`${g.consumerKey}:${g.consumerSecret}`).toString('base64')}`, ...(kcb ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
  });
  const { access_token } = await res.json().catch(() => ({}));
  if (!access_token) throw new Error(`Sign-in to the payment API failed (HTTP ${res.status}). Check the consumer key and secret.`);
  return access_token;
}
async function call(g, path, body, headers = {}) {
  const res = await fetch(base(g) + path, { method: 'POST', headers: { Authorization: `Bearer ${await token(g)}`, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
  return res.json();
}
function signed(g) {
  const ts = new Date(Date.now() + 3 * 3600e3).toISOString().replace(/\D/g, '').slice(0, 14);
  return { BusinessShortCode: g.shortcode, Timestamp: ts, Password: Buffer.from(g.shortcode + g.passkey + ts).toString('base64') };
}

/** Sends the prompt and returns the CheckoutRequestID, or throws with the provider's reason. */
export async function stkPush(g, callbackSecret, phone, amount) {
  const callback = `${g.appUrl.replace(/\/+$/, '')}/api/mpesa/${callbackSecret}`;
  if (g.provider === 'kcb') {
    const shared = g.kcbShared !== 'no', ref = randomBytes(4).toString('hex');
    const res = await call(g, '/mm/api/request/1.0.0/stkpush', { phoneNumber: phone, amount: String(amount), invoiceNumber: `${g.account}-${ref}`, sharedShortCode: shared,
      orgShortCode: shared ? '522522' : g.shortcode, orgPassKey: shared ? '' : g.passkey, callbackUrl: callback, transactionDescription: 'Deposit' },
    { routeCode: '207', operation: 'STKPush', messageId: `SS_${ref}_${Date.now()}`.slice(0, 32) });
    const r = res?.response ?? {};
    if (String(r.ResponseCode) !== '0' || !r.CheckoutRequestID) throw new Error(r.ResponseDescription ?? res?.header?.statusDescription ?? JSON.stringify(res).slice(0, 200));
    return r.CheckoutRequestID;
  }
  const till = g.provider === 'till';
  const res = await call(g, '/mpesa/stkpush/v1/processrequest', { ...signed(g), TransactionType: till ? 'CustomerBuyGoodsOnline' : 'CustomerPayBillOnline', Amount: amount, PartyA: phone,
    PartyB: till ? g.till : g.shortcode, PhoneNumber: phone, CallBackURL: callback, AccountReference: 'SnakeStake', TransactionDesc: 'Deposit' });
  if (res.ResponseCode !== '0') throw new Error(res.errorMessage ?? res.ResponseDescription ?? 'Request refused');
  return res.CheckoutRequestID;
}

/** true = paid, false = failed, null = not known yet.
 *  Daraja is asked directly, so the callback body is ignored. KCB has no such query: its callback is the result. It is only
 *  accepted on the secret URL, for a CheckoutRequestID that only KCB and this server know, with a matching amount. */
export async function outcome(g, { checkout, amount }, callback) {
  if (g.provider === 'kcb') {
    if (!callback || callback.CheckoutRequestID !== checkout || callback.ResultCode === undefined) return null;
    if (String(callback.ResultCode) !== '0') return false;
    const paid = callback.CallbackMetadata?.Item?.find((i) => i.Name === 'Amount')?.Value;
    return Number(paid) * 100 === amount ? true : null;
  }
  const q = await call(g, '/mpesa/stkpushquery/v1/query', { ...signed(g), CheckoutRequestID: checkout });
  return q.ResultCode === undefined ? null : String(q.ResultCode) === '0';
}
