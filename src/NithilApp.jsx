import { useEffect, useRef, useState } from 'preact/hooks';
import { App as NativeApp } from '@capacitor/app';
import { ArrowLeft, Bell, Factory, LayoutGrid, FileText, Settings as SettingsIcon, Plus, ChevronRight, X, Video, User, Moon, Download, LogOut, Clock3, ImagePlus, WifiOff, Filter, Sun, Smartphone, Check, Share2 } from 'lucide-preact';
import { useLiveFleet, useMachineCamera, getMyProfile, updateMyProfile, createPlant, createMachine, fetchReport, emptyFleet } from './liveApi.js';
import { defaultReportFilters, updateReportFilters, reportFilterOptions, makeAdminReportSnapshot, reportProductionLabel } from './adminReportFilters.js';
import { downloadAdminReport, shareAdminReport } from './adminReportExport.js';
import ExportRequests from './ExportRequests.jsx';

const initials = name => (name || '?').split(/[\s._-]+/).filter(Boolean).slice(0, 2).map(s => s[0].toUpperCase()).join('') || '?';
const clean = s => String(s ?? '').replace(/\s+/g, ' ').trim();
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const stateKey = m => (m.state === 'RUNNING' ? 'run' : m.state === 'STOPPED' ? 'stop' : m.state === 'MAINTENANCE' ? 'maint' : 'off');
const stateLabel = { run: 'Running', stop: 'Stopped', maint: 'Maintenance', off: 'Offline' };
const timeOf = t => { try { return new Date(t).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }); } catch { return '—'; } };
const ago = t => { const s = Math.max(0, (Date.now() - new Date(t).getTime()) / 1000); if (!Number.isFinite(s)) return ''; if (s < 90) return 'just now'; if (s < 5400) return Math.round(s / 60) + ' min ago'; if (s < 129600) return Math.round(s / 3600) + ' h ago'; return Math.round(s / 86400) + ' d ago'; };
const hms = v => { const m = /^(\d+):(\d+)/.exec(v || ''); return m ? (+m[1]) * 60 + (+m[2]) : null; };
const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

function allMachines(fleet) { return fleet.plants.flatMap(p => p.machines.map(m => ({ ...m, plantId: p.id, plantName: p.name, client: p.client }))); }
function plantStatus(p) {
  const k = p.machines.map(stateKey);
  if (!k.length || k.every(x => x === 'off')) return 'off';
  if (k.every(x => x === 'run')) return 'run';
  if (k.includes('run')) return 'part';
  return 'stop';
}
function RunStrip({ machine }) {
  // The server reports daily runtime/downtime totals, not an hourly log, so the bar shows today's share.
  const up = hms(machine.runtime), down = hms(machine.downtime);
  const cells = 24;
  if (up == null && down == null) return <div class="nt-strip" aria-label="No runtime data yet">{Array.from({ length: cells }, (_, i) => <i key={i} class="off" style={{ '--i': i }} />)}</div>;
  const total = (up || 0) + (down || 0) || 1;
  const on = Math.round(((up || 0) / total) * cells);
  const bad = Math.min(cells - on, Math.round(((down || 0) / total) * cells));
  return <div class="nt-strip" role="img" aria-label={`Runtime ${machine.runtime || '—'}, downtime ${machine.downtime || '—'} today`}>
    {Array.from({ length: cells }, (_, i) => <i key={i} class={i < on ? 'ok' : i < on + bad ? 'bad' : 'off'} style={{ '--i': i }} />)}
  </div>;
}
const Dot = ({ k }) => <i class={'nt-dot ' + k} />;

function Header({ title, onBack, alerts, account, go, showBell = true }) {
  return <header class="nt-head">
    {onBack ? <button type="button" class="nt-round" aria-label="Back" onClick={onBack}><ArrowLeft size={20} /></button>
      : <><img class="nt-logo on-light" src="./nithil-logo.png" alt="Nithil Innovations" /><img class="nt-logo on-dark" src="./nithil-logo-dark.png" alt="Nithil Innovations" /></>}
    {onBack && <h1 class="nt-head-title">{title}</h1>}
    <span class="nt-spacer" />
    {showBell && <button type="button" class="nt-round" aria-label="Alerts" onClick={() => go('alerts')}><Bell size={20} />{alerts > 0 && <b class="nt-badge" />}</button>}
    <button type="button" class="nt-avatar" aria-label="Profile" onClick={() => go('profile')}>{initials(account.username)}</button>
  </header>;
}

