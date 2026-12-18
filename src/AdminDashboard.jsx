import { useState } from 'preact/hooks';
import { Activity, ArrowLeft, Bell, Camera, ChevronRight, Factory, Gauge, HardDrive, LayoutGrid, ShieldCheck, Video, Clock3, Settings2, Zap, TrendingUp, AlertTriangle } from 'lucide-preact';
import { temporaryDashboardData as data } from './adminTemporaryData';
import './admin-dashboard.css';

const plants = data.plants;
const allMachines = plants.flatMap(plant => plant.machines.map(machine => ({...machine, plantId:plant.id, plantName:plant.name})));
const total = allMachines.length;
const running = allMachines.filter(m => m.state === 'RUNNING').length;
const stopped = allMachines.filter(m => m.state === 'STOPPED').length;
const maintenance = allMachines.filter(m => m.state === 'MAINTENANCE').length;
const alerts = data.alerts;
const value = (v,suffix='') => v === null || v === undefined || v === '' ? '—' : String(v)+suffix;
const stateTone = state => state === 'RUNNING' ? 'running' : state === 'STOPPED' ? 'stopped' : state === 'MAINTENANCE' ? 'maint' : 'unknown';
const stateLabel = state => state === 'RUNNING' ? 'Running' : state === 'STOPPED' ? 'Stopped' : state === 'MAINTENANCE' ? 'Maintenance' : 'Unknown';
const plantStatus = plant => plant.machines.every(m=>m.state==='RUNNING') ? 'All running' : plant.machines.some(m=>m.state==='RUNNING') ? 'Partially active' : 'Stopped';

