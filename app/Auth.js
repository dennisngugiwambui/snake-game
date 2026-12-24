'use client';
import { useState } from 'react';
import { ShieldCheck, Zap, Smartphone, Eye, EyeOff } from 'lucide-react';
import { api } from './api';
import Brand from './Brand';
import { Button, useToast } from './ui';

export default function Auth({ done, appName }) {
  const [join, setJoin] = useState(false), [error, setError] = useState(''), [busy, setBusy] = useState(false), [show, setShow] = useState(false);
  const toast = useToast();
  const submit = async (e) => {
    e.preventDefault(); setError(''); setBusy(true);
    const f = Object.fromEntries(new FormData(e.target));
    try {
      await api(join ? 'register' : 'login', { ...f, adult: f.adult === 'on' });
      toast(join ? 'Account created' : 'Signed in');
      done();
    } catch (x) { setError(x.message); setBusy(false); }
  };
  return (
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
          {[[false, 'Sign in'], [true, 'Create account']].map(([v, label]) => <button type="button" key={label} aria-pressed={join === v} onClick={() => { setJoin(v); setError(''); }}>{label}</button>)}
        </div>
        {join && <label>Full name<input name="name" autoComplete="name" required /></label>}
        <label>M-Pesa number<input name="phone" inputMode="tel" autoComplete="tel" placeholder="07XX XXX XXX" required aria-invalid={!!error} /></label>
        <label>6-digit PIN
          <span className="field-with-btn">
            <input name="pin" type={show ? 'text' : 'password'} inputMode="numeric" pattern="\d{6}" maxLength={6} autoComplete={join ? 'new-password' : 'current-password'} required aria-invalid={!!error} />
            <button type="button" className="icon-btn" aria-label={show ? 'Hide PIN' : 'Show PIN'} onClick={() => setShow(!show)}>{show ? <EyeOff size={17} /> : <Eye size={17} />}</button>
          </span>
        </label>
        {join && <label className="check"><input type="checkbox" name="adult" required /> I am 18 or older and accept that I may lose my stake</label>}
        {error && <p className="inline-error" role="alert">{error}</p>}
        <Button busy={busy} className="btn primary lg">{join ? 'Create account' : 'Sign in'}</Button>
      </form>
    </main>
  );
}
