import { crusherDisplayState } from './crusherStatus.js';
import { createContext } from 'preact';
import { useContext, useEffect, useRef, useState } from 'preact/hooks';
import { LayoutGrid, Bell, Video, ChartColumn, Settings as Gear, User, CircleUserRound, LogOut, Lock, Eye, EyeOff, ChevronRight, Sun, Moon } from 'lucide-preact';
import { isSample, machine, live, alerts, matrix, status } from './data';
import { recentPlantAlerts } from './plantAlerts.js';
import { API_URL,getUserMachineChoices,getUserSelectedMachine,chooseUserMachine } from './api';
import LiveCameraVideo from './LiveCameraVideo.jsx';
import OperatorExportRequests from './OperatorExportRequests.jsx';
import { alertScope, notificationAllowed, previewAlarm, readAlertPreference, writeAlertPreference, stopAlarm } from './deviceAlerts.js';

const TABS = {
  dashboard: ['Dashboard', LayoutGrid],
  alerts: ['Alerts', Bell],
  camera: ['Camera', Video],
  reports: ['Reports', ChartColumn],
  settings: ['Settings', Gear],
};

const unseenAlerts = () => {
  try {
    const seen = Number(localStorage.getItem('jawai-alerts-seen') || 0);
    return Math.max(0, alerts.length - seen);
  } catch { return 0; }
};
export const Nav = ({ active }) => (
  <nav>
    {Object.entries(TABS).map(([key, [label, TabIcon]]) => (
      <a key={key} href={`#${key}`} aria-current={key === active ? 'page' : undefined}><span class="nav-icon"><TabIcon size={22} strokeWidth={1.8} aria-hidden="true" />{key === 'alerts' && active !== 'alerts' && unseenAlerts() > 0 && <span class="alert-dot" aria-label="Unseen alerts" />}</span><span>{label}</span></a>
    ))}
  </nav>
);

const Brand = () => <span class="brand"><img src="./logo-light.png" alt="Nithil Innovations" /></span>;

// The signed-in user and the logout action, provided by main.jsx.
export const Session = createContext(null);

