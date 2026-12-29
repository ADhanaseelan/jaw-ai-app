import test from 'node:test';
import assert from 'node:assert/strict';
import {isFleet,scopeFleet,mapFleet,oneDay,combineDays} from '../src/plantFleetAdapter.js';
const fixture={plants:[
  {id:'P1',name:'Plant 1',machines:[{id:'M1',name:'Crusher',state:'STOPPED',online:true,lastSeen:'2026-12-29T04:30:00Z',runtime:'01:02:03',downtime:'00:10:00',production:null,hasReadings:true}]},
  {id:'P2',name:'Plant 2',machines:[{id:'M2',name:'Other',state:'RUNNING',online:true,production:100,hasReadings:true}]}],
  alerts:[{id:'a',plantId:'P1',machineId:'M1',severity:'warning',text:'Alert'},{id:'b',plantId:'P2',machineId:'M2',severity:'critical',text:'Other plant'}]};
test('only server-authorized plant is used locally',()=>{
  assert.equal(isFleet(fixture),true);
  const scoped=scopeFleet(fixture,'operator','P1');
  assert.deepEqual(scoped.plants.map(p=>p.id),['P1']);
  assert.deepEqual(scoped.alerts.map(a=>a.id),['a']);
  assert.throws(()=>scopeFleet(fixture,'operator',null),/assigned plant/);
});
test('live snapshot preserves unavailable production and alerts',()=>{
  const mapped=mapFleet(scopeFleet(fixture,'operator','P1'),'P1/M1');
  assert.equal(mapped.live.tonnes,null);
  assert.equal(mapped.live.runtime,'01:02:03');
  assert.equal(mapped.alerts.length,1);
  assert.equal(mapped.live.running,false);
});
test('daily report never invents production',()=>{
  const first=oneDay(scopeFleet(fixture,'operator','P1'),'P1/M1','2026-12-29');
  const sum=combineDays([first]);
  assert.equal(sum.totals.tonnes,null);
  assert.equal(sum.totals.run,1+2/60+3/3600);
});
