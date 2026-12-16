import { useEffect, useState } from 'preact/hooks';
import { ArrowDown, ArrowUp, ArrowUpDown, Download, ChevronLeft, ChevronRight } from 'lucide-preact';
import { Screen, Metric } from './screens';
import LineChart from './LineChart';
import { describe, fromServer, sampleReport, months, TODAY, FIRST_DAY } from './reportData';
import { reasons, isSample, status } from './data';
import { getReportData } from './api';
import { downloadReport } from './report';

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
    let stopped = false;
    const [, start, end] = key.split('|');
    const load = () => getReportData(mode, start, end)
      .then((data) => { if (!stopped) setResult({ key, data }); })
      .catch((e) => { if (!stopped) setResult({ key, error: e.message }); });
    load();
    const timer = setInterval(load, 30000);
    return () => { stopped = true; clearInterval(timer); };
  }, [key]);
  if (isSample) {
    const report = sampleReport(mode, params, reasons);
    return { report, message: report ? '' : 'invalid' };
  }
  if (!choice) return { report: null, message: 'invalid' };
  if (result.key !== key) return { report: null, message: 'Loading report...' };
  if (result.error) return { report: null, message: result.error };
  try {
    return { report: fromServer(choice, result.data), message: '' };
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
  const sorted = report && [...report.rows].sort((a, b) => {
    const order = a[sort.by] < b[sort.by] ? -1 : a[sort.by] > b[sort.by] ? 1 : 0;
    return sort.up ? order : -order;
  });

  const [downloading, setDownloading] = useState(false);
  const download = async () => {
    if (!report || downloading) return;
    setDownloading(true);
    setError('');
    setDownloadMessage('');
    try {
      const destination = await downloadReport(report, sorted);
      setDownloadMessage(`PDF saved: ${destination}`);
    } catch (e) {
      setError(e?.message || 'Could not save or open the PDF.');
    } finally {
      setDownloading(false);
    }
  };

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
    <Screen title="Reports" sub="Day, month or your own dates">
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
          <div class="grid3">
            <Metric label="Production" value={report.totals.tonnes >= 10000 ? `${(report.totals.tonnes / 1000).toFixed(1)}k` : report.totals.tonnes.toLocaleString('en-US')} unit="t" note={periodNote} />
            <Metric label="Runtime" value={report.totals.run} unit="h" note={periodNote} />
            <Metric label="Downtime" value={report.totals.down} unit="h" note={periodNote} />
          </div>

          <Tabs small items={['Graph', 'List']} value={view} onChange={setView} />

          {view === 'Graph' ? (
            <>
              <div class="card">
                <h2>Production and target</h2>
                {report.rows.length ? <LineChart rows={report.rows} /> : <p class="muted">No data for these dates.</p>}
                <div class="legend">
                  <span><i class="key-band" />Most downtime</span>
                  <span><i class="key-actual" />Production</span>
                  <span><i class="key-target" />Target</span>
                </div>
              </div>
              <div class="card">
                <h2>Downtime reasons</h2>
                {!report.reasons.length && <span class="muted">No downtime recorded.</span>}
                {report.reasons.map(([name, p]) => (
                  <div class="reason" key={name}><div class="row"><span>{name}</span><b>{p}%</b></div><div class="bar thin"><div style={{ width: `${p}%` }} /></div></div>
                ))}
              </div>
            </>
          ) : (
            <div class="card flush">
              <table>
                <thead><tr>{header('key', report.column)}{header('tonnes', 'Tonnes')}{header('down', 'Downtime (h)')}</tr></thead>
                <tbody>
                  {sorted.map((r) => (
                    <tr key={r.key}><td>{r.label}</td><td><b>{r.tonnes.toLocaleString('en-US')}</b></td><td>{r.down}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {status.cloudMode && <p class="muted">These reports use the existing server report endpoint. Historical factory telemetry is not yet confirmed; displayed figures must not be treated as verified production data.</p>}
          {error && <p class="bad" role="alert">{error}</p>}
          {downloadMessage && <p class="download-success" role="status">{downloadMessage}</p>}
          <button type="button" class="dark" onClick={download} disabled={downloading}><Download size={18} aria-hidden="true" /> {downloading ? 'Preparing PDF…' : 'Download & Open PDF'}</button>
        </>
      )}
    </Screen>
  );
}
