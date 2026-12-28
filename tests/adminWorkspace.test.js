import test from 'node:test';
import assert from 'node:assert/strict';
import {temporaryDashboardData as base} from '../src/adminTemporaryData.js';
import {emptyWorkspace,loadWorkspace,saveWorkspace,workspaceFleet,submitRequest,decideRequest,savePlant,saveMachine,deleteRecord,saveProfile,permanentlyDeleteDemoUser,WORKSPACE_KEY} from '../src/adminWorkspace.js';
import {DEMO_PLANTS_KEY,DEMO_USERS_KEY} from '../src/adminDemoRecords.js';
import {makeAdminReportSnapshot,defaultReportFilters} from '../src/adminReportFilters.js';

const plant={name:'Plant 5',client:'New Metals',district:'Salem',state:'Tamil Nadu',code:'P5',image:'data:image/png;base64,AAAA',latitude:11,longitude:78,contact:'Site manager'};
const user={username:'newoperator',password:'test-only-password',role:'operator',plant_id:'plant-001'};
const disk=()=>{const m=new Map();return {getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,v)};};
test('plant requests remain hidden until accepted and preserve metadata/logo',()=>{
 let s=submitRequest(base,emptyWorkspace(),'plant',plant,'request-1');
 assert.equal(workspaceFleet(base,s).plants.length,4);
 assert.throws(()=>submitRequest(base,s,'plant',plant),/already exists/);
 s=decideRequest(base,s,'request-1',true);
 const p=workspaceFleet(base,s).plants.at(-1);
 assert.equal(p.name,plant.name);assert.equal(p.image,plant.image);assert.equal(p.latitude,11);assert.deepEqual(p.machines,[]);assert.equal(s.requests.length,0);
 assert.throws(()=>decideRequest(base,s,'request-1',true),/no longer pending/);
});
test('user requests store no password, deny excludes user, accept activates approved assignment',()=>{
 let s=submitRequest(base,emptyWorkspace(),'user',user,'request-1');
 assert.equal(s.users.length,0);assert.ok(!JSON.stringify(s).includes(user.password));assert.ok(!JSON.stringify(s).includes('"password"'));
 s=decideRequest(base,s,'request-1',false);assert.equal(s.users.length,0);assert.equal(s.decisions[0].status,'Denied');
 s=submitRequest(base,s,'user',user,'request-2');s=decideRequest(base,s,'request-2',true);assert.equal(s.users[0].username,user.username);
});
test('machine create is restricted to approved plant and remains unknown without telemetry',()=>{
 let s=submitRequest(base,emptyWorkspace(),'plant',plant,'req');
 const pid=s.requests[0].data.id;
 assert.throws(()=>saveMachine(base,s,{plantId:pid,name:'Crusher',type:'Jaw'}),/approved plant/);
 s=decideRequest(base,s,'req',true);s=saveMachine(base,s,{plantId:pid,name:'Crusher',type:'Jaw',capacity:200},'m5');
 const p=workspaceFleet(base,s).plants.at(-1);assert.equal(p.machines[0].state,'UNKNOWN');assert.equal(p.machines[0].production,null);
 const snapshot=makeAdminReportSnapshot(workspaceFleet(base,s),defaultReportFilters());assert.equal(snapshot.summary.production,2720);
 assert.throws(()=>saveMachine(base,s,{plantId:pid,name:'Crusher',type:'Jaw'},'m6'),/already exists/);
});
test('edit metadata preserves seed readings and delete scopes reports and alerts',()=>{
 let s=emptyWorkspace();s=savePlant(base,s,'plant-001',{...base.plants[0],name:'Renamed plant'});
 s=saveMachine(base,s,{...base.plants[0].machines[0],plantId:'plant-001',name:'Renamed crusher'},'p1-crusher');
 let fleet=workspaceFleet(base,s);assert.equal(fleet.plants[0].name,'Renamed plant');assert.equal(fleet.plants[0].machines[0].production,840);
 s=deleteRecord(base,s,'machine','p1-crusher','plant-001');fleet=workspaceFleet(base,s);assert.equal(fleet.alerts.some(a=>a.machineId==='p1-crusher'),false);
 assert.equal(makeAdminReportSnapshot(fleet,defaultReportFilters()).summary.production,1880);
 s=deleteRecord(base,s,'plant','plant-001');assert.equal(workspaceFleet(base,s).plants.length,3);
});
test('assigned or pending users block plant deletion until resolved',()=>{
 let s=submitRequest(base,emptyWorkspace(),'user',user,'req');
 assert.throws(()=>deleteRecord(base,s,'plant','plant-001'),/Disable assigned users/);
 s=decideRequest(base,s,'req',true);assert.throws(()=>deleteRecord(base,s,'plant','plant-001'),/Disable assigned users/);
 s={...s,users:s.users.map(u=>({...u,active:false}))};s=deleteRecord(base,s,'plant','plant-001');assert.equal(s.users[0].plant_id,null);
});
test('workspace migrates legacy local data and persists profile & pending approvals atomically',()=>{
 const storage=disk();storage.setItem(DEMO_PLANTS_KEY,JSON.stringify([{id:'legacy',name:'Legacy',client:'Old',district:'Salem',machines:[]}]));
 storage.setItem(DEMO_USERS_KEY,JSON.stringify([{username:'old',plant_id:'legacy',active:true}]));
 let s=loadWorkspace(storage);assert.equal(workspaceFleet(base,s).plants.length,5);
 s=saveProfile(s,{name:'Admin name',email:'admin@example.com',phone:'1234567890'});
 s=submitRequest(base,s,'plant',plant,'req');saveWorkspace(storage,s);
 assert.equal(loadWorkspace(storage).profile.name,'Admin name');assert.equal(loadWorkspace(storage).requests.length,1);
 assert.equal(loadWorkspace(storage).users[0].username,'old');
 assert.throws(()=>saveProfile(s,{name:'Admin',email:'not an email'}),/valid email/);
 storage.setItem(WORKSPACE_KEY,'{}');assert.throws(()=>loadWorkspace(storage),/cannot be read/);
});
test('plant coordinates require valid pair and machine metadata never injects telemetry',()=>{
 assert.throws(()=>submitRequest(base,emptyWorkspace(),'plant',{...plant,longitude:''}),/both latitude/);
 assert.throws(()=>submitRequest(base,emptyWorkspace(),'plant',{...plant,latitude:100}),/Invalid latitude/);
 const s=saveMachine(base,emptyWorkspace(),{plantId:'plant-001',name:'New',type:'Crusher',state:'RUNNING',production:200},'x');
 const m=workspaceFleet(base,s).plants[0].machines.at(-1);assert.equal(m.state,'UNKNOWN');assert.equal(m.production,null);
});

test('approval history records reviewer and persists decisions across loads',()=>{
  const storage=disk();let s=submitRequest(base,emptyWorkspace(),'plant',plant,'review-1');
  s=decideRequest(base,s,'review-1',false,'Master');saveWorkspace(storage,s);
  assert.equal(loadWorkspace(storage).decisions[0].actor,'Master');
  assert.equal(loadWorkspace(storage).decisions[0].status,'Rejected');
  assert.equal(loadWorkspace(storage).requests.length,0);
});
test('permanent delete affects only locally created demo users',()=>{
  let s=submitRequest(base,emptyWorkspace(),'user',user,'review-user');
  s=decideRequest(base,s,'review-user',true,'Master');
  assert.equal(s.users.length,1);
  s=permanentlyDeleteDemoUser(s,'newoperator');
  assert.equal(s.users.length,0);
  assert.throws(()=>permanentlyDeleteDemoUser(s,'Master'),/Only locally created/);
  assert.equal(s.decisions[0].actor,'Master');
});
