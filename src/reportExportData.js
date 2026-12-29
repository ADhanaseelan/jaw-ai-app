// Freeze the selected report before the export chooser opens, so a background
// refresh or navigation cannot change the data written to either file.
const text = value => String(value ?? '');
export const FORMAT = {
  pdf: {extension:'pdf', mime:'application/pdf'},
  excel: {extension:'xlsx', mime:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}
};
function periodDay(time) {
  // Source timestamps with a zone are compared in the factory's existing timezone.
  // Old time-only records cannot be attributed to a date and are excluded.
  const raw = text(time);
  if (!/^\d{4}-\d{2}-\d{2}/.test(raw)) return null;
  if (!/(Z|[+-]\d\d:?\d\d)$/i.test(raw)) return raw.slice(0, 10);
  const dt = new Date(raw);
  if (!Number.isFinite(dt.valueOf())) return null;
  const part = new Intl.DateTimeFormat('en-GB', {timeZone:'Asia/Kolkata', year:'numeric', month:'2-digit', day:'2-digit'}).formatToParts(dt);
  const get = k => part.find(p => p.type === k)?.value;
  return [get('year'),get('month'),get('day')].join('-');
}

export function snapshotReport(report, rows, machine, alerts, source, sample = false) {
  const days = new Set(report.days);
  const selectedAlerts = alerts.filter(a => days.has(periodDay(a[0])) || (sample && report.mode === 'Day' && /^\d\d:\d\d$/.test(a[0])));
  return {
    mode: report.mode, title: report.title, days: [...report.days], column: report.column,
    machine: {plant: text(machine.plant), name: text(machine.name)},
    source: text(source), rowKind: report.rowKind, plantHistory: report.source === 'plant_snapshots', totals: {...report.totals},
    rows: rows.map(r => ({...r})), chartRows: report.rows.map(r => ({...r})),
    reasons: report.reasons.map(r => [...r]), alerts: selectedAlerts.map(a => a.slice(0,3)),
    capturedAt: new Date().toISOString()
  };
}

export function reportFilename(snapshot, format, clock = new Date(), nonce = globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2)) {
  const {extension} = FORMAT[format] || {};
  if (!extension) throw Error('Choose PDF or Excel.');
  const day = snapshot.days[0];
  const end = snapshot.days.at(-1);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) throw Error('Invalid report date.');
  const stamp = clock.toISOString().replace(/[:.]/g, '-');
  return 'factorylive-' + snapshot.mode.toLowerCase() + '-' + day + (end !== day ? '_to_' + end : '') + '-' + stamp + '-' + String(nonce).replace(/[^a-z0-9-]/gi,'').slice(0,20) + '.' + extension;
}

export function reportSheets(s) {
  // Missing historical rows are not a measurement of zero production.
  const has = s.rows.length > 0;
  return [
    {name:'Summary', widths:[24,58], rows:[
      ['FactoryLive Report', s.title], ['Plant', s.machine.plant], ['Machine', s.machine.name],
      ['Period', s.days[0] + ' to ' + s.days.at(-1)], ['Captured (UTC)', s.capturedAt],
      ['Source', s.source], ['Production (t)', has ? s.totals.tonnes : null],
      ['Runtime (h)', has ? s.totals.run : null], ['Downtime (h)', has ? s.totals.down : null],
      ['Records', s.rows.length]
    ]},
    {name:'Production', widths:[22,20,20,20], rows:[[s.column, 'Production (t)', s.plantHistory ? 'Runtime (h)' : 'Target (t)', 'Downtime (h)'],
      ...s.rows.map(r=>[r.key,r.tonnes,s.plantHistory ? r.run : r.target,r.down])]},
    {name:'Downtime reasons', widths:[44,20], rows:[['Reason','Share (%)'],...s.reasons]},
    {name:'Available alerts', widths:[30,60,18], rows:[['Time','Alarm name','Type'],...s.alerts]}
  ];
}

