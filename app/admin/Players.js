'use client';
import { useState } from 'react';
import PlayerDrawer, { demoLive } from './PlayerDrawer';
import { Gift, Download, UserPlus, Copy, ListFilter, ArrowUpDown } from 'lucide-react';
import { Filter, Results } from './Filter';
import { ksh, kshShort, day } from '../api';
import { Button, Modal, Tag, useToast } from '../ui';
import { Table, SearchBox, match, Person } from './parts';

const FILTERS = { all: ['All players', () => true], demo: ['On demo', demoLive], ended: ['Demo ended', (u) => !demoLive(u)], paying: ['Have deposited', (u) => u.deposited > 0],
  pending: ['Awaiting withdrawal', (u) => u.pending > 0], suspended: ['Suspended', (u) => u.blocked] };
const SORTS = { newest: ['Newest first', (u) => u.id], deposited: ['Most deposited', (u) => u.deposited], staked: ['Most staked', (u) => u.staked], balance: ['Highest balance', (u) => u.balance] };
const isoDay = (offset) => new Date(Date.now() + offset * 864e5 + 3 * 3600e3).toISOString().slice(0, 10);

export function DemoState({ u }) {
  const free = u.free && <small>{u.free.rounds} free × {kshShort(u.free.stake)}</small>;
  return demoLive(u) ? <span><b className="gold">{kshShort(u.practice)}</b><small>until {day(u.demoUntil)}</small>{free}</span> : <span className="muted">{u.invested ? 'Real money' : 'No demo'}{free}</span>;
}

/** Give demo money or free stakes until a date, to the players picked, or demo money to everyone. */
export function GrantModal({ players, defaults, save, onClose }) {
  const [kind, setKind] = useState('demo'), [amount, setAmount] = useState(defaults.demoAmount || 50), [until, setUntil] = useState(isoDay(defaults.demoDays || 7));
  const [stake, setStake] = useState(20), [rounds, setRounds] = useState(3), [busy, setBusy] = useState(false);
  const free = kind === 'free';
  const who = !players ? 'every player' : players.length === 1 ? players[0].name : `${players.length} players`;
  const send = async (body, done) => {
    setBusy(true);
    const failed = await save(free ? 'admin/free' : 'admin/demo', players ? { ids: players.map((p) => p.id), ...body } : { all: true, ...body }, done);
    setBusy(false); if (!failed) onClose();
  };
  const submit = (e) => {
    e.preventDefault();
    if (free) send({ stake, rounds, until }, `${who}: ${rounds} free round${rounds === 1 ? '' : 's'} of ${kshShort(stake * 100)}`);
    else send({ amount, until }, `${who}: ${kshShort(amount * 100)} demo money until ${day(Date.parse(until))}`);
  };
  const chips = (values, value, set) => <div className="chips">{values.map((v) => <button type="button" key={v} aria-pressed={value === v} onClick={() => set(v)}>{v.toLocaleString()}</button>)}</div>;
  return (
    <Modal title={players ? `Give ${who} a reward` : 'Demo access for everyone'} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        {players && <div className="seg" role="group" aria-label="What to give">{[['demo', 'Demo money'], ['free', 'Free stake']].map(([k, l]) => <button type="button" key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{l}</button>)}</div>}
        {free ? <>
          <label>Stake per free round (KSh)<input type="number" min="10" max="10000" value={stake} onChange={(e) => setStake(Number(e.target.value))} required /></label>
          {chips([10, 20, 50, 100], stake, setStake)}
          <label>Number of free rounds<input type="number" min="1" max="100" value={rounds} onChange={(e) => setRounds(Number(e.target.value))} required /></label>
          {chips([1, 3, 5, 10], rounds, setRounds)}
        </> : <>
          <label>Demo money (KSh)<input type="number" min="1" max="1000000" value={amount} onChange={(e) => setAmount(Number(e.target.value))} required /></label>
          {chips([50, 100, 500, 1000], amount, setAmount)}
        </>}
        <label>Last day<input type="date" min={isoDay(0)} value={until} onChange={(e) => setUntil(e.target.value)} required /></label>
        <div className="chips">{[[1, 'Tomorrow'], [3, '3 days'], [7, '1 week'], [30, '30 days']].map(([n, l]) => <button type="button" key={n} aria-pressed={until === isoDay(n)} onClick={() => setUntil(isoDay(n))}>{l}</button>)}</div>
        <p className="note">{free ? `The player pays nothing. Winnings above the stake are real money they can withdraw, so this costs you when they win. It replaces any free rounds they have.`
          : players ? 'This replaces their demo balance, including for players who already use real money. Demo money cannot be withdrawn.'
          : 'This replaces the demo balance of every player who has not used real money yet. Others are not changed.'}</p>
        <Button busy={busy} className="btn primary lg"><Gift size={18} /> {free ? 'Give free stake' : 'Give demo'}</Button>
        <button type="button" className="btn ghost" onClick={() => send(free ? { rounds: 0 } : { amount: 0 }, `${free ? 'Free stake' : 'Demo'} removed for ${who}`)}>{free ? 'Remove free rounds' : 'End demo now'}</button>
      </form>
    </Modal>
  );
}

