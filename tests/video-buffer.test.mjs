import test from 'node:test';
import assert from 'node:assert/strict';
import { liveEdge, STREAM_MIME, MAX_PENDING, enqueueVideoChunk, playbackHealth } from '../src/videoBufferPolicy.js';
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
  assert.deepEqual(liveEdge(range([1,10]),9.5).remove,[1,6.5]);
  assert.equal(liveEdge(range([8,10]),9.5).remove,null);
});
test('wait for a small startup cushion and resume after transient underrun', () => {
  const startup = {started:false,primed:false};
  const resume = {started:true,primed:false};
  assert.equal(liveEdge(range([10,10.5]),0,startup).ready,false);
  const first = liveEdge(range([10,11]),0,startup);
  assert.equal(first.ready,true);
  assert.ok(Math.abs(first.seek - 10.35) < 0.001);
  assert.equal(liveEdge(range([10,11]),10.98).ready,false);
  assert.equal(liveEdge(range([10,11.4]),10.98,resume).ready,false);
  assert.equal(liveEdge(range([10,11.8]),10.98,resume).ready,true);
});
test('catch up smoothly and skip only when the live edge is too far behind', () => {
  assert.equal(liveEdge(range([10,11.2]),10.15).rate,1.12);
  assert.equal(liveEdge(range([10,11]),10.8).rate,0.95);
  const delayed = liveEdge(range([10,13]),11.5);
  assert.ok(Math.abs(delayed.seek - 12.35) < 0.001);
  assert.equal(delayed.rate,1);
});
test('append backlog drops old independent media but preserves pending init', () => {
  let queue = [];
  queue = enqueueVideoChunk(queue,'init',true);
  for (const fragment of ['a','b','c','d']) queue = enqueueVideoChunk(queue,fragment);
  assert.deepEqual(queue.map(c=>c.data),['init','d']);
  queue = queue.slice(1);
  for (const fragment of ['e','f','g','h']) queue = enqueueVideoChunk(queue,fragment);
  assert.deepEqual(queue.map(c=>c.data),['h']);
});
test('only genuine playback progress is live, brief stalls buffer before JPEG fallback', () => {
  const status = {startedAt:100,lastBytes:4700,lastProgress:4500,everPlayed:true,primed:true};
  assert.equal(playbackHealth({...status,now:5000}),'live');
  assert.equal(playbackHealth({...status,now:5000,primed:false}),'buffering');
  assert.equal(playbackHealth({...status,now:6000}),'buffering');
  assert.equal(playbackHealth({...status,now:7900}),'offline');
  assert.equal(playbackHealth({...status,now:10000}),'reconnect');
  assert.equal(playbackHealth({startedAt:100,now:3000,everPlayed:false,primed:false}),'connecting');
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
  assert.equal(cameraDisplay('buffering', 'blob:preview'), 'video');
  for (const mode of ['connecting','offline','unsupported']) {
    assert.equal(cameraDisplay(mode, 'blob:preview'), 'preview');
    assert.equal(cameraDisplay(mode, null), 'message');
  }
  assert.equal(cameraDisplay('unauthorized', 'blob:preview'), 'message');
});

