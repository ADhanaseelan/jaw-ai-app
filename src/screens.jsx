import { createContext } from 'preact';
import { useContext, useEffect, useState } from 'preact/hooks';
import { LayoutGrid, Bell, Video, ChartColumn, Settings as Gear, User, CircleUserRound, LogOut, Lock, Eye, EyeOff, ChevronRight, Download } from 'lucide-preact';
import { isSample, machine, live, alerts, matrix, reports, reasons, showMotorRow } from './data';
import { downloadReport } from './report';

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

const Brands = () => <img class="brands" src="./brands.png" alt="Nithil Innovations and Kannan Blue Metals" />;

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

function Screen({ title, sub, popup, children }) {
  return (
    <>
      <header>
        <Brands />
        <UserMenu />
      </header>
      <main>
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

// To use your own logo on the login page, save it as public/logo.png.
function LoginLogo() {
  const [missing, setMissing] = useState(false);
  return missing
    ? <div class="logo-fallback"><Brands /></div>
    : <img class="login-logo" src="./logo.png" alt="Company logo" onError={() => setMissing(true)} />;
}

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
  const submit = (e) => {
    e.preventDefault();
    if (!id.trim() || !pwd) return setError('Enter your username and password.');
    onLogin(id.trim(), keep);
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
        <button class="signin">Sign In</button>
        {isSample && <p class="muted center">Demo version</p>}
      </form>
    </div>
  );
}

const Feed = () => (
  <div class="cam">
    <img src="./feed.jpg" alt="Sample camera picture: big rock detected, 91 percent" />
    <span>● DEMO</span>
  </div>
);

const Metric = ({ label, value, unit, note }) => (
  <div class="card metric"><span>{label}</span><b>{value} <i>{unit}</i></b><span>{note}</span></div>
);

// Half-circle gauge: the green arc shows where the frequency sits inside its range.
function Gauge() {
  const pct = Math.max(0, Math.min(100, ((live.hz - live.hzMin) / (live.hzMax - live.hzMin)) * 100));
  return (
    <div class="gauge">
      <svg aria-hidden="true" viewBox="0 0 160 86">
        <path d="M10 82a70 70 0 0 1 140 0" pathLength="100" stroke="#dde3ea" />
        <path d="M10 82a70 70 0 0 1 140 0" pathLength="100" stroke="#2e9e46" stroke-dasharray={`${pct} 100`} />
      </svg>
      <span>VFD FREQUENCY</span>
      <b>{live.hz} <i>Hz</i></b>
    </div>
  );
}

export function Dashboard() {
  const pct = Math.min(100, Math.round((live.tonnes / live.target) * 100));
  const latest = alerts.slice(0, 10); // newest first; the Alerts page lists all of them
  return (
    <Screen>
      <div class={`card row state ${live.running ? '' : 'off'}`}>
        <div><span class="muted">Crusher Status</span><div class={`status ${live.running ? 'ok' : 'bad'}`}>● {live.running ? 'RUNNING' : 'STOPPED'}</div></div>
        <div class="stamp"><span class="muted">Since</span><b>{live.since}</b></div>
        <div class="stamp"><span class="muted">Updated</span><b>{live.updated}</b></div>
      </div>
      <div class="grid2">
        <a class="camlink" href="#camera" aria-label="Open camera"><Feed /></a>
        <div class="card feeder">
          <span class="muted">AI FEEDER STATUS</span>
          <b class="state-name">{live.feeder}</b>
          <div class="row"><span class="muted">AI Confidence</span><b>{live.confidence}%</b></div>
          <div class="bar thin go"><div style={{ width: `${live.confidence}%` }} /></div>
        </div>
      </div>
      <div class="card vfd">
        <div class="stamp"><span class="muted">Target</span><b>{live.hzTarget.toFixed(1)} Hz</b></div>
        <Gauge />
        <div class="stamp"><span class="muted">Range</span><b>{live.hzMin}–{live.hzMax} Hz</b></div>
      </div>
      {showMotorRow && (
        <div class="grid3">
          <Metric label="Motor Current" value={live.amps} unit="A" note={`Limit: ${live.ampsLimit} A`} />
          <Metric label="Runtime Today" value={live.runtime} unit="h" note="Shift from 09:00" />
          <Metric label="Downtime Today" value={live.downtime} unit="h" note={`${live.stops} stops`} />
        </div>
      )}
      <div class="grid2 today">
        <div class="card">
          <span class="muted">Production Today</span>
          <div class="big">{live.tonnes} <i>tonnes</i> <span aria-label="approximately">≈</span></div>
          <div class="row"><div class="bar go grow"><div style={{ width: `${pct}%` }} /></div><b>{pct}%</b></div>
          <span class="muted">Target: {live.target.toLocaleString('en-US')} t</span>
          <span class="muted">Rate: {live.tph} TPH</span>
        </div>
        <div class="card">
          <span class="muted">Machine Control</span>
          <ul class="modes">
            {['AUTO', 'MANUAL'].map((m) => (
              <li key={m} class={live.mode === m ? 'on' : ''} aria-current={live.mode === m ? 'true' : undefined}>{m === 'AUTO' ? 'Auto' : 'Manual'}</li>
            ))}
          </ul>
          <span class="muted">{live.mode === 'AUTO' ? 'Feeder speed is set by AI' : 'Operator controls the feeder'}</span>
        </div>
      </div>
      <div class="card latest">
        <div class="row"><h2>Latest alerts</h2><a href="#alerts">View all ({alerts.length})</a></div>
        <ul>
          {latest.map(([time, name, type]) => (
            <li key={time}><span class="muted">{time}</span><span>{name}</span><b class={type === 'Alarm' ? 'bad' : 'warn'}>{type}</b></li>
          ))}
        </ul>
      </div>
    </Screen>
  );
}

export function Alerts() {
  const count = (t) => alerts.filter((a) => a[2] === t).length;
  return (
    <Screen title="Alerts" sub="Table list and notification">
      <div class="note"><b>Latest · {alerts[0][0]}</b><br />{alerts[0][1]}. Feeder stop suggested.<br /><a href="#camera">View camera</a></div>
      <div class="row"><h2>Alert list · today</h2><span class="muted">{count('Alarm')} alarms · {count('Warning')} warnings</span></div>
      <div class="card flush">
        <table>
          <thead><tr><th>S.No</th><th>Time</th><th>Alarm name</th><th>Type</th></tr></thead>
          <tbody>
            {alerts.map(([time, name, type], i) => (
              <tr key={time}><td>{i + 1}</td><td>{time}</td><td>{name}</td><td class={type === 'Alarm' ? 'bad' : 'warn'}><b>{type}</b></td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <span class="muted">Equipment: {machine.name}</span>
    </Screen>
  );
}

export function Camera() {
  const [connected, setConnected] = useState(false);
  const [asking, setAsking] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(''), 4000);
    return () => clearTimeout(timer);
  }, [message]);

  // Demo switch. With a real controller, set these from the connection status.
  const connect = (on) => { setConnected(on); setAsking(on); setMessage(''); };
  const answer = (text) => { setAsking(false); setMessage(text); };

  const popup = asking ? (
    <div class="sheet" role="dialog" aria-label="AI suggestion">
      <div><b>AI suggestion</b><br />Big rock found. Stop the feeder.</div>
      <div class="grid2">
        <button class="accept" onClick={() => answer('Accepted (demo). No command was sent to the machine.')}>Accept</button>
        <button class="outline" onClick={() => answer('Suggestion ignored (demo).')}>Ignore</button>
      </div>
    </div>
  ) : message ? <div class="sheet toast" role="status">{message}</div> : null;

  return (
    <Screen title="Camera module" sub="Live view · AI detection" popup={popup}>
      <Feed />
      <label class="card row">
        <span><b>Machine device</b><br /><span class="muted">{connected ? 'Connected (demo)' : 'Not connected'}</span></span>
        <input type="checkbox" role="switch" class="switch" checked={connected} onChange={(e) => connect(e.currentTarget.checked)} />
      </label>
      <h2>Decision matrix</h2>
      <div class="card flush">
        <table class="small">
          <thead><tr><th>Camera sees</th><th>Action</th><th>Feeder</th></tr></thead>
          <tbody>
            {matrix.map(([sees, action, hz, tone]) => (
              <tr key={sees}><td><b>{sees}</b></td><td>{action}</td><td class={`nowrap ${tone}`}><b>{hz}</b></td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </Screen>
  );
}

export function Reports() {
  const [period, setPeriod] = useState('Day');
  const [error, setError] = useState('');
  const r = reports[period];
  const max = Math.max(...r.bars.map((b) => b[1]));
  const download = () => {
    setError('');
    downloadReport(period).catch((e) => {
      if (!/cancel/i.test(e?.message)) setError('Could not create the report. Try again.');
    });
  };
  return (
    <Screen title="Reports and analytics" sub="Day, week and month">
      <div class="grid3">
        {Object.keys(reports).map((p) => (
          <button key={p} class={p === period ? 'tab on' : 'tab'} aria-pressed={p === period} onClick={() => setPeriod(p)}>{p}</button>
        ))}
      </div>
      <div class="grid3">
        <Metric label="Production" value={r.tonnes} unit="t" note="total" />
        <Metric label="Runtime" value={r.run} unit="h" note="total" />
        <Metric label="Downtime" value={r.down} unit="h" note="total" />
      </div>
      <div class="card">
        <h2>Production · {r.unit} (t)</h2>
        <div class="chart">
          {r.bars.map(([label, v]) => (
            <div key={label}><span>{v}</span><div style={{ height: `${Math.round((v / max) * 85)}px` }} /><span class="muted">{label}</span></div>
          ))}
        </div>
      </div>
      <div class="card">
        <h2>Downtime reasons</h2>
        {reasons.map(([name, p]) => (
          <div class="reason" key={name}><div class="row"><span>{name}</span><b>{p}%</b></div><div class="bar thin"><div style={{ width: `${p}%` }} /></div></div>
        ))}
      </div>
      {error && <p class="bad" role="alert">{error}</p>}
      <button class="dark" onClick={download}><Download size={18} aria-hidden="true" /> Download report (PDF)</button>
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

export function Settings({ store }) {
  const { user } = useContext(Session);
  return (
    <Screen title="Settings" sub={`Signed in as ${user}`}>
      <h2>Notifications</h2>
      <Toggle store={store} id="push" title="Push notification" note="Starts when the server is connected" />
      <Toggle store={store} id="sound" title="Alarm sound" note="Starts when the server is connected" />
      <h2>Machine limits</h2>
      <Info title="Current limit" note="Warn above this value" value={`${live.ampsLimit} A`} />
      <Info title="Feeder frequency" note="Minimum and maximum" value={`${live.hzMin}–${live.hzMax} Hz`} />
      <h2>AI and camera</h2>
      <Info title="Control mode" note="Machine control status" value={live.mode === 'AUTO' ? 'Auto' : 'Manual'} />
      <Info title="Camera" note="Jaw mouth camera" value={isSample ? 'Demo' : 'Connected'} />
    </Screen>
  );
}
