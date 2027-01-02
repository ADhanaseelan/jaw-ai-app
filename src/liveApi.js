// Production client: no demo fallback. Access token is memory-only.
import {useEffect,useState} from 'preact/hooks';
import {ADMIN_SESSION_MS,validAdminSession,adminSessionRecord,adminSessionStorage} from './adminSession.js';

function configuredUrl(){
  const raw=(import.meta.env.VITE_API_URL||'').trim();
  try{
    const u=new URL(raw);
    const local=import.meta.env.DEV&&['localhost','127.0.0.1','[::1]'].includes(u.hostname);
    if((u.protocol!=='https:'&&!(local&&u.protocol==='http:'))||u.username||u.password||u.search||u.hash||u.pathname!=='/')return '';
    return u.origin;
  }catch{return '';}
}
export const API_URL=configuredUrl();
let token=null,expire=()=>{},expiresAt=0,expiryTimer=null;
let persistence=null;
const storage=async()=>persistence||(persistence=await adminSessionStorage());
const forget=()=>{
  token=null;expiresAt=0;clearTimeout(expiryTimer);
  void storage().then(store=>store.clear()).catch(()=>{});
};
export const setExpiredHandler=fn=>{expire=fn;};
export const clearSession=forget;
const expireNow=()=>{if(!token)return;forget();expire();};
export function checkAdminSession(){
  if(token&&Date.now()>=expiresAt)expireNow();
  return !!token;
}
const activate=record=>{
  if(!validAdminSession(record,API_URL))throw Error('Admin session expired. Sign in again.');
  token=record.token;expiresAt=record.expiresAt;
  clearTimeout(expiryTimer);
  expiryTimer=setTimeout(expireNow,Math.max(0,expiresAt-Date.now()));
  expiryTimer?.unref?.();
};
export async function restoreAdminSession(){
  const store=await storage();
  let record;
  try{record=JSON.parse(await store.read()||'null');}catch{await store.clear().catch(()=>{});return null;}
  if(!record)return null;
  if(!validAdminSession(record,API_URL)){await store.clear().catch(()=>{});return null;}
  // Revalidate with backend before displaying protected Admin screens.
  let result;
  try{
    const response=await fetch(API_URL+'/api/auth/session',{
      headers:{Authorization:'Bearer '+record.token,Accept:'application/json'},
      cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)
    });
    if(response.status===401||response.status===403){await store.clear().catch(()=>{});return null;}
    if(!response.ok)throw Error('Unable to validate saved Admin session ('+response.status+').');
    result=await response.json();
  }catch(e){throw Error('Cannot verify saved Admin session. Check the network.');}
  const username=result.username||result.user;
  if(username!==record.username||result.role!==record.role){
    await store.clear().catch(()=>{});
    return null;
  }
  // Never extend the absolute ten-hour boundary on restore.
  if(!validAdminSession(record,API_URL)){await store.clear().catch(()=>{});return null;}
  activate(record);
  return {username:record.username,role:record.role,plant_id:record.plant_id};
}
export const emptyFleet=()=>({plants:[],alerts:[],performance:{day:{labels:[],production:[],runtime:[]},week:{labels:[],production:[],runtime:[]}},connected:false,today:null});
const wsUrl=path=>API_URL.replace(/^http/,'ws')+path;
const pairPath=(plant,machine)=>encodeURIComponent(plant)+'/'+encodeURIComponent(machine);