/* ---------- Home ---------- */
function Home({ fleet, go, openMachine }) {
  const ms = allMachines(fleet);
  const run = ms.filter(m => stateKey(m) === 'run').length;
  const stop = ms.filter(m => stateKey(m) === 'stop').length;
  const maint = ms.filter(m => stateKey(m) === 'maint').length;
  const off = ms.filter(m => stateKey(m) === 'off').length;
  const [period, setPeriod] = useState('day');
  const pd = fleet.performance?.[period] || { labels: [], production: [] };
  const bars = (pd.production || []).map(v => (typeof v === 'number' && Number.isFinite(v) ? v : 0));
  const hasBars = (pd.production || []).some(v => typeof v === 'number' && Number.isFinite(v));
  const max = Math.max(1, ...bars);
  const [sheet, setSheet] = useState(false);
  const listed = sheet ? ms.filter(m => stateKey(m) === sheet) : [];
  return <>
    <p class="nt-hello">{greeting()}</p><h1 class="nt-title">Dashboard</h1>
    <div class="nt-kpis"><div class="nt-card"><span>Total plants</span><b>{fleet.plants.length}</b></div><div class="nt-card"><span>Running machines</span><b>{run}</b></div></div>
    <section class="nt-card nt-list-card"><h2>Machine status</h2>
      <StatusDonut parts={[['run', 'Running', run], ['stop', 'Stopped', stop], ['maint', 'Maintenance', maint], ['off', 'Offline', off]]} total={ms.length} run={run}
        onPick={setSheet} />
    </section>
    <section class="nt-card"><div class="nt-card-top"><h2>{period === 'day' ? 'Production today' : 'Production this week'}</h2>
      <div class="nt-seg" role="group" aria-label="Date range">{[['day', 'Today'], ['week', 'Week']].map(([k, l]) => <button type="button" key={k} class={period === k ? 'on' : ''} aria-pressed={period === k} onClick={() => setPeriod(k)}>{l}</button>)}</div></div>
      {hasBars ? <div key={period}><div class="nt-bars" role="img" aria-label="Production by period">{bars.map((v, i) => <i key={i} class={i === bars.length - 1 ? 'last' : ''} style={{ height: Math.max(8, (v / max) * 100) + '%' }} />)}</div>
        <div class="nt-bar-labels">{bars.map((_, i) => <span key={i}>{(bars.length <= 8 || i % 4 === 0 || i === bars.length - 1) ? (pd.labels?.[i] ?? '') : ''}</span>)}</div>
        <small class="nt-muted">tonnes</small></div>
        : <p class="nt-muted">No measured production data for this period.</p>}
    </section>
    <button type="button" class="nt-alert-card" onClick={() => go('alerts')}><Bell size={18} /><span>Alerts today</span><b>{fleet.alerts.length}</b><ChevronRight size={16} /></button>
    {sheet && <Sheet onClose={() => setSheet(false)} title={`${stateLabel[sheet]} machines (${listed.length})`}>
      {listed.length ? listed.map(m => <button type="button" class="nt-sheet-row" key={m.plantId + m.id} onClick={() => { setSheet(false); openMachine(m.plantId, m.id); }}><Dot k={sheet} /><span><b>{m.name}</b><small>{m.plantName}</small></span><ChevronRight size={16} /></button>)
        : <p class="nt-muted">No {stateLabel[sheet].toLowerCase()} machines right now.</p>}
    </Sheet>}
  </>;
}
function StatusDonut({ parts, total, run, onPick }) {
  const shown = parts.filter(([k, , n]) => n > 0 || k === 'run' || k === 'stop' || k === 'off');
  let acc = 0;
  const pct = total ? Math.round((run / total) * 100) : 0;
  return <div class="nt-donut-wrap">
    <div class="nt-donut" role="img" aria-label={`${run} of ${total} machines running`}>
      <svg viewBox="0 0 120 120"><circle class="nt-dn-track" cx="60" cy="60" r="48" pathLength="100" />
        {total > 0 && shown.filter(([, , n]) => n > 0).map(([k, , n], i) => { const len = (n / total) * 100; const off = acc; acc += len;
          return <circle key={k} class={'nt-dn-seg ' + k} cx="60" cy="60" r="48" pathLength="100" style={{ '--len': Math.max(len - 1.2, 0.5), '--off': -off, '--i': i }} />; })}
      </svg>
      <div class="nt-dn-mid"><b>{run}<small>/{total}</small></b><span>{pct}% running</span></div>
      {run > 0 && <i class="nt-dn-pulse" />}
    </div>
    <div class="nt-dn-legend">{shown.map(([k, l, n]) => <button type="button" key={k} onClick={() => onPick(k)}><Dot k={k} /><span>{l}</span><b>{n}</b></button>)}</div>
  </div>;
}
function Sheet({ title, onClose, children }) {
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k); }, []);
  return <div class="nt-scrim" onClick={onClose}><section class="nt-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}><i class="nt-grab" /><h2>{title}</h2>{children}</section></div>;
}

