// Minimal dependency-free ASCII PDF writer for authorized reports. All content
// is derived from the exact filtered report snapshot used in the interface.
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
  const stamp=date.toISOString().replace(/[:.]/g,'-').slice(0,19);
  const filter=[snapshot.filters.mode,snapshot.filters.plant,snapshot.filters.machine].map(fileSlug).join('-');
  return 'jaw-ai-report-'+filter+'-'+stamp+'.pdf';
}

export function buildAdminReportPdf(snapshot,date=new Date()){
  const pages=[];let ops,y;
  const rect=(x,top,w,h,color)=>ops.push(color+' rg '+x+' '+(842-top-h)+' '+w+' '+h+' re f');
  const border=(x,top,w,h)=>ops.push('0.38 0.38 0.38 RG 0.5 w '+x+' '+(842-top-h)+' '+w+' '+h+' re S');
  const text=(x,top,value,size=10,color=INK,bold=false)=>ops.push('BT /'+(bold?'F2':'F1')+' '+size+' Tf '+color+' rg '+x+' '+(842-top-size)+' Td ('+safe(value)+') Tj ET');
  const multi=(x,top,lines,size=9,color=INK,bold=false)=>lines.forEach((line,i)=>text(x,top+i*12,line,size,color,bold));
  const header=first=>{
    ops=[];pages.push(ops);
    text(36,30,'JAW AI | PLANT & MACHINE REPORT',15,INK,true);
    border(372,30,187,18);text(378,35,'AUTHORIZED TELEMETRY REPORT',8,INK,true);
    rect(36,61,523,1,INK);y=79;
    const scope=wrapText(snapshot.scope,80);
    const meta=(label,lines)=>{const height=Math.max(24,lines.length*12+10);
      rect(36,y,100,height,LIGHT);border(36,y,100,height);border(136,y,423,height);
      text(42,y+6,label,9,INK,true);multi(142,y+6,lines,9,INK);y+=height;};
    meta('Report scope',scope);
    meta('Date range',[snapshot.start&&snapshot.end?snapshot.start+' to '+snapshot.end:'Latest available live readings']);
    meta('Snapshot',['Authorized telemetry · no illustrative factory readings']);
    meta('Generated',[date.toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' IST']);
    if(first){
      const s=snapshot.summary,stats=[['Plants',String(s.plantCount)],['Reported running',s.running+' / '+s.machineCount],['Machine tonnes',production(s.production)],['Matched alerts',String(s.alertCount)]];
      y+=15;
      stats.forEach(([label,value],i)=>{
        const x=36+i*130.75;
        rect(x,y,130.75,49,LIGHT);border(x,y,130.75,49);
        text(x+7,y+6,label,8,INK,true);
        text(x+7,y+23,value,15,INK,true);
      });y+=55;
      text(36,y,'Machine production sums available readings; not net site output. Missing readings excluded.',8,MUTED);y+=22;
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
    rect(36,y,523,22,'0.19 0.19 0.19');
    columns.forEach(c=>text(c.x+6,y+5,c.label,8,WHITE,true));
    y+=21;
  };
  const bodyRow=(cells,index)=>{
    const wrapped=cells.map((cell,i)=>cell.flatMap(value=>wrapText(value,columns[i].limit)));
    const height=Math.max(36,Math.max(...wrapped.map(lines=>lines.length))*12+12);
    if(y+height>787){header(false);text(36,y,'Filtered machine details (continued)',12,NAVY,true);y+=19;tableHead();}
    rect(36,y,523,height,index%2?LIGHT:WHITE);
    wrapped.forEach((lines,i)=>{border(columns[i].x,y,columns[i].w,height);multi(columns[i].x+6,y+5,lines,9,INK,i===2);});
    y+=height;
  };
  header(true);
  text(36,y,'Filtered machine details',12,NAVY,true);y+=19;tableHead();
  if(!snapshot.rows.length){text(42,y+8,'No records match this selection.',10,MUTED);y+=27;}
  snapshot.rows.forEach((row,i)=>bodyRow([
    [row.plantName,row.client],[row.machineName,row.type],[format(row.state)],
    [format(row.runtime),format(row.downtime)],[production(row.production)],[String(row.alerts)],
  ],i));
  if(snapshot.groups.length){
    if(y+35+snapshot.groups.length*25>787){header(false);}
    y+=14;text(36,y,'Plant summary',12,NAVY,true);y+=20;
    for(const group of snapshot.groups){
      if(y+26>787){header(false);text(36,y,'Plant summary (continued)',12,NAVY,true);y+=20;}
      rect(36,y,523,23,LIGHT);border(36,y,523,23);
      text(43,y+6,plain(group.name+' | '+group.client).slice(0,44),9,INK,true);
      text(295,y+6,group.summary.running+'/'+group.summary.machineCount+' running',8,MUTED);
      text(393,y+6,production(group.summary.production),9,INK,true);
      text(500,y+6,group.summary.alertCount+' alerts',8,MUTED);y+=27;
    }
  }
  // Only actual alert records from the filtered snapshot are shown. Never
  // synthesize alerts from a numerical count.
  if(snapshot.alerts?.length){
    const alertCols=[{w:218,limit:41},{w:182,limit:34},{w:51,limit:10},{w:72,limit:13}];
    const alertHeader=continued=>{
      if(y+65>787)header(false);
      y+=14;text(36,y,'Filtered alerts'+(continued?' (continued)':''),12,NAVY,true);y+=20;
      let x=36;rect(36,y,523,24,LIGHT);
      ['Alert description','Machine & details','Time','Category'].forEach((label,i)=>{
        border(x,y,alertCols[i].w,24);text(x+5,y+5,label,8,INK,true);x+=alertCols[i].w;
      });y+=24;
    };
    alertHeader(false);
    for(const alert of snapshot.alerts){
      const cells=[alert.text,alert.plantName+' | '+alert.machineName,alert.time,alert.severity];
      const lines=cells.map((cell,i)=>wrapText(cell,alertCols[i].limit));
      const height=Math.max(24,Math.max(...lines.map(parts=>parts.length))*12+9);
      if(y+height>787){header(false);alertHeader(true);}
      let x=36;lines.forEach((parts,i)=>{border(x,y,alertCols[i].w,height);multi(x+5,y+4,parts,8,INK,i===0);x+=alertCols[i].w;});
      y+=height;
    }
  }
  pages.forEach((page,i)=>{ops=page;rect(36,804,523,1,BORDER);text(36,812,'Source: authorized plant readings. Verify coverage and missing measurements.',8,MUTED);text(499,812,'Page '+(i+1)+' / '+pages.length,8,MUTED);});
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
