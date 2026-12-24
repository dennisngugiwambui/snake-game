'use client';
import { useCallback, useEffect, useState } from 'react';
import { LayoutDashboard, Users, Banknote, Gift, Smartphone, SlidersHorizontal, Building2, Gamepad2, LogOut, Menu, Bell, X, Search, ScrollText } from 'lucide-react';
import { api } from '../api';
import Brand from '../Brand';
import { Empty, Spinner } from '../ui';
import { useSave, PayoutModal } from './parts';
import Overview from './Overview';
import Players from './Players';
import Payments from './Payments';
import { GameRules, DemoAccess, General } from './Settings';
import Methods from './Methods';
import SignIn from './SignIn';
import ActivityLog from './ActivityLog';
import './admin.css';

const PAGES = {
  overview: ['Overview', LayoutDashboard, Overview], players: ['Players', Users, Players], payments: ['Payments', Banknote, Payments],
  demo: ['Demo access', Gift, DemoAccess], activity: ['Activity log', ScrollText, ActivityLog], methods: ['Payment methods', Smartphone, Methods], rules: ['Stakes and odds', SlidersHorizontal, GameRules], general: ['Business', Building2, General],
};
const GROUPS = [['Manage', ['overview', 'players', 'payments']], ['Configure', ['methods', 'rules', 'demo', 'general', 'activity']]];
const MODE = { off: ['warn', 'No payment method'], sandbox: ['warn', 'Sandbox payments'], unavailable: ['bad', 'Deposits off'], live: ['ok', 'Live payments'] };

export default function Admin() {
  const [d, setD] = useState(null), [error, setError] = useState(''), [page, setPage] = useState('overview'), [menu, setMenu] = useState(false), [payout, setPayout] = useState(null), [search, setSearch] = useState('');
  const save = useSave(setD);
  const load = useCallback(() => api('admin').then((x) => { setD(x); setError(''); }).catch((e) => setError(e.status === 401 || e.status === 403 ? 'denied' : e.message)), []);
  useEffect(() => {
    const read = () => { const p = location.hash.slice(1); setPage(PAGES[p] ? p : 'overview'); setMenu(false); };
    read(); addEventListener('hashchange', read); load();
    const t = setInterval(load, 15000);
    return () => { clearInterval(t); removeEventListener('hashchange', read); };
  }, [load]);
  const go = (p) => { location.hash = p; };
  const signOut = useCallback(async () => { await api('admin-logout', {}).catch(() => {}); setD(null); setError('denied'); }, []);
  // Leave the dashboard after 30 minutes without a touch, so an unattended screen does not stay open.
  const signedIn = !!d;
  useEffect(() => {
    if (!signedIn) return;
    let timer;
    const reset = () => { clearTimeout(timer); timer = setTimeout(signOut, 30 * 60000); };
    const events = ['pointerdown', 'keydown', 'pointermove', 'scroll'];
    events.forEach((e) => addEventListener(e, reset, true)); reset();
    return () => { clearTimeout(timer); events.forEach((e) => removeEventListener(e, reset, true)); };
  }, [signedIn, signOut]);

  if (error === 'denied') return <SignIn done={load} />;
  if (!d) return error ? <main className="boot"><Empty title="Could not load the dashboard">{error}<br /><button className="btn" onClick={load}>Try again</button></Empty></main>
    : <main className="boot" aria-busy="true"><Spinner size={34} /></main>;
  const [title, , Page] = PAGES[page];
  const waiting = d.withdrawals.filter((w) => w.status === 'pending').length;
  return (
    <div className="console">
      {menu && <button className="scrim" aria-label="Close menu" onClick={() => setMenu(false)} />}
      <aside className={`sidebar ${menu ? 'open' : ''}`}>
        <div className="side-head"><Brand name={d.appName} /><button className="icon-btn only-mobile" aria-label="Close menu" onClick={() => setMenu(false)}><X size={18} /></button></div>
        <nav aria-label="Admin">
          {GROUPS.map(([group, keys]) => (
            <div key={group}><p>{group}</p>
              {keys.map((k) => { const [label, Icon] = PAGES[k]; return (
                <a key={k} href={`#${k}`} aria-current={page === k ? 'page' : undefined} onClick={() => setMenu(false)}><Icon size={18} /> {label}{k === 'payments' && waiting > 0 && <em>{waiting}</em>}</a>
              ); })}
            </div>
          ))}
        </nav>
        <div className="side-foot">
          <a href="/"><Gamepad2 size={18} /> Open the game</a>
          <button onClick={signOut}><LogOut size={18} /> Sign out</button>
        </div>
      </aside>
      <div className="content">
        <header className="topbar">
          <button className="icon-btn only-mobile" aria-label="Open menu" onClick={() => setMenu(true)}><Menu size={18} /></button>
          <h1>{title}</h1>
          <form className="quickfind" role="search" onSubmit={(e) => { e.preventDefault(); setSearch(new FormData(e.target).get('q')); go('players'); }}>
            <Search size={15} /><input name="q" placeholder="Find a player" aria-label="Find a player" />
          </form>
          <span className={`status ${MODE[d.paymentMode][0]}`}><i />{MODE[d.paymentMode][1]}</span>
          <button className="icon-btn bell" aria-label={`${waiting} withdrawals waiting`} onClick={() => go('payments')}><Bell size={18} />{waiting > 0 && <em>{waiting}</em>}</button>
          <span className="avatar" title="Owner">A</span>
        </header>
        <main><Page key={page === 'players' ? `players-${search}` : page} d={d} save={save} go={go} pay={setPayout} search={search} /></main>
      </div>
      {payout && <PayoutModal request={payout} save={save} onClose={() => setPayout(null)} />}
    </div>
  );
}
