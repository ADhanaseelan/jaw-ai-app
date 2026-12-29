import test from 'node:test';
import assert from 'node:assert/strict';
import { createAlertTracker } from '../src/alertEvents.js';
import { snapshotReport, reportFilename, reportSheets } from '../src/reportExportData.js';
import { makePdf } from '../src/reportPdf.js';
import { makeXlsx } from '../src/reportXlsx.js';

test('initial alert history is silent; fresh unique alarm/warning rows detected once', () => {
  const track=createAlertTracker();
  const old=['2026-12-19T18:28:52Z','No raw material','Warning',1];
  const alarm=['2026-12-20T10:00:00Z','Crusher alarm','Alarm',2];
  const info=['2026-12-20T10:01:00Z','Info','Info',3];
  assert.deepEqual(track([old],false),[]);
  assert.deepEqual(track([old],true),[]);
  assert.deepEqual(track([alarm,old,info],false),[]);
  assert.deepEqual(track([alarm,old,info],true),[alarm]);
  assert.deepEqual(track([old,alarm],true),[]);
  assert.deepEqual(track([['2026-12-20T11:00:00Z','Second alarm','Alarm',2],alarm],true).length,1);
  assert.deepEqual(createAlertTracker()([alarm],true),[]);
});

const base = () => ({
  mode:'Day',title:'20 Dec 2026',days:['2026-12-20'],column:'Time',
  totals:{tonnes:50,run:1.5,down:.25}, reasons:[['No feed',100]],
  rows:[{key:'10:00',label:'10:00',tonnes:20,target:30,down:.1},{key:'11:00',label:'11:00',tonnes:30,target:30,down:.15}]
});
function snapshot(report=base(),alerts=[]) {return snapshotReport(report,report.rows,{plant:'Plant 1',name:'Jaw Crusher 01'},alerts,'Legacy history - unverified');}

test('snapshot captures chosen range, data and alert timestamps without later overwrite', () => {
  const rep=base(), events=[['2026-12-19T18:28:52Z','Previous day','Warning'],['2026-12-19T19:00:00Z','After midnight IST','Alarm'],['2026-12-20T10:00:00Z','Selected day','Warning'],['13:15','Undated','Alarm']];
  const s=snapshot(rep,events);
  rep.rows[0].tonnes=999;rep.totals.tonnes=999;rep.reasons[0][1]=0;events[1][1]='Changed';
  assert.equal(s.rows[0].tonnes,20);
  assert.equal(s.totals.tonnes,50);
  assert.equal(s.reasons[0][1],100);
  assert.deepEqual(s.alerts.map(a=>a[1]),['After midnight IST','Selected day']);
  assert.equal(reportSheets(s)[1].rows[1][1],20);
});

test('each format exports a unique date-range filename and an empty report does not claim zero', () => {
  const s=snapshot(), t=new Date('2026-12-20T11:00:00.000Z');
  assert.notEqual(reportFilename(s,'pdf',t,'a'),reportFilename(s,'pdf',t,'b'));
  assert.match(reportFilename(s,'excel',t,'a'),/2026-12-20.*\.xlsx$/);
  assert.throws(()=>reportFilename(s,'bad',t,'a'));
  const empty=snapshot({...base(),rows:[],totals:{tonnes:0,run:0,down:0}});
  assert.equal(reportSheets(empty)[0].rows.find(r=>r[0]==='Production (t)')[1],null);
  assert.match(makePdf(empty),/No records for this period/);
});

test('PDF includes both trends and paginates long rows with valid xref offsets', () => {
  const rep=base();rep.rows=Array.from({length:350},(_,i)=>({key:'2026-12-'+String(i+1),label:String(i+1),tonnes:i,target:120,down:.5}));
  const s=snapshot(rep,[['2026-12-20T10:00:00Z','A very long warning '.repeat(30),'Warning']]);
  const pdf=makePdf(s);
  assert.match(pdf,/Production trend/);assert.match(pdf,/Downtime trend/);assert.ok(pdf.includes('Production records \\(continued\\)'));
  const xref=Number(pdf.match(/startxref\n(\d+)/)[1]);assert.equal(pdf.slice(xref,xref+4),'xref');
  const offsets=pdf.slice(xref).split('\n').filter(l=>/^\d{10} 00000 n/.test(l));
  offsets.forEach((line,i)=>assert.ok(pdf.startsWith((i+1)+' 0 obj',Number(line.slice(0,10)))));
  assert.match(pdf,/Legacy history - unverified/);
});

