// A4 PDF with two trend charts, wrapped table cells, repeated headers, and
// stable page margins. All values come from the captured report snapshot.
const NAVY='0.14 0.28 0.34', INK='0.11 0.15 0.17', GREY='0.32 0.37 0.40', LIGHT='0.95 0.96 0.96',
  WHITE='1 1 1', GOLD='0.82 0.53 0.08', TEAL='0.02 0.49 0.44', RED='0.74 0.25 0.22', GRID='0.85 0.87 0.88';
const clean = value => String(value ?? '').replace(/[^\x20-\x7e]/g,'-');
const escape = value => clean(value).replace(/[\\()]/g,'\\$&');
const number = value => typeof value==='number' && Number.isFinite(value) ? value.toLocaleString('en-US',{maximumFractionDigits:2}) : '-';
function niceMax(value) {
  if (!Number.isFinite(value)||value<=0) return 1;
  const raw=value/4, power=10**Math.floor(Math.log10(raw));
  return 4*[1,2,5,10].find(n=>n*power>=raw)*power;
}
// Conservative glyph-width bound; wrap before a neighboring cell or page edge.
function wrap(value, width, size=10) {
  const limit=Math.max(1, Math.floor(width/(size*.92)));
  const words=clean(value).split(/\s+/);
  const lines=[];let current='';
  for(let word of words) {
    while(word.length>limit) {
      if(current){lines.push(current);current='';}
      lines.push(word.slice(0,limit));word=word.slice(limit);
    }
    if(!word) continue;
    if(current&&current.length+1+word.length>limit){lines.push(current);current='';}
    current+=(current?' ':'')+word;
  }
  if(current||!lines.length) lines.push(current);
  return lines;
}

