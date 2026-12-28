import test from 'node:test';
import assert from 'node:assert/strict';
import {makeApprovedReport,generateApprovedPdf} from '../src/operatorExportData.js';

const req={start_date:'2026-11-29',end_date:'2026-12-28'};
const input={plant:'Kannan',machine:'Jaw Crusher',records:[
 {date:'2026-11-28',production:200,runtime:10,downtime:3},
 {date:'2026-12-01',production:10,runtime:5,downtime:1},
 {date:'2026-12-28',production:8,runtime:3,downtime:2},
 {date:'2026-12-29',production:500,runtime:10,downtime:2}
]};

test('30-day local report includes only in-range readings',()=>{
 const result=makeApprovedReport(input,req);
 assert.equal(result.rows.length,2);
 assert.deepEqual(result.rows.map(r=>r.key),['2026-12-01','2026-12-28']);
 assert.deepEqual(result.totals,{tonnes:18,run:8,down:3});
});
test('empty periods and negative measurements are rejected',()=>{
 assert.throws(()=>makeApprovedReport({records:[{date:'2026-10-01',production:2}]},req),/No local machine records/);
 assert.throws(()=>makeApprovedReport({records:[{date:'2026-12-01',production:-1}]},req),/Invalid production/);
});
test('PDF is created only after a local file is selected',async()=>{
 const file={size:400,text:async()=>JSON.stringify(input)};
 const result=await generateApprovedPdf(file,req);
 assert.equal(result.recordCount,2);
 assert.ok(Buffer.from(result.pdf_base64,'base64').toString('latin1').startsWith('%PDF-1.4'));
});
test('no local file or excessive data cannot be exported',async()=>{
 await assert.rejects(generateApprovedPdf(null,req),/Choose a non-empty/);
 await assert.rejects(generateApprovedPdf({size:300000,text:async()=>''},req),/256 KB/);
});