async function request(path,{method='GET',body,signal}={}){
  if(!API_URL)throw Error('API server not configured. Set VITE_API_URL to the HTTPS server and rebuild.');
  if(token&&!checkAdminSession())throw Error('Admin session expired. Sign in again.');
  const sessionToken=token;
  const headers={Accept:'application/json',...(sessionToken?{Authorization:'Bearer '+sessionToken}:{}),...(body!==undefined?{'Content-Type':'application/json'}:{})};
  const timeout=AbortSignal.timeout(10000);
  let r;
  try{r=await fetch(API_URL+path,{method,headers,body:body!==undefined?JSON.stringify(body):undefined,
    signal:signal?AbortSignal.any([signal,timeout]):timeout,cache:'no-store',redirect:'error'});}
  catch(e){if(signal?.aborted)throw e;throw Error('Cannot reach API server. Check the network and server address.');}
  if(r.status===401&&sessionToken&&sessionToken===token)expire();
  if(!r.ok){const b=await r.json().catch(()=>null);throw Error(typeof b?.detail==='string'?b.detail:'Request failed ('+r.status+'). Check the entered values.');}
  return r.json();
}
export async function signIn(username,password){
  clearSession();
  await (await storage()).clear();
  const result=await request('/api/auth/login',{method:'POST',body:{username,password,remember:false}});
  if(!result.token||!['admin','operator'].includes(result.role))throw Error('Unexpected login response');
  const account={username:result.user,role:result.role,plant_id:result.plant_id};
  const record=adminSessionRecord(API_URL,result.token,account);
  try{await (await storage()).write(JSON.stringify(record));}
  catch{
    // Do not leave a long-lived server token on a device that cannot store securely.
    await fetch(API_URL+'/api/auth/logout',{method:'POST',
      headers:{Authorization:'Bearer '+result.token},signal:AbortSignal.timeout(5000)}).catch(()=>{});
    throw Error('Secure Admin session storage unavailable. Please sign in again.');
  }
  activate(record);
  return account;
}
export async function signOut(){
  const oldToken=token;clearSession();
  if(!oldToken||!API_URL)return;
  try{await fetch(API_URL+'/api/auth/logout',{method:'POST',headers:{Authorization:'Bearer '+oldToken},redirect:'error',signal:AbortSignal.timeout(5000)});}
  catch{/* Local credentials were already discarded. */}
}

export const getMyProfile=()=>request('/api/me/profile');
export const updateMyProfile=body=>request('/api/me/profile',{method:'PATCH',body});
export const adminListActivity=()=>request('/api/admin/audit');
export const adminListApprovals=()=>request('/api/admin/approvals');
export const adminRequestUser=body=>request('/api/admin/users/requests',{method:'POST',body});
export const adminDecideApproval=(name,decision)=>request('/api/admin/approvals/'+encodeURIComponent(name)+'/decision',{method:'POST',body:{decision}});
export const adminDeleteUser=name=>request('/api/admin/users/'+encodeURIComponent(name),{method:'DELETE'});
export const adminListUsers=()=>request('/api/admin/users');
export const adminCreateUser=body=>request('/api/admin/users',{method:'POST',body});
export const adminSetUserActive=(name,active)=>request('/api/admin/users/'+encodeURIComponent(name),{method:'PATCH',body:{active}});
export const createPlant=body=>request('/api/admin/plants',{method:'POST',body});
export const createMachine=(pid,body)=>request('/api/admin/plants/'+encodeURIComponent(pid)+'/machines',{method:'POST',body});
export const rotateMachineKey=(pid,mid)=>request('/api/admin/plants/'+encodeURIComponent(pid)+'/machines/'+encodeURIComponent(mid)+'/rotate-key',{method:'POST'});
export const savePlantLocation=(pid,location)=>request('/api/admin/plants/'+encodeURIComponent(pid)+'/location',{method:'PUT',body:{location}});
export const fetchReport=(start,end,signal)=>request('/api/reports?'+new URLSearchParams({start,end}),{signal});

