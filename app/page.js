'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { IDLE_MS } from '../lib/rules.mjs';
import { Gamepad2, Wallet, History, User, Play, HandCoins, Plus, Minus, ArrowUpRight, ArrowDownLeft, LogOut, Skull, Trophy, Volume2, VolumeX, HelpCircle, Lock, Apple, FileText, Megaphone } from 'lucide-react';
import { api, ksh, kshShort, when, day } from './api';
import Auth from './Auth';
import { TermsModal } from './TermsText';
import Board, { savedRound, forgetRound } from './Board';
import Brand from './Brand';
import About from './About';
import Result, { times } from './Result';
import Announce from './Announce';
import Promo from './Promo';
import Tournaments, { standing, place } from './Tournaments';
import { Deposit, Withdraw } from './Cashier';
import { muted, setMuted, play as sfx } from './sound';
import { Button, Empty, Modal, Spinner, Tag, useToast } from './ui';

const TABS = [['play', 'Play', Gamepad2], ['cups', 'Tournaments', Trophy], ['wallet', 'Wallet', Wallet], ['history', 'History', History], ['account', 'Account', User]];
const lost = (r) => r.status !== 'cashed';
const invitedTo = () => Number(new URLSearchParams(location.search).get('t')) || 0; // from an invite link
const PlayIcon = (props) => <Play {...props} fill="currentColor" />;
/** Money rolls up or down to its new value. */
function Money({ cents, start: first = cents }) {
  const [shown, setShown] = useState(first), from = useRef(first);
  useEffect(() => {
    const start = performance.now(), a = from.current; let frame;
    const tick = (t) => { const k = Math.min(1, (t - start) / 500), v = Math.round(a + (cents - a) * k * (2 - k)); from.current = v; setShown(v); if (k < 1) frame = requestAnimationFrame(tick); };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [cents]);
  return ksh(shown);
}

export default function Home() {
  const toast = useToast();
  const [data, setData] = useState(null), [out, setOut] = useState(false), [appName, setAppName] = useState('Snake Arena'), [failed, setFailed] = useState('');
  const [tab, setTab] = useState('play'), [mode, setMode] = useState(null), [stake, setStake] = useState(20), [last, setLast] = useState(null);
  const [autoOn, setAutoOn] = useState(false), [target, setTarget] = useState('2'), [rounds, setRounds] = useState(0);
  // Auto bet in progress: rounds still to start, and the stake and wallet the player agreed to.
  const [auto, setAuto] = useState(null), [later, setLater] = useState(false);
  const next = useRef(null);
  useEffect(() => { const stop = () => { if (document.hidden) setAuto(null); }; document.addEventListener('visibilitychange', stop); return () => document.removeEventListener('visibilitychange', stop); }, []);
  const [sheet, setSheet] = useState(null), [busy, setBusy] = useState(''), [quiet, setQuiet] = useState(false), [focus, setFocus] = useState(0);
  useEffect(() => { const t = invitedTo(); if (t) { setFocus(t); setTab('cups'); } }, []);

  const load = useCallback(() => api('me').then((d) => { setData(d); setOut(false); setFailed(''); }).catch(async (e) => {
    if (e.status !== 401) return setFailed(e.message);
    // An admin who opens the game is sent to their own dashboard.
    if ((await api('session').catch(() => ({}))).role === 'admin') location.replace('/admin'); else setOut(true);
  }), []);
  useEffect(() => { load(); setQuiet(muted()); api('brand').then((b) => setAppName(b.appName)).catch(() => {}); }, [load]);

  const act = async (route, body) => {
    setBusy(route);
    try {
      const d = await api(route, body);
      setData(d); if (d.ended) setLast(d.ended);
      return d;
    } catch (e) { toast(e.message, 'error'); load(); return null; } finally { setBusy(''); }
  };

  // The round this page started itself; any other open round is one being carried on.
  const started = useRef(null), warned = useRef(false);
  /** An apple. A failed request returns null, and the board sends it again: it is never treated as eaten. */
  const eat = async (n) => {
    try {
      const d = await api('eat', { n });
      warned.current = false;
      setData(d); if (d.ended) { setLast(d.ended); if (!lost(d.ended)) sfx('cash'); } // the longest possible round pays out by itself
      return d;
    } catch (e) {
      if (e.status === 409 || e.status === 401) load(); // the round is over, or the session is
      else if (e.status !== 429 && !warned.current) { warned.current = true; toast('Connection lost. Your apple will be counted when it returns', 'error'); }
      return null;
    }
  };

  // Tell the server the game is still open. If it stops hearing from the game, the round is lost.
  const open = data?.round?.id;
  useEffect(() => {
    if (!open) return;
    const beat = () => { if (!document.hidden) api('ping', {}).then((r) => { if (!r.active) load(); }).catch((e) => { if (e.status === 401) load(); }); };
    beat();
    const t = setInterval(beat, 5000);
    document.addEventListener('visibilitychange', beat);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', beat); };
  }, [open, load]);

  // A round that ended while the page was away (or during a refresh) is still announced.
  useEffect(() => {
    if (!data || data.round) return;
    const s = savedRound();
    if (!s) return;
    forgetRound();
    const done = data.history.find((r) => r.id === s.id);
    if (done) setLast(done);
  }, [data]);

  // Say so when the owner sends a reward.
  const rewards = useRef(null);
  useEffect(() => {
    if (!data) return;
    const now = { free: data.user.free?.rounds ?? 0, demo: data.user.demoUntil || 0 }, was = rewards.current;
    rewards.current = now;
    if (!was || data.round) return;
    if (now.free > was.free) toast(`You got ${now.free} free round${now.free === 1 ? '' : 's'} of ${kshShort(data.user.free.stake)}`);
    if (now.demo > was.demo) toast(`You got ${kshShort(data.user.practice)} demo money`);
  }, [data, toast]);

  // Look for the owner's answers and rewards. Never during a round.
  const watching = !!data && !data.round;
  useEffect(() => {
    if (!watching) return;
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [watching, load]);

  // Between rounds, auto bet waits long enough to read the result, then starts the next one.
  const waitingToStart = !!auto && !!data && !data.round && !!last && !busy;
  useEffect(() => {
    if (!waitingToStart) return;
    const t = setTimeout(() => next.current?.(), 3000);
    return () => clearTimeout(t);
  }, [waitingToStart, last?.id]);

  // A promotion stays up once shown, although the server stops offering it as soon as it is counted.
  // It waits for a quiet moment: not during a round or auto bet, over a result, or over another dialog.
  const [promo, setPromo] = useState(null);
  const quietNow = !!data && !data.round && !auto && !sheet && !(tab === 'play' && last) && !data.messages.length && !data.results.length && !!data.user.terms;
  useEffect(() => {
    if (!quietNow || promo || !data.promo) return;
    setPromo(data.promo);
    api('promo-seen', { promo: data.promo.id }).then(setData).catch(() => {});
  }, [quietNow, data?.promo?.id]);
  const closePromo = () => { setPromo(null); setData((d) => d && { ...d, promo: null }); };
  const takePromo = () => {
    api('promo-click', { promo: promo.id }).catch(() => {});
    if (promo.action === 'deposit') setSheet('deposit'); else { setLast(null); setTab(promo.action); }
    closePromo();
  };

  if (out) return <Auth appName={appName} done={() => { rewards.current = null; setLater(false); setTab(focus ? 'cups' : 'play'); load(); }} />;
  if (!data) return <><main className="boot">{failed ? <Empty title="Could not load the game">{failed}<br /><button className="btn" onClick={load}>Try again</button></Empty> : <Spinner size={34} />}</main><About heading="h1" /></>;

  const { user, settings: s, round } = data;
  const signOut = async () => { setPromo(null); await api('logout', {}); setData(null); setOut(true); toast('Signed out', 'info'); };
  // The game opens only after agreeing. Someone with money in the account can still get past, so that they can withdraw it.
  const mustAgree = !user.balance;
  // A free stake comes first, then demo money for someone yet to deposit, then real money.
  const open_ = { free: !!user.free, demo: !user.demoClosed, real: true };
  const chosen = mode && open_[mode] ? mode : user.free ? 'free' : user.demoClosed || user.demoOver || user.invested ? 'real' : 'demo';
  const demo = round ? round.practice : chosen === 'demo';
  const free = round ? round.free : chosen === 'free';
  const locked = demo && !round && user.demoOver;
  const funds = demo ? user.practice : user.balance;
    const foods = round?.foods ?? 0;
  const step = round?.step ?? 0, rtp = round?.rtp ?? 0;
  const multiplier = foods ? rtp + step * (foods - 1) : 0;
  const clamp = (v) => Math.min(s.maxStake, Math.max(s.minStake, Math.round(v) || s.minStake));
  // A nearly empty wallet can still play: the stake drops to what is left, down to the minimum.
  const bet = funds >= s.minStake * 100 ? Math.max(s.minStake, Math.min(stake, Math.floor(funds / 100))) : stake;
  const short = !free && funds < bet * 100;
  const daysLeft = Math.max(0, Math.ceil((user.demoUntil - Date.now()) / 864e5));

  const play = async () => {
    setLast(null);
    started.current = 'next';
    const ok = await act('start', { stake: bet, mode: free ? 'free' : demo ? 'practice' : 'real', ...(autoOn ? { autoCash: target } : {}) });
    if (ok) sfx('start');
    return ok;
  };
  /** A round the player pressed Play for. It begins auto bet afresh if rounds were chosen. */
  const start = async () => {
    setAuto(null);
    if (await play() && rounds > 1) setAuto({ left: rounds - 1, mode: chosen, stake: bet });
  };
  const cashOut = async () => { const d = await act('cashout', {}); if (d?.ended) sfx('cash'); };
  // The tournament being played, or the one whose run just ended.
  const cup = data.tournaments.find((t) => t.id === (round ? round.tournament : last?.tournament));
  const joinCup = async (t) => { if (await act('join', { tournament: t.id })) toast(`You are in ${t.name}`); };
  const playRun = async (t) => {
    setLast(null);
    started.current = 'next';
    if (await act('start', { tournament: t.id })) { setTab('play'); sfx('start'); }
  };
  const primary = !user.terms && !round ? { label: 'Accept terms to play', icon: Lock, run: () => setLater(false) }
    : free && !round ? { label: `Play free · KSh ${user.free?.stake / 100}`, icon: PlayIcon, run: start }
    : locked || (!demo && short) ? { label: 'Deposit to play', icon: Plus, run: () => setSheet('deposit') }
    : { label: `${demo ? 'Play demo' : 'Play'} · KSh ${bet}`, icon: PlayIcon, run: start, off: short };

  // Never carry on with a different stake or wallet from the one agreed to, or while the player is elsewhere.
  next.current = async () => {
    const stop = !user.terms || user.blocked || tab !== 'play' || sheet || data.messages.length || data.results.length
      || last?.status === 'abandoned' || chosen !== auto.mode || (auto.mode !== 'free' && (bet !== auto.stake || short)) || locked;
    if (stop) { setAuto(null); toast('Auto bet stopped', 'info'); return; }
    const left = auto.left - 1;
    const ok = await play();
    // Stop pressed while the request was on its way stays stopped.
    setAuto((a) => (ok && a && left > 0 ? { ...a, left } : null));
  };
  const autoControls = (
    <div className="auto">
      <label className="check"><input type="checkbox" checked={autoOn} onChange={(e) => setAutoOn(e.target.checked)} /><span>Auto cash out at</span></label>
      <span className="auto-x"><input type="number" inputMode="decimal" min="1.01" max="1000" step="0.01" aria-label="Auto cash-out multiplier" value={target} disabled={!autoOn} onChange={(e) => setTarget(e.target.value)} />×</span>
      <span>Auto bet</span>
      <select aria-label="Auto bet rounds" value={rounds} onChange={(e) => setRounds(Number(e.target.value))}>
        <option value={0}>Off</option>{[5, 10, 25, 50].map((n) => <option key={n} value={n}>{n} rounds</option>)}
      </select>
    </div>
  );
  const stopAuto = auto && <button className="btn danger sm" onClick={() => setAuto(null)}>Stop auto bet · {auto.left} left</button>;

  return (
    <div className={`app ${round ? 'playing' : ''}`}>
      <header className="appbar">
        <Brand name={data.appName} />
        <nav className="appnav" aria-label="Main">
          {TABS.map(([k, label, Icon]) => <button key={k} aria-current={tab === k ? 'page' : undefined} disabled={!!round} onClick={() => setTab(k)}><Icon size={16} /> {label}</button>)}
        </nav>
        <div className="balances">
          {!user.demoClosed && (!user.demoOver || demo) && (
            <button className={`balance-pill demo ${demo ? 'on' : ''}`} onClick={() => { if (!round) { setMode('demo'); setLast(null); setTab('play'); } }} aria-label="Play with demo money">
              <span>Demo</span><b><Money cents={user.practice} /></b>
            </button>
          )}
          <button className={`balance-pill ${demo ? '' : 'on'}`} onClick={() => !round && setTab('wallet')} aria-label="Open wallet and withdraw">
            <span>Balance</span><b><Money cents={user.balance} /></b>
          </button>
        </div>
        {!round && <button className="btn primary sm add" onClick={() => setSheet('deposit')}><Plus size={16} /><span>Deposit</span></button>}
      </header>

      {user.blocked && <p className="banner bad" role="alert"><Lock size={16} /> Your account is suspended. You can still withdraw.</p>}

      <main className="view">
        <section className="play-view" hidden={tab !== 'play'}>
          <div className="stage">
            <div className="strip" aria-label="Recent results">
              {!data.history.length && <span className="muted">No results yet</span>}
              {data.history.slice(0, 10).map((r) => <span key={r.id} className={`pill ${lost(r) ? 'bad' : r.paid >= 2 * r.stake ? 'great' : 'good'}`} title={lost(r) ? `Lost after ${r.foods} apples` : `Cashed out after ${r.foods} apples`}>{times(r)}</span>)}
            </div>
            {cup && round ? (
            <div className="hud">
              <div><small>Rank</small><strong><Trophy size={16} /> {cup.me?.rank ? place(cup.me.rank) : '—'}</strong></div>
              <div className="multi"><strong key={foods} className={foods ? 'bump' : ''}>{foods}</strong><small>apples this run</small></div>
              <div><small>Your best</small><strong>{cup.me?.score ?? 0}</strong></div>
            </div>
            ) : (
            <div className="hud">
              <div><small>Apples</small><strong><Apple size={16} /> {foods}</strong></div>
              <div className="multi"><strong key={foods} className={foods ? 'bump' : ''}>{foods ? `${multiplier.toFixed(2)}×` : '—'}</strong><small>multiplier</small>{foods > 0 && <em key={`gain-${foods}`} className="gain" aria-hidden="true">+{(foods === 1 ? rtp : step).toFixed(2)}×</em>}</div>
              <div><small>Cash out</small><strong>{kshShort(foods ? round.value : 0)}</strong></div>
            </div>
            )}
            <Board roundId={round?.id} foods={foods} fresh={started.current === 'next'} onEat={eat} onBite={() => act('bite', {})}>
              {round ? (
                <Button busy={busy === 'cashout'} className="overlay cash" disabled={!foods} onClick={cashOut}><HandCoins size={18} /> {round.tournament ? 'Finish run' : `Cash out${foods ? ` ${ksh(round.value)}` : ''}`}</Button>
              ) : last?.tournament ? (
                <Result key={last.id} round={last} note={cup && standing(cup)}>
                  {cup?.phase === 'live' && (!cup.tries || cup.me?.runs < cup.tries) && <Button busy={busy === 'start'} className="btn primary lg" onClick={() => playRun(cup)}><PlayIcon size={18} /> Play again</Button>}
                  <button className="btn ghost sm" onClick={() => { setLast(null); setTab('cups'); }}>See your position</button>
                </Result>
              ) : last ? (
                <Result key={last.id} round={last} amount={<Money cents={last.paid} start={0} />}>
                  {auto ? <><p className="reveal">Next round starts in a moment</p>{stopAuto}</>
                    : <Button busy={busy === 'start'} className="btn primary lg" disabled={primary.off} onClick={primary.run}><primary.icon size={18} /> {primary.label}</Button>}
                  <button className="btn ghost sm" onClick={() => { setAuto(null); setLast(null); }}>Change stake</button>
                </Result>
              ) : (
                <Button busy={busy === 'start'} className="overlay start btn primary lg" disabled={primary.off} onClick={primary.run}><primary.icon size={20} /> {primary.label}</Button>
              )}
            </Board>
          </div>

          <aside className="betpanel card">
            {cup && round ? (
              <>
                <div className="locked-stake"><Trophy size={18} /><div><small>Tournament · no poisoned apples</small><b>{cup.name}</b></div></div>
                <p className="standing">{standing(cup)}</p>
              </>
            ) : <>
            {!round && (!user.demoClosed || user.free) && (
            <div className="seg" role="group" aria-label="Play with">
              {[['free', 'Free stake', user.free && `${user.free.rounds} left`], ['demo', 'Demo', !user.demoClosed && kshShort(user.practice)], ['real', 'Real money', kshShort(user.balance)]]
                .filter(([k]) => open_[k]).map(([k, label, v]) => <button key={k} aria-pressed={chosen === k} onClick={() => { setMode(k); setLast(null); }}><span>{label}</span><small>{v}</small></button>)}
            </div>
            )}
            {round ? (
              <div className="locked-stake">
                <Lock size={18} />
                <div><small>{free ? 'Free stake' : demo ? 'Demo stake' : 'Stake'} locked until this round ends</small><b>{ksh(round.stake)}</b></div>
                <div className="next"><small>Next apple</small><b>{(rtp + step * foods).toFixed(2)}×</b></div>
              </div>
            ) : free ? (
              <>
                <dl className="demo-status">
                  <div><dt>Free stake</dt><dd>{kshShort(user.free.stake)} a round · {user.free.rounds} left</dd></div>
                  <div><dt>Use by</dt><dd>{day(user.free.until)}</dd></div>
                  <div><dt>Winnings</dt><dd>Paid to your balance, without the stake</dd></div>
                </dl>
                {autoControls}
                <Button busy={busy === 'start'} className="btn primary lg panel-play" onClick={primary.run}><primary.icon size={18} /> {primary.label}</Button>
              </>
            ) : locked ? (
              <div className="lockbox">
                <Lock size={26} /><h3>{user.practice < s.minStake * 100 && user.demoUntil > Date.now() ? 'Demo balance used up' : 'Demo expired'}</h3>
                <p>Minimum deposit {kshShort(s.minDeposit * 100)}</p>
                <button className="btn primary lg" onClick={() => setSheet('deposit')}><Plus size={18} /> Deposit with M-Pesa</button>
              </div>
            ) : (
              <>
                <div className="stepper">
                  <button aria-label="Lower stake" onClick={() => setStake(clamp(bet - 10))}><Minus size={18} /></button>
                  <label><span>KSh</span><input type="number" inputMode="numeric" aria-label="Stake in shillings" min={s.minStake} max={s.maxStake} value={stake > bet ? bet : stake} onChange={(e) => setStake(Number(e.target.value))} onBlur={() => setStake(clamp(stake))} /></label>
                  <button aria-label="Raise stake" onClick={() => setStake(clamp(bet + 10))}><Plus size={18} /></button>
                </div>
                <div className="chips">{[10, 20, 50, 100, 200, 500].filter((v) => v >= s.minStake && v <= s.maxStake).map((v) => <button key={v} aria-pressed={v === bet} onClick={() => setStake(v)}>{v}</button>)}</div>
                {autoControls}
                <Button busy={busy === 'start'} className="btn primary lg panel-play" disabled={primary.off} onClick={primary.run}><primary.icon size={18} /> {primary.label}</Button>
              </>
            )}
            {round?.autoAt && <p className="muted">Cashes out by itself at apple {round.autoAt} ({(rtp + step * (round.autoAt - 1)).toFixed(2)}×)</p>}
            {round && stopAuto}
            {demo && !free && !user.demoOver && (
              <dl className="demo-status">
                <div><dt>Account</dt><dd>Demo · no cash value</dd></div>
                <div><dt>Expires</dt><dd>{day(user.demoUntil)} · {daysLeft} day{daysLeft === 1 ? '' : 's'}</dd></div>
              </dl>
            )}
            </>}
            <button className="btn link" onClick={() => setSheet('help')}><HelpCircle size={15} /> How it works</button>
          </aside>
        </section>

        {tab === 'cups' && <Tournaments data={data} busy={busy} focus={focus} onJoin={joinCup} onPlay={playRun} onDeposit={() => setSheet('deposit')} />}

        {tab === 'wallet' && (
          <section className="page">
            <div className="wallet-hero">
              <small>Real balance</small><strong>{ksh(user.balance)}</strong>
              <div className="row">
                <button className="btn primary lg" onClick={() => setSheet('deposit')}><ArrowDownLeft size={18} /> Deposit</button>
                <button className="btn lg" onClick={() => setSheet('withdraw')}><ArrowUpRight size={18} /> Withdraw</button>
              </div>
            </div>
            {!user.demoClosed && <div className="card line-card"><div><b>Demo balance</b><small className="muted">{user.demoOver ? 'Closed' : `Expires ${day(user.demoUntil)}`}</small></div><b className="gold">{ksh(user.practice)}</b></div>}
            <div className="card">
              <h2>Transactions</h2>
              {!data.transactions.length && <Empty icon={Wallet} title="No transactions yet" />}
              <ul className="list">{data.transactions.map((t) => (
                <li key={t.type + t.id}>
                  <span className={`dot ${t.type}`}>{t.type === 'withdrawal' || t.amount < 0 ? <ArrowUpRight size={16} /> : <ArrowDownLeft size={16} />}</span>
                  <span className="grow"><b>{{ deposit: 'Deposit', withdrawal: 'Withdrawal', adjustment: 'Adjustment', entry: 'Tournament entry', refund: 'Entry refund', prize: 'Tournament prize' }[t.type]}</b><small>{when(t.created)}{t.ref ? ` · ${t.ref}` : ''}{t.fee > 0 && t.status !== 'rejected' ? ` · you get ${ksh(t.amount - t.fee)} after fee` : ''}</small>{t.note && <q className="comment">{t.note}</q>}</span>
                  <span className="end"><b>{t.amount < 0 ? '−' : ''}{ksh(Math.abs(t.amount))}</b>{t.type !== 'adjustment' && <Tag status={t.status} />}</span>
                </li>))}</ul>
            </div>
          </section>
        )}

        {tab === 'history' && (
          <section className="page">
            <h1>Your rounds</h1>
            <p className="muted">Each result is set before the round starts. Open a round to verify it.</p>
            <div className="card">
              {!data.history.length && <Empty icon={History} title="No rounds yet"><button className="btn primary" onClick={() => setTab('play')}>Play a round</button></Empty>}
              <ul className="list">{data.history.map((r) => (
                <li key={r.id}>
                  <details>
                    <summary>
                      <span className={`dot ${lost(r) ? 'bad' : 'deposit'}`}>{lost(r) ? <Skull size={16} /> : <Trophy size={16} />}</span>
                      <span className="grow"><b>Round #{r.id}</b><small>{r.foods} apples{r.practice ? ' · demo' : r.free ? ' · free stake' : ''}</small></span>
                      <b className={lost(r) ? 'red' : 'green'}>{lost(r) ? (r.free ? ksh(0) : `−${ksh(r.stake)}`) : `+${ksh(r.paid)}`}</b>
                    </summary>
                    <dl className="proof"><dt>Poisoned apple</dt><dd>{r.poisonAt > 200 ? 'none' : r.poisonAt}</dd><dt>Server seed</dt><dd>{r.seed}</dd><dt>Seal (SHA-256 of seed)</dt><dd>{r.hash}</dd><dt>Client seed</dt><dd>{r.clientSeed}</dd></dl>
                  </details>
                </li>))}</ul>
            </div>
          </section>
        )}

        {tab === 'account' && (
          <section className="page">
            <div className="card profile"><span className="avatar lg">{user.name[0]}</span><div><h2>{user.name}</h2><p className="muted">{user.phone}</p></div></div>
            <label className={`card sound-row ${quiet ? '' : 'on'}`}>
              <span className="sound-icon">{quiet ? <VolumeX size={22} /> : <Volume2 size={22} />}</span>
              <span className="grow"><b>Sound and vibration</b><small>{quiet ? 'Muted' : 'Playing during rounds'}</small></span>
              <span className="switch"><input type="checkbox" role="switch" aria-label="Sound and vibration" checked={!quiet}
                onChange={(e) => { const on = e.target.checked; setMuted(!on); setQuiet(!on); if (on) sfx('eat'); }} /></span>
            </label>
            <label className={`card sound-row ${user.offers ? 'on' : ''}`}>
              <span className="sound-icon"><Megaphone size={22} /></span>
              <span className="grow"><b>Offers and promotions</b><small>{user.offers ? 'Shown in the game' : 'Turned off'}</small></span>
              <span className="switch"><input type="checkbox" role="switch" aria-label="Offers and promotions" checked={user.offers} onChange={(e) => act('offers', { on: e.target.checked })} /></span>
            </label>
            {s.referralRate > 0 && (
              <div className="card stack">
                <div><h2>Invite a friend</h2><p className="muted">You get {s.referralRate}% of their first deposit. Stake it before you can withdraw it.</p></div>
                <input readOnly aria-label="Your invite link" value={`${location.origin}/?ref=${user.code}`} onFocus={(e) => e.target.select()} />
                <button className="btn primary" onClick={async () => {
                  try { await navigator.clipboard.writeText(`${location.origin}/?ref=${user.code}`); toast('Link copied'); } catch { toast('Select the link and copy it', 'info'); }
                }}>Copy link</button>
                <p className="muted">{data.referrals.joined} joined · {ksh(data.referrals.earned)} earned</p>
              </div>
            )}
            <div className="card menu">
              <button onClick={() => setSheet('help')}><HelpCircle size={18} /> How it works</button>
              <a href="/terms" target="_blank" rel="noreferrer"><FileText size={18} /> Terms and conditions</a>
              <button className="red" onClick={signOut}><LogOut size={18} /> Sign out</button>
            </div>
          </section>
        )}
      </main>

      {!round && <nav className="tabbar" aria-label="Main">{TABS.map(([k, label, Icon]) => <button key={k} aria-current={tab === k ? 'page' : undefined} onClick={() => setTab(k)}><Icon size={21} /><span>{label}</span></button>)}</nav>}

      {!user.terms && !later && !round && !sheet && !data.messages.length && !data.results.length && (
        <TermsModal company={data.appName} busy={busy === 'accept-terms'} closeLabel={mustAgree ? 'Sign out' : 'Not now'} onClose={mustAgree ? signOut : () => setLater(true)} onAgree={() => act('accept-terms', {})} />
      )}
      {promo && !round && !auto && !sheet && !data.messages.length && !data.results.length && (
        <Promo promo={promo} src={promo.hasImage ? `/api/promo-image?id=${promo.id}` : ''} onAct={takePromo} onClose={closePromo} />
      )}
      {data.results.length > 0 && !data.messages.length && !round && !sheet && (
        <Announce key={data.results[0].id} result={data.results[0]} busy={busy === 'result-seen'} onClose={() => act('result-seen', { tournament: data.results[0].id })} />
      )}
      {data.messages.length > 0 && !round && !sheet && (
        <Modal title={data.messages.length > 1 ? 'Messages about your withdrawals' : 'About your withdrawal'} onClose={() => act('seen', {})}>
          <ul className="list">{data.messages.map((m) => (
            <li key={m.id}><span className="grow"><b>{kshShort(m.amount)}</b> <Tag status={m.status} />
              <small>{m.status === 'paid' ? `${ksh(m.amount - m.fee)} sent to ${user.phone}${m.ref ? ` · ${m.ref}` : ''}` : m.status === 'rejected' ? 'Returned to your wallet' : 'Still being processed'}</small>
              {m.note && <q className="comment">{m.note}</q>}</span></li>))}</ul>
          <button className="btn primary lg" onClick={() => act('seen', {})}>Got it</button>
        </Modal>
      )}
      {sheet === 'deposit' && <Deposit data={data} refresh={setData} onClose={() => setSheet(null)} onPlay={() => { setSheet(null); setMode('real'); setTab('play'); }} />}
      {sheet === 'withdraw' && <Withdraw data={data} refresh={setData} onClose={() => setSheet(null)} />}
      {sheet === 'help' && (
        <Modal title="How it works" onClose={() => setSheet(null)}>
          <ol className="steps">
            <li><b>Stake.</b> Choose an amount and press Play. It cannot be changed during the round.</li>
            <li><b>Steer.</b> Use the arrows, swipe or keyboard.</li>
            <li><b>Stay clear.</b> Touching any part of your own body ends the round.</li>
            <li><b>Cash out</b> after any apple. A poisoned apple or a collision loses the stake.</li>
            <li><b>Finish your round.</b> Refreshing the page carries it on. Signing out, or staying away for {IDLE_MS / 60000} minutes, loses the stake.</li>
          </ol>
          <p className="muted">18+. Play responsibly. <a className="textlink" href="/terms" target="_blank" rel="noreferrer">Terms and conditions</a></p>
        </Modal>
      )}
    </div>
  );
}
