'use client';
import { useEffect } from 'react';
import { Trophy, Medal, Undo2 } from 'lucide-react';
import { kshShort } from './api';
import { Splash, COLORS } from './Result';
import { place } from './Tournaments';
import { play } from './sound';
import { Button, Modal } from './ui';

/** How a tournament ended, told once to everyone who entered. Nothing is shown about other players. */
export default function Announce({ result: r, busy, onClose }) {
  const me = r.me, won = me.prize > 0;
  useEffect(() => { if (won) play('cash'); }, [won]);
  const Icon = won ? Trophy : r.cancelled ? Undo2 : Medal;
  const title = r.cancelled ? 'Tournament cancelled' : won ? 'Congratulations!' : 'You did not win this time';
  return (
    <Modal title={r.name} onClose={onClose}>
      <div className={`announce ${won ? 'won' : ''}`} role="status">
        {won && <Splash count={70} colors={COLORS} spread={70} />}
        <span className="medal"><Icon size={38} /></span>
        <h3>{title}</h3>
        {won && <><p>You came <b>{place(me.rank)}</b> and won</p><p className="prize">{kshShort(me.prize)}</p><p className="muted">It is in your balance now.</p></>}
        {r.cancelled && <p>{me.fee ? `Your ${kshShort(me.fee)} entry fee is back in your balance.` : 'You paid nothing to enter, so there is nothing to return.'}</p>}
        {!won && !r.cancelled && <p>{me.disqualified ? 'Your entry was removed, so it did not count. Contact support if you think this is wrong.'
          : me.rank ? `You came ${place(me.rank)} with ${me.score} apple${me.score === 1 ? '' : 's'}. Better luck next time!` : 'You did not set a score. Play a run next time!'}</p>}
      </div>
      <Button busy={busy} className="btn primary lg" onClick={onClose}>{won ? 'Brilliant' : 'Got it'}</Button>
    </Modal>
  );
}
