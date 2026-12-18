import { useState } from 'preact/hooks';
import { Activity, ArrowLeft, Bell, Camera, ChevronRight, CircleAlert, Factory, Gauge, HardDrive, Image as ImageIcon, LayoutGrid, RadioTower, ShieldCheck, Timer, Video } from 'lucide-preact';
import { alerts, live, status } from './data';
import { useCameraFrame } from './api';
import './admin-dashboard.css';

const DEMO = import.meta.env.MODE === 'admin-demo';

// Plants and machines are display entries only, not registrations in the factory backend.
// Plant 2/3 aren't wired to a real sender and MUST NOT show fabricated readings.
const PLANTS = [
  { id:'plant-001', name:'Plant 1', subtitle:'Jaw Crusher monitoring', machines:[{id:'crusher-01', name:'Jaw Crusher 01', type:'Jaw crusher', connected:true}] },
  { id:'plant-002', name:'Plant 2', subtitle:'Future site · not connected', machines:[{id:'crusher-02',name:'Machine 1',type:'Machine pending'},{id:'crusher-03',name:'Machine 2',type:'Machine pending'}] },
  { id:'plant-003', name:'Plant 3', subtitle:'Future site · not configured', machines:[] },
];
const empty = '—';
const display = (v, unit='') => v == null || v === '' ? empty : String(v) + unit;
const machineState = () => live.crusherState || (live.running == null ? 'UNKNOWN' : live.running ? 'RUNNING' : 'STOPPED');

