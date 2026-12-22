// Small bounded buffers keep the camera near its live edge rather than turning
// network congestion into an ever-growing video delay.
export const MAX_PENDING = 4;
export const TARGET_DELAY = 0.65;
export const MAX_DELAY = 1.35;
export const KEEP_BEHIND = 3;
export const START_BUFFER = 0.8;
export const RESUME_BUFFER = 0.55;
export const MIN_PLAY_BUFFER = 0.08;
export const STREAM_MIME = /^video\/mp4; codecs="avc1\.42[0-9a-f]{4}"$/i;

// All media chunks start at an independent keyframe. On append congestion,
// retain the initialization chunk (if still pending) and newest media only.
export function enqueueVideoChunk(queue, data, init = false) {
  const pending = !init && queue.length >= MAX_PENDING ? queue.filter(chunk => chunk.init) : queue;
  return [...pending, {data, init}];
}

export function liveEdge(ranges, current, {started = true, primed = true} = {}) {
  if (!ranges.length) return null;
  const last = ranges.length - 1;
  const start = ranges.start(last), end = ranges.end(last);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  if (!Number.isFinite(current)) current = start;
  if (!started && end - start < START_BUFFER) return {seek: null, remove: null, ready: false, rate: 1};
  const seek = !started || current < start - 0.02 || current > end + 0.02 || end - current > MAX_DELAY
    ? Math.max(start, end - TARGET_DELAY) : null;
  const position = seek ?? current;
  const ahead = Math.max(0, end - position);
  const ready = ahead >= (primed ? MIN_PLAY_BUFFER : RESUME_BUFFER) - 0.001;
  // Speed up a slightly late player instead of jumping for every minor jitter.
  // Slow down only very close to the edge to avoid repeated underruns.
  const rate = ready ? (ahead > 0.95 ? 1.12 : ahead < 0.25 ? 0.95 : 1) : 1;
  const cut = current - KEEP_BEHIND;
  const remove = cut > ranges.start(0) + 2 ? [ranges.start(0), cut] : null;
  return {seek, remove, ready, rate};
}

// Never show a LIVE badge unless decoded playback is moving. Small stalls
// retain the video with a buffering label, genuine outages use JPEG fallback.
export function playbackHealth({now, startedAt, lastBytes = 0, lastProgress = 0, everPlayed, primed}) {
  const byteAge = now - (lastBytes || startedAt);
  const progressAge = now - (lastProgress || startedAt);
  if (byteAge > 5000 || progressAge > (everPlayed ? 6500 : 10000)) return 'reconnect';
  if (!everPlayed) return 'connecting';
  if (byteAge > 3000 || progressAge > 3200) return 'offline';
  if (!primed || progressAge > 1000) return 'buffering';
  return 'live';
}

