import test from 'node:test';
import assert from 'node:assert/strict';
import {temporaryDashboardData as base} from '../src/adminTemporaryData.js';
import {newDemoPlant, newDemoUser, mergeDemoFleet, readDemoRecords, saveDemoRecords, DEMO_PLANTS_KEY, DEMO_USERS_KEY} from '../src/adminDemoRecords.js';
import {filterAdminPlants, selectPlant, resolvePlantSelection} from '../src/adminPlantNavigation.js';
import {defaultReportFilters, reportFilterOptions, makeAdminReportSnapshot} from '../src/adminReportFilters.js';

const details = {name:' Plant 5 ',client:' New Client ',district:' Salem ',location:'North site'};
const id='local-plant-test';
const plant=()=>newDemoPlant(details,base.plants,id);
const user = extra=>({username:'employee01',password:'temporary-test-password',role:'operator',plant_id:id,...extra});
const storage=()=>{
  const map=new Map();
  return {getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,value)};
};
test('new plant is validated and contains no invented machine readings',()=>{
  const p=plant();
  assert.equal(p.name,'Plant 5');
  assert.equal(p.client,'New Client');
  assert.equal(p.district,'Salem');
  assert.equal(p.location,'North site');
  assert.equal(p.localOnly,true);
  assert.deepEqual(p.machines,[]);
  assert.throws(()=>newDemoPlant({...details,district:' '},base.plants,id),/District is required/);
  assert.throws(()=>newDemoPlant({...details,name:'plant 1',client:'kannan blue metals'},base.plants,id),/already exists/);
  assert.throws(()=>newDemoPlant(details,base.plants,base.plants[0].id),/ID already exists/);
});
test('saved plant persists and is included in directory and user assignment without changing seed data',()=>{
  const disk=storage();
  saveDemoRecords(disk,DEMO_PLANTS_KEY,[plant()]);
  const fleet=mergeDemoFleet(base,readDemoRecords(disk,DEMO_PLANTS_KEY));
  assert.equal(base.plants.length,4);
  assert.equal(fleet.plants.length,5);
  assert.equal(filterAdminPlants(fleet.plants,{district:'Salem',search:'New Client'}).length,1);
  assert.equal(resolvePlantSelection(fleet.plants,selectPlant(fleet.plants,id)).plant.name,'Plant 5');
  const entry=newDemoUser(user(),[],fleet.plants);
  saveDemoRecords(disk,DEMO_USERS_KEY,[entry]);
  assert.equal(readDemoRecords(disk,DEMO_USERS_KEY)[0].plant_id,id);
  assert.ok(!disk.getItem(DEMO_USERS_KEY).includes('password'));
});
test('new plant is selectable in reports but never creates fake rows or alters existing totals',()=>{
  const fleet=mergeDemoFleet(base,[plant()]);
  const filters=defaultReportFilters();
  assert.ok(reportFilterOptions(fleet,filters).plants.some(p=>p.key===id));
  assert.equal(makeAdminReportSnapshot(fleet,filters).summary.production,2720);
  const selected=makeAdminReportSnapshot(fleet,{...filters,plant:[id]});
  assert.equal(selected.rows.length,0);
  assert.equal(selected.summary.production,null);
  assert.equal(selected.alerts.length,0);
  assert.equal(reportFilterOptions(fleet,{...filters,mode:'custom',order:'plant-first',plant:[id]}).machines.length,0);
});
test('demo user rejects duplicate case variants, invalid role, password and nonexistent plant',()=>{
  const fleet=mergeDemoFleet(base,[plant()]);
  const entry=newDemoUser(user(),[],fleet.plants);
  assert.throws(()=>newDemoUser(user({username:'EMPLOYEE01'}),[entry],fleet.plants),/already exists/);
  assert.throws(()=>newDemoUser(user({username:'Demo'}),[],fleet.plants),/already exists/);
  assert.throws(()=>newDemoUser(user({role:'superuser'}),[],fleet.plants),/role/);
  assert.throws(()=>newDemoUser(user({password:'short'}),[],fleet.plants),/Password/);
  assert.throws(()=>newDemoUser(user({plant_id:'missing'}),[],fleet.plants),/existing plant/);
  assert.ok(!Object.hasOwn(entry,'password'));
});
test('local storage failures do not silently report a successful save',()=>{
  assert.throws(()=>saveDemoRecords({setItem:()=>{throw Error('Storage full');}},DEMO_PLANTS_KEY,[]),/Storage full/);
  assert.throws(()=>readDemoRecords({getItem:()=>'{bad'},DEMO_PLANTS_KEY));
});
test('local metadata cannot replace seed plants or introduce telemetry',()=>{
  const fleet=mergeDemoFleet(base,[{...plant(),id:base.plants[0].id}, {...plant(),machines:[{id:'fake',state:'RUNNING',production:9000}]},plant()]);
  assert.equal(fleet.plants.length,5);
  assert.equal(fleet.plants[0],base.plants[0]);
  assert.deepEqual(fleet.plants[4].machines,[]);
});
