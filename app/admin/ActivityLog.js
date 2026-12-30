'use client';
import { useState } from 'react';
import { ListFilter } from 'lucide-react';
import { when, kshShort, day } from '../api';
import { Filter, Results } from './Filter';
import { Table, SearchBox } from './parts';

const KINDS = { all: ['Everything', () => true], signin: ['Sign-ins', (a) => a.action.includes('sign')], money: ['Money', (a) => /withdrawal|adjust|demo|free/.test(a.action)],
  players: ['Players', (a) => /^(player|pin|suspend)/.test(a.action)], setup: ['Setup', (a) => /^(method|settings|password|admin access)/.test(a.action)] };
const NAMES = { withdrawal: 'Withdrawal decision', 'player/adjust': 'Wallet adjusted', 'player/create': 'Player added', 'player/edit': 'Player edited', 'player/signout': 'Player signed out', pin: 'PIN reset', suspend: 'Suspension changed',
  demo: 'Demo money changed', free: 'Free stake changed', settings: 'Settings changed', method: 'Payment method saved', 'method/default': 'Default method changed', 'method/delete': 'Payment method removed', 'method/secrets': 'Payment keys viewed', 'method/test': 'Payment keys tested' };
const name = (a) => NAMES[a] ?? a[0].toUpperCase() + a.slice(1);

const LABELS = { appName: 'Business name', rtp: 'Paid back %', step: 'Gain per apple %', firstRisk: 'First apple poisoned %', minStake: 'Minimum stake', maxStake: 'Maximum stake',
  minDeposit: 'Minimum deposit', maxDeposit: 'Maximum deposit', minWithdraw: 'Minimum withdrawal', maxWithdraw: 'Maximum withdrawal', withdrawFee: 'Withdrawal fee %', label: 'Method', provider: 'Type', env: 'Mode',
  name: 'Name', phone: 'Number', reason: 'Reason', note: 'Comment', prize: 'Prize', fee: 'Entry fee', tries: 'Runs', starts: 'Starts', ends: 'Ends', split: 'Prize shares' };
/** The saved request, said in words. Anything unreadable (such as a cut-off entry) is shown as it was saved. */
function describe({ action, detail }, users) {
  let b;
  try { b = JSON.parse(detail); } catch { return detail; }
  const who = (ids) => ids.map((id) => users.get(Number(id)) ?? `player #${id}`).join(', ');
  const people = b.ids && action !== 'withdrawal' ? who(b.ids) : b.id && /^(player|pin|suspend)/.test(action) ? who([b.id]) : '';
  if (action === 'free') return `${people}: ${b.rounds ? `${b.rounds} free round(s) of ${kshShort(b.stake * 100)} until ${day(Date.parse(b.until))}` : 'free stake removed'}`;
  if (action === 'demo') return `${people}: ${b.amount ? `${kshShort(b.amount * 100)} demo money until ${day(Date.parse(b.until))}` : 'demo money removed'}`;
  if (action === 'player/adjust') return `${people}: ${b.amount > 0 ? 'added' : 'took'} ${kshShort(Math.abs(b.amount) * 100)}. ${b.reason}`;
  if (action === 'suspend') return `${people}: ${b.blocked ? 'suspended' : 'reactivated'}`;
  if (action === 'withdrawal') return `${{ paid: 'Paid', rejected: 'Rejected', comment: 'Commented on' }[b.action] ?? b.action} ${b.ids?.length ?? 0} request(s)${b.note ? `: ${b.note}` : ''}`;
  const rest = Object.entries(b).filter(([k]) => LABELS[k]).map(([k, v]) => `${LABELS[k]}: ${v}`);
  return [people, ...rest].filter(Boolean).join(' · ');
}
const place = (ip) => (ip === '::1' || ip === '127.0.0.1' ? 'This computer' : ip);

export default function ActivityLog({ d }) {
  const users = new Map(d.users.map((u) => [u.id, u.name]));
  const said = (a) => (a.detail && a.detail !== '{}' ? describe(a, users) : '');
  const [kind, setKind] = useState('all'), [q, setQ] = useState('');
  const found = d.audit.filter((a) => `${name(a.action)} ${said(a)} ${a.name} ${a.ip}`.toLowerCase().includes(q.trim().toLowerCase()));
  const rows = found.filter(KINDS[kind][1]);
  return (
    <section className="card">
      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} label="Search the log" />
        <Filter label="Show" icon={ListFilter} value={kind} onChange={setKind} options={Object.entries(KINDS).map(([k, [l, test]]) => [k, l, found.filter(test).length])} />
      </div>
      <Results active={kind !== 'all' || q.trim() !== ''} onClear={() => { setKind('all'); setQ(''); }}>{rows.length} {rows.length === 1 ? 'entry' : 'entries'} · the latest 300 are shown</Results>
      <Table key={kind + q} rows={rows} size={20} empty="Nothing recorded" columns={[
        { head: 'When', cell: (a) => when(a.created) },
        { head: 'Action', cell: (a) => <b>{name(a.action)}</b> },
        { head: 'Details', cell: (a) => (said(a) ? <span className="detail">{said(a)}</span> : <span className="muted">—</span>) },
        { head: 'By', cell: (a) => <span>{a.name ?? 'Unknown'}<small className="muted block">{place(a.ip)}</small></span> },
      ]} />
    </section>
  );
}
