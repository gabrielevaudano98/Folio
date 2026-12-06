// Screen capture grants (src/main/capture.js): a pick in Folio's picker arms ONE request for ONE listed source; everything else is refused.
import assert from 'node:assert/strict';
import { createCapture, ARM_MS, LISTED_MS } from '../src/main/capture.js';

console.log('\nscreen capture grants');
let clock = 1000; const now = () => clock;
const frame = { id: 'main' }; const other = { id: 'other' };
const win = { webContents: { mainFrame: frame }, getMediaSourceId: () => 'window:11:0' };
const thumb = { isEmpty: () => false, toDataURL: () => 'data:image/png;base64,AA==', toPNG: () => Buffer.from('png') };
const sources = [{ id: 'screen:1:0', name: 'Screen 1', thumbnail: thumb }, { id: 'window:11:0', name: 'Folio', thumbnail: thumb }, { id: 'window:22:0', name: 'Terminal', thumbnail: thumb }];
const calls = [];
const desktopCapturer = { getSources: async (o) => { calls.push(o); return sources; } };
const cap = createCapture({ desktopCapturer, getWin: () => win, platform: 'linux', now });

assert.equal(cap.take(frame), null, 'nothing was picked: refused'); assert.equal(cap.isArmed(frame), false);
const list = await cap.list(); assert.deepEqual(list.sources.map((s) => [s.id, s.kind, s.own]), [['screen:1:0', 'screen', false], ['window:11:0', 'window', true], ['window:22:0', 'window', false]]);
assert.equal((await cap.list({ hideOwn: true })).sources.some((s) => s.own), false); console.log('  ✓ the picker lists screens and windows, and can leave Folio\'s own window out');
assert.throws(() => cap.arm('window:99:0'), /again/); assert.equal(cap.isArmed(frame), false); console.log('  ✓ a source the picker never showed cannot be armed');
await cap.list({ hideOwn: true }); assert.throws(() => cap.arm('window:11:0'), /again/); console.log('  ✓ a source left out of the list (Folio\'s own, when hidden) cannot be armed either');
await cap.list(); cap.arm('window:22:0');
assert.equal(cap.isArmed(other), false); assert.equal(cap.take(other), null, 'another frame gets nothing'); assert.equal(cap.isArmed(frame), true);
assert.equal(cap.take(frame), 'window:22:0'); assert.equal(cap.take(frame), null); assert.equal(cap.isArmed(frame), false); console.log('  ✓ the armed source goes to the app window once; a second request, or another frame, is refused');
cap.arm('screen:1:0'); clock += ARM_MS + 1; assert.equal(cap.isArmed(frame), false); assert.equal(cap.take(frame), null); console.log('  ✓ a pick that is not used within seconds expires');
cap.arm('screen:1:0'); cap.disarm(); assert.equal(cap.take(frame), null); console.log('  ✓ disarm withdraws the pick');
clock += LISTED_MS + 1; assert.throws(() => cap.arm('screen:1:0'), /again/); console.log('  ✓ an old list cannot be used to arm');
await cap.list(); assert.deepEqual(await cap.still('window:22:0'), Buffer.from('png')); assert.deepEqual(calls.at(-1).types, ['window']); assert(calls.at(-1).thumbnailSize.width >= 1920);
await assert.rejects(() => cap.still('window:77:0'), /again/); console.log('  ✓ a still is taken only from a listed source, at full size');
const mac = createCapture({ desktopCapturer, getWin: () => win, platform: 'darwin', systemPreferences: { getMediaAccessStatus: () => 'denied' }, now });
assert.equal((await mac.list()).permission, 'denied'); assert.equal(cap.permission(), 'granted'); console.log('  ✓ macOS reports a missing screen recording permission so the picker can explain it');
