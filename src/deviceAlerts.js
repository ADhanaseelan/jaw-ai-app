import { Capacitor, registerPlugin } from '@capacitor/core';
import { useEffect, useRef } from 'preact/hooks';
import { createAlertTracker } from './alertEvents.js';
import { alerts, status, isSample } from './data.js';

const NativeAlerts = registerPlugin('DeviceAlerts');
const native = () => Capacitor.getPlatform() === 'android';
const prefKey = (scope, name) => 'jawai-alert-pref:' + scope + ':' + name;
export function readAlertPreference(scope, name) {
  try { return localStorage.getItem(prefKey(scope, name)) === 'on'; } catch { return false; }
}
export function writeAlertPreference(scope, name, on) {
  try { localStorage.setItem(prefKey(scope, name), on ? 'on' : 'off'); } catch { /* storage unavailable */ }
}
export const alertScope = (origin, user) => JSON.stringify([origin || 'preview', user || '']);

export async function notificationAllowed(request = false) {
  if (native()) {
    const result = request ? await NativeAlerts.enableNotifications() : await NativeAlerts.notificationStatus();
    return result.allowed === true;
  }
  if (typeof Notification === 'undefined') return false;
  if (request && Notification.permission !== 'granted') return (await Notification.requestPermission()) === 'granted';
  return Notification.permission === 'granted';
}

let audio;
async function webTone() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return;
  audio ||= new Audio();
  await audio.resume();
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  const start = audio.currentTime;
  oscillator.type = 'sine';
  oscillator.frequency.setValueAtTime(740, start);
  gain.gain.setValueAtTime(0.12, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + 0.5);
  oscillator.connect(gain).connect(audio.destination);
  oscillator.start(start);
  oscillator.stop(start + 0.5);
}
export async function previewAlarm() {
  if (native()) await NativeAlerts.previewAlarm();
  else await webTone();
}
export async function stopAlarm() {
  if (native()) await NativeAlerts.stopAlarm().catch(() => {});
  else if (audio?.state === 'running') await audio.suspend().catch(() => {});
}
async function deliver(rows, push, sound) {
  if (!rows.length || (!push && !sound)) return;
  const alarms = rows.filter(row => row[2] === 'Alarm');
  const first = alarms[0] || rows[0];
  const title = alarms.length ? 'FactoryLive · Alarm' : 'FactoryLive · Warning';
  const body = rows.length > 1 ? first[1] + ' · ' + rows.length + ' new alerts' : String(first[1]);
  const alarm = sound && alarms.length > 0;
  if (native()) {
    await NativeAlerts.deliver({title, body, notification: push, alarm});
  } else {
    if (push && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try { new Notification(title, {body, silent: true}); } catch { /* unsupported web platform */ }
    }
    if (alarm) await webTone();
  }
}

// This hook is mounted once for the signed-in session rather than each tab.
// Existing polling/WebSocket data is the only source. Nothing is received when
// Android suspends the WebView or the app is closed.
export function useDeviceAlerts(user, version, origin) {
  const session = useRef({user: null, track: createAlertTracker()});
  useEffect(() => {
    if (session.current.user !== user) {
      session.current = {user, track: createAlertTracker()};
      void stopAlarm();
    }
    if (!user || isSample || !version || !status.receivedSnapshot || !status.alertsReady) return;
    const fresh = !status.machineDataStale && !status.simulated &&
      (!status.cloudMode || status.siteOnline === true);
    const events = session.current.track(alerts, fresh);
    const scope = alertScope(origin, user);
    const push = readAlertPreference(scope, 'push');
    const sound = readAlertPreference(scope, 'sound');
    void deliver(events, push, sound).catch(error => console.warn('Device alert delivery failed', error.message));
  }, [user, version, origin]);
}
