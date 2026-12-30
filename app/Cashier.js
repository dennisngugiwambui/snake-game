'use client';
import { useEffect, useState } from 'react';
import { CheckCircle2, XCircle, Smartphone, Landmark, Building2 } from 'lucide-react';
import { api, ksh, kshShort } from './api';
import { Button, Modal, Spinner } from './ui';
import { feeOn } from '../lib/rules.mjs';

/** Deposit: choose, send the prompt, wait for the PIN, then say what happened. */
export function Deposit({ data, refresh, onClose, onPlay }) {
  const s = data.settings;
  const [amount, setAmount] = useState(Math.max(100, s.minDeposit)), [step, setStep] = useState('form'), [error, setError] = useState(''), [id, setId] = useState(null);
  const [picked, setPicked] = useState(null);
  const method = data.methods.find((m) => m.id === picked) ?? data.methods.find((m) => m.isDefault) ?? data.methods[0];
  const submit = async (e) => {
    e.preventDefault(); setError(''); setStep('sending');
    try {
      const d = await api('deposit', { amount, method: method?.id });
      setId(d.depositId); refresh(d);
      const t = d.transactions.find((x) => x.type === 'deposit' && x.id === d.depositId);
      setStep(t && t.status !== 'pending' ? 'done' : 'waiting');
    } catch (x) { setError(x.message); setStep('form'); }
  };
  useEffect(() => {
    if (step !== 'waiting') return;
    const stopAt = Date.now() + 120000;
    const timer = setInterval(async () => {
      if (Date.now() > stopAt) return setStep('slow');
      try {
        const d = await api('me'); refresh(d);
        const t = d.transactions.find((x) => x.type === 'deposit' && x.id === id);
        if (t && t.status !== 'pending') setStep(t.status === 'failed' ? 'failed' : 'done');
      } catch { /* keep waiting */ }
    }, 5000);
    return () => clearInterval(timer);
  }, [step, id, refresh]);

  return (
    <Modal title="Deposit" onClose={onClose}>
      {!method && <div className="state"><div className="state-icon"><Smartphone size={34} /></div><h3>Deposits are not open yet</h3>
        <p>M-Pesa payments are not available right now. Please try again later.</p></div>}
      {method && (step === 'form' || step === 'sending') && (
        <form className="stack" onSubmit={submit}>
          <label>Amount (KSh)<input className="big-input" type="number" inputMode="numeric" min={s.minDeposit} max={s.maxDeposit} value={amount} onChange={(e) => setAmount(Number(e.target.value))} required /></label>
          <div className="chips">{[50, 100, 250, 500, 1000, 2500].filter((v) => v >= s.minDeposit && v <= s.maxDeposit).map((v) => <button type="button" key={v} aria-pressed={amount === v} onClick={() => setAmount(v)}>{v.toLocaleString()}</button>)}</div>
          {data.methods.length > 1 && (
            <fieldset className="pay-methods"><legend>Pay with</legend>
              {data.methods.map((m) => { const Icon = { till: Smartphone, paybill: Building2, kcb: Landmark }[m.provider]; return (
                <label key={m.id} className={method.id === m.id ? 'on' : ''}>
                  <input type="radio" name="method" checked={method.id === m.id} onChange={() => setPicked(m.id)} />
                  <Icon size={18} /><span><b>{m.label}</b><small>{{ till: 'Till', paybill: 'Paybill', kcb: 'KCB' }[m.provider]} {m.number}</small></span>{m.isDefault && <em>Default</em>}
                </label>); })}
            </fieldset>
          )}
          {method.env === 'sandbox' && <p className="note">Sandbox method: only admins see it, and no real money is collected.</p>}
          <div className="summary">
            {data.methods.length === 1 && <div><span>Pay with</span><b>{method.label}</b></div>}
            <div><span>To M-Pesa number</span><b>{data.user.phone}</b></div>
            <div><span>You pay</span><b>{kshShort(amount * 100)}</b></div>
          </div>
          {error && <p className="inline-error" role="alert">{error}</p>}
          <Button busy={step === 'sending'} className="btn primary lg">Send M-Pesa prompt</Button>
        </form>
      )}
      {step === 'waiting' && <div className="state"><div className="state-icon pulse"><Smartphone size={34} /></div><h3>Check your phone</h3><p>Enter your M-Pesa PIN to approve {kshShort(amount * 100)}.</p><p className="muted row-center"><Spinner /> Waiting for confirmation</p></div>}
      {step === 'slow' && <div className="state"><h3>Still waiting</h3><p>If you entered your PIN, the money appears in your wallet once M-Pesa confirms it.</p><button className="btn lg" onClick={onClose}>Close</button></div>}
      {step === 'done' && <div className="state"><div className="state-icon ok"><CheckCircle2 size={36} /></div><h3>{kshShort(amount * 100)} added</h3><p>Balance: {ksh(data.user.balance)}</p><button className="btn primary lg" onClick={onPlay}>Start playing</button></div>}
      {step === 'failed' && <div className="state"><div className="state-icon bad"><XCircle size={36} /></div><h3>Payment not completed</h3><p>Check your M-Pesa messages before trying again.</p><button className="btn primary lg" onClick={() => setStep('form')}>Try again</button></div>}
    </Modal>
  );
}

