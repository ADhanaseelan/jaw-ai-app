// Two-line chart (actual and target) with a shaded band on the period with most downtime.
const W = 340;
const H = 230;
const LEFT = 38;
const RIGHT = 10;
const TOP = 20;
const BOTTOM = 24;

export function niceMax(value) {
  const step = 10 ** Math.floor(Math.log10(value)) / 2;
  return Math.ceil(value / step) * step;
}

export default function LineChart({ rows }) {
  const max = niceMax(Math.max(...rows.flatMap((r) => [r.tonnes, r.target])) * 1.05);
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
      {[0, 1, 2, 3, 4].map((i) => (
        <g key={i}>
          <line class="gridline" x1={LEFT} x2={W - RIGHT} y1={y((max * i) / 4)} y2={y((max * i) / 4)} />
          <text x={LEFT - 5} y={y((max * i) / 4) + 3} text-anchor="end">{Math.round((max * i) / 4)}</text>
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
    </svg>
  );
}
