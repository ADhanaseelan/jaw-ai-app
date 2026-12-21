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
