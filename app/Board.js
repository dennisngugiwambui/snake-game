'use client';
import { useEffect, useRef, useState } from 'react';
import { ArrowUp, ArrowDown, ArrowLeft, ArrowRight } from 'lucide-react';

const N = 17;
const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right' };
const initial = [[8, 8], [7, 8], [6, 8]];
const place = (snake) => {
  let f;
  do f = [Math.floor(Math.random() * N), Math.floor(Math.random() * N)];
  while (snake.some(([x, y]) => x === f[0] && y === f[1]));
  return f;
};

/** Walls wrap and the snake may cross itself: only poison ends a round. */
export default function Board({ playing, foods, onEat }) {
  const canvas = useRef(null);
  const game = useRef({ snake: initial, dir: 'right', next: 'right', food: [12, 8], busy: false, moving: false });
  const eat = useRef(onEat); eat.current = onEat;
  const count = useRef(foods); count.current = foods;
  const [moving, setMoving] = useState(false);

  const steer = (d) => {
    const g = game.current, [x, y] = DIRS[d], [cx, cy] = DIRS[g.dir];
    if (!playing || (x === -cx && y === -cy)) return;
    g.next = d; g.moving = true; setMoving(true);
  };
  const steerRef = useRef(steer); steerRef.current = steer;

  const draw = () => {
    const c = canvas.current; if (!c) return;
    const g = game.current, ctx = c.getContext('2d'), s = c.width / N;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = 'rgba(148,163,184,.07)';
    for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) if ((x + y) % 2) ctx.fillRect(x * s, y * s, s, s);
    const [fx, fy] = g.food;
    ctx.save(); ctx.shadowColor = '#fbbf24'; ctx.shadowBlur = 24; ctx.fillStyle = '#fbbf24';
    ctx.beginPath(); ctx.arc((fx + 0.5) * s, (fy + 0.5) * s, s * 0.34, 0, 7); ctx.fill(); ctx.restore();
    g.snake.forEach(([x, y], i) => {
      ctx.fillStyle = `hsl(${150 + i * 2} 80% ${Math.max(32, 62 - i * 1.5)}%)`;
      ctx.beginPath(); ctx.roundRect(x * s + 2, y * s + 2, s - 4, s - 4, i ? s * 0.28 : s * 0.42); ctx.fill();
    });
    const [hx, hy] = g.snake[0], [dx, dy] = DIRS[g.dir];
    ctx.fillStyle = '#04120c';
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.arc((hx + 0.5 + dx * 0.18 - dy * side * 0.18) * s, (hy + 0.5 + dy * 0.18 + dx * side * 0.18) * s, s * 0.08, 0, 7); ctx.fill();
    }
  };

  useEffect(() => {
    if (playing) Object.assign(game.current, { snake: initial, dir: 'right', next: 'right', food: place(initial), busy: false, moving: false });
    setMoving(false); draw();
    if (!playing) return;
    const key = (e) => { const d = KEYS[e.key]; if (d && !e.target.closest('input')) { e.preventDefault(); steerRef.current(d); } };
    addEventListener('keydown', key);
    const timer = setInterval(async () => {
      const g = game.current;
      if (!g.moving || g.busy) return;
      g.dir = g.next;
      const [dx, dy] = DIRS[g.dir], [hx, hy] = g.snake[0];
      const head = [(hx + dx + N) % N, (hy + dy + N) % N];
      const ate = head[0] === g.food[0] && head[1] === g.food[1];
      g.snake = [head, ...(ate ? g.snake : g.snake.slice(0, -1))];
      if (ate) {
        g.busy = true; // the server decides if this food was poisoned
        const ok = await eat.current(count.current + 1);
        g.food = place(g.snake); g.busy = false;
        if (!ok) g.moving = false, setMoving(false);
      }
      draw();
    }, 130);
    return () => { clearInterval(timer); removeEventListener('keydown', key); };
  }, [playing]);

  const touch = useRef(null);
  const swipe = (e) => {
    const t = touch.current; if (!t) return;
    const dx = e.clientX - t[0], dy = e.clientY - t[1];
    if (Math.max(Math.abs(dx), Math.abs(dy)) > 24) steer(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up');
  };
  const Key = ({ d, Icon }) => (
    <button className={`key ${d}`} aria-label={d} disabled={!playing} onPointerDown={() => steer(d)} onClick={(e) => e.detail === 0 && steer(d)}><Icon size={28} strokeWidth={2.5} /></button>
  );
  return (
    <>
      <div className={`board ${playing ? 'live' : ''}`}>
        <canvas ref={canvas} width={680} height={680} role="img" aria-label="Game board" onPointerDown={(e) => (touch.current = [e.clientX, e.clientY])} onPointerUp={swipe} />
        {playing && !moving && <div className="hint"><ArrowUp /><div><ArrowLeft /><ArrowDown /><ArrowRight /></div></div>}
      </div>
      <div className="dpad"><Key d="up" Icon={ArrowUp} /><Key d="left" Icon={ArrowLeft} /><Key d="down" Icon={ArrowDown} /><Key d="right" Icon={ArrowRight} /></div>
    </>
  );
}
