// Operator-consented PDF conversion from a user-selected local Jaw AI JSON file.
// Nothing is read or uploaded until the operator explicitly selects and approves.
import {makePdf} from './reportPdf.js';

const ISO_DAY=/^\d{4}-\d{2}-\d{2}$/;
const MAX_FILE_BYTES=256*1024;
const MAX_PDF_BYTES=150*1024;
const bytesToBase64=bytes=>{
  let binary='';
  for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(binary);
};
const metric=(row,key)=>{
  if(row[key]===undefined||row[key]===null||row[key]==='')return null;
  if(typeof row[key]!=='number'||!Number.isFinite(row[key])||row[key]<0)throw Error('Invalid '+key+' measurement');
  return row[key];
};
export function makeApprovedReport(data,request) {
  if(!data||!Array.isArray(data.records))throw Error('Choose a Jaw AI JSON export containing records.');
  if(data.records.length>1000)throw Error('Too many local records (maximum 1000).');
  if(!ISO_DAY.test(request.start_date||'')||!ISO_DAY.test(request.end_date||'')||
      request.end_date<request.start_date)throw Error('Invalid request period.');
  const rows=data.records.filter(row=>row&&typeof row.date==='string'&&ISO_DAY.test(row.date)&&
      row.date>=request.start_date&&row.date<=request.end_date).map(row=>({
      key:row.date,label:row.date.slice(5),
      tonnes:metric(row,'production'),run:metric(row,'runtime'),
      down:metric(row,'downtime'),target:null
    })).sort((a,b)=>a.key.localeCompare(b.key));
  if(!rows.length)throw Error('No local machine records in the requested period.');
  const total=field=>{
    const values=rows.map(x=>x[field]).filter(x=>x!==null);
    return values.length?values.reduce((a,b)=>a+b,0):null;
  };
  return {
    mode:'Custom',title:'Approved 30-day Jaw AI local report',
    days:[request.start_date,request.end_date],column:'Date',
    machine:{plant:String(data.plant||'User selected local export').slice(0,80),
      name:String(data.machine||'Jaw AI machine').slice(0,80)},
    source:'Operator-selected local Jaw AI JSON export. Explicitly approved for admin sharing.',
    rowKind:'daily',plantHistory:true,
    totals:{tonnes:total('tonnes'),run:total('run'),down:total('down')},
    rows,chartRows:rows,reasons:[],alerts:[],capturedAt:new Date().toISOString()
  };
}
export async function generateApprovedPdf(file,request){
  if(!file||!Number.isFinite(file.size)||file.size>MAX_FILE_BYTES||file.size<=0)
    throw Error('Choose a non-empty local JSON file of at most 256 KB.');
  let data;
  try{data=JSON.parse(await file.text());}catch{throw Error('Selected file must contain valid JSON.');}
  const snapshot=makeApprovedReport(data,request);
  const pdf=makePdf(snapshot);
  if(!pdf.startsWith('%PDF-')||!pdf.trimEnd().endsWith('%%EOF'))
    throw Error('PDF generation failed.');
  const bytes=Uint8Array.from(pdf,c=>c.charCodeAt(0));
  if(bytes.length>MAX_PDF_BYTES)throw Error('PDF exceeds the server limit of 150 KB. Select a smaller report.');
  return {pdf_base64:bytesToBase64(bytes),recordCount:snapshot.rows.length};
}
