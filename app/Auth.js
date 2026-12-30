'use client';
import { useEffect, useState } from 'react';
import { ShieldCheck, Zap, Smartphone, Eye, EyeOff } from 'lucide-react';
import { api } from './api';
import Brand from './Brand';
import About from './About';
import { Button, useToast } from './ui';

export default function Auth({ done, appName }) {
  const [join, setJoin] = useState(false), [error, setError] = useState(''), [busy, setBusy] = useState(false), [show, setShow] = useState(false), [needCode, setNeedCode] = useState(false);
  const toast = useToast();
  const [ref, setRef] = useState('');
  // A referral link opens straight on the sign-up form.
  useEffect(() => { const r = new URLSearchParams(location.search).get('ref'); if (r) { setRef(r); setJoin(true); } }, []);
  const send = async (f) => {
    setError(''); setBusy(true);
    try {
      const { role } = await api(join ? 'register' : 'login', f);
      if (role === 'admin') return location.assign('/admin');
      toast(join ? 'Account created' : 'Signed in');
      done();
    } catch (x) { if (x.status === 428) setNeedCode(true); setError(x.message); setBusy(false); }
  };
  const submit = (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    send(join ? { ...f, ref, adult: f.adult === 'on' } : f);
  };
  return (
    <>
    <main className="auth">
      <section className="auth-hero">
        <Brand name={appName} />
        <h1>Eat. Grow.<br /><em>Cash out.</em></h1>
        <ul>
          <li><Zap size={18} /> Each apple raises your multiplier</li>
          <li><ShieldCheck size={18} /> Verifiable results</li>
          <li><Smartphone size={18} /> M-Pesa deposits and withdrawals</li>
        </ul>
      </section>
      <form className="card auth-card" onSubmit={submit}>
        <div className="seg" role="group" aria-label="Sign in or register">
          {[[false, 'Sign in'], [true, 'Create account']].map(([v, label]) => <button type="button" key={label} aria-pressed={join === v} onClick={() => { setJoin(v); setError(''); setNeedCode(false); }}>{label}</button>)}
        </div>
        {join && <label>Full name<input name="name" autoComplete="name" required /></label>}
        <label>M-Pesa number<input name="phone" inputMode="tel" autoComplete="tel" placeholder="07XX XXX XXX" required aria-invalid={!!error} /></label>
        <label>{join ? '6-digit PIN' : 'PIN or password'}
          <span className="field-with-btn">
            <input key={join ? 'pin' : 'secret'} name={join ? 'pin' : 'secret'} type={show ? 'text' : 'password'} {...(join ? { inputMode: 'numeric', pattern: '\\d{6}', maxLength: 6 } : { maxLength: 200 })} autoComplete={join ? 'new-password' : 'current-password'} required aria-invalid={!!error} />
            <button type="button" className="icon-btn" aria-label={show ? 'Hide' : 'Show'} onClick={() => setShow(!show)}>{show ? <EyeOff size={17} /> : <Eye size={17} />}</button>
          </span>
        </label>
        {needCode && !join && <label>6-digit code from Google Authenticator<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus /></label>}
        {join && <label className="check"><input type="checkbox" name="adult" required /> I am 18 or older and accept that I may lose my stake</label>}
        {error && <p className="inline-error" role="alert">{error}</p>}
        <Button busy={busy} className="btn primary lg">{join ? 'Create account' : 'Sign in'}</Button>
        {!join && <a className="textlink muted" href="/terms" target="_blank" rel="noreferrer">Terms and conditions</a>}
      </form>
    </main>
    <About />
    </>
  );
}
