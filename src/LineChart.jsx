import { useState } from 'preact/hooks';
// Two-line chart (actual and target) with a shaded band on the period with most downtime.
const W = 340;
const H = 230;
const LEFT = 38;
const RIGHT = 10;
const TOP = 20;
const BOTTOM = 24;

export function niceMax(value) {
  if (!Number.isFinite(value) || value <= 0) return 5;
  // Five horizontal intervals: choose round 1, 2, 5 × power-of-ten ticks.
  const rawStep = value / 5;
  const power = 10 ** Math.floor(Math.log10(rawStep));
  const niceStep = [1, 2, 5, 10].find(n => n * power >= rawStep) * power;
  return niceStep * 5;
}

export default function LineChart({ rows }) {
  const [selected, setSelected] = useState(null);
  const max = niceMax(Math.max(0, ...rows.flatMap((r) => [r.tonnes || 0, r.target || 0])) * 1.05);
  const width = W - LEFT - RIGHT;
  const height = H - TOP - BOTTOM;
  const x = (i) => LEFT + (rows.length === 1 ? width / 2 : (i * width) / (rows.length - 1));
  const y = (v) => TOP + height - (v / max) * height;
  const line = (key) => rows.map((r, i) => `${x(i)},${y(r[key])}`).join(' ');
  const worst = rows.reduce((best, r, i) => (r.down > rows[best].down ? i : best), 0);
  const gap = Math.max(1, Math.ceil(rows.length / 5));
  const band = Math.max(8, width / Math.max(rows.length - 1, 1) / 2);
  const bandX = Math.max(LEFT, Math.min(x(worst) - band / 2, W - RIGHT - band));
  const dots = rows.length <= 12;

  return (
    <svg class="linechart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Production against target.${rows[worst].down > 0 ? ` Most downtime: ${rows[worst].label}.` : ''}`}>
      <text x="4" y="11">Tonnes</text>
      {rows[worst].down > 0 && <rect class="band" x={bandX} y={TOP} width={band} height={height} />}
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <g key={i}>
          <line class="gridline" x1={LEFT} x2={W - RIGHT} y1={y((max * i) / 5)} y2={y((max * i) / 5)} />
          <text x={LEFT - 5} y={y((max * i) / 5) + 3} text-anchor="end">{Math.round((max * i) / 5)}</text>
        </g>
      ))}
      {rows.map((r, i) => (i % gap === 0 ? <text key={r.key} x={x(i)} y={H - 8} text-anchor="middle">{r.label}</text> : null))}
      <polyline class="target" points={line('target')} />
      <polyline class="actual" points={line('tonnes')} />
      {dots && rows.map((r, i) => (
        <g key={r.key}>
          <circle class="target" cx={x(i)} cy={y(r.target)} r="2.5" />
          <circle class="actual" cx={x(i)} cy={y(r.tonnes)} r="3" />
        </g>
      ))}
      {rows.map((r, i) => (
        <g key={r.key}>
          <circle cx={x(i)} cy={y(r.tonnes || 0)} r="11" fill="transparent" stroke="none"
            role="button" tabIndex="0"
            aria-label={`${r.label}: ${r.tonnes} tonnes, target ${r.target} tonnes`}
            onClick={() => setSelected(i)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelected(i); } }} />
        </g>
      ))}
      {selected != null && rows[selected] && (
        <g class="chart-tooltip" pointer-events="none">
          <rect x={Math.max(LEFT + 4, Math.min(W - RIGHT - 124, x(selected) - 62))} y={TOP + 2} width="124" height="39" rx="7" />
          <text x={Math.max(LEFT + 9, Math.min(W - RIGHT - 119, x(selected) - 57))} y={TOP + 17}>{rows[selected].label}: {rows[selected].tonnes} t</text>
          <text x={Math.max(LEFT + 9, Math.min(W - RIGHT - 119, x(selected) - 57))} y={TOP + 32}>Target: {rows[selected].target} t</text>
        </g>
      )}
    </svg>
  );
}
