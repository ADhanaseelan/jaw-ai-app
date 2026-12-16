// Read-only mapping from the original plant application to the existing UI.
import { live, alerts, status, reasons } from './data';

export function applyCloudData(source) {
  const datasets = source?.data || {};
  const read = name => datasets[name]?.success ? datasets[name].data : null;
  const l = read('live') || {}, a = read('analytics') || {};
  const o = read('oee') || {}, v = read('vfd') || {}, c = read('camera') || {};
  const fresh = source?.gateway_online === true;
  // Distinguish last-reported machine state from freshness of the AWS gateway.
  // Camera availability must NEVER determine whether the crusher is running.
  const machineReportedOnline = l.connection?.online === true;
  const machineReportedOffline = l.connection?.online === false;
  // Crusher status is its own source field. A missing/false connection flag,
  // camera outage or stale gateway must not overwrite a reported RUNNING state.
  // The UI explicitly marks stale/conflicting reports, never guessing RUNNING.
  const rawCrusherState = typeof l.crusher?.status === 'string'
    ? l.crusher.status.trim().toUpperCase() : '';
  const state = ['RUNNING', 'STOPPED'].includes(rawCrusherState) ? rawCrusherState : null;
  const sourceConflict = machineReportedOffline && state !== null;
  const detecting = l.feeder?.detecting === true;
  const machineOnline = fresh && machineReportedOnline;
  const duration = seconds => {
    if (!Number.isFinite(seconds)) return null;
    const mins = Math.floor(seconds / 60);
    return `${String(Math.floor(seconds/3600)).padStart(2,'0')}:${String(Math.floor((seconds%3600)/60)).padStart(2,'0')}:${String(Math.floor(seconds%60)).padStart(2,'0')}`;
  };
  Object.assign(live, {
    // A stale snapshot is still a last-known status, not a claim of current operation.
    running: state === 'RUNNING' ? true : state === 'STOPPED' ? false : null,
    feeder: detecting ? l.feeder?.aiState ?? null : null,
    confidence: detecting ? l.feeder?.confidence ?? null : null,
    mode: machineReportedOnline ? l.vfd?.mode ?? null : null,
    // A source-reported value, NOT proof that the physical drive is connected.
    hz: machineReportedOnline ? l.vfd?.outputHz ?? null : null,
    hzTarget: machineReportedOnline ? l.vfd?.commandHz ?? null : null,
    manualHz: machineReportedOnline ? l.vfd?.manualHz ?? null : null,
    hzMin: machineReportedOnline ? l.vfd?.minHz ?? l.vfd?.manualMinHz ?? null : null,
    // Only a configured maximum can drive the gauge, never a guessed max.
    hzMax: machineReportedOnline ? l.vfd?.manualMaxHz ?? l.vfd?.maxHz ?? null : null,
    amps: machineReportedOnline ? l.crusher?.motorCurrentA ?? null : null,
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
    machineDataStale: !fresh,
    machineReportedOnline,
    sourceConflict,
    vfdHardwareConnected: v.connected === true,
    online: { plc: machineOnline, ai: fresh && detecting, camera: fresh && c.cam_status === 'live' },
    error: !fresh ? 'Cloud data delayed — showing last reported machine status, not live telemetry'
      : sourceConflict ? 'Source status mismatch — crusher reports ' + state + ' but connection flag says offline'
      : machineReportedOffline ? 'Original machine connection offline'
      : !machineReportedOnline ? 'Machine connection status unavailable'
      : v.enabled && v.connected === false ? 'VFD hardware disconnected' : ''
  });
}
