// Talks to the backend. With no VITE_API_URL the app runs as a demo with sample data.
import { useEffect, useState } from 'preact/hooks';
import { alerts, live, machine, reasons, status, resetLiveState } from './data';
import { setRange } from './reportData';
import { applyCloudData } from './cloudMapper';
import { makeSessionPersistence } from './sessionPersistence.js';
import { createCameraPreviewStore } from './cameraPreview.js';

export const API_URL = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

let token = null;
let onExpired = () => {};

const persistence = makeSessionPersistence(API_URL);
const cameraPreview = createCameraPreviewStore();

export async function restoreSession() {
  const record = await persistence.restore();
  if (!record) return null;
  token = record.token;
  status.role = record.role ?? null;
  return record.user;
}
export function clearSession() {
  token = null;
  cameraPreview.clear();
  resetLiveState();
  return persistence.clear();
}
export const setExpiredHandler = (handler) => { onExpired = handler; };

async function request(path, options = {}) {
  const session = token;
  let reply;
  try {
    reply = await fetch(`${API_URL}${path}`, {
      ...options,
      headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(options.body && { 'Content-Type': 'application/json' }) },
      signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(6000)]) : AbortSignal.timeout(6000),
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new Error('Cannot reach the server. Check the Wi-Fi and the server address.');
  }
  if (reply.status === 401 && session && session === token) onExpired();
  if (!reply.ok) {
    const detail = await reply.json().then((b) => b.detail).catch(() => null);
    const error = new Error(typeof detail === 'string' ? detail : `Server error ${reply.status}`);
    error.status = reply.status;
    throw error;
  }
  return reply;
}

export async function login(username, password, remember) {
  await clearSession();
  const reply = await request('/api/auth/login', { method: 'POST', body: JSON.stringify({ username, password, remember }) });
  const body = await reply.json();
  if (!body.token || !body.user) throw new Error('Invalid login response. Check the original user-app backend URL.');
  if (remember) {
    try {
      await persistence.save({origin: API_URL, token: body.token, user: body.user, role: body.role ?? null});
    } catch {
      await persistence.clear().catch(() => {});
      throw new Error('Cannot remember sign-in on this device. Try again or turn off Remember me.');
    }
  }
  token = body.token;
  status.role = body.role ?? null;
  return body.user;
}

export const getReportData = async (mode, start, end, signal) => {
  // Never substitute legacy/simulator reports for original plant telemetry.
  const params = new URLSearchParams({mode, start, end});
  const data = await (await request('/api/cloud/reports?' + params, {signal})).json();
  if (data?.source !== 'plant_snapshots') throw new Error('Actual plant report history is unavailable.');
  return data;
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

export function applySnapshot(data) {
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
  alerts.splice(0, alerts.length, ...data.alerts.map((a) => [a.time, a.name, a.type, a.id]));
  reasons.splice(0, reasons.length, ...data.reasons);
  Object.assign(status, { online: data.online, simulated: false, role: data.role, machineDataStale: false, receivedSnapshot: true, alertsReady: true, error: '' });
  if (data.today && data.firstDay) setRange(data.today, data.firstDay);
  if (!data.online.camera) cameraPreview.clear();
  return 'legacy';
}

// Request only this account's server-authorized original plant endpoint.
// A 403 is not bypassed; a legacy server without the route may supply /api/live.
export async function refresh(signal) {
  if (!token) throw new Error('Sign in to load factory data.');
  try {
    const source = await (await request('/api/cloud/latest', {signal})).json();
    if (signal?.aborted || !token) return 'cancelled';
    applyCloud(source, status.role);
    return 'cloud';
  } catch (error) {
    if (signal?.aborted || !token || error.status === 401) throw error;
    if (error.status !== 404 && error.status !== 403) throw error;
    const data = await (await request('/api/live', {signal})).json();
    if (signal?.aborted || !token) return 'cancelled';
    const kind = applySnapshot(data);
    if (kind !== 'cloud') status.error = error.status === 403 ? 'Factory cloud access is not assigned to this account.' : 'Factory cloud endpoint unavailable; showing legacy telemetry.';
    if (kind === 'legacy-skipped') throw new Error('Factory cloud data unavailable.');
    return kind;
  }
}

export function markTransportOffline(message) {
  // Keep historical totals and a known status; never present them as fresh.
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
    if (!API_URL || !active || !token) return undefined;
    const session = token;
    let stopped = false;
    let current = 0, retry = 0;
    let timer, watchdog, socket, pollTimer, pollController;
    let lastCloudSocket = 0, lastRest = 0, lastValidSocket = 0;
    const update = () => { if (!stopped) setVersion(v => v + 1); };
    const stillFresh = at => at > 0 && Date.now() - at < 8000;
    const lost = (message) => {
      if (stopped) return;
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
    };

    // A working HTTPS telemetry route keeps the dashboard updated even when
    // the device/network/proxy blocks WebSocket upgrade.
    async function poll() {
      if (stopped || !token) return;
      if (!stillFresh(lastCloudSocket)) {
        const controller = new AbortController();
        pollController = controller;
        try {
          const kind = await refresh(controller.signal);
          if (stopped) return;
          if (!controller.signal.aborted && kind !== 'cancelled') { lastRest = Date.now(); update(); }
        } catch (error) {
          if (!stopped && !controller.signal.aborted && token && !stillFresh(lastValidSocket)) {
            markTransportOffline(error.message || 'Cannot reach factory cloud API.');
            update();
          }
        }
      }
      if (!stopped && token) pollTimer = setTimeout(poll, 5000);
    }

    function connect() {
      if (stopped || !token) return;
      const id = ++current;
      try { socket = new WebSocket(API_URL.replace(/^http/, 'ws') + '/ws/app'); }
      catch { lost('WebSocket unavailable. Retrying factory API.'); return; }
      const arm = () => {
        clearTimeout(watchdog);
        watchdog = setTimeout(() => id === current && lost('No WebSocket data. Retrying factory API.'), 8000);
      };
      arm();
      socket.binaryType = "arraybuffer";
      socket.onopen = () => { if (id === current && !stopped && session === token) socket.send(JSON.stringify({token: session})); };
      socket.onmessage = event => {
        if (id !== current || stopped || session !== token) return;
        try {
          if (typeof event.data === 'string') {
            const kind = applySnapshot(JSON.parse(event.data));
            if (kind === 'cloud') {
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
        if (id !== current || stopped || session !== token) return;
        if (event.code === 4401) { current++; clearTimeout(watchdog); cameraPreview.clear(); onExpired(); return; }
        lost('WebSocket disconnected. Retrying factory API.');
      };
    }

    const visibility = () => { if (document.hidden) cameraPreview.clear(); };
    document.addEventListener('visibilitychange', visibility);
    status.error = 'Connecting to factory cloud…';
    connect();
    poll();
    return () => {
      stopped = true;
      current++;
      cameraPreview.clear();
      document.removeEventListener('visibilitychange', visibility);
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
  if (!API_URL || !session) return null;
  const ws = new WebSocket(API_URL.replace(/^http/, 'ws') + '/ws/camera/live');
  ws.addEventListener('open', () => {
    if (session !== token) { ws.close(); return; }
    ws.send(JSON.stringify({token: session}));
  }, {once:true});
  ws.addEventListener('close', event => {
    if (event.code === 4401 && session === token) onExpired();
  }, {once:true});
  return ws;
}

