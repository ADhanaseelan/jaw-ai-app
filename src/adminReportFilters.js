// Report rows and filters use the same offline demo dataset as the dashboard.
import {machineProductionSummary, runtimeSeconds} from "./adminMachineProduction.js";
export const defaultReportFilters=()=>({mode:'plant',order:'plant-first',plant:'all',machine:'all'});
// A detail report always stays inside the opened plant, even when machine filters change.
export const plantDetailFilters=(plantId,machine='all')=>({mode:'custom',order:'plant-first',plant:plantId,machine});
export const machineUnitKey=(plantId,machineId)=>'unit:'+plantId+'/'+machineId;
export const machineTypeKey=type=>'type:'+type;
const pair=(plantId,machineId)=>JSON.stringify([plantId,machineId]);

export function reportRows(data){
  const counts=new Map();
  for(const alert of data.alerts||[]){
    const id=pair(alert.plantId,alert.machineId);
    counts.set(id,(counts.get(id)||0)+1);
  }
  return (data.plants||[]).flatMap(plant=>plant.machines.map(machine=>({
    plantId:plant.id,plantName:plant.name,client:plant.client,image:plant.image,
    machineId:machine.id,machineName:machine.name,type:machine.type,state:machine.state,
    mode:machine.mode,runtime:machine.runtime,downtime:machine.downtime,
    production:typeof machine.production==='number'&&Number.isFinite(machine.production)&&machine.production>=0?machine.production:null,
    alerts:Number.isFinite(machine.alertCount)?machine.alertCount:(counts.get(pair(plant.id,machine.id))||0),
  })));
}
// "all" is dynamic; an empty selection must NEVER turn into all rows.
const selectionContains=(selection,key)=>selection==='all'||(Array.isArray(selection)?selection.includes(key):selection===key);
const machineMatches=(row,selection)=>selectionContains(selection,machineTypeKey(row.type))||selectionContains(selection,machineUnitKey(row.plantId,row.machineId));
const plantMatches=(row,selection)=>selectionContains(selection,row.plantId);

// Checklists store explicit, unique unit/plant IDs when selecting subsets.
// A machine-type checkbox selects the units of that type, not duplicate rows.
export function selectedReportOptionKeys(options,selection){
  return [...new Set(options.filter(option=>selectionContains(selection,option.key)||(option.typeKey&&selectionContains(selection,option.typeKey))).map(option=>option.key))];
}
export function toggleReportOptionKeys(options,selection,keys,checked){
  const selected=new Set(selectedReportOptionKeys(options,selection));
  const allowed=new Set(options.map(option=>option.key));
  for(const key of keys){
    if(!allowed.has(key))continue;
    checked?selected.add(key):selected.delete(key);
  }
  return options.map(option=>option.key).filter(key=>selected.has(key));
}
export function updateReportFilters(current,field,value,data){
  if(field==='mode')return {...defaultReportFilters(),mode:['plant','machine','custom'].includes(value)?value:'plant'};
  if(field==='order')return {...defaultReportFilters(),mode:'custom',order:value==='machine-first'?'machine-first':'plant-first'};
  if(field!=='plant'&&field!=='machine')return current;
  const next={...current,[field]:value};
  if(current.mode==='custom'&&((field==='plant'&&current.order==='plant-first')||(field==='machine'&&current.order==='machine-first'))){
    const dependent=field==='plant'?'machine':'plant';
    if(!data)return {...next,[dependent]:'all'}; // legacy single-select callers
    if(current[dependent]==='all')return next;
    const options=reportFilterOptions(data,next);
    // Keep valid checked children and prune incompatible ones. An empty set
    // remains empty until the user explicitly selects more.
    next[dependent]=selectedReportOptionKeys(dependent==='machine'?options.machines:options.plants,current[dependent]);
  }
  return next;
}
export function reportFilterOptions(data,filters){
  const rows=reportRows(data);
  const machineRows=filters.mode==='custom'&&filters.order==='plant-first'
    ?rows.filter(row=>plantMatches(row,filters.plant)):rows;
  const plantRows=filters.mode==='custom'&&filters.order==='machine-first'
    ?rows.filter(row=>machineMatches(row,filters.machine)):rows;
  const plantIds=new Set(plantRows.map(row=>row.plantId));
  const types=[...new Set(machineRows.map(row=>row.type))].sort();
  return {
    plants:data.plants.filter(plant=>filters.mode!=='custom'||filters.order!=='machine-first'||plantIds.has(plant.id)).map(plant=>({key:plant.id,label:plant.name+' — '+plant.client})),
    types:types.map(type=>({key:machineTypeKey(type),label:type})),
    machines:machineRows.map(row=>({key:machineUnitKey(row.plantId,row.machineId),label:row.machineName+' · '+row.plantName,typeKey:machineTypeKey(row.type)})),
  };
}
export function filteredReportRows(data,filters){
  return reportRows(data).filter(row=>
    (filters.mode==='machine'||plantMatches(row,filters.plant))
    &&(filters.mode==='plant'||machineMatches(row,filters.machine)));
}
export function summarizeReportRows(rows){
  const known=rows.filter(row=>row.production!==null);
  return {
    plantCount:new Set(rows.map(row=>row.plantId)).size,
    machineCount:rows.length,
    running:rows.filter(row=>row.state==='RUNNING').length,
    production:known.length?known.reduce((sum,row)=>sum+row.production,0):null,
    knownProductionCount:known.length,
    alertCount:rows.reduce((sum,row)=>sum+row.alerts,0),
  };
}
export function groupReportPlants(rows){
  const groups=new Map();
  for(const row of rows){
    if(!groups.has(row.plantId))groups.set(row.plantId,{id:row.plantId,name:row.plantName,client:row.client,image:row.image,rows:[]});
    groups.get(row.plantId).rows.push(row);
  }
  return [...groups.values()].map(group=>({...group,summary:summarizeReportRows(group.rows)}));
}
export function reportScopeLabel(data,filters){
  const options=reportFilterOptions(data,{...filters,plant:'all',machine:'all'});
  const labelSelection=(selection,choices,noun)=>{
    if(selection==='all')return 'All '+noun+'s';
    const keys=Array.isArray(selection)?[...new Set(selection)]:[selection];
    return keys.length?keys.map(key=>choices.find(option=>option.key===key)?.label||'Unknown '+noun).join(', '):'No '+noun+'s';
  };
  const p=labelSelection(filters.plant,options.plants,'plant');
  const m=labelSelection(filters.machine,[...options.types,...options.machines],'machine');
  if(filters.mode==='plant')return 'Plant-wise | '+p;
  if(filters.mode==='machine')return 'Machine-wise | '+m;
  return filters.order==='machine-first'?'Custom: Machine to plant | '+m+' | '+p:'Custom: Plant to machine | '+p+' | '+m;
}
export const reportProductionLabel=value=>value==null?'—':value.toLocaleString('en-IN')+' t';
export const reportMachineProductionLabel=row=>machineProductionSummary(row);
// The demo has one illustrative current-day snapshot, not stored historical data.
export function demoReportDate(now=new Date()){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(p=>[p.type,p.value]));
  return parts.year+'-'+parts.month+'-'+parts.day;
}
const validDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
export const defaultReportPeriod=today=>({mode:'day',day:today,month:today.slice(0,7),start:today,end:today});
export const reportPeriodLabel=mode=>mode==='month'?'Month-wise':mode==='custom'?'Custom dates':'Day-wise';