/* ---------- Plants ---------- */
function Plants({ fleet, openPlant }) {
  const [chip, setChip] = useState('all');
  const list = fleet.plants.filter(p => { const s = plantStatus(p); return chip === 'all' || (chip === 'run' ? s === 'run' || s === 'part' : s === 'stop'); });
  return <>
    <h1 class="nt-title">Plants</h1>
    <div class="nt-chips" role="group" aria-label="Filter by status">{[['all', 'All'], ['run', 'Running'], ['stop', 'Stopped']].map(([k, l]) => <button type="button" key={k} class={chip === k ? 'on' : ''} aria-pressed={chip === k} onClick={() => setChip(k)}>{l}</button>)}</div>
    {list.map(p => <button type="button" class="nt-card nt-plant" key={p.id} onClick={() => openPlant(p.id)}>
      <span class={'nt-stripe ' + plantStatus(p)} />
      <span class="nt-thumb">{p.image ? <img src={p.image} alt="" /> : <Factory size={26} />}</span>
      <span class="nt-plant-body"><b>{clean(p.name)}</b><small>{clean(p.client)}{p.district ? ' · ' + clean(p.district) : ''}</small>
        <span class="nt-strip small">{p.machines.map(m => <i key={m.id} class={{ run: 'ok', stop: 'bad', maint: 'warn', off: 'off' }[stateKey(m)]} />)}</span>
        <small class={'nt-status ' + plantStatus(p)}>{{ run: 'All running', part: 'Partly running', stop: 'Stopped', off: 'Offline' }[plantStatus(p)]} · {p.machines.filter(m => stateKey(m) === 'run').length}/{p.machines.length} running</small></span>
    </button>)}
    {!list.length && <p class="nt-muted">{fleet.plants.length ? 'No plants match this filter.' : 'No plants yet. Tap + to add one.'}</p>}
  </>;
}
function PlantDetail({ fleet, plantId, openMachine }) {
  const p = fleet.plants.find(x => x.id === plantId);
  if (!p) return <p class="nt-muted">This plant is no longer available.</p>;
  return <>
    <div class="nt-photo">{p.image ? <img src={p.image} alt={clean(p.client) + ' logo'} /> : <span>No plant photo</span>}</div>
    <p class="nt-meta">{clean(p.client)}{p.district ? ' · ' + clean(p.district) : ''} · Plant ID {p.id}</p>
    <h2 class="nt-section">Machines · today</h2>
    {p.machines.map(m => <button type="button" class="nt-card nt-machine-row" key={m.id} onClick={() => openMachine(p.id, m.id)}>
      <span class="nt-mr-top"><b>{m.name}</b><span class={'nt-state ' + stateKey(m)}><Dot k={stateKey(m)} />{stateLabel[stateKey(m)]}</span><ChevronRight size={16} /></span>
      <RunStrip machine={m} /></button>)}
    {!p.machines.length && <p class="nt-muted">No machines registered for this plant.</p>}
  </>;
}

/* ---------- Machine ---------- */
function Machine({ fleet, plantId, machineId, go }) {
  const p = fleet.plants.find(x => x.id === plantId); const m = p?.machines.find(x => x.id === machineId);
  const frame = useMachineCamera(plantId, machineId);
  if (!m) return <p class="nt-muted">This machine is no longer available.</p>;
  const hz = num(m.hz);
  const pct = hz == null ? 0 : Math.max(0, Math.min(100, (hz / (num(m.targetHz) || 50)) * 100));
  const k = stateKey(m);
  return <>
    <div class="nt-mhead"><span>{clean(p.name)}</span><span class={'nt-state ' + k}><Dot k={k} />{stateLabel[k]}</span></div>
    <button type="button" class="nt-cam" onClick={() => go('camera')} aria-label="Open live camera">
      <span class="nt-live">LIVE</span>{frame ? <img src={frame} alt="Live camera" /> : <span class="nt-cam-empty"><Video size={20} /> {m.online === false ? 'Camera offline' : 'Live camera · tap to expand'}</span>}
    </button>
    <div class="nt-mgrid">
      <div class="nt-card nt-gauge"><div class="nt-ring" style={{ '--p': pct }}><b>{hz == null ? '—' : hz.toFixed(1)}</b><small>Hz</small></div></div>
      <div class="nt-stack"><div class="nt-card"><span>Running today</span><b>{m.runtime || '—'}</b></div><div class="nt-card"><span>Production</span><b>{num(m.production) == null ? '—' : m.production}<small> t</small></b></div></div>
    </div>
    <section class="nt-card"><div class="nt-card-top"><h2>Today</h2><button type="button" class="nt-link" onClick={() => go('history')}>History</button></div><RunStrip machine={m} />
      <p class="nt-note">Runtime {m.runtime || '—'} · Downtime {m.downtime || '—'}</p></section>
    <p class="nt-note">Monitoring only. Start and stop are done on site.</p>
  </>;
}
function Camera({ fleet, plantId, machineId, onClose }) {
  const p = fleet.plants.find(x => x.id === plantId); const m = p?.machines.find(x => x.id === machineId);
  const frame = useMachineCamera(plantId, machineId);
  return <div class="nt-camfull"><div class="nt-camtop"><button type="button" class="nt-round dark" aria-label="Close camera" onClick={onClose}><X size={20} /></button><b>{m?.name || 'Camera'}{m?.cameraId ? ' · ' + m.cameraId : ''}</b><span class="nt-live">LIVE</span></div>
    <div class="nt-camview">{frame ? <img src={frame} alt="Live camera" /> : <span>{m?.online === false ? 'Camera offline' : 'Connecting to camera…'}</span>}</div>
    <p class="nt-camnote">Camera is view only.</p></div>;
}
function History({ fleet, plantId, machineId }) {
  const p = fleet.plants.find(x => x.id === plantId); const m = p?.machines.find(x => x.id === machineId);
  const evs = fleet.alerts.filter(a => a.plantId === plantId && a.machineId === machineId);
  if (!m) return <p class="nt-muted">This machine is no longer available.</p>;
  return <>
    <section class="nt-card"><div class="nt-card-top"><b>Today</b><small>{m.name}</small></div><RunStrip machine={m} /><p class="nt-note">Runtime {m.runtime || '—'} · Downtime {m.downtime || '—'}</p></section>
    <h2 class="nt-section">Events</h2>
    {evs.length ? <section class="nt-card nt-list-card">{evs.map(a => <div class="nt-event" key={a.id}><Clock3 size={18} /><span><b>{a.text}</b><small>{timeOf(a.time)} · {a.severity}</small></span><em>{ago(a.time)}</em></div>)}</section>
      : <p class="nt-muted">No stop events recorded for this machine.</p>}
  </>;
}

