'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { IDLE_MS } from '../lib/rules.mjs';
import { Gamepad2, Wallet, History, User, Play, HandCoins, Plus, Minus, ArrowUpRight, ArrowDownLeft, LogOut, Skull, Trophy, Volume2, VolumeX, HelpCircle, Lock, Apple } from 'lucide-react';
import { api, ksh, kshShort, when, day } from './api';
import Auth from './Auth';
import Board, { savedRound, forgetRound } from './Board';
import Brand from './Brand';
import { Deposit, Withdraw } from './Cashier';
import { muted, setMuted, play as sfx } from './sound';
import { Button, Empty, Modal, Spinner, Tag, useToast } from './ui';

const TABS = [['play', 'Play', Gamepad2], ['wallet', 'Wallet', Wallet], ['history', 'History', History], ['account', 'Account', User]];
const lost = (r) => r.status !== 'cashed';
const PlayIcon = (props) => <Play {...props} fill="currentColor" />;
/** Money rolls up or down to its new value. */
function Money({ cents }) {
  const [shown, setShown] = useState(cents), from = useRef(cents);
  useEffect(() => {
    const start = performance.now(), a = from.current; let frame;
    const tick = (t) => { const k = Math.min(1, (t - start) / 500), v = Math.round(a + (cents - a) * k * (2 - k)); from.current = v; setShown(v); if (k < 1) frame = requestAnimationFrame(tick); };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [cents]);
  return ksh(shown);
}
const Confetti = () => <div className="confetti" aria-hidden="true">{Array.from({ length: 28 }, (_, i) => <i key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 7) * 60}ms`, background: ['#4ade80', '#facc15', '#60a5fa', '#f472b6'][i % 4] }} />)}</div>;
// A free round is paid without its stake, so add it back to show the multiplier reached.
const times = (r) => `${((r.paid + (r.free ? r.stake : 0)) / r.stake).toFixed(2)}×`;

export default function Home() {
  const toast = useToast();
  const [data, setData] = useState(null), [out, setOut] = useState(false), [appName, setAppName] = useState('Snake Stake'), [failed, setFailed] = useState('');
  const [tab, setTab] = useState('play'), [mode, setMode] = useState(null), [stake, setStake] = useState(20), [last, setLast] = useState(null);
  const [sheet, setSheet] = useState(null), [busy, setBusy] = useState(''), [quiet, setQuiet] = useState(false);

  const load = useCallback(() => api('me').then((d) => { setData(d); setOut(false); setFailed(''); }).catch((e) => (e.status === 401 ? setOut(true) : setFailed(e.message))), []);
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
      setData(d); if (d.ended) setLast(d.ended);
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

  // While a request is waiting, look for the owner's answer. Never during a round.
  const watching = !!data && !data.round && data.transactions.some((t) => t.type === 'withdrawal' && t.status === 'pending');
  useEffect(() => {
    if (!watching) return;
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [watching, load]);

  if (out) return <Auth appName={appName} done={() => { setTab('play'); load(); }} />;
  if (!data) return <main className="boot">{failed ? <Empty title="Could not load the game">{failed}<br /><button className="btn" onClick={load}>Try again</button></Empty> : <Spinner size={34} />}</main>;

  const { user, settings: s, round } = data;
  // A free stake comes first, then the demo for new players, then real money.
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

  const start = async () => {
    setLast(null);
    started.current = 'next';
    if (await act('start', { stake: bet, mode: free ? 'free' : demo ? 'practice' : 'real' })) sfx('start');
  };
  const cashOut = async () => { const d = await act('cashout', {}); if (d?.ended) { sfx('cash'); toast(`Cashed out ${ksh(d.ended.paid)}`); } };
  const primary = free && !round ? { label: `Play free · KSh ${user.free?.stake / 100}`, icon: PlayIcon, run: start }
    : locked || (!demo && short) ? { label: 'Deposit to play', icon: Plus, run: () => setSheet('deposit') }
    : { label: `${demo ? 'Play demo' : 'Play'} · KSh ${bet}`, icon: PlayIcon, run: start, off: short };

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
              {data.history.slice(0, 10).map((r) => <span key={r.id} className={`pill ${lost(r) ? 'bad' : r.paid >= 2 * r.stake ? 'great' : 'good'}`}>{lost(r) ? <><Skull size={11} /> {r.foods}</> : times(r)}</span>)}
            </div>
            <div className="hud">
              <div><small>Apples</small><strong><Apple size={16} /> {foods}</strong></div>
              <div className="multi"><strong key={foods} className={foods ? 'bump' : ''}>{foods ? `${multiplier.toFixed(2)}×` : '—'}</strong><small>multiplier</small></div>
              <div><small>Cash out</small><strong>{kshShort(foods ? round.value : 0)}</strong></div>
            </div>
            <Board roundId={round?.id} foods={foods} fresh={started.current === 'next'} onEat={eat} onBite={() => act('bite', {})}>
              {round ? (
                <Button busy={busy === 'cashout'} className="overlay cash" disabled={!foods} onClick={cashOut}><HandCoins size={18} /> Cash out{foods ? ` ${ksh(round.value)}` : ''}</Button>
              ) : last ? (
                <div className={`outcome ${lost(last) ? 'bad' : 'good'}`} role="status">
                  {!lost(last) && <Confetti />}
                  <div className="state-icon">{lost(last) ? <Skull size={30} /> : <Trophy size={30} />}</div>
                  <h3>{lost(last) ? ({ bitten: 'You hit yourself', abandoned: 'Round not finished' }[last.status] ?? 'Poisoned') : ksh(last.paid)}</h3>
                  {!lost(last) && <p>Cashed out at {times(last)}{last.free ? ', free stake not included' : ''}</p>}
                  <Button busy={busy === 'start'} className="btn primary lg" disabled={primary.off} onClick={primary.run}><primary.icon size={18} /> {primary.label}</Button>
                  <button className="btn ghost sm" onClick={() => setLast(null)}>Change stake</button>
                </div>
              ) : (
                <Button busy={busy === 'start'} className="overlay start btn primary lg" disabled={primary.off} onClick={primary.run}><primary.icon size={20} /> {primary.label}</Button>
              )}
            </Board>
          </div>

          <aside className="betpanel card">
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
                <Button busy={busy === 'start'} className="btn primary lg panel-play" onClick={start}><PlayIcon size={18} /> {primary.label}</Button>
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
                <Button busy={busy === 'start'} className="btn primary lg panel-play" disabled={primary.off} onClick={primary.run}><primary.icon size={18} /> {primary.label}</Button>
              </>
            )}
            {demo && !free && !user.demoOver && (
              <dl className="demo-status">
                <div><dt>Account</dt><dd>Demo · no cash value</dd></div>
                <div><dt>Expires</dt><dd>{day(user.demoUntil)} · {daysLeft} day{daysLeft === 1 ? '' : 's'}</dd></div>
              </dl>
            )}
            <button className="btn link" onClick={() => setSheet('help')}><HelpCircle size={15} /> How it works</button>
          </aside>
        </section>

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
                  <span className="grow"><b>{{ deposit: 'Deposit', withdrawal: 'Withdrawal', adjustment: 'Adjustment' }[t.type]}</b><small>{when(t.created)}{t.ref ? ` · ${t.ref}` : ''}{t.fee > 0 && t.status !== 'rejected' ? ` · you get ${ksh(t.amount - t.fee)} after fee` : ''}</small>{t.note && <q className="comment">{t.note}</q>}</span>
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
            <div className="card menu">
              <button onClick={() => { setMuted(!quiet); setQuiet(!quiet); }} aria-pressed={!quiet}>{quiet ? <VolumeX size={18} /> : <Volume2 size={18} />} Sound and vibration <span>{quiet ? 'Off' : 'On'}</span></button>
              <button onClick={() => setSheet('help')}><HelpCircle size={18} /> How it works</button>
              <button className="red" onClick={async () => { await api('logout', {}); setData(null); setOut(true); toast('Signed out', 'info'); }}><LogOut size={18} /> Sign out</button>
            </div>
          </section>
        )}
      </main>

      {!round && <nav className="tabbar" aria-label="Main">{TABS.map(([k, label, Icon]) => <button key={k} aria-current={tab === k ? 'page' : undefined} onClick={() => setTab(k)}><Icon size={21} /><span>{label}</span></button>)}</nav>}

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
          <p className="muted">18+. Play responsibly.</p>
        </Modal>
      )}
    </div>
  );
}
