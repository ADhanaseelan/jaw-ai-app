// Talks to the backend. With no VITE_API_URL the app runs as a demo with sample data.
import { useEffect, useState } from 'preact/hooks';
import { alerts, live, machine, reasons, status, resetLiveState } from './data';
import { setRange } from './reportData';
import { applyCloudData } from './cloudMapper';
import { isFleet,scopeFleet,choicesFor,mapFleet,oneDay,combineDays } from './plantFleetAdapter.js';
import { makeSessionPersistence } from './sessionPersistence.js';
import { sessionClaims, validSession } from './sessionStore.js';
import { createCameraPreviewStore } from './cameraPreview.js';

function configuredOrigin() {
  const raw = (import.meta.env.VITE_API_URL || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    const debugLocal = (import.meta.env.DEV || import.meta.env.MODE === 'local-test') && url.protocol === 'http:';
    if ((url.protocol !== 'https:' && !debugLocal) || url.username || url.password ||
        url.pathname !== '/' || url.search || url.hash) throw Error();
    return url.origin;
  } catch { throw Error('Factory Live requires a valid HTTPS server origin.'); }
}
export const API_URL = configuredOrigin();

let token = null, expiresAt = 0, expiryTimer = null;
let assignedPlant=null, fleetData=null, selectedMachine='';
export const getUserMachineChoices=()=>choicesFor(fleetData);
export const getUserSelectedMachine=()=>selectedMachine;
export function chooseUserMachine(key){
  if(!getUserMachineChoices().some(x=>x.key===key))return false;
  selectedMachine=key;
  applyFleet(fleetData);
  window.dispatchEvent(new Event('jaw-machine-selected'));
  return true;
}
let onExpired = () => {};
const persistence = makeSessionPersistence(API_URL);
const cameraPreview = createCameraPreviewStore();

const localReset = () => {
  token = null;
  expiresAt = 0;
  clearTimeout(expiryTimer);
  cameraPreview.clear();
  assignedPlant=null;fleetData=null;selectedMachine='';
  resetLiveState();
};
export function clearSession() {
  localReset();
  return persistence.clear();
}
function expireNow() {
  if (!token) return;
  localReset();
  // The UI can never retain the expired dashboard, even if storage cleanup fails.
  void persistence.clear().catch(() => {});
  onExpired();
}
function validActive() {
  if (token && Date.now() >= expiresAt) expireNow();
  return Boolean(token);
}
function activate(record) {
  if (!validSession(record, API_URL)) throw Error('Session expired. Sign in again.');
  token = record.token;
  expiresAt = record.expiresAt;
  status.role = record.role ?? null;
  assignedPlant=record.plantId||null;
  clearTimeout(expiryTimer);
  expiryTimer = setTimeout(expireNow, Math.max(0, expiresAt - Date.now()));
  expiryTimer?.unref?.(); // Node tests only; harmless in a browser.
}
export const getSessionExpiry = () => expiresAt || null;
export const checkSessionExpiry = validActive;
export const setExpiredHandler = handler => { onExpired = handler; };

async function request(path, options = {}) {
  if (!API_URL) throw Error('Factory server not configured.');
  const {bearer, notifyExpiry = true, ...fetchOptions} = options;
  if (bearer === undefined && token && !validActive()) throw Error('Your session has expired.');
  const session = bearer === undefined ? token : bearer;
  let reply;
  try {
    reply = await fetch(API_URL + path, {
      ...fetchOptions,
      cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
      headers: { ...(session && { Authorization: 'Bearer ' + session }),
        ...(fetchOptions.body && { 'Content-Type': 'application/json' }) },
      signal: fetchOptions.signal ? AbortSignal.any([fetchOptions.signal, AbortSignal.timeout(6000)]) : AbortSignal.timeout(6000),
    });
  } catch (error) {
    if (fetchOptions.signal?.aborted) throw error;
    throw new Error('Cannot reach the server. Check the Wi-Fi and the server address.');
  }
  if (notifyExpiry && reply.status === 401 && session && session === token) expireNow();
  if (!reply.ok) {
    const detail = await reply.json().then(b => b.detail).catch(() => null);
    const error = new Error(typeof detail === 'string' ? detail : 'Server error ' + reply.status);
    error.status = reply.status;
    throw error;
  }
  if (bearer === undefined && session && (session !== token || !validActive())) throw Error('Session changed. Sign in again.');
  return reply;
}