// Export requests use the same authenticated Admin/Operator session.
// HTTP errors are surfaced; PDF bytes are never placed in localStorage.
export async function exportRequest(path,{method='GET',body,binary=false}={}) {
  if (!API_URL || !checkAdminSession()) throw Error('Sign in to use export requests.');
  const sessionToken=token;
  let response;
  try {
    response=await fetch(API_URL+path,{method,
      headers:{Authorization:'Bearer '+sessionToken,Accept:binary?'application/pdf':'application/json',
        ...(body===undefined?{}:{'Content-Type':'application/json'})},
      body:body===undefined?undefined:JSON.stringify(body),
      signal:AbortSignal.timeout(15000),cache:'no-store',redirect:'error'});
  } catch {throw Error('Cannot reach the export-request server.');}
  if(response.status===401 && token===sessionToken)expire();
  if(!response.ok) {
    const data=await response.json().catch(()=>null);
    throw Error(response.status===404
      ? 'Export request service is not deployed on this backend yet.'
      : typeof data?.detail==='string'?data.detail:'Request failed ('+response.status+').');
  }
  return binary?response:response.json();
}


// Keep the last verified measurements visible across temporary transport outages,
// but never claim that cached telemetry is live. No values persist across logout.
export function disconnectedFleet(previous){
  return {...previous,connected:false,plants:previous.plants.map(p=>({...p,
    machines:p.machines.map(m=>({...m,state:'UNKNOWN',online:false,
      // Retain reported runtime, downtime, production and lastSeen as historical data.
      hz:null,targetHz:null,amps:null,mode:null,feeder:null,aiConfidence:null}))}))};
}
const FRESH_MS=30000;
export function staleFleet(previous,now=Date.now()){
  return {...previous,plants:previous.plants.map(p=>({...p,machines:p.machines.map(m=>{
    const at=Date.parse(m.lastSeen||'');
    return Number.isFinite(at)&&now-at>=0&&now-at<=FRESH_MS?m:
      {...m,online:false,state:'UNKNOWN',hz:null,targetHz:null,amps:null,mode:null,feeder:null,aiConfidence:null};
  })}))};
}

export function useLiveFleet(){
  const [fleet,setFleet]=useState(emptyFleet);
  const [error,setError]=useState('Connecting to server…');
  useEffect(()=>{
    let stopped=false,seq=0,ws,retryTimer,watchdog,pollTimer,pollAbort;
    let retry=0,lastSocket=0,fetchSeq=0;
    const freshSocket=()=>Date.now()-lastSocket<4500;
    const clearTimers=()=>{clearTimeout(retryTimer);clearTimeout(watchdog);clearTimeout(pollTimer);};
    const releaseSocket=()=>{
      ++seq;clearTimeout(watchdog);
      const old=ws;ws=null;
      if(old){old.onclose=null;old.onmessage=null;old.onerror=null;try{old.close();}catch{}}
    };
    const showOffline=(message)=>{
      setFleet(previous=>disconnectedFleet(previous));
      setError(message);
    };
    const schedulePoll=()=>{
      clearTimeout(pollTimer);
      if(!stopped&&!document.hidden)pollTimer=setTimeout(poll,5000);
    };
    async function poll(){
      if(stopped||document.hidden||!checkAdminSession())return;
      if(pollAbort)return; // One in-flight REST request only.
      const session=token,controller=new AbortController();
      const generation=++fetchSeq;
      pollAbort=controller;
      try{
        const data=await request('/api/live',{signal:controller.signal});
        if(stopped||document.hidden||session!==token||generation!==fetchSeq)return;
        if(!Array.isArray(data?.plants))throw Error('Invalid plant snapshot');
        // A newer WebSocket snapshot wins an in-flight REST response.
        if(!freshSocket()){setFleet(staleFleet(data));setError('');}
      }catch(e){
        if(!stopped&&!document.hidden&&!controller.signal.aborted&&!freshSocket()){
          showOffline('Connection interrupted. Showing last readings; retrying…');
        }
      }finally{
        if(pollAbort===controller)pollAbort=null;
        schedulePoll();
      }
    }
    const lose=()=>{
      if(stopped||document.hidden)return;
      releaseSocket();
      if(!pollAbort)void poll(); // REST fallback immediately, no 8s blank dashboard.
      showOffline('Reconnecting… Last readings retained.');
      clearTimeout(retryTimer);
      retryTimer=setTimeout(connect,Math.min(1000*2**retry++,15000));
    };
    function connect(){
      if(stopped||document.hidden||!checkAdminSession())return;
      clearTimeout(retryTimer);releaseSocket();
      const id=seq;
      try{ws=new WebSocket(wsUrl('/ws/app'));}catch{lose();return;}
      const arm=()=>{
        clearTimeout(watchdog);
        watchdog=setTimeout(()=>{if(id===seq&&!document.hidden)lose();},12000);
      };
      arm();
      ws.onopen=()=>{if(!stopped&&id===seq&&token)ws.send(JSON.stringify({token}));};
      ws.onmessage=e=>{
        if(stopped||id!==seq||document.hidden)return;
        try{
          const parsed=JSON.parse(e.data);
          if(parsed.type!=='snapshot'||!Array.isArray(parsed.data?.plants))throw Error('Invalid snapshot');
          retry=0;lastSocket=Date.now();arm();
          setFleet(staleFleet(parsed.data));setError('');
          pollAbort?.abort();
        }catch{lose();}
      };
      ws.onclose=e=>{
        if(stopped||id!==seq||document.hidden)return;
        if(e.code===4401){expire();return;}
        lose();
      };
      ws.onerror=()=>{if(id===seq&&!document.hidden)lose();};
    }
    function suspend(){
      clearTimers();
      pollAbort?.abort();pollAbort=null;
      releaseSocket();lastSocket=0;
      setFleet(disconnectedFleet);
    }
    function resume(){
      if(stopped||document.hidden||!checkAdminSession())return;
      clearTimers();releaseSocket();lastSocket=0;retry=0;
      setFleet(disconnectedFleet);setError('Refreshing live readings…');
      void poll();connect();
    }
    const visibility=()=>{if(document.hidden)suspend();else resume();};
    const pageShow=()=>{if(!document.hidden)resume();};
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('pageshow',pageShow);
    resume();
    return()=>{
      stopped=true;clearTimers();pollAbort?.abort();releaseSocket();
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('pageshow',pageShow);
    };
  },[]);
  return {fleet,error};
}

