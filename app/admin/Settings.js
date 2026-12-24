'use client';
import { useState } from 'react';
import { Gift } from 'lucide-react';
import { Button, Modal, useToast } from '../ui';
import { api } from '../api';
import { GrantModal } from './Players';
import { LEVELS, levelOf, odds } from '../../lib/rules.mjs';

function Field({ name, label, help, ...props }) {
  return <label>{label}<input name={name} {...props} />{help && <span className="hint">{help}</span>}</label>;
}
/** A settings card that saves only its own fields. */
function Panel({ title, about, save, done, values, children }) {
  const [busy, setBusy] = useState(false);
  return (
    <form className="card settings" onSubmit={async (e) => { e.preventDefault(); setBusy(true); await save('admin/settings', Object.fromEntries(new FormData(e.target)), done); setBusy(false); }}>
      <div><h2>{title}</h2><p className="muted">{about}</p></div>
      <div className="fields">{children}</div>
      <Button busy={busy} className="btn primary">{`Save ${values}`}</Button>
    </form>
  );
}

export function GameRules({ d, save }) {
  const s = d.settings;
  const [rtp, setRtp] = useState(s.rtp), [step, setStep] = useState(s.step), [risk, setRisk] = useState(s.firstRisk);
  const half = odds({ rtp: Number(rtp), step: Number(step) || 1, firstRisk: Number(risk) }).half;
  const current = levelOf(s);
  const pick = async (key) => {
    const { rtp, step, firstRisk } = LEVELS[key];
    if (!(await save('admin/settings', { rtp, step, firstRisk }, `Level set to ${LEVELS[key].label}`))) { setRtp(rtp); setStep(step); setRisk(firstRisk); }
  };
  return (
    <>
      <section className="card">
        <div><h2>Game level{current === 'custom' ? ': custom' : ''}</h2><p className="muted">Applies to new rounds. Only you can see the level and odds.</p></div>
        <div className="levels" role="radiogroup" aria-label="Game level">
          {Object.entries(LEVELS).map(([k, l]) => { const o = odds(l); return (
            <button key={k} type="button" role="radio" aria-checked={current === k} className={`level ${k}`} onClick={() => pick(k)}>
              <b>{l.label}</b><small>{l.about}</small>
              <dl><dt>Poisoned on apple 1</dt><dd>{l.firstRisk}%</dd><dt>Poisoned within 4</dt><dd>{Math.round(o.poisonedWithin(4) * 100)}%</dd><dt>Half of rounds reach</dt><dd>{o.half} apples</dd><dt>Your margin</dt><dd>{100 - l.rtp}%</dd></dl>
            </button>); })}
        </div>
      </section>
      <Panel title="Stake per game" about="Per round. Individual limits can be set under Players." save={save} done="Stake limits saved" values="stake limits">
        <Field name="minStake" label="Minimum stake (KSh)" type="number" min="10" defaultValue={s.minStake} required />
        <Field name="maxStake" label="Maximum stake (KSh)" type="number" min="10" defaultValue={s.maxStake} required />
      </Panel>
      <Panel title="Deposits and withdrawals" about="Transaction limits and fees." save={save} done="Payment limits saved" values="payment limits">
        <Field name="minDeposit" label="Minimum deposit (KSh)" type="number" defaultValue={s.minDeposit} required />
        <Field name="maxDeposit" label="Maximum deposit (KSh)" type="number" defaultValue={s.maxDeposit} required />
        <Field name="minWithdraw" label="Minimum withdrawal (KSh)" type="number" min="10" defaultValue={s.minWithdraw} required />
        <Field name="maxWithdraw" label="Maximum withdrawal (KSh)" type="number" min="10" defaultValue={s.maxWithdraw} required />
        <Field name="withdrawFee" label="Withdrawal fee (%)" type="number" min="0" max="50" defaultValue={s.withdrawFee} help="0 for no fee" required />
      </Panel>
      <Panel title="Fine-tune the odds" about="Editing these creates a custom level." save={save} done="Odds saved" values="odds">
        <Field name="rtp" label="Paid back to players (%)" type="number" min="30" max="97" value={rtp} onChange={(e) => setRtp(e.target.value)} help={`Your margin is ${100 - rtp}%`} required />
        <Field name="step" label="Multiplier gain per apple (%)" type="number" min="1" max="50" value={step} onChange={(e) => setStep(e.target.value)} help={`Half of rounds get past ${half} apples`} required />
        <Field name="firstRisk" label="Chance the first apple is poisoned (%)" type="number" min="0" max="30" value={risk} onChange={(e) => setRisk(e.target.value)} help={`A safe first apple pays ${(rtp / (100 - risk) || 0).toFixed(2)}×`} required />
      </Panel>
    </>
  );
}

