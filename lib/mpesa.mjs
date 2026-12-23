// Daraja SANDBOX only.
const BASE = 'https://sandbox.safaricom.co.ke';
const env = process.env;
export const mpesaOn = () => Boolean(env.MPESA_CONSUMER_KEY && env.MPESA_CONSUMER_SECRET && env.MPESA_SHORTCODE && env.MPESA_PASSKEY && env.MPESA_CALLBACK_SECRET && env.APP_URL);

async function call(path, body) {
  const basic = Buffer.from(`${env.MPESA_CONSUMER_KEY}:${env.MPESA_CONSUMER_SECRET}`).toString('base64');
  const auth = await fetch(`${BASE}/oauth/v1/generate?grant_type=client_credentials`, { headers: { Authorization: `Basic ${basic}` } });
  const { access_token } = await auth.json();
  const res = await fetch(BASE + path, { method: 'POST', headers: { Authorization: `Bearer ${access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return res.json();
}
function signed() {
  const ts = new Date(Date.now() + 3 * 3600e3).toISOString().replace(/\D/g, '').slice(0, 14);
  return { BusinessShortCode: env.MPESA_SHORTCODE, Timestamp: ts, Password: Buffer.from(env.MPESA_SHORTCODE + env.MPESA_PASSKEY + ts).toString('base64') };
}
export const stkPush = (phone, amount) => call('/mpesa/stkpush/v1/processrequest', { ...signed(), TransactionType: 'CustomerPayBillOnline', Amount: amount, PartyA: phone,
  PartyB: env.MPESA_SHORTCODE, PhoneNumber: phone, CallBackURL: `${env.APP_URL}/api/mpesa/${env.MPESA_CALLBACK_SECRET}`, AccountReference: 'SnakeStake', TransactionDesc: 'Deposit' });
export const stkQuery = (id) => call('/mpesa/stkpushquery/v1/query', { ...signed(), CheckoutRequestID: id });
