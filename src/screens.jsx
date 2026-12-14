import { useState } from 'preact/hooks';
import { isSample, machine, live, alerts, matrix, reports, reasons } from './data';
import { downloadReport } from './report';

const ICONS = {
  dashboard: ['Dashboard', 'M4 4h6v8H4zM14 4h6v5h-6zM14 13h6v7h-6zM4 16h6v4H4z'],
  alerts: ['Alerts', 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4'],
  camera: ['Camera', 'M3 7h12v10H3zM15 10l6-3v10l-6-3z'],
  reports: ['Reports', 'M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-7'],
  settings: ['Settings', 'M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4'],
};

const Icon = ({ d }) => (
  <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d={d} /></svg>
);

export const Nav = ({ active }) => (
  <nav>
    {Object.entries(ICONS).map(([key, [label, d]]) => (
      <a key={key} href={`#${key}`} aria-current={key === active ? 'page' : undefined}><Icon d={d} /><span>{label}</span></a>
    ))}
  </nav>
);

function Screen({ title, sub, children }) {
  return (
    <>
      <header>
        <div><h1>{title}</h1><small>{sub}</small></div>
        {isSample && <span class="badge">SAMPLE DATA</span>}
      </header>
      <main>{children}</main>
    </>
  );
}

// Put your logo at public/logo.png. Until then a placeholder box is shown.
function Logo() {
  const [missing, setMissing] = useState(false);
  return (
    <div class="logo">
      {missing ? 'COMPANY LOGO' : <img src="./logo.png" alt="Company logo" onError={() => setMissing(true)} />}
    </div>
  );
}

export function Login({ onLogin }) {
  const [id, setId] = useState('');
  const [pwd, setPwd] = useState('');
  const [keep, setKeep] = useState(false);
  const [error, setError] = useState('');
  const submit = (e) => {
    e.preventDefault();
    if (!id.trim() || !pwd) return setError('Enter your user ID and password.');
    onLogin(id.trim(), keep);
  };
  return (
    <div class="shell login">
      <div class="hero">
        <Logo />
        <h1>Jaw AI</h1>
        <p>Smart monitoring for jaw crushers</p>
        <svg aria-hidden="true" viewBox="0 0 342 150">
          <path d="M30 0h55l62 150h-55zM312 0h-55l-62 150h55z" fill="#F2A93B" />
          <path d="M58 14l20 8M70 44l20 8M83 74l20 8M95 104l20 8M284 14l-20 8M272 44l-20 8M259 74l-20 8M247 104l-20 8" stroke="#243447" stroke-width="5" stroke-linecap="round" />
          <path d="M134 34l36-16 34 22-10 34-44 4z" fill="#C9CED3" /><path d="M153 92l26-8 16 20-20 16-22-8z" fill="#9AA3AC" /><path d="M164 130l12-3 8 11-10 9-11-6z" fill="#C9CED3" />
        </svg>
      </div>
      <form onSubmit={submit} noValidate>
        <label for="uid">User ID</label>
        <input id="uid" autocomplete="username" autocapitalize="none" placeholder="Enter your user ID" value={id} onInput={(e) => setId(e.currentTarget.value)} />
        <label for="pwd">Password</label>
        <input id="pwd" type="password" autocomplete="current-password" placeholder="Enter your password" value={pwd} onInput={(e) => setPwd(e.currentTarget.value)} />
        <label class="keep"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.currentTarget.checked)} />Keep me signed in</label>
        {error && <p class="bad" role="alert">{error}</p>}
        <button class="primary">Sign in</button>
        <p class="muted center">{isSample ? 'Demo version: any user ID and password will work.' : 'Forgot password? Contact your plant admin.'}</p>
      </form>
    </div>
  );
}