export async function restoreSession() {
  const record = await persistence.restore();
  if (!record) return null;
  // Validate the remembered token with the server before displaying protected pages.
  try {
    const reply = await request('/api/auth/session', {bearer: record.token, notifyExpiry: false});
    const result = await reply.json();
    if (result.user !== record.user || result.expires_at * 1000 !== record.expiresAt ||
        !['admin','operator'].includes(result.role)) {
      await persistence.clear();
      throw new Error('Invalid remembered session.');
    }
    activate({...record, role:result.role, plantId:result.plant_id||record.plantId||null});
    return result.user;
  } catch (error) {
    if ([401,403].includes(error.status)) {
      await persistence.clear();
      return null;
    }
    // A transient outage does not destroy an otherwise valid remembered token.
    throw error;
  }
}

export async function login(username, password, remember) {
  await clearSession();
  const reply = await request('/api/auth/login', {method:'POST', body:JSON.stringify({username,password,remember})});
  const body = await reply.json();
  const claims = sessionClaims(body.token);
  if (!claims || claims.user !== body.user || !['admin','operator'].includes(body.role))
    throw new Error('The server must be updated to support secure 20-day sessions.');
  const record = {origin:API_URL, token:body.token, user:body.user, role:body.role, plantId:body.plant_id||null, expiresAt:claims.expiresAt};
  // The backend's fixed-duration session is independent of the Remember switch.
  if (remember) {
    try {
      await persistence.save(record);
    } catch {
      await persistence.clear().catch(() => {});
      await request('/api/auth/logout', {method:'POST',bearer:body.token,notifyExpiry:false}).catch(() => {});
      throw new Error('Cannot remember sign-in on this device. Try again or turn off Remember me.');
    }
  }
  activate(record);
  return body.user;
}

export async function logoutSession() {
  const previous = token;
  // Stop UI access immediately, even if network revocation fails.
  const cleared = clearSession().then(() => null, error => error);
  let revoked = true;
  if (previous && API_URL) {
    try {
      await request('/api/auth/logout', {method:'POST',bearer:previous,notifyExpiry:false});
    } catch (error) { revoked = error.status === 401; }
  }
  const failure = await cleared;
  if (failure) throw failure;
  return revoked;
}

// The installed User App session authorizes only this operator's export inbox.
export async function listOperatorExportRequests(){
  return (await request('/api/export-requests')).json();
}
export async function rejectOperatorExportRequest(id){
  return (await request('/api/export-requests/'+encodeURIComponent(id)+'/reject',{method:'POST'})).json();
}
export async function approveOperatorExportRequest(id,pdf_base64){
  return (await request('/api/export-requests/'+encodeURIComponent(id)+'/approve',{
    method:'POST',body:JSON.stringify({pdf_base64})})).json();
}

export const getReportData = async (mode,start,end,signal) => {
  const startMs=Date.parse(start+'T00:00:00Z'),endMs=Date.parse(end+'T00:00:00Z');
  const count=(endMs-startMs)/86400000+1;
  if(!Number.isInteger(count)||count<1||count>93)throw Error('Choose a report range of at most 93 days.');
  const rows=[],machineKey=selectedMachine;
  for(let i=0;i<count;i+=5){
    const dates=Array.from({length:Math.min(5,count-i)},(_,n)=>
      new Date(startMs+(i+n)*86400000).toISOString().slice(0,10));
    const batch=await Promise.all(dates.map(async day=>{
      const query=new URLSearchParams({start:day,end:day});
      const value=await (await request('/api/reports?'+query,{signal})).json();
      return oneDay(scopeFleet(value,status.role,assignedPlant),machineKey,day);
    }));
    rows.push(...batch);
  }
  return combineDays(rows);
};

