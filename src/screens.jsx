import { createContext } from 'preact';
import { useContext, useEffect, useRef, useState } from 'preact/hooks';
import { LayoutGrid, Bell, Video, ChartColumn, Settings as Gear, User, CircleUserRound, LogOut, Lock, Eye, EyeOff, ChevronRight, Sun, Moon } from 'lucide-preact';
import { isSample, machine, live, alerts, matrix, showMotorRow, status } from './data';
import { useCameraFrame } from './api';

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
  const { user, onLogout } = useContext(Session);
  const [open, setOpen] = useState(false);
  return (
    <div class="user">
      <button type="button" class="user-btn" aria-label="Account" aria-expanded={open} onClick={() => setOpen(!open)}><CircleUserRound size={28} strokeWidth={1.6} aria-hidden="true" /></button>
      {open && (
        <>
          <div class="backdrop" onClick={() => setOpen(false)} />
          <div class="menu">
            <span class="muted">Signed in as <b>{user}</b></span>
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
            <div><h1>{title}</h1><p>{sub}</p></div>
          </div>
        )}
        {children}
      </main>
      {popup}
    </>
  );
}

// Dark text for the light theme, white text for the dark theme.
const LoginLogo = () => (
  <>
    <img class="login-logo on-light" src="./logo.png" alt="Nithil Innovations" />
    <img class="login-logo on-dark" src="./logo-light.png" alt="Nithil Innovations" />
  </>
);

const LoginArt = () => (
  <svg class="art" aria-hidden="true" viewBox="0 0 260 170">
    <circle cx="130" cy="88" r="78" fill="#e6ebf0" />
    <rect x="86" y="14" width="88" height="150" rx="14" fill="#fff" stroke="#1c3146" stroke-width="5" />
    <rect x="116" y="22" width="28" height="5" rx="2.5" fill="#1c3146" />
    <path d="M100 52h16l16 52h-16zM160 52h-16l-16 52h16z" fill="#1c3146" />
    <path d="M119 52l13-6 11 9-5 12-15 1z" fill="#9aa8b6" /><path d="M126 76l9-3 6 8-8 7-8-4z" fill="#c4ced8" />
    <rect x="104" y="120" width="52" height="8" rx="4" fill="#c4ced8" /><rect x="104" y="136" width="52" height="12" rx="6" fill="#1c3146" />
    <path d="M200 46l22 8v18c0 16-10 25-22 30-12-5-22-14-22-30V54z" fill="#1c3146" /><path d="M190 72l8 8 14-15" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" />
    <path d="M42 150c-2-26 8-40 22-44-2 20-8 34-22 44zM44 152c-16-8-24-22-22-40 14 6 22 20 22 40z" fill="#9aa8b6" />
    <path d="M24 164h212" stroke="#c4ced8" stroke-width="3" stroke-linecap="round" />
  </svg>
);

export function Login({ onLogin }) {
  const [id, setId] = useState('');
  const [pwd, setPwd] = useState('');
  const [show, setShow] = useState(false);
  const [keep, setKeep] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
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
        <label class="remind">Remind me next time<input type="checkbox" role="switch" class="switch" checked={keep} onChange={(e) => setKeep(e.currentTarget.checked)} /></label>
        {error && <p class="bad" role="alert">{error}</p>}
        <button class="signin" disabled={busy}>{busy ? 'Signing in...' : 'Sign In'}</button>
        {isSample && <p class="muted center">Demo version</p>}
      </form>
    </div>
  );
}

