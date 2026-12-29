// SAMPLE report history. Replace dayRecord() and hourRows() with your server's data;
// getReport() and the Reports screen can stay as they are.
// In live mode setRange() moves these to the server's dates.
const live = Boolean(import.meta.env.VITE_API_URL);
// Use stable local YYYY-MM-DD, including in Android WebView locales that don't
// produce ISO dates with toLocaleDateString('en-CA').
const dateToLocalISO = (date) => [
  date.getFullYear(),
  String(date.getMonth() + 1).padStart(2, '0'),
  String(date.getDate()).padStart(2, '0')
].join('-');
const deviceDay = dateToLocalISO(new Date());
const defaultStart = dateToLocalISO(new Date(Date.now() - 365 * 86400000));
export let TODAY = live ? deviceDay : '2026-12-14';
export let FIRST_DAY = live ? defaultStart : '2026-09-16';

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

const listMonths = () => [...new Set(daysBetween(FIRST_DAY, TODAY).map((d) => d.slice(0, 7)))]
  .map((value) => ({ value, label: format(`${value}-01`, { month: 'long', year: 'numeric' }) }));
export let months = listMonths();

export function setRange(today, firstDay) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today || '') ||
      !/^\d{4}-\d{2}-\d{2}$/.test(firstDay || '') ||
      firstDay > today) return;
  if (today === TODAY && firstDay === FIRST_DAY) return;
  TODAY = today;
  FIRST_DAY = firstDay;
  months = listMonths();
}

// The chosen dates and title. Returns null when the dates are not usable.
export function describe(mode, { day, month, from, to }) {
  const inRange = (d) => d >= FIRST_DAY && d <= TODAY;
  if (mode === 'Day') return inRange(day) ? { mode, days: [day], title: long(day), column: 'Time' } : null;
  if (mode === 'Month') {
    const days = daysBetween(FIRST_DAY, TODAY).filter((d) => d.startsWith(month));
    const found = months.find((m) => m.value === month);
    return found ? { mode, days, title: found.label, column: 'Date' } : null;
  }
  if (!inRange(from) || !inRange(to) || from > to) return null;
  return { mode, days: daysBetween(from, to), title: `${long(from)} to ${long(to)}`, column: 'Date' };
}

// Adds the server's rows (live mode) to the description of the chosen dates.
export function fromServer(choice, data) {
  if (!data || !Array.isArray(data.rows) || !data.totals || !Array.isArray(data.reasons)) throw new Error('Report data is unavailable for this period.');
  const rows = data.rows.map((r) => ({ ...r, label: choice.mode === 'Day' ? r.key : short(r.key) }));
  return { ...choice, rows, totals: data.totals, reasons: data.reasons, source: data.source, rowKind: data.row_kind, coverage: data.coverage };
}

// DEMO report built from the sample history.
export function sampleReport(mode, params, reasons) {
  const choice = describe(mode, params);
  if (!choice) return null;
  const { days } = choice;
  const day = days[0];
  const records = days.map(dayRecord);
  const total = (key) => round(records.reduce((sum, r) => sum + r[key], 0));
  return {
    ...choice,
    rows: mode === 'Day' ? hourRows(day) : records.map((r) => ({ key: r.date, label: short(r.date), tonnes: r.tonnes, down: r.down, target: DAY_TARGET })),
    totals: { tonnes: total('tonnes'), run: total('run'), down: total('down') },
    reasons,
  };
}

