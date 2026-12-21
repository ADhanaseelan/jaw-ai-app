// The authorized legacy socket sends ephemeral JPEG pictures. Never persist
// them, and never label them as continuous video.
export const PREVIEW_TTL_MS = 5000;
export const MAX_PREVIEW_BYTES = 350000;

export function isCameraJpeg(data) {
  if (!(data instanceof ArrayBuffer) || data.byteLength < 4 || data.byteLength > MAX_PREVIEW_BYTES) return false;
  const bytes = new Uint8Array(data);
  return bytes[0] === 0xff && bytes[1] === 0xd8 &&
    bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9;
}

export function createCameraPreviewStore({
  now = Date.now,
  schedule = setTimeout,
  cancel = clearTimeout,
  createUrl = data => URL.createObjectURL(new Blob([data], {type: 'image/jpeg'})),
  revokeUrl = url => URL.revokeObjectURL(url),
} = {}) {
  let frame = null, expires = 0, timer;
  const listeners = new Set();
  const notify = () => listeners.forEach(listener => listener(get()));
  function get() { return frame && now() < expires ? frame : null; }
  function clear() {
    cancel(timer);
    if (frame == null) return;
    const old = frame;
    frame = null;
    expires = 0;
    notify();
    revokeUrl(old);
  }
  function publish(data) {
    if (!isCameraJpeg(data)) return false;
    const next = createUrl(data);
    const old = frame;
    cancel(timer);
    frame = next;
    expires = now() + PREVIEW_TTL_MS;
    timer = schedule(clear, PREVIEW_TTL_MS);
    notify();
    if (old) revokeUrl(old);
    return true;
  }
  function subscribe(listener) {
    listeners.add(listener);
    listener(get());
    return () => listeners.delete(listener);
  }
  return {get, publish, clear, subscribe};
}

export function cameraDisplay(mode, frame) {
  if (mode === 'live' || mode === 'buffering') return 'video';
  if (mode !== 'unauthorized' && frame) return 'preview';
  return 'message';
}

