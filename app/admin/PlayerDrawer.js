'use client';
import { useEffect, useState } from 'react';
import { Gift, Ban, RotateCcw, KeyRound, LogOut, Copy, Plus, Minus } from 'lucide-react';
import { api, ksh, kshShort, when, day } from '../api';
import { Button, Modal, Spinner, Tag, Empty, useToast } from '../ui';
import { Person } from './parts';

export const demoLive = (u) => u.demoUntil > Date.now() && u.practice > 0;

function Confirm({ title, children, action, label, onClose }) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={title} onClose={onClose}>
      <p className="muted">{children}</p>
      <div className="row"><button className="btn lg" onClick={onClose}>Cancel</button><Button busy={busy} className="btn lg danger" onClick={async () => { setBusy(true); await action(); onClose(); }}>{label}</Button></div>
    </Modal>
  );
}

function Manage({ u, house, save, grant }) {
  const [ask, setAsk] = useState(''), [pin, setPin] = useState(''), [direction, setDirection] = useState(1), toast = useToast();
  const submit = (route, done, extra) => async (e) => {
    e.preventDefault();
    const form = e.target, body = Object.fromEntries(new FormData(form));
    if (!(await save(route, { id: u.id, ...(extra ? extra(body) : body) }, done)) && extra) form.reset();
  };
  return (
    <>
      <form className="panel" onSubmit={submit('admin/player/edit', `${u.name} updated`)}>
        <h3>Details and stake limits</h3>
        <label>Full name<input name="name" defaultValue={u.name} required /></label>
        <div className="row">
          <label>Minimum stake<input name="minStake" type="number" min="10" defaultValue={u.minStake ?? ''} placeholder={`House: ${house.minStake}`} /></label>
          <label>Maximum stake<input name="maxStake" type="number" min="10" defaultValue={u.maxStake ?? ''} placeholder={`House: ${house.maxStake}`} /></label>
        </div>
        <p className="hint">Leave a limit empty to use the house limit.</p>
        <button className="btn primary">Save player</button>
      </form>

      {!u.admin && (
      <form className="panel" onSubmit={submit('admin/player/adjust', 'Wallet updated', (b) => ({ amount: direction * Number(b.amount), reason: b.reason }))}>
        <h3>Adjust real wallet</h3>
        <div className="seg" role="group" aria-label="Direction">{[[1, 'Add money', Plus], [-1, 'Take money', Minus]].map(([v, l, Icon]) => <button type="button" key={l} aria-pressed={direction === v} onClick={() => setDirection(v)}><span className="row-center"><Icon size={14} /> {l}</span></button>)}</div>
        <label>Amount (KSh)<input name="amount" type="number" min="1" required /></label>
        <label>Reason, shown to the player<input name="reason" minLength={3} maxLength={120} required /></label>
        <button className="btn">{direction > 0 ? 'Add to wallet' : 'Take from wallet'}</button>
      </form>
      )}

      <div className="panel">
        <h3>Access</h3>
        <button className="btn" onClick={() => grant(u)}><Gift size={16} /> Demo or free stake</button>
        {!u.admin && <>
          <button className="btn" onClick={() => setAsk('pin')}><KeyRound size={16} /> Reset PIN</button>
          <button className="btn" onClick={() => setAsk('out')}><LogOut size={16} /> Sign out everywhere</button>
          <button className={`btn ${u.blocked ? '' : 'danger'}`} onClick={() => setAsk('block')}>{u.blocked ? <><RotateCcw size={16} /> Reactivate account</> : <><Ban size={16} /> Suspend account</>}</button>
        </>}
        {pin && <div className="pin-box"><div><small>New PIN for {u.name}. It is shown once.</small><strong>{pin}</strong></div><button className="icon-btn" aria-label="Copy PIN" onClick={() => navigator.clipboard.writeText(pin).then(() => toast('PIN copied'))}><Copy size={16} /></button></div>}
      </div>

      {ask === 'pin' && <Confirm title="Reset PIN" label="Reset PIN" onClose={() => setAsk('')} action={async () => { try { const r = await api('admin/pin', { id: u.id }); setPin(r.pin); toast('PIN reset'); } catch (e) { toast(e.message, 'error'); } }}>{u.name}&apos;s current PIN stops working and they are signed out.</Confirm>}
      {ask === 'out' && <Confirm title="Sign out everywhere" label="Sign out" onClose={() => setAsk('')} action={() => save('admin/player/signout', { id: u.id }, `${u.name} signed out`)}>{u.name} has to sign in again on every device.</Confirm>}
      {ask === 'block' && <Confirm title={u.blocked ? 'Reactivate account' : 'Suspend account'} label={u.blocked ? 'Reactivate' : 'Suspend'} onClose={() => setAsk('')} action={() => save('admin/suspend', { id: u.id, blocked: !u.blocked }, u.blocked ? `${u.name} reactivated` : `${u.name} suspended`)}>{u.blocked ? 'They can play and deposit again.' : 'They cannot play or deposit. They can still withdraw.'}</Confirm>}
    </>
  );
}