/** Sign a player up from the dashboard. Their PIN is shown here once, to pass on to them. */
function AddPlayer({ save, onClose }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [made, setMade] = useState(null), toast = useToast();
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    const f = Object.fromEntries(new FormData(e.target));
    const failed = await save('admin/player/create', { name: f.name, phone: f.phone, adult: f.adult === 'on' }, `${f.name} added`, (r) => setMade({ ...f, pin: r.pin }));
    if (failed) setError(failed);
    setBusy(false);
  };
  return (
    <Modal title="Add player" onClose={onClose}>
      {made ? (
        <div className="stack">
          <p className="muted">Give {made.name} this PIN privately. It is not shown again. They sign in with {made.phone}.</p>
          <div className="pin-box"><strong>{made.pin}</strong><button className="icon-btn" aria-label="Copy PIN" onClick={() => navigator.clipboard.writeText(made.pin).then(() => toast('PIN copied'))}><Copy size={16} /></button></div>
          <button className="btn primary lg" onClick={onClose}>Done</button>
        </div>
      ) : (
        <form className="stack" onSubmit={submit}>
          <label>Full name<input name="name" minLength={2} maxLength={40} required /></label>
          <label>M-Pesa number<input name="phone" inputMode="tel" placeholder="07XX XXX XXX" required /></label>
          <label className="check"><input type="checkbox" name="adult" required /> This person is 18 or older and asked for an account</label>
          {error && <p className="inline-error" role="alert">{error}</p>}
          <Button busy={busy} className="btn primary lg"><UserPlus size={18} /> Create account</Button>
        </form>
      )}
    </Modal>
  );
}

/** Spreadsheet programs run cells that start with = + - @, and names are typed by the public. */
const cell = (v) => `"${String(v).replace(/^([=+\-@\t\r])/, "'$1").replace(/"/g, '""')}"`;
function download(rows) {
  const lines = [['Name', 'Phone', 'Deposited', 'Staked', 'Won', 'Balance', 'Withdrawn'], ...rows.map((u) => [u.name, u.phone, u.deposited / 100, u.staked / 100, u.won / 100, u.balance / 100, u.withdrawn / 100])];
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([lines.map((l) => l.map(cell).join(',')).join('\n')], { type: 'text/csv' }));
  a.download = 'players.csv'; a.click(); URL.revokeObjectURL(a.href);
}

export default function Players({ d, save, search }) {
  const [q, setQ] = useState(search), [filter, setFilter] = useState('all'), [sort, setSort] = useState('newest'), [open, setOpen] = useState(null), [grant, setGrant] = useState(undefined), [adding, setAdding] = useState(false), [marked, setMarked] = useState(() => new Set());
  const rows = d.users.filter((u) => FILTERS[filter][1](u) && match(q, u)).sort((a, b) => SORTS[sort][1](b) - SORTS[sort][1](a));
  const found = d.users.filter((u) => match(q, u));
  const narrowed = q.trim() !== '' || filter !== 'all';
  const current = open && d.users.find((u) => u.id === open.id);
  return (
    <section className="card">
      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} label="Search name or phone" />
        <Filter label="Show" icon={ListFilter} value={filter} onChange={setFilter} options={Object.entries(FILTERS).map(([k, [l, test]]) => [k, l, found.filter(test).length])} />
        <Filter label="Sort" icon={ArrowUpDown} value={sort} onChange={setSort} options={Object.entries(SORTS).map(([k, [l]]) => [k, l])} />
        <button className="btn" onClick={() => download(rows)}><Download size={16} /> Export</button>
        <button className="btn" onClick={() => setGrant(null)}><Gift size={16} /> Demo for all</button>
        <button className="btn primary" onClick={() => setAdding(true)}><UserPlus size={16} /> Add player</button>
      </div>
      <Results active={narrowed} onClear={() => { setQ(''); setFilter('all'); }}>{rows.length} of {d.users.length} account{d.users.length === 1 ? '' : 's'}</Results>
      {marked.size > 0 && (
        <div className="bulkbar">
          <span><b>{marked.size}</b> selected</span>
          <button className="btn primary sm" onClick={() => setGrant(d.users.filter((u) => marked.has(u.id)))}><Gift size={15} /> Give demo or free stake</button>
          <button className="btn sm" onClick={() => setMarked(new Set())}>Clear</button>
        </div>
      )}
      <Table key={`${filter}-${sort}-${q}`} rows={rows} empty="No players match" onRow={setOpen} select={{ ids: rows.map((u) => u.id), picked: marked, set: setMarked }} columns={[
        { head: 'Player', cell: (u) => <Person name={u.name} phone={u.phone}>{!!u.admin && <Tag status="admin" />}{!!u.blocked && <Tag status="suspended" />}{u.pending > 0 && <Tag status="pending" />}</Person> },
        { head: 'Demo', cell: (u) => <DemoState u={u} /> },
        { head: 'Deposited', num: true, cell: (u) => ksh(u.deposited) },
        { head: 'Staked', num: true, cell: (u) => ksh(u.staked) },
        { head: 'Won', num: true, cell: (u) => ksh(u.won) },
        { head: 'Balance', num: true, cell: (u) => <b>{ksh(u.balance)}</b> },
      ]} />
      {current && grant === undefined && <PlayerDrawer u={current} house={d.settings} save={save} grant={(u) => setGrant([u])} onClose={() => setOpen(null)} />}
      {adding && <AddPlayer save={save} onClose={() => setAdding(false)} />}
      {grant !== undefined && <GrantModal players={grant} defaults={d.settings} save={save} onClose={() => { setGrant(undefined); setMarked(new Set()); }} />}
    </section>
  );
}
