// Offline-only admin workspace. All approval, edit and deletion operations
// replace one local JSON document atomically; no real gateway or account changes.
import {DEMO_PLANTS_KEY,DEMO_USERS_KEY,readDemoRecords,newDemoPlant,newDemoUser} from './adminDemoRecords.js';
export const WORKSPACE_KEY='jawai-admin-demo-workspace-v2';
const norm=v=>String(v??'').trim().toLowerCase();
const val=(v,label,max=100,required=false)=>{
  const s=String(v??'').trim();
  if((required&&!s)||s.length>max||/[\x00-\x1f\x7f]/.test(s))throw Error('Enter a valid '+label+'.');
  return s;
};
const email=v=>{const s=val(v,'email',100);if(s&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s))throw Error('Enter a valid email.');return s;};
const phone=v=>{const s=val(v,'phone number',25);if(s&&!/^\+?[\d\s()-]{7,25}$/.test(s))throw Error('Enter a valid phone number.');return s;};
const num=(v,label,min,max)=>{if(v==null||v==='')return '';const n=Number(v);if(!Number.isFinite(n)||n<min||n>max)throw Error('Invalid '+label+'.');return n;};
const safeLogo=v=>typeof v==='string'&&(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v)&&v.length<=220000||/^\/admin-[\w-]+\.svg$/.test(v))?v:'/admin-aggregate.svg';
export const idFor=kind=>kind+'-'+(globalThis.crypto?.randomUUID?.()||Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join(''));
export const emptyWorkspace=()=>({plants:[],machines:[],removedPlants:[],removedMachines:[],users:[],requests:[],decisions:[],profile:{name:'Administrator',email:'',phone:''}});
export function loadWorkspace(storage){
  const raw=storage.getItem(WORKSPACE_KEY);
  if(raw){const state=JSON.parse(raw);if(!state||!['plants','machines','removedPlants','removedMachines','users','requests','decisions'].every(k=>Array.isArray(state[k])))throw Error('Saved workspace cannot be read.');return {...emptyWorkspace(),...state};}
  return {...emptyWorkspace(),plants:readDemoRecords(storage,DEMO_PLANTS_KEY).map(({machines,...p})=>p),users:readDemoRecords(storage,DEMO_USERS_KEY)};
}
export function saveWorkspace(storage,state){storage.setItem(WORKSPACE_KEY,JSON.stringify(state));}
const upsert=(rows,item)=>[...rows.filter(r=>r.id!==item.id),item];
const plantFields=(values,existing,id)=>{
  const p=newDemoPlant(values,existing.filter(r=>r.id!==id),id);
  const latitude=num(values.latitude,'latitude',-90,90),longitude=num(values.longitude,'longitude',-180,180);
  if((latitude==='')!==(longitude===''))throw Error('Enter both latitude and longitude.');
  const code=val(values.code,'plant code',40);
  if(code&&existing.some(r=>r.id!==id&&norm(r.code)===norm(code)))throw Error('Plant code already exists.');
  const {machines,localOnly,...fields}=p;
  return {...fields,code,image:safeLogo(values.image),state:val(values.state,'state',64),postalCode:val(values.postalCode,'postal code',12),
    address:val(values.address,'site address',240),contact:val(values.contact,'site contact',80),phone:phone(values.phone),email:email(values.email),
    capacity:num(values.capacity,'capacity',0,1000000),latitude,longitude};
};
const machineFields=(values,plant,id)=>{
  const name=val(values.name,'machine name',64,true),type=val(values.type,'machine type',64,true),code=val(values.code,'machine code',40);
  if(plant.machines.some(m=>m.id!==id&&(norm(m.name)===norm(name)||(code&&norm(m.code)===norm(code)))))throw Error('Machine name or code already exists in this plant.');
  return {id,plantId:plant.id,name,type,code,manufacturer:val(values.manufacturer,'manufacturer',80),model:val(values.model,'model',60),serial:val(values.serial,'serial number',80),
    capacity:num(values.capacity,'capacity',0,1000000),ratedKw:num(values.ratedKw,'motor rating',0,10000),cameraId:val(values.cameraId,'camera ID',80),notes:val(values.notes,'notes',240)};
};
export function workspaceFleet(base,state){
  const seed=new Map(base.plants.map(p=>[p.id,p]));
  const overrides=new Map(state.plants.map(p=>[p.id,p]));
  const ids=[...new Set([...seed.keys(),...overrides.keys()])].filter(id=>!state.removedPlants.includes(id));
  const plants=ids.map(id=>{
    const source=seed.get(id),patch=overrides.get(id);
    const sm=new Map((source?.machines||[]).map(m=>[m.id,m]));
    const local=new Map(state.machines.filter(m=>m.plantId===id).map(m=>[m.id,m]));
    const machines=[...new Set([...sm.keys(),...local.keys()])].filter(mid=>!state.removedMachines.includes(mid)).map(mid=>{
      const original=sm.get(mid),edit=local.get(mid);
      // Whitelist metadata fields in stored edits, retain seed telemetry only.
      const meta=edit?Object.fromEntries(['name','type','code','manufacturer','model','serial','capacity','ratedKw','cameraId','notes'].map(k=>[k,edit[k]])):{};
      return {...(original||{id:mid,state:'UNKNOWN',production:null,runtime:null,downtime:null,mode:null,hz:null,targetHz:null,amps:null,feeder:null,aiConfidence:null,camera:'Not configured',localOnly:true}),...meta,id:mid};
    });
    const metadata=patch?Object.fromEntries(['name','client','district','location','tag','code','state','postalCode','address','contact','phone','email','capacity','latitude','longitude'].map(k=>[k,patch[k]])):{};
    return {...source,...metadata,id,image:safeLogo(patch?.image||source?.image),localOnly:!source,machines};
  });
  const alerts=base.alerts.filter(a=>plants.some(p=>p.id===a.plantId&&p.machines.some(m=>m.id===a.machineId)));
  return {...base,plants,alerts,users:state.users};
}
export function submitRequest(base,state,kind,values,id=idFor('request')){
  const fleet=workspaceFleet(base,state);
  const pending=state.requests.filter(r=>r.kind===kind);
  let data;
  if(kind==='plant')data=plantFields(values,[...fleet.plants,...pending.map(r=>r.data)],idFor('plant'));
  else if(kind==='user'){
    data=newDemoUser(values,[...state.users,...pending.map(r=>r.data)],fleet.plants);
    data={...data,name:val(values.name,'full name',80),email:email(values.email),phone:phone(values.phone)};
  }else throw Error('Unknown approval type.');
  return {...state,requests:[...state.requests,{id,kind,data,createdAt:new Date().toISOString()}]};
}
export function decideRequest(base,state,id,accept,actor='Administrator'){
  const request=state.requests.find(r=>r.id===id);
  if(!request)throw Error('This request is no longer pending.');
  let next={...state};
  if(accept){
    const fleet=workspaceFleet(base,state);
    if(request.kind==='plant'){
      const record=plantFields(request.data,fleet.plants,request.data.id);
      next.plants=upsert(state.plants,record);
    }else{
      if(!fleet.plants.some(p=>p.id===request.data.plant_id))throw Error('Assigned plant no longer exists. Deny this request and recreate it.');
      if(state.users.some(u=>norm(u.username)===norm(request.data.username)))throw Error('Username already exists.');
      next.users=[...state.users,request.data];
    }
  }
  return {...next,requests:state.requests.filter(r=>r.id!==id),decisions:[{id,kind:request.kind,label:request.data.name||request.data.username,status:accept?'Approved':'Rejected',actor:val(actor,'reviewer',80,true),at:new Date().toISOString()},...state.decisions].slice(0,100)};
}
export function savePlant(base,state,id,values){
  const fleet=workspaceFleet(base,state);if(!fleet.plants.some(p=>p.id===id))throw Error('Plant no longer exists.');
  const otherPending=state.requests.filter(r=>r.kind==='plant').map(r=>r.data);
  return {...state,plants:upsert(state.plants,plantFields(values,[...fleet.plants,...otherPending],id))};
}
export function saveMachine(base,state,values,id=idFor('machine')){
  const fleet=workspaceFleet(base,state),plant=fleet.plants.find(p=>p.id===values.plantId);
  if(!plant)throw Error('Choose an approved plant.');
  const existing=fleet.plants.find(p=>p.machines.some(m=>m.id===id));
  if(existing&&existing.id!==plant.id)throw Error('Machine plant cannot be changed.');
  return {...state,machines:upsert(state.machines,machineFields(values,plant,id))};
}
export function deleteRecord(base,state,kind,id,plantId){
  const fleet=workspaceFleet(base,state);
  if(kind==='plant'){
    if(!fleet.plants.some(p=>p.id===id))throw Error('Plant no longer exists.');
    if(state.users.some(u=>u.plant_id===id&&u.active!==false)||state.requests.some(r=>r.kind==='user'&&r.data.plant_id===id))throw Error('Disable assigned users and resolve pending user requests before deleting this plant.');
    return {...state,users:state.users.map(u=>u.plant_id===id?{...u,active:false,plant_id:null}:u),plants:state.plants.filter(p=>p.id!==id),machines:state.machines.filter(m=>m.plantId!==id),removedPlants:[...new Set([...state.removedPlants,id])]};
  }
  if(!fleet.plants.find(p=>p.id===plantId)?.machines.some(m=>m.id===id))throw Error('Machine no longer exists.');
  return {...state,machines:state.machines.filter(m=>m.id!==id),removedMachines:[...new Set([...state.removedMachines,id])]};
}
export function saveProfile(state,values){return {...state,profile:{name:val(values.name,'name',80,true),email:email(values.email),phone:phone(values.phone)}};}

// Only the offline demonstration user registry is mutable here. Live account
// removal must be implemented by a separately authorized backend endpoint.
export function permanentlyDeleteDemoUser(state,username){
  const entry=state.users.find(u=>u.username===username);
  if(!entry)throw Error('Only locally created demo users can be deleted.');
  if(state.requests.some(r=>r.kind==='user'&&r.data.username===username))throw Error('Resolve this user\'s pending request first.');
  return {...state,users:state.users.filter(u=>u.username!==username)};
}
