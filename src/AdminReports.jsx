import { useEffect,useState } from 'preact/hooks';
import { ChartColumn, Download, Share2, SlidersHorizontal, Factory, HardDrive, Clock3, Bell } from 'lucide-preact';
import { defaultReportFilters, updateReportFilters, reportFilterOptions, makeAdminReportSnapshot, reportProductionLabel } from './adminReportFilters.js';
import { downloadAdminReport, shareAdminReport } from './adminReportExport.js';
import './admin-reports.css';
import {fetchReport,emptyFleet} from './liveApi.js';

function ReportStat({label,value,detail}){
  return <article class="admin-stat admin-report-stat"><span class="admin-stat-label">{label}</span><strong>{value}</strong>{detail&&<small class="admin-stat-sub">{detail}</small>}</article>;
}
const statusClass=state=>state==='RUNNING'?'running':state==='STOPPED'?'stopped':state==='MAINTENANCE'?'maintenance':'unknown';
const statusText=state=>state==='RUNNING'?'Running':state==='STOPPED'?'Stopped':state==='MAINTENANCE'?'Maintenance':'Unknown';

function MachineReportRow({row,showPlant}){
  return <article class="admin-report-machine">
    <div class="admin-report-machine-top">
      <span class="admin-report-machine-icon"><HardDrive size={19}/></span>
      <div class="admin-report-machine-title"><strong>{row.machineName}</strong><small>{showPlant?row.plantName+' · '+row.client:row.type}</small>{showPlant&&<small>{row.type}</small>}</div>
      <span class={'admin-report-state '+statusClass(row.state)}>{statusText(row.state)}</span>
    </div>
    <div class="admin-report-machine-metrics">
      <span><Clock3 size={13}/><span>Runtime <b>{row.runtime||'—'}</b></span></span>
      <span><Clock3 size={13}/><span>Downtime <b>{row.downtime||'—'}</b></span></span>
      <span><ChartColumn size={13}/><span>Production <b>{reportProductionLabel(row.production)}</b></span></span>
      <span><Bell size={13}/><span>Alerts <b>{row.alerts}</b></span></span>
    </div>
  </article>;
}
function PlantReportGroup({group}){
  return <article class="admin-report-group">
    <div class="admin-report-group-head">
      <img src={group.image} class="admin-report-group-logo" alt={group.client+' logo'} loading="lazy"/>
      <div><strong>{group.name} · {group.client}</strong><small>{group.summary.running}/{group.summary.machineCount} running · {reportProductionLabel(group.summary.production)} · {group.summary.alertCount} alerts</small></div>
    </div>
    <div class="admin-report-machine-list">{group.rows.map(row=><MachineReportRow key={row.plantId+'/'+row.machineId} row={row}/>)}</div>
  </article>;
}
function PlantSelect({filters,options,onChange,label='Plant'}){
  return <label>{label}<select aria-label={label} value={filters.plant} onChange={e=>onChange('plant',e.currentTarget.value)}>
    <option value="all">All plants</option>{options.plants.map(item=><option key={item.key} value={item.key}>{item.label}</option>)}
  </select></label>;
}
function MachineSelect({filters,options,onChange,includeTypes=true}){
  return <label>{includeTypes?'Machine / type':'Machine'}<select aria-label="Machine report filter" value={filters.machine} onChange={e=>onChange('machine',e.currentTarget.value)}>
    <option value="all">All machines</option>
    {includeTypes&&options.types.length>0&&<optgroup label="Machine types">{options.types.map(item=><option value={item.key} key={item.key}>{item.label}</option>)}</optgroup>}
    {options.machines.length>0&&<optgroup label="Individual machines">{options.machines.map(item=><option value={item.key} key={item.key}>{item.label}</option>)}</optgroup>}
  </select></label>;
}

