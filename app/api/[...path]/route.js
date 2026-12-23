import { NextResponse } from 'next/server';
import { handle, register, login, logout, userFor, confirmDeposit, Fail } from '../../../lib/api.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function serve(req, ctx) {
  const route = (await ctx.params).path.join('/');
  try {
    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    if (route.startsWith('mpesa/')) {
      const secret = process.env.MPESA_CALLBACK_SECRET;
      if (!secret || route !== `mpesa/${secret}`) return NextResponse.json({}, { status: 404 });
      await confirmDeposit(body?.Body?.stkCallback?.CheckoutRequestID);
      return NextResponse.json({ ResultCode: 0 });
    }
    // Cross-site request forgery: the browser's Origin must be this host.
    if (req.method === 'POST') {
      const origin = req.headers.get('origin');
      if (!origin || new URL(origin).host !== req.headers.get('host')) throw new Fail('Bad origin', 403);
    }
    const token = req.cookies.get('sid')?.value;
    if (req.method === 'POST' && (route === 'register' || route === 'login')) {
      const res = NextResponse.json({ ok: true });
      res.cookies.set('sid', route === 'register' ? register(body) : login(body), { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 7 * 86400 });
      return res;
    }
    if (req.method === 'POST' && route === 'logout') {
      logout(token);
      const res = NextResponse.json({ ok: true });
      res.cookies.delete('sid');
      return res;
    }
    return NextResponse.json(await handle(req.method, route, userFor(token), body));
  } catch (e) {
    if (e instanceof Fail) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error(e);
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 });
  }
}
export { serve as GET, serve as POST };
