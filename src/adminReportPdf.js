// Minimal dependency-free ASCII PDF writer for offline demonstration reports. All content
// is derived from the exact filtered report snapshot used in the interface.
import { reportPeriodLabel } from './adminReportFilters.js';
const INK='0.13 0.18 0.21', MUTED='0.36 0.42 0.46', NAVY='0.12 0.19 0.24';
const WHITE='1 1 1', LIGHT='0.95 0.96 0.97', GOLD='1 0.78 0.13', BORDER='0.87 0.89 0.90';
const safe=value=>String(value??'-').replace(/[^\x20-\x7e]/g,'-').replace(/[\\()]/g,'\\$&');
const plain=value=>String(value??'-').replace(/[^\x20-\x7e]/g,'-');
const wrapText=(value,limit)=>{
  const words=plain(value).split(/\s+/).filter(Boolean);
  const lines=[];let line='';
  for(let word of words){
    while(word.length>limit){
      if(line){lines.push(line);line='';}
      lines.push(word.slice(0,limit));word=word.slice(limit);
    }
    if(!word)continue;
    if(line&&line.length+1+word.length>limit){lines.push(line);line=word;}
    else line+=(line?' ':'')+word;
  }
  if(line)lines.push(line);
  return lines.length?lines:['-'];
};
const format=value=>value===null||value===undefined?'-':String(value);
const production=value=>value===null?'-':value.toLocaleString('en-IN')+' t';
const fileSlug=s=>String(s).replace(/[^a-z0-9-]/gi,'-').replace(/-+/g,'-').toLowerCase().slice(0,60);
export function adminReportFilename(snapshot,date=new Date()){
  const stamp=date.toISOString().replace(/[:.]/g,'-').replace(/Z$/,'');
  const filter=[snapshot.filters.mode,snapshot.filters.plant,snapshot.filters.machine].map(fileSlug).join('-');
  return 'jaw-ai-demo-report-'+filter+'-'+stamp+'.pdf';
}