const Feed = () => (
  <svg class="feed" role="img" aria-label="Illustration of the camera view with one AI detection box" viewBox="0 0 366 190">
    <path d="M40 0L150 190H95L0 30V0zM326 0L216 190H271L366 30V0z" fill="#3A474A" />
    <path d="M95 140l25-30 35 8 15 30-30 20-32-6zM165 100l30-18 38 20-8 34-40 6zM205 150l30-12 18 25-25 18-24-8zM130 170l30-14 28 18-6 16h-44z" fill="#8B8F8C" />
    <rect x="160" y="78" width="78" height="68" fill="none" stroke="#FF9B3D" stroke-width="2.5" />
    <rect x="160" y="62" width="92" height="16" fill="#FF9B3D" /><text x="164" y="74" font-size="11" fill="#15282C" font-weight="700">Big rock 91%</text>
    <circle cx="18" cy="172" r="5" fill="#FF5A4D" /><text x="28" y="176" font-size="11" fill="#fff" font-weight="700">DEMO</text>
  </svg>
);

const Metric = ({ label, value, unit, note }) => (
  <div class="card metric"><span>{label}</span><b>{value} <i>{unit}</i></b><span>{note}</span></div>
);

export function Dashboard() {
  const pct = Math.min(100, Math.round((live.tonnes / live.target) * 100));
  return (
    <Screen title="Jaw AI" sub={`${machine.plant} · ${machine.name}`}>
      <div class="card row">
        <div><span class="muted">Running status</span><div class={`status ${live.running ? 'ok' : 'bad'}`}>● {live.running ? 'RUNNING' : 'STOPPED'}</div></div>
        <div class="muted right">Since {live.since}<br />Updated {live.updated}</div>
      </div>
      <a href="#camera" aria-label="Open camera"><Feed /></a>
      <div class="grid2">
        <Metric label="VFD frequency" value={live.hz} unit="Hz" note={`Feeder · range ${live.hzMin}–${live.hzMax}`} />
        <Metric label="Motor current" value={live.amps} unit="A" note={`Limit ${live.ampsLimit} A`} />
        <Metric label="Runtime today" value={live.runtime} unit="hrs" note="Shift from 09:00" />
        <Metric label="Downtime today" value={live.downtime} unit="hrs" note={`${live.stops} stops`} />
      </div>
      <div class="card">
        <div class="row"><h2>Production today</h2><span class="muted">Target {live.target.toLocaleString()} t</span></div>
        <div class="big">{live.tonnes} <i>tonnes · {live.tph} TPH</i></div>
        <div class="bar"><div style={{ width: `${pct}%` }} /></div>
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
  const [result, setResult] = useState('');
  return (
    <Screen title="Camera module" sub="Live view · AI detection">
      <Feed />
      <div class="card suggest">
        <div><b>AI suggestion:</b> Big rock found. Stop the feeder.</div>
        {result ? <p class="muted" role="status">{result}</p> : (
          <div class="grid2">
            <button class="accept" onClick={() => setResult('Demo only: accepted. No command was sent to the machine.')}>Accept</button>
            <button class="outline" onClick={() => setResult('Demo only: suggestion ignored.')}>Ignore</button>
          </div>
        )}
      </div>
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
      <button class="dark" onClick={download}>Download report (PDF)</button>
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

export function Settings({ user, onLogout, store }) {
  return (
    <Screen title="Settings" sub={`Signed in as ${user}`}>
      <h2>Notifications</h2>
      <Toggle store={store} id="push" title="Push notification" note="Starts when the server is connected" />
      <Toggle store={store} id="sound" title="Alarm sound" note="Starts when the server is connected" />
      <h2>Machine limits</h2>
      <Info title="Current limit" note="Warn above this value" value={`${live.ampsLimit} A`} />
      <Info title="Feeder frequency" note="Minimum and maximum" value={`${live.hzMin}–${live.hzMax} Hz`} />
      <h2>AI and camera</h2>
      <Info title="Control mode" note="Operator accepts each action" value="Suggest only" />
      <Info title="Camera" note="Jaw mouth camera" value={isSample ? 'Demo' : 'Connected'} />
      <button class="link" onClick={onLogout}>Log out</button>
    </Screen>
  );
}
