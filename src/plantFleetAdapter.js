// AWS production fleet schema adapter. Scope must also be enforced by the backend.
const finite = n => typeof n==='number'&&Number.isFinite(n)?n:null;
const nonnegative = n => finite(n)!=null&&n>=0?n:null;
const text = v => typeof v==='string'&&v.trim()?v.trim():null;
export const isFleet = value => Boolean(value && Array.isArray(value.plants) && Array.isArray(value.alerts) &&
  value.plants.every(p=>p && typeof p.id==='string' && Array.isArray(p.machines)));
export function scopeFleet(value,role,plantId){
  if(!isFleet(value))throw Error('Invalid server plant snapshot.');
  if(role!=='admin'&&!plantId)throw Error('Account has no assigned plant. Contact an administrator.');
  const plants=role==='admin'?value.plants:value.plants.filter(p=>p.id===plantId);
  const ids=new Set(plants.map(p=>p.id));
  return {...value,plants,alerts:value.alerts.filter(alert=>ids.has(alert.plantId))};
}
export const choicesFor = value => (value?.plants||[]).flatMap(p=>p.machines.map(m=>({
  key:p.id+'/'+m.id,plantId:p.id,machineId:m.id,label:p.name+' · '+m.name
})));
const hours = v => {
  if(typeof v==='number')return nonnegative(v)==null?null:v/3600;
  if(typeof v!=='string')return null;
  const parts=v.split(':').map(Number);
  if(parts.length!==3||parts.some(n=>!Number.isFinite(n)||n<0))return null;
  return parts[0]+parts[1]/60+parts[2]/3600;
};
const hhmmss = h => {
  if(h==null)return null;
  const sec=Math.round(h*3600);
  return [Math.floor(sec/3600),Math.floor(sec%3600/60),sec%60].map(n=>String(n).padStart(2,'0')).join(':');
};
export function mapFleet(value,key){
  const options=choicesFor(value);
  const selected=options.find(x=>x.key===key)||options[0];
  if(!selected)return {options,selected:null,alerts:[],machine:null,live:null,
    status:{siteOnline:false,machineDataStale:true,error:'No machine registered in your assigned plant.'}};
  const p=value.plants.find(p=>p.id===selected.plantId);
  const m=p.machines.find(m=>m.id===selected.machineId);
  const state=['RUNNING','STOPPED','WARNING','OFFLINE','MAINTENANCE'].includes(String(m.state).toUpperCase())?
    String(m.state).toUpperCase():'UNKNOWN';
  const online=m.online===true;
  const updated=text(m.lastSeen);
  return {options,selected,machine:{plant:p.name,name:m.name},live:{
    crusherState:state,running:online&&['RUNNING','STOPPED'].includes(state)?state==='RUNNING':null,
    feeder:text(m.feeder),confidence:finite(m.aiConfidence),mode:text(m.mode),
    hz:finite(m.hz),hzTarget:finite(m.targetHz),manualHz:null,hzMin:null,hzMax:null,
    amps:finite(m.amps),ampsLimit:null,runtime:hhmmss(hours(m.runtime)),
    downtime:hhmmss(hours(m.downtime)),tonnes:nonnegative(m.production),target:null,tph:null,
    stops:null,availability:null,performance:null,quality:null,oee:null,
    since:'--:--',updated:updated?new Date(updated).toLocaleTimeString():'--:--'},
    alerts:value.alerts.filter(x=>x.plantId===selected.plantId&&x.machineId===selected.machineId).map(x=>[
      text(x.timestamp)||text(x.time)||'--',text(x.text)||'Machine alert',
      ['fault','critical','alarm'].includes(String(x.severity).toLowerCase())?'Alarm':
        String(x.severity).toLowerCase()==='warning'?'Warning':'Info',String(x.id||'')]),
    status:{cloudMode:false,simulated:false,siteOnline:online,machineDataStale:!online,
      sourceSyncedAt:updated,receivedSnapshot:true,alertsReady:true,
      machineReportedOnline:online,sourceConnectionReported:online,
      online:{plc:online,ai:online&&m.aiConfidence!=null,camera:false},
      connectionNotice:'',error:online?'':'Machine telemetry offline or stale. Last known totals only.'}
  };
}
export function oneDay(value,machineKey,day){
  const c=choicesFor(value).find(c=>c.key===machineKey)||choicesFor(value)[0];
  if(!c)throw Error('No machine assigned to this account.');
  const p=value.plants.find(p=>p.id===c.plantId),m=p.machines.find(m=>m.id===c.machineId);
  return {observed:m.hasReadings===true,row:{key:day,tonnes:nonnegative(m.production),
    run:hours(m.runtime),down:hours(m.downtime),target:null}};
}
export function combineDays(days){
  const known=days.filter(d=>d.observed);
  const total=k=>{const vals=known.map(d=>d.row[k]).filter(v=>v!=null);return vals.length?vals.reduce((a,b)=>a+b,0):null;};
  return {source:'plant_snapshots',row_kind:'daily',rows:days.map(d=>d.row),
    totals:{tonnes:total('tonnes'),run:total('run'),down:total('down')},reasons:[],
    coverage:{days:days.length,observed_days:known.length,metric_days:{
      tonnes:known.filter(d=>d.row.tonnes!=null).length,run:known.filter(d=>d.row.run!=null).length,
      down:known.filter(d=>d.row.down!=null).length}}};
}