/* ---------- Alerts ---------- */
function Alerts({ fleet, openAlert }) {
  const [f, setF] = useState('today');
  const now = Date.now();
  const list = fleet.alerts.filter(a => { const t = new Date(a.time).getTime(); return f === 'today' ? now - t < 86400000 : f === '7' ? now - t < 7 * 86400000 : f === 'stop' ? /stop/i.test(a.text) : /offline|silent|camera/i.test(a.text); }).slice(0, 10);
  const find = a => { const p = fleet.plants.find(x => x.id === a.plantId); return { p, m: p?.machines.find(x => x.id === a.machineId) }; };
  return <>
    <div class="nt-chips" role="group" aria-label="Alert filter">{[['today', 'Today'], ['7', '7 days'], ['stop', 'Stopped'], ['off', 'Offline']].map(([k, l]) => <button type="button" key={k} class={f === k ? 'on' : ''} aria-pressed={f === k} onClick={() => setF(k)}>{l}</button>)}</div>
    {list.map(a => { const { p, m } = find(a); return <button type="button" class={'nt-card nt-alert ' + (a.severity === 'Alarm' ? 'alarm' : 'warn')} key={a.id} onClick={() => openAlert(a)}>
      <span><b>{a.text}</b><small>{[m?.name, p?.name, timeOf(a.time)].filter(Boolean).join(' · ')}</small></span><em>{ago(a.time)}</em></button>; })}
    {!list.length && <p class="nt-muted">No alerts in this period.</p>}
    <p class="nt-note">Latest 10 alerts</p>
  </>;
}
function AlertDetail({ fleet, alert, openMachine, onSeen }) {
  const p = fleet.plants.find(x => x.id === alert.plantId); const m = p?.machines.find(x => x.id === alert.machineId);
  return <>
    <section class="nt-card nt-alert-detail"><i class={alert.severity === 'Alarm' ? 'alarm' : 'warn'} /><h2>{alert.text}</h2><p>{[m?.name, p?.name].filter(Boolean).join(' · ')}</p>
      <dl><div><dt>Raised at</dt><dd>{timeOf(alert.time)}</dd></div><div><dt>Severity</dt><dd>{alert.severity}</dd></div><div><dt>Last feeder</dt><dd>{m && num(m.hz) != null ? m.hz + ' Hz' : '— Hz'}</dd></div><div><dt>Production today</dt><dd>{m && num(m.production) != null ? m.production + ' t' : '— t'}</dd></div></dl></section>
    {m && <button type="button" class="nt-btn" onClick={() => openMachine(p.id, m.id)}>Open machine</button>}
    <button type="button" class="nt-btn ghost" onClick={onSeen}>Mark as seen</button>
  </>;
}

