import test from 'node:test';
import assert from 'node:assert/strict';
import { liveEdge, STREAM_MIME, MAX_PENDING } from '../src/videoBufferPolicy.js';
const range = (...pairs) => ({length:pairs.length,start:i=>pairs[i][0],end:i=>pairs[i][1]});

test('accept only H.264 baseline fragmented MP4 MIME and bounded queue', () => {
  assert.equal(STREAM_MIME.test('video/mp4; codecs="avc1.42C01F"'),true);
  assert.equal(STREAM_MIME.test('video/mp4; codecs="avc1.640028"'),false);
  assert.equal(STREAM_MIME.test('image/jpeg'),false);
  assert.equal(MAX_PENDING,4);
});
test('start at newest keyframe range and catch up when a slow client falls behind', () => {
  assert.equal(liveEdge(range(),0),null);
  assert.equal(liveEdge(range([120,120.5]),0).seek,120);
  assert.equal(liveEdge(range([120,121]),120.4).seek,null);
  assert.ok(Math.abs(liveEdge(range([120,125]),120).seek-124.35)<0.001);
  assert.equal(liveEdge(range([0,2],[12,13]),1).seek,12.35);
});
test('discard old decoded buffers without removing current playback', () => {
  assert.deepEqual(liveEdge(range([1,10]),9.5).remove,[1,5.5]);
  assert.equal(liveEdge(range([8,10]),9.5).remove,null);
});

import { cameraDisplay, createCameraPreviewStore, isCameraJpeg, PREVIEW_TTL_MS } from '../src/cameraPreview.js';
const jpeg = (...payload) => Uint8Array.of(255,216,...payload,255,217).buffer;
test('preview accepts only bounded JPEG binary, not text or mp4', () => {
  assert.equal(isCameraJpeg(jpeg(1,2,3)), true);
  assert.equal(isCameraJpeg('fake camera'), false);
  assert.equal(isCameraJpeg(Uint8Array.of(1,2,3,4).buffer), false);
  assert.equal(isCameraJpeg(new ArrayBuffer(350001)), false);
});
test('preview is shared, replaced and revoked, expires without fresh pictures, and clears on logout', () => {
  let time = 0, id = 0, expiry;
  const revoked = [], received = [];
  const store = createCameraPreviewStore({
    now: () => time,
    createUrl: () => 'blob:preview-' + (++id),
    revokeUrl: url => revoked.push(url),
    schedule: (fn, ms) => { expiry = fn; assert.equal(ms, PREVIEW_TTL_MS); return id; },
    cancel: () => {},
  });
  const unsubscribe = store.subscribe(url => received.push(url));
  assert.equal(store.get(), null);
  assert.equal(store.publish(jpeg(1)), true);
  assert.equal(store.get(), 'blob:preview-1');
  time = 4000;
  assert.equal(store.publish(jpeg(2)), true);
  assert.deepEqual(revoked, ['blob:preview-1']);
  assert.equal(store.publish('invalid'), false);
  time = 9000;
  assert.equal(store.get(), null);
  expiry();
  assert.deepEqual(revoked, ['blob:preview-1','blob:preview-2']);
  assert.deepEqual(received, [null,'blob:preview-1','blob:preview-2',null]);
  store.publish(jpeg(3));
  store.clear();
  assert.equal(store.get(), null);
  assert.equal(revoked.at(-1),'blob:preview-3');
  unsubscribe();
});
test('continuous video wins; a real preview is a labelled fallback only, never on explicit access denial', () => {
  assert.equal(cameraDisplay('live', 'blob:preview'), 'video');
  for (const mode of ['connecting','offline','unsupported']) {
    assert.equal(cameraDisplay(mode, 'blob:preview'), 'preview');
    assert.equal(cameraDisplay(mode, null), 'message');
  }
  assert.equal(cameraDisplay('unauthorized', 'blob:preview'), 'message');
});
