'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Check, X } from 'lucide-react';
import { api, ksh } from '../api';

const FIELDS = [['rtp', 'Payout to players (%)', 'Your margin is 100 minus this. 30 keeps about 70%.'], ['step', 'Gain per food (%)', '1 to 2'],
  ['minStake', 'Minimum stake (KSh)'], ['maxStake', 'Maximum stake (KSh)'], ['minWithdraw', 'Minimum withdrawal (KSh)']];

export default function Admin() {
  const [d, setD] = useState(null), [msg, setMsg] = useState('');
  const run = (p) => p.then((x) => { setD(x); return true; }).catch((e) => { setMsg(e.message); return false; });
  useEffect(() => { run(api('admin')); }, []);
  if (!d) return <main className="auth"><p className="muted">{msg || 'Loading…'}</p><Link href="/">Back</Link></main>;
  const { rounds, staked, paid } = d.stats;
  return (
    <main className="admin">
      <header><Link className="icon" href="/" aria-label="Back"><ArrowLeft size={18} /></Link><b>Admin</b></header>
      <div className="stats">
        <div><small>Finished rounds</small><strong>{rounds}</strong></div>
        <div><small>Staked</small><strong>{ksh(staked)}</strong></div>
        <div><small>Paid out</small><strong>{ksh(paid)}</strong></div>
        <div className="big"><small>House margin</small><strong>{staked ? (((staked - paid) / staked) * 100).toFixed(1) : '0.0'}%</strong></div>
      </div>
      <form className="card" onSubmit={async (e) => { e.preventDefault(); setMsg(''); if (await run(api('admin/settings', Object.fromEntries(new FormData(e.target))))) setMsg('Saved. Applies to new rounds.'); }}>
        <h2>Game rules</h2>
        {FIELDS.map(([k, label, help]) => <label key={k}>{label}<input name={k} type="number" step={k === 'step' ? 0.1 : 1} defaultValue={d.settings[k]} required />{help && <span className="muted small">{help}</span>}</label>)}
        <button className="primary">Save rules</button>
        {msg && <p className="ok" role="status">{msg}</p>}
      </form>
      <div className="card">
        <h2>Withdrawals waiting</h2>
        <p className="muted small">Send the money from your M-Pesa account first, then mark it paid. Rejecting returns it to the wallet.</p>
        {!d.pending.length && <p className="muted small">Nothing waiting.</p>}
        {d.pending.map((w) => (
          <div className="line" key={w.id}><span>{w.name} · {w.phone}<br /><b>{ksh(w.amount)}</b></span>
            <span className="row"><button className="icon" aria-label="Mark paid" onClick={() => run(api('admin/withdrawal', { id: w.id, action: 'paid' }))}><Check size={18} /></button>
              <button className="icon" aria-label="Reject" onClick={() => run(api('admin/withdrawal', { id: w.id, action: 'rejected' }))}><X size={18} /></button></span></div>
        ))}
      </div>
    </main>
  );
}
