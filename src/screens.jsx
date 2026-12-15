import { createContext } from 'preact';
import { useContext, useState } from 'preact/hooks';
import { LayoutGrid, Bell, Video, ChartColumn, Settings as Gear, User, CircleUserRound, LogOut, Lock, Eye, EyeOff, ChevronRight, Sun, Moon } from 'lucide-preact';
import { isSample, machine, live, alerts, matrix, showMotorRow, status } from './data';
import { saveSettings, useCameraFrame } from './api';

const TABS = {
  dashboard: ['Dashboard', LayoutGrid],
  alerts: ['Alerts', Bell],
  camera: ['Camera', Video],
  reports: ['Reports', ChartColumn],
  settings: ['Settings', Gear],
};

export const Nav = ({ active }) => (
  <nav>
    {Object.entries(TABS).map(([key, [label, TabIcon]]) => (
      <a key={key} href={`#${key}`} aria-current={key === active ? 'page' : undefined}><TabIcon size={22} strokeWidth={1.8} aria-hidden="true" /><span>{label}</span></a>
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
  return (
    <>
      <header>
        <Brand />
        <UserMenu />
      </header>
      <main>
        {status.error && <p class="offline" role="alert">{status.error}</p>}
        {title && (
          <div class="title">
            <div><h1>{title}<em aria-hidden="true"> /</em></h1><p>{sub}</p></div>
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
  <div class="card metric"><span>{label}</span><b>{value} <i>{unit}</i></b><span>{note}</span></div>
);

// Half-circle gauge: the green arc shows where the frequency sits inside its range.
function Gauge() {
  const known = live.hz != null && live.hzMax > live.hzMin;
  const pct = known ? Math.max(0, Math.min(100, ((live.hz - live.hzMin) / (live.hzMax - live.hzMin)) * 100)) : 0;
  return (
    <div class="gauge">
      <svg aria-hidden="true" viewBox="0 0 160 86">
        <path d="M10 82a70 70 0 0 1 140 0" pathLength="100" stroke="#dde3ea" />
        {pct > 0 && <path d="M10 82a70 70 0 0 1 140 0" pathLength="100" stroke="#2e9e46" stroke-dasharray={`${pct} 100`} />}
      </svg>
      <span>REPORTED OUTPUT Hz</span>
      <b>{live.hz ?? '--'} <i>Hz</i></b>
    </div>
  );
}

export function Dashboard() {
  const pct = live.target > 0 && live.tonnes != null ? Math.max(0, Math.min(100, Math.round((live.tonnes / live.target) * 100))) : null;
  const state = live.running == null ? 'NO DATA' : live.running ? 'RUNNING' : 'STOPPED';
  const latest = alerts.slice(0, 10); // newest first; the Alerts page lists all of them
  return (
    <Screen>
      <div class={`card row state ${live.running ? '' : 'off'}`}>
        <div><span class="muted">Crusher Status</span><div class={`status ${live.running ? 'ok' : 'bad'}`}>● {state}</div></div>
        <div class="stamp"><span class="muted">Since</span><b>{live.since}</b></div>
        <div class="stamp"><span class="muted">Updated</span><b>{live.updated}</b>{status.cloudMode && <span class="muted">{Number.isFinite(status.syncAge) ? `${Math.round(status.syncAge)}s behind` : "Sync age unknown"}</span>}</div>
      </div>
      <div class="grid2">
        <a class="camlink" href="#camera" aria-label="Open camera"><Feed /></a>
        <div class="card feeder">
          <span class="muted">AI FEEDER STATUS</span>
          <b class="state-name">{live.feeder ?? 'NO DATA'}</b>
          <div class="row"><span class="muted">AI Confidence</span><b>{live.confidence ?? '--'}%</b></div>
          <div class="bar thin go"><div style={{ width: `${live.confidence ?? 0}%` }} /></div>
        </div>
      </div>
      <div class="card vfd">
        <div class="stamp"><span class="muted">Command</span><b>{live.hzTarget?.toFixed(1) ?? "N/A"} Hz</b></div>
        <Gauge />
        <div class="stamp"><span class="muted">Hardware VFD</span><b>{status.cloudMode ? (status.vfdHardwareConnected ? "Connected" : "Disconnected") : (live.hzMin != null && live.hzMax != null ? `${live.hzMin}–${live.hzMax} Hz` : "N/A")}</b></div>
      </div>
      {(showMotorRow || status.cloudMode) && (
        <div class="grid3">
          <Metric label="Motor Current" value={live.amps ?? "N/A"} unit={live.amps != null ? "A" : ""} note={live.ampsLimit > 0 ? `Limit: ${live.ampsLimit} A` : "Limit unavailable"} />
          <Metric label="Runtime Today" value={live.runtime ?? "N/A"} unit="" note={status.cloudMode ? "Observed telemetry" : "Shift from 09:00"} />
          <Metric label="Downtime Today" value={live.downtime ?? "N/A"} unit="" note={status.cloudMode ? "Observed telemetry" : `${live.stops} stops`} />
        </div>
      )}
      <div class="grid2 today">
        <div class="card">
          <span class="muted">Production Today</span>
          <div class="big">{live.tonnes ?? "N/A"} <i>tonnes</i> <span aria-label="approximately">≈</span></div>
          <div class="row"><div class="bar go grow"><div style={{ width: `${pct}%` }} /></div><b>{pct == null ? "N/A" : `${pct}%`}</b></div>
          <span class="muted">Target: {live.target?.toLocaleString('en-US') ?? 'N/A'} t</span>
          <span class="muted">Rate: {live.tph ?? '--'} TPH</span>
        </div>
        <div class="card">
          <span class="muted">Machine Control</span>
          <ul class="modes">
            {['AUTO', 'MANUAL'].map((m) => (
              <li key={m} class={live.mode === m ? 'on' : ''} aria-current={live.mode === m ? 'true' : undefined}>{m === 'AUTO' ? 'Auto' : 'Manual'}</li>
            ))}
          </ul>
          <span class="muted">{live.mode === 'AUTO' ? 'Feeder speed is set by AI' : live.mode === 'MANUAL' ? 'Operator controls the feeder' : 'No data from the machine'}</span>
        </div>
      </div>
      {status.cloudMode && (
        <>
          <h2>Analytics &amp; OEE</h2>
          <div class="grid2">
            <Metric label="Availability" value={live.availability ?? 'N/A'} unit={live.availability != null ? '%' : ''} note="Observed telemetry only" />
            <Metric label="Performance" value={live.performance ?? 'N/A'} unit={live.performance != null ? '%' : ''} note={live.performanceNote || 'Basis unavailable'} />
            <Metric label="Quality" value={live.quality ?? 'N/A'} unit={live.quality != null ? '%' : ''} note="Production quality" />
            <Metric label="Overall OEE" value={live.oee ?? 'N/A'} unit={live.oee != null ? '%' : ''} note={live.oee == null ? 'Insufficient data' : 'Equipment effectiveness'} />
          </div>
        </>
      )}
      <div class="card latest">
        <div class="row"><h2>Recent alerts</h2><a href="#alerts">View all ({alerts.length})</a></div>
        <ul>
          {!latest.length && <li><span class="muted">No alerts today</span></li>}
          {latest.map(([time, name, type, id]) => (
            <li key={id ?? time}><span class="muted">{time}</span><span>{name}</span><b class={type === 'Alarm' ? 'bad' : 'warn'}>{type}</b></li>
          ))}
        </ul>
      </div>
    </Screen>
  );
}

export function Alerts() {
  const count = (t) => alerts.filter((a) => a[2] === t).length;
  return (
    <Screen title="Alerts" sub="Recent source alert history">
      {alerts.length > 0 && <div class="note"><b>Latest · {alerts[0][0]}</b><br />{alerts[0][1]}<br /><a href="#camera">View camera</a></div>}
      <div class="row"><h2>Recent alert list</h2><span class="muted">{count('Alarm')} alarms · {count('Warning')} warnings</span></div>
      <div class="card flush">
        <table>
          <thead><tr><th>S.No</th><th>Time</th><th>Alarm name</th><th>Type</th></tr></thead>
          <tbody>
            {alerts.map(([time, name, type, id], i) => (
              <tr key={id ?? time}><td>{i + 1}</td><td>{time}</td><td>{name}</td><td class={type === 'Alarm' ? 'bad' : 'warn'}><b>{type}</b></td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <span class="muted">Equipment: {machine.name}</span>
    </Screen>
  );
}

export function Camera() {
  return (
    <Screen title="Camera" sub="Live view only">
      <Feed />
      <span class="muted center">
        {isSample ? 'Demo picture. The live camera is not connected yet.' : status.simulated ? 'Simulator picture, not the real camera.' : status.online.camera ? 'Camera connected' : 'Camera not connected'}
      </span>
      <details class="card" open>
        <summary>Decision matrix</summary>
        <table class="small">
          <thead><tr><th>Camera sees</th><th>Action</th><th>Feeder</th></tr></thead>
          <tbody>
            {matrix.map(([sees, action, hz, tone]) => (
              <tr key={sees}><td><b>{sees}</b></td><td>{action}</td><td class={`nowrap ${tone}`}><b>{hz}</b></td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </Screen>
  );
}

function Toggle({ store, id, title, note }) {
  const [on, setOn] = useState(() => store.get(id) !== 'off');
  return (
    <label class="card row">
      <span><b>{title}</b><br /><span class="muted">{note}</span></span>
      <input type="checkbox" checked={on} onChange={(e) => { setOn(e.currentTarget.checked); store.set(id, e.currentTarget.checked ? 'on' : 'off'); }} />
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

const FIELDS = [
  ['amps_limit', 'ampsLimit', 'Current limit (A)'],
  ['hz_min', 'hzMin', 'Minimum frequency (Hz)'],
  ['hz_target', 'hzTarget', 'Target frequency (Hz)'],
  ['hz_max', 'hzMax', 'Maximum frequency (Hz)'],
  ['target_tonnes', 'target', 'Daily target (tonnes)'],
];

// Live mode, admin only. These limits are used by the app and alerts; they are not sent to the PLC.
function LimitsForm() {
  const [values, setValues] = useState(() => Object.fromEntries(FIELDS.map(([key, from]) => [key, live[from]])));
  const [message, setMessage] = useState('');
  const save = async (e) => {
    e.preventDefault();
    setMessage('Saving...');
    try {
      await saveSettings(Object.fromEntries(FIELDS.map(([key]) => [key, Number(values[key])])));
      setMessage('Saved.');
    } catch (problem) {
      setMessage(problem.message);
    }
  };
  return (
    <form class="card limits" onSubmit={save}>
      {FIELDS.map(([key, , label]) => (
        <label class="date" key={key}>{label}
          <input type="number" inputmode="decimal" step="any" value={values[key]} onInput={(e) => { const value = e.currentTarget.value; setValues((v) => ({ ...v, [key]: value })); }} />
        </label>
      ))}
      <button class="dark">Save limits</button>
      <span class="muted" role="status">{message || 'These limits are not sent to the machine.'}</span>
    </form>
  );
}

export function Settings({ store }) {
  const { user } = useContext(Session);
  return (
    <Screen title="Settings" sub={`Signed in as ${user}`}>
      <h2>Appearance</h2>
      <Appearance store={store} />
      <h2>Notifications</h2>
      <Toggle store={store} id="push" title="Push notification" note={isSample ? 'Starts when the server is connected' : 'Not available yet'} />
      <Toggle store={store} id="sound" title="Alarm sound" note={isSample ? 'Starts when the server is connected' : 'Not available yet'} />
      <h2>Machine limits</h2>
      {!isSample && status.role === 'admin' && !status.cloudMode && live.ampsLimit > 0 ? <LimitsForm /> : (
        <>
          <Info title="Current limit" note="Warn above this value" value={live.ampsLimit != null ? `${live.ampsLimit} A` : 'N/A'} />
          <Info title="Feeder frequency" note="Minimum and maximum" value={live.hzMin != null && live.hzMax != null ? `${live.hzMin}–${live.hzMax} Hz` : 'N/A'} />
        </>
      )}
      <h2>AI and camera</h2>
      <Info title="Control mode" note="Machine control status" value={live.mode === 'AUTO' ? 'Auto' : live.mode === 'MANUAL' ? 'Manual' : 'No data'} />
      <Info title="Camera" note="Jaw mouth camera" value={isSample ? 'Demo' : status.online.camera ? 'Connected' : 'Offline'} />
    </Screen>
  );
}
