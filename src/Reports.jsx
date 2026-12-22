import { useEffect, useRef, useState } from 'preact/hooks';
import { ArrowDown, ArrowUp, ArrowUpDown, Download, ChevronLeft, ChevronRight, FileText, FileSpreadsheet, Share2, ExternalLink, X } from 'lucide-preact';
import { Screen, Metric } from './screens';
import LineChart from './LineChart';
import { describe, fromServer, sampleReport, months, TODAY, FIRST_DAY } from './reportData';
import { reasons, isSample, status, machine, alerts } from './data';
import { getReportData } from './api';
import { downloadReport } from './report';
import { snapshotReport } from './reportExportData.js';

const Tabs = ({ items, value, onChange, small }) => (
  <div class={small ? 'segment' : 'grid3'}>
    {items.map((item) => (
      <button type="button" key={item} class={item === value ? 'tab on' : 'tab'} aria-pressed={item === value} onClick={() => onChange(item)}>{item}</button>
    ))}
  </div>
);

// Demo: built on the phone. Live: fetched from the server and refreshed every 30 seconds.
function useReport(mode, params) {
  const [result, setResult] = useState({});
  const choice = isSample ? null : describe(mode, params);
  const key = choice ? `${mode}|${choice.days[0]}|${choice.days[choice.days.length - 1]}` : '';
  useEffect(() => {
    if (!key) return undefined;
    let stopped = false, loading = false;
    const controller = new AbortController();
    const [, start, end] = key.split('|');
    const load = async () => {
      if (loading) return;
      loading = true;
      try {
        const data = await getReportData(mode, start, end, controller.signal);
        if (!stopped) setResult({ key, data });
      } catch (e) {
        if (!stopped) setResult(prev => ({ key, data: prev.key === key && ![401,403].includes(e.status) ? prev.data : null, error: e.message }));
      } finally { loading = false; }
    };
    load();
    const timer = setInterval(load, 30000);
    return () => { stopped = true; controller.abort(); clearInterval(timer); };
  }, [key]);
  if (isSample) {
    const report = sampleReport(mode, params, reasons);
    return { report, message: report ? '' : 'invalid' };
  }
  if (!choice) return { report: null, message: 'invalid' };
  if (result.key !== key) return { report: null, message: 'Loading report...' };
  if (result.error && !result.data) return { report: null, message: result.error };
  try {
    return { report: fromServer(choice, result.data), message: result.error ? 'Refresh unavailable · showing last retrieved report.' : '' };
  } catch (error) {
    return { report: null, message: error?.message || 'Report unavailable.' };
  }
}

const DateField = ({ label, value, onChange }) => (
  <label class="date">{label}
    <input type="date" min={FIRST_DAY} max={TODAY} value={value}
      onInput={(e) => { if (e.currentTarget.value) onChange(e.currentTarget.value); }}
      onChange={(e) => { if (e.currentTarget.value) onChange(e.currentTarget.value); }} />
  </label>
);

