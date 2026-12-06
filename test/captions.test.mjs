// Folio live captions, the parts that need no window: the caption line buffer and its fade-out, the one-speech-job-at-a-time
// rule, the engine settings (short segments, two threads) and the microphone shared by narration and captions.
import assert from 'node:assert/strict';
import { wrapCaption, createCaptionBuffer, HIDE_AFTER_MS, LINE_CHARS } from '../src/renderer/captions-core.js';
import { createSharedMic } from '../src/renderer/shared-mic.js';
import { speechConflict, captionAvailability, captionThreads, CAPTION_ASR, CAPTION_SEGMENT_SEC, CAPTION_MAX_THREADS, CAPTION_MAX_QUEUE } from '../src/main/meeting/captions-core.js';

console.log('\ncaptions');

assert.deepEqual(wrapCaption('', 20), []);
assert.deepEqual(wrapCaption('one two three four five', 9), ['one two', 'three', 'four five']);
assert.deepEqual(wrapCaption('  spaced \n out\ttext ', 40), ['spaced out text']);
assert.deepEqual(wrapCaption('supercalifragilistic word', 10), ['supercalifragilistic', 'word'], 'a word longer than a line stands alone');
assert.ok(wrapCaption('lorem ipsum dolor sit amet '.repeat(10)).every((l) => l.length <= LINE_CHARS));
console.log('  ✓ text wraps at spaces into lines no longer than the bar holds');

{
  const b = createCaptionBuffer({ maxLines: 2, maxChars: 20, hideAfterMs: 5000 });
  assert.deepEqual(b.lines(0), []); assert.equal(b.nextExpiry(0), null);
  b.push('hello world', 1000);
  assert.deepEqual(b.lines(1000), ['hello world']);
  b.push('this is the second caption line', 2000); // wraps to two lines: only the last two of three stay
  assert.deepEqual(b.lines(2000), ['this is the second', 'caption line'], 'only the last two lines are kept');
  assert.equal(b.nextExpiry(2000), 5000);
  assert.deepEqual(b.lines(6999), ['this is the second', 'caption line']);
  assert.deepEqual(b.lines(7000), [], 'a few seconds after the last words the bar is empty');
  assert.equal(b.nextExpiry(7000), null);
  b.push('a', 10000); b.push('b', 12000);
  assert.deepEqual(b.lines(14000), ['a', 'b']);
  assert.deepEqual(b.lines(15000), ['b'], 'an older line leaves before a newer one');
  b.clear(); assert.deepEqual(b.lines(12000), []);
  assert.equal(HIDE_AFTER_MS, 5000);
}
console.log('  ✓ the buffer keeps the last two lines and each fades out after five seconds of silence');

assert.equal(speechConflict('captions', {}), null);
assert.equal(speechConflict('meeting', {}), null);
assert.equal(speechConflict('captions', { meeting: true }), 'meeting-running', 'captions refuse while a meeting records (or writes its notes)');
assert.equal(speechConflict('meeting', { captions: true }), 'captions-running', 'the recorder refuses while captions run');
assert.equal(speechConflict('captions', { captions: true }), 'captions-running');
assert.equal(speechConflict('captions', { meeting: true, captions: true }), 'meeting-running');
console.log('  ✓ only one speech job runs at a time, in both directions');

assert.equal(captionAvailability({ supported: false, installed: false }), 'unsupported');
assert.equal(captionAvailability({ supported: true, installed: false }), 'not-installed');
assert.equal(captionAvailability({ supported: true, installed: true }), null);
assert.equal(captionAvailability({ supported: false, installed: false, fake: true }), null);
assert.equal(captionThreads(2), 2); assert.equal(captionThreads(4), CAPTION_MAX_THREADS); assert.equal(captionThreads(0), 1); assert.equal(captionThreads(NaN), 1);
assert.ok(CAPTION_SEGMENT_SEC <= 3 && CAPTION_SEGMENT_SEC >= 2); assert.ok(CAPTION_MAX_QUEUE >= 1 && CAPTION_MAX_QUEUE <= 3);
{
  const { COMPONENTS, FEATURES, validateCatalog, featureSupported } = await import('../src/main/features/catalog.js');
  const f = FEATURES['meeting-recorder'];
  assert.equal(CAPTION_ASR, 'parakeet-tdt-0.6b-v3-int8'); assert.equal(COMPONENTS[CAPTION_ASR].modelType, 'nemo_transducer');
  assert.deepEqual(f.captions, ['sherpa-runtime', 'silero-vad', CAPTION_ASR], 'captions need the runtime, the voice detector and Parakeet');
  assert.ok(!f.captions.includes('whisper-large-v3-turbo-int8') && f.required.includes('whisper-large-v3-turbo-int8'), 'meetings stay on Whisper, captions never load it');
  assert.deepEqual(validateCatalog(), []); assert.ok(featureSupported('meeting-recorder', 'win32', 'win32-x64'));
}
console.log('  ✓ availability reasons, two threads at most, short segments and a short queue');

{
  let opened = 0, stopped = 0, fail = false;
  const track = { readyState: 'live', stop: () => stopped++ };
  const fakeStream = () => ({ getTracks: () => [track], getAudioTracks: () => [track] });
  const m = createSharedMic(async () => { opened++; if (fail) throw new Error('denied'); await new Promise((r) => setTimeout(r, 5)); return fakeStream(); });
  const [a, b] = await Promise.all([m.acquire(), m.acquire()]);
  assert.equal(opened, 1, 'narration and captions open the microphone once'); assert.equal(a.stream, b.stream); assert.equal(m.users(), 2);
  a.release(); a.release(); assert.equal(stopped, 0, 'the device stays open while one of them listens'); assert.equal(m.users(), 1);
  b.release(); assert.equal(stopped, 1, 'the last one to let go closes it'); assert.equal(m.users(), 0);
  const c = await m.acquire(); assert.equal(opened, 2, 'a later user opens it again'); c.release();
  { const d = await m.acquire(); track.readyState = 'ended'; const e = await m.acquire(); assert.equal(opened, 4, 'a stream whose device is gone is opened again'); track.readyState = 'live'; d.release(); e.release(); }
  fail = true; await assert.rejects(m.acquire(), /denied/); assert.equal(m.users(), 0);
  fail = false; (await m.acquire()).release(); assert.equal(opened, 6, 'a refused open does not poison the next');
}
console.log('  ✓ narration and captions share one microphone stream; the last to leave closes it');
