import {createContext} from 'preact';
import { useContext, useEffect, useRef, useState } from 'preact/hooks';
import { Capacitor } from '@capacitor/core';
import { App as NativeApp } from '@capacitor/app';
import { emptyPlantSelection, resolvePlantSelection, selectPlant, selectMachine, openSelectedCamera, backFromPlantSelection, filterAdminPlants } from './adminPlantNavigation.js';
import { Activity, Camera, ArrowLeft, Bell, ChevronRight, Factory, Gauge, HardDrive, LayoutGrid, ShieldCheck, Clock3, Settings2, Zap, TrendingUp, AlertTriangle, MapPin, SlidersHorizontal, Search, MapPinned } from 'lucide-preact';
import { temporaryDashboardData as data } from './adminTemporaryData';
import { machineProductionSummary } from './adminMachineProduction.js';
import './admin-dashboard.css';

const FleetContext=createContext(data);
const useFleet=()=>useContext(FleetContext);
const fleetMachines=plants=>plants.flatMap(plant=>plant.machines.map(machine=>({...machine,plantId:plant.id,plantName:plant.name})));
const value = (v,suffix='') => v === null || v === undefined || v === '' ? '—' : String(v)+suffix;
const stateTone = state => state === 'RUNNING' ? 'running' : state === 'STOPPED' ? 'stopped' : state === 'MAINTENANCE' ? 'maint' : 'unknown';
const stateLabel = state => state === 'RUNNING' ? 'Running' : state === 'STOPPED' ? 'Stopped' : state === 'MAINTENANCE' ? 'Maintenance' : 'Unknown';
const plantStatus=plant=>!plant.machines.length?'Not configured':plant.machines.every(m=>m.state==='RUNNING')?'All running':plant.machines.some(m=>m.state==='RUNNING')?'Partially active':plant.machines.some(m=>m.state==='UNKNOWN')?'Unknown':'Stopped';