function Title({ eyebrow, title, subtitle, action }) {
  return <div class="dash-title">
    <div><span class="dash-eyebrow">{eyebrow}</span><h1>{title}</h1><p>{subtitle}</p></div>
    {action}
  </div>;
}
function SiteArt({ name }) {
  // Deliberate illustration in the demo; not a photograph of an actual plant.
  return <div class="dash-site-art" role="img" aria-label={name + ' illustrated plant placeholder'}>
    <svg viewBox="0 0 200 100" aria-hidden="true" preserveAspectRatio="xMidYMid meet">
      <path d="M22 80H183" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
      <rect x="38" y="44" width="54" height="35" rx="3" fill="currentColor" opacity=".22"/>
      <path d="M32 44h66L82 28H48Z" fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round"/>
      <rect x="108" y="54" width="44" height="25" rx="2" fill="currentColor" opacity=".18"/>
      <path d="M103 54h54l-18-16h-21Z" fill="none" stroke="currentColor" strokeWidth="2.5"/>
      <path d="M51 30V18h10v12M70 29V12h10v17" fill="none" stroke="currentColor" strokeWidth="3"/>
      <circle cx="64" cy="58" r="9" stroke="currentColor" fill="none" strokeWidth="2"/>
      <path d="M155 38l15-16M160 45l15-16" stroke="currentColor" strokeWidth="2" opacity=".6"/>
      <path d="M31 80l-7-12M171 80l8-12" stroke="currentColor" strokeWidth="2"/>
    </svg>
    <span>ILLUSTRATION</span>
  </div>;
}
function LabelPill({ online, children }) {
  return <span class={'dash-pill ' + (online ? 'is-on' : 'is-off')}>{children}</span>;
}
function Metric({ label, value, note }) {
  return <div class="dash-metric"><span>{label}</span><strong>{value}</strong>{note && <small>{note}</small>}</div>;
}
function PlantSelection({ onSelect }) {
  return <>
    <Title eyebrow="COMPANY OVERVIEW" title="Dashboard" subtitle="Select a plant to review its machines and status"/>
    <section class="dash-section">
      <div class="dash-heading"><div><h2>Plant details</h2><p>Tap a plant to view the machine list</p></div><span class="dash-count">3 PLANTS</span></div>
      <div class="dash-plant-grid">
        {PLANTS.map((plant,index)=><button type="button" class="dash-plant-tile" key={plant.id} onClick={()=>onSelect(plant.id)}>
          <SiteArt name={plant.name}/>
          <div class="dash-plant-content">
            <div class="dash-plant-top"><h3>{plant.name}</h3><LabelPill online={false}>{index === 0 ? 'Sample' : 'Not connected'}</LabelPill></div>
            <p>{plant.subtitle}</p>
            <div class="dash-plant-bottom"><span><HardDrive size={14}/>{plant.machines.length} {plant.machines.length === 1?'machine':'machines'}</span><span>View machines <ChevronRight size={17}/></span></div>
          </div>
        </button>)}
      </div>
    </section>
    <Overview />
    <Cameras />
    <CompanyAlerts />
  </>;
}
function PlantMachines({ plant, onBack, onMachine }) {
  return <>
    <button class="dash-back" type="button" onClick={onBack}><ArrowLeft size={17}/> All plants</button>
    <Title eyebrow="PLANT DETAILS" title={plant.name} subtitle="Select a machine to view its complete monitoring details"/>
    <div class="dash-plant-summary"><SiteArt name={plant.name}/><div><h3>{plant.subtitle}</h3><p>{plant.machines.length} machine entries</p><LabelPill online={false}>{plant.id === 'plant-001' ? 'Demo / Sample' : 'Not connected'}</LabelPill></div></div>
    <section class="dash-section">
      <div class="dash-heading"><div><h2>Machines</h2><p>Choose a machine to open user-side details</p></div></div>
      {plant.machines.length ? <div class="dash-machine-list">{plant.machines.map(item=><button class="dash-machine-entry" type="button" key={item.id} onClick={()=>onMachine(item.id)}>
        <span class="dash-machine-symbol"><Activity size={22}/></span><span class="dash-machine-copy"><strong>{item.name}</strong><small>{item.type} · {item.connected?'Sample monitoring':'Not configured'}</small></span>
        <ChevronRight size={19}/>
      </button>)}</div> : <div class="dash-no-data"><Factory size={30}/><strong>No machines configured</strong><p>This plant is reserved for future onboarding.</p></div>}
    </section>
  </>;
}
function DetailRow({ label, value }) {
  return <div class="dash-detail-row"><span>{label}</span><b>{value}</b></div>;
}
function MachineDetails({ plant, item, onBack }) {
  const image = useCameraFrame();
  const available = item.connected === true;
  // Never present offline demo data as live PLC or machine control.
  const state = available ? machineState() : 'NOT CONFIGURED';
  return <>
    <button class="dash-back" type="button" onClick={onBack}><ArrowLeft size={17}/> {plant.name} · Machines</button>
    <Title eyebrow="MACHINE DETAILS / USER-SIDE VIEW" title={item.name} subtitle={plant.name + ' · ' + item.type}/>
    <div class="dash-machine-summary">
      <span class="dash-machine-symbol"><Gauge size={25}/></span><div><strong>{state}</strong><small>{available?'Illustrative machine status only':'No machine gateway or telemetry configured'}</small></div>
      <LabelPill online={false}>{available?'Sample data':'Offline'}</LabelPill>
    </div>
    <div class="dash-metric-grid">
      <Metric label="Machine status" value={state} note={available?'Sample, not real-time':'Unavailable'}/>
      <Metric label="Runtime" value={available?display(live.runtime):empty} note="Machine runtime"/>
      <Metric label="Downtime" value={available?display(live.downtime):empty} note="Machine downtime"/>
      <Metric label="Production today" value={available?display(live.tonnes,' t'):empty} note="Daily output"/>
      <Metric label="VFD frequency" value={available?display(live.hz,' Hz'):empty}/>
      <Metric label="AI feeder state" value={available?display(live.feeder):empty}/>
    </div>
    <section class="dash-section">
      <div class="dash-heading"><div><h2>Machine control status</h2><p>Read-only monitoring; commands disabled</p></div><ShieldCheck size={20}/></div>
      <div class="dash-detail-panel">
        <DetailRow label="Control mode" value={available?display(live.mode):empty}/>
        <DetailRow label="Requested frequency" value={available?display(live.hzTarget,' Hz'):empty}/>
        <DetailRow label="Motor current" value={available?display(live.amps,' A'):empty}/>
        <DetailRow label="AI confidence" value={available?display(live.confidence,'%'):empty}/>
      </div>
    </section>
    <section class="dash-section">
      <div class="dash-heading"><div><h2>Camera status</h2><p>{available?'Demo has no live camera connection':'No camera configured'}</p></div><Camera size={20}/></div>
      <div class="dash-camera-box">{!DEMO && available && image && status.online?.camera ? <img src={image} alt="Machine camera"/> : <div><Video size={32}/><strong>Camera unavailable</strong><small>{DEMO?'Offline demo · no factory video':'Awaiting camera frames'}</small></div>}</div>
    </section>
    <section class="dash-section"><div class="dash-heading"><div><h2>Machine reports</h2><p>Per-machine production and downtime</p></div><LayoutGrid size={19}/></div><div class="dash-no-data"><CircleAlert size={22}/><strong>Historical reports unavailable</strong><p>Only sample daily values are shown in this offline demo.</p></div></section>
    <section class="dash-section"><div class="dash-heading"><div><h2>Machine alerts</h2><p>Individual machine event list</p></div><Bell size={19}/></div>
      {available && DEMO ? <div class="dash-alert-list">{alerts.slice(0,4).map((a,i)=><div key={i}><span class="dash-alert-dot"/><span><b>{a[1]}</b><small>Plant 1 · Sample {a[2]}</small></span><time>{a[0]}</time></div>)}</div> : <div class="dash-no-data"><span>No machine alerts available</span></div>}
    </section>
  </>;
}
function Overview() {
  return <section class="dash-section">
    <div class="dash-heading"><div><h2>Machine overview</h2><p>Status of machines across all plants</p></div><Activity size={20}/></div>
    <div class="dash-overview-list">
      {PLANTS.map(plant=><div key={plant.id}><div class="dash-overview-plant"><Factory size={18}/><strong>{plant.name}</strong><small>{plant.machines.length} machines</small></div>
        {plant.machines.length ? plant.machines.map(item=><div class="dash-overview-machine" key={item.id}><span>{item.name}</span><LabelPill online={false}>{item.connected?'Sample · '+machineState():'Not connected'}</LabelPill></div>)
          : <p class="dash-overview-empty">No machines configured</p>}</div>)}
    </div>
  </section>;
}
function Cameras() {
  return <section class="dash-section"><div class="dash-heading"><div><h2>Camera previews</h2><p>Camera status across all plants</p></div><Camera size={20}/></div>
    <div class="dash-camera-grid">{PLANTS.map(plant=><div class="dash-camera-tile" key={plant.id}><div class="dash-camera-box"><div><Camera size={25}/><strong>Camera offline</strong><small>{plant.id==='plant-001'?'Preview unavailable in demo':'No camera configured'}</small></div></div><div class="dash-camera-label"><b>{plant.name}</b><LabelPill online={false}>Offline</LabelPill></div></div>)}</div>
  </section>;
}
function CompanyAlerts() {
  return <section class="dash-section"><div class="dash-heading"><div><h2>Company alerts</h2><p>Plant-labelled event history · sample entries</p></div><Bell size={20}/></div>
    <div class="dash-alert-list">{DEMO && alerts.length ? alerts.slice(0,6).map((entry,i)=><div key={i}><span class="dash-alert-dot"/><span><b>{entry[1]}</b><small>Plant 1 · Sample {entry[2]}</small></span><time>{entry[0]}</time></div>) : <div class="dash-no-data">No company alerts available.</div>}</div>
    <p class="dash-footnote">Plant 2 and Plant 3 are not connected; no alert records are invented for them.</p>
  </section>;
}
export default function AdminDashboard() {
  const [plantId,setPlantId] = useState(null);
  const [machineId,setMachineId] = useState(null);
  const plant = PLANTS.find(p=>p.id===plantId);
  const item = plant?.machines.find(m=>m.id===machineId);
  const backToDashboard = ()=>{setMachineId(null);setPlantId(null);};
  return <div class="dash-root">
    {DEMO && <div class="dash-demo-note"><ShieldCheck size={16}/><span><b>OFFLINE DEMO</b> — Illustrative values only. Not connected to AWS or plant machines.</span></div>}
    {plant && item ? <MachineDetails plant={plant} item={item} onBack={()=>setMachineId(null)}/>
      : plant ? <PlantMachines plant={plant} onBack={backToDashboard} onMachine={setMachineId}/>
      : <PlantSelection onSelect={id=>{setPlantId(id);setMachineId(null);}}/>}
  </div>;
}
