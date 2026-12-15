// Talks to the backend. With no VITE_API_URL the app runs as a demo with sample data.
import { useEffect, useState } from 'preact/hooks';
import { alerts, live, machine, reasons, status } from './data';
import { setRange } from './reportData';

export const API_URL = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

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
  return body.user;
}

export const getReportData = async (mode, start, end) =>
  (await request(`/api/reports?mode=${mode}&start=${start}&end=${end}`)).json();

export async function saveSettings(values) {
  await request('/api/settings', { method: 'PUT', body: JSON.stringify(values) });
  await refresh();
}

// Copies the newest server data into the objects the screens read.
export async function refresh() {
  const data = await (await request('/api/live')).json();
  Object.assign(live, data.live);
  Object.assign(machine, data.machine);
  alerts.splice(0, alerts.length, ...data.alerts.map((a) => [a.time, a.name, a.type, a.id]));
  reasons.splice(0, reasons.length, ...data.reasons);
  Object.assign(status, { online: data.online, simulated: data.simulated, role: data.role, error: '' });
  setRange(data.today, data.firstDay);
}

// Fetches every 5 seconds while signed in and the app is on screen (saves Lambda requests). Returns a number that changes with each update.
export function useLiveData(active) {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!API_URL || !active) return undefined;
    let stopped = false;
    let timer;
    const poll = async () => {
      if (document.hidden) {
        timer = setTimeout(poll, 1000);
        return;
      }
      try {
        await refresh();
      } catch (error) {
        // Never keep showing old values as if they were live.
        Object.assign(live, { running: null, hz: null, amps: null, mode: null, feeder: null, confidence: null, since: '--:--' });
        Object.assign(status, { online: { plc: false, ai: false, camera: false }, error: error.message });
      }
      if (stopped) return;
      setVersion((v) => v + 1);
      timer = setTimeout(poll, 5000);
    };
    poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [active]);
  return version;
}

// The newest camera picture as an image address, or null when the camera is offline.
export function useCameraFrame() {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (!API_URL) return undefined;
    let stopped = false;
    let timer;
    let current = null;
    const poll = async () => {
      if (document.hidden) {
        timer = setTimeout(poll, 1000);
        return undefined;
      }
      let next = null;
      try {
        next = URL.createObjectURL(await (await request('/api/camera/frame')).blob());
      } catch { /* offline */ }
      if (stopped) return next && URL.revokeObjectURL(next);
      setUrl(next);
      if (current) URL.revokeObjectURL(current);
      current = next;
      timer = setTimeout(poll, 3000);
      return undefined;
    };
    poll();
    return () => { stopped = true; clearTimeout(timer); if (current) URL.revokeObjectURL(current); };
  }, []);
  return url;
}
