// SAMPLE report history. Replace dayRecord() and hourRows() with your server's data;
// getReport() and the Reports screen can stay as they are.
export const TODAY = '2026-12-14';
export const FIRST_DAY = '2026-09-16';

const DAY_TARGET = 1200;
const HOUR_TARGET = 150;
const MS_PER_DAY = 86400000;

const toTime = (iso) => Date.parse(`${iso}T00:00:00Z`);
const toIso = (time) => new Date(time).toISOString().slice(0, 10);
const format = (iso, options) => new Date(toTime(iso)).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });
const short = (iso) => format(iso, { day: '2-digit', month: 'short' });
const long = (iso) => format(iso, { day: '2-digit', month: 'short', year: 'numeric' });
const round = (n) => Math.round(n * 10) / 10;

function dayRecord(date) {
  if (date === TODAY) return { date, tonnes: 820, run: 4.2, down: 0.7 };
  const n = toTime(date) / MS_PER_DAY;
  const down = round(0.4 + ((n * 7) % 17) / 10);
  return { date, tonnes: 1210 - Math.round(down * 110) + ((n * 37) % 120), run: round(8 - down), down };
}

function hourRows(date) {
  const day = dayRecord(date);
  const today = date === TODAY;
  const shares = today ? [180, 210, 195, 235] : [9, 11, 12, 13, 10, 12, 11, 10];
  const sum = shares.reduce((a, b) => a + b, 0);
  let left = day.tonnes;
  let downLeft = day.down;
  return shares.map((share, i) => {
    const last = i === shares.length - 1;
    const tonnes = last ? left : Math.round((day.tonnes * share) / sum);
    const down = last ? round(downLeft) : Math.min(round(downLeft), round(day.down / shares.length));
    left -= tonnes;
    downLeft -= down;
    const label = `${String((today ? 10 : 9) + i).padStart(2, '0')}:00`;
    return { key: label, label, tonnes, down, target: HOUR_TARGET };
  });
}

export function daysBetween(from, to) {
  const list = [];
  for (let t = toTime(from); t <= toTime(to); t += MS_PER_DAY) list.push(toIso(t));
  return list;
}

export const months = [...new Set(daysBetween(FIRST_DAY, TODAY).map((d) => d.slice(0, 7)))]
  .map((value) => ({ value, label: format(`${value}-01`, { month: 'long', year: 'numeric' }) }));

// Returns null when the chosen dates are not usable.
export function getReport(mode, { day, month, from, to }) {
  const inRange = (d) => d >= FIRST_DAY && d <= TODAY;
  let days;
  let title;
  if (mode === 'Day') {
    if (!inRange(day)) return null;
    days = [day];
    title = long(day);
  } else if (mode === 'Month') {
    days = daysBetween(FIRST_DAY, TODAY).filter((d) => d.startsWith(month));
    title = months.find((m) => m.value === month).label;
  } else {
    if (!inRange(from) || !inRange(to) || from > to) return null;
    days = daysBetween(from, to);
    title = `${long(from)} to ${long(to)}`;
  }
  const records = days.map(dayRecord);
  const total = (key) => round(records.reduce((sum, r) => sum + r[key], 0));
  const hourly = mode === 'Day';
  return {
    mode,
    title,
    days,
    column: hourly ? 'Time' : 'Date',
    rows: hourly ? hourRows(day) : records.map((r) => ({ key: r.date, label: short(r.date), tonnes: r.tonnes, down: r.down, target: DAY_TARGET })),
    totals: { tonnes: total('tonnes'), run: total('run'), down: total('down') },
  };
}