/* ---------- Reports ---------- */
function useReport(fleet) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map(p => [p.type, p.value]));
  const today = fleet.today || parts.year + '-' + parts.month + '-' + parts.day;
  const [range, setRange] = useState(null), [hist, setHist] = useState(null), [err, setErr] = useState(''), [loading, setLoading] = useState(false);
  const [filters, setFilters] = useState(defaultReportFilters);
  useEffect(() => {
    if (!range) return; const c = new AbortController(); setLoading(true); setHist(null); setErr('');
    fetchReport(range.start, range.end, c.signal).then(r => { if (!c.signal.aborted) { setHist(r); setLoading(false); } }).catch(e => { if (!c.signal.aborted) { setErr(e.message); setLoading(false); } });
    return () => c.abort();
  }, [range]);
  const data = range ? (hist || emptyFleet()) : fleet;
  const valid = range ? Boolean(hist) && !loading : fleet.connected;
  const snapshot = makeAdminReportSnapshot(data, filters);
  return { today, range, setRange, filters, setFilters, data, valid, snapshot, loading, err };
}
const fmtDate = d => (d ? d.split('-').reverse().join('-') : '');
function Reports({ r, openFilters, openPreview }) {
  const { snapshot, range, today, valid, loading, err } = r;
  const scope = snapshot.scope.replaceAll(' | ', ' · ');
  return <>
    <h1 class="nt-title">Reports</h1>
    <button type="button" class="nt-card nt-filter-bar" onClick={openFilters}><Filter size={18} /><span><b>{range ? `${fmtDate(range.start)} → ${fmtDate(range.end)}` : 'Today'}</b><small>{scope}</small></span><u>Edit</u></button>
    {loading && <p class="nt-muted" role="status">Loading report…</p>}{err && <p class="nt-err" role="alert">{err}</p>}
    {!valid && !range && <p class="nt-err" role="status">Live data unavailable. Reconnect before exporting.</p>}
    <section class="nt-card nt-list-card">{snapshot.rows.map(row => <div class="nt-rep-row" key={row.plantId + row.machineId}><span><b>{row.machineName}</b><small>{row.plantName}</small></span><span class="nt-rep-val"><b>{reportProductionLabel(row.production)}</b><small>{row.runtime || '—'}</small></span></div>)}
      {!snapshot.rows.length && <p class="nt-muted">No records match these filters.</p>}</section>
    <button type="button" class="nt-btn" disabled={!valid || !snapshot.summary.machineCount} onClick={openPreview}>Preview report</button>
  </>;
}
function FiltersSheet({ r, onClose }) {
  const [start, setStart] = useState(r.range?.start || r.today), [end, setEnd] = useState(r.range?.end || r.today);
  const [f, setF] = useState(r.filters);
  const opts = reportFilterOptions(r.data, f);
  const quick = days => { const d = new Date(r.today + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - (days - 1)); setStart(d.toISOString().slice(0, 10)); setEnd(r.today); };
  const apply = () => { r.setFilters(f); r.setRange(start === r.today && end === r.today ? null : { start, end }); onClose(); };
  const ok = start && end && end >= start && end <= r.today;
  return <Sheet title="Filters" onClose={onClose}>
    <div class="nt-two"><label>From<input type="date" value={start} max={r.today} onInput={e => setStart(e.currentTarget.value)} /></label><label>To<input type="date" value={end} min={start} max={r.today} onInput={e => setEnd(e.currentTarget.value)} /></label></div>
    <div class="nt-chips"><button type="button" onClick={() => quick(1)}>Today</button><button type="button" onClick={() => quick(7)}>7 days</button><button type="button" onClick={() => quick(30)}>30 days</button></div>
    <div class="nt-chips" role="group" aria-label="Report mode">{[['plant', 'Plant-wise'], ['machine', 'Machine-wise'], ['custom', 'Custom']].map(([k, l]) => <button type="button" key={k} class={f.mode === k ? 'on' : ''} aria-pressed={f.mode === k} onClick={() => setF(updateReportFilters(f, 'mode', k))}>{l}</button>)}</div>
    {(f.mode === 'plant' || f.mode === 'custom') && <label class="nt-field">Plant<select value={f.plant} onChange={e => setF(updateReportFilters(f, 'plant', e.currentTarget.value))}><option value="all">All plants</option>{opts.plants.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}</select></label>}
    {(f.mode === 'machine' || f.mode === 'custom') && <label class="nt-field">Machine<select value={f.machine} onChange={e => setF(updateReportFilters(f, 'machine', e.currentTarget.value))}><option value="all">All machines</option>{opts.types.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}{opts.machines.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}</select></label>}
    <div class="nt-two"><button type="button" class="nt-btn ghost" onClick={() => { setF(defaultReportFilters()); setStart(r.today); setEnd(r.today); }}>Reset</button><button type="button" class="nt-btn" disabled={!ok} onClick={apply}>Apply</button></div>
  </Sheet>;
}
function Preview({ r }) {
  const { snapshot, range, today } = r; const [busy, setBusy] = useState(''); const [note, setNote] = useState(null);
  const run = async kind => { if (busy) return; setBusy(kind); setNote(null); try { const res = kind === 'd' ? await downloadAdminReport(snapshot) : await shareAdminReport(snapshot); setNote({ ok: true, t: kind === 'd' ? 'PDF saved: ' + res : res }); } catch (e) { setNote({ ok: false, t: e?.name === 'AbortError' ? 'Share cancelled.' : e.message || 'Could not export the PDF.' }); } finally { setBusy(''); } };
  return <>
    <section class="nt-card nt-paper"><img class="nt-logo on-light" src="./nithil-logo.png" alt="Nithil Innovations" /><img class="nt-logo on-dark" src="./nithil-logo-dark.png" alt="Nithil Innovations" />
      <h2>Production report</h2><p class="nt-note">{range ? fmtDate(range.start) + ' to ' + fmtDate(range.end) : fmtDate(today)} · {snapshot.scope.replaceAll(' | ', ' · ')}</p>
      {snapshot.rows.map(row => <div class="nt-rep-row" key={row.plantId + row.machineId}><span>{row.plantName} · {row.machineName}</span><b>{reportProductionLabel(row.production)}</b></div>)}</section>
    {note && <p class={note.ok ? 'nt-ok' : 'nt-err'} role="status">{note.t}</p>}
    <button type="button" class="nt-btn" disabled={!!busy || !r.valid} onClick={() => run('d')}><Download size={17} />{busy === 'd' ? 'Downloading…' : 'Download PDF'}</button>
    <button type="button" class="nt-btn ghost" disabled={!!busy || !r.valid} onClick={() => run('s')}><Share2 size={17} />{busy === 's' ? 'Sharing…' : 'Share'}</button>
  </>;
}

