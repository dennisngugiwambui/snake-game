'use client';
import { useState } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { api, ksh } from '../api';
import { Button, Modal, Empty, useToast } from '../ui';

/** One place for admin writes: update the data, then say what happened. Returns the error text, or ''. */
export function useSave(setData) {
  const toast = useToast();
  return async (route, body, done, got) => {
    try { const r = await api(route, body); setData(r); got?.(r); toast(done); return ''; } catch (e) { toast(e.message, 'error'); return e.message; }
  };
}

export function Table({ rows, columns, empty, onRow, select, size = 10 }) {
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(rows.length / size)), at = Math.min(page, pages - 1);
  if (!rows.length) return <Empty title={empty} />;
  return (
    <>
      <div className="scroll"><table className="cards">
        <thead><tr>{select && <th className="pick"><input type="checkbox" aria-label="Select all" disabled={!select.ids.length} checked={select.ids.length > 0 && select.ids.every((id) => select.picked.has(id))} onChange={(e) => select.set(new Set(e.target.checked ? select.ids : []))} /></th>}{columns.map((c) => <th key={c.head} className={c.num ? 'num' : ''}>{c.head}</th>)}</tr></thead>
        <tbody>{rows.slice(at * size, (at + 1) * size).map((r) => (
          <tr key={r.id} className={onRow ? 'clickable' : ''} tabIndex={onRow ? 0 : undefined} onClick={onRow && (() => onRow(r))} onKeyDown={onRow && ((e) => e.key === 'Enter' && onRow(r))}>
            {select && <td className="pick" data-label="Select" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>{select.ids.includes(r.id) && <input type="checkbox" aria-label={`Select ${r.name}`} checked={select.picked.has(r.id)} onChange={(e) => { const next = new Set(select.picked); e.target.checked ? next.add(r.id) : next.delete(r.id); select.set(next); }} />}</td>}
            {columns.map((c) => <td key={c.head} data-label={c.head} className={c.num ? 'num' : ''}>{c.cell(r)}</td>)}
          </tr>))}</tbody>
      </table></div>
      {pages > 1 && <div className="pager"><span className="muted">{at * size + 1} to {Math.min(rows.length, (at + 1) * size)} of {rows.length}</span>
        <button className="icon-btn" aria-label="Previous page" disabled={!at} onClick={() => setPage(at - 1)}><ChevronLeft size={16} /></button>
        <button className="icon-btn" aria-label="Next page" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}><ChevronRight size={16} /></button></div>}
    </>
  );
}

export const SearchBox = ({ value, onChange, label }) => <span className="search"><Search size={16} /><input placeholder={label} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} /></span>;
export const match = (q, r) => { const n = q.trim().toLowerCase().replace(/^0/, ''); return !n || r.name.toLowerCase().includes(n) || r.phone.includes(n); };
export const Person = ({ name, phone, children }) => <span className="person"><span className="avatar">{name[0]}</span><span><b>{name}</b>{children}<small>{phone}</small></span></span>;

const COPY = {
  paid: { title: 'Authorise payment', button: 'Authorise', done: 'marked as paid' },
  rejected: { title: 'Reject withdrawal', button: 'Reject', done: 'rejected and refunded' },
  comment: { title: 'Send a comment', button: 'Send comment', done: 'sent your comment' },
};
const QUICK = { paid: ['Sent. Thank you for playing.'], rejected: ['The M-Pesa number could not receive this.', 'Please contact support about this request.'], comment: ['We will pay this today.', 'Please confirm your M-Pesa number.'] };

/** Approving, rejecting or commenting always goes through a dialog that lists who is affected. */
export function PayoutModal({ request, save, onClose }) {
  const { items, action } = request, many = items.length > 1, total = items.reduce((n, w) => n + w.amount, 0), c = COPY[action];
  const net = items.reduce((n, w) => n + w.amount - w.fee, 0); // what actually leaves M-Pesa after the house fee
  const [note, setNote] = useState(''), [refs, setRefs] = useState({}), [sent, setSent] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const who = many ? `${items.length} requests` : items[0].name;
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    const failed = await save('admin/withdrawal', { ids: items.map((w) => w.id), action, note, refs }, action === 'comment' ? `Comment sent to ${who}` : `${who}: ${ksh(action === 'paid' ? net : total)} ${c.done}`);
    if (failed) { setError(failed); setBusy(false); } else { request.after?.(); onClose(); }
  };
  return (
    <Modal title={many ? `${c.title} (${items.length})` : c.title} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <ul className="payees">
          {items.map((w) => (
            <li key={w.id}><span className="grow"><b>{w.name}</b><small>{w.phone}</small></span><span className="pay-amount"><b>{ksh(action === 'paid' ? w.amount - w.fee : w.amount)}</b>{action === 'paid' && w.fee > 0 && <small>{ksh(w.amount)} less {ksh(w.fee)} fee</small>}</span>
              {action === 'paid' && <input aria-label={`M-Pesa code for ${w.name}`} placeholder="M-Pesa code (optional)" autoComplete="off" value={refs[w.id] ?? ''} onChange={(e) => setRefs({ ...refs, [w.id]: e.target.value })} />}
            </li>))}
        </ul>
        {many && <div className="summary"><div><span>{action === 'paid' ? 'Total to send' : 'Total'}</span><b className="amount">{ksh(action === 'paid' ? net : total)}</b></div></div>}
        {action === 'rejected' && <p className="muted">The money goes back to {many ? 'each player’s' : 'the player’s'} wallet.</p>}
        <label>{action === 'comment' ? 'Comment' : 'Comment (optional)'}<textarea rows={3} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} required={action === 'comment'} placeholder={`${many ? 'Everyone selected' : items[0].name} will see this`} /></label>
        <div className="chips">{QUICK[action].map((t) => <button type="button" key={t} aria-pressed={note === t} onClick={() => setNote(t)}>{t}</button>)}</div>
        {action === 'paid' && <label className="check"><input type="checkbox" checked={sent} onChange={(e) => setSent(e.target.checked)} required /> I have sent {ksh(net)} from M-Pesa. This cannot be undone.</label>}
        {error && <p className="inline-error" role="alert">{error}</p>}
        <div className="sheet-foot"><button type="button" className="btn" onClick={onClose}>Cancel</button><Button busy={busy} className={`btn ${action === 'rejected' ? 'danger' : 'primary'}`}>{c.button}</Button></div>
      </form>
    </Modal>
  );
}
