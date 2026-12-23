'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Play, HandCoins, Wallet, Plus, ArrowUpRight, LogOut, ShieldCheck, Skull, Trophy, Settings, Utensils } from 'lucide-react';
import { api, ksh } from './api';
import Board from './Board';

function Auth({ done }) {
  const [join, setJoin] = useState(true), [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault(); setError('');
    const f = Object.fromEntries(new FormData(e.target));
    try { await api(join ? 'register' : 'login', { ...f, adult: f.adult === 'on' }); done(); } catch (x) { setError(x.message); }
  };
  return (
    <main className="auth">
      <form className="card" onSubmit={submit}>
        <div className="logo">🐍</div>
        <h1>Snake Stake</h1>
        <p className="muted">Eat, grow, and cash out before the poison.</p>
        {join && <label>Full name<input name="name" autoComplete="name" required /></label>}
        <label>M-Pesa number<input name="phone" inputMode="tel" autoComplete="tel" placeholder="07XX XXX XXX" required /></label>
        <label>6-digit PIN<input name="pin" type="password" inputMode="numeric" pattern="\d{6}" maxLength={6} autoComplete={join ? 'new-password' : 'current-password'} required /></label>
        {join && <label className="check"><input type="checkbox" name="adult" required /> I am 18 or older and I know I can lose my stake</label>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary">{join ? 'Create account' : 'Sign in'}</button>
        <button type="button" className="link" onClick={() => { setJoin(!join); setError(''); }}>{join ? 'I already have an account' : 'Create an account'}</button>
      </form>
    </main>
  );
}

export default function Home() {
  const [data, setData] = useState(null), [out, setOut] = useState(false), [error, setError] = useState(''), [note, setNote] = useState('');
  const [stake, setStake] = useState(10), [amount, setAmount] = useState(100), [last, setLast] = useState(null);

  const load = useCallback(() => api('me').then((d) => { setData(d); setOut(false); }).catch((e) => (e.status === 401 ? setOut(true) : setError(e.message))), []);
  useEffect(() => { load(); }, [load]);

  const act = async (route, body) => {
    setError(''); setNote('');
    try {
      const d = await api(route, body);
      setData(d); if (d.ended) setLast(d.ended); if (d.message) setNote(d.message);
      return d;
    } catch (e) { setError(e.message); load(); return null; }
  };

  if (out) return <Auth done={load} />;
  if (!data) return <main className="auth"><p className="muted">{error || 'Loading…'}</p></main>;
  const { user, settings: s, round } = data;
  const bet = round?.stake ?? stake * 100;
  const perFood = bet * ((round ? round.step * 100 : s.step) / 100);
  const firstRisk = Math.round((1 - (round ? round.rtp : s.rtp / 100) / (1 + (round ? round.step : s.step / 100))) * 100);

  return (
    <main className="shell">
      <header>
        <b>🐍 Snake Stake</b>
        {data.demo && <span className="chip warn">Demo money</span>}
        <span className="spacer" />
        <span className="chip"><Wallet size={16} /> {ksh(user.balance)}</span>
        {user.admin && <Link className="icon" href="/admin" aria-label="Admin"><Settings size={18} /></Link>}
        <button className="icon" aria-label="Sign out" onClick={async () => { await api('logout', {}); setData(null); setOut(true); }}><LogOut size={18} /></button>
      </header>

      <section className="play">
        <div className="stats">
          <div><small><Utensils size={13} /> Eaten</small><strong>{round?.foods ?? 0}</strong></div>
          <div className="big"><small>Cash-out value</small><strong>{ksh(round?.foods ? round.value : 0)}</strong></div>
          <div><small>Per food</small><strong>+{(perFood / 100).toFixed(2)}</strong></div>
        </div>
        {!round && last && (
          <div className={`result ${last.status}`} role="status">
            {last.status === 'cashed' ? <Trophy /> : <Skull />}
            <span>{last.status === 'cashed' ? `You cashed out ${ksh(last.paid)}` : `Poisoned on food ${last.poisonAt}. You lost ${ksh(last.stake)}`}</span>
          </div>
        )}
        <Board playing={!!round} foods={round?.foods ?? 0} onEat={async (n) => { const d = await act('eat', { n }); return !!d && !d.ended; }} />
        {round ? (
          <button className="primary cash" disabled={!round.foods} onClick={() => act('cashout', {})}><HandCoins /> Cash out {round.foods ? ksh(round.value) : ''}</button>
        ) : (
          <div className="stake">
            <div className="quick">{[10, 20, 50, 100, 200].filter((v) => v >= s.minStake && v <= s.maxStake).map((v) => <button key={v} className={v === stake ? 'on' : ''} onClick={() => setStake(v)}>{v}</button>)}</div>
            <input type="number" aria-label="Stake in shillings" min={s.minStake} max={s.maxStake} value={stake} onChange={(e) => setStake(Number(e.target.value))} />
            <button className="primary" onClick={() => { setLast(null); act('start', { stake }); }}><Play /> Play KSh {stake}</button>
          </div>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <p className="muted small"><ShieldCheck size={14} /> Pays back {round ? Math.round(round.rtp * 100) : s.rtp}% on average. The first food is poisoned about {firstRisk}% of the time, and you lose the stake if you have not cashed out.</p>
        {round && <p className="muted small mono">Round #{round.id} seal: {round.hash}</p>}
      </section>

      <aside>
        <div className="card">
          <h2><Wallet size={18} /> Wallet</h2>
          <strong className="balance">{ksh(user.balance)}</strong>
          <input type="number" aria-label="Amount in shillings" min="10" value={amount} onChange={(e) => setAmount(Number(e.target.value))} />
          <div className="row">
            <button className="primary" onClick={() => act('deposit', { amount })}><Plus size={18} /> Deposit</button>
            <button className="ghost" onClick={() => act('withdraw', { amount })}><ArrowUpRight size={18} /> Withdraw</button>
          </div>
          <p className="muted small">Minimum withdrawal KSh {s.minWithdraw}. One request at a time.</p>
          {note && <p className="ok" role="status">{note}</p>}
          {data.withdrawals.map((w) => <div className="line" key={w.id}><span>Withdrawal {ksh(w.amount)}</span><span className="chip">{w.status}</span></div>)}
        </div>
        <div className="card">
          <h2><ShieldCheck size={18} /> Recent rounds</h2>
          {!data.history.length && <p className="muted small">No rounds yet.</p>}
          {data.history.map((r) => (
            <details key={r.id}>
              <summary><span>{r.status === 'cashed' ? <Trophy size={15} /> : <Skull size={15} />} #{r.id} · {r.foods} eaten</span><b className={r.status}>{r.status === 'cashed' ? '+' : '−'}{ksh(r.status === 'cashed' ? r.paid : r.stake)}</b></summary>
              <p className="mono small muted">Poison was food {r.poisonAt > 200 ? 'none' : r.poisonAt}<br />Server seed {r.seed}<br />Seal (SHA-256 of seed) {r.hash}<br />Client seed {r.clientSeed}</p>
            </details>
          ))}
        </div>
      </aside>
    </main>
  );
}