export function DemoAccess({ d, save }) {
  const [grant, setGrant] = useState(false), [ask, setAsk] = useState(false);
  const on = !!d.settings.demoOn;
  const live = d.users.filter((u) => !u.admin && u.demoUntil > Date.now() && u.practice > 0).length;
  const turn = (value) => save('admin/settings', { demoOn: value }, value ? 'Demo switched on for new players' : 'Demo switched off for everyone');
  return (
    <>
      <section className="card settings">
        <div><h2>Demo</h2><p className="muted">{on ? 'New players start with demo money.' : 'No demo for anyone. You can still give one to players you pick.'}</p></div>
        <label className="switch"><input type="checkbox" role="switch" checked={on} onChange={(e) => (e.target.checked ? turn(1) : setAsk(true))} /> Offer the demo</label>
      </section>
      {on && (
        <Panel title="Demo for new players" about="Applied to each new account." save={save} done="Demo defaults saved" values="defaults">
          <Field name="demoAmount" label="Demo money (KSh)" type="number" min="1" defaultValue={d.settings.demoAmount} required />
          <Field name="demoDays" label="Days the demo lasts" type="number" min="1" max="365" defaultValue={d.settings.demoDays || 7} required />
        </Panel>
      )}
      <section className="card settings">
        <div><h2>Current players</h2><p className="muted">{live} of {d.users.filter((u) => !u.admin).length} players have a live demo. To give a demo or free stake to particular people, select them under Players.</p></div>
        <button className="btn primary" onClick={() => setGrant(true)}><Gift size={16} /> Give or end demo for everyone</button>
      </section>
      {grant && <GrantModal players={null} defaults={d.settings} save={save} onClose={() => setGrant(false)} />}
      {ask && (
        <Modal title="Switch off the demo" onClose={() => setAsk(false)}>
          <p className="muted">Every player loses their demo balance now, and new players get none. Real balances and free stakes are not changed.</p>
          <div className="row"><button className="btn lg" onClick={() => setAsk(false)}>Cancel</button><button className="btn lg danger" onClick={async () => { await turn(0); setAsk(false); }}>Switch off</button></div>
        </Modal>
      )}
    </>
  );
}

/** Change the dashboard password. Other signed-in dashboards are signed out. */
function Password() {
  const [busy, setBusy] = useState(false), toast = useToast();
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    const form = e.target;
    try { await api('admin/password', Object.fromEntries(new FormData(form))); toast('Password changed'); form.reset(); } catch (x) { toast(x.message, 'error'); }
    setBusy(false);
  };
  return (
    <form className="card settings" onSubmit={submit}>
      <div><h2>Admin password</h2><p className="muted">At least 12 characters. Do not reuse your game PIN.</p></div>
      <div className="fields">
        <Field name="current" label="Current password" type="password" autoComplete="current-password" required />
        <Field name="next" label="New password" type="password" autoComplete="new-password" minLength={12} required />
      </div>
      <Button busy={busy} className="btn primary">Change password</Button>
    </form>
  );
}

export function General({ d, save }) {
  return (
    <Panel title="Business" about="Shown to players at sign-in and in the app header." save={save} done="Name saved" values="name">
      <Field name="appName" label="App name" defaultValue={d.appName} minLength={2} maxLength={30} required />
    </Panel>
  );
}