export function buildAdminReportPdf(snapshot,date=new Date()){
  const pages=[];let ops,y;
  const left=36,width=523,bottom=787;
  const rect=(x,top,w,h,color)=>ops.push(color+' rg '+x+' '+(842-top-h)+' '+w+' '+h+' re f');
  const border=(x,top,w,h)=>ops.push('0.38 0.38 0.38 RG 0.55 w '+x+' '+(842-top-h)+' '+w+' '+h+' re S');
  const text=(x,top,value,size=10,color=INK,bold=false)=>ops.push('BT /'+(bold?'F2':'F1')+' '+size+' Tf '+color+' rg '+x+' '+(842-top-size)+' Td ('+safe(value)+') Tj ET');
  const multi=(x,top,lines,size=9,color=INK,bold=false)=>lines.forEach((line,i)=>text(x,top+i*12,line,size,color,bold));
  const header=()=>{
    ops=[];pages.push(ops);
    text(left,35,'JAW AI | PLANT & MACHINE REPORT',15,INK,true);
    border(365,35,194,18);text(370,40,'OFFLINE DEMO REPORT - NOT FACTORY DATA',7.1,INK,true);
    rect(left,65,width,1,INK);y=82;
  };
  const gridRow=(cols,cells,opts={})=>{
    const wrapped=cells.map((cell,i)=>(Array.isArray(cell)?cell:[cell]).flatMap(value=>wrapText(value,cols[i].limit)));
    const height=Math.max(opts.min||23,Math.max(...wrapped.map(lines=>lines.length))*12+10);
    let x=left;
    wrapped.forEach((lines,i)=>{
      const fill=opts.dark?'0.19 0.19 0.19':opts.shade||((opts.label&&i===0)?LIGHT:WHITE);
      rect(x,y,cols[i].w,height,fill);border(x,y,cols[i].w,height);
      multi(x+6,y+5,lines,opts.size||9,opts.dark?WHITE:INK,!!(opts.bold||opts.label&&i===0||opts.firstBold&&i===0));x+=cols[i].w;
    });y+=height;
  };
  const meta=[{w:100,limit:18},{w:423,limit:86}];
  header();
  const scopeLines=wrapText((snapshot.periodMode?reportPeriodLabel(snapshot.periodMode)+' | ':'')+snapshot.scope,82);
  for(let i=0;i<scopeLines.length;i+=36){if(y+Math.min(36,scopeLines.length-i)*12+10>bottom)header();gridRow(meta,[i?'Scope (continued)':'Report scope',scopeLines.slice(i,i+36)],{label:true,size:8.5});}
  const metadata=[['Date range',snapshot.start&&snapshot.end?snapshot.start+' to '+snapshot.end:'-'],['Sample snapshot',snapshot.demoDate?snapshot.demoDate+' (no historical readings)':'-'],['Generated',date.toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' IST']];
  for(const row of metadata){if(y+35>bottom)header();gridRow(meta,row,{label:true});}
  if(y+110>bottom)header();y+=17;
  const s=snapshot.summary,stats=[['Plants',String(s.plantCount)],['Sample running',s.running+' / '+s.machineCount],['Machine tonnes',production(s.production)],['Matched alerts',String(s.alertCount)]];
  stats.forEach(([label,value],i)=>{const x=left+i*130.75;rect(x,y,130.75,48,LIGHT);border(x,y,130.75,48);text(x+8,y+7,label,9,INK,true);text(x+8,y+24,value,15,INK,true);});y+=48;
  gridRow([{w:523,limit:112}],['Production sums available machine readings; not net plant output. Missing readings excluded.'],{size:8});
  if(snapshot.durations){const r=snapshot.durations.runtime,d=snapshot.durations.downtime;gridRow([{w:523,limit:100}],['Combined machine runtime: '+r.value+' ('+r.known+'/'+s.machineCount+')    |    Downtime: '+d.value+' ('+d.known+'/'+s.machineCount+')'],{size:9,bold:true});}
  const table=(title,cols,rows,dark=false,firstBold=false)=>{
    const start=(continued=false)=>{if(y+65>bottom)header();y+=15;text(left,y,title+(continued?' (continued)':''),12,INK,true);y+=19;gridRow(cols,cols.map(c=>c.label),{dark,shade:LIGHT,bold:true,size:8.8});};
    start();for(const row of rows){
      const height=Math.max(23,Math.max(...row.map((v,i)=>(Array.isArray(v)?v:[v]).flatMap(t=>wrapText(t,cols[i].limit)).length))*12+10);
      if(y+height>bottom){header();start(true);}gridRow(cols,row,{firstBold});
    }
  };
  const machineCols=[
    {label:'Plant / client',w:112,limit:22},{label:'Machine / type',w:133,limit:25},{label:'Status',w:76,limit:14},
    {label:'Run / down',w:65,limit:12},{label:'Production',w:76,limit:13},{label:'Alerts',w:61,limit:9}
  ];
  table('Filtered machine details',machineCols,snapshot.rows.map(row=>[[row.plantName,row.client],[row.machineName,row.type],format(row.state),[format(row.runtime),format(row.downtime)],production(row.production),String(row.alerts)]),true);
  if(!snapshot.rows.length){text(left+6,y+5,'No records match this selection.',9,MUTED);y+=24;}
  if(snapshot.groups.length)table('Plant summary',[
    {label:'Plant / client',w:226,limit:44},{label:'Status',w:95,limit:18},{label:'Production',w:130,limit:25},{label:'Alerts',w:72,limit:14}
  ],snapshot.groups.map(g=>[g.name+' | '+g.client,g.summary.running+'/'+g.summary.machineCount+' running',production(g.summary.production),g.summary.alertCount+' alerts']),false,true);
  if(snapshot.alerts?.length)table('Filtered alerts',[
    {label:'Alert description',w:218,limit:43},{label:'Machine & details',w:182,limit:35},{label:'Time',w:51,limit:10},{label:'Category',w:72,limit:14}
  ],snapshot.alerts.map(a=>[a.text,a.plantName+' | '+a.machineName,a.time,a.severity]),false,true);
  pages.forEach((page,i)=>{ops=page;rect(left,804,width,.5,INK);text(left,812,'Source: illustrative offline demo data only. Not actual factory production.',8,MUTED);text(499,812,'Page '+(i+1)+' / '+pages.length,8,MUTED);});
  const font=name=>'<< /Type /Font /Subtype /Type1 /BaseFont /'+name+' >>';
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids ['+pages.map((_,i)=>(5+i*2)+' 0 R').join(' ')+'] /Count '+pages.length+' >>',font('Helvetica'),font('Helvetica-Bold')];
  for(const [i,page] of pages.entries()){
    const stream=page.join('\n');
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents '+(6+i*2)+' 0 R >>');
    objects.push('<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream');
  }
  let pdf='%PDF-1.4\n';
  const offsets=objects.map((object,i)=>{const offset=pdf.length;pdf+=(i+1)+' 0 obj\n'+object+'\nendobj\n';return offset;});
  const xref=pdf.length;
  pdf+='xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n'+offsets.map(offset=>String(offset).padStart(10,'0')+' 00000 n \n').join('');
  pdf+='trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
  return pdf;
}