export async function saveSettings(values) {
  await request('/api/settings', { method: 'PUT', body: JSON.stringify(values) });
  await refresh();
}

export function isCloudSnapshot(source) {
  return Boolean(source && typeof source.gateway_online === 'boolean' &&
    source.data && typeof source.data === 'object' && !Array.isArray(source.data));
}

function applyCloud(source, role) {
  if (!isCloudSnapshot(source)) throw new Error('Unexpected factory cloud response. Check the user-app backend URL.');
  applyCloudData(source);
  status.receivedSnapshot = true;
  status.role = role ?? status.role;
  if (!source.available && !source.data.live?.success) {
    status.error = 'Waiting for factory data. Check the plant PC cloud gateway.';
  }
  // Camera playback is independent; source camera status is telemetry only.
  status.online.camera = source.camera_online === true;
  // Camera freshness is independent of telemetry age. The authenticated
  // preview store expires pictures itself, including with older cloud APIs.
}

function applyFleet(value) {
  const scoped=scopeFleet(value,status.role,assignedPlant);
  fleetData=scoped;
  const result=mapFleet(scoped,selectedMachine);
  selectedMachine=result.selected?.key||'';
  if(result.machine)Object.assign(machine,result.machine);
  if(result.live)Object.assign(live,result.live);
  alerts.splice(0,alerts.length,...result.alerts);
  reasons.splice(0);
  Object.assign(status,result.status,{role:status.role});
}
export function applySnapshot(data) {
  const fleet=data?.type==='snapshot'?data.data:data;
  if(isFleet(fleet)){applyFleet(fleet);return 'fleet';}
  if (data?.source) {
    applyCloud(data.source, data.role);
    return 'cloud';
  }
  if (!data || !data.live || !data.machine || !Array.isArray(data.alerts) ||
      !Array.isArray(data.reasons) || typeof data.online?.plc !== 'boolean') {
    throw new Error('Incompatible backend data. Use the original user-app server, not the multi-plant admin API.');
  }
  // Do not replace a previously received cloud snapshot with the unrelated
  // legacy engine when the cloud source is temporarily absent.
  if (status.cloudMode) return 'legacy-skipped';
  if (data.simulated === true) {
    throw new Error('Server returned simulator data. Waiting for real factory cloud telemetry.');
  }
  Object.assign(live, data.live);
  Object.assign(machine, data.machine);
  // Legacy engine history is not the original plant alert feed. Simulator
  // rows from previous runs can exist even when the engine is no longer simulated.
  alerts.splice(0);
  reasons.splice(0, reasons.length, ...data.reasons);
  Object.assign(status, { online: data.online, simulated: false, role: data.role, machineDataStale: false, receivedSnapshot: true, alertsReady: false, error: '' });
  if (data.today && data.firstDay) setRange(data.today, data.firstDay);
  if (!data.online.camera) cameraPreview.clear();
  return 'legacy';
}

// Request only this account's server-authorized original plant endpoint.
// A 403 is not bypassed; a legacy server without the route may supply /api/live.
export async function refresh(signal) {
  if (!validActive()) throw new Error('Sign in to load factory data.');
  const session = token;
  try {
    const value=await (await request('/api/live',{signal})).json();
    if(signal?.aborted||session!==token||!validActive())return 'cancelled';
    if(isFleet(value)){applyFleet(value);return 'fleet';}
  }catch(error){if(error.status!==404)throw error;}
  try {
    const source = await (await request('/api/cloud/latest', {signal})).json();
    if (signal?.aborted || session !== token || !validActive()) return 'cancelled';
    applyCloud(source, status.role);
    return 'cloud';
  } catch (error) {
    if (signal?.aborted || session !== token || !validActive() || error.status === 401) throw error;
    if (error.status !== 404) throw error;
    const data = await (await request('/api/live', {signal})).json();
    if (signal?.aborted || session !== token || !validActive()) return 'cancelled';
    const kind = applySnapshot(data);
    if (kind !== 'cloud' && kind !== 'fleet') status.error = 'Factory cloud endpoint unavailable; showing legacy telemetry.';
    if (kind === 'legacy-skipped') throw new Error('Factory cloud data unavailable.');
    return kind;
  }
}

