import { useEffect, useRef, useState } from 'preact/hooks';
import { App as NativeApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { ArrowLeft, ChartColumn, Download, Share2, SlidersHorizontal, Factory, HardDrive, Clock3, Bell, ChevronRight } from 'lucide-preact';
import { defaultReportFilters, updateReportFilters, reportFilterOptions, makeAdminReportSnapshot, reportProductionLabel, reportMachineProductionLabel, demoReportDate, demoReportForRange, defaultReportPeriod, reportPeriodRange, plantDetailFilters, selectedReportOptionKeys, toggleReportOptionKeys } from './adminReportFilters.js';
import { downloadAdminReport, shareAdminReport } from './adminReportExport.js';
import './admin-reports.css';

function ReportStat({label,value,detail}){
  return <article class="admin-stat admin-report-stat"><span class="admin-stat-label">{label}</span><strong>{value}</strong>{detail&&<small class="admin-stat-sub">{detail}</small>}</article>;
}
const statusClass=state=>state==='RUNNING'?'running':state==='STOPPED'?'stopped':state==='MAINTENANCE'?'maintenance':'unknown';
const statusText=state=>state==='RUNNING'?'Running':state==='STOPPED'?'Stopped':state==='MAINTENANCE'?'Maintenance':'Unknown';

function MachineReportRow({row,showPlant,onOpenPlant,disabled}){
  return <article class="admin-report-machine">
    <div class="admin-report-machine-top">
      <span class="admin-report-machine-icon"><HardDrive size={19}/></span>
      <div class="admin-report-machine-title"><strong>{row.machineName}</strong><small>{showPlant?row.plantName+' · '+row.client:row.type}</small>{showPlant&&<small>{row.type}</small>}</div>
      <span class={'admin-report-state '+statusClass(row.state)}>{statusText(row.state)}</span>
    </div>
    <div class="admin-report-machine-metrics">
      <span><Clock3 size={13}/><span>Runtime <b>{row.runtime||'—'}</b></span></span>
      <span><Clock3 size={13}/><span>Downtime <b>{row.downtime||'—'}</b></span></span>
      <span><ChartColumn size={13}/><span>Production <b>{reportMachineProductionLabel(row)}</b></span></span>
      <span><Bell size={13}/><span>Alerts <b>{row.alerts}</b></span></span>
    </div>
    {onOpenPlant&&<button type="button" disabled={disabled} class="admin-report-plant-link" onClick={()=>onOpenPlant(row.plantId)}>View plant report <ChevronRight size={15}/></button>}
  </article>;
}
function PlantReportGroup({group,onOpen,disabled}){
  return <button class="admin-report-group admin-report-group-button" type="button" disabled={disabled} onClick={()=>onOpen(group.id)} aria-label={'View plant report: '+group.name+' '+group.client}>
    <div class="admin-report-group-head">
      <img src={group.image} class="admin-report-group-logo" alt={group.client+' logo'} loading="lazy"/>
      <div><strong>{group.name} · {group.client}</strong><small>{group.summary.machineCount} machines · {group.summary.running} running</small></div>
      <ChevronRight class="admin-report-card-arrow" size={19}/>
    </div>
    <div class="admin-report-plant-totals">
      <span><small>Machine production</small><b>{reportProductionLabel(group.summary.production)}</b><small>{group.summary.knownProductionCount}/{group.summary.machineCount} readings</small></span>
      <span><small>Alerts</small><b>{group.summary.alertCount}</b></span>
    </div>
  </button>;
}
function ReportCheck({label,checked,partial=false,onChange,disabled=false}){
  return <label class="admin-report-check-row">
    <input type="checkbox" checked={checked} disabled={disabled}
      ref={input=>{if(input)input.indeterminate=partial;}}
      onChange={e=>onChange(e.currentTarget.checked)}/>
    <span>{label}</span>
  </label>;
}
function ReportChecklist({label,noun,items,types=[],selection,onChange}){
  const keys=selectedReportOptionKeys(items,selection);
  const picked=new Set(keys);
  const all=items.length>0&&keys.length===items.length;
  const toggle=(ids,checked)=>onChange(toggleReportOptionKeys(items,selection,ids,checked));
  return <div class="admin-report-checklist" role="group" aria-label={label+' selection'}>
    <div class="admin-report-check-heading"><strong>{label}</strong><span>{keys.length}/{items.length} selected</span></div>
    <div class="admin-report-check-panel">
      <div class="admin-report-check-all">
        <ReportCheck label={'All '+noun} checked={all} partial={!all&&keys.length>0} disabled={!items.length} onChange={checked=>onChange(checked?'all':[])}/>
      </div>
      <div class="admin-report-check-items">
        {items.length?items.map(item=><ReportCheck key={item.key} label={item.label} checked={picked.has(item.key)} onChange={checked=>toggle([item.key],checked)}/>):<p class="admin-muted">No matching {noun}.</p>}
      </div>
      {!!types.length&&<details class="admin-report-type-checks">
        <summary>Select by machine type</summary>
        <div class="admin-report-check-items">
          {types.map(type=>{
            const ids=items.filter(item=>item.typeKey===type.key).map(item=>item.key);
            const count=ids.filter(id=>picked.has(id)).length;
            return <ReportCheck key={type.key} label={type.label} checked={ids.length>0&&count===ids.length} partial={count>0&&count<ids.length} disabled={!ids.length} onChange={checked=>toggle(ids,checked)}/>;
          })}
        </div>
      </details>}
    </div>
  </div>;
}
function PlantSelect({filters,options,onChange}){
  return <ReportChecklist label="Plants" noun="plants" items={options.plants} selection={filters.plant} onChange={value=>onChange('plant',value)}/>;
}
function MachineSelect({filters,options,onChange,includeTypes=true}){
  return <ReportChecklist label="Machines" noun="machines" items={options.machines} types={includeTypes?options.types:[]} selection={filters.machine} onChange={value=>onChange('machine',value)}/>;
}
function PeriodFilter({period,today,onChange}){
  return <>
    <div class="admin-report-field-label">Report period</div>
    <div class="admin-report-tabs" role="group" aria-label="Report period">
      {['day','month','custom'].map(mode=><button key={mode} type="button" class={period.mode===mode?'selected':''} aria-pressed={period.mode===mode} onClick={()=>onChange('mode',mode)}>{mode==='day'?'Day-wise':mode==='month'?'Month-wise':'Custom'}</button>)}
    </div>
    <div class={'admin-report-selects'+(period.mode==='custom'?' custom':'')}>
      {period.mode==='day'?<label>Date<input type="date" aria-label="Report day" value={period.day} max={today} onInput={e=>onChange('day',e.currentTarget.value)}/></label>
        :period.mode==='month'?<label>Month<input type="month" aria-label="Report month" value={period.month} max={today.slice(0,7)} onInput={e=>onChange('month',e.currentTarget.value)}/></label>
        :<><label>From date<input type="date" aria-label="Report start date" value={period.start} max={today} onInput={e=>onChange('start',e.currentTarget.value)}/></label>
        <label>To date<input type="date" aria-label="Report end date" value={period.end} min={period.start} max={today} onInput={e=>onChange('end',e.currentTarget.value)}/></label></>}
    </div>
  </>;
}
function PlantAlerts({alerts}){
  return <section class="admin-panel admin-report-results">
    <div class="admin-panel-heading"><h3>Plant alerts</h3><Bell size={19}/></div>
    {alerts.length?<div class="admin-report-alert-list">{alerts.map((a,i)=><article key={a.id||i} class="admin-report-alert">
      <div><strong>{a.text}</strong><small>{a.machineName} · {a.time}</small></div><span>{a.severity}</span>
    </article>)}</div>:<p class="admin-muted">No alerts for this selection.</p>}
  </section>;
}

export default function AdminReports({fleet,onRootBack,modalOpen=false}){
  const today=demoReportDate();
  const [period,setPeriod]=useState(()=>defaultReportPeriod(today));
  const [filters,setFilters]=useState(defaultReportFilters);
  const [detailPlantId,setDetailPlantId]=useState(null);
  const [detailMachine,setDetailMachine]=useState('all');
  const [expanded,setExpanded]=useState(false);
  const [busy,setBusy]=useState('');
  const [notice,setNotice]=useState(null);
  const rootRef=useRef(null);
  const previousScroll=useRef(0);
  const selectedPlant=fleet.plants.find(plant=>plant.id===detailPlantId);
  const effectiveFilters=selectedPlant?plantDetailFilters(selectedPlant.id,detailMachine):filters;
  const range=reportPeriodRange(period,today);
  const data={...(range?demoReportForRange(fleet,range,today):demoReportForRange(fleet,{start:'',end:''},today)),periodMode:period.mode};
  const valid=Boolean(range&&data.demoDate);
  const options=reportFilterOptions(fleet,effectiveFilters);
  const snapshot=makeAdminReportSnapshot(data,effectiveFilters,fleet);
  const summary=snapshot.summary;
  const change=(field,value)=>{setFilters(current=>updateReportFilters(current,field,value,fleet));setNotice(null);};
  const changePeriod=(field,value)=>{setPeriod(current=>({...current,[field]:value}));setNotice(null);};
  const changeMachine=(_,value)=>{setDetailMachine(value);setNotice(null);};
  const reset=()=>{if(selectedPlant)setDetailMachine('all');else setFilters(defaultReportFilters());setPeriod(defaultReportPeriod(today));setNotice(null);};
  const openPlant=id=>{
    if(busy||!fleet.plants.some(plant=>plant.id===id))return;
    previousScroll.current=rootRef.current?.closest('.admin-main')?.scrollTop||0;
    setDetailMachine('all');setDetailPlantId(id);setExpanded(false);setNotice(null);
  };
  const closePlant=()=>{
    if(busy)return;
    setDetailPlantId(null);setDetailMachine('all');setExpanded(false);setNotice(null);
  };
  useEffect(()=>{
    const scroller=rootRef.current?.closest('.admin-main');
    if(scroller)scroller.scrollTop=detailPlantId?0:previousScroll.current;
  },[detailPlantId]);
  const nativeBack=useRef(null);
  nativeBack.current=()=>{
    if(busy||modalOpen)return;
    if(expanded){setExpanded(false);return;}
    if(selectedPlant){closePlant();return;}
    onRootBack?.();
  };
  useEffect(()=>{
    if(!Capacitor.isNativePlatform())return;
    let disposed=false,listener;
    NativeApp.addListener('backButton',()=>nativeBack.current?.()).then(handle=>{
      if(disposed)handle.remove();else listener=handle;
    }).catch(error=>console.warn('Reports Back handler unavailable',error));
    return()=>{disposed=true;listener?.remove();};
  },[]);
  const exportReport=async kind=>{
    if(busy||!valid||!snapshot.rows.length)return;
    setBusy(kind);setNotice(null);
    try {
      const result=kind==='download'?await downloadAdminReport(snapshot):await shareAdminReport(snapshot);
      setNotice({ok:true,text:kind==='download'?'PDF saved / downloaded: '+result:result});
    }catch(error){
      setNotice({ok:false,text:error?.name==='AbortError'?'Share cancelled.':error.message||'Could not export the PDF. Try again.'});
    }finally{setBusy('');}
  };
  return <div class="admin-demo-reports admin-report-page" ref={rootRef}>
    {selectedPlant&&<button type="button" disabled={!!busy} class="admin-report-back" onClick={closePlant}><ArrowLeft size={18}/> All reports</button>}
    <div class="admin-section-heading admin-report-heading">
      <div class="admin-report-title"><h2>{selectedPlant?selectedPlant.name+' report':'Reports'}</h2><span class="admin-report-demo-label" title="Offline demonstration data" aria-label="Offline demo">Demo</span></div>
      <button type="button" class="admin-action admin-report-filter-toggle" aria-expanded={expanded} aria-controls="report-filter-controls" onClick={()=>setExpanded(value=>!value)}><SlidersHorizontal size={18}/> Filters</button>
    </div>
    {selectedPlant&&<section class="admin-panel admin-report-plant-identity">
      <img src={selectedPlant.image} class="admin-report-group-logo" alt={selectedPlant.client+' logo'}/>
      <div><strong>{selectedPlant.client}</strong><small>{selectedPlant.name} · {selectedPlant.district}</small><small>{selectedPlant.location}</small></div>
    </section>}
    <div class="admin-report-actions">
      <button type="button" class="admin-action" disabled={!!busy||!valid||!summary.machineCount} onClick={()=>exportReport('download')}><Download size={17}/>{busy==='download'?'Downloading…':'Download PDF'}</button>
      <button type="button" class="admin-outline" disabled={!!busy||!valid||!summary.machineCount} onClick={()=>exportReport('share')}><Share2 size={17}/>{busy==='share'?'Sharing…':'Share PDF'}</button>
    </div>
    {notice&&<p class={notice.ok?'admin-success':'admin-error'} role="status">{notice.text}</p>}
    {expanded&&<section id="report-filter-controls" class="admin-panel admin-report-filters" aria-label="Report filters">
      <div class="admin-panel-heading"><h3><SlidersHorizontal size={18}/> Report filters</h3><button type="button" class="admin-outline" disabled={!!busy} onClick={reset}>Reset</button></div>
      <fieldset disabled={!!busy} class="admin-report-filter-fields">
        <PeriodFilter period={period} today={today} onChange={changePeriod}/>
        {!range&&<p class="admin-error" role="alert">Choose a valid date or date range up to today.</p>}
        {selectedPlant?<div class="admin-report-scope-checklists"><MachineSelect filters={effectiveFilters} options={options} onChange={changeMachine}/></div>:<>
          <div class="admin-report-field-label">Report scope</div>
          <div class="admin-report-tabs" role="group" aria-label="Report filter mode">
            {[[ 'plant','Plant-wise'],['machine','Machine-wise'],['custom','Custom']].map(([key,label])=><button key={key} type="button" class={filters.mode===key?'selected':''} aria-pressed={filters.mode===key} onClick={()=>change('mode',key)}>{label}</button>)}
          </div>
          {filters.mode==='custom'&&<div class="admin-report-order" role="group" aria-label="Custom filter order">
            <button type="button" class={filters.order==='plant-first'?'selected':''} aria-pressed={filters.order==='plant-first'} onClick={()=>change('order','plant-first')}>Plant → Machine</button>
            <button type="button" class={filters.order==='machine-first'?'selected':''} aria-pressed={filters.order==='machine-first'} onClick={()=>change('order','machine-first')}>Machine → Plant</button>
          </div>}
          <div class={'admin-report-scope-checklists'+(filters.mode==='custom'?' custom':'')}>
            {filters.mode==='plant'?<PlantSelect filters={filters} options={options} onChange={change}/>
              :filters.mode==='machine'?<MachineSelect filters={filters} options={options} onChange={change}/>
              :filters.order==='plant-first'?<><PlantSelect filters={filters} options={options} onChange={change}/><MachineSelect filters={filters} options={options} onChange={change} includeTypes={false}/></>
              :<><MachineSelect filters={filters} options={options} onChange={change}/><PlantSelect filters={filters} options={options} onChange={change}/></>}
          </div>
        </>}
      </fieldset>
    </section>}
    <div class="admin-stat-grid admin-report-stats">
      <ReportStat label={selectedPlant?'Machines':'Plants'} value={valid?(selectedPlant?summary.machineCount:summary.plantCount):"—"}/>
      <ReportStat label="Running machines" value={valid?summary.running+' / '+summary.machineCount:"—"}/>
      <ReportStat label="Recorded machine tonnes" value={reportProductionLabel(summary.production)} detail={valid?summary.knownProductionCount+'/'+summary.machineCount+' readings':null}/>
      <ReportStat label="Alerts" value={valid?summary.alertCount:"—"}/>
      {selectedPlant&&<>
        <ReportStat label="Combined machine runtime" value={snapshot.durations.runtime.value} detail={valid?snapshot.durations.runtime.known+'/'+summary.machineCount+' readings':null}/>
        <ReportStat label="Combined machine downtime" value={snapshot.durations.downtime.value} detail={valid?snapshot.durations.downtime.known+'/'+summary.machineCount+' readings':null}/>
      </>}
    </div>
    <section class="admin-panel admin-report-results">
      <div class="admin-panel-heading"><h3>{selectedPlant?'Machine reports':snapshot.plantGrouped?'Plant reports':'Machine reports'}</h3><span class="admin-report-result-meta"><span role="status">{summary.machineCount} {summary.machineCount===1?'machine':'machines'}</span>{!selectedPlant&&snapshot.plantGrouped?<Factory size={20}/>:<HardDrive size={20}/>}</span></div>
      {!summary.machineCount?<div class="admin-empty"><ChartColumn size={28}/><b>No reports match the selected filters.</b><p>{!range?"Select a valid report period.":valid?"Choose a different plant or machine.":"Historical factory records are not available in this offline demo. Choose today."}</p><button type="button" class="admin-outline" disabled={!!busy} onClick={reset}>Reset filters</button></div>
        :!selectedPlant&&snapshot.plantGrouped?<div class="admin-report-group-list">{snapshot.groups.map(group=><PlantReportGroup key={group.id} group={group} onOpen={openPlant} disabled={!!busy}/>)}</div>
        :<div class="admin-report-flat-list">{snapshot.rows.map(row=><MachineReportRow key={row.plantId+'/'+row.machineId} row={row} showPlant={!selectedPlant} onOpenPlant={selectedPlant?null:openPlant} disabled={!!busy}/>)}</div>}
    </section>
    {selectedPlant&&valid&&<PlantAlerts alerts={snapshot.alerts}/>}
  </div>;
}
