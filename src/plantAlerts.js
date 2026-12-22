// Only the plant gateway's successful alert dataset is authoritative.
// Never substitute locally generated engine or preview alerts.
const demo = value => value?.simulated === true || value?.demo === true || value?.sample === true;
const text = value => typeof value === 'string' ? value.trim() : '';

export function readPlantAlerts(source) {
  const dataset = source?.data?.alerts;
  if (demo(source) || demo(source?.data) || demo(dataset) || dataset?.success !== true || !Array.isArray(dataset.data)) {
    return {ready: false, rows: []};
  }
  const rows = dataset.data.flatMap(item => {
    if (!item || typeof item !== 'object' || demo(item)) return [];
    const name = text(item.title) || text(item.name) || text(item.type);
    if (!name) return [];
    const severity = text(item.severity || item.type).toLowerCase();
    const type = ['fault', 'alarm', 'critical'].includes(severity) ? 'Alarm' : severity === 'warning' ? 'Warning' : 'Info';
    return [[text(item.time) || text(item.timestamp) || '--', name, type, item.id]];
  });
  // The source usually returns ISO timestamps. Sort these newest-first; if the
  // source only supplies clock times or missing dates, preserve its order
  // rather than guessing a date or changing the alarm chronology.
  if (rows.every(row => /^\d{4}-\d{2}-\d{2}[T ]/.test(row[0]) && Number.isFinite(Date.parse(row[0])))) {
    rows.sort((a, b) => Date.parse(b[0]) - Date.parse(a[0]));
  }
  return {ready: true, rows};
}

export const RECENT_ALERT_LIMIT = 5;
export const recentPlantAlerts = rows => rows.slice(0, RECENT_ALERT_LIMIT);
