import { Component } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { LayoutDashboard, Factory, ChartColumn, Settings2, UsersRound, ShieldCheck, LogOut, ChevronRight, Camera, Activity, CircleUserRound, Plus, RefreshCw, LockKeyhole, AlertCircle, Sun, Moon, X } from 'lucide-preact';
import { live, machine, status, alerts } from './data';
import AdminDashboard from './AdminDashboard';
import { temporaryDashboardData as adminDemoData } from './adminTemporaryData';
import { useCameraFrame, adminListUsers, adminListPlants, adminCreateUser, adminSetUserActive } from './api';


// A rendering failure inside the dashboard must not leave the entire tab blank.
class DashboardRecovery extends Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error) { console.error('Admin Dashboard render error', error); }
  render({ children }, { error }) {
    if (!error) return children;
    return <section class="admin-panel" role="alert">
      <h3>Dashboard couldn't load</h3>
      <p>Dashboard preview encountered an error. Other admin pages remain available.</p>
      <p class="admin-muted">{String(error?.message || error)}</p>
      <button type="button" class="admin-action" onClick={()=>this.setState({error:null})}>Try dashboard again</button>
    </section>;
  }
}

const MENU = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'plants', label: 'Plants', icon: Factory },
  { id: 'reports', label: 'Reports', icon: ChartColumn },
  { id: 'settings', label: 'Settings', icon: Settings2 },
];
const fmt = (v, suffix = '') => v == null || v === '' ? '—' : String(v) + suffix;
const DEMO_MODE = import.meta.env.MODE === 'admin-demo';
const siteOnline = () => DEMO_MODE ? false : (status.cloudMode ? status.siteOnline === true : Boolean(status.online?.plc));
const demoStaffStorageKey = 'jawai-admin-demo-staff-v1';
const demoReadUsers = () => {
  try {
    const data = JSON.parse(localStorage.getItem(demoStaffStorageKey) || '[]');
    return Array.isArray(data) ? data : [];
  } catch { return []; }
};
const demoSaveUsers = (items) => {
  try { localStorage.setItem(demoStaffStorageKey, JSON.stringify(items)); } catch { /* local preview only */ }
};
const demoUserSeed = { username: 'demo', role: 'admin', plant_id: 'plant-001', active: true, managed: false };

const plantLabel = (plant) => plant?.name || machine.plant || 'Plant 1';

