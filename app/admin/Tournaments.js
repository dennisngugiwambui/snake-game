'use client';
import { useState } from 'react';
import { Trophy, Link2, UserPlus, Ban } from 'lucide-react';
import { ksh, kshShort, when } from '../api';
import { Button, Modal, Empty, useToast } from '../ui';
import { Table, SearchBox, match, Person } from './parts';

/** A moment as a date-and-time field wants it, in Kenyan time. */
const field = (ms) => new Date(ms + 3 * 3600e3).toISOString().slice(0, 16);
const PHASE = { upcoming: ['pending', 'Not started'], live: ['active', 'Live'], ended: ['pending', 'Ended: check and pay'], paid: ['paid', 'Paid'], cancelled: ['rejected', 'Cancelled'] };

function NewTournament({ save, onClose }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    const f = Object.fromEntries(new FormData(e.target));
    const failed = await save('admin/tournament', f, `${f.name} created`);
    setBusy(false); if (failed) setError(failed); else onClose();
  };
  return (
    <Modal wide title="New tournament" subtitle="These details cannot be changed after you create it." onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <div className="grid2">
        <label className="span2">Name<input name="name" minLength={3} maxLength={60} required /></label>
        <label>Entry fee (KSh, 0 for free)<input name="fee" type="number" min="0" max="100000" defaultValue={200} required /></label>
        <label>Prize money (KSh)<input name="prize" type="number" min="1" max="10000000" defaultValue={5000} required /></label>
        <label>Prize shares in % (1st, 2nd, 3rd…)<input name="split" defaultValue="60,25,15" required /></label>
        <label>Runs per player (0 for no limit)<input name="tries" type="number" min="0" max="1000" defaultValue={5} required /></label>
        <label>Starts (Kenyan time)<input name="starts" type="datetime-local" defaultValue={field(Date.now())} required /></label>
        <label>Ends (Kenyan time)<input name="ends" type="datetime-local" defaultValue={field(Date.now() + 2 * 864e5)} required /></label>
        </div>
        <p className="note">The prize is what you promise, however many enter. If too few do, cancel it and every fee is returned.</p>
        {error && <p className="inline-error" role="alert">{error}</p>}
        <div className="sheet-foot"><button type="button" className="btn" onClick={onClose}>Cancel</button><Button busy={busy} className="btn primary"><Trophy size={16} /> Create tournament</Button></div>
      </form>
    </Modal>
  );
}

function Invite({ t, users, save, onClose }) {
  const [q, setQ] = useState(''), [marked, setMarked] = useState(() => new Set()), [busy, setBusy] = useState(false);
  const inside = new Set(t.entries.map((e) => e.id));
  const rows = users.filter((u) => !u.admin && !inside.has(u.id) && !u.blocked && match(q, u));
  const add = async () => {
    setBusy(true);
    const failed = await save('admin/tournament/invite', { tournament: t.id, ids: [...marked] }, `${marked.size} added to ${t.name}`);
    setBusy(false); if (!failed) onClose();
  };
  return (
    <Modal title={`Add players to ${t.name}`} onClose={onClose}>
      <p className="muted">Players you add here enter free. To have them pay, send them the invite link instead.</p>
      <SearchBox value={q} onChange={setQ} label="Search name or phone" />
      <Table key={q} rows={rows} size={6} empty="Nobody to add" select={{ ids: rows.map((u) => u.id), picked: marked, set: setMarked }} columns={[{ head: 'Player', cell: (u) => <Person name={u.name} phone={u.phone} /> }]} />
      <Button busy={busy} className="btn primary lg" disabled={!marked.size} onClick={add}><UserPlus size={18} /> Add {marked.size || ''} free</Button>
    </Modal>
  );
}

/** Paying and cancelling move money, so both say what will happen first. */
function Confirm({ t, action, save, onClose }) {
  const [busy, setBusy] = useState(false);
  const pay = action === 'pay';
  const winners = t.entries.filter((e) => pay && e.prize > 0);
  const total = pay ? winners.reduce((n, e) => n + e.prize, 0) : t.collected;
  const go = async () => {
    setBusy(true);
    const failed = await save(`admin/tournament/${action}`, { tournament: t.id }, pay ? `Prizes paid for ${t.name}` : `${t.name} cancelled and fees returned`);
    setBusy(false); if (!failed) onClose();
  };
  return (
    <Modal title={pay ? 'Pay the prizes' : 'Cancel tournament'} onClose={onClose}>
      {pay ? (winners.length ? <ul className="payees">{winners.map((e) => <li key={e.id}><span className="grow"><b>{e.rank}. {e.name}</b><small>{e.score} apple{e.score === 1 ? '' : 's'}{e.pace ? ` · one every ${e.pace.toFixed(1)}s` : ''}</small></span><b>{ksh(e.prize)}</b></li>)}</ul>
        : <p className="muted">Nobody scored, so nothing will be paid.</p>)
        : <p>Every entry fee goes back to the player who paid it.</p>}
      <p className="note">{ksh(total)} goes into players’ balances, which they can withdraw. {pay ? 'Everyone who entered is told the result' : 'Everyone who entered is told it was cancelled'}. This cannot be undone.</p>
      <div className="row"><button className="btn lg" onClick={onClose}>Back</button><Button busy={busy} className={`btn lg ${pay ? 'primary' : 'danger'}`} onClick={go}>{pay ? 'Pay prizes' : 'Cancel and refund'}</Button></div>
    </Modal>
  );
}

