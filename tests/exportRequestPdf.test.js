import test from 'node:test';
import assert from 'node:assert/strict';
import {reportFromUserFile,approvedPdfBase64} from '../src/exportRequestPdf.js';

const request={start_date:'2026-11-29',end_date:'2026-12-28'};
const data={plant:'Kannan',machine:'Jaw crusher',records:[
 {date:'2026-11-28',production:999,runtime:24,downtime:0},
 {date:'2026-12-01',production:10,runtime:5,downtime:2},
 {date:'2026-12-28',production:20,runtime:6,downtime:1},
 {date:'2026-12-29',production:999,runtime:24,downtime:0}
]};

test('only selected 30-day records are included',()=>{
 const report=reportFromUserFile(data,request);
 assert.equal(report.rows.length,2);
 assert.deepEqual(report.rows.map(r=>r.key),['2026-12-01','2026-12-28']);
 assert.deepEqual(report.totals,{tonnes:30,run:11,down:3});
});

test('no-data periods and invalid measurements are rejected',()=>{
 assert.throws(()=>reportFromUserFile({records:[{date:'2026-10-01',production:100}]},request),/No local machine readings/);
 assert.throws(()=>reportFromUserFile({records:[{date:'2026-12-01',production:-1}]},request),/Invalid machine/);
 assert.throws(()=>reportFromUserFile({records:[{date:'2026-12-01',production:'not number'}]},request),/Invalid machine/);
});

test('approved export is a PDF created from the user-selected JSON',async()=>{
 const file={size:100,text:async()=>JSON.stringify(data)};
 const {base64,count}=await approvedPdfBase64(file,request);
 assert.equal(count,2);
 assert.ok(Buffer.from(base64,'base64').toString('latin1').startsWith('%PDF-1.4'));
});

test('oversized local file is rejected before reading',async()=>{
 const file={size:300000,text:async()=>{throw Error('must not read');}};
 await assert.rejects(approvedPdfBase64(file,request),/smaller than 256 KB/);
});
