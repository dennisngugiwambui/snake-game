'use client';
import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Button, useToast } from '../ui';
import { api } from '../api';
import { Password } from './Settings';

const Code = () => <label>6-digit code from the app<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required /></label>;

/** Turn Google Authenticator on or off for this admin account. */
function TwoFactor({ on, reload }) {
  const [setup, setSetup] = useState(null), [busy, setBusy] = useState(false), toast = useToast();
  const send = async (e, route, done) => {
    e.preventDefault(); setBusy(true);
    const form = e.target;
    try { const out = await api(`admin/2fa/${route}`, Object.fromEntries(new FormData(form))); form.reset(); await done(out); } catch (x) { toast(x.message, 'error'); }
    setBusy(false);
  };
  const password = <label>Your admin password<input name="password" type="password" autoComplete="current-password" required /></label>;
  return (
    <section className="card settings">
      <div><h2>Two-factor sign-in {on && <span className="tag paid">On</span>}</h2>
        <p className="muted">Signing in then needs your password and a code from Google Authenticator on your phone.</p></div>
      {on ? (
        <form className="stack" onSubmit={(e) => send(e, 'disable', async () => { toast('Two-factor sign-in turned off'); await reload(); })}>
          <div className="fields">{password}<Code /></div>
          <Button busy={busy} className="btn danger">Turn off</Button>
        </form>
      ) : setup ? (
        <form className="stack" onSubmit={(e) => send(e, 'enable', async () => { setSetup(null); toast('Two-factor sign-in is on'); await reload(); })}>
          <ol className="steps"><li>Open Google Authenticator and press <b>+</b>.</li><li>Choose <b>Scan a QR code</b> and point the phone here.</li><li>Type the 6-digit code it shows.</li></ol>
          <img className="qr" src={setup.qr} width="200" height="200" alt="QR code for Google Authenticator" />
          <p className="muted">Cannot scan? Choose “Enter a setup key” and type: <code>{setup.secret.match(/.{4}/g).join(' ')}</code></p>
          <Code />
          <Button busy={busy} className="btn primary">Turn on</Button>
          <button type="button" className="btn ghost" onClick={() => setSetup(null)}>Cancel</button>
        </form>
      ) : (
        <form className="stack" onSubmit={(e) => send(e, 'setup', setSetup)}>
          <div className="fields">{password}</div>
          <Button busy={busy} className="btn primary"><ShieldCheck size={17} /> Set up Google Authenticator</Button>
        </form>
      )}
      <p className="muted">Lost your phone? Run <code>node admin.mjs &lt;your number&gt;</code> on the server. It gives a new password and turns this off.</p>
    </section>
  );
}

export default function Security({ d, reload }) {
  return <><TwoFactor on={!!d.me?.twoFactor} reload={reload} /><Password /></>;
}