export function Withdraw({ data, refresh, onClose }) {
  const s = data.settings;
  const [amount, setAmount] = useState(s.minWithdraw), [confirm, setConfirm] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(''), [done, setDone] = useState(false);
  const pending = data.transactions.some((t) => t.type === 'withdrawal' && t.status === 'pending');
  const cents = (amount || 0) * 100, fee = feeOn(cents, s.withdrawFee), free = data.user.balance - data.user.locked, all = Math.min(s.maxWithdraw, Math.floor(free / 100));
  const problem = amount < s.minWithdraw ? `The minimum withdrawal is ${kshShort(s.minWithdraw * 100)}.`
    : amount > s.maxWithdraw ? `The maximum withdrawal is ${kshShort(s.maxWithdraw * 100)}.`
    : cents > data.user.balance ? 'That is more than your balance.'
    : cents > free ? `${ksh(data.user.locked)} is referral bonus. Stake it before withdrawing.` : '';
  const send = async () => {
    setBusy(true); setError('');
    try { refresh(await api('withdraw', { amount })); setDone(true); } catch (x) { setError(x.message); setConfirm(false); }
    setBusy(false);
  };
  const breakdown = (
    <div className="summary">
      <div><span>Taken from your balance</span><b>{ksh(cents)}</b></div>
      {s.withdrawFee > 0 && <div><span>Transaction fee ({s.withdrawFee}%)</span><b>−{ksh(fee)}</b></div>}
      <div><span>You receive</span><b className="amount">{ksh(cents - fee)}</b></div>
    </div>
  );
  return (
    <Modal title="Withdraw" onClose={onClose}>
      {done ? <div className="state"><div className="state-icon ok"><CheckCircle2 size={36} /></div><h3>Request sent</h3><p>{ksh(cents - fee)} to {data.user.phone}, pending approval.</p><button className="btn primary lg" onClick={onClose}>Done</button></div>
        : pending ? <div className="state"><h3>One request at a time</h3><p>You have a withdrawal in progress. You can request another once it is complete.</p></div>
        : all < s.minWithdraw ? <div className="state"><h3>Not enough to withdraw yet</h3><p>You can withdraw {ksh(free)} of {ksh(data.user.balance)}. You can withdraw from {kshShort(s.minWithdraw * 100)}.</p><button className="btn lg" onClick={onClose}>Close</button></div>
        : confirm ? (
          <div className="stack">
            {breakdown}
            <p className="muted">Sent to {data.user.phone}. Balance after: {ksh(data.user.balance - cents)}.</p>
            <Button busy={busy} className="btn primary lg" onClick={send}>Request withdrawal</Button>
            <button className="btn ghost" onClick={() => setConfirm(false)}>Back</button>
          </div>
        ) : (
          <form className="stack" noValidate onSubmit={(e) => { e.preventDefault(); if (!problem) setConfirm(true); }}>
            <label>Amount (KSh)<input className="big-input" type="number" inputMode="numeric" value={amount || ''} onChange={(e) => setAmount(Math.floor(Number(e.target.value)))} /></label>
            <div className="chips"><button type="button" aria-pressed={amount === s.minWithdraw} onClick={() => setAmount(s.minWithdraw)}>Minimum {s.minWithdraw.toLocaleString()}</button><button type="button" aria-pressed={amount === all} onClick={() => setAmount(all)}>All {all.toLocaleString()}</button></div>
            <p className="muted">Available {ksh(free)}{data.user.locked > 0 && ` · ${ksh(data.user.locked)} referral bonus to stake first`}</p>
            {problem ? <p className="inline-error" role="alert">{problem}</p> : breakdown}
            {error && <p className="inline-error" role="alert">{error}</p>}
            <button className="btn primary lg" disabled={!!problem}>Review</button>
          </form>
        )}
    </Modal>
  );
}