/* ---------- Settings & account ---------- */
function Settings({ account, theme, go, onLogout }) {
  const [out, setOut] = useState(false);
  const [full, setFull] = useState('');
  useEffect(() => { getMyProfile().then(i => setFull(clean(i.name))).catch(() => {}); }, []);
  const role = account.role === 'admin' ? 'Administrator' : 'Employee';
  return <>
    <h1 class="nt-title">Settings</h1>
    <section class="nt-card nt-me"><span class="nt-avatar big">{initials(full || account.username)}</span><span><b>{full || account.username}</b><small>{account.username} · {role}</small></span></section>
    <section class="nt-card nt-list-card">
      <button type="button" class="nt-row" onClick={() => go('editProfile')}><User size={19} /><span>Edit profile</span><ChevronRight size={16} /></button>
      <button type="button" class="nt-row" onClick={() => go('appearance')}><Moon size={19} /><span>Appearance</span><em>{{ light: 'Light', dark: 'Dark', system: 'Auto' }[theme]}</em><ChevronRight size={16} /></button>
      <button type="button" class="nt-row" onClick={() => go('exports')}><Download size={19} /><span>Data export requests</span><ChevronRight size={16} /></button>
    </section>
    <button type="button" class="nt-card nt-signout" onClick={() => setOut(true)}><LogOut size={18} /> Sign out</button>
    <p class="nt-note nt-tint">Users, approvals and admin activity are managed on the admin website.</p>
    {out && <Sheet title="Sign out?" onClose={() => setOut(false)}><p class="nt-muted">You will need to log in again to see live data.</p>
      <button type="button" class="nt-btn danger" onClick={onLogout}>Sign out</button><button type="button" class="nt-btn ghost" onClick={() => setOut(false)}>Stay logged in</button></Sheet>}
  </>;
}
function EditProfile({ account, onDone }) {
  const [d, setD] = useState({ name: '', email: '', phone: '', designation: '' }); const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  useEffect(() => { getMyProfile().then(i => setD({ name: i.name || '', email: i.email || '', phone: i.phone || '', designation: i.designation || '' })).catch(e => setErr(e.message)); }, []);
  const save = async e => { e.preventDefault(); setBusy(true); setErr(''); setOk(''); try { const r = await updateMyProfile(d); setD(x => ({ ...x, ...(r.user || {}) })); setOk('Profile saved.'); } catch (x) { setErr(x.message); } finally { setBusy(false); } };
  const set = k => e => setD(x => ({ ...x, [k]: e.currentTarget.value }));
  return <form class="nt-form" onSubmit={save}>
    <div class="nt-center"><span class="nt-avatar huge">{initials(d.name || account.username)}</span></div>
    <label>Full name<input maxLength={80} value={d.name} onInput={set('name')} /></label>
    <label>Username<input value={account.username} readOnly /></label>
    <label>Email<input type="email" maxLength={100} value={d.email} onInput={set('email')} /></label>
    <label>Phone<input type="tel" maxLength={25} value={d.phone} onInput={set('phone')} /></label>
    {err && <p class="nt-err" role="alert">{err}</p>}{ok && <p class="nt-ok" role="status">{ok}</p>}
    <button class="nt-btn" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
  </form>;
}
function Appearance({ theme, setTheme }) {
  return <>{[['light', 'Light', 'Cool grey and white', Sun], ['dark', 'Dark', 'Black and yellow', Moon], ['system', 'Match phone', 'Follows system setting', Smartphone]].map(([k, t, s]) =>
    <button type="button" key={k} class={'nt-card nt-opt' + (theme === k ? ' on' : '')} aria-pressed={theme === k} onClick={() => setTheme(k)}><span><b>{t}</b><small>{s}</small></span>{theme === k && <Check size={18} />}</button>)}</>;
}

