'use client';
import { useEffect, useRef, useState } from 'react';
import { ChevronUp, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { play } from './sound';

const N = 15, SIZE = 720, CELL = SIZE / N, TICK = 150;
const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right' };
const START = [[5, 7], [4, 7], [3, 7], [2, 7]];
const ON_PATH = 0.2; // how often a new apple lies straight ahead; otherwise the player must steer to it
const FOOD_ROWS = 10; // apples stay above the on-board controls
const GRACE = 600;
const RESUME = 3000; // time to get ready after a refresh or after coming back to the tab
const RETRY = 1500;
const SAVED = 'ss-round';
/** The round as this browser last showed it, so a refresh carries on from the same spot. */
export const savedRound = () => { try { return JSON.parse(localStorage.getItem(SAVED)); } catch { return null; } };
export const forgetRound = () => { try { localStorage.removeItem(SAVED); } catch { /* storage is off */ } };
const save = (id, { snake, dir, food, dead, eating }) => { try { localStorage.setItem(SAVED, JSON.stringify({ id, snake, dir, food, dead, eating })); } catch { /* storage is off */ } };
const same = (a, b) => a[0] === b[0] && a[1] === b[1];
const wrap = (v) => ((v % N) + N) % N;

/** A free cell for the next apple: straight ahead of the head 20% of the time, off that line the rest. */
function freeCell(g) {
  const [hx, hy] = g.snake[0], [dx] = DIRS[g.dir];
  const ahead = [], aside = [];
  for (let x = 0; x < N; x++) for (let y = 0; y < FOOD_ROWS; y++) {
    if (g.snake.some((c) => same(c, [x, y])) || Math.abs(short(x - hx)) + Math.abs(short(y - hy)) <= 2) continue; // at least three moves away, edges included
    (dx ? y === hy : x === hx) ? ahead.push([x, y]) : aside.push([x, y]); // walls wrap, so the whole line is "ahead"
  }
  const pool = ahead.length && Math.random() < ON_PATH ? ahead : aside.length ? aside : ahead;
  return pool[Math.floor(Math.random() * pool.length)] ?? null;
}
/** A snake of the right length for a round carried on where nothing was saved, such as on another phone. */
function lengthen(n) {
  const cells = [];
  for (let x = START[0][0], y = START[0][1], dx = -1; cells.length < n;) {
    cells.push([x, y]);
    if (x + dx < 0 || x + dx >= N) { y = wrap(y + 1); dx = -dx; } else x += dx;
  }
  return cells;
}
function resumed(id, foods) {
  const s = savedRound(), g = newGame();
  if (s?.id === id) Object.assign(g, { snake: s.snake, prev: s.snake, dir: s.dir, food: s.food, dead: s.dead, eating: s.eating });
  else if (foods) { g.snake = g.prev = lengthen(START.length + foods); g.food = freeCell(g); }
  return g;
}
function newGame() {
  const g = { snake: START, prev: START, eating: null, retryAt: 0, dir: 'right', queue: [], food: null, moving: false, busy: false, dead: null, ticked: 0, from: 0, bursts: [] };
  g.food = freeCell(g);
  return g;
}

const disc = (ctx, x, y, r, fill) => { ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); };

