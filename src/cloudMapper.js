// Read-only mapping from the original plant application to the existing UI.
import { live, alerts, status, reasons } from './data';

export function applyCloudData(source) {
  const datasets = source?.data || {};
  const read = name => datasets[name]?.success ? datasets[name].data : null;
  const l = read('live') || {}, a = read('analytics') || {};
  const o = read('oee') || {}, v = read('vfd') || {}, c = read('camera') || {};
  const fresh = source?.gateway_online === true;
  const machineOnline = fresh && l.connection?.online === true;
  const state = machineOnline ? l.crusher?.status : null;
  const detecting = fresh && l.feeder?.detecting === true;
  const duration = seconds => {
    if (!Number.isFinite(seconds)) return null;
    const mins = Math.floor(seconds / 60);
    return `${String(Math.floor(seconds/3600)).padStart(2,'0')}:${String(Math.floor((seconds%3600)/60)).padStart(2,'0')}:${String(Math.floor(seconds%60)).padStart(2,'0')}`;
  };
  Object.assign(live, {
    running: state === 'RUNNING' ? true : state === 'STOPPED' ? false : null,
    feeder: detecting ? l.feeder?.aiState ?? null : null,
    confidence: detecting ? l.feeder?.confidence ?? null : null,
    mode: machineOnline ? l.vfd?.mode ?? null : null,
    // A source-reported value, NOT proof that the physical drive is connected.
    hz: machineOnline ? l.vfd?.outputHz ?? null : null,
    hzTarget: machineOnline ? l.vfd?.commandHz ?? null : null,
    manualHz: machineOnline ? l.vfd?.manualHz ?? null : null,
    hzMin: machineOnline ? l.vfd?.minHz ?? l.vfd?.manualMinHz ?? null : null,
    // Only a configured maximum can drive the gauge, never a guessed max.
    hzMax: machineOnline ? l.vfd?.manualMaxHz ?? l.vfd?.maxHz ?? null : null,
    amps: machineOnline ? l.crusher?.motorCurrentA ?? null : null,
    ampsLimit: null,
    runtime: duration(a.runtimeAvailable ? a.runtimeSec : null),
    downtime: duration(a.downtimeAvailable ? a.downtimeSec : null),
    tonnes: a.productionAvailable ? a.outputT ?? null : null,
    target: null,
    tph: a.productionAvailable ? a.avgTph ?? null : null,
    stops: null,
    availability: o.availability_pct ?? null,
    performance: o.performance_pct ?? a.oee?.performance ?? null,
    performanceNote: o.performance_pct != null ? 'Measured' : a.oee?.performanceStatus || 'Production unavailable',
    quality: o.quality_pct ?? null,
    oee: o.oee_pct ?? null,
    since: '--:--',
    updated: source?.last_synced ? new Date(source.last_synced).toLocaleTimeString() : '--:--'
  });
  const items = read('alerts');
  alerts.splice(0, alerts.length, ...(Array.isArray(items) ? items.map(item => [
    item.time || '--', item.title || item.type || 'Alert',
    ['fault','alarm','critical'].includes(String(item.severity).toLowerCase()) ? 'Alarm'
      : item.severity === 'warning' ? 'Warning' : 'Info', item.id
  ]) : []));
  reasons.splice(0, reasons.length);
  Object.assign(status, {
    cloudMode: true, simulated: false,
    syncAge: source?.age_seconds ?? null,
    vfdHardwareConnected: v.connected === true,
    online: { plc: machineOnline, ai: detecting, camera: fresh && c.cam_status === 'live' },
    error: !fresh ? 'Gateway offline — last synchronized snapshot is stale'
      : !machineOnline ? 'Original machine connection offline'
      : v.enabled && v.connected === false ? 'VFD hardware disconnected' : ''
  });
}
