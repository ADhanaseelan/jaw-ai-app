import { Component } from 'preact';
import AdminCreation from './AdminCreation';
import AdminManagement,{ApprovalPopup,ProfilePopup} from './AdminManagement';
import {emptyWorkspace,loadWorkspace,saveWorkspace,workspaceFleet,submitRequest,decideRequest,savePlant,saveMachine,deleteRecord,saveProfile,permanentlyDeleteDemoUser} from './adminWorkspace.js';
import {Capacitor} from '@capacitor/core';
import {App as NativeApp} from '@capacitor/app';
import { useEffect, useRef, useState } from 'preact/hooks';
import { LayoutDashboard, Factory, ChartColumn, Settings2, UsersRound, ShieldCheck, LogOut, MoreVertical, ChevronRight, Camera, Activity, CircleUserRound, Plus, RefreshCw, LockKeyhole, AlertCircle, Sun, Moon, X, ClipboardCheck, HardDrive, Pencil } from 'lucide-preact';
import { live, machine, status, alerts } from './data';
import AdminDashboard from './AdminDashboard';
import AdminReports from './AdminReports';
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
function ReportsPanel({ plant, fleet=adminDemoData, onRootBack, modalOpen }) {
  if (DEMO_MODE) return <AdminReports fleet={fleet} onRootBack={onRootBack} modalOpen={modalOpen}/>;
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
function SettingsPanel({ users, loading, error, onRefresh, onCreate, onToggle, onDeleteUser, busy, user, createRequest = 0, fleet=adminDemoData, onAddUser, onManage }) {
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
  const [userMenu,setUserMenu]=useState(null);
  const [deleteConfirm,setDeleteConfirm]=useState(null);
  const deleteLocal=()=>{
    if(!deleteConfirm||busy)return;
    try{onDeleteUser(deleteConfirm);setDeleteConfirm(null);setUserMenu(null);}
    catch(error){setNotice(error.message);}
  };
  return <>
    <div class="admin-section-heading"><div><span class="admin-eyebrow">ADMIN CONTROL</span><h2>Settings & access</h2><p>{DEMO_MODE ? 'Local demo · employee creation and user details' : 'Server-authorized employee account management'}</p></div><ShieldCheck size={23}/></div>
    <section class="admin-panel admin-appearance-panel">
      <div class="admin-panel-heading"><div><h3>Appearance</h3><p>Choose how the admin application looks</p></div><Sun size={19}/></div>
      <button type="button" class="admin-theme-single" onClick={()=>selectTheme(theme==='dark'?'light':'dark')} aria-label={theme==='dark'?'Switch to light mode':'Switch to dark mode'}><span>{theme==='dark'?<Moon size={21}/>:<Sun size={21}/>}<b>{theme==='dark'?'Dark mode':'Light mode'}</b></span><span class={'admin-theme-switch '+(theme==='dark'?'on':'')} aria-hidden="true"><i/></span></button>
    </section>
    {onManage&&<section class="admin-panel admin-manage-shortcut"><button type="button" onClick={onManage}><Pencil size={21}/><span><b>Edit plant & machine</b><small>Manage details and delete records</small></span><ChevronRight size={19}/></button></section>}
    <section class="admin-panel">
      <div class="admin-panel-heading"><div><h3>Employee & admin accounts</h3><p>{DEMO_MODE ? 'Preview employee records, roles and active status' : 'Only server-authorized admins can manage accounts'}</p></div><button class="admin-action" type="button" onClick={()=>onAddUser?onAddUser():setExpanded(!expanded)}><Plus size={17}/> Add user</button></div>
      {expanded && !onAddUser && <form class="admin-user-form" onSubmit={submit}>
        <label>Username<input value={name} onInput={e=>setName(e.currentTarget.value)} placeholder="employee_name" required minLength={3} maxLength={40} autoComplete="off"/></label>
        <label>Temporary password<input value={password} onInput={e=>setPassword(e.currentTarget.value)} placeholder="Minimum 12 characters" type="password" required minLength={12} maxLength={128} autoComplete="new-password"/></label>
        <label>Access role<select value={role} onChange={e=>setRole(e.currentTarget.value)}><option value="operator">Employee / User</option><option value="admin">Administrator</option></select></label>
        {DEMO_MODE && <label>Assigned plant<select value={staffPlant} onChange={e=>setStaffPlant(e.currentTarget.value)}>{fleet.plants.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
        <div class="admin-form-actions"><button class="admin-outline" type="button" onClick={()=>setExpanded(false)}>Cancel</button><button class="admin-action" type="submit" disabled={busy}>Create account</button></div>
      </form>}
      {notice && <p class={notice.startsWith('Account') ? 'admin-success' : 'admin-error'} role="status">{notice}</p>}
      {error && <div class="admin-error" role="status">{error}{!DEMO_MODE&&'. Admin APIs must be deployed on AWS before staff management works.'}</div>}
      <div class="admin-users-header"><span>Users</span><button type="button" class="admin-link" onClick={onRefresh} disabled={loading || busy}><RefreshCw size={15}/> Refresh</button></div>
      {loading ? <p class="admin-muted">Loading accounts…</p> : users.length ? <div class="admin-users-list">{users.map(entry=><div class="admin-user-row" key={entry.username}>
        <div class="admin-user-avatar"><UsersRound size={18}/></div><div class="admin-user-meta"><b>{entry.username}</b><span>{entry.role === 'admin' ? 'Administrator' : 'Employee'} · {fleet.plants.find(p=>p.id===entry.plant_id)?.name || entry.plant_id}{DEMO_MODE && fleet.plants.some(p=>p.id===entry.plant_id) ? ' · '+fleet.plants.find(p=>p.id===entry.plant_id)?.client : ''}</span></div><span class={'admin-user-status ' + (entry.active ? 'on':'off')}>{entry.active ? 'Active' : 'Disabled'}</span>
        {entry.managed && entry.username !== user ? <button type="button" class="admin-small-btn" disabled={busy} onClick={()=>onToggle(entry.username,!entry.active)}>{entry.active ? 'Disable' : 'Enable'}</button> : <small class="admin-system-label">{entry.managed ? 'You' : 'System'}</small>}
         {DEMO_MODE&&entry.managed&&entry.username!==user&&onDeleteUser&&<div class="admin-user-more"><button type="button" class="admin-header-action" aria-label={'More actions for '+entry.username} aria-expanded={userMenu===entry.username} onClick={()=>setUserMenu(current=>current===entry.username?null:entry.username)}><MoreVertical size={18}/></button>{userMenu===entry.username&&<button type="button" class="admin-user-remove" onClick={()=>{setDeleteConfirm(entry.username);setUserMenu(null);}}>Delete permanently</button>}</div>}
      </div>)}</div> : <p class="admin-muted">No account records loaded.</p>}
    </section>
    {deleteConfirm&&<div class="admin-modal-backdrop" onClick={()=>setDeleteConfirm(null)}><section class="admin-modal admin-compact-confirm" role="alertdialog" aria-modal="true" aria-label="Confirm permanent account deletion" onClick={event=>event.stopPropagation()}><h3>Delete {deleteConfirm} permanently?</h3><p>This removes the local demo account from this device. It cannot be undone. AWS accounts are not affected.</p><div class="admin-create-buttons"><button type="button" class="admin-outline" onClick={()=>setDeleteConfirm(null)}>Cancel</button><button type="button" class="admin-danger-button" disabled={busy} onClick={deleteLocal}>Delete account</button></div></section></div>}
    <div class="admin-info"><LockKeyhole size={19}/><p>{DEMO_MODE ? 'Demo user records stay on this phone only. Passwords are not saved or used for sign-in. Live admin accounts require the secure AWS backend.' : 'Account changes happen only via authenticated AWS endpoints. Built-in accounts cannot be disabled here.'}</p></div>
  </>;
}

export default function AdminPortal({ user, onLogout, demo = false }) {
  const [active,setActive] = useState('dashboard');
  const [quickOpen,setQuickOpen] = useState(false);
  const [createRequest,setCreateRequest] = useState(0);
  const [returnPage,setReturnPage] = useState('dashboard');
  const [workspace,setWorkspace]=useState(()=>{if(!demo)return emptyWorkspace();try{return loadWorkspace(localStorage);}catch{return null;}});
  const state=workspace||emptyWorkspace();
  const fleet=demo?workspaceFleet(adminDemoData,state):adminDemoData;
  const [modal,setModal]=useState('');
  const mainRef=useRef(null);
  const commit=fn=>{
    if(!demo||!workspace)throw Error('Local workspace is unavailable. Existing records were not overwritten.');
    const current=loadWorkspace(localStorage),next=fn(current);
    saveWorkspace(localStorage,next);setWorkspace(next);
  };
  const changePage = id => { setActive(id); setQuickOpen(false);setModal(''); };
  const startCreation = kind => {
    if (!demo) {
      if (kind==='user') {setCreateRequest(v=>v+1);changePage('settings');}
      return;
    }
    if (!active.startsWith('create-')) setReturnPage(active);
    changePage('create-'+kind);
  };
  const startAddUser = () => startCreation('user');
  const startAddPlant = () => startCreation('plant');
  const startAddMachine = () => startCreation('machine');
  useEffect(()=>{if((active.startsWith('create-')||active==='manage')&&mainRef.current)mainRef.current.scrollTop=0;},[active]);
  const modalRef=useRef('');modalRef.current=modal;
  useEffect(()=>{if(!Capacitor.isNativePlatform())return;let disposed=false,handle;NativeApp.addListener('backButton',()=>{if(modalRef.current)setModal('');}).then(h=>disposed?h.remove():handle=h).catch(()=>{});return()=>{disposed=true;handle?.remove();};},[]);
  const createRecord=async(kind,values)=>commit(current=>kind==='machine'?saveMachine(adminDemoData,current,values):submitRequest(adminDemoData,current,kind,values));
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
      if (demo) { setUsers([demoUserSeed, ...state.users]); }
      else { const result = await adminListUsers(); setUsers(result.users || []); }
    } catch (e) { setUserError(e.message); } finally { setLoading(false); }
  };
  const loadPlants = async () => {
    setLoadingPlants(true); setPlantError('');
    try {
      if (demo) setPlants(fleet.plants.map(p=>({id:p.id,name:p.name,machine:p.machines[0]?.name || 'Machine',configured:true})));
      else { const result = await adminListPlants(); setPlants(result.plants || []); }
    } catch (e) { setPlantError(e.message); } finally { setLoadingPlants(false); }
  };
  useEffect(()=>{loadUsers();loadPlants();},[]);
  
  const createUser = async values => {
    setBusy(true);
    try {
      if (demo) await createRecord('user',values);
      else await adminCreateUser(values);
      await loadUsers();
    } finally { setBusy(false); }
  };
  const toggleUser = async (username,activeValue) => {
    setBusy(true); setUserError('');
    try {
      if (demo) {
        commit(current=>{const entry=current.users.find(x=>x.username===username);if(activeValue&&!workspaceFleet(adminDemoData,current).plants.some(p=>p.id===entry?.plant_id))throw Error('This user has no approved plant.');return {...current,users:current.users.map(x=>x.username===username?{...x,active:activeValue}:x)};});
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
      {demo&&<nav class="admin-menu" aria-label="Create records"><button type="button" class={active==='create-user'?'selected':''} onClick={startAddUser}><UsersRound size={19}/><span>Create user</span></button><button type="button" class={active==='create-plant'?'selected':''} onClick={startAddPlant}><Factory size={19}/><span>Create plant</span></button><button type="button" class={active==='create-machine'?'selected':''} onClick={startAddMachine}><HardDrive size={19}/><span>Create machine</span></button></nav>}
      <div class="admin-sidebar-bottom"><span class="admin-role"><ShieldCheck size={16}/> Administrator</span></div>
    </aside>
    <div class="admin-body">
      <header class="admin-topbar"><div class="admin-top-title admin-logo-title"><img class="admin-header-logo on-light" src="./logo.png" alt="Nithil Innovations"/><img class="admin-header-logo on-dark" src="./logo-light.png" alt="Nithil Innovations"/></div><div class="admin-identity"><span class="admin-online-indicator">{demo ? '● Offline demo' : siteOnline() ? '● Connected' : '○ Last-known data'}</span><span class="admin-identity-name">{user}</span>{demo&&<button type="button" class="admin-header-action admin-approval-trigger" aria-label={'Approvals'+(state.requests.length?', '+state.requests.length+' pending':'')} onClick={()=>{setQuickOpen(false);setModal('approvals');}}><ClipboardCheck size={25}/>{state.requests.length>0&&<span>{state.requests.length}</span>}</button>}<button type="button" class="admin-header-action admin-profile-entry" aria-label="My profile and edit details" onClick={()=>{setQuickOpen(false);setModal('profile');}}><CircleUserRound size={27}/><span class="admin-profile-pencil" aria-hidden="true"><Pencil size={10}/></span></button></div></header>
      <main class="admin-main" ref={mainRef}>
        {demo&&!workspace&&<p class="admin-error" role="alert">Saved local workspace could not be read. No records will be overwritten.</p>}
        {active==='dashboard'&&<DashboardRecovery><AdminDashboard key="dashboard" fleet={fleet} modalOpen={!!modal}/></DashboardRecovery>}
        {active==='plants'&&<DashboardRecovery><AdminDashboard key="plants" fleet={fleet} modalOpen={!!modal} view="plants" onRootBack={()=>changePage('dashboard')}/></DashboardRecovery>}
        {active==='reports'&&<ReportsPanel plant={selectedPlant} fleet={fleet} modalOpen={!!modal} onRootBack={()=>changePage('dashboard')}/>}
        {active==='alerts'&&<DashboardRecovery><AdminDashboard key="alerts" fleet={fleet} modalOpen={!!modal} view="alerts" onRootBack={()=>changePage('dashboard')}/></DashboardRecovery>}
        {active==='settings'&&<SettingsPanel users={demo?[{...demoUserSeed,plant_id:fleet.plants[0]?.id||"—"},...state.users]:users} loading={loading} error={userError} onRefresh={loadUsers} onCreate={createUser} onToggle={toggleUser} onDeleteUser={demo?username=>commit(current=>permanentlyDeleteDemoUser(current,username)):undefined} busy={busy} user={user} createRequest={createRequest} fleet={fleet} onAddUser={demo?startAddUser:undefined} onManage={demo?()=>changePage('manage'):undefined}/>}
        {demo&&active.startsWith('create-')&&<AdminCreation key={active} kind={active.slice(7)} plants={fleet.plants} onCreate={values=>createRecord(active.slice(7),values)} onBack={()=>changePage(returnPage)} onView={()=>changePage('plants')} onApprovals={()=>setModal('approvals')} modalOpen={!!modal}/>}
        {demo&&active==='manage'&&<AdminManagement plants={fleet.plants} onSavePlant={(id,v)=>commit(current=>savePlant(adminDemoData,current,id,v))} onSaveMachine={(v,id)=>commit(current=>saveMachine(adminDemoData,current,v,id))} onDelete={(kind,id,pid)=>commit(current=>deleteRecord(adminDemoData,current,kind,id,pid))} onBack={()=>changePage('settings')} modalOpen={!!modal}/>}
        {!demo && <footer class="admin-footer">Jaw AI · Admin workspace <span>Read-only monitoring · Plant 1 configured</span></footer>}
      </main>
    </div>
    <div class="admin-mobile-dock">
      {quickOpen && <div class="admin-quick-actions" role="group" aria-label="Quick admin actions">
        <button type="button" onClick={startAddUser}><UsersRound size={17}/> Create user</button>
        <button type="button" disabled={!demo} title={!demo?'Backend onboarding required':undefined} onClick={startAddPlant}><Factory size={17}/> Create plant</button>
        <button type="button" disabled={!demo} onClick={startAddMachine}><HardDrive size={17}/> Create machine</button>
      </div>}
      <nav class="admin-mobile-nav admin-floating-nav" aria-label="Admin mobile navigation" style={{'--active-slot':active==='dashboard'?0:active==='plants'?1:active==='reports'?3:4,'--nav-indicator-opacity':active==='alerts'||active==='manage'||active.startsWith('create-')?0:1}}>
        <span class="admin-nav-indicator" aria-hidden="true"/>
        {MENU.slice(0,2).map(item=>{const Icon=item.icon;return <button key={item.id} type="button" class={active===item.id?'selected':''} aria-current={active===item.id?'page':undefined} onClick={()=>changePage(item.id)}><Icon size={20}/><span>{item.label}</span></button>;})}
        <button type="button" class={'admin-fab '+(quickOpen?'opened':'')} aria-expanded={quickOpen} aria-label={quickOpen?'Close quick actions':'Open admin quick actions'} onClick={()=>setQuickOpen(value=>!value)}>{quickOpen?<X size={25}/>:<Plus size={27}/>}</button>
        {MENU.slice(2).map(item=>{const Icon=item.icon;return <button key={item.id} type="button" class={active===item.id?'selected':''} aria-current={active===item.id?'page':undefined} onClick={()=>changePage(item.id)}><Icon size={20}/><span>{item.label}</span></button>;})}
      </nav>
    </div>
    {modal==='approvals'&&demo&&<ApprovalPopup state={state} plants={fleet.plants} onDecide={(id,accept)=>commit(current=>decideRequest(adminDemoData,current,id,accept,user))} onClose={()=>setModal('')}/>}
    {modal==='profile'&&<ProfilePopup profile={state.profile||emptyWorkspace().profile} user={user} demo={demo} onSave={values=>commit(current=>saveProfile(current,values))} onLogout={onLogout} onClose={()=>setModal('')}/>}
  </div>;
}

