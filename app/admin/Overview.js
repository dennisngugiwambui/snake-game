'use client';
import { ArrowDownLeft, ArrowUpRight, TrendingUp, Clock, Users, Gift, AlertCircle, CheckCircle2, Wallet, Coins } from 'lucide-react';
import { ksh, kshShort, when } from '../api';
import { Empty, Tag } from '../ui';
import { Person } from './parts';
import { demoLive } from './PlayerDrawer';
import Chart from './Chart';

/** The shape of the last 14 days; the card's own number carries the value. */
function Spark({ values, color }) {
  const max = Math.max(...values, 1), min = Math.min(...values, 0), span = max - min || 1;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 100},${28 - ((v - min) / span) * 24}`).join(' ');
  return <svg className="spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><polygon points={`0,30 ${pts} 100,30`} fill={color} opacity=".12" /><polyline points={pts} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" /></svg>;
}

export default function Overview({ d, go, pay }) {
  const sum = (k) => d.users.reduce((n, u) => n + u[k], 0);
  const players = d.users.filter((u) => !u.admin);
  const pending = d.withdrawals.filter((w) => w.status === 'pending');
  const { staked, paid, rounds } = d.stats;
  const rewarded = players.filter((u) => demoLive(u) || u.free).length;
  const today = d.series.at(-1);
  const heroes = [
    ['Deposits', ksh(sum('deposited')), `${kshShort(today.deposits)} today`, ArrowDownLeft, 'blue', d.series.map((x) => x.deposits), '#3987e5'],
    ['House profit', ksh(staked - paid), staked ? `${(((staked - paid) / staked) * 100).toFixed(1)}% margin` : 'No real stakes yet', TrendingUp, 'green', d.series.map((x) => x.staked - x.paid), '#199e70'],
    ['Stakes', ksh(staked), `${rounds} real ${rounds === 1 ? 'round' : 'rounds'}`, Coins, 'orange', d.series.map((x) => x.staked), '#d95926'],
  ];
  const facts = [['Pending withdrawals', ksh(sum('pending')), Clock], ['Owed to players', ksh(sum('balance')), Wallet], ['Paid to players', ksh(paid), ArrowUpRight], ['Fees earned', ksh(d.stats.fees), Coins], ['Players', players.length, Users], ['With a reward', `${rewarded} of ${players.length}`, Gift]];
  const activity = [
    ...d.deposits.map((x) => ({ key: `d${x.id}`, at: x.created, name: x.name, text: `deposited ${ksh(x.amount)}`, status: x.status })),
    ...d.withdrawals.map((x) => ({ key: `w${x.id}`, at: x.created, name: x.name, text: `asked to withdraw ${ksh(x.amount)}`, status: x.status })),
    ...players.filter((u) => u.created).map((u) => ({ key: `u${u.id}`, at: u.created, name: u.name, text: 'joined' })),
  ].sort((a, b) => b.at - a.at).slice(0, 7);
  return (
    <>
      {d.paymentMode === 'live' ? <div className="callout ok"><CheckCircle2 size={20} /><div><b>Taking live payments</b><p>Deposit prompts charge real money.</p></div></div>
        : <div className={`callout ${d.paymentMode === 'unavailable' ? 'bad' : 'warn'}`}><AlertCircle size={20} />
          <div><b>{{ off: d.methods.length ? 'Payments are switched off' : 'No payment method yet', sandbox: 'Payments are in sandbox mode', unavailable: 'Deposits are switched off' }[d.paymentMode]}</b>
            <p>{{ off: d.methods.length ? 'Your payment method is saved but off, so no M-Pesa prompts are sent.' : 'Players cannot deposit. Add your live till or paybill so M-Pesa prompts can be sent.', sandbox: 'Only admins can send sandbox prompts. Players cannot deposit until a live method is on.', unavailable: 'No payment method is switched on, so nobody can deposit.' }[d.paymentMode]}</p></div>
          <button className="btn sm" onClick={() => go('methods')}>Payment methods</button></div>}
      <div className="heroes">{heroes.map(([label, value, sub, Icon, tone, values, color]) => (
        <div key={label} className="kpi"><div className="kpi-head"><span className={`kpi-icon ${tone}`}><Icon size={17} /></span><small>{label}</small></div><strong>{value}</strong><span className="muted">{sub}</span><Spark values={values} color={color} /></div>))}</div>
      <div className="facts">{facts.map(([label, value, Icon]) => <div key={label}><Icon size={16} /><span><small>{label}</small><b>{value}</b></span></div>)}</div>
      <div className="two-col">
        <Chart data={d.series} />
        <section className="card">
          <div className="card-head"><h2>Waiting for you</h2>{pending.length > 0 && <button className="btn sm ghost" onClick={() => go('payments')}>View all</button>}</div>
          {!pending.length && <Empty icon={CheckCircle2} title="All caught up">New withdrawal requests appear here.</Empty>}
          <ul className="list">{pending.slice(0, 5).map((w) => <li key={w.id}><span className="grow"><Person name={w.name} phone={when(w.created)} /></span><span className="end"><b>{ksh(w.amount - w.fee)}</b><button className="btn primary sm" onClick={() => pay({ items: [w], action: 'paid' })}>Authorise</button></span></li>)}</ul>
        </section>
      </div>
      <section className="card">
        <h2>Recent activity</h2>
        {!activity.length && <Empty title="Nothing yet">Deposits, withdrawals and sign-ups show here.</Empty>}
        <ul className="list">{activity.map((a) => <li key={a.key}><span className="avatar">{a.name[0]}</span><span className="grow"><span><b>{a.name}</b> {a.text}</span><small>{when(a.at)}</small></span>{a.status && <Tag status={a.status} />}</li>)}</ul>
      </section>
    </>
  );
}
