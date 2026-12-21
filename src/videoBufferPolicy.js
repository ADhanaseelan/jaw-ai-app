// Small bounded buffers keep the camera near its live edge rather than turning
// network congestion into an ever-growing video delay.
export const MAX_PENDING = 4;
export const TARGET_DELAY = 0.65;
export const MAX_DELAY = 1.8;
export const KEEP_BEHIND = 4;
export const STREAM_MIME = /^video\/mp4; codecs="avc1\.42[0-9a-f]{4}"$/i;

export function liveEdge(ranges, current) {
  if (!ranges.length) return null;
  const last = ranges.length - 1;
  const start = ranges.start(last), end = ranges.end(last);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  const seek = current < start - 0.02 || current > end + 0.02 || end - current > MAX_DELAY
    ? Math.max(start, end - TARGET_DELAY) : null;
  const cut = current - KEEP_BEHIND;
  const remove = cut > ranges.start(0) + 2 ? [ranges.start(0), cut] : null;
  return {seek, remove};
}
