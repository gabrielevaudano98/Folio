// The timetable of a deck exported as video (src/renderer/slides-video-timeline.js): how long each slide lasts, when its
// transition and builds play, where narration goes, and which frames can reuse the last picture.
import assert from 'node:assert/strict';
import { buildTimeline, frameState, videoSize, dataUrlBytes, videoBitrate, FPS, STEP_LEAD, STEP_GAP, BUILD_TAIL, NARRATION_TAIL, DEFAULT_ADVANCE } from '../src/renderer/slides-video-timeline.js';

const near = (a, b, msg) => assert(Math.abs(a - b) < 1e-9, `${msg}: ${a} is not ${b}`);
const plain = { transition: null, advance: null, narration: null, steps: [] };
console.log('\nvideo timeline');

{ // durations
  const tl = buildTimeline([{ ...plain, advance: 5 }, { ...plain }, { ...plain, advance: 0 }]);
  assert.deepEqual(tl.slides.map((s) => [s.start, s.end]), [[0, 5], [5, 5 + DEFAULT_ADVANCE], [5 + DEFAULT_ADVANCE, 5 + DEFAULT_ADVANCE + 1 / FPS]]);
  near(tl.total, 8 + 1 / FPS, 'total'); assert.equal(tl.frames, 5 * FPS + 3 * FPS + 1);
  console.log('  ✓ a slide lasts its advance (3 s by default); advance: 0s is one frame, never nothing');
}
{ // transitions
  const tl = buildTimeline([
    { ...plain, advance: 2, transition: { name: 'fade', duration: 0.5 } }, // the first slide has nothing to come from
    { ...plain, advance: 2, transition: { name: 'push-left', duration: 0.6 } },
    { ...plain, advance: 2, transition: { name: 'none', duration: 0.5 } },
  ]);
  assert.equal(tl.slides[0].transition, null); assert.equal(tl.slides[1].transition.name, 'push-left'); assert.equal(tl.slides[2].transition, null);
  near(tl.slides[1].enter, 2.6, 'enter'); // starts at 2, arrives at 2.6
  near(tl.total, 6, 'a transition runs inside its slide\'s time (advance counts from when the slide appears)');
  const s = frameState(tl, Math.round(2.3 * FPS));
  assert.equal(s.slide, 1); assert.deepEqual([s.transition.from, s.transition.to], [0, 1]); near(s.transition.elapsed, 0.3, 'elapsed'); assert.equal(s.key, null);
  assert.equal(frameState(tl, Math.round(2.6 * FPS)).transition, null, 'the frame at the end of the transition is the slide itself');
  const long = buildTimeline([{ ...plain, advance: 1 }, { ...plain, advance: 0.2, transition: { name: 'fade', duration: 0.5 } }]);
  near(long.slides[1].end - long.slides[1].start, 0.5, 'a slide is never shorter than its own transition');
  console.log('  ✓ transitions play at the start of their slide (not the first), take part of its time, and stretch a slide that is shorter than they are');
}
{ // builds
  const steps = [[{ start: 0, duration: 0.5 }], [{ start: 0, duration: 0.5 }, { start: 0.2, duration: 1 }]];
  const tl = buildTimeline([{ ...plain, advance: 1, steps }]);
  const [a, b] = tl.slides[0].steps;
  near(a.start, STEP_LEAD, 'first build'); near(a.span, 0.5, 'span'); near(b.start, STEP_LEAD + 0.5 + STEP_GAP, 'second build waits for the first'); near(b.span, 1.2, 'span with a delayed track');
  const need = b.start + b.span + BUILD_TAIL; // the slide waits until its last build is done
  near(tl.slides[0].end, Math.ceil(need * FPS - 1e-6) / FPS, 'a slide whose builds take longer than advance: stays until they are done');
  const withT = buildTimeline([{ ...plain, advance: 1 }, { ...plain, advance: 1, transition: { name: 'fade', duration: 0.5 }, steps }]);
  near(withT.slides[1].steps[0].start, 1 + 0.5 + STEP_LEAD, 'builds start after the transition');
  console.log('  ✓ builds run one step after another, after the transition, and a slide waits for them');
}
{ // narration
  const tl = buildTimeline([{ ...plain, advance: 2, narration: 7.2 }, { ...plain, advance: 4, narration: 1 }, { ...plain }]);
  near(tl.slides[0].end - tl.slides[0].start, Math.ceil((7.2 + NARRATION_TAIL) * FPS - 1e-6) / FPS, 'a clip longer than advance extends the slide');
  near(tl.slides[1].end - tl.slides[1].start, 4, 'a clip shorter than advance does not shorten it');
  assert.deepEqual(tl.audio.map((a) => [a.slide, a.start, a.duration]), [[0, 0, 7.2], [1, tl.slides[1].start, 1]]);
  assert.equal(buildTimeline([plain]).audio.length, 0, 'no narration, no audio');
  console.log('  ✓ narration is placed at its slide\'s start and extends the slide when it is longer');
}
{ // frames reuse the last picture when nothing moves
  const tl = buildTimeline([{ ...plain, advance: 1 }, { ...plain, advance: 3, transition: { name: 'fade', duration: 0.5 }, steps: [[{ start: 0, duration: 0.5 }]] }]);
  const keys = Array.from({ length: tl.frames }, (_, n) => frameState(tl, n).key);
  assert.equal(new Set(keys.slice(0, FPS)).size, 1, 'a still slide is one picture'); assert.notEqual(keys[0], null);
  assert(keys.slice(FPS, FPS + 15).every((k) => k === null), 'every frame of the transition is its own picture');
  const stillBefore = keys[FPS + 15 + 1], stillAfter = keys.at(-1);
  assert.equal(stillBefore, '1:0', 'after the transition and before the first build: slide 2, no build yet'); assert.equal(stillAfter, '1:1', 'once the build is done: a new still picture');
  const moving = keys.filter((k) => k === null).length;
  assert(moving >= 15 + 14 && moving <= 15 + 18, `about the transition (15 frames) and the build (15) move: ${moving}`);
  const loop = buildTimeline([{ ...plain, advance: 2, steps: [[{ start: 0, duration: 0.6, loop: true }]] }]);
  assert.equal(frameState(loop, loop.frames - 1).key, null, 'a looping emphasis never lets the picture rest');
  console.log('  ✓ only frames where something moves are drawn; the rest reuse the last picture');
}
{ // size and rate
  assert.deepEqual(videoSize(1280, 720, 720), { width: 1280, height: 720 });
  assert.deepEqual(videoSize(1280, 720, 1080), { width: 1920, height: 1080 });
  assert.deepEqual(videoSize(960, 720, 720), { width: 960, height: 720 }, '4:3 keeps its shape');
  assert.deepEqual(videoSize(720, 1280, 720), { width: 720, height: 1280 }, 'a vertical deck: the short side is 720');
  const thin = videoSize(4096, 64, 1080); assert(thin.width <= 4096 && thin.height >= 2 && thin.width * thin.height <= 1920 * 1080 + 4096 * 2, `a very long deck is clamped: ${JSON.stringify(thin)}`);
  const wide = videoSize(4096, 1024, 1080); assert(wide.width * wide.height <= 1920 * 1080 && wide.width <= 4096 && wide.height <= 4096, `the pixel cap holds: ${JSON.stringify(wide)}`);
  assert(wide.width * wide.height > 1920 * 1080 * 0.9, 'and uses most of it');
  assert.deepEqual([...dataUrlBytes('data:audio/webm,%FF%00%80a%C3%A9')], [0xff, 0x00, 0x80, 0x61, 0xc3, 0xa9], 'percent escapes are raw bytes, not UTF-8 text');
  assert.deepEqual([...dataUrlBytes('data:audio/webm,é')], [0xc3, 0xa9], 'a literal character is its UTF-8 bytes');
  assert.deepEqual([...dataUrlBytes('data:audio/webm;base64,/wCA')], [0xff, 0x00, 0x80], 'base64');
  assert.deepEqual([...dataUrlBytes('data:audio/webm;base64,%2FwCA')], [0xff, 0x00, 0x80], 'percent-encoded base64');
  const odd = videoSize(1123, 794, 720); assert(odd.width % 2 === 0 && odd.height % 2 === 0, 'sizes are even');
  assert(videoBitrate(1920, 1080) > videoBitrate(1280, 720));
  console.log('  ✓ 720p and 1080p follow the deck\'s shape with even sizes');
}
