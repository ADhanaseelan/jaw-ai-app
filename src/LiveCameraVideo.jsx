import { useEffect, useRef, useState } from 'preact/hooks';
import { openCameraVideoSocket, useCameraPreview } from './api';
import { cameraDisplay } from './cameraPreview.js';
import { liveEdge, enqueueVideoChunk, playbackHealth, STREAM_MIME } from './videoBufferPolicy.js';

// The camera playback has its own connection and lifecycle. It never blocks
// the telemetry socket, writes camera data, or relies on legacy frame polling.
export default function LiveCameraVideo() {
  const videoRef = useRef(null);
  const frame = useCameraPreview();
  const [mode, setMode] = useState('connecting');

  useEffect(() => {
    const video = videoRef.current;
    const MSE = window.MediaSource;
    if (!video || !MSE || !MSE.isTypeSupported) { setMode('unsupported'); return; }
    let disposed = false, connection = null, reconnectTimer, backoff = 1000;
    let permitted = true;

    function teardown(c) {
      if (!c) return;
      clearInterval(c.watchdog);
      if (c.ws) {
        c.ws.onmessage = null; c.ws.onclose = null; c.ws.onerror = null;
        try { c.ws.close(); } catch { /* already closed */ }
      }
      c.source.removeEventListener('sourceopen', c.open);
      if (c.sb) {
        c.sb.removeEventListener('updateend', c.update);
        c.sb.removeEventListener('error', c.fail);
      }
      video.removeEventListener('error', c.fail);
      video.pause();
      video.playbackRate = 1;
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(c.url);
    }

    function reset(c, retry = true, nextMode = 'offline') {
      if (disposed || connection !== c) return;
      connection = null;
      teardown(c);
      setMode(nextMode);
      clearTimeout(reconnectTimer);
      if (retry && permitted && !document.hidden) {
        reconnectTimer = setTimeout(connect, backoff);
        backoff = Math.min(backoff * 2, 15000);
      }
    }

    function connect() {
      if (disposed || connection || !permitted || document.hidden) return;
      let source, url;
      try { source = new MSE(); url = URL.createObjectURL(source); }
      catch { setMode('unsupported'); return; }
      const c = {source, url, ws: null, sb: null, queue: [],
        startedAt: performance.now(), lastBytes: 0, lastProgress: 0, lastTime: NaN,
        lastCheck: 0, everPlayed: false, hasStarted: false, primed: false, playPending: false, receivedInit: false};
      connection = c;
      setMode('connecting');
      c.fail = () => reset(c);

      function pump() {
        const sb = c.sb;
        if (disposed || connection !== c || !sb || sb.updating || source.readyState !== 'open') return;
        try {
          const policy = liveEdge(sb.buffered, video.currentTime, {started: c.hasStarted, primed: c.primed});
          if (policy?.seek != null) {
            if (!video.seeking && Math.abs(video.currentTime - policy.seek) > 0.02) {
              video.currentTime = policy.seek;
              c.lastTime = NaN; // a seek is not decoded playback progress
            }
          }
          c.primed = Boolean(policy?.ready);
          if (!c.primed) {
            if (!video.paused) video.pause();
            video.playbackRate = 1;
          } else {
            c.hasStarted = true;
            video.playbackRate = policy.rate;
            if (video.paused && !c.playPending) {
              c.playPending = true;
              video.play().catch(() => { /* next update or watchdog will retry */ })
                .finally(() => { c.playPending = false; });
            }
          }
          if (policy?.seek == null && policy?.remove && !c.queue.length) {
            sb.remove(...policy.remove);
            return;
          }
          if (c.queue.length) sb.appendBuffer(c.queue.shift().data);
        } catch { reset(c); }
      }
      c.update = pump;
      c.open = () => {
        if (disposed || connection !== c) return;
        try {
          const ws = openCameraVideoSocket();
          if (!ws) { reset(c, false, 'unauthorized'); return; }
          c.ws = ws;
          ws.binaryType = 'arraybuffer';
          ws.onmessage = event => {
            if (disposed || connection !== c) return;
            try {
              if (typeof event.data === 'string') {
                const message = JSON.parse(event.data);
                if (c.sb || message.type !== 'init' || !STREAM_MIME.test(message.mime) ||
                    !MSE.isTypeSupported(message.mime)) { permitted = false; reset(c, false, 'unsupported'); return; }
                c.sb = source.addSourceBuffer(message.mime);
                c.sb.mode = 'segments';
                c.sb.addEventListener('updateend', c.update);
                c.sb.addEventListener('error', c.fail);
                source.duration = Infinity;
              } else {
                if (!c.sb || !(event.data instanceof ArrayBuffer) ||
                    !event.data.byteLength || event.data.byteLength > 512 * 1024) { reset(c); return; }
                c.lastBytes = performance.now();
                c.queue = enqueueVideoChunk(c.queue, event.data, !c.receivedInit);
                c.receivedInit = true;
                pump();
              }
            } catch { reset(c); }
          };
          ws.onerror = c.fail;
          ws.onclose = event => {
            if (event.code === 4401 || event.code === 4403) permitted = false;
            reset(c, permitted, permitted ? 'offline' : 'unauthorized');
          };
        } catch { reset(c); }
      };
      source.addEventListener('sourceopen', c.open, {once:true});
      video.addEventListener('error', c.fail);
      video.muted = true;
      video.src = c.url;
      c.watchdog = setInterval(() => {
        if (disposed || connection !== c) return;
        // Re-evaluate stalled playback even while no append/updateend fires.
        pump();
        if (disposed || connection !== c) return;
        const now = performance.now();
        const timestamp = video.currentTime;
        // A live badge requires decoded playback progress, not merely a socket.
        if (video.readyState >= 2 && !video.paused && !video.seeking && Number.isFinite(timestamp)) {
          const delta = timestamp - c.lastTime;
          const elapsed = (now - c.lastCheck) / 1000;
          if (Number.isFinite(delta) && delta > 0.001 && delta <= elapsed * 1.3 + 0.25) {
            c.lastProgress = now;
            c.everPlayed = true;
            backoff = 750;
          }
        }
        c.lastTime = timestamp;
        c.lastCheck = now;
        const health = playbackHealth({now, ...c});
        if (health === 'reconnect') reset(c);
        else setMode(health);
      }, 300);
    }

    function visibility() {
      if (document.hidden) {
        clearTimeout(reconnectTimer);
        if (connection) reset(connection, false);
      } else if (!connection) connect();
    }
    document.addEventListener('visibilitychange', visibility);
    connect();
    return () => {
      disposed = true;
      clearTimeout(reconnectTimer);
      document.removeEventListener('visibilitychange', visibility);
      const c = connection;
      connection = null;
      teardown(c);
    };
  }, []);

  const display = cameraDisplay(mode, frame);
  const showVideo = display === 'video';
  const live = mode === 'live';
  const message = {
    connecting: 'Connecting to live video…',
    offline: 'Live stream unavailable · Reconnecting…',
    unsupported: 'Live video unsupported on this device',
    unauthorized: 'Camera access unavailable',
  }[mode];
  return <div class="cam camera-video">
    {display === 'preview' && <img src={frame} alt="Latest camera preview" />}
    {display === 'message' && <p role="status">{message}</p>}
    <video ref={videoRef} class={showVideo ? 'camera-stream playing' : 'camera-stream'} muted playsInline
      aria-label="Continuous factory camera video" aria-hidden={!showVideo} />
    {live && <span class="camera-live-badge">● LIVE VIDEO</span>}
    {mode === 'buffering' && <span role="status">BUFFERING…</span>}
    {display === 'preview' && <span>JPEG PREVIEW</span>}
  </div>;
}

