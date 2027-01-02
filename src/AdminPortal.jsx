import { Component } from 'preact';
import { useEffect,useState } from 'preact/hooks';
import { LayoutDashboard, Factory, ChartColumn, Settings2, UsersRound, ShieldCheck, LogOut, ChevronRight, CircleUserRound, Pencil, MoreVertical, Trash2, ClipboardCheck, Plus, RefreshCw, Sun, Moon, X, AlertCircle, HardDrive } from 'lucide-preact';
import AdminDashboard from './AdminDashboard.jsx';
import AdminReports from './AdminReports.jsx';
import ExportRequests from './ExportRequests.jsx';
import {useLiveFleet,adminListUsers,adminCreateUser,adminRequestUser,adminListApprovals,adminDecideApproval,adminSetUserActive,adminDeleteUser,adminListActivity,getMyProfile,updateMyProfile,createPlant,createMachine,rotateMachineKey} from './liveApi.js';

class DashboardRecovery extends Component {
  constructor(props){super(props);this.state={error:null};}
  static getDerivedStateFromError(error){return {error};}
  componentDidCatch(error){console.error('Dashboard render error',error);}
  render({children},{error}){
    return error?<section class="admin-panel" role="alert"><h3>Dashboard couldn't load</h3><button type="button" class="admin-action" onClick={()=>this.setState({error:null})}>Try again</button></section>:children;
  }
}
const MENU=[
{id:'dashboard',label:'Dashboard',icon:LayoutDashboard},
{id:'plants',label:'Plants',icon:Factory},
{id:'reports',label:'Reports',icon:ChartColumn},
{id:'settings',label:'Settings',icon:Settings2},
];
const forms={plant:{id:'',name:'',client:'',district:'',logo:'default'},machine:{plantId:'',id:'',name:'',type:'',camera_id:'',source:'plc'}};
const changeField=(set,key)=>e=>set(s=>({...s,[key]:e.currentTarget.value}));
const cleanLabel=value=>String(value??'').replace(/\u00c2(?=[\u00a0·])/g,'').replace(/\u00e2\u20ac[\u201c\u201d\u2122]/g,'–').trim();