export function markTransportOffline(message) {
  // Keep last verified runtime, downtime and production; they are historical,
  // never live until fresh authorized AWS telemetry is received again.
  Object.assign(live, { running: null, hz: null, amps: null, mode: null, feeder: null, confidence: null, since: '--:--' });
  status.online = { plc: false, ai: false, camera: false };
  status.siteOnline = false;
  status.machineDataStale = true;
  status.vfdHardwareConnected = false;
  status.error = message;
  cameraPreview.clear();
}

// Live telemetry and authorized legacy camera previews. Continuous video
// retains its separate authenticated socket.
export function useLiveData(active) {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!API_URL || !active || !validActive()) return undefined;
    const session = token;
    let stopped = false;
    let current = 0, retry = 0;
    let timer, watchdog, socket, pollTimer, pollController;
    let lastCloudSocket = 0, lastRest = 0, lastValidSocket = 0;
    let foreground = !document.hidden;
    const update = () => { if (!stopped) setVersion(v => v + 1); };
    const stillFresh = at => at > 0 && Date.now() - at < 8000;
    const lost = (message) => {
      if (stopped || !foreground || document.hidden) return;
      current += 1;
      clearTimeout(watchdog);
      try { socket?.close(); } catch { /* already closed */ }
      lastCloudSocket = 0; lastValidSocket = 0;
      status.online.camera = false;
      cameraPreview.clear();
      if (!stillFresh(lastRest)) markTransportOffline(message);
      update();
      clearTimeout(timer);
      timer = setTimeout(connect, Math.min(1000 * 2 ** retry++, 15000));
      // Do not wait for WebSocket recovery to try the authenticated REST endpoint.
      if (!pollController) void poll();
    };

    // A working HTTPS telemetry route keeps the dashboard updated even when
    // the device/network/proxy blocks WebSocket upgrade.
    async function poll() {
      if (stopped || !foreground || document.hidden || session !== token || !validActive()) return;
      if (pollController) return;
      if (!stillFresh(lastCloudSocket)) {
        const controller = new AbortController();
        pollController = controller;
        try {
          const kind = await refresh(controller.signal);
          if (stopped) return;
          if (!controller.signal.aborted && kind !== 'cancelled') { lastRest = Date.now(); update(); }
        } catch (error) {
          if (!stopped && foreground && !controller.signal.aborted && token && !stillFresh(lastValidSocket)) {
            markTransportOffline(error.message || 'Cannot reach factory cloud API.');
            update();
          }
        } finally {
          if (pollController === controller) pollController = null;
        }
      }
      if (!stopped && foreground && token) pollTimer = setTimeout(poll, 5000);
    }

    function connect() {
      if (stopped || !foreground || document.hidden || session !== token || !validActive()) return;
      const id = ++current;
      try { socket = new WebSocket(API_URL.replace(/^http/, 'ws') + '/ws/app'); }
      catch { lost('WebSocket unavailable. Retrying factory API.'); return; }
      const arm = () => {
        clearTimeout(watchdog);
        watchdog = setTimeout(() => id === current && lost('No WebSocket data. Retrying factory API.'), 12000);
      };
      arm();
      socket.binaryType = "arraybuffer";
      socket.onopen = () => { if (id === current && !stopped && session === token) socket.send(JSON.stringify({token: session})); };
      socket.onmessage = event => {
        if (id !== current || stopped || session !== token || !validActive()) return;
        try {
          if (typeof event.data === 'string') {
            const kind = applySnapshot(JSON.parse(event.data));
            if (kind === 'cloud' || kind === 'fleet') {
              lastCloudSocket = Date.now();
              // A newer socket snapshot wins over an outstanding HTTP fetch.
              pollController?.abort();
            }
            if (kind !== 'legacy-skipped') lastValidSocket = Date.now();
            retry = 0;
            arm();
            update();
          } else if (lastValidSocket && status.cloudMode && !document.hidden) {
            // The server only sends the assigned plant's authenticated JPEG.
            // Do not let malformed or stale binary traffic keep telemetry alive.
            if (cameraPreview.publish(event.data)) status.online.camera = true;
          }
        } catch (error) {
          // A different API schema is not a successful telemetry refresh.
          lost(error.message || 'Invalid telemetry response.');
        }
      };
      socket.onclose = event => {
        if (id !== current || stopped || session !== token || !validActive()) return;
        if (event.code === 4401) { current++; clearTimeout(watchdog); cameraPreview.clear(); expireNow(); return; }
        lost('WebSocket disconnected. Retrying factory API.');
      };
    }

    const machineChange=()=>update();
    window.addEventListener('jaw-machine-selected',machineChange);
    const suspend = () => {
      if (!foreground) return;
      foreground = false;
      current++;
      clearTimeout(timer); clearTimeout(watchdog); clearTimeout(pollTimer);
      pollController?.abort();
      pollController = null;
      lastCloudSocket = 0;lastValidSocket = 0;
      cameraPreview.clear();
      try { socket?.close(); } catch {}
      socket = null;
      // Old counters remain visible but cannot be shown as live while backgrounded.
      markTransportOffline('Refreshing when you return to the app…');
      update();
    };
    const resume = () => {
      if (stopped || document.hidden || !validActive() || foreground) return;
      foreground = true;retry = 0;
      clearTimeout(timer);clearTimeout(watchdog);clearTimeout(pollTimer);
      pollController?.abort();pollController = null;
      current++;
      try { socket?.close(); } catch {}
      socket = null;
      lastCloudSocket = 0;lastValidSocket = 0;lastRest = 0;
      status.error = 'Refreshing factory data…';
      // REST is immediate; socket can become live independently.
      void poll();
      connect();
    };
    const visibility = () => { if (document.hidden) suspend(); else resume(); };
    const pageShow = () => { if (!document.hidden) { suspend();resume(); } };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pageshow',pageShow);
    status.error = 'Connecting to factory cloud…';
    if(foreground){connect();void poll();}
    return () => {
      stopped = true;
      current++;
      cameraPreview.clear();
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pageshow',pageShow);
      window.removeEventListener('jaw-machine-selected',machineChange);
      clearTimeout(timer); clearTimeout(watchdog); clearTimeout(pollTimer);
      pollController?.abort();
      try { socket?.close(); } catch {}
    };
  }, [active]);
  return version;
}

// Current preview shared between the Dashboard and Camera page.
export function useCameraPreview() {
  const [frame, setFrame] = useState(() => cameraPreview.get());
  useEffect(() => cameraPreview.subscribe(setFrame), []);
  return frame;
}

// Camera-specific authenticated video socket. The token is sent in the first
// message, never put in a URL.
export function openCameraVideoSocket() {
  const session = token;
  if (!API_URL || !session || !validActive()) return null;
  const ws = new WebSocket(API_URL.replace(/^http/, 'ws') + '/ws/camera/live');
  ws.addEventListener('open', () => {
    if (session !== token || !validActive()) { ws.close(); return; }
    ws.send(JSON.stringify({token: session}));
  }, {once:true});
  ws.addEventListener('close', event => {
    if (event.code === 4401 && session === token) expireNow();
  }, {once:true});
  return ws;
}

