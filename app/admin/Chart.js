'use client';
import { useState } from 'react';
import { ksh, kshShort } from '../api';

// Validated against the dark card surface (dataviz six checks).
const SERIES = [['deposits', 'Deposits', '#3987e5'], ['staked', 'Stakes', '#d95926'], ['paid', 'Payouts', '#199e70']];
const label = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-KE', { day: 'numeric', month: 'short' });
const nice = (v) => { const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 5, 10].map((m) => m * p).find((m) => m >= v); };

export default function Chart({ data }) {
  const [hover, setHover] = useState(null), [table, setTable] = useState(false);
  const W = 720, H = 240, L = 62, B = 26, T = 10;
  const max = nice(Math.max(10000, ...data.flatMap((d) => SERIES.map(([k]) => d[k]))));
  const group = (W - L) / data.length, bar = Math.min(11, (group - 8) / 3 - 2);
  const y = (v) => T + (H - T - B) * (1 - v / max);
  const column = (x, v) => { const top = y(v), base = y(0), r = Math.min(4, base - top, bar / 2); return v ? `M${x},${base}V${top + r}Q${x},${top} ${x + r},${top}H${x + bar - r}Q${x + bar},${top} ${x + bar},${top + r}V${base}Z` : ''; };
  return (
    <section className="card">
      <div className="card-head">
        <div><h2>Money flow</h2><p className="muted">Real wallet, last {data.length} days</p></div>
        <div className="legend">{SERIES.map(([k, name, color]) => <span key={k}><i style={{ background: color }} />{name}</span>)}<button className="btn sm ghost" onClick={() => setTable(!table)}>{table ? 'Show chart' : 'Show table'}</button></div>
      </div>
      {table ? (
        <div className="scroll"><table><thead><tr><th>Day</th>{SERIES.map(([k, n]) => <th key={k} className="num">{n}</th>)}</tr></thead>
          <tbody>{data.map((d) => <tr key={d.day}><td>{label(d.day)}</td>{SERIES.map(([k]) => <td key={k} className="num">{ksh(d[k])}</td>)}</tr>)}</tbody></table></div>
      ) : (
        <div className="chart" onMouseLeave={() => setHover(null)}>
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Deposits, stakes and payouts by day">
            {[0, 0.5, 1].map((f) => <g key={f}><line x1={L} x2={W} y1={y(max * f)} y2={y(max * f)} /><text x={L - 8} y={y(max * f) + 4} textAnchor="end">{kshShort(max * f).replace('KSh ', '')}</text></g>)}
            {data.map((d, i) => (
              <g key={d.day} onMouseEnter={() => setHover(i)} onClick={() => setHover(i)}>
                <rect x={L + i * group} y={T} width={group} height={H - T - B} className={hover === i ? 'hit on' : 'hit'} />
                {SERIES.map(([k, , color], s) => <path key={k} d={column(L + i * group + (group - bar * 3 - 4) / 2 + s * (bar + 2), d[k])} fill={color} />)}
                {(data.length - 1 - i) % 3 === 0 && <text x={L + i * group + group / 2} y={H - 8} textAnchor="middle">{label(d.day)}</text>}
              </g>
            ))}
          </svg>
          {hover !== null && (
            <div className="tooltip" style={{ left: `${Math.min(78, Math.max(12, ((L + hover * group + group / 2) / W) * 100))}%` }}>
              <b>{label(data[hover].day)}</b>{SERIES.map(([k, name, color]) => <span key={k}><i style={{ background: color }} />{name}<em>{ksh(data[hover][k])}</em></span>)}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
