'use client';
import { useState } from 'react';
import { MessageSquare, ListFilter, CalendarDays, Smartphone } from 'lucide-react';
import { Filter, Results } from './Filter';
import { ksh, when } from '../api';
import { Tag } from '../ui';
import { Table, SearchBox, match, Person } from './parts';

const OLD = 'Old test deposit';
const PERIODS = [['all', 'Any time', 0], ['today', 'Today', 1], ['week', 'Last 7 days', 7], ['month', 'Last 30 days', 30]];
/** Start of the period, counting whole days in Nairobi (UTC+3). */
function since(period) {
  const days = PERIODS.find(([k]) => k === period)[2], offset = 3 * 3600e3;
  return days ? Math.floor((Date.now() + offset) / 864e5 - days + 1) * 864e5 - offset : 0;
}
const STATUS = { demo: 'Test' };
const title = (s) => STATUS[s] ?? s[0].toUpperCase() + s.slice(1);

export default function Payments({ d, pay }) {
  const [kind, setKind] = useState('withdrawals'), [status, setStatus] = useState('all'), [q, setQ] = useState('');
  const [period, setPeriod] = useState('all'), [method, setMethod] = useState('all');
  const [picked, setPicked] = useState(new Set());
  const source = kind === 'withdrawals' ? d.withdrawals : d.deposits;
  // Each filter's counts reflect the other filters, so a count is what picking that option would show.
  const tests = {
    q: (r) => match(q, r),
    status: (r) => status === 'all' || r.status === status,
    period: (r) => r.created >= since(period),
    method: (r) => kind !== 'deposits' || method === 'all' || (r.method || OLD) === method,
  };
  const except = (skip) => source.filter((r) => Object.entries(tests).every(([k, t]) => k === skip || t(r)));
  const rows = except();
  const narrowed = q.trim() !== '' || status !== 'all' || period !== 'all' || method !== 'all';
  const clear = () => { setQ(''); setStatus('all'); setPeriod('all'); setMethod('all'); };
  const waiting = kind === 'withdrawals' ? rows.filter((r) => r.status === 'pending') : [];
  const chosen = waiting.filter((r) => picked.has(r.id)); // only what is still waiting and visible
  const decide = (items, action) => pay({ items, action, after: () => setPicked(new Set()) });
  const statuses = ['all', ...new Set(source.map((r) => r.status))];
  const columns = [
    { head: 'Player', cell: (r) => <Person name={r.name} phone={r.phone} /> },
    { head: 'Date', cell: (r) => when(r.created) },
    { head: 'Amount', num: true, cell: (r) => <span><b>{ksh(r.amount)}</b>{r.fee > 0 && <small className="muted block">send {ksh(r.amount - r.fee)} · fee {ksh(r.fee)}</small>}</span> },
    { head: 'Status', cell: (r) => <Tag status={r.status} /> },
    ...(kind === 'deposits' ? [{ head: 'Paid with', cell: (r) => r.method || <span className="muted">{OLD}</span> }] : []),
    ...(kind === 'withdrawals' ? [
      { head: 'Reference and comment', cell: (r) => r.ref || r.note ? <span>{r.ref && <b className="mono">{r.ref}</b>}<small className="wrap">{r.note}</small></span> : <span className="muted">—</span> },
      { head: 'Action', num: true, cell: (r) => r.status === 'pending'
        ? <span className="actions"><button className="btn primary sm" onClick={() => decide([r], 'paid')}>Authorise</button><button className="btn sm" onClick={() => decide([r], 'rejected')}>Reject</button><button className="icon-btn sm" aria-label={`Comment to ${r.name}`} onClick={() => decide([r], 'comment')}><MessageSquare size={15} /></button></span>
        : <span className="muted">{r.resolved ? when(r.resolved) : 'Done'}</span> },
    ] : []),
  ];
  return (
    <section className="card">
      <div className="toolbar">
        <div className="seg">{[['withdrawals', 'Withdrawals'], ['deposits', 'Deposits']].map(([k, l]) => <button key={k} aria-pressed={kind === k} onClick={() => { setKind(k); setStatus('all'); setMethod('all'); }}>{l}</button>)}</div>
        <SearchBox value={q} onChange={setQ} label="Search name or phone" />
        <Filter label="Status" icon={ListFilter} value={status} onChange={setStatus} options={statuses.map((s) => [s, s === 'all' ? 'Any status' : title(s), except('status').filter((r) => s === 'all' || r.status === s).length])} />
        <Filter label="Date" icon={CalendarDays} value={period} onChange={setPeriod} options={PERIODS.map(([k, l]) => [k, l, except('period').filter((r) => r.created >= since(k)).length])} />
        {kind === 'deposits' && <Filter label="Paid with" icon={Smartphone} value={method} onChange={setMethod}
          options={['all', ...new Set(source.map((r) => r.method || OLD))].map((m) => [m, m === 'all' ? 'Any method' : m, except('method').filter((r) => m === 'all' || (r.method || OLD) === m).length])} />}
      </div>
      {chosen.length > 0 && (
        <div className="bulkbar" role="region" aria-label="Selected requests">
          <span><b>{chosen.length} selected</b> · {ksh(chosen.reduce((n, r) => n + r.amount - r.fee, 0))} to send</span>
          <button className="btn primary sm" onClick={() => decide(chosen, 'paid')}>Authorise selected</button>
          <button className="btn danger sm" onClick={() => decide(chosen, 'rejected')}>Reject selected</button>
          <button className="btn sm" onClick={() => decide(chosen, 'comment')}><MessageSquare size={14} /> Comment</button>
          <button className="btn link" onClick={() => setPicked(new Set())}>Clear</button>
        </div>
      )}
      <Results active={narrowed} onClear={clear}>{rows.length} {rows.length === 1 ? kind.slice(0, -1) : kind} · {ksh(rows.reduce((n, r) => n + r.amount, 0))}</Results>
      <Table key={[kind, status, period, method, q].join()} select={kind === 'withdrawals' ? { ids: waiting.map((r) => r.id), picked, set: setPicked } : null} rows={rows} columns={columns} empty={`No ${kind} to show`} />
    </section>
  );
}
