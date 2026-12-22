// Read-only event detection: never replay an initial history or notify repeatedly
// on the same snapshot. A stale snapshot must not create new device alarms.
export const alertKey = (row) => JSON.stringify([row?.[3] ?? null, row?.[0], row?.[1], row?.[2]]);
export function createAlertTracker() {
  const seen = new Set();
  let initialized = false;
  return (rows, fresh) => {
    if (!fresh || !Array.isArray(rows)) return [];
    const first = !initialized;
    initialized = true;
    const added = [];
    for (const row of rows) {
      if (!Array.isArray(row) || !['Alarm', 'Warning'].includes(row[2])) continue;
      const key = alertKey(row);
      if (!seen.has(key)) {
        seen.add(key);
        if (!first) added.push(row);
      }
    }
    // The source only returns a finite rolling history. Bound memory while
    // retaining far more event IDs than one source response.
    while (seen.size > 5000) seen.delete(seen.values().next().value);
    return added;
  };
}
