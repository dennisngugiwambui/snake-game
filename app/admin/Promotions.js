'use client';
import { useState } from 'react';
import { Megaphone, Pencil, Trash2 } from 'lucide-react';
import { when } from '../api';
import { AUDIENCES, DAY_NAMES, PROMO_GAP_MS, inAudience, onNow } from '../../lib/audience.mjs';
import Promo from '../Promo';
import { Button, Modal, Empty } from '../ui';
import { Table, SearchBox, match, Person } from './parts';

/** A moment as a date-and-time field wants it, in Kenyan time. */
const field = (ms) => new Date(ms + 3 * 3600e3).toISOString().slice(0, 16);
const picture = (p) => (p.hasImage ? `/api/promo-image?id=${p.id}` : '');
const reach = (p, users) => users.filter((u) => !u.admin && inAudience(p, u)).length;
const DOES = { play: 'Opens the game', deposit: 'Opens deposit', cups: 'Opens tournaments', none: 'No button' };
const HOURS = Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>);

const blank = () => ({ title: '', body: '', button: 'Play now', action: 'play', style: 'modal', audience: 'all', days: 7, ids: [], starts: field(Date.now()), ends: field(Date.now() + 7 * 864e5),
  fromHour: 0, toHour: 0, weekdays: '0123456', everyHours: 24, maxShows: 3, priority: 5 });