export default function Reports() {
  const [mode, setMode] = useState('Day');
  const [view, setView] = useState('Graph');
  const [day, setDay] = useState(TODAY);
  const moveDay = (diff) => {
    const [year, month, date] = day.split('-').map(Number);
    const next = new Date(Date.UTC(year, month - 1, date + diff)).toISOString().slice(0, 10);
    if (next >= FIRST_DAY && next <= TODAY) setDay(next);
  };
  const [month, setMonth] = useState(TODAY.slice(0, 7));
  const [from, setFrom] = useState(() => (`${TODAY.slice(0, 7)}-01` < FIRST_DAY ? FIRST_DAY : `${TODAY.slice(0, 7)}-01`));
  const [to, setTo] = useState(TODAY);
  // Read selected dates only AFTER their state hooks initialize. Earlier ordering
  // crashed Month and Custom tabs with a temporal-dead-zone ReferenceError.
  const periodNote = mode === 'Day' ? (day === TODAY ? 'today' : day)
    : mode === 'Month' ? (months.find(m => m.value === month)?.label || month)
    : `${from} to ${to}`;
  const [sort, setSort] = useState({ by: 'key', up: true });
  const [error, setError] = useState('');
  const [downloadMessage, setDownloadMessage] = useState('');

  const { report, message } = useReport(mode, { day, month, from, to });
  const metricValue = key => {
    const value = report?.totals?.[key];
    return Number.isFinite(value) ? value.toLocaleString('en-US', {maximumFractionDigits: 2}) : '—';
  };
  const metricNote = key => {
    const c = report?.coverage;
    if (!c) return periodNote;
    return c.metric_days?.[key] < c.days ? c.metric_days[key] + '/' + c.days + ' days recorded' : periodNote;
  };
  const sorted = report && [...report.rows].sort((a, b) => {
    const order = a[sort.by] < b[sort.by] ? -1 : a[sort.by] > b[sort.by] ? 1 : 0;
    return sort.up ? order : -order;
  });

  const [exportData, setExportData] = useState(null);
  const [format, setFormat] = useState('pdf');
  const [downloading, setDownloading] = useState(false);
  const busyRef = useRef(false);
  const exportFocus = useRef(null);
  const beginExport = () => {
    if (!report || busyRef.current) return;
    const c = report.coverage;
    const source = isSample || status.simulated ? 'Demo or simulated data' :
      'Plant snapshots: latest reported daily totals. ' + (c ? c.observed_days + '/' + c.days + ' days recorded. ' : '') +
      (report.rowKind === 'cumulative' ? 'Hourly rows are cumulative. ' : '') + (message ? 'Last retrieved report. ' : '') + 'Missing readings are unavailable.';
    setExportData(snapshotReport(report, sorted, machine, alerts, source, isSample));
    setFormat('pdf');
    setError('');
    setDownloadMessage('');
  };
  const closeExport = () => { if (!busyRef.current) { setExportData(null); setError(''); } };
  useEffect(() => {
    if (!exportData) return undefined;
    exportFocus.current?.focus();
    const escape = e => { if (e.key === 'Escape') closeExport(); };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [exportData]);
  const download = async action => {
    if (!exportData || busyRef.current) return;
    busyRef.current = true;
    setDownloading(true);
    setError('');
    try {
      const result = await downloadReport(exportData, format, action);
      setDownloadMessage('Saved: ' + result.location + '/' + result.filename +
        (result.opened ? ' · opened' : result.shared ? ' · share sheet opened' : ''));
      setExportData(null);
    } catch (e) {
      setError(e?.message || 'Could not save the report.');
    } finally {
      busyRef.current = false;
      setDownloading(false);
    }
  };
  const popup = exportData && <div class="report-export-overlay" onClick={e => { if(e.target===e.currentTarget) closeExport(); }}>
    <section class="card report-export-dialog" role="dialog" aria-modal="true" aria-labelledby="report-export-title">
      <div class="row"><h2 id="report-export-title">Download report</h2><button type="button" class="export-close" aria-label="Close download options" disabled={downloading} onClick={closeExport}><X size={20}/></button></div>
      <span class="muted">{exportData.title} · {exportData.rows.length} records</span>
      <div class="grid2" role="group" aria-label="Report format">
        <button ref={exportFocus} type="button" class={format==='pdf'?'tab on':'tab'} aria-pressed={format==='pdf'} disabled={downloading} onClick={()=>setFormat('pdf')}><FileText size={20}/> PDF</button>
        <button type="button" class={format==='excel'?'tab on':'tab'} aria-pressed={format==='excel'} disabled={downloading} onClick={()=>setFormat('excel')}><FileSpreadsheet size={20}/> Excel</button>
      </div>
      {error && <p class="bad" role="alert">{error}</p>}
      <button class="dark" type="button" disabled={downloading} onClick={()=>download('open')}><ExternalLink size={18}/> {downloading?'Saving…':'Download & open'}</button>
      <button class="tab export-share" type="button" disabled={downloading} onClick={()=>download('share')}><Share2 size={18}/> Download & share</button>
    </section>
  </div>;

  const header = (by, label) => {
    const active = sort.by === by;
    const SortIcon = !active ? ArrowUpDown : sort.up ? ArrowUp : ArrowDown;
    return (
      <th aria-sort={active ? (sort.up ? 'ascending' : 'descending') : 'none'}>
        <button type="button" class="sort" onClick={() => setSort({ by, up: active ? !sort.up : true })}>{label}<SortIcon size={13} aria-hidden="true" /></button>
      </th>
    );
  };

  return (
    <Screen title="Reports" popup={popup}>
      <Tabs items={['Day', 'Month', 'Custom']} value={mode} onChange={setMode} />

      <div class="card">
        {mode === 'Day' && <div class="day-navigation">
          <button type="button" class="tab day-arrow" aria-label="Previous day" onClick={() => moveDay(-1)} disabled={day <= FIRST_DAY}><ChevronLeft size={20} /></button>
          <DateField label="Date" value={day} onChange={setDay} />
          <button type="button" class="tab day-arrow" aria-label="Next day" onClick={() => moveDay(1)} disabled={day >= TODAY}><ChevronRight size={20} /></button>
        </div>}
        {mode === 'Month' && (
          <label class="date">Month
            <input type="month" min={FIRST_DAY.slice(0, 7)} max={TODAY.slice(0, 7)}
              value={month} onInput={(e) => { if (e.currentTarget.value) setMonth(e.currentTarget.value); }}
              onChange={(e) => { if (e.currentTarget.value) setMonth(e.currentTarget.value); }} />
          </label>
        )}
        {mode === 'Custom' && (
          <div class="grid2">
            <DateField label="From" value={from} onChange={setFrom} />
            <DateField label="To" value={to} onChange={setTo} />
          </div>
        )}
      </div>

      {!report ? (
        message === 'invalid'
          ? <p class="bad" role="alert">Choose valid dates. “From” must not be after “To”.</p>
          : <p class="muted center" role="status">{message}</p>
      ) : (
        <>
          {message && <p class="muted" role="status">{message}</p>}
          {report.coverage && <div class="card">
            <div class="row"><b>Plant report history</b><span class="muted">{report.coverage.observed_days}/{report.coverage.days} days</span></div>
            <span class="muted">{report.coverage.last_observed ? 'Last recorded: ' + new Date(report.coverage.last_observed).toLocaleString('en-IN', {timeZone:'Asia/Kolkata'}) : 'No saved plant readings for this period.'}</span>
            {report.rowKind === 'cumulative' && <span class="muted">Hourly graph shows recorded daily totals, not hourly production increments.</span>}
          </div>}
          <div class="grid3">
            <Metric label="Production" value={metricValue('tonnes')} unit={Number.isFinite(report.totals.tonnes) ? 't' : ''} note={metricNote('tonnes')} />
            <Metric label="Runtime" value={metricValue('run')} unit={Number.isFinite(report.totals.run) ? 'h' : ''} note={metricNote('run')} />
            <Metric label="Downtime" value={metricValue('down')} unit={Number.isFinite(report.totals.down) ? 'h' : ''} note={metricNote('down')} />
          </div>

          <Tabs small items={['Graph', 'List']} value={view} onChange={setView} />

          {view === 'Graph' ? (
            <>
              <div class="card">
                <div class="row"><h2>Production trend</h2><span class="muted">Tonnes</span></div>
                <LineChart rows={report.rows} cumulative={report.rowKind === 'cumulative'} key={report.days.join('|') + 'production'} />
                {report.rows.some(r => Number.isFinite(r.tonnes) || Number.isFinite(r.target)) && <div class="legend">
                  {report.rowKind !== 'cumulative' && <span><i class="key-band" />Most downtime</span>}
                  <span><i class="key-actual" />Production</span>
                  {report.rows.some(r => Number.isFinite(r.target)) && <span><i class="key-target" />Target</span>}
                </div>}
              </div>
              <div class="card">
                <div class="row"><h2>Downtime trend</h2><span class="muted">Hours</span></div>
                <LineChart rows={report.rows} kind="downtime" cumulative={report.rowKind === 'cumulative'} key={report.days.join('|') + 'downtime'} />
              </div>
              <div class="card">
                <h2>Downtime reasons</h2>
                {!report.reasons.length && <span class="muted">{report.source === 'plant_snapshots' ? 'Downtime reason history unavailable.' : 'No downtime records.'}</span>}
                {report.reasons.map(([name, p]) => (
                  <div class="reason" key={name}><div class="row"><span>{name}</span><b>{p}%</b></div><div class="bar thin"><div style={{ width: `${p}%` }} /></div></div>
                ))}
              </div>
            </>
          ) : (
            <div class="card flush">
              <table>
                <thead><tr>{header('key', report.column)}{header('tonnes', 'Tonnes')}{report.source === 'plant_snapshots' ? header('run', 'Runtime (h)') : header('target', 'Target (t)')}{header('down', 'Downtime (h)')}</tr></thead>
                <tbody>
                  {!sorted.length && <tr><td colSpan="4" class="muted center">No data for these dates.</td></tr>}
                  {sorted.map((r) => (
                    <tr key={r.key}><td>{r.label}</td><td><b>{r.tonnes?.toLocaleString('en-US') ?? '—'}</b></td><td>{(report.source === 'plant_snapshots' ? r.run : r.target)?.toLocaleString('en-US') ?? '—'}</td><td>{r.down ?? '—'}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {downloadMessage && <p class="download-success" role="status">{downloadMessage}</p>}
          <button type="button" class="dark" onClick={beginExport} disabled={downloading}><Download size={18} aria-hidden="true" /> Download report</button>
        </>
      )}
    </Screen>
  );
}

