// The capture picker is owned by the main process (src/main/capture-picker.js): its window is locked down, its IPC accepts only the
// picker's own page, the list of sources goes to that page alone, and the choice is recorded in main.
import assert from 'node:assert/strict';
import { createPicker, PICKER_STRINGS } from '../src/main/capture-picker.js';
import { createCapture } from '../src/main/capture.js';

console.log('\ncapture picker (main-owned)');
const handlers = new Map();
const ipcMain = { handle: (ch, fn) => handlers.set(ch, fn) };
const windows = [];
const appFrame = { id: 'app-main' };
const app = { isDestroyed: () => false, webContents: { mainFrame: appFrame }, getMediaSourceId: () => 'window:11:0', once() {} };
class FakeWin {
  constructor(o) {
    this.o = o; this.destroyed = false; this.ev = {}; this.sent = [];
    this.frame = { id: 'picker-main' };
    this.webContents = { mainFrame: this.frame, ev: {}, on: (n, f) => { this.webContents.ev[n] = f; }, setWindowOpenHandler: (f) => { this.webContents.open = f; }, send: (...a) => this.sent.push(a) };
    windows.push(this);
  }
  isDestroyed() { return this.destroyed; } setMenuBarVisibility() {} loadFile(f) { this.file = f; } once() {} on(n, f) { this.ev[n] = f; } show() {} focus() { this.focused = true; }
  destroy() { this.destroyed = true; this.ev.closed?.(); }
}
const sources = [{ id: 'screen:1:0', name: 'Screen 1', display_id: '1', thumbnail: { isEmpty: () => false, toDataURL: () => 'data:image/png;base64,AA==', toPNG: () => Buffer.from('p') } },
  { id: 'window:22:0', name: 'Terminal', thumbnail: { isEmpty: () => false, toDataURL: () => 'data:image/png;base64,AA==', toPNG: () => Buffer.from('t') } }];
let listCalls = 0;
const capture = createCapture({ desktopCapturer: { getSources: async () => { listCalls++; return sources; } }, getWin: () => app, platform: 'linux' });
const picker = createPicker({ BrowserWindow: FakeWin, ipcMain, nativeTheme: { shouldUseDarkColors: false, on() {} }, getWin: () => app, capture, settings: { language: 'en' }, preloadPath: '/p/preload.cjs', htmlPath: '/p/picker.html' });
const call = (ch, sender, frame, ...a) => handlers.get('cappick:' + ch)({ sender, senderFrame: frame }, ...a);
const asPicker = (w) => [w.webContents, w.frame];

// nothing is open: no channel answers anyone
for (const ch of ['init', 'list', 'choose', 'cancel']) assert.equal((await call(ch, app.webContents, appFrame, { id: 'screen:1:0' })).ok, false);
assert.equal(listCalls, 0); console.log('  ✓ with no picker open, no channel answers (and nothing is listed)');

let result; const p = picker.open({ mode: 'record' }).then((v) => { result = v; });
const w = windows[0];
assert.equal(w.o.parent, app); assert.equal(w.o.modal, true);
assert.deepEqual([w.o.webPreferences.contextIsolation, w.o.webPreferences.sandbox, w.o.webPreferences.nodeIntegration, w.o.webPreferences.preload], [true, true, false, '/p/preload.cjs']);
assert.equal(w.file, '/p/picker.html'); let denied = false; w.webContents.ev['will-navigate']({ preventDefault: () => { denied = true; } }); assert(denied); assert.deepEqual(w.webContents.open(), { action: 'deny' });
console.log('  ✓ the picker is a modal child window: contextIsolation, sandbox, no node, own preload, one local page, no navigation, no new windows');

// who may call: the app page (any frame), another window, a subframe of the picker: refused. Only the picker's main frame.
for (const [s, f] of [[app.webContents, appFrame], [app.webContents, w.frame], [w.webContents, { id: 'subframe' }], [{}, w.frame]]) {
  for (const ch of ['init', 'list', 'choose', 'cancel']) assert.deepEqual(await call(ch, s, f, { id: 'screen:1:0' }), { ok: false, error: 'Not allowed from here.' });
}
assert.equal(listCalls, 0, 'a refused caller gets no list'); console.log('  ✓ picker IPC answers only the picker window\'s own page: not the app page, not another frame');

const init = await call('init', ...asPicker(w)); assert.equal(init.ok, true); assert.equal(init.value.mode, 'record'); assert.deepEqual(Object.keys(init.value.strings).sort(), [...PICKER_STRINGS].sort());
// a choice before the list was shown, or of a source it never showed, is refused; the picker stays open
assert.equal((await call('choose', ...asPicker(w), { id: 'screen:1:0', mic: true })).ok, false);
const list = await call('list', ...asPicker(w), false); assert.deepEqual(list.value.sources.map((s) => s.id), ['screen:1:0', 'window:22:0']);
assert.equal((await call('choose', ...asPicker(w), { id: 'window:99:0' })).ok, false); assert.equal((await call('choose', ...asPicker(w), null)).ok, false);
await new Promise((r) => setTimeout(r, 10)); assert.equal(result, undefined, 'still open'); console.log('  ✓ a choice counts only for a source the picker was just shown');

assert.equal((await call('choose', ...asPicker(w), { id: 'window:22:0', mic: true })).ok, true); await p;
assert.deepEqual(result, { id: 'window:22:0', name: 'Terminal', mic: true }); assert.equal(w.destroyed, true);
assert.equal((await call('choose', ...asPicker(w), { id: 'screen:1:0' })).ok, false, 'a closed picker answers nobody'); console.log('  ✓ the choice is recorded in main and the window closes');

// the recorded choice arms the one-shot grant in main; the app window gets exactly that source, once
capture.arm(result.id); assert.equal(capture.take({ id: 'other' }), null); assert.equal(capture.take(appFrame), 'window:22:0'); assert.equal(capture.take(appFrame), null);
console.log('  ✓ the grant is made in main from the picked source: once, for the app window only');

// a screenshot picker never reports a microphone; cancel and closing resolve null; a second open does not stack windows
const p2 = picker.open({ mode: 'shot' }); const w2 = windows[1]; assert.equal((await call('init', ...asPicker(w2))).value.mode, 'shot');
assert.equal(await picker.open({ mode: 'shot' }), null); assert.equal(windows.length, 2, 'one picker at a time'); assert.equal(w2.focused, true);
await call('list', ...asPicker(w2), true); await call('choose', ...asPicker(w2), { id: 'screen:1:0', mic: true }); assert.deepEqual(await p2, { id: 'screen:1:0', name: 'Screen 1', mic: false });
const p3 = picker.open({ mode: 'record' }); const w3 = windows[2]; await call('cancel', ...asPicker(w3)); assert.equal(await p3, null);
const p4 = picker.open({ mode: 'record' }); windows[3].ev.closed(); assert.equal(await p4, null);
const p5 = picker.open({ mode: 'record' }); windows[4].webContents.ev['render-process-gone'](); assert.equal(await p5, null);
await assert.rejects(() => picker.open({ mode: 'video' }), /Unknown/);
assert.equal(await createPicker({ BrowserWindow: FakeWin, ipcMain, nativeTheme: { shouldUseDarkColors: false, on() {} }, getWin: () => null, capture, settings: {}, preloadPath: '', htmlPath: '' }).open({ mode: 'shot' }), null);
console.log('  ✓ cancel, closing the window, a crashed page and a missing app window all answer null; a screenshot has no microphone; one picker at a time');