function PlantArt({plant}) {
  return <div class="dash-site-art">
    <img class="dash-plant-image" src={plant.image} alt={plant.client + ' logo'} loading="lazy"/>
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
function PlantCards({openPlant,compact=false,items}) {
  const fleet=useFleet(),alerts=fleet.alerts;items=items||fleet.plants;
  return <section class={'dash-section dash-section-plants'+(compact?' dash-home-plant-section':'')}>
    <SectionHeading title="Client plants" icon={Factory} extra={<span class="dash-count">{items.length} SITES</span>}/>
    <div class={'dash-plant-grid dash-client-grid'+(compact?' dash-home-plant-grid':'')}>
      {items.map((plant,index)=>{
        const assigned=(fleet.users||[]).filter(u=>u.plant_id===plant.id&&u.active!==false).length;
        const active=plant.machines.filter(m=>m.state==='RUNNING').length;
        const plantAlerts=alerts.filter(a=>a.plantId===plant.id);
        return <button type="button" class="dash-plant-tile dash-client-plant-tile" key={plant.id} onClick={()=>openPlant(plant.id)} aria-label={'View '+plant.name+' for '+plant.client}>
          <PlantArt plant={plant}/>
          <div class="dash-plant-content">
            <span class="dash-client-label"><Factory size={12}/>{plant.client || 'Demo client'}</span>
            <h3>{plant.name}</h3>
            <p class="dash-client-location">{plant.district ? plant.district+" district" : "District not assigned"}</p>
            <div class="dash-client-metrics">
              <span><HardDrive size={12}/>{active}/{plant.machines.length} running</span>
              <span><ShieldCheck size={12}/>{assigned} users</span>
            </div>
            <div class="dash-client-footer">
              <span class={'dash-plant-state '+(plantStatus(plant)==='All running'?'running':plantStatus(plant)==='Partially active'?'partial':['Not configured','Unknown'].includes(plantStatus(plant))?'not-configured':'stopped')}><span class="dash-plant-status-dot"/>{plantStatus(plant)}</span>
              <span class="dash-client-alerts"><Bell size={12}/>{plantAlerts.length} alerts</span>
            </div>
          </div>
          </button>;
      })}
    </div>
    {items.length===0 && <p class="dash-filter-empty">No plants match your filters. Try another district or machine type.</p>}
    {!compact && <p class="dash-client-disclaimer">Demo clients and user counts are illustrative. Plant-specific access requires a secure backend.</p>}
  </section>;
}
function PlantsDirectory({plants,openPlant,districtFilter,setDistrictFilter,machineFilter,setMachineFilter,plantSearch,setPlantSearch,mapInfoOpen,setMapInfoOpen}) {
  const districts=[...new Set(plants.map(p=>p.district).filter(Boolean))].sort();
  const types=[...new Set(plants.flatMap(p=>p.machines.map(m=>m.type)))].sort();
  const filtered=filterAdminPlants(plants,{district:districtFilter,machineType:machineFilter,search:plantSearch});
  const reset=()=>{setDistrictFilter('all');setMachineFilter('all');setPlantSearch('');};
  return <>
    <div class="dash-directory-heading"><span>CLIENT DIRECTORY</span><h1>Client plants</h1></div>
    <section class="dash-section dash-plant-filters">
      <div class="dash-plant-filter-head">
        <h2><SlidersHorizontal size={18}/> Filter plants</h2>
        <button type="button" onClick={reset}>Reset</button>
      </div>
      <label class="dash-plant-search">
        <Search size={17}/><input type="search" value={plantSearch} onInput={e=>setPlantSearch(e.currentTarget.value)}
          placeholder="Search plant, client or machine" aria-label="Search plants"/>
      </label>
      <div class="dash-plant-filter-fields">
        <label><span><MapPin size={14}/> District</span>
          <select value={districtFilter} onChange={e=>setDistrictFilter(e.currentTarget.value)}>
            <option value="all">All districts</option>
            {districts.map(d=><option key={d} value={d}>{d}</option>)}
          </select>
        </label>
        <label><span><Gauge size={14}/> Machine type</span>
          <select value={machineFilter} onChange={e=>setMachineFilter(e.currentTarget.value)}>
            <option value="all">All machine types</option>
            {types.map(t=><option key={t} value={t}>{t}</option>)}
          </select>
        </label>
      </div>
      <div class="dash-plant-filter-bottom">
        <span>{filtered.length} of {plants.length} plants</span>
        <button type="button" onClick={()=>setMapInfoOpen(!mapInfoOpen)} aria-expanded={mapInfoOpen}>
          <MapPinned size={17}/> GPS map <span>{mapInfoOpen?'Hide':'Info'}</span>
        </button>
      </div>
      {mapInfoOpen && <div class="dash-plant-map-placeholder" role="status">
        <MapPinned size={24}/>
        <strong>Live GPS map not connected</strong>
        <p>District filters use fictional demo assignments. Exact coordinates and live tracking require an authorized plant location integration.</p>
      </div>}
      <p class="dash-plant-filter-note">Sample district assignments only — not verified real plant locations.</p>
    </section>
    <PlantCards openPlant={openPlant} compact items={filtered}/>
  </>;
}
function Overview({openMachine}) {
  const {plants}=useFleet(),allMachines=fleetMachines(plants);
  return <section class="dash-section dash-machines-catalog">
    <SectionHeading title="Machine overview" icon={Activity} extra={<span class="dash-count">{allMachines.length} MACHINES</span>}/>
    <div class="dash-machine-card-grid">
      {plants.flatMap(plant=>plant.machines.map(machine=><button
        type="button"
        class="dash-machine-feature-card"
        key={machine.id}
        onClick={()=>openMachine(plant.id,machine.id)}
        aria-label={'Open '+machine.name+' at '+plant.name}
      >
        <div class="dash-machine-feature-media">
          <img src={plant.image} alt={plant.client+' logo'} loading="lazy"/>
          <span class={'dash-machine-feature-status '+stateTone(machine.state)}><span/>{stateLabel(machine.state)}</span>
        </div>
        <div class="dash-machine-feature-body">
          <span class="dash-machine-feature-eyebrow"><Factory size={13}/>{plant.name} · {plant.client}</span>
          <h3>{machine.name}</h3>
          <p>{machine.type}</p>
          <div class="dash-machine-feature-foot">
            <span><Clock3 size={14}/> Runtime {value(machine.runtime)}</span>
            <span class="dash-machine-feature-view">Details <ChevronRight size={16}/></span>
          </div>
        </div>
      </button>))}
    </div>
  </section>;
}
function Alerts({openMachine,limit=6,plantId=null,machineId=null}) {
  const {plants,alerts}=useFleet();
  const filtered=alerts.filter(a=>(!plantId || a.plantId===plantId)&&(!machineId || a.machineId===machineId)).slice(0,limit);
  return <section class="dash-section">
    <SectionHeading title={machineId ? 'Machine alerts' : 'Latest alerts'} sub={machineId ? 'Events for selected machine' : 'Recent alerts across all plants · demo records'} icon={Bell}/>
    {filtered.length ? <div class="dash-alert-list">{filtered.map(a=>{const plant=plants.find(p=>p.id===a.plantId);return <button class="dash-alert-entry" type="button" key={a.id} onClick={()=>openMachine(a.plantId,a.machineId)}>
      <span class={'dash-alert-icon '+a.severity.toLowerCase()}><AlertTriangle size={17}/></span>
      <span class="dash-alert-content"><strong>{a.text}</strong><small>{plant?.name} · {plant?.machines.find(m=>m.id===a.machineId)?.name || 'Machine'} · {a.severity}</small></span><time>{a.time}</time><ChevronRight size={15}/>
    </button>})}</div> : <div class="dash-empty">No events recorded in the temporary data file.</div>}
  </section>;
}
function PerformanceGraph() {
  const [period,setPeriod] = useState('day');
  const [series,setSeries] = useState('both');
  const periodData = data.performance[period];
  const drawSeries = key => {
    const values=periodData[key];
    const points=values.map((v,i)=>({x:34+i*(322/(values.length-1)),y:145-v*1.2,v}));
    return {key,points,path:points.map((p,i)=>(i?'L':'M')+p.x.toFixed(1)+' '+p.y.toFixed(1)).join(' '),color:key==='production'?'#b58b17':'#188d68'};
  };
  const seriesList=(series==='both'?['production','runtime']:[series]).map(drawSeries);
  const average=key=>Math.round(periodData[key].reduce((sum,n)=>sum+n,0)/periodData[key].length);
  return <section class="dash-section dash-performance">
    <div class="dash-performance-heading">
      <SectionHeading title="Performance overview" icon={TrendingUp}/>
      <div class="dash-chart-period" role="group" aria-label="Graph date range">
        <button type="button" class={period==='day'?'active':''} aria-pressed={period==='day'} onClick={()=>setPeriod('day')}>Today</button>
        <button type="button" class={period==='week'?'active':''} aria-pressed={period==='week'} onClick={()=>setPeriod('week')}>Week</button>
      </div>
    </div>
    <div class="dash-graph-selector" role="group" aria-label="Visible performance metrics">
      <button type="button" class={series==='both'?'active':''} aria-pressed={series==='both'} onClick={()=>setSeries('both')}>Both</button>
      <button type="button" class={series==='production'?'active':''} aria-pressed={series==='production'} onClick={()=>setSeries('production')}><span class="dash-graph-dot prod"/>Production</button>
      <button type="button" class={series==='runtime'?'active':''} aria-pressed={series==='runtime'} onClick={()=>setSeries('runtime')}><span class="dash-graph-dot run"/>Runtime</button>
    </div>
    <div class="dash-graph-frame" key={period+'-'+series}>
      <svg class="dash-graph-svg" viewBox="0 0 385 184" role="img" aria-label={series+' '+period+' illustrative production and runtime trends'} preserveAspectRatio="none">
        {[30,70,110,150].map(y=><line key={y} x1="31" x2="360" y1={y} y2={y} stroke="currentColor" strokeDasharray="3 6" opacity=".16"/>)}
        {[100,75,50,25].map((n,i)=><text key={n} x="2" y={34+i*40} fill="currentColor" fontSize="9" opacity=".55">{n}</text>)}
        {seriesList.map(({key,path,color,points})=><g key={key}>
          <path d={path} stroke={color} strokeWidth="3.3" fill="none" strokeLinecap="round" strokeLinejoin="round" class="dash-animated-path"/>
          {points.map((p,i)=><circle key={key+i} cx={p.x} cy={p.y} r="3.7" fill={color} stroke="var(--admin-panel)" strokeWidth="2" class="dash-animated-point"/>)}
        </g>)}
        {periodData.labels.map((v,i)=><text key={i} x={34+i*(322/(periodData.labels.length-1))} y="176" fill="currentColor" textAnchor="middle" fontSize="10" opacity=".7">{v}</text>)}
      </svg>
    </div>
    <div class="dash-performance-summaries">
      <span><i class="dash-graph-dot prod"/> Production index <strong>{average('production')}/100</strong></span>
      <span><i class="dash-graph-dot run"/> Runtime index <strong>{average('runtime')}/100</strong></span>
    </div>
    <small class="dash-performance-caption">Animated sample trends — not actual production or runtime readings.</small>
  </section>;
}
function Home({plants,openPlant,onNavigate,onStatusClick}) {
  const {alerts}=useFleet(),allMachines=fleetMachines(plants),total=allMachines.length;
  const running=allMachines.filter(m=>m.state==='RUNNING').length,stopped=allMachines.filter(m=>m.state==='STOPPED').length,maintenance=allMachines.filter(m=>m.state==='MAINTENANCE').length,unknown=total-running-stopped-maintenance;
  const pct=n=>total?n/total*100:0;
  const groups=[
    {name:'Running',state:'RUNNING',count:running,color:'running'},
    {name:'Stopped',state:'STOPPED',count:stopped,color:'stopped'},
    {name:'Maintenance',state:'MAINTENANCE',count:maintenance,color:'maintenance'},
    ...(unknown?[{name:'Unknown',state:'UNKNOWN',count:unknown,color:'unknown'}]:[])
  ];
  return <>
    <div class="dash-kpis dash-kpis-refined">
      <button type="button" class="dash-kpi-action" onClick={()=>onNavigate('plants')} aria-label="View all plant details">
        <span class="dash-kpi-head"><span>Total plants</span><Factory size={16}/></span><b>{plants.length}</b>
      </button>
      <button type="button" class="dash-kpi-action" onClick={()=>onNavigate('running')} aria-label="View running machines">
        <span class="dash-kpi-head"><span>Running machines</span><Activity size={16}/></span><b>{running}<em> / {total}</em></b>
      </button>
      <button type="button" class="dash-kpi-action" onClick={()=>onNavigate('alerts')} aria-label="View recent alerts">
        <span class="dash-kpi-head"><span>Alerts</span><Bell size={16}/></span><b>{alerts.length}</b>
      </button>
    </div>
    <section class="dash-section dash-chart-card">
      <SectionHeading title="Machine operating status" icon={Activity}/>
      <div class="dash-status-chart">
        <div class="dash-chart-ring dash-chart-ring-animated" role="img" aria-label={running+' running, '+stopped+' stopped, '+maintenance+' maintenance, '+unknown+' unknown out of '+total+' demo machines'}
          style={{background:`conic-gradient(#1f9c69 0 ${pct(running)}%, #df6559 ${pct(running)}% ${pct(running+stopped)}%, #e5b751 ${pct(running+stopped)}% ${pct(running+stopped+maintenance)}%, #777 ${pct(running+stopped+maintenance)}% 100%)`}}>
          <div class="dash-chart-center"><strong>{total}</strong><span>Machines</span></div>
        </div>
        <div class="dash-chart-stats">
          {groups.map(group=><button type="button" class="dash-chart-stat dash-status-trigger" key={group.state}
            onClick={()=>onStatusClick(group.state)} aria-label={'Show '+group.name.toLowerCase()+' machines'}>
            <span class={'dash-chart-dot '+group.color}/>
            <span>{group.name}</span><strong>{group.count}</strong><ChevronRight size={14}/>
          </button>)}
        </div>
      </div>
    </section>
    <PerformanceGraph/>
    <PlantCards openPlant={openPlant} compact items={plants}/>
  </>;
}
function RunningMachines({openMachine,onBack}) {
  const allMachines=fleetMachines(useFleet().plants),running=allMachines.filter(m=>m.state==='RUNNING').length;
  return <>
    <Back onClick={onBack}>Dashboard</Back>
    <div class="dash-directory-heading"><span>MACHINE STATUS</span><h1>Running machines</h1></div>
    <section class="dash-section">
      <SectionHeading title="Running equipment" icon={Activity} extra={<span class="dash-count">{running} MACHINES</span>}/>
      <div class="dash-machine-list">
        {allMachines.filter(m=>m.state==='RUNNING').map(m=><button class="dash-machine-entry" type="button" key={m.id} onClick={()=>openMachine(m.plantId,m.id)}>
          <span class="dash-machine-symbol"><Activity size={20}/></span>
          <span class="dash-machine-copy"><strong>{m.name}</strong><small>{m.plantName} · {m.type}</small></span>
          <StateBadge state={m.state}/><ChevronRight size={18}/>
        </button>)}
      </div>
    </section>
  </>;
}
function StatusDialog({state,onClose,openMachine}) {
  const entries=fleetMachines(useFleet().plants).filter(m=>m.state===state);
  return <div class="dash-status-overlay" onClick={onClose}>
    <section class="dash-status-dialog" role="dialog" aria-modal="true" aria-label={stateLabel(state)+' machines'} onClick={e=>e.stopPropagation()}>
      <div class="dash-status-dialog-head">
        <div><span class="dash-eyebrow">MACHINE STATUS</span><h2>{stateLabel(state)} machines</h2><small>{entries.length} demo machines</small></div>
        <button type="button" class="dash-status-close" onClick={onClose} aria-label="Close status popup">×</button>
      </div>
      <div class="dash-status-machine-list">
        {entries.length ? entries.map(m=><button class="dash-status-machine" type="button" key={m.id} onClick={()=>openMachine(m.plantId,m.id)}>
          <div><strong>{m.name}</strong><small>{m.plantName} · {m.type}</small></div>
          <StateBadge state={m.state}/><ChevronRight size={17}/>
        </button>) : <p>No machines in this status.</p>}
      </div>
      <small class="dash-status-note">Offline demonstration status only. Not live machine telemetry.</small>
    </section>
  </div>;
}
function PlantPage({plant,onBack,openMachine,backLabel='All plants'}) {
  return <>
    <Back onClick={onBack}>{backLabel}</Back>
    <div class="dash-page-title"><h1>{plant.name}</h1>{plant.localOnly&&<p>{plant.client} · {plant.district}{plant.location?' · '+plant.location:''}</p>}</div>
    <div class="dash-plant-detail-hero"><PlantArt plant={plant}/><div><b>{plantStatus(plant)}</b><span class="dash-mini-tag">{plant.localOnly?'Local directory':'Preview data'}</span></div></div>
    <section class="dash-section"><SectionHeading title="Plant details" icon={Factory}/><div class="dash-detail-list">{[['Company',plant.client],['Plant code',plant.code],['Division',plant.location],['Address',plant.address],['District',plant.district],['State',plant.state],['Postal code',plant.postalCode],['Contact',plant.contact],['Phone',plant.phone],['Email',plant.email],['Capacity',plant.capacity==null||plant.capacity===''?null:plant.capacity+' t/h'],['GPS',plant.latitude!==''&&plant.latitude!=null?plant.latitude+', '+plant.longitude:null]].filter(([,v])=>v!=null&&v!=='').map(([label,v])=><DetailRow key={label} label={label} v={v}/>)}</div></section>
    <section class="dash-section"><SectionHeading title="Machine list" icon={HardDrive}/>
      {!plant.machines.length&&<p class="dash-empty">No machines configured for this plant.</p>}
      <div class="dash-machine-list">{plant.machines.map(m=><button class="dash-machine-entry" type="button" key={m.id} onClick={()=>openMachine(plant.id,m.id)}>
        <span class="dash-machine-symbol"><Activity size={20}/></span>
        <span class="dash-machine-copy"><strong>{m.name}</strong><small>{m.type}</small></span><StateBadge state={m.state}/><ChevronRight size={18}/>
      </button>)}</div>
    </section>
  </>;
}
function DetailRow({label,v}) {
  return <div class="dash-detail-row"><span>{label}</span><b>{v}</b></div>;
}
function MachinePage({plant,machine,onBack,onOpenCamera,openMachine}) {
  const state = stateLabel(machine.state);
  const production = machineProductionSummary(machine);
  return <>
    <Back onClick={onBack}>{plant.name} / Machines</Back>
    <div class="dash-machine-booking">
      <div class="dash-machine-booking-top">
        <button type="button" class="dash-machine-logo-action" onClick={onOpenCamera} aria-label={"View "+machine.name+" camera"} title="Tap logo to view this machine camera"><img src={plant.image} alt={plant.client+' logo'}/><span class="dash-camera-logo-cue" aria-hidden="true"><Camera size={13}/></span></button>
        <div class="dash-machine-booking-heading"><span>MACHINE DETAILS</span><h1>{machine.name}</h1><p>{plant.client} · {plant.name} · {machine.type}</p></div>
        <StateBadge state={machine.state}/>
      </div>
      <div class="dash-machine-booking-info">
        <DetailRow label="Operating status" v={state}/>
        <DetailRow label="Runtime" v={value(machine.runtime)}/>
        <DetailRow label="Downtime" v={value(machine.downtime)}/>
        <DetailRow label="Production today" v={value(machine.production,' tonnes')}/>
        <DetailRow label="Control mode" v={value(machine.mode)}/>
        <DetailRow label="Output frequency" v={value(machine.hz,' Hz')}/>
        <DetailRow label="Requested frequency" v={value(machine.targetHz,' Hz')}/>
        <DetailRow label="Motor current" v={value(machine.amps,' A')}/>
        <DetailRow label="Feeder state" v={value(machine.feeder)}/>
        <DetailRow label="AI confidence" v={value(machine.aiConfidence,'%')}/>
      </div>
      <div class="dash-machine-booking-foot"><span>{machine.localOnly?'Registered machine · No telemetry':'Temporary demo readings · Read-only'}</span><ShieldCheck size={17}/></div>
    </div>
    {[machine.code,machine.manufacturer,machine.model,machine.serial,machine.capacity,machine.ratedKw,machine.notes].some(v=>v!=null&&v!=='')&&<section class="dash-section"><SectionHeading title="Machine specifications" icon={HardDrive}/><div class="dash-detail-list">{[['Code',machine.code],['Manufacturer',machine.manufacturer],['Model',machine.model],['Serial',machine.serial],['Capacity',machine.capacity==null||machine.capacity===''?null:machine.capacity+' t/h'],['Motor rating',machine.ratedKw==null||machine.ratedKw===''?null:machine.ratedKw+' kW'],['Notes',machine.notes]].filter(([,v])=>v!=null&&v!=='').map(([label,v])=><DetailRow key={label} label={label} v={v}/>)}</div></section>}
    <section class="dash-section">
      <SectionHeading title="Machine reports" sub="Today’s operating summary" icon={LayoutGrid}/>
      <div class="dash-report-summaries">
        <Metric label="Runtime" v={value(machine.runtime)} icon={Clock3}/>
        <Metric label="Downtime" v={value(machine.downtime)} icon={Clock3}/>
        <Metric label="Production" v={production} icon={TrendingUp}/>
      </div>
    </section>
    <Alerts openMachine={openMachine} machineId={machine.id}/>
  </>;
}
function MachineCameraPage({plant,machine,onBack}) {
  return <>
    <Back onClick={onBack}>{machine.name} / Details</Back>
    <section class="dash-section dash-machine-camera-page" aria-label={machine.name+' camera'}>
      <div class="dash-machine-camera-heading">
        <img src={plant.image} alt={plant.client+' logo'}/>
        <div><span class="dash-eyebrow">{plant.client} · {plant.name}</span>
          <h1>{machine.name}</h1>
          <p>Machine camera</p>
        </div>
      </div>
      <div class="dash-machine-camera-identity">
        <span><Camera size={15}/> {machine.cameraId || machine.id}</span>
        <span>{plant.name} · {machine.name}</span>
      </div>
      <div class="dash-machine-camera-preview">
        <Camera size={34}/>
        <strong>{machine.name} — No camera signal</strong>
        <span>Offline</span>
      </div>
      <p class="dash-machine-camera-note">Only this machine's camera is shown. Demo preview only; live camera is not connected.</p>
    </section>
  </>;
}
export default function AdminDashboard({view='dashboard',onRootBack,fleet=data,modalOpen=false}) {
  const {plants,alerts}=fleet;
  const [selection,setSelection]=useState(emptyPlantSelection);
  const [districtFilter,setDistrictFilter]=useState('all');
  const [machineFilter,setMachineFilter]=useState('all');
  const [plantSearch,setPlantSearch]=useState('');
  const [mapInfoOpen,setMapInfoOpen]=useState(false);
  const [homePanel,setHomePanel]=useState('home');
  const [statusFilter,setStatusFilter]=useState(null);
  const {plant,machine,cameraVisible}=resolvePlantSelection(plants,selection);

  // Both entry points use the same directory and preserve its filters on Back.
  const openPlant=id=>{
    setStatusFilter(null);
    if (view==='dashboard') setHomePanel('plants');
    setSelection(selectPlant(plants,id));
  };
  const openMachine=(pid,mid)=>{
    setStatusFilter(null);
    if (view==='dashboard') setHomePanel('plants');
    setSelection(selectMachine(plants,pid,mid));
  };
  const backSelection=()=>setSelection(current=>backFromPlantSelection(current));
  const navigateHome=key=>{
    setSelection(emptyPlantSelection());
    setStatusFilter(null);
    setHomePanel(key);
  };
  const backToHome=()=>navigateHome('home');

  // System Back follows the same hierarchy as the in-app Back button.
  // Keep a single native listener, and remove it when leaving this module.
  const nativeBack=useRef(null);
  nativeBack.current=()=>{
    if(modalOpen)return;
    if (statusFilter) { setStatusFilter(null); return; }
    if (plant) { backSelection(); return; }
    if (mapInfoOpen) { setMapInfoOpen(false); return; }
    if (view==='dashboard' && homePanel!=='home') { backToHome(); return; }
    if (onRootBack) { onRootBack(); return; }
    if (view==='dashboard') NativeApp.exitApp();
  };
  useEffect(()=>{
    if (!Capacitor.isNativePlatform()) return;
    let disposed=false;
    let listener;
    NativeApp.addListener('backButton',()=>nativeBack.current?.()).then(handle=>{
      if (disposed) handle.remove();
      else listener=handle;
    }).catch(error=>console.warn('Admin Back handler unavailable',error));
    return ()=>{ disposed=true; listener?.remove(); };
  },[]);

  const directory=()=> <PlantsDirectory plants={plants} openPlant={openPlant}
    districtFilter={districtFilter} setDistrictFilter={setDistrictFilter}
    machineFilter={machineFilter} setMachineFilter={setMachineFilter}
    plantSearch={plantSearch} setPlantSearch={setPlantSearch}
    mapInfoOpen={mapInfoOpen} setMapInfoOpen={setMapInfoOpen}/>;
  const directoryVisible=view==='plants'||(view==='dashboard'&&homePanel==='plants');
  return <FleetContext.Provider value={fleet}><div class={'dash-root dash-v3 '+(directoryVisible?'dash-plant-directory':'')}>
    {plant && machine && cameraVisible ? <MachineCameraPage plant={plant} machine={machine} onBack={backSelection}/>
      : plant && machine ? <MachinePage plant={plant} machine={machine} onBack={backSelection} onOpenCamera={()=>setSelection(current=>openSelectedCamera(plants,current))} openMachine={openMachine}/>
      : plant ? <PlantPage plant={plant} onBack={backSelection} openMachine={openMachine} backLabel={view==='alerts'?'All alerts':'All plants'}/>
      : view==='plants' ? directory()
      : view==='alerts' ? <><div class="dash-directory-heading"><span>ALERT CENTER</span><h1>Latest alerts</h1></div><Alerts openMachine={openMachine} limit={alerts.length}/></>
      : homePanel==='plants' ? <><Back onClick={backToHome}>Dashboard</Back>{directory()}</>
      : homePanel==='running' ? <RunningMachines openMachine={openMachine} onBack={backToHome}/>
      : homePanel==='alerts' ? <><Back onClick={backToHome}>Dashboard</Back><Alerts openMachine={openMachine} limit={alerts.length}/></>
      : <Home plants={plants} openPlant={openPlant} onNavigate={navigateHome} onStatusClick={setStatusFilter}/>}
    {statusFilter && <StatusDialog state={statusFilter} onClose={()=>setStatusFilter(null)} openMachine={openMachine}/>}
  </div></FleetContext.Provider>;
}

