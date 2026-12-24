'use client';
import { useState } from 'react';
import { ListFilter } from 'lucide-react';
import { when } from '../api';
import { Filter, Results } from './Filter';
import { Table, SearchBox } from './parts';

const KINDS = { all: ['Everything', () => true], signin: ['Sign-ins', (a) => a.action.includes('sign')], money: ['Money', (a) => /withdrawal|adjust|demo/.test(a.action)],
  players: ['Players', (a) => /^(player|pin|suspend)/.test(a.action)], setup: ['Setup', (a) => /^(method|settings|password|admin access)/.test(a.action)] };
const NAMES = { withdrawal: 'Withdrawal decision', 'player/adjust': 'Wallet adjusted', 'player/create': 'Player added', 'player/edit': 'Player edited', 'player/signout': 'Player signed out', pin: 'PIN reset', suspend: 'Suspension changed',
  demo: 'Demo access changed', settings: 'Settings changed', method: 'Payment method saved', 'method/default': 'Default method changed', 'method/delete': 'Payment method removed', 'method/secrets': 'Payment keys viewed', 'method/test': 'Payment keys tested' };
const name = (a) => NAMES[a] ?? a[0].toUpperCase() + a.slice(1);

export default function ActivityLog({ d }) {
  const [kind, setKind] = useState('all'), [q, setQ] = useState('');
  const found = d.audit.filter((a) => `${name(a.action)} ${a.detail} ${a.name} ${a.ip}`.toLowerCase().includes(q.trim().toLowerCase()));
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
        { head: 'Details', cell: (a) => (a.detail && a.detail !== '{}' ? <code className="detail">{a.detail}</code> : <span className="muted">—</span>) },
        { head: 'By', cell: (a) => <span>{a.name ?? 'Unknown'}<small className="muted block">{a.ip}</small></span> },
      ]} />
    </section>
  );
}
