import test from 'node:test';
import assert from 'node:assert/strict';
import {temporaryDashboardData as data} from '../src/adminTemporaryData.js';
import {defaultReportFilters, updateReportFilters, makeAdminReportSnapshot, reportFilterOptions, machineTypeKey, machineUnitKey, demoReportDate, demoReportForRange, reportMachineProductionLabel, defaultReportPeriod, reportPeriodRange, plantDetailFilters, selectedReportOptionKeys, toggleReportOptionKeys} from '../src/adminReportFilters.js';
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

test('day, month and custom period resolve inclusive dates including leap years',()=>{
  const today='2026-12-22',p=defaultReportPeriod(today);
  assert.deepEqual(reportPeriodRange(p,today),{start:today,end:today});
  assert.deepEqual(reportPeriodRange({...p,mode:'day',day:'2026-12-02'},today),{start:'2026-12-02',end:'2026-12-02'});
  assert.deepEqual(reportPeriodRange({...p,mode:'month'},today),{start:'2026-12-01',end:today});
  assert.deepEqual(reportPeriodRange({...p,mode:'month',month:'2024-02'},today),{start:'2024-02-01',end:'2024-02-29'});
  assert.deepEqual(reportPeriodRange({...p,mode:'month',month:'2025-02'},today),{start:'2025-02-01',end:'2025-02-28'});
  assert.deepEqual(reportPeriodRange({...p,mode:'custom',start:'2026-11-15',end:today},today),{start:'2026-11-15',end:today});
});
test('period rejects invalid, inverted, blank and future dates',()=>{
  const today='2026-12-22',p=defaultReportPeriod(today);
  for(const change of [{day:'2026-02-30'},{day:''},{day:'2026-12-23'},{mode:'month',month:'2027-01'},{mode:'month',month:'2026-13'},{mode:'custom',start:today,end:'2026-12-01'},{mode:'custom',end:'2026-12-23'}]){
    assert.equal(reportPeriodRange({...p,...change},today),null);
  }
  assert.equal(demoReportForRange(data,{start:'',end:''},today).demoDate,null);
});
test('opening a plant report starts with all its machines; filters cannot cross its boundary',()=>{
  const f=plantDetailFilters('plant-001');
  const all=makeAdminReportSnapshot(data,f);
  assert.deepEqual(all.rows.map(row=>row.machineId),['p1-crusher','p1-feeder']);
  assert.deepEqual(reportFilterOptions(data,f).machines.map(m=>m.key),[machineUnitKey('plant-001','p1-crusher'),machineUnitKey('plant-001','p1-feeder')]);
  assert.equal(all.summary.alertCount,2);
  assert.equal(all.alerts.length,2);
  assert.equal(all.durations.runtime.value,'12:22:00');
  assert.equal(all.durations.downtime.value,'01:30:00');
  const detail=makeAdminReportSnapshot(data,plantDetailFilters('plant-001',machineUnitKey('plant-001','p1-crusher')));
  assert.equal(detail.summary.production,840);
  assert.equal(detail.durations.runtime.value,'06:24:00');
  assert.equal(detail.alerts.length,1);
  assert.equal(detail.alerts[0].id,'a01');
  assert.equal(makeAdminReportSnapshot(data,plantDetailFilters('plant-001',machineUnitKey('plant-002','p2-screen'))).rows.length,0);
  assert.equal(makeAdminReportSnapshot(data,plantDetailFilters('plant-001',machineTypeKey('Material transport'))).rows.length,0);
});
test('selected plant month report and PDF contain just the chosen machine and alerts',()=>{
  const today='2026-12-22';
  const period={...defaultReportPeriod(today),mode:'month'};
  const scoped={...demoReportForRange(data,reportPeriodRange(period,today),today),periodMode:period.mode};
  const s=makeAdminReportSnapshot(scoped,plantDetailFilters('plant-001',machineUnitKey('plant-001','p1-crusher')),data);
  assert.equal(s.start,'2026-12-01');
  assert.equal(s.end,today);
  const pdf=buildAdminReportPdf(s);
  assert.match(pdf,/Month-wise/);
  assert.match(pdf,/2026-12-01 to 2026-12-22/);
  assert.match(pdf,/Motor load above expected range/);
  assert.match(pdf,/Combined machine runtime: 06:24:00/);
  for(const term of ['Vibrating Feeder 01','Feeder throughput adjustment','Cone crusher stopped','NESANS'])assert.ok(!pdf.includes(term),term);
});
test('past-month plant report retains plant scope but fabricates no historical metrics or alerts',()=>{
  const today='2026-12-22';
  const period={...defaultReportPeriod(today),mode:'month',month:'2026-11'};
  const scoped=demoReportForRange(data,reportPeriodRange(period,today),today);
  const s=makeAdminReportSnapshot(scoped,plantDetailFilters('plant-001'),data);
  assert.match(s.scope,/Kannan Blue Metals/);
  assert.deepEqual(s.rows,[]);
  assert.deepEqual(s.alerts,[]);
  assert.equal(s.summary.production,null);
  assert.equal(s.durations.runtime.value,'—');
  assert.equal(scoped.demoDate,null);
});