function SummaryCard({ caption, value, sub, tone }) {
  return <article class="admin-stat">
    <span class="admin-stat-label">{caption}</span>
    <strong class={tone ? 'admin-tone-' + tone : ''}>{value}</strong>
    <span class="admin-stat-sub">{sub}</span>
  </article>;
}
function DashboardPanel({ plant }) {
  const image = useCameraFrame();
  const online = siteOnline();
  const state = live.crusherState || (live.running == null ? 'UNKNOWN' : live.running ? 'RUNNING' : 'STOPPED');
  return <>
    <div class="admin-section-heading"><div><span class="admin-eyebrow">OPERATIONS OVERVIEW</span><h2>Plant monitoring</h2><p>{DEMO_MODE ? 'Illustrative sample values · NOT connected to factory' : 'Authorized cloud telemetry · last reported values'}</p></div><span class={'admin-live-tag ' + (online ? 'online' : 'offline')}>{DEMO_MODE ? '● Demo · offline' : online ? '● Site online' : '● Site offline / stale'}</span></div>
    <div class="admin-stat-grid">
      <SummaryCard caption={DEMO_MODE ? 'Demo plant cards' : 'Connected plants'} value="1" sub={DEMO_MODE ? 'Sample setup · not connected' : 'Multi-plant routing not enabled'}/>
      <SummaryCard caption="Crusher status" value={state} sub={DEMO_MODE ? 'SAMPLE ONLY — not live' : online ? 'Latest reported machine state' : 'Last known — verify onsite'} tone={state === 'RUNNING' ? 'ok' : state === 'STOPPED' ? 'danger' : ''}/>
      <SummaryCard caption="Output frequency" value={fmt(live.hz, ' Hz')} sub={DEMO_MODE ? 'Illustrative VFD value' : 'VFD-reported output'}/>
      <SummaryCard caption="AI confidence" value={fmt(live.confidence, '%')} sub={DEMO_MODE ? 'Sample feeder detection' : fmt(live.feeder, ' feeder status')}/>
    </div>
    <div class="admin-content-grid">
      <section class="admin-panel">
        <div class="admin-panel-heading"><div><h3>{DEMO_MODE ? 'Machine 1 · sample overview' : 'Live machine overview'}</h3><p>{plantLabel(plant)} · {plant?.machine || machine.name}{DEMO_MODE ? ' · Sample' : ''}</p></div><Activity size={20}/></div>
        <div class="admin-detail-list">
          <div><span>Machine status</span><b>{state}</b></div>
          <div><span>Control mode</span><b>{fmt(live.mode)}</b></div>
          <div><span>Runtime</span><b>{fmt(live.runtime)}</b></div>
          <div><span>Downtime</span><b>{fmt(live.downtime)}</b></div>
          <div><span>Production today</span><b>{fmt(live.tonnes, ' t')}</b></div>
          <div><span>Last update</span><b>{status.cloudMode && Number.isFinite(status.syncAge) ? Math.round(status.syncAge) + ' seconds ago' : fmt(live.updated)}</b></div>
        </div>
      </section>
      <section class="admin-panel">
        <div class="admin-panel-heading"><div><h3>Camera preview</h3><p>{DEMO_MODE ? 'Camera not connected in offline preview' : 'Read-only live JPEG relay'}</p></div><Camera size={20}/></div>
        <div class="admin-preview">{image && status.online?.camera ? <img src={image} alt="Plant 1 latest camera frame"/> : <div class="admin-preview-empty"><Camera size={27}/><span>Camera offline</span><small>{DEMO_MODE ? 'Preview mode · no camera data' : 'Awaiting fresh gateway frames'}</small></div>}</div>
        <span class={'admin-live-tag ' + (status.online?.camera ? 'online' : 'offline')}>{status.online?.camera ? '● Camera live' : '● Camera unavailable'}</span>
      </section>
    </div>
    <section class="admin-panel">
      <div class="admin-panel-heading"><div><h3>Recent alerts</h3><p>{DEMO_MODE ? 'Sample alerts for interface review' : 'Latest events from connected plant'}</p></div><AlertCircle size={20}/></div>
      {alerts.length ? <div class="admin-alerts">{alerts.slice(0,5).map((item,i)=><div key={(item[3] || item[0]) + String(i)}><span class={'admin-alert-dot ' + (item[2] === 'Alarm' ? 'danger' : 'warning')}/><div><b>{item[1]}</b><small>{item[2]}</small></div><time>{item[0]}</time></div>)}</div> : <p class="admin-muted">No current alert records available.</p>}
    </section>
  </>;
}
function PlantsPanel({ plants, loading, error, onReload, selectedPlant, setSelectedPlant, selectedMachine, setSelectedMachine, onViewDashboard }) {
  const connected = plants.length ? plants : [{ id:'plant-001',name:'Plant 1',machine:'Jaw Crusher 01',configured:true }];
  return <>
    <div class="admin-section-heading"><div><span class="admin-eyebrow">FACILITY DIRECTORY</span><h2>Plants & machines</h2><p>Plant-by-plant monitoring structure</p></div><button type="button" class="admin-outline" onClick={onReload}><RefreshCw size={16}/> Refresh</button></div>
    {error && <p class="admin-error" role="status">Unable to load plant directory: {error}. Showing known single-plant configuration.</p>}
    <div class="admin-plant-grid">
      {connected.map(plant=><article class={'admin-plant-card ' + (selectedPlant === plant.id ? 'admin-plant-selected' : '')} key={plant.id}>
        <div class="admin-plant-top"><span class="admin-plant-symbol"><Factory size={22}/></span><span class="admin-live-tag online">Configured</span></div>
        <h3>{plant.name}</h3><p>{plant.machine}</p>
        <button type="button" class="admin-plant-open" onClick={()=>{setSelectedPlant(plant.id);setSelectedMachine('machine-001');}}>View machines <ChevronRight size={17}/></button>
        <div class="admin-plant-footer"><span>Machine 1</span><b>{DEMO_MODE ? 'Demo only' : siteOnline() ? 'Cloud connected' : 'Offline / stale'}</b></div>
      </article>)}
      {['Plant 2','Plant 3'].map(name=><article class="admin-plant-card inactive" key={name}>
        <div class="admin-plant-top"><span class="admin-plant-symbol"><Factory size={22}/></span><span class="admin-live-tag offline">Not configured</span></div>
        <h3>{name}</h3><p>Machine assignment pending</p><div class="admin-plant-footer"><span>No gateway registered</span><LockKeyhole size={16}/></div>
      </article>)}
    </div>
    {selectedPlant && <section class="admin-panel admin-machine-panel">
      <div class="admin-panel-heading"><div><h3>Machine list · {connected.find(p=>p.id===selectedPlant)?.name || 'Plant 1'}</h3><p>Plant → Machine → Monitoring</p></div><Factory size={20}/></div>
      <button class={'admin-machine-item ' + (selectedMachine === 'machine-001' ? 'chosen' : '')} type="button" onClick={()=>setSelectedMachine('machine-001')}>
        <span class="admin-plant-symbol"><Activity size={21}/></span>
        <span><b>Machine 1 · Jaw Crusher 01</b><small>{DEMO_MODE ? 'Sample dashboard · offline demo' : 'Plant 1 cloud machine'}</small></span>
        <ChevronRight size={19}/>
      </button>
      <button class="admin-action admin-machine-action" type="button" onClick={onViewDashboard}>Open machine dashboard <ChevronRight size={16}/></button>
    </section>}
    <div class="admin-info"><ShieldCheck size={19}/><p>{loading ? 'Loading plant directory…' : DEMO_MODE ? 'Plant 1 and its machine are sample entries. Plant 2 and Plant 3 are placeholders for future onboarding.' : 'Current AWS receiver supports Plant 1 only. Plant 2/3 need secure per-plant backend onboarding.'}</p></div>
  </>;
}
function ReportsPanel({ plant }) {
  if (DEMO_MODE) {
    const all = adminDemoData.plants;
    const machines = all.flatMap(p=>p.machines);
    const produced = machines.reduce((sum,m)=>sum+(Number(m.production)||0),0);
    const operational = machines.filter(m=>m.state==='RUNNING').length;
    return <div class="admin-demo-reports">
      <div class="admin-section-heading"><div><span class="admin-eyebrow">FOUR-PLANT DEMO</span><h2>Plant reports</h2><p>Illustrative reporting across all four demo facilities · no AWS connection</p></div></div>
      <div class="admin-stat-grid">
        <SummaryCard caption="Total plants" value={all.length} sub="Temporary facilities"/>
        <SummaryCard caption="Running machines" value={operational+' / '+machines.length} sub="Temporary machine status"/>
        <SummaryCard caption="Sample production" value={produced.toLocaleString()+' t'} sub="Sum of demonstration values"/>
        <SummaryCard caption="Demo alerts" value={adminDemoData.alerts.length} sub="Illustrative events"/>
      </div>
      <section class="admin-panel">
        <div class="admin-panel-heading"><div><h3>Plant-by-plant summary</h3><p>All four facilities · read-only sample information</p></div><Factory size={20}/></div>
        <div class="admin-demo-report-list">
          {all.map(p=>{
            const active=p.machines.filter(m=>m.state==='RUNNING').length;
            const production=p.machines.reduce((sum,m)=>sum+(Number(m.production)||0),0);
            const alertCount=adminDemoData.alerts.filter(a=>a.plantId===p.id).length;
            return <article class="admin-demo-report-plant" key={p.id}>
              <img src={p.image} alt={p.client+' logo'} loading="lazy"/>
              <div class="admin-demo-report-copy">
                <strong>{p.name} · {p.client || 'Demo client'}</strong>
                <small>{p.location}</small>
                <span>{active}/{p.machines.length} running · {production.toLocaleString()} t sample · {alertCount} alerts</span>
              </div>
            </article>;
          })}
        </div>
      </section>
      <div class="admin-info"><ShieldCheck size={18}/><p>All figures are temporary demo records. Production reports, historical logs and exports require a separate, authorized live integration.</p></div>
    </div>;
  }
  return <>
    <div class="admin-section-heading"><div><span class="admin-eyebrow">PERFORMANCE</span><h2>Plant reports</h2><p>{DEMO_MODE ? 'Illustrative metrics, not actual production' : 'Available live operational summary'}</p></div><span class="admin-live-tag">{plantLabel(plant)}</span></div>
    <div class="admin-stat-grid">
      <SummaryCard caption="Runtime" value={fmt(live.runtime)} sub="Latest telemetry"/>
      <SummaryCard caption="Downtime" value={fmt(live.downtime)} sub="Latest telemetry"/>
      <SummaryCard caption="Production" value={fmt(live.tonnes, ' t')} sub="Unavailable if plant does not report tonnage"/>
      <SummaryCard caption="Average throughput" value={fmt(live.tph, ' t/h')} sub="Latest telemetry"/>
    </div>
    <section class="admin-panel"><div class="admin-panel-heading"><div><h3>Historical plant reports</h3><p>Administrator reporting workspace</p></div><ChartColumn size={21}/></div><div class="admin-empty"><ChartColumn size={30}/><b>Plant-specific report history not connected yet</b><p>The existing /api/reports endpoint is not plant-filtered. Multi-plant daily/monthly PDF reporting needs an authorized plant-scoped backend before production use.</p></div></section>
  </>;
}
function SettingsPanel({ users, loading, error, onRefresh, onCreate, onToggle, busy, user, createRequest = 0 }) {
  const [expanded,setExpanded] = useState(false);
  useEffect(()=>{ if (createRequest > 0) setExpanded(true); },[createRequest]);
  const [name,setName] = useState('');
  const [password,setPassword] = useState('');
  const [role,setRole] = useState('operator');
  const [staffPlant,setStaffPlant] = useState('plant-001');
  const [notice,setNotice] = useState('');
  const [theme,setTheme] = useState(() => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
  const selectTheme = value => {
    setTheme(value);
    document.documentElement.dataset.theme = value;
    try { localStorage.setItem('theme', value); } catch { /* private browsing */ }
  };
  const submit = async (event) => {
    event.preventDefault();setNotice('');
    try { await onCreate({username:name.trim(),password,role,plant_id:DEMO_MODE ? staffPlant : 'plant-001'});setName('');setPassword('');setRole('operator');setStaffPlant('plant-001');setExpanded(false);setNotice('Account created.');}
    catch(e){setNotice(e.message);}
  };
  return <>
    <div class="admin-section-heading"><div><span class="admin-eyebrow">ADMIN CONTROL</span><h2>Settings & access</h2><p>{DEMO_MODE ? 'Local demo · employee creation and user details' : 'Server-authorized employee account management'}</p></div><ShieldCheck size={23}/></div>
    <section class="admin-panel admin-appearance-panel">
      <div class="admin-panel-heading"><div><h3>Appearance</h3><p>Choose how the admin application looks</p></div><Sun size={19}/></div>
      <div class="admin-theme-options" role="group" aria-label="Application appearance">
        <button type="button" class={theme === 'light' ? 'selected' : ''} aria-pressed={theme === 'light'} onClick={()=>selectTheme('light')}><Sun size={19}/><span>Light mode</span></button>
        <button type="button" class={theme === 'dark' ? 'selected' : ''} aria-pressed={theme === 'dark'} onClick={()=>selectTheme('dark')}><Moon size={19}/><span>Dark mode</span></button>
      </div>
    </section>
    <section class="admin-panel">
      <div class="admin-panel-heading"><div><h3>Employee & admin accounts</h3><p>{DEMO_MODE ? 'Preview employee records, roles and active status' : 'Only server-authorized admins can manage accounts'}</p></div><button class="admin-action" type="button" onClick={()=>setExpanded(!expanded)}><Plus size={17}/> Add user</button></div>
      {expanded && <form class="admin-user-form" onSubmit={submit}>
        <label>Username<input value={name} onInput={e=>setName(e.currentTarget.value)} placeholder="employee_name" required minLength={3} maxLength={40} autoComplete="off"/></label>
        <label>Temporary password<input value={password} onInput={e=>setPassword(e.currentTarget.value)} placeholder="Minimum 12 characters" type="password" required minLength={12} maxLength={128} autoComplete="new-password"/></label>
        <label>Access role<select value={role} onChange={e=>setRole(e.currentTarget.value)}><option value="operator">Employee / User</option><option value="admin">Administrator</option></select></label>
        {DEMO_MODE && <label>Assigned plant<select value={staffPlant} onChange={e=>setStaffPlant(e.currentTarget.value)}>{adminDemoData.plants.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
        <div class="admin-form-actions"><button class="admin-outline" type="button" onClick={()=>setExpanded(false)}>Cancel</button><button class="admin-action" type="submit" disabled={busy}>Create account</button></div>
      </form>}
      {notice && <p class={notice.startsWith('Account') ? 'admin-success' : 'admin-error'} role="status">{notice}</p>}
      {error && <div class="admin-error" role="status">{error}. Admin APIs must be deployed on AWS before staff management works.</div>}
      <div class="admin-users-header"><span>Users</span><button type="button" class="admin-link" onClick={onRefresh} disabled={loading || busy}><RefreshCw size={15}/> Refresh</button></div>
      {loading ? <p class="admin-muted">Loading accounts…</p> : users.length ? <div class="admin-users-list">{users.map(entry=><div class="admin-user-row" key={entry.username}>
        <div class="admin-user-avatar"><UsersRound size={18}/></div><div class="admin-user-meta"><b>{entry.username}</b><span>{entry.role === 'admin' ? 'Administrator' : 'Employee'} · {adminDemoData.plants.find(p=>p.id===entry.plant_id)?.name || entry.plant_id}{DEMO_MODE && adminDemoData.plants.some(p=>p.id===entry.plant_id) ? ' · '+adminDemoData.plants.find(p=>p.id===entry.plant_id)?.client : ''}</span></div><span class={'admin-user-status ' + (entry.active ? 'on':'off')}>{entry.active ? 'Active' : 'Disabled'}</span>
        {entry.managed && entry.username !== user ? <button type="button" class="admin-small-btn" disabled={busy} onClick={()=>onToggle(entry.username,!entry.active)}>{entry.active ? 'Disable' : 'Enable'}</button> : <small class="admin-system-label">{entry.managed ? 'You' : 'System'}</small>}
      </div>)}</div> : <p class="admin-muted">No account records loaded.</p>}
    </section>
    <div class="admin-info"><LockKeyhole size={19}/><p>{DEMO_MODE ? 'Demo user records stay on this phone only. Passwords are not saved or used for sign-in. Live admin accounts require the secure AWS backend.' : 'Account changes happen only via authenticated AWS endpoints. Built-in accounts cannot be disabled here.'}</p></div>
  </>;
}

// Camera preview is intentionally profile-only in the standalone Admin Demo.
// This screen does not connect to real cameras, AI or factory infrastructure.
function ProfileCameraModule({onBack,initialPlantId=null}) {
  const [selectedPlantId,setSelectedPlantId] = useState(initialPlantId);
  const selectedPlant = adminDemoData.plants.find(plant=>plant.id===selectedPlantId);
  return <section class="admin-profile-cameras" aria-label="Camera module">
    <div class="admin-profile-camera-head">
      <button type="button" class="admin-profile-camera-back" onClick={selectedPlant?()=>setSelectedPlantId(null):onBack}><ChevronRight size={17}/>{selectedPlant?'All plants':'Back to Dashboard'}</button>
      <h1><Camera size={22}/>{selectedPlant?selectedPlant.name+' cameras':'Camera module'}</h1>
      {!selectedPlant && <p>Select a plant to view its cameras</p>}
    </div>
    {!selectedPlant ? <div class="admin-profile-camera-picker">
      {adminDemoData.plants.map(plant=><button key={plant.id} type="button" class="admin-profile-camera-choice" onClick={()=>setSelectedPlantId(plant.id)} aria-label={'View cameras for '+plant.name}>
        <img src={plant.image} alt={plant.client+' logo'} loading="lazy"/>
        <span><strong>{plant.name}</strong><small>{plant.client} · {plant.machines.length} cameras</small></span>
        <ChevronRight size={20}/>
      </button>)}
    </div> : <section class="admin-profile-camera-plant">
      <div class="admin-profile-camera-plant-head">
        <img src={selectedPlant.image} alt={selectedPlant.client+' logo'} loading="lazy"/>
        <div><h2>{selectedPlant.name}</h2><small>{selectedPlant.client}</small></div>
      </div>
      <div class="admin-profile-camera-grid">
        {selectedPlant.machines.map(m=><article class="admin-profile-camera-tile" key={m.id}>
          <div class="admin-profile-camera-preview"><Camera size={26}/><strong>No camera signal</strong></div>
          <div class="admin-profile-camera-tile-footer"><span>{m.name}</span><small>Offline</small></div>
        </article>)}
      </div>
    </section>}
    <p class="admin-profile-camera-notice">Demo preview only. No live video or AI detection connected.</p>
  </section>;
}
export default function AdminPortal({ user, onLogout, demo = false }) {
  const [active,setActive] = useState('dashboard');
  const [cameraOpen,setCameraOpen] = useState(false);
  const [cameraPlantId,setCameraPlantId] = useState(null);
  const mainRef = useRef(null);
  // Reset old machine-details scroll position when switching into the camera module.
  useEffect(()=>{ if (cameraOpen && mainRef.current) mainRef.current.scrollTop=0; },[cameraOpen]);
  const [quickOpen,setQuickOpen] = useState(false);
  const [createRequest,setCreateRequest] = useState(0);
  const changePage = id => { setActive(id); setCameraOpen(false); setQuickOpen(false); };
  const startAddUser = () => { setCreateRequest(v=>v+1); setActive('settings'); setCameraOpen(false); setQuickOpen(false); };
  const [selectedPlant,setSelectedPlant] = useState(null);
  const [selectedMachine,setSelectedMachine] = useState(null);
  const [users,setUsers] = useState([]);
  const [plants,setPlants] = useState([]);
  const [userError,setUserError] = useState('');
  const [plantError,setPlantError] = useState('');
  const [loading,setLoading] = useState(false);
  const [loadingPlants,setLoadingPlants] = useState(false);
  const [busy,setBusy] = useState(false);
  const loadUsers = async () => {
    setLoading(true); setUserError('');
    try {
      if (demo) { setUsers([demoUserSeed, ...demoReadUsers()]); }
      else { const result = await adminListUsers(); setUsers(result.users || []); }
    } catch (e) { setUserError(e.message); } finally { setLoading(false); }
  };
  const loadPlants = async () => {
    setLoadingPlants(true); setPlantError('');
    try {
      if (demo) setPlants(adminDemoData.plants.map(p=>({id:p.id,name:p.name,machine:p.machines[0]?.name || 'Machine',configured:true})));
      else { const result = await adminListPlants(); setPlants(result.plants || []); }
    } catch (e) { setPlantError(e.message); } finally { setLoadingPlants(false); }
  };
  useEffect(()=>{loadUsers();loadPlants();},[]);
  const createUser = async values => {
    setBusy(true);
    try {
      if (demo) {
        const items = demoReadUsers();
        if (values.username === 'demo' || items.some(x => x.username === values.username)) throw new Error('Username already exists');
        if (!/^[a-zA-Z][a-zA-Z0-9_.-]{2,39}$/.test(values.username)) throw new Error('Invalid username');
        if (values.password.length < 12) throw new Error('Password must contain at least 12 characters');
        // Demo passwords are intentionally discarded; no real credentials stored.
        demoSaveUsers([...items, {username:values.username, role:values.role, plant_id:adminDemoData.plants.some(p=>p.id===values.plant_id)?values.plant_id:'plant-001',active:true,managed:true}]);
      } else await adminCreateUser(values);
      await loadUsers();
    } finally { setBusy(false); }
  };
  const toggleUser = async (username,activeValue) => {
    setBusy(true); setUserError('');
    try {
      if (demo) {
        demoSaveUsers(demoReadUsers().map(x => x.username === username ? {...x,active:activeValue} : x));
      } else await adminSetUserActive(username,activeValue);
      await loadUsers();
    } catch (e) { setUserError(e.message); } finally { setBusy(false); }
  };
  const selectedPlantInfo=plants.find(p=>p.id===selectedPlant) || plants[0];
  return <div class="admin-root">
    <aside class="admin-sidebar">
      <div class="admin-brand"><img src="./logo-light.png" alt="Nithil Innovations"/><span>ADMIN CONSOLE</span></div>
      <p class="admin-menu-label">WORKSPACE</p>
      <nav class="admin-menu" aria-label="Admin navigation">{MENU.map(item=>{const Icon=item.icon;return <button key={item.id} type="button" class={active===item.id?'selected':''} onClick={()=>changePage(item.id)}><Icon size={19}/><span>{item.label}</span>{active===item.id&&<ChevronRight size={15}/>}</button>;})}</nav>
      <div class="admin-sidebar-bottom"><span class="admin-role"><ShieldCheck size={16}/> Administrator</span><button type="button" class="admin-exit" onClick={onLogout}><LogOut size={18}/> Sign out</button></div>
    </aside>
    <div class="admin-body">
      <header class="admin-topbar"><div class="admin-top-title admin-logo-title"><img class="admin-header-logo on-light" src="./logo.png" alt="Nithil Innovations"/><img class="admin-header-logo on-dark" src="./logo-light.png" alt="Nithil Innovations"/></div><div class="admin-identity"><span class="admin-online-indicator">{demo ? '● Offline demo' : siteOnline() ? '● Connected' : '○ Last-known data'}</span><span class="admin-identity-name">{user}</span>{demo ? <button type="button" class="admin-profile-camera-trigger" title="Camera module" aria-label={cameraOpen?'Close camera module':'Open camera module'} aria-pressed={cameraOpen} onClick={()=>{setCameraOpen(v=>!v);setQuickOpen(false);if(mainRef.current) mainRef.current.scrollTop=0;}}><CircleUserRound size={28}/></button> : <CircleUserRound size={28}/>}<button type="button" class="admin-mobile-signout" onClick={onLogout} aria-label="Sign out"><LogOut size={18}/></button></div></header>
      <main class="admin-main" key={cameraOpen?'camera-module':active} ref={mainRef}>
        {cameraOpen ? <ProfileCameraModule initialPlantId={cameraPlantId} onBack={()=>{setCameraOpen(false);setActive('dashboard');}}/> : <>
        {active==='dashboard'&&<DashboardRecovery><AdminDashboard onPlantSelected={setCameraPlantId}/></DashboardRecovery>}
        {active==='plants'&&<DashboardRecovery><AdminDashboard view="plants" onPlantSelected={setCameraPlantId}/></DashboardRecovery>}
        {active==='reports'&&<ReportsPanel plant={selectedPlant}/>}
        {active==='alerts'&&<DashboardRecovery><AdminDashboard view="alerts" onPlantSelected={setCameraPlantId}/></DashboardRecovery>}
        {active==='settings'&&<SettingsPanel users={users} loading={loading} error={userError} onRefresh={loadUsers} onCreate={createUser} onToggle={toggleUser} busy={busy} user={user} createRequest={createRequest}/>}
        </>}
        {!demo && <footer class="admin-footer">Jaw AI · Admin workspace <span>Read-only monitoring · Plant 1 configured</span></footer>}
      </main>
    </div>
    <div class="admin-mobile-dock">
      {quickOpen && <div class="admin-quick-actions" role="group" aria-label="Quick admin actions">
        <button type="button" onClick={startAddUser}><UsersRound size={17}/> Create user</button>
        <button type="button" onClick={()=>changePage('plants')}><Factory size={17}/> View plants</button>
        <button type="button" onClick={()=>changePage('reports')}><ChartColumn size={17}/> View reports</button>
        <button type="button" onClick={()=>changePage('alerts')}><AlertCircle size={17}/> View alerts</button>
      </div>}
      <nav class="admin-mobile-nav admin-floating-nav" aria-label="Admin mobile navigation" style={{'--active-slot':active==='dashboard'?0:active==='plants'?1:active==='reports'?3:4,'--nav-indicator-opacity':cameraOpen||active==='alerts'?0:1}}>
        <span class="admin-nav-indicator" aria-hidden="true"/>
        {MENU.slice(0,2).map(item=>{const Icon=item.icon;return <button key={item.id} type="button" class={active===item.id?'selected':''} aria-current={active===item.id?'page':undefined} onClick={()=>changePage(item.id)}><Icon size={20}/><span>{item.label}</span></button>;})}
        <button type="button" class={'admin-fab '+(quickOpen?'opened':'')} aria-expanded={quickOpen} aria-label={quickOpen?'Close quick actions':'Open admin quick actions'} onClick={()=>setQuickOpen(value=>!value)}>{quickOpen?<X size={25}/>:<Plus size={27}/>}</button>
        {MENU.slice(2).map(item=>{const Icon=item.icon;return <button key={item.id} type="button" class={active===item.id?'selected':''} aria-current={active===item.id?'page':undefined} onClick={()=>changePage(item.id)}><Icon size={20}/><span>{item.label}</span></button>;})}
      </nav>
    </div>
  </div>;
}
