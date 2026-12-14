import { useState } from 'preact/hooks';
import { isSample, machine, live, alerts, matrix, reports, reasons, showMotorRow } from './data';
import { downloadReport } from './report';

const ICONS = {
  dashboard: ['Dashboard', 'M4 4h6v8H4zM14 4h6v5h-6zM14 13h6v7h-6zM4 16h6v4H4z'],
  alerts: ['Alerts', 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4'],
  camera: ['Camera', 'M3 7h12v10H3zM15 10l6-3v10l-6-3z'],
  reports: ['Reports', 'M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-7'],
  settings: ['Settings', 'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM10 3h4l.5 2.5 2 1.2 2.4-.9 2 3.4-1.9 1.700v2.200l1.900 1.700-2 3.4-2.4-.9-2 1.200L14 21h-4l-.5-2.500-2-1.200-2.4.9-2-3.4 1.900-1.700v-2.200L3.100 9.200l2-3.4 2.4.9 2-1.200z'],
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

const Brands = () => <img class="brands" src="./brands.png" alt="Nithil Innovations and Kannan Blue Metals" />;

function Screen({ title, sub, children }) {
  return (
    <>
      <header>
        <Brands />
        <a class="bell" href="#alerts" aria-label="Alerts, new"><Icon d={ICONS.alerts[1]} /></a>
      </header>
      <main>
        <div class="title">
          <div><h1>{title}<em aria-hidden="true"> /</em></h1><p>{sub}</p></div>
          {isSample && <span class="chip">Sample data</span>}
        </div>
        {children}
      </main>
    </>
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
        <Brands />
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
  const [time, name] = alerts[0];
  return (
    <Screen title="Jaw AI" sub="AI-Powered Crusher Automation">
      <div class="plant">{machine.plant} · {machine.name}</div>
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
          <span class="muted">Auto Control (VFD)</span>
          <span class="pill">{live.control}</span>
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
      <div class="card">
        <span class="muted">Production Today</span>
        <div class="row"><div class="big">{live.tonnes} <i>tonnes</i></div><span class="chip">{live.tph} TPH</span></div>
        <div class="row"><div class="bar go grow"><div style={{ width: `${pct}%` }} /></div><b>{pct}%</b></div>
        <span class="muted">Target: {live.target.toLocaleString('en-US')} t</span>
      </div>
      <a class="banner" href="#alerts"><Icon d={ICONS.alerts[1]} /><b>{name} · {time}</b><span aria-hidden="true">›</span></a>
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