test('XLSX contains separate numeric report sheets and uses inline strings instead of formulas', () => {
  const s=snapshot(base(),[['2026-12-20T10:00:00Z','=HYPERLINK("bad")','Alarm']]);
  const bytes=makeXlsx(s), view=new DataView(bytes.buffer);
  const decoder=new TextDecoder();const entries={};let i=0;
  while(view.getUint32(i,true)===0x04034b50){
    const len=view.getUint32(i+18,true),nameLen=view.getUint16(i+26,true),extra=view.getUint16(i+28,true);
    const name=decoder.decode(bytes.slice(i+30,i+30+nameLen));
    const start=i+30+nameLen+extra;
    entries[name]=decoder.decode(bytes.slice(start,start+len));i=start+len;
  }
  assert.match(entries['xl/workbook.xml'],/Available alerts/);
  assert.match(entries['xl/worksheets/sheet2.xml'],/<c r="B2"><v>20<\/v><\/c>/);
  assert.match(entries['xl/worksheets/sheet4.xml'],/t="inlineStr"/);
  assert.match(entries['xl/worksheets/sheet4.xml'],/=HYPERLINK/);
  assert.doesNotMatch(entries['xl/worksheets/sheet4.xml'],/<f>/);
});


import { crusherDisplayState } from '../src/crusherStatus.js';
test('crusher headline cannot claim RUNNING when offline or stale', () => {
  const running = {crusherState:'RUNNING', running:true};
  const fresh = {cloudMode:true, siteOnline:true, machineDataStale:false, receivedSnapshot:true, sourceConnectionReported:true};
  assert.equal(crusherDisplayState(running, fresh), 'RUNNING');
  assert.equal(crusherDisplayState(running, {...fresh,siteOnline:false}), 'OFFLINE');
  assert.equal(crusherDisplayState(running, {...fresh,sourceConnectionReported:false}), 'OFFLINE');
  assert.equal(crusherDisplayState(running, {...fresh,machineDataStale:true}), 'UNKNOWN');
  assert.equal(crusherDisplayState(running, {...fresh,sourceConnectionReported:undefined}), 'UNKNOWN');
  assert.equal(crusherDisplayState({crusherState:'STOPPED'}, fresh), 'STOPPED');
  assert.equal(crusherDisplayState({crusherState:'WARNING'}, fresh), 'WARNING');
  assert.equal(crusherDisplayState({crusherState:'OFFLINE'}, fresh), 'OFFLINE');
  assert.equal(crusherDisplayState({running:true}, {receivedSnapshot:true,online:{plc:false}}), 'OFFLINE');
});

import { readPlantAlerts, recentPlantAlerts } from '../src/plantAlerts.js';

test('original plant alerts only: newest five for dashboard, full list preserved for Show more', () => {
  const real = Array.from({length: 7}, (_, i) => ({
    id:i, time:`2026-12-22T06:0${i}:00Z`, title:`Plant event ${i}`, severity:i % 2 ? 'warning' : 'fault'
  }));
  const source = {data:{alerts:{success:true,data:[...real, {id:20,time:'2026-12-22T08:00:00Z',title:'Fake preview',demo:true}, {title:'Simulation',simulated:true}, null, {}]}}};
  const {ready, rows} = readPlantAlerts(source);
  assert.equal(ready,true);
  assert.equal(rows.length,7);
  assert.deepEqual(recentPlantAlerts(rows).map(row=>row[3]),[6,5,4,3,2]);
  assert.deepEqual(rows.map(row=>row[3]),[6,5,4,3,2,1,0]);
  assert.equal(rows[0][2],'Alarm');
  assert.equal(rows[1][2],'Warning');
  assert.equal(recentPlantAlerts(rows.slice(0,2)).length,2);
  assert.deepEqual(readPlantAlerts({...source,simulated:true}),{ready:false,rows:[]});
  assert.deepEqual(readPlantAlerts({data:{alerts:{success:false,data:real}}}),{ready:false,rows:[]});
  assert.deepEqual(readPlantAlerts({data:{alerts:{success:true,sample:true,data:real}}}),{ready:false,rows:[]});
  assert.deepEqual(readPlantAlerts({data:{alerts:{success:true,data:[]}}}),{ready:true,rows:[]});
  assert.deepEqual(readPlantAlerts({data:{}}),{ready:false,rows:[]});
});