function apple(ctx, [x, y], t) {
  const cx = (x + 0.5) * CELL, cy = (y + 0.5) * CELL, r = CELL * (0.34 + Math.sin(t / 260) * 0.02);
  disc(ctx, cx, cy + CELL * 0.34, r * 0.8, 'rgba(0,0,0,.18)');
  disc(ctx, cx - r * 0.35, cy + 2, r * 0.78, '#ef4444'); disc(ctx, cx + r * 0.35, cy + 2, r * 0.78, '#dc2626');
  disc(ctx, cx - r * 0.45, cy - r * 0.2, r * 0.22, 'rgba(255,255,255,.55)');
  ctx.strokeStyle = '#78350f'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(cx, cy - r * 0.55); ctx.lineTo(cx + 3, cy - r * 1.15); ctx.stroke();
  ctx.fillStyle = '#a3e635'; ctx.beginPath(); ctx.ellipse(cx + r * 0.55, cy - r * 0.95, r * 0.45, r * 0.22, -0.5, 0, 7); ctx.fill();
}
/** Sparks and a ring where an apple was eaten. */
function burst(ctx, { at: [x, y], t: born }, t) {
  const k = (t - born) / 520; if (k < 0 || k > 1) return;
  const cx = (x + 0.5) * CELL, cy = (y + 0.5) * CELL;
  ctx.strokeStyle = `rgba(250,204,21,${1 - k})`; ctx.lineWidth = 5 * (1 - k); ctx.beginPath(); ctx.arc(cx, cy, CELL * (0.3 + k), 0, 7); ctx.stroke();
  for (let i = 0; i < 8; i++) disc(ctx, cx + Math.cos(i * 0.785) * CELL * k * 1.5, cy + Math.sin(i * 0.785) * CELL * k * 1.5, 6 * (1 - k), i % 2 ? '#4ade80' : '#facc15');
}

/** Snake as a continuous line, unwrapped so that crossing an edge does not jump, then tiled onto the board. */
function body(g, p) {
  const { snake: cur, prev } = g;
  let cells = cur;
  if (p < 1 && prev !== cur) {
    const toward = (a, b, k) => [a[0] + short(b[0] - a[0]) * k, a[1] + short(b[1] - a[1]) * k];
    const grew = cur.length > prev.length, tail = prev[prev.length - 1];
    cells = [toward(prev[0], cur[0], p), ...prev.slice(0, -1), grew ? tail : toward(tail, prev[prev.length - 2], p)];
  }
  const line = [cells[0]];
  for (let i = 1; i < cells.length; i++) {
    const last = line[i - 1];
    line.push([last[0] + short(cells[i][0] - last[0]), last[1] + short(cells[i][1] - last[1])]);
  }
  return line.map(([x, y]) => [(x + 0.5) * CELL, (y + 0.5) * CELL]);
}
const short = (d) => d - Math.round(d / N) * N;

function drawSnake(ctx, g, p, t) {
  const line = body(g, p);
  const xs = line.map((q) => q[0]), ys = line.map((q) => q[1]);
  const span = (v) => { const out = []; for (let k = Math.floor(-Math.max(...v) / SIZE); k <= Math.ceil((SIZE - Math.min(...v)) / SIZE); k++) out.push(k * SIZE); return out; };
  const skin = g.dead ? ['#4c1d95', '#a78bfa', '#c4b5fd'] : ['#9a3412', '#f97316', '#fde68a'];
  const widthAt = (i) => CELL * (0.74 - 0.42 * Math.max(0, i / (line.length - 1) - 0.45) / 0.55);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const ox of span(xs)) for (const oy of span(ys)) {
    ctx.save(); ctx.translate(ox, oy);
    // shadow, outline, then scales: each pass runs tail to head so the head stays on top
    for (const [color, extra, lift] of [['rgba(0,0,0,.2)', 4, 8], [skin[0], 7, 0], [skin[1], 0, 0]]) {
      ctx.strokeStyle = color;
      for (let i = line.length - 1; i > 0; i--) {
        ctx.lineWidth = widthAt(i) + extra;
        ctx.beginPath(); ctx.moveTo(line[i][0], line[i][1] + lift); ctx.lineTo(line[i - 1][0], line[i - 1][1] + lift); ctx.stroke();
      }
    }
    for (let i = 1; i < line.length; i++) {
      const [x, y] = [(line[i][0] + line[i - 1][0]) / 2, (line[i][1] + line[i - 1][1]) / 2], r = widthAt(i) * 0.24;
      ctx.fillStyle = skin[2]; ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.fill();
    }
    const [hx, hy] = line[0];
    ctx.translate(hx, hy); ctx.rotate(Math.atan2(DIRS[g.dir][1], DIRS[g.dir][0]));
    if (!g.dead && t % 1400 < 260) {
      ctx.strokeStyle = '#e11d48'; ctx.lineWidth = 4; ctx.beginPath();
      ctx.moveTo(CELL * 0.45, 0); ctx.lineTo(CELL * 0.78, 0); ctx.lineTo(CELL * 0.94, -7); ctx.moveTo(CELL * 0.78, 0); ctx.lineTo(CELL * 0.94, 7); ctx.stroke();
    }
    ctx.fillStyle = skin[1]; ctx.strokeStyle = skin[0]; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.ellipse(CELL * 0.08, 0, CELL * 0.54, CELL * 0.44, 0, 0, 7); ctx.fill(); ctx.stroke();
    for (const side of [-1, 1]) {
      const ex = CELL * 0.14, ey = side * CELL * 0.22;
      disc(ctx, ex, ey, CELL * 0.14, '#fff');
      if (g.dead) {
        ctx.strokeStyle = '#1e1b4b'; ctx.lineWidth = 3; ctx.beginPath();
        ctx.moveTo(ex - 5, ey - 5); ctx.lineTo(ex + 5, ey + 5); ctx.moveTo(ex + 5, ey - 5); ctx.lineTo(ex - 5, ey + 5); ctx.stroke();
      } else disc(ctx, ex + 3, ey, CELL * 0.075, '#111827');
      disc(ctx, CELL * 0.48, side * CELL * 0.1, 2.5, skin[0]);
    }
    ctx.restore();
  }
}

