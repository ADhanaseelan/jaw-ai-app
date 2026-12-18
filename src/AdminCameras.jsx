import { useState } from 'preact/hooks';
import { Camera, ChevronDown, Factory, VideoOff, ShieldCheck, X } from 'lucide-preact';
import { temporaryDashboardData as data } from './adminTemporaryData';
import './admin-camera.css';

// Camera page is intentionally offline-only in admin-demo mode.
// Informational reference only: these are NOT live AI detections or feeder commands.
const AI_REFERENCE = [
  ['Normal feed','Keep speed','38 Hz','normal'],
  ['Low / no feed','Feeder speed up','+3 Hz','normal'],
  ['Jaw nearly full','Feeder slow down','−5 Hz','caution'],
  ['Big rock','Stop feeder, alert','0 Hz','danger'],
  ['Metal / tooth','Stop feeder, alarm','0 Hz','danger'],
  ['Jaw blocked','Stop feeder, call operator','0 Hz','danger'],
];
export default function AdminCameras() {
  const [selected,setSelected] = useState('all');
  const [openedCamera,setOpenedCamera] = useState(null);
  const plants = data.plants.filter(p => selected==='all'||p.id===selected);
  const count = plants.reduce((sum,p)=>sum+p.machines.length,0);
  return <div class="cam-root">
    <div class="cam-heading"><span>CAMERA CENTER</span><h1>Plant cameras</h1></div>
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
      <div class="cam-group-top"><img src={p.image} alt={p.name+' temporary site illustration'}/><div><h2>{p.name}</h2></div></div>
      <div class="cam-grid">{p.machines.map(m=><button type="button" class="cam-tile" key={m.id} onClick={()=>setOpenedCamera({plant:p.name,machine:m.name})} aria-label={'View AI behaviour reference for '+m.name}>
        <div class="cam-screen"><div class="cam-screen-grid"/><VideoOff size={29}/><b>No camera signal</b></div>
        <div class="cam-tile-foot"><span><b>{m.name}</b></span><span class="cam-offline-dot">Offline</span></div>
      </button>)}</div>
    </section>)}</div>
    {openedCamera && <div class="cam-modal-overlay" onClick={()=>setOpenedCamera(null)}>
      <section class="cam-modal" role="dialog" aria-modal="true" aria-labelledby="cam-modal-title" onClick={e=>e.stopPropagation()}>
        <div class="cam-modal-header">
          <div><span class="cam-modal-kicker">{openedCamera.plant} · {openedCamera.machine}</span><h2 id="cam-modal-title">AI behaviour (reference)</h2></div>
          <button class="cam-modal-close" type="button" onClick={()=>setOpenedCamera(null)} aria-label="Close camera information"><X size={21}/></button>
        </div>
        <p class="cam-modal-sub">Illustrative rules only — no live AI detection, camera connection or feeder control.</p>
        <div class="cam-modal-table-scroll">
          <table class="cam-modal-table"><thead><tr><th>Camera sees</th><th>Action</th><th>Feeder</th></tr></thead>
            <tbody>{AI_REFERENCE.map(([event,action,speed,tone])=><tr key={event}><th scope="row">{event}</th><td>{action}</td><td class={'cam-ref-'+tone}>{speed}</td></tr>)}</tbody>
          </table>
        </div>
      </section>
    </div>}
  </div>;
}
