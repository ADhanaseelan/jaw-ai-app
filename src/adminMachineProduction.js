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
  const measured = Number.isFinite(tonnes) && tonnes >= 0;
  const seconds = runtimeSeconds(machine.runtime);
  const duration = seconds === null ? null : [
    Math.floor(seconds / 3600) + 'h',
    Math.floor(seconds % 3600 / 60) + 'm',
    ...(seconds % 60 ? [seconds % 60 + 's'] : [])
  ].join(' ');
  const hourly = measured && seconds > 0 ? tonnes * 3600 / seconds : null;
  return {
    total: measured ? formatNumber(tonnes) + ' t' : '—',
    duration: measured ? duration : null,
    rate: hourly !== null && Number.isFinite(hourly) ? formatNumber(hourly) + ' t/h' : null
  };
}
