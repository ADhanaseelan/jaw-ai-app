import { useEffect, useState } from 'preact/hooks';
import { ArrowDown, ArrowUp, ArrowUpDown, Download } from 'lucide-preact';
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
  return { report: fromServer(choice, result.data), message: '' };
}

const DateField = ({ label, value, onChange }) => (
  <label class="date">{label}
    <input type="date" min={FIRST_DAY} max={TODAY} value={value} onInput={(e) => onChange(e.currentTarget.value)} />
  </label>
);

export default function Reports() {
  const [mode, setMode] = useState('Day');
  const [view, setView] = useState('Graph');
  const [day, setDay] = useState(TODAY);
  const [month, setMonth] = useState(TODAY.slice(0, 7));
  const [from, setFrom] = useState(() => (`${TODAY.slice(0, 7)}-01` < FIRST_DAY ? FIRST_DAY : `${TODAY.slice(0, 7)}-01`));
  const [to, setTo] = useState(TODAY);
  const [sort, setSort] = useState({ by: 'key', up: true });
  const [error, setError] = useState('');
  const [downloadMessage, setDownloadMessage] = useState('');

  const { report, message } = useReport(mode, { day, month, from, to });
  const sorted = report && [...report.rows].sort((a, b) => {
    const order = a[sort.by] < b[sort.by] ? -1 : a[sort.by] > b[sort.by] ? 1 : 0;
    return sort.up ? order : -order;
  });

  const download = async () => {
    setError('');
    setDownloadMessage('');
    try {
      const destination = await downloadReport(report, sorted);
      setDownloadMessage(`PDF saved: ${destination}`);
    } catch (e) {
      setError(e?.message || 'Could not save the PDF. Try again.');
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
        {mode === 'Day' && <DateField label="Date" value={day} onChange={setDay} />}
        {mode === 'Month' && (
          <label class="date">Month
            <select value={month} onChange={(e) => setMonth(e.currentTarget.value)}>
              {months.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </select>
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
            <Metric label="Production" value={report.totals.tonnes >= 10000 ? `${(report.totals.tonnes / 1000).toFixed(1)}k` : report.totals.tonnes.toLocaleString('en-US')} unit="t" note="total" />
            <Metric label="Runtime" value={report.totals.run} unit="h" note="total" />
            <Metric label="Downtime" value={report.totals.down} unit="h" note="total" />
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

          {status.cloudMode && <p class="muted">Report data currently comes from the legacy backend report endpoint; original plant history is not yet verified.</p>}
          {error && <p class="bad" role="alert">{error}</p>}
          {downloadMessage && <p class="download-success" role="status">{downloadMessage}</p>}
          <button type="button" class="dark" onClick={download}><Download size={18} aria-hidden="true" /> Save PDF to Downloads</button>
        </>
      )}
    </Screen>
  );
}
