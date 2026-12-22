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
  const rect=(x,top,w,h,color)=>ops.push(color+' rg '+x+' '+(842-top-h)+' '+w+' '+h+' re f');
  const text=(x,top,value,size=10,color=INK,bold=false)=>ops.push('BT /'+(bold?'F2':'F1')+' '+size+' Tf '+color+' rg '+x+' '+(842-top-size)+' Td ('+safe(value)+') Tj ET');
  const multi=(x,top,lines,size=9,color=INK,bold=false)=>lines.forEach((line,i)=>text(x,top+i*12,line,size,color,bold));
  const header=first=>{
    ops=[];pages.push(ops);
    rect(0,0,595,87,NAVY);rect(32,20,5,43,GOLD);
    text(48,17,'NITHIL INNOVATIONS',10,GOLD,true);
    text(48,33,'Jaw AI | Plant & machine report',19,WHITE,true);
    text(48,61,'OFFLINE DEMO REPORT - NOT FACTORY DATA',9,WHITE);
    text(36,103,'Report scope',10,MUTED,true);
    const scope=wrapText((snapshot.periodMode?reportPeriodLabel(snapshot.periodMode)+' | ':'')+snapshot.scope+(snapshot.start&&snapshot.end?" | "+snapshot.start+" to "+snapshot.end:""),76);
    multi(36,119,scope,10,INK,true);
    y=119+scope.length*12+10;
    if(snapshot.demoDate){text(36,y,'Sample snapshot: '+snapshot.demoDate+' (no historical readings)',9,MUTED);y+=15;}
    text(36,y,'Generated: '+date.toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' IST',9,MUTED);y+=22;
    if(first){
      const s=snapshot.summary,stats=[['Plants',String(s.plantCount)],['Sample running',s.running+' / '+s.machineCount],['Machine tonnes',production(s.production)],['Matched alerts',String(s.alertCount)]];
      stats.forEach(([label,value],i)=>{
        const x=36+i*132;
        rect(x,y,125,56,LIGHT);
        text(x+8,y+7,label,8,MUTED,true);
        text(x+8,y+25,value,15,INK,true);
      });y+=64;
      text(36,y,'Production sums available machine readings; not net plant output. Missing readings excluded.',8,MUTED);y+=16;
      if(snapshot.durations){
        const r=snapshot.durations.runtime,d=snapshot.durations.downtime;
        text(36,y,'Combined machine runtime: '+r.value+' ('+r.known+'/'+s.machineCount+')     Downtime: '+d.value+' ('+d.known+'/'+s.machineCount+')',9,INK,true);y+=18;
      }
    }
  };
  const columns=[
    {label:'Plant / client',w:112,limit:22},
    {label:'Machine / type',w:133,limit:25},
    {label:'Status',w:76,limit:14},
    {label:'Run / down',w:65,limit:12},
    {label:'Production',w:76,limit:13},
    {label:'Alerts',w:61,limit:9},
  ];
  let at=36;columns.forEach(c=>{c.x=at;at+=c.w;});
  const tableHead=()=>{
    rect(36,y,523,21,NAVY);
    columns.forEach(c=>text(c.x+6,y+5,c.label,8,WHITE,true));
    y+=21;
  };
  const bodyRow=(cells,index)=>{
    const wrapped=cells.map((cell,i)=>cell.flatMap(value=>wrapText(value,columns[i].limit)));
    const height=Math.max(36,Math.max(...wrapped.map(lines=>lines.length))*12+12);
    if(y+height>787){header(false);text(36,y,'Filtered machine details (continued)',12,NAVY,true);y+=19;tableHead();}
    rect(36,y,523,height,index%2?LIGHT:WHITE);
    wrapped.forEach((lines,i)=>multi(columns[i].x+6,y+5,lines,9,i===2?NAVY:INK,i===2));
    rect(36,y+height-1,523,1,BORDER);y+=height;
  };
  header(true);
  text(36,y,'Filtered machine details',12,NAVY,true);y+=19;tableHead();
  if(!snapshot.rows.length){text(42,y+8,'No records match this selection.',10,MUTED);y+=27;}
  snapshot.rows.forEach((row,i)=>bodyRow([
    [row.plantName,row.client],[row.machineName,row.type],[format(row.state)],
    [format(row.runtime),format(row.downtime)],[production(row.production)],[String(row.alerts)],
  ],i));
  if(snapshot.plantGrouped&&snapshot.groups.length){
    if(y+35+snapshot.groups.length*25>787){header(false);}
    y+=14;text(36,y,'Plant summary',12,NAVY,true);y+=20;
    for(const group of snapshot.groups){
      if(y+26>787){header(false);text(36,y,'Plant summary (continued)',12,NAVY,true);y+=20;}
      rect(36,y,523,23,LIGHT);
      text(43,y+6,plain(group.name+' | '+group.client).slice(0,44),9,INK,true);
      text(295,y+6,group.summary.running+'/'+group.summary.machineCount+' running',8,MUTED);
      text(393,y+6,production(group.summary.production),9,INK,true);
      text(500,y+6,group.summary.alertCount+' alerts',8,MUTED);y+=27;
    }
  }
  // Alert records are drawn from the same plant/machine/date selection as the summary.
  if(snapshot.alerts?.length){
    if(y+60>787)header(false);
    y+=14;text(36,y,'Filtered alerts',12,NAVY,true);y+=18;
    for(const alert of snapshot.alerts){
      const lines=wrapText(alert.text,94);
      const meta=wrapText([alert.plantName,alert.machineName,alert.time,alert.severity].join(' | '),100);
      const height=12*(lines.length+meta.length)+14;
      if(y+height>787){header(false);text(36,y,'Filtered alerts (continued)',12,NAVY,true);y+=19;}
      rect(36,y,523,height,LIGHT);
      multi(43,y+4,lines,9,INK,true);
      multi(43,y+5+12*lines.length,meta,8,MUTED);y+=height+3;
    }
  }
  pages.forEach((page,i)=>{ops=page;rect(36,804,523,1,BORDER);text(36,812,'Source: illustrative offline demo data only. Not actual factory production.',8,MUTED);text(499,812,'Page '+(i+1)+' / '+pages.length,8,MUTED);});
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