// Resolve inclusive calendar dates without local/UTC conversion of the user's dates.
export function reportPeriodRange(period,today){
  if(!validDate(today))return null;
  let start,end;
  if(period.mode==='day'){start=end=period.day;}
  else if(period.mode==='month'){
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(period.month||''))return null;
    start=period.month+'-01';
    if(!validDate(start)||start>today)return null;
    const last=new Date(start+'T00:00:00Z');
    last.setUTCMonth(last.getUTCMonth()+1,0);
    end=last.toISOString().slice(0,10);
    if(end>today)end=today; // current month to date
  }else if(period.mode==='custom'){start=period.start;end=period.end;}
  else return null;
  if(!validDate(start)||!validDate(end)||start>end||end>today)return null;
  return {start,end};
}
export function demoReportForRange(fleet,range,today){
  const start=range?.start??today,end=range?.end??today;
  const available=validDate(start)&&validDate(end)&&validDate(today)&&start<=today&&end===today;
  return {...fleet,plants:available?fleet.plants:[],alerts:available?fleet.alerts:[],start,end,demoDate:available?today:null,isDemo:true};
}
function durationSummary(rows,field){
  const values=rows.map(row=>runtimeSeconds(row[field])).filter(value=>value!==null);
  const total=values.reduce((sum,value)=>sum+value,0);
  const pad=value=>String(value).padStart(2,'0');
  return {value:values.length?pad(Math.floor(total/3600))+':'+pad(Math.floor(total/60)%60)+':'+pad(total%60):'—',known:values.length};
}
export function makeAdminReportSnapshot(data,filters,scopeData=data){
  const rows=filteredReportRows(data,filters);
  const machines=new Map(rows.map(row=>[pair(row.plantId,row.machineId),row]));
  const alerts=(data.alerts||[]).flatMap(alert=>{
    const machine=machines.get(pair(alert.plantId,alert.machineId));
    return machine?[{...alert,plantName:machine.plantName,machineName:machine.machineName}]:[];
  });
  return {filters:{...filters},start:data.start||null,end:data.end||null,generatedAt:data.generatedAt||null,scope:reportScopeLabel(scopeData,filters),isDemo:data.isDemo===true,demoDate:data.demoDate||null,periodMode:data.periodMode||null,rows,alerts,
    durations:{runtime:durationSummary(rows,'runtime'),downtime:durationSummary(rows,'downtime')},summary:summarizeReportRows(rows),groups:groupReportPlants(rows),
    plantGrouped:filters.mode==='plant'||(filters.mode==='custom'&&filters.order==='plant-first')};
}
