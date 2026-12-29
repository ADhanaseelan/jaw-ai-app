// Display the current monitored state; stale source values remain last-known only.
export function crusherDisplayState(live, status, sample = false) {
  if (sample) return live.running ? 'RUNNING' : 'STOPPED';
  if (status.cloudMode) {
    if (status.siteOnline !== true || status.sourceConnectionReported === false) return 'OFFLINE';
    if (status.machineDataStale || !status.receivedSnapshot) return 'UNKNOWN';
    const reported = live.crusherState;
    if (reported === 'OFFLINE') return 'OFFLINE';
    // A camera or gateway heartbeat cannot establish crusher operation.
    if (reported === 'RUNNING' && status.sourceConnectionReported !== true) return 'UNKNOWN';
    return ['RUNNING', 'STOPPED', 'WARNING'].includes(reported) ? reported : 'UNKNOWN';
  }
  if (!status.receivedSnapshot || status.online?.plc !== true) return 'OFFLINE';
  return live.running == null ? 'UNKNOWN' : live.running ? 'RUNNING' : 'STOPPED';
}
