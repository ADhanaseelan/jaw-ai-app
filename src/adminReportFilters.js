// Reports are derived from authorized live/history API snapshots.
export const defaultReportFilters=()=>({mode:'plant',order:'plant-first',plant:'all',machine:'all'});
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
    production:typeof machine.production==='number'&&Number.isFinite(machine.production)?machine.production:null,
    alerts:Number.isFinite(machine.alertCount)?machine.alertCount:(counts.get(pair(plant.id,machine.id))||0),
  })));
}
const machineMatches=(row,key)=>key==='all'||key===machineTypeKey(row.type)||key===machineUnitKey(row.plantId,row.machineId);
const plantMatches=(row,key)=>key==='all'||row.plantId===key;

export function updateReportFilters(current,field,value){
  if(field==='mode')return {...defaultReportFilters(),mode:['plant','machine','custom'].includes(value)?value:'plant'};
  if(field==='order')return {...defaultReportFilters(),mode:'custom',order:value==='machine-first'?'machine-first':'plant-first'};
  if(field==='plant')return {...current,plant:value,...(current.mode==='custom'&&current.order==='plant-first'?{machine:'all'}:{})};
  if(field==='machine')return {...current,machine:value,...(current.mode==='custom'&&current.order==='machine-first'?{plant:'all'}:{})};
  return current;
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
    plants:data.plants.filter(plant=>plantIds.has(plant.id)).map(plant=>({key:plant.id,label:plant.name+' — '+plant.client})),
    types:types.map(type=>({key:machineTypeKey(type),label:type})),
    machines:machineRows.map(row=>({key:machineUnitKey(row.plantId,row.machineId),label:row.machineName+' · '+row.plantName})),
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
  const p=options.plants.find(option=>option.key===filters.plant)?.label||(filters.plant==='all'?'All plants':'Unknown plant');
  const m=[...options.types,...options.machines].find(option=>option.key===filters.machine)?.label||(filters.machine==='all'?'All machines':'Unknown machine');
  if(filters.mode==='plant')return 'Plant-wise | '+p;
  if(filters.mode==='machine')return 'Machine-wise | '+m;
  return filters.order==='machine-first'?'Custom: Machine to plant | '+m+' | '+p:'Custom: Plant to machine | '+p+' | '+m;
}
export const reportProductionLabel=value=>value===null?'—':value.toLocaleString('en-IN')+' t';
export function makeAdminReportSnapshot(data,filters){
  const rows=filteredReportRows(data,filters);
  const selectedMachines=new Set(rows.map(row=>pair(row.plantId,row.machineId)));
  const alerts=(data.alerts||[]).filter(alert=>selectedMachines.has(pair(alert.plantId,alert.machineId))).map(alert=>{
    const row=rows.find(row=>row.plantId===alert.plantId&&row.machineId===alert.machineId);
    return {id:alert.id,text:alert.text||'Alert',plantName:row?.plantName||'Unknown plant',
      machineName:row?.machineName||'Unknown machine',time:alert.time||alert.timestamp||'-',
      severity:alert.severity||'Info'};
  });
  return {filters:{...filters},start:data.start||null,end:data.end||null,generatedAt:data.generatedAt||null,scope:reportScopeLabel(data,filters),rows,alerts,summary:summarizeReportRows(rows),groups:groupReportPlants(rows),
    plantGrouped:filters.mode==='plant'||(filters.mode==='custom'&&filters.order==='plant-first')};
}