test('multi-plant selection filters and exports only the selected plants',()=>{
  const f=updateReportFilters(initial(),'plant',['plant-001','plant-003'],data);
  const s=makeAdminReportSnapshot(data,f);
  assert.deepEqual(s.groups.map(g=>g.id),['plant-001','plant-003']);
  assert.equal(s.summary.machineCount,4);
  assert.equal(s.summary.production,1050);
  assert.equal(s.alerts.length,4);
  const pdf=buildAdminReportPdf(s);
  assert.match(pdf,/Kannan Blue Metals/);
  assert.match(pdf,/PITHAL Machines/);
  assert.ok(!pdf.includes('NESANS')&&!pdf.includes('RMX'));
});
test('multi-machine selection combines units and types without duplicate rows or alerts',()=>{
  const a=machineUnitKey('plant-001','p1-crusher'),b=machineUnitKey('plant-004','p4-screen');
  const f={...initial(),mode:'machine',machine:[a,b,a,machineTypeKey('Primary crusher')]};
  const s=makeAdminReportSnapshot(data,f);
  assert.deepEqual(s.rows.map(r=>r.machineId),['p1-crusher','p4-screen']);
  assert.equal(s.summary.production,1300);
  assert.equal(s.alerts.length,2);
  const pdf=buildAdminReportPdf(s);
  assert.match(pdf,/Jaw Crusher 01/);
  assert.match(pdf,/Vibrating Screen 02/);
  assert.ok(!pdf.includes('Cone Crusher 01')&&!pdf.includes('Feeder throughput adjustment'));
});
test('checkbox toggle supports select all, clear, and type groups with unique units',()=>{
  const choices=reportFilterOptions(data,{...initial(),mode:'machine'}).machines;
  const material=choices.filter(m=>m.typeKey===machineTypeKey('Material transport')).map(m=>m.key);
  assert.equal(selectedReportOptionKeys(choices,'all').length,8);
  assert.deepEqual(selectedReportOptionKeys(choices,[]),[]);
  const picked=toggleReportOptionKeys(choices,[],material,true);
  assert.deepEqual(picked,material);
  assert.deepEqual(toggleReportOptionKeys(choices,picked,[material[0]],false),[material[1]]);
  assert.deepEqual(toggleReportOptionKeys(choices,picked,material,false),[]);
  assert.deepEqual(toggleReportOptionKeys(choices,[],['not-a-machine'],true),[]);
  assert.equal(toggleReportOptionKeys(choices,'all',[material[0]],false).length,7);
});
test('custom multi-plant to machine scope is an intersection and prunes incompatible children',()=>{
  const a=machineUnitKey('plant-001','p1-crusher'),b=machineUnitKey('plant-002','p2-screen'),c=machineUnitKey('plant-003','p3-washer');
  let f={...initial(),mode:'custom',plant:['plant-001','plant-002'],machine:[a,b,c]};
  assert.deepEqual(makeAdminReportSnapshot(data,f).rows.map(r=>r.machineId),['p1-crusher','p2-screen']);
  f=updateReportFilters(f,'plant',['plant-002','plant-004'],data);
  assert.deepEqual(f.machine,[b]);
  assert.deepEqual(makeAdminReportSnapshot(data,f).rows.map(r=>r.machineId),['p2-screen']);
  f=updateReportFilters(f,'plant',['plant-004'],data);
  assert.deepEqual(f.machine,[]);
  assert.equal(makeAdminReportSnapshot(data,f).rows.length,0);
});
test('custom machine-to-plant multi-select retains compatible plants and clears empty selection',()=>{
  const a=machineUnitKey('plant-001','p1-crusher'),b=machineUnitKey('plant-002','p2-screen');
  let f={...initial(),mode:'custom',order:'machine-first',machine:[a,b],plant:['plant-001','plant-002']};
  assert.equal(makeAdminReportSnapshot(data,f).rows.length,2);
  f=updateReportFilters(f,'machine',[b],data);
  assert.deepEqual(f.plant,['plant-002']);
  f=updateReportFilters(f,'machine',[],data);
  assert.deepEqual(f.plant,[]);
  assert.equal(makeAdminReportSnapshot(data,f).rows.length,0);
});
test('plant detail multi-machine filter never crosses plant boundary',()=>{
  const a=machineUnitKey('plant-001','p1-crusher'),b=machineUnitKey('plant-001','p1-feeder'),c=machineUnitKey('plant-002','p2-screen');
  const s=makeAdminReportSnapshot(data,plantDetailFilters('plant-001',[a,b,c]));
  assert.deepEqual(s.rows.map(r=>r.machineId),['p1-crusher','p1-feeder']);
  assert.equal(s.summary.alertCount,2);
});
test('clearing all checkboxes never exports all plants or machines',()=>{
  for(const f of [{...initial(),plant:[]},{...initial(),mode:'machine',machine:[]},{...initial(),mode:'custom',plant:[],machine:'all'},{...initial(),mode:'custom',plant:'all',machine:[]}]){
    const s=makeAdminReportSnapshot(data,f);
    assert.equal(s.rows.length,0);
    assert.equal(s.alerts.length,0);
    assert.equal(s.summary.production,null);
  }
});