/* ---------- Create ---------- */
function CreateMenu({ onClose, go, canManage, connected, hasPlants }) {
  return <Sheet title="Create new" onClose={onClose}>
    {canManage && <><button type="button" class="nt-sheet-row big" disabled={!connected} onClick={() => go('addPlant')}><span class="nt-ico"><Factory size={19} /></span><span><b>Add plant</b><small>Register a new plant</small></span><ChevronRight size={16} /></button>
      <button type="button" class="nt-sheet-row big" disabled={!connected || !hasPlants} onClick={() => go('addMachine')}><span class="nt-ico"><LayoutGrid size={19} /></span><span><b>Add machine</b><small>Add to an existing plant</small></span><ChevronRight size={16} /></button></>}
    <button type="button" class="nt-sheet-row big" onClick={() => go('exports')}><span class="nt-ico"><Download size={19} /></span><span><b>Data export</b><small>Requests and approvals</small></span><ChevronRight size={16} /></button>
    {!canManage && <p class="nt-muted">Adding plants and machines is done by an administrator.</p>}
  </Sheet>;
}
function AddPlant({ onDone }) {
  const [v, setV] = useState({ id: '', name: '', client: '', district: '', logo: 'default' }); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const set = k => e => setV(x => ({ ...x, [k]: e.currentTarget.value }));
  const save = async e => { e.preventDefault(); setBusy(true); setErr(''); try { await createPlant({ id: v.id.trim(), name: v.name.trim(), client: v.client.trim(), district: v.district.trim(), logo: v.logo }); onDone(); } catch (x) { setErr(x.message || 'Could not save the plant.'); } finally { setBusy(false); } };
  return <form class="nt-form" onSubmit={save}>
    <div class="nt-drop"><ImagePlus size={20} /> Company logo <select value={v.logo} onChange={set('logo')}><option value="default">Nithil / default</option><option value="kannan">Kannan Blue Metals</option><option value="nesans">NESANS</option><option value="pithal">PITHAL</option><option value="rmx">RMX</option></select></div>
    <label>Plant ID<input required maxLength={64} pattern="[A-Za-z0-9][A-Za-z0-9_-]*" placeholder="plant-001" value={v.id} onInput={set('id')} /></label>
    <label>Plant name<input required maxLength={100} value={v.name} onInput={set('name')} /></label>
    <label>Client<input required maxLength={100} value={v.client} onInput={set('client')} /></label>
    <label>District<input maxLength={100} value={v.district} onInput={set('district')} /></label>
    {err && <p class="nt-err" role="alert">{err}</p>}<button class="nt-btn" disabled={busy}>{busy ? 'Saving…' : 'Save plant'}</button>
  </form>;
}
function AddMachine({ fleet, onDone }) {
  const [v, setV] = useState({ plantId: fleet.plants[0]?.id || '', id: '', name: '', type: '', camera_id: '', source: 'plc' }); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const set = k => e => setV(x => ({ ...x, [k]: e.currentTarget.value }));
  const save = async e => { e.preventDefault(); setBusy(true); setErr(''); try { await createMachine(v.plantId, { id: v.id.trim(), name: v.name.trim(), type: v.type.trim(), camera_id: v.camera_id.trim() || undefined, source: v.source }); onDone(); } catch (x) { setErr(x.message || 'Could not save the machine.'); } finally { setBusy(false); } };
  return <form class="nt-form" onSubmit={save}>
    <label>Plant<select required value={v.plantId} onChange={set('plantId')}>{fleet.plants.map(p => <option key={p.id} value={p.id}>{clean(p.name)} · {clean(p.client)}</option>)}</select></label>
    <label>Machine ID<input required maxLength={64} pattern="[A-Za-z0-9][A-Za-z0-9_-]*" placeholder="crusher-01" value={v.id} onInput={set('id')} /></label>
    <label>Machine name<input required maxLength={100} placeholder="Jaw Crusher 01" value={v.name} onInput={set('name')} /></label>
    <label>Type<input required maxLength={100} placeholder="Primary crusher" value={v.type} onInput={set('type')} /></label>
    <label>Camera ID (optional)<input maxLength={64} value={v.camera_id} onInput={set('camera_id')} /></label>
    <label>Gateway source<select value={v.source} onChange={set('source')}><option value="plc">Direct Modbus PLC / AI</option><option value="api">Existing factory software API</option></select></label>
    {err && <p class="nt-err" role="alert">{err}</p>}<button class="nt-btn" disabled={busy}>{busy ? 'Saving…' : 'Save machine'}</button>
  </form>;
}
function Offline({ fleet, error }) {
  return <div class="nt-offline"><span class="nt-offline-ico"><WifiOff size={34} /></span><h2>Cannot reach the server</h2><p>{error || 'Check your internet and try again.'}</p><p class="nt-note">Showing the last data received{fleet.plants.length ? '' : ' (none yet)'}.</p></div>;
}