function UserMenu() {
  const { user, onLogout, expiresAt } = useContext(Session);
  const [open, setOpen] = useState(false);
  return (
    <div class="user">
      <button type="button" class="user-btn" aria-label="Account" aria-expanded={open} onClick={() => setOpen(!open)}><CircleUserRound size={28} strokeWidth={1.6} aria-hidden="true" /></button>
      {open && (
        <>
          <div class="backdrop" onClick={() => setOpen(false)} />
          <div class="menu">
            <span class="muted">Signed in as <b>{user}</b></span>
            {expiresAt && <span class="muted">Session ends at {new Date(expiresAt).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'})}</span>}
            <button type="button" onClick={onLogout}><LogOut size={18} aria-hidden="true" /> Log out</button>
          </div>
        </>
      )}
    </div>
  );
}

export function Screen({ title, sub, popup, children }) {
  // Announce new notices briefly without repeating them every 2-second telemetry refresh.
  // Historical alerts are not replayed on page opening; the Alerts page retains their history.
  const notice = [status.error, status.cloudMode ? status.connectionNotice : ''].filter(Boolean).join(' · ');
  const newest = alerts[0];
  const newestKey = newest ? String(newest[3] ?? newest[0] + '|' + newest[1] + '|' + newest[2]) : '';
  const previousAlertKey = useRef(newestKey);
  const [toast, setToast] = useState(() => notice ? { text: notice, tone: 'warning' } : null);
  useEffect(() => {
    if (!notice) return undefined;
    setToast({ text: notice, tone: 'warning' });
    const hide = setTimeout(() => setToast(null), 2000);
    return () => clearTimeout(hide);
  }, [notice]);
  useEffect(() => {
    if (!newestKey || newestKey === previousAlertKey.current) return undefined;
    previousAlertKey.current = newestKey;
    if (newest?.[2] !== 'Alarm' && newest?.[2] !== 'Warning') return undefined;
    setToast({ text: newest[1], tone: newest[2] === 'Alarm' ? 'alarm' : 'warning' });
    const hide = setTimeout(() => setToast(null), 2000);
    return () => clearTimeout(hide);
  }, [newestKey]);
  return (
    <>
      <header>
        <Brand />
        <UserMenu />
      </header>
      <main>
        {toast && <div class={`connection-toast ${toast.tone}`} role="status" aria-live="polite">{toast.text}</div>}
        {title && (
          <div class="title">
            <div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
          </div>
        )}
        {!isSample && status.receivedSnapshot && getUserMachineChoices().length>1 &&
          <label class="user-machine-picker"><span>Machine</span>
            <select value={getUserSelectedMachine()} aria-label="Select authorized machine"
              onChange={e=>chooseUserMachine(e.currentTarget.value)}>
              {getUserMachineChoices().map(c=><option value={c.key} key={c.key}>{c.label}</option>)}
            </select>
          </label>}
        {children}
      </main>
      {popup}
    </>
  );
}

// The supplied wordmark sits on white in both themes.
const LoginLogo = () => <img class="login-logo factorylive-wordmark" src="./factorylive-logo.webp" alt="FactoryLive" />;

const LoginArt = () => (
  <svg class="art" aria-hidden="true" viewBox="0 0 260 170">
    <circle cx="130" cy="88" r="78" fill="#fff5cb" />
    <rect x="86" y="14" width="88" height="150" rx="14" fill="#fff" stroke="#3a2924" stroke-width="5" />
    <rect x="116" y="22" width="28" height="5" rx="2.5" fill="#3a2924" />
    <path d="M100 52h16l16 52h-16zM160 52h-16l-16 52h16z" fill="#3a2924" />
    <path d="M119 52l13-6 11 9-5 12-15 1z" fill="#e0b132" /><path d="M126 76l9-3 6 8-8 7-8-4z" fill="#ffe59b" />
    <rect x="104" y="120" width="52" height="8" rx="4" fill="#ffe59b" /><rect x="104" y="136" width="52" height="12" rx="6" fill="#3a2924" />
    <path d="M200 46l22 8v18c0 16-10 25-22 30-12-5-22-14-22-30V54z" fill="#3a2924" /><path d="M190 72l8 8 14-15" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" />
    <path d="M42 150c-2-26 8-40 22-44-2 20-8 34-22 44zM44 152c-16-8-24-22-22-40 14 6 22 20 22 40z" fill="#e0b132" />
    <path d="M24 164h212" stroke="#ffe59b" stroke-width="3" stroke-linecap="round" />
  </svg>
);

export function Login({ onLogin, initialError = '' }) {
  const [id, setId] = useState('');
  const [pwd, setPwd] = useState('');
  const [show, setShow] = useState(false);
  const [keep, setKeep] = useState(false);
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (!id.trim() || !pwd) return setError('Enter your username and password.');
    setBusy(true);
    setError('');
    try {
      await onLogin(id.trim(), pwd, keep);
    } catch (problem) {
      setError(problem.message);
      setBusy(false);
    }
    return undefined;
  };
  return (
    <div class="shell login">
      <form onSubmit={submit} noValidate>
        <LoginLogo />
        <LoginArt />
        <h1>Login</h1>
        <p class="lead">Please sign in to continue.</p>
        <div class="field">
          <User size={18} aria-hidden="true" />
          <input id="uid" aria-label="Username" autocomplete="username" autocapitalize="none" placeholder="Username" value={id} onInput={(e) => setId(e.currentTarget.value)} />
        </div>
        <div class="field">
          <Lock size={18} aria-hidden="true" />
          <input id="pwd" aria-label="Password" type={show ? 'text' : 'password'} autocomplete="current-password" placeholder="Password" value={pwd} onInput={(e) => setPwd(e.currentTarget.value)} />
          <button type="button" class="eye" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)}>{show ? <Eye size={18} /> : <EyeOff size={18} />}</button>
        </div>
        <label class="remind">Remember me for 20 days<input type="checkbox" role="switch" class="switch" disabled={busy} checked={keep} onChange={(e) => setKeep(e.currentTarget.checked)} /></label>
        {error && <p class="bad" role="alert">{error}</p>}
        <button class="signin" disabled={busy}>{busy ? 'Signing in...' : 'Sign In'}</button>
        {isSample && <p class="muted center">Demo version</p>}
      </form>
    </div>
  );
}

