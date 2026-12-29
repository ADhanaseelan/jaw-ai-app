import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

test('authenticated REST and WebSocket snapshots use the original source fields, preserve stale state and isolate sessions', async () => {
  process.env.VITE_API_URL = 'https://factory-test.invalid';
  const server = await createServer({server:{middlewareMode:true},appType:'custom',optimizeDeps:{noDiscovery:true},logLevel:'silent'});
  let forbidden = false;
  let unauthorized = false;
  const stored = new Map();
  const issued = Math.floor(Date.now()/1000);
  const signed = Buffer.from(JSON.stringify({u:'admin',iat:issued,e:issued+1728000,sid:'a'.repeat(43)})).toString('base64url')+'.signed';
  let revoked = false;
  
  const requests = [];
  globalThis.localStorage = {getItem:k=>stored.get(k)??null,setItem:(k,v)=>stored.set(k,v),removeItem:k=>stored.delete(k)};
  globalThis.sessionStorage = globalThis.localStorage;
  const dataset = data => ({success:true,data});
  const source = {available:true,gateway_online:true,camera_online:false,last_synced:new Date().toISOString(),age_seconds:6,data:{
    live:dataset({connection:{online:true},crusher:{status:'RUNNING'},vfd:{commandHz:43,manualHz:43}}),
    analytics:dataset({runtimeAvailable:true,runtimeSec:2123,downtimeAvailable:true,downtimeSec:4107,productionAvailable:true,outputT:40.4}),
    oee:dataset({availability_pct:34,performance_pct:45,quality_pct:100,oee_pct:15}),
    vfd:dataset({connected:false}),
    alerts:dataset([{id:1,time:'2026-12-22T06:00:00Z',title:'Original plant warning',severity:'warning'}])
  }};
  const simulated = {live:{},machine:{},online:{plc:true},alerts:[],reasons:[],simulated:true};
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url,opts) => {
    requests.push({url,auth:opts.headers?.Authorization, body:opts.body});
    if(url.endsWith('/api/auth/login')) { revoked=false; return Response.json({token:signed,user:'admin',role:'admin'}); }
    if(url.endsWith('/api/auth/session')) return revoked ? Response.json({detail:'Signed out'},{status:401}) : Response.json({user:'admin',role:'admin',issued_at:issued,expires_at:issued+1728000});
    if(url.endsWith('/api/auth/logout')) { revoked=true; return new Response(null,{status:204}); }
    if(url.endsWith('/api/cloud/latest')) return unauthorized?Response.json({detail:'Please sign in again'},{status:401}):forbidden?Response.json({detail:'Plant access denied'},{status:403}):Response.json(source);
    if(url.includes('/api/reports?')) return Response.json({plants:[{id:'Plant1',name:'Plant 1',machines:[{id:'Crusher-01',name:'Crusher 01',hasReadings:true,production:40.4,runtime:'00:35:23',downtime:'01:08:27'}]}],alerts:[]});
    if(url.includes('/api/cloud/reports?')) return Response.json({source:'plant_snapshots',rows:[],totals:{tonnes:null,run:null,down:null},reasons:[]});
    if(url.endsWith('/api/live')) return Response.json({plants:[]});
    throw Error('Unexpected request');
  };
  try {
    const api=await server.ssrLoadModule('/src/api.js');
    const {live,status,alerts}=await server.ssrLoadModule('/src/data.js');
    assert.equal(api.API_URL,'https://factory-test.invalid');
    await api.login('admin','test-password',false);
    assert.throws(()=>api.applySnapshot(simulated),/simulator/);
    const legacy = {...simulated, simulated:false, alerts:[{time:'09:52',name:'Old engine demo',type:'Alarm',id:123}]};
    assert.equal(api.applySnapshot(legacy),'legacy');
    assert.deepEqual(alerts,[]);
    assert.equal(status.alertsReady,false);

    assert.equal(await api.refresh(),'cloud');
    assert.equal(requests.at(-1).auth,'Bearer '+signed);
    assert.equal(live.runtime,'00:35:23');
    assert.equal(live.downtime,'01:08:27');
    assert.equal(live.manualHz,43);
    assert.equal(live.tonnes,40.4);
    assert.equal(status.alertsReady,true);
    assert.deepEqual(alerts.map(a=>a[1]),['Original plant warning']);
    // A temporarily failed plant alerts endpoint must not fall back to the engine.
    api.applySnapshot({source:{...source,data:{...source.data,alerts:{success:false}}},role:'admin'});
    assert.deepEqual(alerts,[]);
    assert.equal(status.alertsReady,false);
    assert.equal(api.applySnapshot(legacy),'legacy-skipped');
    assert.deepEqual(alerts,[]);
    api.applySnapshot({source,role:'admin'});
    assert.deepEqual(alerts.map(a=>a[1]),['Original plant warning']);

    const report = await api.getReportData('Day','2026-12-21','2026-12-21');
    assert.equal(report.source,'plant_snapshots');
    assert.equal(requests.at(-1).auth,'Bearer '+signed);
    assert.match(requests.at(-1).url,/api\/reports\?/);
    assert.equal(report.rows.length,1);
    assert.equal(report.totals.tonnes,40.4);
    assert.equal(status.siteOnline,true);
    // A connected gateway can send a recent camera preview while its machine
    // telemetry is still catching up. Neither implies live crusher data.
    assert.equal(api.applySnapshot({source:{...source,gateway_connected:true,gateway_online:false,camera_online:true,age_seconds:600},role:'admin'}),'cloud');
    assert.equal(status.siteOnline,true);
    assert.equal(status.machineDataStale,true);
    assert.equal(status.online.camera,true);
    assert.equal(live.crusherState,'RUNNING');
    assert.equal(api.applySnapshot({source:{...source,gateway_connected:false,gateway_online:false},role:'admin'}),'cloud');
    assert.equal(status.siteOnline,false);
    assert.equal(api.applySnapshot({source,role:'admin'}),'cloud');
    assert.equal(api.applySnapshot(simulated),'legacy-skipped');
    api.markTransportOffline('Network interrupted');
    assert.equal(status.siteOnline,false);
    assert.equal(status.machineDataStale,true);
    assert.equal(live.crusherState,'RUNNING');
    assert.equal(live.tonnes,40.4);
    assert.equal(live.hz,null);
    assert.throws(()=>api.applySnapshot({type:'snapshot',data:{plants:[]}}),/Incompatible backend/);
    forbidden=true;
    await assert.rejects(api.refresh(),/Plant access denied/);
    assert.ok(requests.at(-1).url.endsWith('/api/cloud/latest'));
    await api.clearSession();
    assert.equal(live.tonnes,null);
    assert.equal(status.cloudMode,false);
    assert.equal(alerts.length,0);
    forbidden=false;
    await api.login('admin','test-password',true);
    assert.equal(JSON.parse(requests.at(-1).body).remember,true);
    assert.equal(await api.restoreSession(),'admin');
    assert.equal(api.getSessionExpiry(),(issued+1728000)*1000);
    assert.equal(await api.logoutSession(),true);
    assert.equal(revoked,true);
    assert.equal(await api.restoreSession(),null);
    assert.equal([...stored.values()].some(v=>v.includes('test-password')),false);
    await api.login('admin','test-password',false);
    assert.equal(JSON.parse(requests.at(-1).body).remember,false);
    assert.equal(await api.restoreSession(),null);
    await api.login('admin','test-password',true);
    let cleared;
    api.setExpiredHandler(()=>{cleared=api.clearSession()});
    unauthorized=true;
    await assert.rejects(api.refresh(),/Please sign in again/);
    await cleared;
    assert.equal(await api.restoreSession(),null);
  } finally { globalThis.fetch=originalFetch;delete process.env.VITE_API_URL;await server.close(); }
});