function Registry({plants,connected,requestedAction}){
  const [mode,setMode]=useState('');
  const [registryFormOpen,setRegistryFormOpen]=useState(false);
  useEffect(()=>{
    if(!requestedAction?.kind)return;
    const kind=requestedAction.kind;
    if(kind!=='plant'&&kind!=='machine')return;
    setMode(kind);
    setSecret(null);
    setRegistryFormOpen(true);
    if(kind==='machine')setMachine({...forms.machine,plantId:plants[0]?.id||''});
  },[requestedAction?.id]);
  const [plant,setPlant]=useState(forms.plant);
  const [machine,setMachine]=useState(forms.machine);
  const [secret,setSecret]=useState(null);
  const [notice,setNotice]=useState(null);
  const [busy,setBusy]=useState(false);
  const task=async fn=>{
    if(busy)return;setBusy(true);setNotice(null);
    try{await fn();}catch(e){setNotice({ok:false,message:e.message});}finally{setBusy(false);}
  };
  const addPlant=e=>{e.preventDefault();task(async()=>{await createPlant(plant);setPlant(forms.plant);setMode('');setRegistryFormOpen(false);setNotice({ok:true,message:'Plant registered. Add its actual machines next.'});});};
  const addMachine=e=>{e.preventDefault();task(async()=>{
    const {plantId,camera_id,...body}=machine;
    const r=await createMachine(plantId,{...body,camera_id:camera_id||null});
    setSecret(r);setMachine(forms.machine);setMode('');setRegistryFormOpen(false);setNotice({ok:true,message:'Machine registered. Copy its gateway configuration now.'});
  });};
  const rotate=(pid,mid)=>{if(!window.confirm('Rotate this gateway key? The previous key will stop working.'))return;
    task(async()=>{setSecret(await rotateMachineKey(pid,mid));setNotice({ok:true,message:'Gateway key rotated.'});});
  };
  const input=(obj,set,key,label,placeholder,required=true)=><label>{label}<input required={required} value={obj[key]} placeholder={placeholder} maxLength={key==='id'||key==='camera_id'?64:100} pattern={key==='id'||key==='camera_id'?'[A-Za-z0-9][A-Za-z0-9_-]*':undefined} onInput={changeField(set,key)}/></label>;
  return <section class="admin-panel admin-registry-panel">
    <div class="admin-panel-heading"><h3>Registered plants & machines</h3><Factory size={20}/></div>
    {registryFormOpen&&mode==='plant'&&<form class="admin-user-form" onSubmit={addPlant}>
      {input(plant,setPlant,'id','Plant ID','plant-001')}{input(plant,setPlant,'name','Plant name','Registered plant')}{input(plant,setPlant,'client','Client / company','Company name')}{input(plant,setPlant,'district','District','District',false)}
      <label>Company logo<select value={plant.logo} onChange={changeField(setPlant,'logo')}><option value="default">Nithil / default</option><option value="kannan">Kannan Blue Metals</option><option value="nesans">NESANS</option><option value="pithal">PITHAL</option><option value="rmx">RMX</option></select></label>
      <div class="admin-form-actions"><button type="button" class="admin-outline" onClick={()=>{setMode('');setRegistryFormOpen(false);}}>Cancel</button><button class="admin-action" disabled={busy||!connected}>Save plant</button></div>
    </form>}
    {registryFormOpen&&mode==='machine'&&<form class="admin-user-form" onSubmit={addMachine}>
      <label>Plant<select required value={machine.plantId} onChange={changeField(setMachine,'plantId')}>{plants.map(p=><option key={p.id} value={p.id}>{cleanLabel(p.name)} · {cleanLabel(p.client)}</option>)}</select></label>
      {input(machine,setMachine,'id','Machine ID','crusher-01')}{input(machine,setMachine,'name','Machine name','Jaw Crusher 01')}{input(machine,setMachine,'type','Machine type','Primary crusher')}{input(machine,setMachine,'camera_id','Camera ID (optional)','CAM-01',false)}
      <label>Gateway source<select value={machine.source} onChange={changeField(setMachine,'source')}><option value="plc">Direct Modbus PLC / AI</option><option value="api">Existing factory software API</option></select></label>
      <div class="admin-form-actions"><button type="button" class="admin-outline" onClick={()=>{setMode('');setRegistryFormOpen(false);}}>Cancel</button><button class="admin-action" disabled={busy||!connected}>Save machine</button></div>
    </form>}
    {notice&&<p class={notice.ok?'admin-success':'admin-error'} role="status">{notice.message}</p>}
    {secret&&<div class="admin-gateway-secret"><strong>Gateway key — shown once</strong><p>Copy privately to this machine's plant PC .env. Do not share or commit it.</p>
      <textarea aria-label="Gateway configuration" readOnly rows="4" value={'PLANT_ID='+secret.plant_id+'\nMACHINE_ID='+secret.machine_id+'\nMACHINE_INGEST_KEY='+secret.ingest_key}/>
      <button class="admin-outline" type="button" onClick={()=>setSecret(null)}>Hide key</button>
    </div>}
    {!plants.length&&<p class="admin-muted">No plants registered yet.</p>}
    {plants.map(p=><div key={p.id} class="admin-registry-row"><strong>{cleanLabel(p.name)} · {cleanLabel(p.client)}</strong><small>{p.id} · {p.district||'District not set'}</small>
      {p.machines.map(m=><div key={m.id} class="admin-registry-machine"><HardDrive size={17}/><div><b>{cleanLabel(m.name)}</b><small>{m.id} · {m.source} · {m.online?'Receiving data':'Offline'}</small></div><button type="button" class="admin-small-btn" disabled={busy||!connected} onClick={()=>rotate(p.id,m.id)}>Rotate key</button></div>)}
      {!p.machines.length&&<small>No registered machines</small>}
    </div>)}
  </section>;
}
function SettingsPanel({account,fleet,usersRefreshKey}){
  const canManage=account.role==='admin';
  const [theme,setTheme]=useState(()=>document.documentElement.dataset.theme==='dark'?'dark':'light');
  const [users,setUsers]=useState([]);
  const [userMenu,setUserMenu]=useState('');
  const [deleteConfirm,setDeleteConfirm]=useState('');
  const [activityOpen,setActivityOpen]=useState(false);
  const [activity,setActivity]=useState([]);
  const [activityError,setActivityError]=useState('');
  const [approvalsOpen,setApprovalsOpen]=useState(false);
  const [approvals,setApprovals]=useState([]);
  const [approvalsError,setApprovalsError]=useState('');
  const [approvalBusy,setApprovalBusy]=useState('');
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState(null);
  const [loading,setLoading]=useState(false);
  const chooseTheme=value=>{setTheme(value);document.documentElement.dataset.theme=value;try{localStorage.setItem('theme',value);}catch{}};
  const loadUsers=async()=>{if(!canManage)return;setLoading(true);
    try{const r=await adminListUsers();setUsers(r.users||[]);}catch(e){setNotice({ok:false,message:e.message});}finally{setLoading(false);}};
  useEffect(()=>{if(canManage&&fleet.connected)loadUsers();},[fleet.connected,canManage,usersRefreshKey]);
  const toggle=async u=>{setBusy(true);setNotice(null);
    try{await adminSetUserActive(u.username,!u.active);await loadUsers();}catch(e){setNotice({ok:false,message:e.message});}finally{setBusy(false);}
  };
  const remove=async()=>{if(!deleteConfirm||busy)return;setBusy(true);setNotice(null);
    try{await adminDeleteUser(deleteConfirm);setDeleteConfirm('');setUserMenu('');setNotice({ok:true,message:'Account permanently deleted.'});await loadUsers();}
    catch(e){setNotice({ok:false,message:e.message});}
    finally{setBusy(false);}
  };
  const loadActivity=async()=>{setActivityError('');try{const result=await adminListActivity();setActivity(result.events||[]);}catch(e){setActivityError(e.message);}};
  const loadApprovals=async()=>{setApprovalsError('');try{const result=await adminListApprovals();setApprovals(result.approvals||[]);}catch(e){setApprovalsError(e.message);}};
  const decide=async(username,decision)=>{if(approvalBusy)return;setApprovalBusy(username);setApprovalsError('');
    try{await adminDecideApproval(username,decision);await loadApprovals();await loadUsers();await loadActivity();}
    catch(e){setApprovalsError(e.message);}finally{setApprovalBusy('');}
  };
  return <>
    <div class="admin-section-heading"><div><span class="admin-eyebrow">WORKSPACE</span><h2>Settings & access</h2></div><ShieldCheck size={23}/></div>
    <section class="admin-panel admin-appearance-panel"><div class="admin-panel-heading"><h3>Appearance</h3><Sun size={19}/></div>
      <div class="admin-theme-options" role="group" aria-label="Application appearance">
      <button type="button" class={theme==='light'?'selected':''} aria-pressed={theme==='light'} onClick={()=>chooseTheme('light')}><Sun size={19}/> Light mode</button>
      <button type="button" class={theme==='dark'?'selected':''} aria-pressed={theme==='dark'} onClick={()=>chooseTheme('dark')}><Moon size={19}/> Dark mode</button></div></section>
    <ExportRequests account={account}/>
    {canManage&&<>
    <section class="admin-panel">
      <div class="admin-panel-heading"><h3>Employee & admin accounts</h3><UsersRound size={19}/></div>
      {notice&&<p class={notice.ok?'admin-success':'admin-error'} role="status">{notice.message}</p>}
      <div class="admin-users-header"><span>Users</span><button type="button" class="admin-link" onClick={loadUsers} disabled={loading||busy||!fleet.connected}><RefreshCw size={15}/> Refresh</button></div>
      {loading?<p class="admin-muted">Loading accounts…</p>:!fleet.connected?<p class="admin-muted">Account list requires a server connection.</p>:users.length?<div class="admin-users-list">{users.map(u=><div class="admin-user-row" key={u.username}>
        <div class="admin-user-avatar"><UsersRound size={18}/></div><div class="admin-user-meta"><b>{cleanLabel(u.username)}</b><span>{u.role==='admin'?'Administrator · All plants':'Employee · '+cleanLabel(fleet.plants.find(p=>p.id===u.plant_id)?.name||u.plant_id||'Unassigned plant')}</span></div><span class={'admin-user-status '+(u.active?'on':'off')}>{u.active?'Active':'Disabled'}</span>
        {u.managed&&u.username!==account.username?<div class="admin-user-action-group">
          <button type="button" class="admin-small-btn" disabled={busy} onClick={()=>toggle(u)}>{u.active?'Disable':'Enable'}</button>
          <button type="button" class="admin-header-action" disabled={busy} aria-label={'More actions for '+u.username} aria-expanded={userMenu===u.username} onClick={()=>setUserMenu(x=>x===u.username?'':u.username)}><MoreVertical size={18}/></button>
          {userMenu===u.username&&<button type="button" class="admin-user-remove" onClick={()=>{setDeleteConfirm(u.username);setUserMenu('');}}><Trash2 size={15}/> Delete permanently</button>}
          </div>:<small>{u.username===account.username?'You':'System'}</small>}
      </div>)}</div>:<p class="admin-muted">No account records.</p>}
    </section>
    <section class="admin-panel"><div class="admin-panel-heading"><h3>Approvals</h3><button type="button" class="admin-outline" aria-expanded={approvalsOpen} onClick={()=>{setApprovalsOpen(v=>!v);if(!approvalsOpen)loadApprovals();}}><ClipboardCheck size={16}/> {approvalsOpen?'Hide':'View'} requests</button></div>
      {approvalsOpen&&<>{approvalsError&&<p class="admin-error" role="alert">{approvalsError}</p>}
        <div class="admin-activity-list">{approvals.length?approvals.map(p=><div class="admin-activity-entry" key={p.username}>
          <span><b>{p.name||p.username}</b> · {p.role} · <strong>Pending</strong><small> Requested by {p.requested_by||'administrator'}</small></span>
          <div class="admin-user-action-group">
            <button type="button" class="admin-small-btn" disabled={!!approvalBusy} onClick={()=>decide(p.username,'approved')}>Approve</button>
            <button type="button" class="admin-outline" disabled={!!approvalBusy} onClick={()=>decide(p.username,'rejected')}>Reject</button>
          </div></div>):!approvalsError&&<p class="admin-muted">No pending requests.</p>}</div></>}
      </section>
    {deleteConfirm&&<div class="admin-modal-backdrop" onClick={()=>setDeleteConfirm('')}><section class="admin-modal admin-compact-confirm" role="alertdialog" aria-modal="true" aria-label="Confirm permanent account deletion" onClick={e=>e.stopPropagation()}><h3>Delete {deleteConfirm} permanently?</h3><p>This revokes the account's sessions and cannot be undone.</p><div class="admin-form-actions"><button type="button" class="admin-outline" onClick={()=>setDeleteConfirm('')}>Cancel</button><button type="button" class="admin-action" disabled={busy} onClick={remove}>Delete account</button></div></section></div>}
    <section class="admin-panel"><div class="admin-panel-heading"><h3>Admin activity</h3><button type="button" class="admin-outline" onClick={()=>{setActivityOpen(x=>!x);if(!activityOpen)loadActivity();}} aria-expanded={activityOpen}><ClipboardCheck size={16}/> {activityOpen?'Hide':'View'} history</button></div>
    {activityOpen&&<>{activityError&&<p class="admin-error" role="alert">{activityError}</p>}
    <div class="admin-activity-list">{activity.length?activity.map(e=><div class="admin-activity-entry" key={e.id}><b>{e.action.startsWith('approval.')?e.action.replace('approval.','Approval '):e.action}</b><span>{e.target} · by {e.actor}</span><small>{e.timestamp?new Date(e.timestamp).toLocaleString('en-IN'):'Time unavailable'}</small></div>):!activityError&&<p class="admin-muted">No recorded admin activity.</p>}</div></>}</section></>}
  </>;
}
function AddUserDialog({fleet,onClose,onCreated}){
  const [name,setName]=useState('');
  const [password,setPassword]=useState('');
  const [role,setRole]=useState('operator');
  const [staffPlant,setStaffPlant]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    const onKey=e=>{if(e.key==='Escape'&&!busy)onClose();};
    document.addEventListener('keydown',onKey);
    return ()=>document.removeEventListener('keydown',onKey);
  },[busy,onClose]);
  const submit=async e=>{
    e.preventDefault();
    if(busy)return;
    setBusy(true);setError('');
    try{
      await adminCreateUser({username:name.trim(),password,role,plant_id:role==='operator'?staffPlant:null});
      onCreated();
    }catch(e){setError(e?.message||'Could not submit account request.');}
    finally{setBusy(false);}
  };
  return <div class="admin-modal-backdrop" onClick={()=>{if(!busy)onClose();}}>
    <section class="admin-modal admin-add-user-modal" role="dialog" aria-modal="true" aria-labelledby="admin-add-user-title" onClick={e=>e.stopPropagation()}>
      <div class="admin-panel-heading"><h3 id="admin-add-user-title">Create user</h3>
        <button type="button" class="admin-header-action" aria-label="Close add user" disabled={busy} onClick={onClose}><X size={19}/></button>
      </div>
      <p class="admin-muted">Create a new account for a registered employee or administrator.</p>
      {error&&<p class="admin-error" role="alert">{error}</p>}
      <form class="admin-user-form" onSubmit={submit}>
        <label>Username<input required minLength={3} maxLength={40} autoComplete="off" value={name} autoCapitalize="none" spellCheck={false} onInput={e=>setName(e.currentTarget.value)}/></label>
        <label>Password<input required type="password" minLength={8} maxLength={128} autoComplete="new-password" spellCheck={false} value={password} onInput={e=>setPassword(e.currentTarget.value)}/></label>
        <label>Access role<select value={role} onChange={e=>setRole(e.currentTarget.value)}><option value="operator">Employee / User</option><option value="admin">Administrator</option></select></label>
        {role==='operator'&&<label>Assigned plant<select required value={staffPlant} onChange={e=>setStaffPlant(e.currentTarget.value)}><option value="">Choose registered plant</option>{fleet.plants.map(p=><option key={p.id} value={p.id}>{cleanLabel(p.name)} · {cleanLabel(p.client)}</option>)}</select></label>}
        <div class="admin-form-actions admin-add-user-actions"><button type="button" class="admin-outline" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="submit" class="admin-action" disabled={busy||!fleet.connected}>{busy?'Submitting…':'Create account'}</button>
        </div>
      </form>
    </section>
  </div>;
}
export default function AdminPortal({account,onLogout}){
  const {fleet,error}=useLiveFleet();
  const canManage=account.role==='admin';
  const [active,setActive]=useState('dashboard');
  const [quickOpen,setQuickOpen]=useState(false);
  const [profile,setProfile]=useState(false);
  const [profileEdit,setProfileEdit]=useState(false);
  const [profileData,setProfileData]=useState({name:'',email:'',phone:'',designation:''});
  const [profileBusy,setProfileBusy]=useState(false);
  const [profileError,setProfileError]=useState('');
  const openProfile=async()=>{if(profile){setProfile(false);setProfileEdit(false);return;}setProfile(true);setProfileError('');
    try{const info=await getMyProfile();setProfileData({name:info.name||'',email:info.email||'',phone:info.phone||'',designation:info.designation||''});}
    catch(e){setProfileError(e.message);}
  };
  const saveProfile=async e=>{e.preventDefault();setProfileBusy(true);setProfileError('');
    try{const result=await updateMyProfile(profileData);setProfileData(result.user);setProfileEdit(false);}
    catch(e){setProfileError(e.message);}
    finally{setProfileBusy(false);}
  };
  const [showAddUser,setShowAddUser]=useState(false);
  const [registryAction,setRegistryAction]=useState(null);
  const [usersRefreshKey,setUsersRefreshKey]=useState(0);
  const [accountNotice,setAccountNotice]=useState('');
  const changePage=id=>{setActive(id);setQuickOpen(false);setProfile(false);};
  const startAddUser=()=>{if(canManage){setQuickOpen(false);setShowAddUser(true);setAccountNotice('');}};
  const startPlantAction=kind=>{
    if(!canManage||!fleet.connected)return;
    if(kind==='machine'&&!fleet.plants.length)return;
    setQuickOpen(false);
    setProfile(false);
    setRegistryAction({kind,id:Date.now()+Math.random()});
    setActive('plants');
  };
  return <div class="admin-root">
    <aside class="admin-sidebar">
      <div class="admin-brand"><img src="./logo-light.png" alt="Nithil Innovations"/><span>{canManage?"ADMIN CONSOLE":"PLANT WORKSPACE"}</span></div>
      <p class="admin-menu-label">WORKSPACE</p>
      <nav class="admin-menu" aria-label="Admin navigation">{MENU.map(item=>{const Icon=item.icon;return <button key={item.id} type="button" class={active===item.id?'selected':''} onClick={()=>changePage(item.id)}><Icon size={19}/><span>{item.label}</span>{active===item.id&&<ChevronRight size={15}/>}</button>;})}</nav>
      <div class="admin-sidebar-bottom">{canManage&&<button type="button" class="admin-outline admin-desktop-add-user" onClick={startAddUser}><Plus size={16}/> Add user</button>}<span class="admin-role"><ShieldCheck size={16}/> {canManage?"Administrator":"Operator"}</span></div>
    </aside>
    <div class="admin-body">
      <header class="admin-topbar"><div class="admin-top-title admin-logo-title"><img class="admin-header-logo on-light" src="./nithil-logo.png" alt="Nithil Innovations"/><img class="admin-header-logo on-dark" src="./nithil-logo-dark.png" alt="Nithil Innovations"/></div><div class="admin-identity"><span class="admin-online-indicator">{fleet.connected?'● Server connected':'○ Disconnected'}</span><span class="admin-identity-name">{account.username}</span><button type="button" class="admin-profile-button admin-profile-edit-entry" aria-label="Open account profile" aria-expanded={profile} onClick={openProfile}><CircleUserRound size={28}/><span class="admin-profile-edit-badge" aria-hidden="true"><Pencil size={10}/></span></button></div></header>
      <main class="admin-main">
        {profile&&<section class="admin-panel admin-account-profile"><div class="admin-panel-heading"><h3>My profile</h3><button type="button" class="admin-header-action" aria-label="Close profile" onClick={()=>setProfile(false)}><X size={18}/></button></div><p><b>{account.username}</b> · {canManage?"Administrator":"Operator · "+(fleet.plants.find(p=>p.id===account.plant_id)?.name||account.plant_id||'Assigned plant')}</p>{profileError&&<p class="admin-error" role="alert">{profileError}</p>}
          {profileEdit?<form class="admin-user-form" onSubmit={saveProfile}><label>Full name<input maxLength={80} value={profileData.name||''} onInput={e=>setProfileData(x=>({...x,name:e.currentTarget.value}))}/></label><label>Email<input type="email" maxLength={100} value={profileData.email||''} onInput={e=>setProfileData(x=>({...x,email:e.currentTarget.value}))}/></label><label>Phone<input type="tel" maxLength={25} value={profileData.phone||''} onInput={e=>setProfileData(x=>({...x,phone:e.currentTarget.value}))}/></label><div class="admin-form-actions"><button class="admin-outline" type="button" onClick={()=>setProfileEdit(false)}>Cancel</button><button class="admin-action" disabled={profileBusy}>{profileBusy?'Saving…':'Save changes'}</button></div></form>:<><p>{profileData.name||account.username}</p><p class="admin-muted">{profileData.email||'No email'} · {profileData.phone||'No phone'}</p><button class="admin-outline" type="button" onClick={()=>setProfileEdit(true)}><Pencil size={15}/> Edit profile</button></>}
          <button type="button" class="admin-outline admin-profile-signout" onClick={onLogout}><LogOut size={17}/> Sign out</button></section>}
        {error&&<p class="admin-error" role="status">{error}</p>}
        {accountNotice&&<p class="admin-success" role="status">{accountNotice}</p>}
        {active==='dashboard'&&<DashboardRecovery><AdminDashboard key="dashboard" data={fleet} canManage={canManage}/></DashboardRecovery>}
        {active==='plants'&&<DashboardRecovery><>{canManage&&<Registry plants={fleet.plants} connected={fleet.connected} requestedAction={registryAction}/>}<AdminDashboard key="plants" view="plants" data={fleet} canManage={canManage} onRootBack={()=>changePage('dashboard')}/></></DashboardRecovery>}
        {active==='reports'&&<DashboardRecovery><AdminReports fleet={fleet}/></DashboardRecovery>}
        {active==='alerts'&&<DashboardRecovery><AdminDashboard key="alerts" view="alerts" data={fleet} canManage={canManage} onRootBack={()=>changePage('dashboard')}/></DashboardRecovery>}
        {active==='settings'&&<DashboardRecovery><SettingsPanel account={account} fleet={fleet} usersRefreshKey={usersRefreshKey}/></DashboardRecovery>}
      </main>
    </div>
    {showAddUser&&canManage&&<AddUserDialog fleet={fleet} onClose={()=>setShowAddUser(false)} onCreated={()=>{setShowAddUser(false);setUsersRefreshKey(v=>v+1);setAccountNotice('Account created successfully.');}}/>}
    <div class="admin-mobile-dock">
      {quickOpen&&<div class="admin-quick-actions" role="group" aria-label="Quick creation actions"><p class="admin-quick-heading">Create new</p>
        {canManage&&<>
          <button type="button" disabled={!fleet.connected} onClick={()=>startPlantAction('plant')}><Factory size={17}/> Add plant</button>
          <button type="button" disabled={!fleet.connected||!fleet.plants.length} onClick={()=>startPlantAction('machine')}><HardDrive size={17}/> Add machine</button>
          <button type="button" disabled={!fleet.connected} onClick={startAddUser}><UsersRound size={17}/> Add user</button>
        </>}
        {!canManage&&<>
          <button type="button" onClick={()=>changePage('plants')}><Factory size={17}/> View plants</button>
          <button type="button" onClick={()=>changePage('reports')}><ChartColumn size={17}/> View reports</button>
          <button type="button" onClick={()=>changePage('alerts')}><AlertCircle size={17}/> View alerts</button>
        </>}
      </div>}
      <nav class="admin-mobile-nav admin-floating-nav" aria-label="Admin mobile navigation" style={{'--active-slot':active==='dashboard'?0:active==='plants'?1:active==='reports'?3:4,'--nav-indicator-opacity':active==='alerts'?0:1}}>
        <span class="admin-nav-indicator" aria-hidden="true"/>
        {MENU.slice(0,2).map(item=>{const Icon=item.icon;return <button key={item.id} type="button" class={active===item.id?'selected':''} aria-current={active===item.id?'page':undefined} onClick={()=>changePage(item.id)}><Icon size={20}/><span>{item.label}</span></button>;})}
        <button type="button" class={'admin-fab '+(quickOpen?'opened':'')} aria-expanded={quickOpen} aria-label={quickOpen?'Close quick actions':'Open quick actions'} onClick={()=>setQuickOpen(value=>!value)}>{quickOpen?<X size={25}/>:<Plus size={27}/>}</button>
        {MENU.slice(2).map(item=>{const Icon=item.icon;return <button key={item.id} type="button" class={active===item.id?'selected':''} aria-current={active===item.id?'page':undefined} onClick={()=>changePage(item.id)}><Icon size={20}/><span>{item.label}</span></button>;})}
      </nav>
    </div>
  </div>;
}