/** Walls wrap. A round is lost on a poisoned apple (only the server knows which) or when the
 *  snake bites itself anywhere, the tip of its tail included. */
export default function Board({ roundId, foods, fresh, onEat, onBite, children }) {
  const [waiting, setWaiting] = useState(false);
  const canvas = useRef(null), game = useRef(null);
  if (!game.current) game.current = newGame();
  const props = useRef({}); props.current = { roundId, foods, fresh, onEat, onBite };
  const box = useRef(null);

  const steer = (d) => {
    const g = game.current;
    if (!props.current.roundId || g.dead) return;
    const last = g.queue.at(-1) ?? g.dir, [x, y] = DIRS[d], [lx, ly] = DIRS[last];
    if (!(x === -lx && y === -ly) && d !== last && g.queue.length < 2) g.queue.push(d);
  };
  const steerRef = useRef(steer); steerRef.current = steer;

  // A new round resets the board; when a round ends the final position stays on screen.
  useEffect(() => {
    if (roundId) { // the snake sets off by itself after a short pause
      // A round this page did not just start is one being carried on: give the player a moment.
      const carried = savedRound()?.id === roundId || props.current.foods > 0 || !props.current.fresh;
      game.current = Object.assign(carried ? resumed(roundId, props.current.foods) : newGame(), { moving: true, from: performance.now() + (carried ? RESUME : GRACE) });
      setWaiting(carried);
      save(roundId, game.current);
      box.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    else { game.current.moving = false; setWaiting(false); }
  }, [roundId]);

  useEffect(() => {
    // The server decides if an apple was poisoned. Until it answers, the snake waits, and nothing is heard
    // or shown, so a safe and a poisoned apple look the same. If the request is lost, it is sent again.
    const swallow = async (g, id) => {
      g.busy = true;
      const res = await props.current.onEat(g.eating);
      g.busy = false;
      if (game.current !== g) return;
      if (!res) { g.retryAt = performance.now() + RETRY; return; }
      const head = g.snake[0];
      g.eating = null;
      if (res.ended?.status === 'poisoned') { g.dead = 'apple'; play('lose'); return; }
      g.bursts = [{ at: head, t: performance.now() }]; play('eat');
      if (!res.ended) { g.food = freeCell(g); save(id, g); }
    };
    const tick = async () => {
      const g = game.current, id = props.current.roundId;
      if (!id || !g.moving || g.busy || document.hidden || performance.now() < g.from) return;
      setWaiting(false);
      if (g.dead) { // a bite the server has not heard about yet (the connection dropped): tell it again
        if (g.dead === 'bite' && performance.now() >= g.retryAt) { g.busy = true; await props.current.onBite(); g.busy = false; g.retryAt = performance.now() + RETRY; }
        return;
      }
      if (g.eating) { if (performance.now() >= g.retryAt) await swallow(g, id); return; }
      g.dir = g.queue.shift() ?? g.dir;
      const [dx, dy] = DIRS[g.dir], [hx, hy] = g.snake[0];
      const head = [wrap(hx + dx), wrap(hy + dy)];
      const ate = g.food && same(head, g.food);
      if (g.snake.some((c) => same(c, head))) {
        g.prev = g.snake; g.snake = [head, ...g.snake.slice(0, -1)]; g.ticked = performance.now();
        g.dead = 'bite'; g.busy = true; play('lose'); save(id, g);
        await props.current.onBite();
        g.busy = false; g.retryAt = performance.now() + RETRY;
        return;
      }
      g.prev = g.snake; g.snake = [head, ...(ate ? g.snake : g.snake.slice(0, -1))]; g.ticked = performance.now();
      if (ate) { g.food = null; g.eating = props.current.foods + 1; g.retryAt = 0; }
      save(id, g);
      if (ate) await swallow(g, id);
    };
    const back = () => { if (!document.hidden && props.current.roundId) { game.current.from = performance.now() + RESUME; setWaiting(true); } };
    document.addEventListener('visibilitychange', back);
    const timer = setInterval(tick, TICK);

    const ctx = canvas.current.getContext('2d');
    let frame;
    const draw = (t) => {
      const g = game.current;
      ctx.fillStyle = '#10261f'; ctx.fillRect(0, 0, SIZE, SIZE);
      ctx.fillStyle = '#132d25';
      for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) if ((x + y) % 2) ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
      if (g.food) apple(ctx, g.food, t);
      drawSnake(ctx, g, Math.min(1, (performance.now() - g.ticked) / TICK), t);
      g.bursts.forEach((b) => burst(ctx, b, t));
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);

    const key = (e) => { const d = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key]; if (d && props.current.roundId && !e.target.closest('input')) { e.preventDefault(); steerRef.current(d); } };
    addEventListener('keydown', key);
    return () => { clearInterval(timer); cancelAnimationFrame(frame); removeEventListener('keydown', key); document.removeEventListener('visibilitychange', back); };
  }, []);

  const touch = useRef(null);
  const swipe = (e) => {
    const t = touch.current; if (!t) return;
    const dx = e.clientX - t[0], dy = e.clientY - t[1];
    if (Math.max(Math.abs(dx), Math.abs(dy)) > 24) steer(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up');
  };
  const key = (d, Icon) => (
    <button key={d} className={`key ${d}`} aria-label={d} onPointerDown={() => steer(d)} onClick={(e) => e.detail === 0 && steer(d)}><Icon size={26} strokeWidth={3} /></button>
  );
  return (
    <div ref={box} className={`board ${roundId ? 'live' : ''}`}>
      <canvas ref={canvas} width={SIZE} height={SIZE} role="img" aria-label="Game board" onPointerDown={(e) => (touch.current = [e.clientX, e.clientY])} onPointerUp={swipe} />
      {children}
      {roundId && waiting && <p className="resume" role="status">Get ready, your round continues</p>}
      {roundId && <div className="dpad" role="group" aria-label="Steer the snake">{key('up', ChevronUp)}{key('right', ChevronRight)}{key('left', ChevronLeft)}{key('down', ChevronDown)}</div>}
    </div>
  );
}
