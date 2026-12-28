// A locally selected Jaw AI JSON file, never automatic device scraping.
// Accepted file: {records:[{date, machine, production, runtime, downtime}]}.
import { makePdf } from './reportPdf.js';

const dayRe = /^\d{4}-\d{2}-\d{2}$/;
export function reportFromUserFile(data, request) {
  if (!data || !Array.isArray(data.records)) throw Error('Select a Jaw AI JSON export containing records.');
  if (data.records.length > 1000) throw Error('Maximum 1000 local records per request.');
  const rows = data.records.filter(row => {
    const day = String(row.date||'');
    return dayRe.test(day) && day >= request.start_date && day <= request.end_date;
  }).map(row => {
    const safe = key => row[key] == null ? null : Number(row[key]);
    const tonnes=safe('production'),run=safe('runtime'),down=safe('downtime');
    if ([tonnes,run,down].some(v=>v!==null&&(!Number.isFinite(v)||v<0))) throw Error('Invalid machine measurements.');
    return {key:String(row.date).slice(0,10), label:String(row.date).slice(5,10), tonnes,run,down,target:null};
  }).sort((a,b)=>a.key.localeCompare(b.key));
  if (!rows.length) throw Error('No local machine readings found within the requested 30 days.');
  const totals = key => {
    const selected=rows.map(x=>x[key]).filter(x=>x!==null);
    return selected.length ? selected.reduce((a,b)=>a+b,0):null;
  };
  return {mode:'Custom',title:'User-approved 30-day machine report',
    days:[request.start_date,request.end_date], column:'Date',
    machine:{plant:String(data.plant||'User-selected local Jaw AI export').slice(0,80),
             name:String(data.machine||'Machine').slice(0,80)},
    source:'Local JSON selected and explicitly approved by operator',
    rowKind:'daily', plantHistory:true,
    totals:{tonnes:totals('tonnes'),run:totals('run'),down:totals('down')},
    rows, chartRows:rows, reasons:[], alerts:[],capturedAt:new Date().toISOString()};
}
export async function approvedPdfBase64(file,request) {
  if (!file || file.size>256*1024) throw Error('Select a local JSON report smaller than 256 KB.');
  const data=JSON.parse(await file.text());
  const report=reportFromUserFile(data,request);
  const pdf=makePdf(report);
  // Existing PDF generator returns a binary string.
  if (!pdf.startsWith('%PDF-')) throw Error('PDF generation failed.');
  return {base64:btoa(pdf), count:report.rows.length};
}