// A new WebSocket is opened only for the selected plant/machine pair. Old URLs
// and sockets are revoked on route changes, offline notices, logout and unmount.
export function useMachineCamera(plantId,machineId){
  const key=plantId+'/'+machineId;
  const [frame,setFrame]=useState(null);
  useEffect(()=>{
    let stopped=false,ws,retryTimer,expiry,url;
    const clear=()=>{clearTimeout(expiry);if(url)URL.revokeObjectURL(url);url=null;setFrame(null);};
    const connect=()=>{
      if(stopped||!checkAdminSession())return;
      ws=new WebSocket(wsUrl('/ws/camera/'+pairPath(plantId,machineId)));
      ws.binaryType='blob';
      ws.onopen=()=>{if(!stopped)ws.send(JSON.stringify({token}));};
      ws.onmessage=e=>{
        if(stopped)return;
        if(typeof e.data==='string'){
          try{if(JSON.parse(e.data).online===false)clear();}catch{clear();}
          return;
        }
        if(url)URL.revokeObjectURL(url);
        url=URL.createObjectURL(new Blob([e.data],{type:'image/jpeg'}));
        setFrame({key,url});clearTimeout(expiry);expiry=setTimeout(clear,6000);
      };
      ws.onclose=e=>{if(stopped)return;clear();if(e.code===4401){if(!stopped)expire();return;}if(e.code!==4403)retryTimer=setTimeout(connect,2500);};
    };
    setFrame(null);if(token&&plantId&&machineId)connect();
    return()=>{stopped=true;clearTimeout(retryTimer);clearTimeout(expiry);if(url)URL.revokeObjectURL(url);ws?.close();};
  },[plantId,machineId]);
  return frame?.key===key?frame.url:null;
}
