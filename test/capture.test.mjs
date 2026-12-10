// Screen capture grants (src/main/capture.js): a pick in Folio's picker arms ONE request for ONE listed source; everything else is refused.
import assert from 'node:assert/strict';
import { createCapture, ARM_MS, LISTED_MS } from '../src/main/capture.js';

console.log('\nscreen capture grants');
let clock = 1000; const now = () => clock;
const frame = { id: 'main' }; const other = { id: 'other' };
const win = { webContents: { mainFrame: frame }, getMediaSourceId: () => 'window:11:0' };
const thumb = (tag) => ({ isEmpty: () => false, toDataURL: () => 'data:image/png;base64,AA==', toPNG: () => Buffer.from('png-' + tag) }); // each source has its own picture, so a wrong-source still is caught
const sources = [{ id: 'screen:1:0', name: 'Screen 1', display_id: '1', thumbnail: thumb('screen1') }, { id: 'window:11:0', name: 'Folio', thumbnail: thumb('folio') }, { id: 'window:22:0', name: 'Terminal', thumbnail: thumb('terminal') }];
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
await cap.list(); assert.deepEqual(await cap.still('window:22:0'), Buffer.from('png-terminal')); assert.deepEqual(await cap.still('screen:1:0'), Buffer.from('png-screen1')); assert.deepEqual(calls.at(-1).types, ['screen']);
await cap.still('window:22:0'); assert.deepEqual(calls.at(-1).types, ['window']); assert(calls.at(-1).thumbnailSize.width >= 1920);
// a screen id is screen:<display id>:<index>: the picture is sized to that display, not the primary one
const displays = [{ id: 1, size: { width: 1000, height: 500 }, scaleFactor: 1 }, { id: 7, size: { width: 3000, height: 2000 }, scaleFactor: 2 }];
const two = createCapture({ desktopCapturer, screen: { getAllDisplays: () => displays, getPrimaryDisplay: () => displays[0] }, getWin: () => win, platform: 'linux', now });
await two.list(); sources.push({ id: 'screen:7:0', name: 'Screen 7', display_id: '7', thumbnail: thumb('screen7') }); await two.list(); await two.still('screen:7:0');
assert.deepEqual(calls.at(-1).thumbnailSize, { width: 6000, height: 4000 }, 'the second display keeps its own size');
await assert.rejects(() => cap.still('window:77:0'), /again/); console.log('  ✓ a still is taken only from a listed source, at full size');
const mac = createCapture({ desktopCapturer, getWin: () => win, platform: 'darwin', systemPreferences: { getMediaAccessStatus: () => 'denied' }, now });
assert.equal((await mac.list()).permission, 'denied'); assert.equal(cap.permission(), 'granted'); console.log('  ✓ macOS reports a missing screen recording permission so the picker can explain it');
// the display comes from the source's display_id, even when the middle of its id is something else
sources.push({ id: 'screen:0:0', name: 'Screen X', display_id: '7', thumbnail: thumb('screenx') }); await two.list(); await two.still('screen:0:0');
assert.deepEqual(calls.at(-1).thumbnailSize, { width: 6000, height: 4000 }); console.log('  ✓ a screen is sized by its display_id');