export default function PlayerDrawer({ u, house, save, grant, onClose }) {
  const [tab, setTab] = useState('overview'), [d, setD] = useState(null), [error, setError] = useState('');
  useEffect(() => { api('admin/player', { id: u.id }).then(setD).catch((e) => setError(e.message)); }, [u.id, u.balance]);
  return (
    <Modal side title="Player profile" onClose={onClose}>
      <Person name={u.name} phone={u.phone}>{!!u.blocked && <Tag status="suspended" />}{!!u.admin && <Tag status="admin" />}</Person>
      <div className="seg" role="group" aria-label="Section">{[['overview', 'Overview'], ['manage', 'Manage'], ['history', 'History']].map(([k, l]) => <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'overview' && <>
        <div className="mini-stats"><div><small>Real balance</small><strong>{ksh(u.balance)}</strong></div><div><small>Demo</small><strong className="gold">{demoLive(u) ? kshShort(u.practice) : 'Ended'}</strong>{demoLive(u) && <span>until {day(u.demoUntil)}</span>}</div></div>
        <div className="summary">
          <div><span>Deposited</span><b>{ksh(u.deposited)}</b></div><div><span>Staked</span><b>{ksh(u.staked)}</b></div><div><span>Won</span><b>{ksh(u.won)}</b></div><div><span>Withdrawn</span><b>{ksh(u.withdrawn)}</b></div>
          <div><span>Free stake</span><b>{u.free ? `${u.free.rounds} × ${kshShort(u.free.stake)} until ${day(u.free.until)}` : 'None'}</b></div>
          <div><span>Stake limits</span><b>{u.minStake ?? house.minStake} to {u.maxStake ?? house.maxStake}</b></div><div><span>Joined</span><b>{u.created ? day(u.created) : '—'}</b></div><div><span>Last played</span><b>{when(u.lastPlayed)}</b></div>
        </div>
      </>}
      {tab === 'manage' && <Manage u={u} house={house} save={save} grant={grant} />}
      {tab === 'history' && <>
        {error && <p className="inline-error">{error}</p>}
        {!d && !error && <div className="row-center muted"><Spinner /> Loading history</div>}
        {d && <>
          <h3 className="sub">Rounds</h3>
          {!d.rounds.length && <Empty title="No rounds yet" />}
          <ul className="list">{d.rounds.slice(0, 20).map((r) => <li key={r.id}><span className="grow"><b>#{r.id} · {r.foods} apples{r.demo ? ' · demo' : r.free ? ' · free stake' : ''}</b><small>{when(r.created)}</small></span>
            <b className={r.status === 'cashed' ? 'green' : r.status === 'active' ? 'muted' : 'red'}>{r.status === 'cashed' ? `+${ksh(r.paid)}` : r.status === 'active' ? 'in play' : r.free ? ksh(0) : `−${ksh(r.stake)}`}</b></li>)}</ul>
          <h3 className="sub">Deposits and adjustments</h3>
          {!d.deposits.length && !d.adjustments.length && <Empty title="Nothing yet" />}
          <ul className="list">{d.deposits.map((x) => <li key={`d${x.id}`}><span className="grow"><b>{ksh(x.amount)}</b><small>Deposit · {when(x.created)}</small></span><Tag status={x.status} /></li>)}
            {d.adjustments.map((x) => <li key={`a${x.id}`}><span className="grow"><b className={x.amount < 0 ? 'red' : 'green'}>{x.amount < 0 ? '−' : '+'}{ksh(Math.abs(x.amount))}</b><small>{x.reason} · {when(x.created)}</small></span><span className="tag">adjustment</span></li>)}</ul>
        </>}
      </>}
    </Modal>
  );
}