function Feed() {
  if (isSample) return <div class="cam"><p>Live camera requires a connected factory</p></div>;
  return <LiveCameraVideo />;
}

export const Metric = ({ label, value, unit, note }) => (
  <div class="card metric"><span>{label}</span><b>{value} <i>{unit}</i></b>{note && <span>{note}</span>}</div>
);

// Half-circle gauge: the green arc shows where the frequency sits inside its range.
function Gauge() {
  // Only motion changes: same layout, colors, arc and Hz readout.
  // Animate 0 -> first source value, then smoothly between subsequent Hz readings.
  const outputKnown = Number.isFinite(live.hz);
  const targetHz = outputKnown ? live.hz : null;
  const [animatedHz, setAnimatedHz] = useState(() => outputKnown ? 0 : null);
  const lastHz = useRef(outputKnown ? 0 : null);

  useEffect(() => {
    if (targetHz == null) {
      lastHz.current = null;
      setAnimatedHz(null);
      return undefined;
    }

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const startValue = Number.isFinite(lastHz.current) ? lastHz.current : 0;
    if (reducedMotion || Math.abs(targetHz - startValue) < 0.01) {
      lastHz.current = targetHz;
      setAnimatedHz(targetHz);
      return undefined;
    }

    let frameId;
    let startTime = null;
    const duration = 1050;
    const tick = (now) => {
      if (startTime == null) startTime = now;
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const nextHz = startValue + (targetHz - startValue) * eased;
      lastHz.current = nextHz;
      setAnimatedHz(nextHz);
      if (progress < 1) frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [targetHz]);

  // Source configured max wins. Older screens displayed a 52 Hz range, so
  // use 52 Hz only as a VISUAL reference when source max is absent.
  // This avoids a permanently empty arc without claiming a verified drive limit.
  const configuredMax = Number.isFinite(live.hzMax) && live.hzMax > 0 ? live.hzMax : null;
  const displayMax = configuredMax ?? 52;
  const min = configuredMax && Number.isFinite(live.hzMin) && live.hzMin < configuredMax
    ? live.hzMin : 0;
  const percent = Number.isFinite(animatedHz)
    ? Math.max(0, Math.min(100, ((animatedHz - min) / (displayMax - min)) * 100))
    : null;
  // Relative colors are visual feedback, not certified safety limits.
  const color = percent == null ? '#7f98a5'
    : percent <= 35 ? '#25b987'
    : percent <= 70 ? '#e6bb4a' : '#ffc212';

  return (
    <div class="gauge frequency-gauge" role="img"
      aria-label={outputKnown
        ? `Reported output ${live.hz} Hz. ${configuredMax ? `Configured maximum ${configuredMax} Hz.` : 'Progress uses a 52 Hz visual reference, not a verified drive limit.'}`
        : 'Reported output frequency unavailable'}>
      <svg class="frequency-gauge-svg" viewBox="0 0 260 150" aria-hidden="true">
        <path class="frequency-gauge-track"
          d="M 24 125 A 106 106 0 0 1 236 125" pathLength="100" />
        <path class="frequency-gauge-progress"
          d="M 24 125 A 106 106 0 0 1 236 125"
          pathLength="100"
          stroke={color}
          strokeDasharray={`${percent ?? 0} 100`} />
        <text class="frequency-gauge-number" x="130" y="113" textAnchor="middle">
          {outputKnown && Number.isFinite(animatedHz) ? animatedHz.toFixed(1) + ' Hz' : '-- Hz'}
        </text>
      </svg>
    </div>
  );
}

const feederClass = (value) => {
  const name = String(value || '').toUpperCase();
  if (/BLOCK|BIG ROCK|METAL|FAULT/.test(name)) return 'danger';
  if (/FULL/.test(name) && !/PART/.test(name)) return 'caution';
  if (/PART|NORMAL|LOW/.test(name)) return 'normal';
  return 'unknown';
};
const feederName = (value) => /PARTIALLY FULL/i.test(String(value)) ? 'PARTIAL' : value || 'NO DATA';
const updateAge = () => {
  const at = Date.parse(status.sourceSyncedAt || '');
  // Prefer age measured by EC2; phone clock mismatch must not turn fresh
  // site data into an apparently old snapshot.
  const age = Number.isFinite(status.syncAge) && Number.isFinite(status.syncAgeObservedAt)
    ? status.syncAge + Math.max(0, performance.now() - status.syncAgeObservedAt) / 1000
    : Number.isFinite(at) ? (Date.now() - at) / 1000 : status.syncAge;
  if (!Number.isFinite(age)) return null;
  if (age < -2) return "Clock mismatch";
  const seconds = Math.max(0, age);
  if (seconds < 60) return `${Math.round(seconds)}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  return `${Math.floor(seconds / 3600)}h ago`;
};

export function Dashboard() {
  const pct = live.target > 0 && live.tonnes != null ? Math.max(0, Math.min(100, Math.round((live.tonnes / live.target) * 100))) : null;
  const stale = status.cloudMode && status.machineDataStale === true;
  const state = crusherDisplayState(live, status, isSample);
  const stateTone = ({ RUNNING: 'running', STOPPED: 'stopped', WARNING: 'warning', OFFLINE: 'unknown' }[state] || 'unknown');
  // Site transport and last-reported machine status are independent.
  // This badge is app/site connectivity, not physical crusher/PLC status.
  const siteConnected = status.cloudMode ? status.siteOnline === true : status.online?.plc === true;
  const connectionLabel = siteConnected ? 'ONLINE' : 'OFFLINE';
  const lastKnown = status.cloudMode && (stale || !siteConnected) && live.crusherState && live.crusherState !== 'UNKNOWN';
  const cardTone = stateTone;
  const latest = recentPlantAlerts(alerts);
  const lastSync = live.updated !== '--:--' ? live.updated : '--:--';
  return (
    <Screen>
      <div class={`card state state-${cardTone} crusher-overview`}>
        <div class="crusher-overview-top">
          <div class="crusher-heading">
            <span class="muted">Crusher Status</span>
            <div class={`status crusher-status ${stateTone}`}>{state}</div>
            {lastKnown && live.updated !== '--:--' && <small class="muted">Last known: {live.crusherState}</small>}
          </div>
          <div class="site-connection-group">
            <span class={`machine-link-badge ${siteConnected ? 'connected' : 'disconnected'}`} title="Site gateway connection; not proof of current crusher operation" aria-label={`Site connection ${connectionLabel}`}>Site {connectionLabel}</span>
            <span class="site-updated muted">Updated {status.cloudMode && updateAge() ? updateAge() : lastSync}</span>
            {siteConnected && stale && <span class="site-updated muted">Data delayed</span>}
          </div>
        </div>
      </div>
      <div class="grid2">
        <a class="camlink" href="#camera" aria-label="View full camera"><Feed /><span class="camera-view">View camera ↗</span></a>
        <div class="card feeder">
          <span class="muted">AI FEEDER STATUS</span>
          <b class={`feeder-chip ${feederClass(live.feeder)}`} title={live.feeder || 'No data'}>{feederName(live.feeder)}</b>
          <div class="row"><span class="muted">AI Confidence</span><b>{live.confidence ?? '--'}%</b></div>
          <div class="bar thin go"><div style={{ width: `${live.confidence ?? 0}%` }} /></div>
        </div>
      </div>
      <div class="card vfd">
        <div class="stamp"><span class="muted">Command</span><b>{Number.isFinite(live.hzTarget) ? live.hzTarget.toFixed(1) + " Hz" : "N/A"}</b></div>
        <Gauge />
        <div class="stamp"><span class="muted">{!isSample || status.cloudMode ? "Manual setting" : "Range"}</span><b>{!isSample || status.cloudMode ? (live.manualHz != null ? `${live.manualHz} Hz` : "N/A") : (live.hzMin != null && live.hzMax != null ? `${live.hzMin}–${live.hzMax} Hz` : "N/A")}</b>{(!isSample || status.cloudMode) && <span class="muted">{status.vfdHardwareConnected ? "Drive connected" : "Drive unverified"}</span>}</div>
      </div>
      <div class="grid2 telemetry-times centered-metrics">
          <Metric label="Runtime" value={live.runtime ?? "N/A"} unit="" note="" />
          <Metric label="Downtime" value={live.downtime ?? "N/A"} unit="" note="" />
      </div>
      <div class="grid2 today centered-today">
        <div class="card">
          <span class="muted">Production Today</span>
          <div class="big production-value"><span class="approx" aria-label="approximately">≈</span>{live.tonnes ?? "N/A"} <i>t</i></div>
        </div>
        <div class="card">
          <span class="muted">Machine Control</span>
          <div class="mode-status"><span class={`mode-badge ${live.mode === 'AUTO' ? 'automatic' : live.mode === 'MANUAL' ? 'manual' : 'unknown'}`}>{live.mode === 'AUTO' ? 'AUTO' : live.mode === 'MANUAL' ? 'MANUAL' : 'NO DATA'}</span></div>
          <span class="muted control-sync-time">Last updated {status.cloudMode && updateAge() ? updateAge() : lastSync}</span>
        </div>
      </div>
      <>
          <h2>Analytics &amp; OEE</h2>
          <div class="grid2 centered-metrics">
            <Metric label="Availability" value={live.availability ?? 'N/A'} unit={live.availability != null ? '%' : ''} note="" />
            <Metric label="Performance" value={live.performance ?? 'N/A'} unit={live.performance != null ? '%' : ''} note="" />
            <Metric label="Quality" value={live.quality ?? 'N/A'} unit={live.quality != null ? '%' : ''} note="" />
            <Metric label="Overall OEE" value={live.oee ?? 'N/A'} unit={live.oee != null ? '%' : ''} note="" />
          </div>
      </>
      <div class="card latest">
        <div class="row"><h2>Recent alerts</h2>{alerts.length > 0 && <a href="#alerts">{alerts.length > latest.length ? 'Show more' : 'View all'} ({alerts.length})</a>}</div>
        {latest.length > 0 && status.machineDataStale && <span class="muted">Last received alerts</span>}
        <ul>
          {!latest.length && <li><span class="muted">{status.alertsReady ? 'No recent alerts' : 'Alert data unavailable'}</span></li>}
          {latest.map(([time, name, type, id], i) => (
            <li key={`${id ?? time}-${i}`}><span class="muted">{time}</span><span>{name}</span><b class={type === 'Alarm' ? 'bad' : 'warn'}>{type}</b></li>
          ))}
        </ul>
      </div>
    </Screen>
  );
}

export function Alerts() {
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState('All');
  useEffect(() => {
    try { localStorage.setItem('jawai-alerts-seen', String(alerts.length)); } catch { /* optional */ }
  }, [alerts.length]);
  const pageSize = 15;
  const filtered = filter === 'All' ? alerts : alerts.filter(a => a[2] === filter);
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const start = (currentPage - 1) * pageSize;
  const visibleAlerts = filtered.slice(start, start + pageSize);
  const count = (t) => alerts.filter((a) => a[2] === t).length;
  return (
    <Screen title="Alerts">
      {alerts.length > 0 && <div class="latest-banner"><b>Latest · {alerts[0][0]}</b><span>{alerts[0][1]}</span></div>}
      <div class="alert-filters" role="group" aria-label="Filter alerts">
        {['All', 'Alarm', 'Warning'].map((name) => (
          <button type="button" key={name} class={filter === name ? 'tab on' : 'tab'}
            aria-pressed={filter === name} onClick={() => { setFilter(name); setPage(1); }}>
            {name} ({name === 'All' ? alerts.length : count(name)})
          </button>
        ))}
      </div>
      <div class="card flush">
        <table class="alerts-table">
          <thead><tr><th>S.No</th><th>Time</th><th>Alarm name</th><th>Type</th></tr></thead>
          <tbody>
            {visibleAlerts.map(([time, name, type, id], i) => (
              <tr key={id ?? `${time}-${i}`} class={type === 'Alarm' ? 'alarm-row' : type === 'Warning' ? 'warning-row' : 'info-row'}
                onClick={() => { window.location.hash = 'camera'; }}
                title="View camera" aria-label={`${name}. View camera`}>
                <td>{start + i + 1}</td><td>{time}</td><td><a href="#camera">{name}</a></td><td class={type === 'Alarm' ? 'bad' : 'warn'}><b>{type}</b></td>
              </tr>
            ))}
            {!visibleAlerts.length && <tr><td colSpan="4" class="center muted">{status.alertsReady ? `No ${filter === 'All' ? '' : filter.toLowerCase() + ' '}alerts` : 'Alert data unavailable'}</td></tr>}
          </tbody>
        </table>
      </div>
      <div class="card alert-pagination" role="navigation" aria-label="Alert pages">
        <button type="button" class="tab" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</button>
        <span class="muted">Page {currentPage} of {totalPages} · {filtered.length} alerts</span>
        <button type="button" class="tab" disabled={currentPage === totalPages} onClick={() => setPage(currentPage + 1)}>Next</button>
      </div>
      <span class="muted">Equipment: {machine.name}</span>
    </Screen>
  );
}

export function Camera() {
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!full) return undefined;
    const key = (event) => { if (event.key === 'Escape') setFull(false); };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [full]);
  return (
    <Screen title="Camera" sub="Live view only">
      <button type="button" class="tab camera-full-button" onClick={() => setFull(true)}>⛶ Full screen</button>
      <div class={full ? 'camera-fullscreen' : 'camera-inline'} role={full ? 'dialog' : undefined}
        aria-modal={full ? 'true' : undefined} aria-label={full ? 'Camera full screen' : undefined}>
        {full && <button type="button" class="camera-close" onClick={() => setFull(false)}>✕ Close</button>}
        <Feed key="camera-player" />
      </div>
      <CameraTelemetry />
      <details class="card ai-behaviour" open>
        <summary>AI behaviour (reference)</summary>
        <table class="small"><thead><tr><th>Camera sees</th><th>Action</th><th>Feeder</th></tr></thead>
          <tbody>{matrix.map(([sees, action, hz, tone]) => (
            <tr key={sees}><td><b>{sees}</b></td><td>{action}</td><td class={tone}><b>{hz}</b></td></tr>
          ))}</tbody></table>
      </details>
    </Screen>
  );
}

function CameraTelemetry() {
  const stale = status.machineDataStale || (status.cloudMode && !status.siteOnline);
  const age = updateAge();
  const hasAI = status.online.ai === true || (stale && live.feeder != null);
  const hz = v => Number.isFinite(v) ? v.toFixed(1) : '—';
  const source = isSample ? 'Demo' : stale ? 'Last reported' : status.online.ai ? 'AI connected' : 'AI offline';
  return <>
    <div class="row camera-telemetry-heading"><h2>Feeder telemetry</h2><span class="muted">{source}{age && !isSample ? ' · ' + age : ''}</span></div>
    <div class="grid2 camera-telemetry">
      <Metric label="AI feeder status" value={hasAI ? feederName(live.feeder) : 'NO DATA'} unit="" note="" />
      <Metric label="AI confidence" value={hasAI && Number.isFinite(live.confidence) ? live.confidence : '—'} unit={hasAI && Number.isFinite(live.confidence) ? '%' : ''} note="" />
      <Metric label="Command frequency" value={hz(live.hzTarget)} unit={Number.isFinite(live.hzTarget) ? 'Hz' : ''} note="" />
      <Metric label="Reported output" value={hz(live.hz)} unit={Number.isFinite(live.hz) ? 'Hz' : ''} note={status.vfdHardwareConnected ? 'Drive connected' : 'Drive unverified'} />
    </div>
  </>;
}

function AlertToggle({ scope, name, title, note }) {
  const [on, setOn] = useState(() => readAlertPreference(scope, name));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    if (name === 'push' && on) notificationAllowed().then(allowed => {
      if (active && !allowed) {
        setOn(false);
        writeAlertPreference(scope, name, false);
        setError('Notifications are disabled in Android settings.');
      }
    }).catch(() => {
      if (active) {
        setOn(false);
        writeAlertPreference(scope, name, false);
        setError('Could not check notification permission.');
      }
    });
    return () => { active = false; };
  }, [scope, name]);
  const change = async checked => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (checked && name === 'push' && !await notificationAllowed(true)) {
        setOn(false);
        writeAlertPreference(scope, name, false);
        setError('Allow notifications in Android settings to enable this option.');
        return;
      }
      if (name === 'sound') {
        if (checked) await previewAlarm();
        else await stopAlarm();
      }
      writeAlertPreference(scope, name, checked);
      setOn(checked);
    } catch {
      setError(name === 'sound' ? 'Could not play the alarm sound.' : 'Could not enable notifications.');
    } finally { setBusy(false); }
  };
  return <div class="card alert-setting">
    <label class="row">
      <span><b>{title}</b><br /><span class="muted">{note}</span></span>
      <input type="checkbox" role="switch" class="switch" checked={on} disabled={busy}
        onChange={e => change(e.currentTarget.checked)} />
    </label>
    {error && <small class="bad" role="alert">{error}</small>}
  </div>;
}

function Appearance({ store }) {
  const [theme, setTheme] = useState(() => store.get('theme') || 'light');
  const choose = (value) => {
    setTheme(value);
    store.set('theme', value);
    document.documentElement.dataset.theme = value;
  };
  return (
    <div class="segment">
      {[['light', 'Light', Sun], ['dark', 'Dark', Moon]].map(([value, label, ThemeIcon]) => (
        <button type="button" key={value} class={theme === value ? 'tab on' : 'tab'} aria-pressed={theme === value} onClick={() => choose(value)}>
          <ThemeIcon size={18} aria-hidden="true" /> {label}
        </button>
      ))}
    </div>
  );
}

export function Settings({ store }) {
  const { user } = useContext(Session);
  return (
    <Screen title="Settings" sub={`Signed in as ${user}`}>
      <h2>Appearance</h2>
      <Appearance store={store} />
      {API_URL && <OperatorExportRequests />}
      <h2>Notifications</h2>
      <AlertToggle key={user + ':push'} scope={alertScope(API_URL, user)} name="push" title="Push notification" note="New alarms and warnings while connected" />
      <AlertToggle key={user + ':sound'} scope={alertScope(API_URL, user)} name="sound" title="Alarm sound" note="Play a sound for new alarms" />
    </Screen>
  );
}

