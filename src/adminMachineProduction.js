// Machine-day production and runtime must refer to the same selected machine.
// Runtime strings supplied by the admin model are H:MM or H:MM:SS, not decimals.
export function runtimeSeconds(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d+):([0-5]\d)(?::([0-5]\d))?$/.exec(value.trim());
  if (!match) return null;
  const seconds = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3] || 0);
  return Number.isSafeInteger(seconds) ? seconds : null;
}

const formatNumber = value => value.toLocaleString('en-IN', {maximumFractionDigits: 2});

export function machineProductionSummary(machine = {}) {
  const raw = machine.production;
  const tonnes = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\d+(?:\.\d+)?$/.test(raw.trim()) ? Number(raw) : NaN;
  if (!Number.isFinite(tonnes) || tonnes < 0) return '—';
  const total = formatNumber(tonnes) + ' t';
  const seconds = runtimeSeconds(machine.runtime);
  if (seconds === null) return total + '/—';
  // Compact card uses completed whole hours; the separate Runtime card
  // preserves the exact H:MM(:SS) value. Display minutes for sub-hour runs.
  if (seconds > 0 && seconds < 3600) {
    return total + '/' + (seconds < 60 ? seconds + 'S' : Math.floor(seconds / 60) + 'M');
  }
  return total + '/' + Math.floor(seconds / 3600) + 'H';
}
