import { NextResponse } from 'next/server';
import { ready } from '../../../lib/db.mjs';
import { config } from '../../../lib/gateways.mjs';
import { handle, register, login, logout, userFor, confirmDeposit, adminLogin, changePassword, log, Fail } from '../../../lib/api.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Slows down guessing and mass sign-ups from one address. Behind a proxy, it must set x-forwarded-for itself.
const hits = globalThis.__hits ?? (globalThis.__hits = new Map());
function limit(key, max) {
  const now = Date.now(), recent = (hits.get(key) ?? []).filter((t) => now - t < 60000);
  if (recent.length >= max) throw new Fail('Too many attempts. Wait a minute', 429);
  if (hits.size > 10000) hits.clear();
  hits.set(key, [...recent, now]);
}
const cookie = (res, name, value, path, seconds) => res.cookies.set(name, value, { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', path, maxAge: seconds });

async function serve(req, ctx) {
  const route = (await ctx.params).path.join('/');
  try {
    await ready();
    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    if (route.startsWith('mpesa/')) {
      const secret = (await config()).callbackSecret;
      if (!secret || route !== `mpesa/${secret}`) return NextResponse.json({}, { status: 404 });
      await confirmDeposit(body?.Body?.stkCallback?.CheckoutRequestID, body?.Body?.stkCallback);
      return NextResponse.json({ ResultCode: 0 });
    }
    if (route === 'brand' && req.method === 'GET') return NextResponse.json({ appName: (await config()).appName || 'Snake Stake' });
    // Cross-site request forgery: the browser's Origin must be this host.
    if (req.method === 'POST') {
      const origin = req.headers.get('origin');
      if (!origin || new URL(origin).host !== req.headers.get('host')) throw new Fail('Bad origin', 403);
    }
    const ip = req.headers.get('x-forwarded-for')?.split(',').at(-1).trim() ?? '';
    const token = req.cookies.get('sid')?.value, adminToken = req.cookies.get('asid')?.value;
    const post = req.method === 'POST';
    if (post && (route === 'register' || route === 'login')) {
      limit(`${route} ${ip}`, route === 'login' ? 20 : 10);
      const res = NextResponse.json({ ok: true });
      cookie(res, 'sid', await (route === 'register' ? register(body) : login(body)), '/', 7 * 86400);
      return res;
    }
    if (post && route === 'admin-login') {
      limit(`admin ${ip}`, 8);
      const res = NextResponse.json({ ok: true });
      cookie(res, 'asid', await adminLogin(body, ip), '/api', 8 * 3600);
      return res;
    }
    if (post && (route === 'logout' || route === 'admin-logout')) {
      const admin = route === 'admin-logout';
      await logout(admin ? adminToken : token);
      const res = NextResponse.json({ ok: true });
      if (admin) cookie(res, 'asid', '', '/api', 0); else res.cookies.delete('sid');
      return res;
    }
    if (post && route === 'admin/password') {
      const u = await userFor(adminToken, 'admin');
      if (!u) throw new Fail('Sign in first', 401);
      limit(`password ${ip}`, 8);
      const res = NextResponse.json({ ok: true });
      cookie(res, 'asid', await changePassword(u, body), '/api', 8 * 3600);
      await log(u.id, 'password changed', '', ip);
      return res;
    }
    const isAdmin = route === 'admin' || route.startsWith('admin/');
    return NextResponse.json(await handle(req.method, route, await (isAdmin ? userFor(adminToken, 'admin') : userFor(token)), body, ip));
  } catch (e) {
    if (e instanceof Fail) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error(e);
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 });
  }
}
export { serve as GET, serve as POST };