export function makePdf(s) {
  const pages=[];let ops,y;
  const rect=(x,y,w,h,c)=>ops.push(c+' rg '+x+' '+y+' '+w+' '+h+' re f');
  const text=(x,y,v,size=10,c=INK,bold=false)=>ops.push('BT /'+(bold?'F2':'F1')+' '+size+' Tf '+c+' rg '+x+' '+y+' Td ('+escape(v)+') Tj ET');
  const line=(points,c,width=1)=> {
    if(points.length)ops.push(c+' RG '+width+' w '+points.map(([x,y],i)=>x.toFixed(2)+' '+y.toFixed(2)+' '+(i?'l':'m')).join(' ')+' S');
  };
  function page(first=false) {
    ops=[];pages.push(ops);
    rect(0,750,595,92,NAVY);rect(0,750,595,4,GOLD);
    text(40,812,'NITHIL INNOVATIONS  /  FACTORY LIVE',10,WHITE,true);
    text(40,786,first?s.mode+' Report':'Report details',21,WHITE,true);
    text(40,765,s.days[0]+' to '+s.days.at(-1),11,WHITE);
    y=725;
  }
  function chart(title, keys, colors, top) {
    text(40,top,title,13,NAVY,true);
    const data=s.chartRows;
    if(!data.length){text(40,top-28,'No records for this period.',11,GREY);return;}
    keys.forEach((key,i)=>{
      const label={tonnes:'Production',target:'Target',down:'Downtime'}[key];
      rect(40+i*110,top-16,12,3,colors[i]);text(56+i*110,top-18,label,9,GREY);
    });
    const max=niceMax(Math.max(0,...data.flatMap(r=>keys.map(k=>Number.isFinite(r[k])?r[k]:0)))*1.05);
    const left=85,right=550,bottom=top-152,height=114;
    const px=i=>data.length===1?(left+right)/2:left+i*(right-left)/(data.length-1);
    const py=v=>bottom+v/max*height;
    for(let i=0;i<=4;i++){
      const v=max*i/4;line([[left,py(v)],[right,py(v)]],GRID,.6);text(42,py(v)-3,number(v),9,GREY);
    }
    const step=Math.max(1,Math.ceil(data.length/6));
    data.forEach((r,i)=>{if(i%step===0)text(Math.max(left-8,Math.min(right-42,px(i)-12)),bottom-13,r.label,8,GREY);});
    keys.forEach((key,j)=>{
      let segment=[];
      const flush=()=>{if(segment.length===1){const [x,y]=segment[0];rect(x-2,y-2,4,4,colors[j]);}else if(segment.length>1)line(segment,colors[j],1.8);segment=[];};
      data.forEach((r,i)=> {if(Number.isFinite(r[key]))segment.push([px(i),py(r[key])]);else flush();});flush();
    });
  }

  page(true);
  const identity=wrap(s.machine.plant+'  /  '+s.machine.name,515,11);
  identity.slice(0,3).forEach((v,i)=>text(40,728-i*14,v,11,INK,true));
  text(40,680,'Captured UTC: '+s.capturedAt,9,GREY);
  [['Production',s.totals.tonnes,'t'],['Runtime',s.totals.run,'h'],['Downtime',s.totals.down,'h']].forEach(([label,value,unit],i)=>{
    const x=40+i*175;
    rect(x,602,165,55,LIGHT);
    text(x+10,638,label,10,GREY);
    const valueText=s.rows.length?number(value)+' '+unit:'No records';
    text(x+10,615,valueText,Math.min(17,145/Math.max(valueText.length,1)/.65),INK,true);
  });
  chart(s.rowKind === 'cumulative' ? 'Cumulative production (tonnes)' : 'Production trend (tonnes)',s.plantHistory?['tonnes']:['tonnes','target'],[TEAL,GOLD],570);
  chart(s.rowKind === 'cumulative' ? 'Cumulative downtime (hours)' : 'Downtime trend (hours)',['down'],[RED],343);
  text(40,145,'Records: '+s.rows.length,10,GREY);
  wrap(s.source,515,10).slice(0,3).forEach((v,i)=>text(40,126-i*13,v,10,GREY));
  page();

  function table(title, headers, widths, rows) {
    const start=40, font=10, lineHeight=13;
    const printHeading=continued=>{
      text(start,y,title+(continued?' (continued)':''),13,NAVY,true);
      y-=24;
      rect(start,y-6,515,21,NAVY);
      let x=start;
      headers.forEach((h,i)=>{text(x+6,y,h,9,WHITE,true);x+=widths[i];});
      y-=22;
    };
    if(y<130)page();
    printHeading(false);
    if (!rows.length) {text(start+6,y,'No records.',10,GREY);y-=32;return;}
    rows.forEach((row,i)=>{
      const cells=row.map((v,j)=>wrap(v,widths[j]-12,font));
      const n=Math.max(...cells.map(c=>c.length));let consumed=0;
      while(consumed<n) {
        if(y<72){page();printHeading(true);}
        const count=Math.min(n-consumed,Math.max(1,Math.floor((y-60)/lineHeight)));
        const height=count*lineHeight+9;
        if(i%2)rect(start,y-height+10,515,height,LIGHT);
        let x=start;
        cells.forEach((lines,j)=>{
          for(let k=0;k<count;k++) if(lines[consumed+k]!=null)text(x+6,y-k*lineHeight,lines[consumed+k],font);
          x+=widths[j];
        });
        y-=height;consumed+=count;
        if(consumed<n){page();printHeading(true);}
      }
    });
    y-=22;
  }
  table('Production records',[s.column,'Production (t)',s.plantHistory?'Runtime (h)':'Target (t)','Downtime (h)'],[155,120,115,125],
    s.rows.map(r=>[r.key,number(r.tonnes),number(s.plantHistory?r.run:r.target),number(r.down)]));
  table('Downtime reasons',['Reason','Share (%)'],[400,115],s.reasons.map(([reason,share])=>[reason,number(share)]));
  table('Available alerts in selected period',['Time','Alarm name','Type'],[170,260,85],s.alerts);
  pages.forEach((p,i)=>{
    ops=p;
    line([[40,42],[555,42]],GRID,.6);
    text(40,27,'FactoryLive | '+s.days[0]+' - '+s.days.at(-1),8,GREY);
    text(478,27,'Page '+(i+1)+' / '+pages.length,8,GREY);
  });

  const objs=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids ['+pages.map((_,i)=>(5+i*2)+' 0 R').join(' ')+'] /Count '+pages.length+' >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>'];
  pages.forEach((p,i)=>{
    const stream=p.join('\n');
    objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents '+(6+i*2)+' 0 R >>');
    objs.push('<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream');
  });
  let pdf='%PDF-1.4\n';const offsets=[];
  objs.forEach((o,i)=>{offsets.push(pdf.length);pdf+=(i+1)+' 0 obj\n'+o+'\nendobj\n';});
  const xref=pdf.length;
  pdf+='xref\n0 '+(objs.length+1)+'\n0000000000 65535 f \n'+offsets.map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('');
  pdf+='trailer\n<< /Size '+(objs.length+1)+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF';
  return pdf;
}

