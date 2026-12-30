'use client';
import { useState } from 'react';
import { Trophy, Share2, Play, Plus } from 'lucide-react';
import { ksh, kshShort, when } from './api';
import { Button, Empty, Modal, useToast } from './ui';

const PHASE = { upcoming: ['pending', 'Starts soon'], live: ['active', 'Live'], ended: ['pending', 'Results being checked'], paid: ['paid', 'Prizes paid'], cancelled: ['rejected', 'Cancelled'] };
export const place = (n) => `${n}${['th', 'st', 'nd', 'rd'][(n % 100) - (n % 10) === 10 ? 0 : n % 10] ?? 'th'}`;
/** Where the player stands, in a sentence. */
export const standing = (t) => {
  const me = t.me;
  if (!me) return '';
  if (me.disqualified) return 'You have been removed from this tournament';
  if (t.phase === 'paid') return me.winning ? `Congratulations! You came ${place(me.rank)} and won ${kshShort(me.winning)}` : `You did not win this time${me.rank ? ` · you came ${place(me.rank)}` : ''}`;
  if (!me.rank) return 'No score yet. Play a run to join the table';
  const money = me.winning ? ` · ${kshShort(me.winning)} if it ends now` : '';
  return `You are ${place(me.rank)}${money}`;
};

function Card({ t, data, busy, onJoin, onPlay, onDeposit, open }) {
  const toast = useToast(), me = t.me;
  const [tag, label] = PHASE[t.phase];
  const runsLeft = t.tries && me ? t.tries - me.runs : null;
  const short = !me && data.user.balance < t.fee;
  const share = () => {
    const url = `${location.origin}/?t=${t.id}`;
    (navigator.share ? navigator.share({ title: t.name, url }) : navigator.clipboard.writeText(url).then(() => toast('Invite link copied'))).catch(() => {});
  };
  return (
    <article className="card cup">
      <header><h2>{t.name}</h2><span className={`tag ${tag}`}>{label}</span></header>
      <div className="cup-money">
        <div><small>Prize</small><b className="gold">{kshShort(t.prize)}</b></div>
        <div><small>Entry</small><b>{t.fee ? kshShort(t.fee) : 'Free'}</b></div>
        <div><small>Your position</small><b>{me?.rank ? place(me.rank) : '—'}</b></div>
      </div>
      <p className="muted">{t.phase === 'upcoming' ? `Starts ${when(t.starts)}` : `${t.phase === 'live' ? 'Ends' : 'Ended'} ${when(t.ends)}`} · {t.prizes.map((c, i) => `${place(i + 1)} ${kshShort(c)}`).join(' · ')}</p>
      {me && <p className="standing"><Trophy size={16} /> {standing(t)}</p>}
      {me && !me.disqualified && <p className="muted">Your best: {me.score} apples · {me.runs} run{me.runs === 1 ? '' : 's'} played{t.tries ? `, ${Math.max(0, runsLeft)} left` : ''}</p>}
      {!me && ['upcoming', 'live'].includes(t.phase) && (short
        ? <button className="btn primary lg" onClick={onDeposit}><Plus size={18} /> Deposit to enter · {kshShort(t.fee)}</button>
        : <Button busy={busy === 'join'} className="btn primary lg" disabled={data.user.blocked} onClick={() => onJoin(t)}>Enter{t.fee ? ` · ${kshShort(t.fee)}` : ' free'}</Button>)}
      {me && !me.disqualified && t.phase === 'live' && (runsLeft === null || runsLeft > 0) && (
        <Button busy={busy === 'start'} className="btn primary lg" onClick={() => onPlay(t)}><Play size={18} fill="currentColor" /> Play a run</Button>
      )}
      {['upcoming', 'live'].includes(t.phase) && <button className="btn sm" onClick={share}><Share2 size={15} /> Invite a friend</button>}
    </article>
  );
}

export default function Tournaments({ data, busy, focus, onJoin, onPlay, onDeposit }) {
  const [asking, setAsking] = useState(null);
  const enter = (t) => (t.fee ? setAsking(t) : onJoin(t));
  // The tournament from an invite link comes first.
  const list = [...data.tournaments].sort((a, b) => (b.id === focus) - (a.id === focus));
  return (
    <section className="page">
      <h1>Tournaments</h1>
      <p className="muted">Eat as many apples as you can in one run. No apple is poisoned. Your best run is your score; a tie goes to whoever got there first.</p>
      {!list.length && <div className="card"><Empty icon={Trophy} title="No tournaments yet">New ones show up here.</Empty></div>}
      {list.map((t) => <Card key={t.id} t={t} data={data} busy={busy} open={t.id === focus || !!t.me} onJoin={enter} onPlay={onPlay} onDeposit={onDeposit} />)}
      {asking && (
        <Modal title={`Enter ${asking.name}`} onClose={() => setAsking(null)}>
          <p>{kshShort(asking.fee)} will be taken from your balance of {ksh(data.user.balance)}. It is returned only if the tournament is cancelled.</p>
          <Button busy={busy === 'join'} className="btn primary lg" onClick={async () => { await onJoin(asking); setAsking(null); }}>Pay {kshShort(asking.fee)} and enter</Button>
        </Modal>
      )}
    </section>
  );
}
