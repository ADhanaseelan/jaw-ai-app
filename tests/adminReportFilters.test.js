import test from 'node:test';
import assert from 'node:assert/strict';
import {temporaryDashboardData as data} from '../src/adminTemporaryData.js';
import {defaultReportFilters, updateReportFilters, makeAdminReportSnapshot, reportFilterOptions, machineTypeKey, machineUnitKey, demoReportDate, demoReportForRange, reportMachineProductionLabel} from '../src/adminReportFilters.js';
import {buildAdminReportPdf,adminReportFilename} from '../src/adminReportPdf.js';

const select=(filters,...entries)=>entries.reduce((state,[field,value])=>updateReportFilters(state,field,value),filters);
const initial=defaultReportFilters;

test('all plants report includes all eight machines and sums known production only',()=>{
  const s=makeAdminReportSnapshot(data,initial());
  assert.deepEqual(s.summary,{plantCount:4,machineCount:8,running:5,production:2720,knownProductionCount:5,alertCount:8});
  assert.equal(s.groups.length,4);
  assert.equal(s.plantGrouped,true);
});
test('plant-wise filters machine rows, plant groups and scoped alerts',()=>{
  const s=makeAdminReportSnapshot(data,select(initial(),['plant','plant-001']));
  assert.deepEqual(s.rows.map(r=>r.machineId),['p1-crusher','p1-feeder']);
  assert.deepEqual(s.summary,{plantCount:1,machineCount:2,running:2,production:840,knownProductionCount:1,alertCount:2});
  assert.match(s.scope,/Kannan Blue Metals/);
});
test('machine-wise supports a type shared across plants and preserves absent production',()=>{
  const f=select(initial(),['mode','machine'],['machine',machineTypeKey('Material transport')]);
  const s=makeAdminReportSnapshot(data,f);
  assert.deepEqual(s.rows.map(r=>r.machineId),['p3-conveyor','p4-conveyor']);
  assert.deepEqual(s.summary,{plantCount:2,machineCount:2,running:1,production:null,knownProductionCount:0,alertCount:1});
  assert.equal(s.plantGrouped,false);
});
test('custom plant to machine limits choices to chosen plant and resets dependent selection',()=>{
  const f=select(initial(),['mode','custom'],['plant','plant-002']);
  assert.deepEqual(reportFilterOptions(data,f).machines.map(o=>o.key),[machineUnitKey('plant-002','p2-crusher'),machineUnitKey('plant-002','p2-screen')]);
  const chosen=select(f,['machine',machineUnitKey('plant-002','p2-screen')]);
  const s=makeAdminReportSnapshot(data,chosen);
  assert.deepEqual(s.rows.map(r=>r.machineId),['p2-screen']);
  assert.deepEqual(s.summary,{plantCount:1,machineCount:1,running:1,production:590,knownProductionCount:1,alertCount:1});
  assert.equal(select(chosen,['plant','plant-003']).machine,'all');
});
test('custom machine to plant limits plant choices then resets on machine change',()=>{
  const f=select(initial(),['mode','custom'],['order','machine-first'],['machine',machineTypeKey('Material transport')]);
  assert.deepEqual(reportFilterOptions(data,f).plants.map(o=>o.key),['plant-003','plant-004']);
  const chosen=select(f,['plant','plant-004']);
  const s=makeAdminReportSnapshot(data,chosen);
  assert.deepEqual(s.rows.map(r=>r.machineId),['p4-conveyor']);
  assert.equal(s.summary.alertCount,1);
  assert.equal(s.summary.production,null);
  assert.equal(select(chosen,['machine',machineTypeKey('Feeder')]).plant,'all');
});
test('invalid plant-machine pair is empty; reset restores all results',()=>{
  const f={mode:'custom',order:'plant-first',plant:'plant-001',machine:machineUnitKey('plant-002','p2-screen')};
  assert.equal(makeAdminReportSnapshot(data,f).summary.machineCount,0);
  assert.equal(makeAdminReportSnapshot(data,initial()).rows.length,8);
});
test('PDF contains only filtered records and valid object offsets',()=>{
  const f=select(initial(),['mode','custom'],['plant','plant-002'],['machine',machineUnitKey('plant-002','p2-screen')]);
  const snapshot=makeAdminReportSnapshot(data,f);
  const date=new Date('2026-12-19T08:00:00Z');
  const pdf=buildAdminReportPdf(snapshot,date);
  assert.ok(pdf.startsWith('%PDF-1.4\n'));
  assert.match(pdf,/Screening Unit 01/);
  assert.match(pdf,/NESANS/);
  assert.match(pdf,/590 t/);
  for(const name of ['Cone Crusher 01','Jaw Crusher 01','Kannan Blue Metals','PITHAL Machines','RMX'])assert.ok(!pdf.includes(name),name);
  assert.match(pdf,/OFFLINE DEMO REPORT - NOT FACTORY DATA/);
  const xref=Number(pdf.match(/startxref\n(\d+)/)[1]);
  assert.equal(pdf.slice(xref,xref+4),'xref');
  const lines=pdf.slice(xref).split('\n');
  const count=Number(lines[1].split(' ')[1]);
  for(let i=1;i<count;i++){
    const offset=Number(lines[2+i].slice(0,10));
    assert.ok(pdf.slice(offset).startsWith(i+' 0 obj\n'));
  }
  assert.match(adminReportFilename(snapshot,date),/^jaw-ai-demo-report-custom-plant-002-unit-plant-002-p2-screen-2026-12-19T08-00-00-000\.pdf$/);
});
test('PDF paginates additional rows',()=>{
  const snapshot=makeAdminReportSnapshot(data,initial());
  const pdf=buildAdminReportPdf({...snapshot,rows:Array.from({length:5},()=>snapshot.rows).flat()});
  assert.ok(Number(pdf.match(/\/Count (\d+)/)[1])>1);
  assert.ok(pdf.includes('Filtered machine details') && pdf.includes('continued'));
});

test('report date uses plant timezone and excludes unavailable historical data',()=>{
  const today=demoReportDate(new Date('2026-12-21T19:00:00Z'));
  assert.equal(today,'2026-12-22');
  for(const range of [{start:'2026-12-20',end:'2026-12-21'},{start:'2026-12-23',end:'2026-12-24'},{start:'2026-02-30',end:today},{start:'2026-12-23',end:today}]){
    const d=demoReportForRange(data,range,today);
    assert.equal(d.demoDate,null);
    assert.equal(makeAdminReportSnapshot(d,initial(),data).rows.length,0);
  }
  const d=demoReportForRange(data,{start:'2026-12-01',end:today},today);
  assert.equal(d.demoDate,today);
  assert.equal(makeAdminReportSnapshot(d,initial(),data).rows.length,8);
});
test('report card matches machine dashboard production and retains exact runtime',()=>{
  const row=makeAdminReportSnapshot(data,initial()).rows[0];
  assert.equal(reportMachineProductionLabel(row),'840 t/6H');
  assert.equal(row.runtime,'06:24');
  assert.equal(reportMachineProductionLabel(makeAdminReportSnapshot(data,initial()).rows[1]),'—');
});
test('export name changes for successive downloads within the same second',()=>{
  const s=makeAdminReportSnapshot(data,initial());
  assert.notEqual(adminReportFilename(s,new Date('2026-12-22T12:00:00.001Z')),adminReportFilename(s,new Date('2026-12-22T12:00:00.002Z')));
});
