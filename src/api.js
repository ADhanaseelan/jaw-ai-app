// Talks to the backend. With no VITE_API_URL the app runs as a demo with sample data.
import { useEffect, useState } from 'preact/hooks';
import { alerts, live, machine, reasons, status } from './data';
import { setRange } from './reportData';
import { applyCloudData } from './cloudMapper';

export const API_URL = import.meta.env.MODE === 'admin-demo' ? '' : (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

let token = null;
let onExpired = () => {};

const storage = {
  get: () => { try { return localStorage.getItem('token'); } catch { return null; } },
  set: (value) => { try { value ? localStorage.setItem('token', value) : localStorage.removeItem('token'); } catch { /* ignore */ } },
};

export const hasSession = () => Boolean((token ||= storage.get()));
export const clearSession = () => { token = null; storage.set(null); };
export const setExpiredHandler = (handler) => { onExpired = handler; };

async function request(path, options = {}) {
  let reply;
  try {
    reply = await fetch(`${API_URL}${path}`, {
      ...options,
      headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(options.body && { 'Content-Type': 'application/json' }) },
      signal: AbortSignal.timeout(6000),
    });
  } catch {
    throw new Error('Cannot reach the server. Check the Wi-Fi and the server address.');
  }
  if (reply.status === 401 && token) onExpired();
  if (!reply.ok) {
    const detail = await reply.json().then((b) => b.detail).catch(() => null);
    throw new Error(typeof detail === 'string' ? detail : `Server error ${reply.status}`);
  }
  return reply;
}

export async function login(username, password, remember) {
  token = null;
  const reply = await request('/api/auth/login', { method: 'POST', body: JSON.stringify({ username, password, remember }) });
  const body = await reply.json();
  token = body.token;
  storage.set(remember ? token : null);
  return { user: body.user, role: body.role, plant_id: body.plant_id };
}

// Admin requests use the same authenticated session as the existing login.
export const adminListUsers = async () => (await request('/api/admin/users')).json();
export const adminListPlants = async () => (await request('/api/admin/plants')).json();
export const adminCreateUser = async (values) => (await request('/api/admin/users', { method: 'POST', body: JSON.stringify(values) })).json();
export const adminSetUserActive = async (username, active) => (await request(`/api/admin/users/${encodeURIComponent(username)}`, { method: 'PATCH', body: JSON.stringify({ active }) })).json();

export const getReportData = async (mode, start, end) =>
  (await request(`/api/reports?mode=${mode}&start=${start}&end=${end}`)).json();

export async function saveSettings(values) {
  await request('/api/settings', { method: 'PUT', body: JSON.stringify(values) });
  await refresh();
}

function applySnapshot(data) {
  if (data.source) {
    applyCloudData(data.source);
    status.role = data.role;
    // The original camera is relayed separately from legacy engine camera status.
    status.online.camera = data.source.gateway_online === true && data.source.camera_online === true;
    if (!status.online.camera) setFrame(null);
    return;
  }
  Object.assign(live, data.live);
  Object.assign(machine, data.machine);
  alerts.splice(0, alerts.length, ...data.alerts.map((a) => [a.time, a.name, a.type, a.id]));
  reasons.splice(0, reasons.length, ...data.reasons);
  Object.assign(status, { online: data.online, simulated: data.simulated, role: data.role, error: '' });
  setRange(data.today, data.firstDay);
  if (!data.online.camera) setFrame(null);
}

// One-off fetch (used after saving limits; the server also pushes new data every 2 seconds).
export async function refresh() {
  applySnapshot(await (await request('/api/live')).json());
}

// The newest camera picture, shared by every screen that shows it.
const frameListeners = new Set();
let frameUrl = null;
function setFrame(url) {
  if (frameUrl) setTimeout(() => URL.revokeObjectURL(frameUrl), 1000);
  frameUrl = url;
  frameListeners.forEach((listener) => listener(url));
}

// Live link to the server (WebSocket). It sends data every 2 seconds and a picture about twice a second.
// If nothing arrives for 8 seconds, or the link drops, the values are cleared and it reconnects.
export function useLiveData(active) {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!API_URL || !active) return undefined;
    let stopped = false;
    let current = 0;
    let retry = 0;
    let timer;
    let watchdog;
    let socket;

    const lost = (message) => {
      current += 1; // ignore anything the old connection still says
      clearTimeout(watchdog);
      try { socket?.close(); } catch { /* already closed */ }
      // Never keep showing old values as if they were live.
      Object.assign(live, { running: null, hz: null, amps: null, mode: null, feeder: null, confidence: null, since: '--:--' });
      Object.assign(status, { online: { plc: false, ai: false, camera: false }, error: message });
      setFrame(null);
      setVersion((v) => v + 1);
      timer = setTimeout(connect, Math.min(1000 * 2 ** retry, 15000));
      retry += 1;
    };

    function connect() {
      if (stopped) return;
      current += 1;
      const id = current;
      socket = new WebSocket(`${API_URL.replace(/^http/, 'ws')}/ws/app`);
      const arm = () => {
        clearTimeout(watchdog);
        watchdog = setTimeout(() => id === current && lost('No data from the server. Reconnecting...'), 8000);
      };
      arm();
      socket.onopen = () => socket.send(JSON.stringify({ token }));
      socket.onmessage = (event) => {
        if (id !== current) return;
        retry = 0;
        arm();
        if (typeof event.data === 'string') {
          applySnapshot(JSON.parse(event.data));
          setVersion((v) => v + 1);
        } else {
          setFrame(URL.createObjectURL(event.data));
        }
      };
      socket.onclose = (event) => {
        if (id !== current) return;
        if (event.code === 4401) { current += 1; clearTimeout(watchdog); onExpired(); return; }
        lost('Cannot reach the server. Reconnecting...');
      };
    }

    connect();
    return () => {
      stopped = true;
      current += 1;
      clearTimeout(timer);
      clearTimeout(watchdog);
      try { socket?.close(); } catch { /* already closed */ }
    };
  }, [active]);
  return version;
}

// The newest camera picture as an image address, or null when the camera is offline.
export function useCameraFrame() {
  const [url, setUrl] = useState(frameUrl);
  useEffect(() => {
    frameListeners.add(setUrl);
    setUrl(frameUrl);
    return () => frameListeners.delete(setUrl);
  }, []);
  return url;
}
