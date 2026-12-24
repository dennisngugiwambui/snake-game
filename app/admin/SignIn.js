'use client';
import { useState } from 'react';
import { Lock, Eye, EyeOff } from 'lucide-react';
import { api } from '../api';
import { Button } from '../ui';

export default function SignIn({ done }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [show, setShow] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    try { await api('admin-login', Object.fromEntries(new FormData(e.target))); await done(); } catch (x) { setError(x.message); setBusy(false); }
  };
  return (
    <main className="boot">
      <form className="card signin stack" onSubmit={submit}>
        <span className="signin-icon"><Lock size={22} /></span>
        <div><h1>Admin sign in</h1><p className="muted">For the owner of this system.</p></div>
        <label>Phone number<input name="phone" inputMode="tel" autoComplete="username" required /></label>
        <label>Password
          <span className="field-with-btn">
            <input name="password" type={show ? 'text' : 'password'} autoComplete="current-password" required />
            <button type="button" className="icon-btn" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)}>{show ? <EyeOff size={17} /> : <Eye size={17} />}</button>
          </span>
        </label>
        {error && <p className="inline-error" role="alert">{error}</p>}
        <Button busy={busy} className="btn primary lg">Sign in</Button>
      </form>
    </main>
  );
}