function PlantArt({plant}) {
  return <div class="dash-site-art">
    <img class="dash-plant-image" src={plant.image} alt={plant.name + ' temporary site illustration'} loading="lazy"/>
    <span class="dash-art-label">{plant.tag}</span>
  </div>;
}
function StateBadge({ state }) {
  return <span class={'dash-state-pill '+stateTone(state)}><i/>{stateLabel(state)}</span>;
}
function SectionHeading({title,sub,icon:Icon,extra}) {
  return <div class="dash-heading"><div><h2>{title}</h2><p>{sub}</p></div>{extra || (Icon && <Icon size={19}/>)}</div>;
}
function Back({children,onClick}) {
  return <button class="dash-back" type="button" onClick={onClick}><ArrowLeft size={17}/>{children}</button>;
}
function Metric({label,v,note,icon:Icon}) {
  return <article class="dash-metric">{Icon && <span class="dash-metric-icon"><Icon size={17}/></span>}<span class="dash-metric-caption">{label}</span><strong>{v}</strong>{note && <small>{note}</small>}</article>;
}
function PlantCards({openPlant}) {
  return <section class="dash-section dash-section-plants">
    <SectionHeading title="Plant details" sub="Select a facility to view its machines" icon={Factory} extra={<span class="dash-count">{plants.length} PLANTS</span>}/>
    <div class="dash-plant-grid">
      {plants.map((plant,index)=><button type="button" class="dash-plant-tile" key={plant.id} onClick={()=>openPlant(plant.id)}>
        <PlantArt plant={plant}/>
        <div class="dash-plant-content">
          <span class="dash-site-index">PLANT 0{index+1}</span>
          <h3>{plant.name}</h3>
          <span class={'dash-plant-state '+(plantStatus(plant)==='All running'?'running':plantStatus(plant)==='Partially active'?'partial':'stopped')}><span class="dash-plant-status-dot"/>{plantStatus(plant)}</span>
          <p>{plant.machines.length} Machines · {plant.location}</p>
        </div>
        <span class="dash-plant-arrow" aria-hidden="true"><ChevronRight size={23} strokeWidth={2.6}/></span>
      </button>)}
    </div>
  </section>;
}
function Overview({openMachine}) {
  return <section class="dash-section">
    <SectionHeading title="Machine overview" sub="Equipment status across all plants" icon={Activity}/>
    {plants.map(plant=><div class="dash-overview-group" key={plant.id}>
      <div class="dash-overview-plant"><span class="dash-overview-icon"><Factory size={17}/></span><b>{plant.name}</b><small>{plant.machines.length} machines</small></div>
      {plant.machines.map(machine=><button class="dash-overview-row" type="button" key={machine.id} onClick={()=>openMachine(plant.id,machine.id)}>
        <span class="dash-machine-name">{machine.name}<small>{machine.type}</small></span><StateBadge state={machine.state}/><ChevronRight size={16}/>
      </button>)}
    </div>)}
  </section>;
}
function CameraPreviews({openPlant}) {
  return <section class="dash-section">
    <SectionHeading title="Camera overview" sub="Preview availability by plant" icon={Camera}/>
    <div class="dash-camera-grid">{plants.map(plant=><button type="button" class="dash-camera-tile" key={plant.id} onClick={()=>openPlant(plant.id)}>
      <div class="dash-camera-box"><div><Video size={26}/><b>No live feed</b><small>Preview not connected</small></div></div>
      <div class="dash-camera-label"><b>{plant.name}</b><span class="dash-camera-off">Offline</span></div>
    </button>)}</div>
  </section>;
}
function Alerts({openMachine,limit=6,plantId=null,machineId=null}) {
  const filtered=alerts.filter(a=>(!plantId || a.plantId===plantId)&&(!machineId || a.machineId===machineId)).slice(0,limit);
  return <section class="dash-section">
    <SectionHeading title={machineId ? 'Machine alerts' : 'Company alerts'} sub={machineId ? 'Events for selected machine' : 'Recent events across plants'} icon={Bell}/>
    {filtered.length ? <div class="dash-alert-list">{filtered.map(a=>{const plant=plants.find(p=>p.id===a.plantId);return <button class="dash-alert-entry" type="button" key={a.id} onClick={()=>openMachine(a.plantId,a.machineId)}>
      <span class={'dash-alert-icon '+a.severity.toLowerCase()}><AlertTriangle size={17}/></span>
      <span class="dash-alert-content"><strong>{a.text}</strong><small>{plant?.name} · {a.severity}</small></span><time>{a.time}</time><ChevronRight size={15}/>
    </button>})}</div> : <div class="dash-empty">No events recorded in the temporary data file.</div>}
  </section>;
}
function Home({openPlant,openMachine}) {
  return <>
    
    <div class="dash-kpis">
      <div><span>Total plants</span><b>{plants.length}</b><small>Facilities overview</small></div>
      <div><span>Running machines</span><b>{running}<em> / {total}</em></b><small>Temporary state</small></div>
      <div><span>Alerts</span><b>{alerts.length}</b><small>Recent records</small></div>
    </div>
    <section class="dash-section dash-chart-card">
      <SectionHeading title="Machine operating status" sub="Running, stopped and maintenance across all plants" icon={Activity}/>
      <div class="dash-status-chart">
        <div class="dash-chart-ring" role="img" aria-label={running + ' running, ' + stopped + ' stopped, ' + maintenance + ' maintenance of ' + total + ' demo machines'} style={{background:`conic-gradient(#1f9c69 0 ${running/total*100}%, #df6559 ${running/total*100}% ${(running+stopped)/total*100}%, #e5b751 ${(running+stopped)/total*100}% 100%)`}}>
          <div class="dash-chart-center"><strong>{total}</strong><span>Machines</span></div>
        </div>
        <div class="dash-chart-stats">
          {[
            {name:'Running',count:running,color:'running'},
            {name:'Stopped',count:stopped,color:'stopped'},
            {name:'Maintenance',count:maintenance,color:'maintenance'}
          ].map(a=><div class="dash-chart-stat" key={a.name}>
            <span class={'dash-chart-dot '+a.color}/>
            <span>{a.name}</span>
            <strong>{a.count}</strong>
          </div>)}
          <small>Temporary dashboard data · not actual machine states</small>
        </div>
      </div>
    </section>
    <PlantCards openPlant={openPlant}/>
    <Overview openMachine={openMachine}/>
    <CameraPreviews openPlant={openPlant}/>
    <Alerts openMachine={openMachine}/>
  </>;
}
function PlantPage({plant,onBack,openMachine}) {
  return <>
    <Back onClick={onBack}>All plants</Back>
    <div class="dash-page-title"><span class="dash-eyebrow">PLANT DETAILS</span><h1>{plant.name}</h1><p>{plant.location}</p></div>
    <div class="dash-plant-detail-hero"><PlantArt plant={plant}/><div><b>{plantStatus(plant)}</b><p>{plant.machines.length} registered demo machines</p><span class="dash-mini-tag">Preview data</span></div></div>
    <section class="dash-section"><SectionHeading title="Machine list" sub="Select a machine for full monitoring details" icon={HardDrive}/>
      <div class="dash-machine-list">{plant.machines.map(m=><button class="dash-machine-entry" type="button" key={m.id} onClick={()=>openMachine(plant.id,m.id)}>
        <span class="dash-machine-symbol"><Activity size={20}/></span>
        <span class="dash-machine-copy"><strong>{m.name}</strong><small>{m.type}</small></span><StateBadge state={m.state}/><ChevronRight size={18}/>
      </button>)}</div>
    </section>
    <section class="dash-section">
      <SectionHeading title="Plant cameras" sub="Machine camera availability" icon={Camera}/>
      <div class="dash-camera-box dash-detail-camera"><div><Video size={27}/><b>Camera previews offline</b><small>Temporary data file has no video streams</small></div></div>
    </section>
  </>;
}
function DetailRow({label,v}) {
  return <div class="dash-detail-row"><span>{label}</span><b>{v}</b></div>;
}
function MachinePage({plant,machine,onBack,openMachine}) {
  return <>
    <Back onClick={onBack}>{plant.name} / Machines</Back>
    <div class="dash-page-title"><span class="dash-eyebrow">MACHINE DETAILS</span><h1>{machine.name}</h1><p>{plant.name} · {machine.type}</p></div>
    <div class="dash-machine-detail-status"><span class="dash-machine-symbol"><Gauge size={24}/></span><div><strong>{stateLabel(machine.state)}</strong><small>Machine operating status</small></div><StateBadge state={machine.state}/></div>
    <div class="dash-metric-grid">
      <Metric label="Runtime" v={value(machine.runtime)} icon={Clock3}/>
      <Metric label="Downtime" v={value(machine.downtime)} icon={Clock3}/>
      <Metric label="Production today" v={value(machine.production,' t')} icon={TrendingUp}/>
      <Metric label="VFD frequency" v={value(machine.hz,' Hz')} icon={Zap}/>
    </div>
    <section class="dash-section"><SectionHeading title="Machine control status" sub="Read-only monitoring information" icon={Settings2}/>
      <div class="dash-detail-panel">
        <DetailRow label="Control mode" v={value(machine.mode)}/>
        <DetailRow label="Requested frequency" v={value(machine.targetHz,' Hz')}/>
        <DetailRow label="Motor current" v={value(machine.amps,' A')}/>
        <DetailRow label="Feeder state" v={value(machine.feeder)}/>
        <DetailRow label="AI confidence" v={value(machine.aiConfidence,'%')}/>
      </div>
    </section>
    <section class="dash-section"><SectionHeading title="Camera status" sub="Machine video availability" icon={Camera}/>
      <div class="dash-camera-box dash-detail-camera"><div><Video size={28}/><b>Camera preview offline</b><small>Not connected in temporary demo data</small></div></div>
    </section>
    <section class="dash-section"><SectionHeading title="Machine reports" sub="Daily activity and production" icon={LayoutGrid}/>
      <div class="dash-detail-panel"><DetailRow label="Runtime" v={value(machine.runtime)}/><DetailRow label="Downtime" v={value(machine.downtime)}/><DetailRow label="Today's production" v={value(machine.production,' t')}/></div>
      <p class="dash-footnote">Historical reports require plant-specific backend integration.</p>
    </section>
    <Alerts openMachine={openMachine} machineId={machine.id}/>
  </>;
}
export default function AdminDashboard() {
  const [plantId,setPlantId]=useState(null);
  const [machineId,setMachineId]=useState(null);
  const plant=plants.find(p=>p.id===plantId);
  const machine=plant?.machines.find(m=>m.id===machineId);
  const openPlant=id=>{setPlantId(id);setMachineId(null);};
  const openMachine=(pid,mid)=>{setPlantId(pid);setMachineId(mid);};
  return <div class="dash-root dash-v3">
    
    {plant && machine ? <MachinePage plant={plant} machine={machine} onBack={()=>setMachineId(null)} openMachine={openMachine}/>
      : plant ? <PlantPage plant={plant} onBack={()=>setPlantId(null)} openMachine={openMachine}/>
      : <Home openPlant={openPlant} openMachine={openMachine}/>}
  </div>;
}