/* ---------- Shell ---------- */
const TITLES = { plant: 'Plant', machine: 'Machine', alerts: 'Alerts', alert: 'Alert', history: 'Run history', filters: 'Reports', preview: 'Report preview', editProfile: 'Edit profile', appearance: 'Appearance', exports: 'Data export', addPlant: 'Add plant', addMachine: 'Add machine', profile: 'Settings' };
export default function NithilApp({ account, onLogout }) {
  const { fleet, error } = useLiveFleet();
  const canManage = account.role === 'admin';
  const [tab, setTab] = useState('home');
  const [stack, setStack] = useState([]);
  const [create, setCreate] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [seen, setSeen] = useState({});
  const [theme, setThemeState] = useState(() => { try { return localStorage.getItem('theme') || 'light'; } catch { return 'light'; } });
  const report = useReport(fleet);
  const setTheme = t => { setThemeState(t); try { localStorage.setItem('theme', t); } catch { /* storage unavailable */ } };
  useEffect(() => {
    const apply = () => { document.documentElement.dataset.theme = theme === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : theme; };
    apply(); if (theme !== 'system') return; const mq = matchMedia('(prefers-color-scheme: dark)'); mq.addEventListener('change', apply); return () => mq.removeEventListener('change', apply);
  }, [theme]);
  const top = stack[stack.length - 1];
  const navState = useRef({});
  navState.current = { top, tab, depth: stack.length };
  const push = (name, params = {}) => { setCreate(false); setStack(s => [...s, { name, ...params }]); };
  const pop = () => setStack(s => s.slice(0, -1));
  const goTab = t => { setCreate(false); setStack([]); setTab(t); };
  const go = name => { if (name === 'profile') { goTab('settings'); return; } if (name === 'camera') { push('camera', { plantId: top.plantId, machineId: top.machineId }); return; } if (name === 'history') { push('history', { plantId: top.plantId, machineId: top.machineId }); return; } push(name); };
  const openMachine = (plantId, machineId) => push('machine', { plantId, machineId });
  const openPlant = plantId => push('plant', { plantId });
  // Android back button: close the open sheet, else go back one page, else return Home, else leave the app.
  useEffect(() => {
    let handle;
    NativeApp.addListener('backButton', () => {
      if (document.querySelector('.nt-scrim')) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return; }
      const { depth, tab: t } = navState.current;
      if (depth > 0) setStack(x => x.slice(0, -1));
      else if (t !== 'home') setTab('home');
      else NativeApp.exitApp();
    }).then(h => { handle = h; }).catch(() => {});
    return () => { handle?.remove(); };
  }, []);
  useEffect(() => { document.querySelector('.nt-main')?.scrollTo(0, 0); }, [tab, stack.length]);
  const unseen = fleet.alerts.filter(a => !seen[a.id]).length;
  const offline = !fleet.connected && fleet.plants.length === 0 && error;
  const alertsProp = unseen;

  let body, title;
  if (top) {
    title = top.name === 'plant' ? clean(fleet.plants.find(p => p.id === top.plantId)?.name) || 'Plant' : top.name === 'machine' ? clean(fleet.plants.find(p => p.id === top.plantId)?.machines.find(m => m.id === top.machineId)?.name) || 'Machine' : TITLES[top.name];
    body = top.name === 'plant' ? <PlantDetail fleet={fleet} plantId={top.plantId} openMachine={openMachine} />
      : top.name === 'machine' ? <Machine fleet={fleet} plantId={top.plantId} machineId={top.machineId} go={go} />
      : top.name === 'history' ? <History fleet={fleet} plantId={top.plantId} machineId={top.machineId} />
      : top.name === 'alerts' ? <Alerts fleet={fleet} openAlert={a => push('alert', { alert: a })} />
      : top.name === 'alert' ? <AlertDetail fleet={fleet} alert={top.alert} openMachine={openMachine} onSeen={() => { setSeen(s => ({ ...s, [top.alert.id]: true })); pop(); }} />
      : top.name === 'preview' ? <Preview r={report} />
      : top.name === 'editProfile' ? <EditProfile account={account} />
      : top.name === 'appearance' ? <Appearance theme={theme} setTheme={setTheme} />
      : top.name === 'exports' ? <div class="nt-exports"><ExportRequests account={account} /></div>
      : top.name === 'addPlant' ? <AddPlant onDone={() => { setStack([]); setTab('plants'); }} />
      : top.name === 'addMachine' ? <AddMachine fleet={fleet} onDone={() => { setStack([]); setTab('plants'); }} /> : null;
  } else {
    body = offline ? <Offline fleet={fleet} error={error} />
      : tab === 'home' ? <Home fleet={fleet} go={n => (n === 'plants' ? goTab('plants') : push(n))} openMachine={openMachine} />
      : tab === 'plants' ? <Plants fleet={fleet} openPlant={openPlant} />
      : tab === 'reports' ? <Reports r={report} openFilters={() => setFiltersOpen(true)} openPreview={() => push('preview')} />
      : <Settings account={account} theme={theme} go={push} onLogout={onLogout} />;
  }
  if (top?.name === 'camera') return <div class="nt-root"><Camera fleet={fleet} plantId={top.plantId} machineId={top.machineId} onClose={pop} /></div>;
  const nav = [['home', !top && tab === 'home' ? 'Dashboard' : 'Home', LayoutGrid], ['plants', 'Plants', Factory], null, ['reports', 'Reports', FileText], ['settings', 'Settings', SettingsIcon]];
  return <div class="nt-root">
    <Header title={title} onBack={top ? pop : null} showBell={!top || ['plant', 'machine'].includes(top.name)} alerts={alertsProp} account={account} go={name => (name === 'profile' ? goTab('settings') : push(name))} />
    <main class="nt-main" key={top ? top.name + (top.plantId || '') + (top.machineId || '') : tab}>
      {!fleet.connected && !offline && error && <p class="nt-banner" role="status">{error}</p>}
      {body}
    </main>
    <nav class="nt-nav" aria-label="Main navigation">
      {nav.map(n => n ? <button type="button" key={n[0]} class={!top && tab === n[0] ? 'on' : ''} aria-current={!top && tab === n[0] ? 'page' : undefined} onClick={() => goTab(n[0])}>{(() => { const I = n[2]; return <I size={20} />; })()}<span>{n[1]}</span></button>
        : <span class="nt-plus-slot" key="plus"><button type="button" class="nt-plus" aria-label="Create new" aria-expanded={create} onClick={() => setCreate(c => !c)}>{create ? <X size={26} /> : <Plus size={28} />}</button></span>)}
    </nav>
    {create && <CreateMenu onClose={() => setCreate(false)} go={push} canManage={canManage} connected={fleet.connected} hasPlants={fleet.plants.length > 0} />}
    {filtersOpen && <FiltersSheet r={report} onClose={() => setFiltersOpen(false)} />}
  </div>;
}
