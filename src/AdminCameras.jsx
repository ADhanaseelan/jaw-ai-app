import { useState } from 'preact/hooks';
import { Camera, ChevronDown, Factory, VideoOff, ShieldCheck, MonitorPlay } from 'lucide-preact';
import { temporaryDashboardData as data } from './adminTemporaryData';
import './admin-camera.css';

// Camera page is intentionally offline-only in admin-demo mode.
export default function AdminCameras() {
  const [selected,setSelected] = useState('all');
  const plants = data.plants.filter(p => selected==='all'||p.id===selected);
  const count = plants.reduce((sum,p)=>sum+p.machines.length,0);
  return <div class="cam-root">
    <div class="cam-heading"><span>CAMERA CENTER</span><h1>Plant cameras</h1><p>Company-wide camera availability by facility and machine</p></div>
    <div class="cam-stats">
      <div><Camera size={19}/><span>Total cameras</span><strong>{count}</strong></div>
      <div><VideoOff size={19}/><span>Offline</span><strong>{count}</strong></div>
    </div>
    <label class="cam-filter">
      <span>Filter by plant</span>
      <span class="cam-select-wrap"><Factory size={17}/><select value={selected} onChange={e=>setSelected(e.currentTarget.value)}>
        <option value="all">All plants</option>
        {data.plants.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
      </select><ChevronDown size={16}/></span>
    </label>
    <div class="cam-groups">{plants.map(p=><section class="cam-group" key={p.id}>
      <div class="cam-group-top"><img src={p.image} alt={p.name+' temporary site illustration'}/><div><h2>{p.name}</h2><p>{p.location}</p><span>{p.machines.length} camera locations</span></div></div>
      <div class="cam-grid">{p.machines.map(m=><article class="cam-tile" key={m.id}>
        <div class="cam-screen"><div class="cam-screen-grid"/><VideoOff size={29}/><b>No camera signal</b><small>Demo stream unavailable</small></div>
        <div class="cam-tile-foot"><span><b>{m.name}</b><small>{m.type}</small></span><span class="cam-offline-dot">Offline</span></div>
      </article>)}</div>
    </section>)}</div>
    <div class="cam-notice"><ShieldCheck size={18}/><span>Offline UI preview only. No AWS camera relay or factory video is connected to this Admin Demo.</span></div>
  </div>;
}
