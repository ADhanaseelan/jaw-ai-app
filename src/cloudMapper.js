// Read-only mapping from the original plant application to the existing UI.
import { live, alerts, status, reasons } from './data';

export function applyCloudData(source) {
  const datasets = source?.data || {};
  const read = name => datasets[name]?.success ? datasets[name].data : null;
  const l = read('live') || {}, a = read('analytics') || {};
  const o = read('oee') || {}, v = read('vfd') || {};
  const fresh = source?.gateway_online === true;
  // New servers report actual authenticated gateway activity independently.
  // Old servers only report snapshot freshness; retain that compatibility.
  const siteConnected = typeof source?.gateway_connected === 'boolean'
    ? source.gateway_connected : fresh;
  // Distinguish last-reported machine state from freshness of the AWS gateway.
  // Camera availability must NEVER determine whether the crusher is running.
  const machineReportedOnline = l.connection?.online === true;
  const machineReportedOffline = l.connection?.online === false;
  // Crusher status is its own source field. A missing/false connection flag,
  // camera outage or stale gateway must not overwrite a reported RUNNING state.
  // The UI explicitly marks stale/conflicting reports, never guessing RUNNING.
  const rawCrusherState = typeof l.crusher?.status === 'string'
    ? l.crusher.status.trim().toUpperCase() : '';
  const reportedState = ['RUNNING', 'STOPPED', 'WARNING', 'OFFLINE'].includes(rawCrusherState)
    ? rawCrusherState : null;
  const driveStopped = String(l.vfd?.driveStatus ?? v.driveStatus ?? '').trim().toUpperCase() === 'STOPPED';
  // Both source connection and drive feedback report stopped/offline. Do not trust
  // the contradictory RUNNING headline as proof of physical operation.
  // This is a monitoring inference, not an independent PLC safety interlock.
  const state = machineReportedOffline && driveStopped ? 'OFFLINE' : reportedState;
  const sourceConflict = reportedState === 'RUNNING' && machineReportedOffline && driveStopped;
  const detecting = l.feeder?.detecting === true;
  const machineOnline = fresh && machineReportedOnline;
  const duration = seconds => {
    if (!Number.isFinite(seconds)) return null;
    const mins = Math.floor(seconds / 60);
    return `${String(Math.floor(seconds/3600)).padStart(2,'0')}:${String(Math.floor((seconds%3600)/60)).padStart(2,'0')}:${String(Math.floor(seconds%60)).padStart(2,'0')}`;
  };
  Object.assign(live, {
    // A stale snapshot is still a last-known status, not a claim of current operation.
    crusherState: state || 'UNKNOWN',
    running: fresh && siteConnected && machineReportedOnline ? (state === 'RUNNING' ? true : state === 'STOPPED' ? false : null) : null,
    feeder: detecting ? l.feeder?.aiState ?? null : null,
    confidence: detecting ? l.feeder?.confidence ?? null : null,
    // These are reported setpoints/values, not independently verified drive operation.
    mode: l.vfd?.mode ?? null,
    // A source-reported value, NOT proof that the physical drive is connected.
    hz: l.vfd?.outputHz ?? null,
    hzTarget: l.vfd?.commandHz ?? null,
    manualHz: l.vfd?.manualHz ?? null,
    hzMin: l.vfd?.minHz ?? l.vfd?.manualMinHz ?? null,
    // Only a configured maximum can drive the gauge, never a guessed max.
    hzMax: l.vfd?.manualMaxHz ?? l.vfd?.maxHz ?? null,
    amps: l.crusher?.motorCurrentA ?? null,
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
      : String(item.severity).toLowerCase() === 'warning' ? 'Warning' : 'Info', item.id
  ]) : []));
  reasons.splice(0, reasons.length);
  Object.assign(status, {
    cloudMode: true, simulated: false, alertsReady: Array.isArray(items),
    syncAge: source?.age_seconds ?? null,
    sourceSyncedAt: source?.last_synced ?? null,
    syncAgeObservedAt: performance.now(),
    machineDataStale: !fresh,
    machineReportedOnline,
    sourceConflict,
    sourceReportedCrusherState: reportedState,
    siteOnline: siteConnected,
    sourceConnectionReported: l.connection?.online,
    vfdHardwareConnected: v.connected === true,
    online: { plc: machineOnline, ai: fresh && detecting, camera: source?.camera_online === true },
    // Connection-flag conflict is a data-quality notice, not proof that the crusher stopped.
    connectionNotice: sourceConflict ? 'Source fields disagree: crusher reports RUNNING, but connection is offline and VFD drive reports Stopped. Crusher shown OFFLINE (unverified).' : '',
    error: !fresh ? 'Cloud data delayed — showing last reported machine status, not live telemetry'
      : machineReportedOffline && !state ? 'Source connection flag reports offline — crusher state unavailable'
      : !machineReportedOnline && !state ? 'Machine connection status unavailable'
      : v.enabled && v.connected === false ? 'VFD hardware disconnected' : ''
  });
}

