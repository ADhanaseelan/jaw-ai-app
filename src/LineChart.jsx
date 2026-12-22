import { useState } from 'preact/hooks';
const W=340,H=220,LEFT=42,RIGHT=12,TOP=14,BOTTOM=25;
export function niceMax(value) {
  if(!Number.isFinite(value)||value<=0)return 1;
  const raw=value/4, power=10**Math.floor(Math.log10(raw));
  return [1,2,5,10].find(n=>n*power>=raw)*power*4;
}
const fmt = v => Number.isFinite(v) ? v.toLocaleString('en-US',{maximumFractionDigits:3}) : '—';

export default function LineChart({rows,kind='production',cumulative=false}) {
  const [key,setKey]=useState(null);
  const downtime=kind==='downtime', fields=downtime?['down']:['tonnes','target'];
  const unit=downtime?'h':'t';
  const selected=rows.findIndex(r=>r.key===key);
  if(!rows.length)return <p class="muted">No data for these dates.</p>;
  const max=niceMax(Math.max(0,...rows.flatMap(r=>fields.map(k=>Number.isFinite(r[k])?r[k]:0)))*1.05);
  const width=W-LEFT-RIGHT,height=H-TOP-BOTTOM;
  const x=i=>LEFT+(rows.length===1?width/2:i*width/(rows.length-1));
  const y=v=>TOP+height-v/max*height;
  const cls=k=>k==='down'?'downtime-line':k==='target'?'target':'actual';
  const segments=k=>{
    const out=[];let s=[];
    rows.forEach((r,i)=>{
      if(Number.isFinite(r[k]))s.push([x(i),y(r[k])]);
      else if(s.length){out.push(s);s=[];}
    });
    if(s.length)out.push(s);
    return out;
  };
  const gap=Math.max(1,Math.ceil(rows.length/5));
  const worst=rows.reduce((best,r,i)=>r.down>rows[best].down?i:best,0);
  const band=Math.max(8,width/Math.max(rows.length-1,1)/2);
  const bandX=Math.max(LEFT,Math.min(x(worst)-band/2,W-RIGHT-band));
  const detail=selected>=0?rows[selected]:null;
  return <>
    <svg class="linechart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={downtime?'Downtime trend (hours)':'Production against target (tonnes)'}>
      {!downtime&&!cumulative&&rows[worst].down>0&&<rect class="band" x={bandX} y={TOP} width={band} height={height}/>}
      {[0,1,2,3,4].map(i=><g key={i}><line class="gridline" x1={LEFT} x2={W-RIGHT} y1={y(max*i/4)} y2={y(max*i/4)}/><text x={LEFT-5} y={y(max*i/4)+3} text-anchor="end">{fmt(max*i/4)}</text></g>)}
      {rows.map((r,i)=>i%gap===0?<text key={r.key} x={x(i)} y={H-8} text-anchor="middle">{r.label}</text>:null)}
      {fields.map(k=>segments(k).map((s,j)=>s.length===1?<circle key={k+j} class={cls(k)} cx={s[0][0]} cy={s[0][1]} r="3.2"/>:<polyline key={k+j} class={cls(k)} points={s.map(p=>p.join(',')).join(' ')}/>))}
      {rows.length<=12&&fields.map(k=>rows.map((r,i)=>Number.isFinite(r[k])?<circle key={k+r.key} class={cls(k)} cx={x(i)} cy={y(r[k])} r="2.5"/>:null))}
      {rows.map((r,i)=>Number.isFinite(r[fields[0]])?<circle key={r.key} cx={x(i)} cy={y(r[fields[0]])} r="10" fill="transparent" stroke="none" role="button" tabIndex="0"
        aria-label={`${r.label}: ${fmt(r[fields[0]])} ${unit}`} onClick={()=>setKey(r.key)}
        onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setKey(r.key);}}}/>:null)}
      {detail&&<line class="chart-selected" x1={x(selected)} x2={x(selected)} y1={TOP} y2={TOP+height}/>}
    </svg>
    {detail&&<div class="chart-detail"><b>{detail.label}</b><span>{downtime?`${fmt(detail.down)} h downtime`:`${fmt(detail.tonnes)} t production${Number.isFinite(detail.target)?' · '+fmt(detail.target)+' t target':''}`}</span></div>}
  </>;
}

