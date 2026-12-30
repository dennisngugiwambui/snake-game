'use client';
import { useCallback, useEffect, useState } from 'react';
import { LayoutDashboard, Users, Banknote, Gift, Smartphone, SlidersHorizontal, Building2, LogOut, Menu, Bell, X, Search, ScrollText, Trophy, ShieldCheck, Megaphone } from 'lucide-react';
import { api } from '../api';
import Brand from '../Brand';
import { Empty, Spinner } from '../ui';
import { useSave, PayoutModal } from './parts';
import Overview from './Overview';
import Players from './Players';
import Payments from './Payments';
import { GameRules, General } from './Settings';
import Rewards from './Rewards';
import Tournaments from './Tournaments';
import Methods from './Methods';
import ActivityLog from './ActivityLog';
import Security from './Security';
import Promotions from './Promotions';
import './admin.css';

const PAGES = {
  overview: ['Overview', LayoutDashboard, Overview], players: ['Players', Users, Players], payments: ['Payments', Banknote, Payments],
  rewards: ['Rewards', Gift, Rewards], promotions: ['Promotions', Megaphone, Promotions], tournaments: ['Tournaments', Trophy, Tournaments], activity: ['Activity log', ScrollText, ActivityLog], methods: ['Payment methods', Smartphone, Methods], rules: ['Stakes and odds', SlidersHorizontal, GameRules], general: ['Business', Building2, General], security: ['Security', ShieldCheck, Security],
};
const GROUPS = [['Manage', ['overview', 'players', 'tournaments', 'rewards', 'promotions', 'payments']], ['Configure', ['methods', 'rules', 'general', 'security', 'activity']]];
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
  const signOut = useCallback(async () => { await api('admin-logout', {}).catch(() => {}); location.replace('/'); }, []);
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

  // There is one sign-in page, and it is not this one.
  useEffect(() => { if (error === 'denied') location.replace('/'); }, [error]);
  if (error === 'denied') return <main className="boot" aria-busy="true"><Spinner size={34} /></main>;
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
          <span className={`status ${(d.paymentMode === 'off' && d.methods.length ? ['warn', 'Payments switched off'] : MODE[d.paymentMode])[0]}`}><i />{(d.paymentMode === 'off' && d.methods.length ? ['warn', 'Payments switched off'] : MODE[d.paymentMode])[1]}</span>
          <button className="icon-btn bell" aria-label={`${waiting} withdrawals waiting`} onClick={() => go('payments')}><Bell size={18} />{waiting > 0 && <em>{waiting}</em>}</button>
          <span className="avatar" title="Owner">A</span>
        </header>
        <main>{!d.me?.twoFactor && page !== 'security' && <p className="note"><ShieldCheck size={16} /><span>Protect this dashboard with Google Authenticator. <a className="textlink" href="#security">Set it up</a></span></p>}<Page key={page === 'players' ? `players-${search}` : page} d={d} save={save} go={go} pay={setPayout} search={search} reload={load} /></main>
      </div>
      {payout && <PayoutModal request={payout} save={save} onClose={() => setPayout(null)} />}
    </div>
  );
}