function Editor({ old, users, save, onClose }) {
  const [f, setF] = useState(() => (old ? { ...old, starts: field(old.starts), ends: field(old.ends) } : blank()));
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [q, setQ] = useState(''), [preview, setPreview] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const marked = new Set(f.ids), people = users.filter((u) => !u.admin && match(q, u));
  const src = f.image ?? (old ? picture(old) : '');
  const upload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 400 * 1024) { e.target.value = ''; return setError('The picture must be under 400 KB'); }
    const read = new FileReader();
    read.onload = () => { setError(''); setF((x) => ({ ...x, image: read.result })); };
    read.readAsDataURL(file);
  };
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    const failed = await save('admin/promotion', f, `${f.title} saved`);
    setBusy(false); if (failed) setError(failed); else onClose();
  };
  return (
    <Modal wide title={old ? 'Edit promotion' : 'New promotion'} subtitle="Times are Kenyan time." onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <div className="grid2">
          <label className="span2">Title<input value={f.title} onChange={set('title')} minLength={3} maxLength={80} required /></label>
          <label className="span2">Message<textarea rows={3} value={f.body} onChange={set('body')} maxLength={300} /></label>
          <label className="span2">Your design (PNG, JPEG or WebP, up to 400 KB)<input type="file" accept="image/png,image/jpeg,image/webp" onChange={upload} /></label>
          {src && <button type="button" className="btn sm span2" onClick={() => setF((x) => ({ ...x, image: '' }))}>Remove picture</button>}
          <label>Button does<select value={f.action} onChange={set('action')}>{Object.entries(DOES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>Button label<input value={f.button} onChange={set('button')} maxLength={30} disabled={f.action === 'none'} /></label>
          <label>Appears as<select value={f.style} onChange={set('style')}><option value="modal">Pop-up in the middle</option><option value="toast">Small card in the corner</option></select></label>
          <label>Priority (9 shows first)<input type="number" min="0" max="9" value={f.priority} onChange={set('priority')} required /></label>
          <label>Send to<select value={f.audience} onChange={set('audience')}>{Object.entries(AUDIENCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          {['new', 'away'].includes(f.audience) && <label>{f.audience === 'new' ? 'Joined in the last (days)' : 'Not played for (days)'}<input type="number" min="1" max="365" value={f.days} onChange={set('days')} required /></label>}
          <label>Starts<input type="datetime-local" value={f.starts} onChange={set('starts')} required /></label>
          <label>Ends<input type="datetime-local" value={f.ends} onChange={set('ends')} required /></label>
          <label>Daily from<select value={f.fromHour} onChange={set('fromHour')}>{HOURS}</select></label>
          <label>Daily until (same as from: all day)<select value={f.toHour} onChange={set('toHour')}>{HOURS}</select></label>
          <label>Times per player<input type="number" min="1" max="100" value={f.maxShows} onChange={set('maxShows')} required /></label>
          <label>Hours before showing again<input type="number" min="1" max="720" value={f.everyHours} onChange={set('everyHours')} required /></label>
        </div>
        <div className="chips" role="group" aria-label="Days">
          {DAY_NAMES.map((name, i) => { const on = f.weekdays.includes(String(i)); return <button type="button" key={name} aria-pressed={on} onClick={() => setF((x) => ({ ...x, weekdays: on ? x.weekdays.replace(String(i), '') : x.weekdays + i }))}>{name}</button>; })}
        </div>
        {f.audience === 'selected' && <>
          <SearchBox value={q} onChange={setQ} label="Search name or phone" />
          <Table key={q} rows={people} size={6} empty="No players match" select={{ ids: people.map((u) => u.id), picked: marked, set: (next) => setF((x) => ({ ...x, ids: [...next] })) }} columns={[{ head: 'Player', cell: (u) => <Person name={u.name} phone={u.phone} /> }]} />
        </>}
        <p className="note">Reaches {reach({ ...f, days: Number(f.days) }, users)} players now. Suspended players and those who turned offers off are never shown it, nobody sees it during a round, and no player gets two promotions within {PROMO_GAP_MS / 60000} minutes.</p>
        {error && <p className="inline-error" role="alert">{error}</p>}
        <div className="sheet-foot"><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="button" className="btn" disabled={!f.title} onClick={() => setPreview(true)}>Preview</button><Button busy={busy} className="btn primary"><Megaphone size={16} /> Save</Button></div>
      </form>
      {preview && <Promo promo={f} src={src} onAct={() => setPreview(false)} onClose={() => setPreview(false)} />}
    </Modal>
  );
}

const phase = (p) => (!p.on ? ['rejected', 'Off'] : p.ends < Date.now() ? ['rejected', 'Ended'] : p.starts > Date.now() ? ['pending', 'Scheduled'] : onNow(p) ? ['active', 'Showing now'] : ['pending', 'Waiting for its hours']);

export default function Promotions({ d, save }) {
  const [editing, setEditing] = useState(null), [removing, setRemoving] = useState(null);
  return (
    <>
      <section className="card">
        <div className="card-head"><div><h2>Promotions</h2><p className="muted">Your own adverts, shown to players inside the game. You choose who sees them and when.</p></div>
          <button className="btn primary" onClick={() => setEditing({})}><Megaphone size={16} /> New promotion</button></div>
        {!d.promotions.length && <Empty icon={Megaphone} title="No promotions yet" />}
      </section>
      {d.promotions.map((p) => {
        const [tag, label] = phase(p);
        return (
          <section className="card" key={p.id}>
            <div className="card-head">
              <div><h2>{p.title} <span className={`tag ${tag}`}>{label}</span></h2>
                <p className="muted">{AUDIENCES[p.audience]} · {when(p.starts)} to {when(p.ends)} · up to {p.maxShows} times, {p.everyHours} h apart</p>
                <p><b>{reach(p, d.users)}</b> targeted · <b>{p.players}</b> saw it · <b>{p.shows}</b> views · <b>{p.clicks}</b> pressed the button</p></div>
              <span className="row">
                <button className="btn sm" onClick={() => save('admin/promotion/toggle', { id: p.id, on: !p.on }, `${p.title} turned ${p.on ? 'off' : 'on'}`)}>{p.on ? 'Turn off' : 'Turn on'}</button>
                <button className="btn sm" onClick={() => setEditing(p)}><Pencil size={14} /> Edit</button>
                <button className="btn sm" onClick={() => setRemoving(p)}><Trash2 size={14} /> Delete</button>
              </span>
            </div>
          </section>
        );
      })}
      {editing && <Editor old={editing.id ? editing : null} users={d.users} save={save} onClose={() => setEditing(null)} />}
      {removing && <Modal title="Delete promotion" onClose={() => setRemoving(null)}>
        <p>“{removing.title}” and its view figures are removed for good.</p>
        <div className="row"><button className="btn lg" onClick={() => setRemoving(null)}>Back</button><button className="btn lg danger" onClick={async () => { if (!await save('admin/promotion/delete', { id: removing.id }, 'Promotion deleted')) setRemoving(null); }}>Delete</button></div>
      </Modal>}
    </>
  );
}