function Feed() {
  const frame = useCameraFrame();
  if (isSample) {
    return (
      <div class="cam">
        <img src="./feed.jpg" alt="Sample camera picture: big rock detected, 91 percent" />
        <span>● DEMO</span>
      </div>
    );
  }
  return (
    <div class="cam">
      {frame ? <img src={frame} alt="Camera picture of the jaw mouth" /> : <p>Camera offline</p>}
      {frame && <span>● {status.simulated ? 'SIM' : 'LIVE'}</span>}
    </div>
  );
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
    : percent <= 70 ? '#e6bb4a' : '#ef8247';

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
  if (!Number.isFinite(status.syncAge)) return null;
  const seconds = Math.max(0, status.syncAge);
  if (seconds < 60) return `${Math.round(seconds)}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  return `${Math.floor(seconds / 3600)}h ago`;
};

export function Dashboard() {
  const pct = live.target > 0 && live.tonnes != null ? Math.max(0, Math.min(100, Math.round((live.tonnes / live.target) * 100))) : null;
  const stale = status.cloudMode && status.machineDataStale === true;
  const conflicting = status.cloudMode && status.sourceConflict === true;
  const state = status.cloudMode
    ? (live.crusherState || 'UNKNOWN')
    : live.running == null ? 'OFFLINE' : live.running ? 'RUNNING' : 'STOPPED';
  const stateTone = stale ? 'unknown' : ({ RUNNING: 'running', STOPPED: 'stopped', WARNING: 'warning', OFFLINE: 'unknown' }[state] || 'unknown');
  // Connection badge reflects the original source flag AND freshness, never camera status.
  // This badge is app/site connectivity, not physical crusher/PLC status.
  const siteConnected = status.cloudMode ? status.siteOnline === true : status.online?.plc === true;
  const connectionLabel = siteConnected ? 'ONLINE' : 'OFFLINE';
  const latest = alerts.slice(0, 10); // newest first; the Alerts page lists all of them
  return (
    <Screen>
      <div class={`card row state state-${stateTone}`}>
        <div class="crusher-heading"><span class="muted">Crusher Status{stale ? ' · Last known' : ''}</span><div class={`status crusher-status ${stateTone}`}>{stale ? '—' : '●'} {state}</div></div>
        <span class={`machine-link-badge ${siteConnected ? 'connected' : 'disconnected'}`} title="Fresh AWS gateway telemetry, not proof that the crusher is running" aria-label={`Site connection ${connectionLabel}`}>Site {connectionLabel}</span>
        <div class="stamp"><span class="muted">Since</span><b>{live.since}</b></div>
        <div class={`stamp ${status.cloudMode && Number.isFinite(status.syncAge) && status.syncAge > 60 ? 'stale' : ''}`}><span class="muted">Updated</span><b>{status.cloudMode && updateAge() ? updateAge() : live.updated}</b>{status.cloudMode && <span class="muted">{live.updated !== '--:--' ? live.updated : 'Last sync unavailable'}</span>}</div>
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
        <div class="stamp"><span class="muted">Command</span><b>{live.hzTarget?.toFixed(1) ?? "N/A"} Hz</b></div>
        <Gauge />
        <div class="stamp"><span class="muted">{status.cloudMode ? "Manual setting" : "Range"}</span><b>{status.cloudMode ? (live.manualHz != null ? `${live.manualHz} Hz` : "N/A") : (live.hzMin != null && live.hzMax != null ? `${live.hzMin}–${live.hzMax} Hz` : "N/A")}</b>{status.cloudMode && <span class="muted">{status.vfdHardwareConnected ? "Drive connected" : "Drive unverified"}</span>}</div>
      </div>
      {(showMotorRow || status.cloudMode) && (
        <div class="grid2 telemetry-times centered-metrics">
          <Metric label="Runtime" value={live.runtime ?? "N/A"} unit="" note="" />
          <Metric label="Downtime" value={live.downtime ?? "N/A"} unit="" note="" />
        </div>
      )}
      <div class="grid2 today centered-today">
        <div class="card">
          <span class="muted">Production Today</span>
          <div class="big">{live.tonnes != null && <span class="approx" aria-label="approximately">≈</span>}{live.tonnes ?? "N/A"} <i>tonnes</i></div>
          <div class="row"><div class="bar go grow"><div style={{ width: `${pct}%` }} /></div><b>{pct == null ? "N/A" : `${pct}%`}</b></div>
          <span class="muted">Target: {live.target?.toLocaleString('en-US') ?? 'N/A'} t</span>
          <span class="muted">Rate: {live.tph ?? '--'} TPH</span>
        </div>
        <div class="card">
          <span class="muted">Machine Control</span>
          <div class="mode-status"><span class={`mode-badge ${live.mode === 'AUTO' ? 'automatic' : live.mode === 'MANUAL' ? 'manual' : 'unknown'}`}>{live.mode === 'AUTO' ? 'AUTO' : live.mode === 'MANUAL' ? 'MANUAL' : 'NO DATA'}</span></div>
        </div>
      </div>
      {status.cloudMode && (
        <>
          <h2>Analytics &amp; OEE</h2>
          <div class="grid2 centered-metrics">
            <Metric label="Availability" value={live.availability ?? 'N/A'} unit={live.availability != null ? '%' : ''} note="" />
            <Metric label="Performance" value={live.performance ?? 'N/A'} unit={live.performance != null ? '%' : ''} note="" />
            <Metric label="Quality" value={live.quality ?? 'N/A'} unit={live.quality != null ? '%' : ''} note="" />
            <Metric label="Overall OEE" value={live.oee ?? 'N/A'} unit={live.oee != null ? '%' : ''} note="" />
          </div>
        </>
      )}
      <div class="card latest">
        <div class="row"><h2>Recent alerts</h2><a href="#alerts">View all ({alerts.length})</a></div>
        <ul>
          {!latest.length && <li><span class="muted">No recent alerts</span></li>}
          {latest.map(([time, name, type, id]) => (
            <li key={id ?? time}><span class="muted">{time}</span><span>{name}</span><b class={type === 'Alarm' ? 'bad' : 'warn'}>{type}</b></li>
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
    <Screen title="Alerts" sub="Recent source alert history">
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
            {!visibleAlerts.length && <tr><td colSpan="4" class="center muted">No {filter.toLowerCase()} alerts</td></tr>}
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
      <Feed />
      {full && <div class="camera-fullscreen" role="dialog" aria-modal="true" aria-label="Camera full screen">
        <button type="button" class="camera-close" onClick={() => setFull(false)}>✕ Close</button>
        <Feed />
      </div>}
      <span class="muted center">
        {isSample ? 'Demo picture. The live camera is not connected yet.' : status.simulated ? 'Simulator picture, not the real camera.' : status.online.camera ? 'Camera connected' : 'Camera not connected'}
      </span>

    </Screen>
  );
}

function Toggle({ store, id, title, note, disabled = false }) {
  const [on, setOn] = useState(() => store.get(id) !== 'off');
  return (
    <label class={`card row ${disabled ? 'toggle-disabled' : ''}`}>
      <span><b>{title}</b><br /><span class="muted">{note}</span></span>
      <input type="checkbox" role="switch" class="switch" disabled={disabled} checked={disabled ? false : on} onChange={(e) => { setOn(e.currentTarget.checked); store.set(id, e.currentTarget.checked ? 'on' : 'off'); }} />
    </label>
  );
}

const Info = ({ title, note, value }) => (
  <div class="card row"><span><b>{title}</b><br /><span class="muted">{note}</span></span><b class="nowrap">{value}</b></div>
);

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
      <h2>Notifications</h2>
      <Toggle store={store} id="push" title="Push notification" note="Not available yet" disabled />
      <Toggle store={store} id="sound" title="Alarm sound" note="Not available yet" disabled />
      <h2>AI and camera</h2>
      <details class="card ai-behaviour"><summary>AI behaviour (reference)</summary>
        <table class="small"><thead><tr><th>Camera sees</th><th>Action</th><th>Feeder</th></tr></thead>
          <tbody>{matrix.map(([sees, action, hz, tone]) => (
            <tr key={sees}><td><b>{sees}</b></td><td>{action}</td><td class={tone}><b>{hz}</b></td></tr>
          ))}</tbody></table>
      </details>
      <Info title="Control mode" note="Machine control status" value={live.mode === 'AUTO' ? 'Auto' : live.mode === 'MANUAL' ? 'Manual' : 'No data'} />
      <Info title="Camera" note="Jaw mouth camera" value={isSample ? 'Demo' : status.online.camera ? 'Connected' : 'Offline'} />
    </Screen>
  );
}