export default function AdminReports({fleet}){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(p=>[p.type,p.value]));
  const today=fleet.today||parts.year+'-'+parts.month+'-'+parts.day;
  const [range,setRange]=useState(null);
  const [start,setStart]=useState(today);
  const [end,setEnd]=useState(today);
  const [historical,setHistorical]=useState(null);
  const [historyError,setHistoryError]=useState('');
  const [loading,setLoading]=useState(false);
  const [refresh,setRefresh]=useState(0);
  useEffect(()=>{
    if(!range)return;
    const controller=new AbortController();
    setLoading(true);setHistorical(null);setHistoryError('');
    fetchReport(range.start,range.end,controller.signal).then(result=>{
      if(!controller.signal.aborted){setHistorical(result);setLoading(false);}
    }).catch(error=>{if(!controller.signal.aborted){setHistoryError(error.message);setLoading(false);}});
    return()=>controller.abort();
  },[range,refresh]);
  const data=range?(historical||emptyFleet()):fleet;
  const valid=range?Boolean(historical)&&!loading:fleet.connected;

  const [filters,setFilters]=useState(defaultReportFilters);
  const [expanded,setExpanded]=useState(false);
  const [busy,setBusy]=useState('');
  const [notice,setNotice]=useState(null);
  const options=reportFilterOptions(data,filters);
  const snapshot=makeAdminReportSnapshot(data,filters);
  const summary=snapshot.summary;
  const change=(field,value)=>{setFilters(current=>updateReportFilters(current,field,value));setNotice(null);};
  const reset=()=>{setFilters(defaultReportFilters());setRange(null);setStart(today);setEnd(today);setNotice(null);setHistoryError('');setLoading(false);};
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
  return <div class="admin-live-reports admin-report-page">
    <div class="admin-section-heading admin-report-heading">
      <div><h2>Reports</h2></div>
      <button type="button" class="admin-action admin-report-filter-toggle" aria-expanded={expanded} aria-controls="report-filter-controls" onClick={()=>setExpanded(value=>!value)}><SlidersHorizontal size={18}/> Filters</button>
    </div>
    <div class="admin-report-actions">
      <button type="button" class="admin-action" disabled={!!busy||!valid||!summary.machineCount} onClick={()=>exportReport('download')}><Download size={17}/>{busy==='download'?'Downloading…':'Download PDF'}</button>
      <button type="button" class="admin-outline" disabled={!!busy||!valid||!summary.machineCount} onClick={()=>exportReport('share')}><Share2 size={17}/>{busy==='share'?'Sharing…':'Share PDF'}</button>
    </div>
    {notice&&<p class={notice.ok?'admin-success':'admin-error'} role="status">{notice.text}</p>}
    {expanded&&<section id="report-filter-controls" class="admin-panel admin-report-filters" aria-label="Report filters">
      <div class="admin-panel-heading"><h3><SlidersHorizontal size={18}/> Report filters</h3><button type="button" class="admin-outline" disabled={!!busy} onClick={reset}>Reset</button></div>
      <fieldset disabled={!!busy} class="admin-report-filter-fields">
        <div class="admin-report-selects custom">
          <label>From date<input aria-label="Report start date" type="date" value={start} max={today} onInput={e=>setStart(e.currentTarget.value)}/></label>
          <label>To date<input aria-label="Report end date" type="date" value={end} min={start} max={today} onInput={e=>setEnd(e.currentTarget.value)}/></label>
        </div>
        <button type="button" class="admin-outline" disabled={!start||!end||end<start||end>today} onClick={()=>{setFilters(defaultReportFilters());setNotice(null);setHistorical(null);setHistoryError('');setRange({start,end});setRefresh(n=>n+1);}}>Apply date range</button>
        <div class="admin-report-tabs" role="group" aria-label="Report filter mode">
          {[[ 'plant','Plant-wise'],['machine','Machine-wise'],['custom','Custom']].map(([key,label])=><button key={key} type="button" class={filters.mode===key?'selected':''} aria-pressed={filters.mode===key} onClick={()=>change('mode',key)}>{label}</button>)}
        </div>
        {filters.mode==='custom'&&<div class="admin-report-order" role="group" aria-label="Custom filter order">
          <button type="button" class={filters.order==='plant-first'?'selected':''} aria-pressed={filters.order==='plant-first'} onClick={()=>change('order','plant-first')}>Plant → Machine</button>
          <button type="button" class={filters.order==='machine-first'?'selected':''} aria-pressed={filters.order==='machine-first'} onClick={()=>change('order','machine-first')}>Machine → Plant</button>
        </div>}
        <div class={'admin-report-selects'+(filters.mode==='custom'?' custom':'')}>
          {filters.mode==='plant'?<PlantSelect filters={filters} options={options} onChange={change}/>
            :filters.mode==='machine'?<MachineSelect filters={filters} options={options} onChange={change}/>
            :filters.order==='plant-first'?<><PlantSelect filters={filters} options={options} onChange={change}/><MachineSelect filters={filters} options={options} onChange={change} includeTypes={false}/></>
            :<><MachineSelect filters={filters} options={options} onChange={change}/><PlantSelect filters={filters} options={options} onChange={change}/></>}
        </div>
      </fieldset>
    </section>}
    {loading&&<p class="admin-muted" role="status">Loading authorized report…</p>}
    {historyError&&<p class="admin-error" role="alert">{historyError}</p>}
    {!range&&!fleet.connected&&<p class="admin-error" role="status">Live telemetry unavailable. Reconnect before exporting.</p>}
    <div class="admin-report-scope" role="status"><span>{snapshot.scope.replaceAll(' | ',' · ')} · {range?range.start+' to '+range.end:today}</span><b>{summary.machineCount} machines</b></div>
    <div class="admin-stat-grid admin-report-stats">
      <ReportStat label="Plants" value={summary.plantCount}/>
      <ReportStat label={range?"Reported running":"Running machines"} value={summary.running+' / '+summary.machineCount}/>
      <ReportStat label="Machine production" value={reportProductionLabel(summary.production)} detail={summary.knownProductionCount+'/'+summary.machineCount+' readings'}/>
      <ReportStat label="Alerts" value={valid?summary.alertCount:"—"}/>
    </div>
    <section class="admin-panel admin-report-results">
      <div class="admin-panel-heading"><h3>{snapshot.plantGrouped?'Plant reports':'Machine reports'}</h3>{snapshot.plantGrouped?<Factory size={20}/>:<HardDrive size={20}/>}</div>
      {!summary.machineCount?<div class="admin-empty"><ChartColumn size={28}/><b>No reports match the selected filters.</b><p>{loading?"Loading report…":valid?"Choose a different plant, machine or date.":"Connect to the server and load a report."}</p><button type="button" class="admin-outline" onClick={reset}>Reset filters</button></div>
        :snapshot.plantGrouped?<div class="admin-report-group-list">{snapshot.groups.map(group=><PlantReportGroup key={group.id} group={group}/>)}</div>
        :<div class="admin-report-flat-list">{snapshot.rows.map(row=><MachineReportRow key={row.plantId+'/'+row.machineId} row={row} showPlant/>)}</div>}
    </section>
  </div>;
}
