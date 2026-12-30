'use client';
import { Skull, Trophy, Apple, Hourglass } from 'lucide-react';
import { MAX_FOODS } from '../lib/fair.mjs';
import { ksh } from './api';

export const COLORS = ['#4ade80', '#facc15', '#60a5fa', '#f472b6', '#fb923c'];
const HEADLINES = { poisoned: 'Poisoned!', bitten: 'You bit yourself!', abandoned: 'Round not finished' };

/** The multiplier a round had reached: what was paid, or what was riding on it when it was lost. */
export const reached = (r) => (r.status === 'cashed'
  ? (r.paid + (r.free ? r.stake : 0)) / r.stake // a free round is paid without its stake
  : r.foods ? r.rtp + r.step * (r.foods - 1) : 0);
export const times = (r) => `${reached(r).toFixed(2)}×`;

/** Pieces thrown outwards from the middle. Positions come from the index, so a re-render does not move them. */
export const Splash = ({ count, colors, spread }) => (
  <div className="splash" aria-hidden="true">
    {Array.from({ length: count }, (_, i) => {
      const angle = i * 2.39996, far = spread * (0.45 + ((i * 29) % 55) / 100);
      return <i key={i} style={{ '--x': `${Math.cos(angle) * far}cqw`, '--y': `${Math.sin(angle) * far}cqw`, '--turn': `${(i * 97) % 720}deg`,
        animationDelay: `${(i % 6) * 35}ms`, background: colors[i % colors.length] }} />;
    })}
  </div>
);

/** How a finished round went, shown over the board. `amount` is the winnings, already animated by the caller. */
export default function Result({ round: r, amount, note, children }) {
  // A tournament run has no money of its own: show the score and where it puts the player.
  if (r.tournament) return (
    <div className="outcome good" role="status">
      <div className="rays" aria-hidden="true" /><Splash count={36} colors={COLORS} spread={56} />
      <p className="kicker"><Trophy size={18} /> Run over</p>
      <strong className="final">{r.foods}</strong>
      <p>apple{r.foods === 1 ? '' : 's'} this run</p>
      {note && <p className="reveal">{note}</p>}
      {children}
    </div>
  );
  const won = r.status === 'cashed';
  const profit = r.free ? r.paid : r.paid - r.stake;
  const big = won && reached(r) >= 2;
  const Icon = won ? Trophy : r.status === 'abandoned' ? Hourglass : Skull;
  const poison = r.poisonAt > MAX_FOODS ? 'No poison this round' : r.poisonAt ? `Poison was on apple #${r.poisonAt}` : '';
  return (
    <div className={`outcome ${won ? 'good' : 'bad'} ${big ? 'big' : ''}`} role="status">
      {won ? <><div className="rays" aria-hidden="true" /><Splash count={big ? 80 : 46} colors={COLORS} spread={62} /></>
        : <Splash count={26} colors={['#fb6b7f', '#a78bfa', '#7c3aed']} spread={46} />}
      <p className="kicker"><Icon size={18} /> {won ? (big ? 'Big win!' : 'You won!') : HEADLINES[r.status] ?? 'Round lost'}</p>
      <strong className="final">{times(r)}</strong>
      {won ? <p className="amount">{amount}</p> : null}
      <dl className="facts">
        {won
          ? <><div><dt>{r.free ? 'Free stake' : 'Stake'}</dt><dd>{ksh(r.stake)}</dd></div><div><dt>Profit</dt><dd className={profit > 0 ? 'up' : ''}>{profit < 0 ? '−' : '+'}{ksh(Math.abs(profit))}</dd></div></>
          : <><div><dt>{r.free ? 'Free stake used' : 'Lost'}</dt><dd className="down">{ksh(r.stake)}</dd></div>{r.foods > 0 && <div><dt>Was riding</dt><dd>{ksh(r.value)}</dd></div>}</>}
        <div><dt>Apples</dt><dd><Apple size={13} /> {r.foods}</dd></div>
      </dl>
      {(poison || r.practice) && <p className="reveal">{[r.practice && 'Demo round', poison].filter(Boolean).join(' · ')}</p>}
      {children}
    </div>
  );
}