export default function Tournaments({ d, save }) {
  const [adding, setAdding] = useState(false), [invite, setInvite] = useState(null), [confirm, setConfirm] = useState(null), toast = useToast();
  const byId = (id) => d.tournaments.find((t) => t.id === id);
  const link = (t) => navigator.clipboard.writeText(`${location.origin}/?t=${t.id}`).then(() => toast('Invite link copied'));
  return (
    <>
      <section className="card">
        <div className="card-head"><div><h2>Tournaments</h2><p className="muted">Players pay to enter and compete on apples eaten. You pay the prizes after checking the final table.</p></div>
          <button className="btn primary" onClick={() => setAdding(true)}><Trophy size={16} /> New tournament</button></div>
        {!d.tournaments.length && <Empty icon={Trophy} title="No tournaments yet" />}
      </section>
      {d.tournaments.map((t) => {
        const [tag, label] = PHASE[t.phase], open = ['upcoming', 'live', 'ended'].includes(t.phase), entering = ['upcoming', 'live'].includes(t.phase);
        return (
          <section className="card" key={t.id}>
            <div className="card-head">
              <div><h2>{t.name} <span className={`tag ${tag}`}>{label}</span></h2>
                <p className="muted">{when(t.starts)} to {when(t.ends)} · entry {kshShort(t.fee)} · prize {kshShort(t.prize)} ({t.split}%) · {t.tries || 'unlimited'} runs</p>
                <p><b>{t.entries.length}</b> entered · <b>{ksh(t.collected)}</b> collected</p></div>
              {open && <span className="row">
                {entering && <button className="btn sm" onClick={() => link(t)}><Link2 size={15} /> Copy link</button>}
                {entering && <button className="btn sm" onClick={() => setInvite(t.id)}><UserPlus size={15} /> Add players</button>}
                {t.phase === 'ended' && <button className="btn primary sm" onClick={() => setConfirm([t.id, 'pay'])}>Pay prizes</button>}
                <button className="btn sm" onClick={() => setConfirm([t.id, 'cancel'])}>Cancel</button>
              </span>}
            </div>
            <Table rows={t.entries} empty="Nobody has entered yet" columns={[
              { head: 'Rank', cell: (e) => (e.disqualified ? <span className="tag rejected">removed</span> : e.rank ?? '—') },
              { head: 'Player', cell: (e) => <Person name={e.name} phone={e.phone} /> },
              { head: 'Paid', num: true, cell: (e) => ksh(e.fee) },
              { head: 'Best', num: true, cell: (e) => e.score },
              { head: 'Runs', num: true, cell: (e) => e.runs },
              // A script would eat at a steady, very fast pace.
              { head: 'Sec / apple', num: true, cell: (e) => (e.pace ? <span className={e.pace < 0.7 && e.score >= 10 ? 'red' : ''}>{e.pace.toFixed(1)}</span> : '—') },
              { head: t.phase === 'paid' ? 'Won' : 'Would win', num: true, cell: (e) => (e.prize ? <b>{ksh(e.prize)}</b> : '—') },
              ...(open ? [{ head: 'Actions', cell: (e) => <button className="btn sm" onClick={() => save('admin/tournament/disqualify', { tournament: t.id, id: e.id, on: !e.disqualified }, `${e.name} ${e.disqualified ? 'restored' : 'removed'}`)}><Ban size={14} /> {e.disqualified ? 'Restore' : 'Remove'}</button> }] : []),
            ]} />
          </section>
        );
      })}
      {adding && <NewTournament save={save} onClose={() => setAdding(false)} />}
      {invite && <Invite t={byId(invite)} users={d.users} save={save} onClose={() => setInvite(null)} />}
      {confirm && <Confirm t={byId(confirm[0])} action={confirm[1]} save={save} onClose={() => setConfirm(null)} />}
    </>
  );
}
