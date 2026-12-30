'use client';
import { useState } from 'react';
import { Gift } from 'lucide-react';
import { kshShort, day } from '../api';
import { demoLive } from './PlayerDrawer';
import { GrantModal } from './Players';
import { Table, SearchBox, match, Person } from './parts';

const hasReward = (u) => demoLive(u) || !!u.free;
const None = () => <span className="muted">None</span>;

/** Demo money and free stakes go only to the players picked here. Nobody gets either by signing up. */
export default function Rewards({ d, save }) {
  const [q, setQ] = useState(''), [marked, setMarked] = useState(() => new Set()), [grant, setGrant] = useState(null);
  const rows = d.users.filter((u) => !u.admin && match(q, u));
  const active = d.users.filter(hasReward);
  const person = { head: 'Player', cell: (u) => <Person name={u.name} phone={u.phone} /> };
  const demo = { head: 'Demo money', cell: (u) => (demoLive(u) ? <span><b className="gold">{kshShort(u.practice)}</b><small> until {day(u.demoUntil)}</small></span> : <None />) };
  const free = { head: 'Free stake', cell: (u) => (u.free ? <span><b>{u.free.rounds} × {kshShort(u.free.stake)}</b><small> until {day(u.free.until)}</small></span> : <None />) };
  const remove = (u, route, body, what) => <button className="btn sm" onClick={(e) => { e.stopPropagation(); save(route, { ids: [u.id], ...body }, `${what} removed for ${u.name}`); }}>Remove {what.toLowerCase()}</button>;
  const toggle = (u) => setMarked((m) => { const next = new Set(m); next.delete(u.id) || next.add(u.id); return next; });
  return (
    <>
      <section className="card">
        <div className="card-head"><div><h2>Give a reward</h2><p className="muted">To issue a free bet: tick one or more players below, press “Give demo or free stake”, then choose “Free stake”.</p></div></div>
        <div className="toolbar"><SearchBox value={q} onChange={setQ} label="Search name or phone" /></div>
        {marked.size > 0 && (
          <div className="bulkbar">
            <span><b>{marked.size}</b> selected</span>
            <button className="btn primary sm" onClick={() => setGrant(d.users.filter((u) => marked.has(u.id)))}><Gift size={15} /> Give demo or free stake</button>
            <button className="btn sm" onClick={() => setMarked(new Set())}>Clear</button>
          </div>
        )}
        <Table key={q} rows={rows} empty="No players match" onRow={toggle} select={{ ids: rows.map((u) => u.id), picked: marked, set: setMarked }} columns={[person, demo, free]} />
      </section>
      <section className="card">
        <div className="card-head"><div><h2>Active rewards</h2><p className="muted">{active.length} player{active.length === 1 ? ' has' : 's have'} a reward now.</p></div></div>
        <Table rows={active} empty="Nobody has a reward yet" columns={[person, demo, free,
          { head: 'Actions', cell: (u) => <span className="row">{demoLive(u) && remove(u, 'admin/demo', { amount: 0 }, 'Demo')}{u.free && remove(u, 'admin/free', { rounds: 0 }, 'Free stake')}</span> }]} />
      </section>
      {grant && <GrantModal players={grant} save={save} onClose={() => { setGrant(null); setMarked(new Set()); }} />}
    </>
  );
}
