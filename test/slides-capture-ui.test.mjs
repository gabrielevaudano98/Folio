// Slides → Insert → Screenshot and Screen recording. The picker is a window of its own, owned by the main process: the app page can only
// ask for it and gets the result (a saved picture; a one-shot recording grant). It has no API to list sources or grab a still.
// Proves: (a) the app page has no way to list sources or take a still, (b) a screenshot or a recording happens only through a choice made
// in the picker window (cancel adds nothing), (c) a getDisplayMedia request without a fresh pick recorded by main is refused.
// FOLIO_FAKE_CAPTURE stands in for the screens in the first run; the second run uses the real ones.
import fs from 'node:fs'; import path from 'node:path';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { workspace, runApp, errors, log } from './harness.mjs';

console.log('\nslides: screenshot and screen recording');
const menu = (label) => {
  if (!/^[\w .…]+$/.test(label)) throw new Error('Unexpected menu label: ' + label); // only plain words go into the page script
  return `[...document.querySelectorAll('#menu .menu-item')].find((b) => b.textContent.trim() === '${label}').click();1`;
};
const deck = '---\nmarp: true\n---\n\n# Capture\n\nText.\n';
const w = workspace('capture', 47696); const w2 = workspace('capture2', 47698); // removed when the process ends, pass or fail
process.on('exit', () => { for (const x of [w, w2]) fs.rmSync(x.tmp, { recursive: true, force: true }); }); fs.writeFileSync(path.join(w.ws, 'Capture.slides.md'), deck); fs.writeFileSync(path.join(w2.ws, 'Capture.slides.md'), deck);
const open = { js: "document.querySelector('[data-file=\"Capture.slides.md\"]').click();1", wait: 2200 };
const ins = (label) => [{ js: "document.querySelector('[data-sl=insert]').click();1", wait: 300 }, { js: menu(label), wait: 1500 }];
// the picker is its own window: these steps run in ITS page, as a person would use it
const pk = (js, wait = 250) => ({ picker: js, wait });
const pkLog = (js, wait = 150) => ({ picker: js, log: true, wait });
const pkKey = (k) => pk(`(document.activeElement || document).dispatchEvent(new KeyboardEvent('keydown', { key: '${k}', bubbles: true, cancelable: true }));1`);
const tiles = "[...document.querySelectorAll('.cap-tile')].map((b) => [b.textContent.trim(), b.getAttribute('aria-checked')])";
const hasShot = "!!document.querySelector('.sl-frame .sl-image img')";
const assets = (x) => { const d = path.join(x.ws, '.asset'); return fs.existsSync(d) ? fs.readdirSync(d).sort() : []; };

// `1/2` runs the first app session, `2/2` the other two, so the halves run side by side in CI; no argument runs all.
const part = process.argv[2] || 'all';
if (part !== '2/2') {
const r = await runApp(w, [
  { size: [1500, 950], wait: 1200 }, open,
  // (a) the app page's whole capture API: it can ask for the picker and withdraw a grant, nothing else
  log("[Object.keys(folio.capture).sort(), typeof folio.capture.sources, typeof folio.capture.still, typeof folio.capture.arm, typeof window.folioPicker, Object.keys(folio).filter((k) => /source|still|screen|desktop/i.test(k))]", 100),
  // the picker: three fake sources, arrows move the choice, Esc closes without adding anything
  ...ins('Screenshot…'),
  pkLog(tiles, 300),
  pkLog("[document.querySelector('h1').textContent, document.activeElement.className, document.querySelector('[data-go]').disabled, !!document.querySelector('[data-mic-row]:not([hidden])')]"),
  pkKey('ArrowDown'), pkKey('ArrowRight'), pkLog(tiles), // the screen is alone in its grid: arrows do not jump to the windows grid
  pk("document.querySelectorAll('.cap-tile')[1].focus();1", 100), pkKey('ArrowRight'), pkLog(tiles),
  pkKey('ArrowLeft'), pkLog("[...document.querySelectorAll('.cap-tile')].map((b) => b.getAttribute('aria-checked') + ':' + b.tabIndex).join(' ')"),
  pk("const c = document.querySelector('[data-hide]'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true }));1", 700),
  pkLog(tiles),
  // (b) nothing happened without a choice: the request is still waiting; Esc closes the picker and the answer is null
  log(hasShot, 50),
  pkKey('Escape'), pkLog('1', 300),
  log(hasShot, 100),
  // a screenshot of the window: Enter on the highlighted tile in the picker
  ...ins('Screenshot…'),
  pk("document.querySelectorAll('.cap-tile')[1].focus();1", 100), pkKey('Enter'),
  { js: "1", wait: 2500 },
  pkLog('1'),
  log(hasShot, 100),
  // a recording with the microphone, started in the picker and stopped from its bar
  ...ins('Screen recording…'),
  pkLog("[document.querySelector('h1').textContent, !!document.querySelector('[data-mic-row]:not([hidden])')]", 300),
  pk("document.querySelectorAll('.cap-tile')[0].click();document.querySelector('[data-mic]').checked = true;document.querySelector('[data-go]').click();1", 2500),
  log("[!!document.querySelector('.cap-bar'), document.querySelector('.cap-bar .cap-label')?.textContent, document.querySelector('.cap-bar [data-stop]') === document.activeElement]", 100),
  { js: "1", wait: 1500 },
  { js: "document.querySelector('.cap-bar [data-stop]').click();1", wait: 3500 },
  log("[!!document.querySelector('.cap-bar'), [...document.querySelectorAll('.sl-frame .sl-media')].length]", 100),
  // a recording that is cancelled in the picker records nothing
  ...ins('Screen recording…'),
  pk("document.querySelector('[data-cancel]').click();1", 800),
  log("[!!document.querySelector('.cap-bar'), [...document.querySelectorAll('.sl-frame .sl-media')].length]", 100),
  errors,
], { FOLIO_FAKE_CAPTURE: '1', FOLIO_FAKE_MEDIA: '1' });

const [api, t0, head, tScoped, t2, t1, t3, shotWhilePicking, closed, shotAfterCancel, afterEnter, afterShot, recHead, bar, afterRec, afterCancelRec, errs] = r.js;
assert.deepEqual(errs, [], r.log.slice(-3000));
assert.deepEqual(api, [['disarm', 'pick'], 'undefined', 'undefined', 'undefined', 'undefined', []], 'the app page can only ask for the picker: no list of sources, no still, no arm, no picker API');
console.log('  ✓ (a) the app page has no API to list sources, grab a still or arm a grant: only pick (open the picker) and disarm');
assert.equal(t0.length, 3); assert(t0.every(([, c]) => c === 'false')); assert.deepEqual(t0.map(([n]) => n).sort(), ['Fake screen', 'Fake window', 'Folio']);
assert.deepEqual(head, ['Take a screenshot', 'cap-tile', true, false], 'the first tile has the focus, nothing is chosen yet, and a screenshot has no microphone option');
assert(tScoped.every(([, c]) => c === 'false'), 'arrows stay inside the grid that holds the focused tile');
assert.equal(t2.filter(([, c]) => c === 'true').length, 1); assert.equal(t2[2][1], 'true', 'arrow keys move the choice along the tiles');
assert.match(t1, /true:0/); console.log('  ✓ the picker window lists screens and windows; arrows choose, one tile is in the tab order');
assert.deepEqual(t3.map(([n]) => n).sort(), ['Fake screen', 'Fake window'], 'Hide Folio\'s window leaves its own window out');
assert.equal(shotWhilePicking, false); assert.equal(closed, null, 'Esc closed the picker'); assert.equal(shotAfterCancel, false);
console.log('  ✓ Hide Folio\'s own window filters the list; Esc (cancel) closes the picker, answers null and adds nothing');
assert.equal(afterEnter, null, 'the picker closed after the choice'); assert.equal(afterShot, true);
assert.deepEqual(recHead, ['Record the screen', true], 'a recording offers the microphone');
assert.deepEqual(bar, [true, 'Recording', true], 'the recording bar shows with the Stop button focused'); assert.deepEqual(afterRec, [false, 1]);
assert.deepEqual(afterCancelRec, [false, 1], 'a cancelled recording adds nothing');
const text = w.read('Capture.slides.md');
const shot = text.match(/^!\[(screenshot-[\d-]+)\]\((\.asset\/[0-9a-f]{8}-screenshot-[\d-]+\.png)\)\{x=\d+ y=\d+ w=\d+ h=\d+\}$/m); assert(shot, text);
const png = PNG.sync.read(fs.readFileSync(path.join(w.ws, shot[2]))); assert.deepEqual([png.width, png.height], [640, 400]); console.log('  ✓ (b) Enter in the picker takes the screenshot in main; it is a PNG in .asset, inserted exactly like Insert, Image');
assert.equal(assets(w).filter((f) => /screenshot/.test(f)).length, 1, 'only the chosen screenshot was saved, none for the cancelled request');
const rec = text.match(/^::: media #media-1 src=(\.asset\/[0-9a-f]{8}-screen-recording-[\d-]+\.webm) poster=(\.asset\/[0-9a-f]{8}-screen-recording-[\d-]+\.png) x=\d+ y=\d+ w=640 h=\d+ :::$/m); assert(rec, text);
const webm = fs.readFileSync(path.join(w.ws, rec[1])); assert(webm.length > 1000, `${webm.length} bytes`); assert.deepEqual([...webm.subarray(0, 4)], [0x1a, 0x45, 0xdf, 0xa3], 'a WebM file');
PNG.sync.read(fs.readFileSync(path.join(w.ws, rec[2]))); console.log('  ✓ (b) a recording started in the picker saves a WebM in .asset and inserts a media object with a poster picture; the bar goes away; a cancelled one records nothing');
}

if (part !== '1/2') { // (c) and the recording that cannot be saved
// (c) the display-media handler, with the real handler and the real screens: no pick recorded by main, no capture
const dm = "navigator.mediaDevices.getDisplayMedia({ video: true }).then((s) => { s.getTracks().forEach((t) => t.stop()); return 'granted'; }, (e) => e.name)";
const ask = "window.__r = 'pending'; folio.capture.pick('record', 'Capture.slides.md').then((r) => { window.__r = r; }, (e) => { window.__r = 'ERR ' + e.message; }); 1";
const pickScreen = "(() => { const t = document.querySelector('.cap-tile[data-id^=\"screen:\"]'); if (!t) { document.querySelector('[data-cancel]').click(); return 'no-screen'; } t.click(); document.querySelector('[data-go]').click(); return t.dataset.id; })()";
const r2 = await runApp(w2, [
  { size: [1200, 800], wait: 1500 },
  log("[typeof folio.capture.sources, typeof folio.capture.still, typeof folio.capture.arm]", 100),
  log(dm, 1200),                                              // never picked
  log("folio.capture.pick('mic', null).then(() => 'ok', (e) => e.message)", 200), // not a mode
  log("folio.capture.pick('shot', '../outside.md').then(() => 'ok', (e) => 'refused')", 400), // a note outside the folder: refused before any picker
  { js: ask, wait: 1800 },                                     // picker open, waiting for a person
  log("window.__r", 50), log(dm, 1200),                       // asking is not picking: still refused
  pk("document.querySelector('[data-cancel]').click();1", 600),
  log("window.__r", 50), log(dm, 1200),                       // cancelled: refused, answer null
  { js: ask, wait: 1800 },
  pkLog(pickScreen, 1200),                                     // a person's choice in the picker window
  log("window.__r && typeof window.__r === 'object' ? [Object.keys(window.__r).sort().join(), typeof window.__r.id] : window.__r", 800),
  log(dm + ".then((a) => " + dm + ".then((b) => [a, b]))", 3500), // the first request gets the picked source, the second is refused
  { js: ask, wait: 1800 },
  pkLog(pickScreen, 800),
  { js: "1", wait: 16500 },                                    // the pick expires unused
  log(dm, 1200),
  errors,
], {});
const [none, d0, badMode, badNote, pend, d1, p2, d2, picked, gotShape, oneShot, picked3, d3, errs2] = r2.js;
assert.deepEqual(none, ['undefined', 'undefined', 'undefined']);
assert.deepEqual([d0, badMode, badNote, pend, d1, p2, d2, errs2], ['NotAllowedError', 'Unknown capture mode.', 'refused', 'pending', 'NotAllowedError', null, 'NotAllowedError', []], r2.log.slice(-2500));
console.log('  ✓ (c) getDisplayMedia without a fresh pick recorded by main is refused: never picked, only asked, or cancelled');
if (picked === 'no-screen') console.log('  - this display offers no screen source: the one-shot grant is covered by test/capture.test.mjs and test/capture-picker.test.mjs');
else {
  assert.deepEqual(gotShape, ['fake,mic,name', 'undefined'], 'the app page gets { name, mic, fake } and no source id: ' + JSON.stringify(gotShape));
  // the first request passes Folio's handler (it is granted, or the display itself cannot be captured here: AbortError, NotReadableError); only a NotAllowedError would mean Folio refused it
  assert.notEqual(oneShot[0], 'NotAllowedError', 'the picked source reaches the first request: ' + JSON.stringify(oneShot)); assert.equal(oneShot[1], 'NotAllowedError', 'and only the first: ' + JSON.stringify(oneShot));
  assert.notEqual(picked3, 'no-screen'); assert.equal(d3, 'NotAllowedError', 'a pick that is not used within seconds expires: ' + d3);
  console.log('  ✓ a source picked in the picker window is granted to the app window once; the next request, and a pick left unused, are refused');
}

// a recording that cannot be saved is not lost: it stays in memory, the window keeps asking for it, and closing again saves it
const w3 = workspace('capture3', 47699); process.on('exit', () => fs.rmSync(w3.tmp, { recursive: true, force: true }));
fs.writeFileSync(path.join(w3.ws, 'Capture.slides.md'), deck); fs.writeFileSync(path.join(w3.ws, '.asset'), 'a file where the asset folder should be');
const r3 = await runApp(w3, [
  { size: [1500, 950], wait: 1200 }, open,
  ...ins('Screen recording…'),
  pk("document.querySelectorAll('.cap-tile')[0].click();document.querySelector('[data-go]').click();1", 2500),
  { js: "document.querySelector('.cap-bar [data-stop]').click();1", wait: 3000 },
  log("[[...document.querySelectorAll('.toast')].map((t) => t.textContent), !!document.querySelector('.cap-bar'), !!globalThis.folioRecording, typeof globalThis.folioRecording?.retry, [...document.querySelectorAll('.sl-frame .sl-media')].length]", 100),
  log("folioRecording.finish().then(() => 'saved', (e) => e.message)", 500), // still failing: the window stays open and the recording is kept
  log("[!!globalThis.folioRecording, typeof globalThis.folioRecording?.retry]", 50),
  { diskRemove: path.join(w3.ws, '.asset'), wait: 200 },
  log("const f = folioRecording; Promise.all([f.finish(), f.finish()]).then((x) => 'saved' + (x[0] === x[1]), (e) => e.message)", 3000), // the problem is fixed: two closes at once share one retry, which saves it and puts it in the deck once
  log("[!!globalThis.folioRecording, [...document.querySelectorAll('.sl-frame .sl-media')].length]", 100),
  errors,
], { FOLIO_FAKE_CAPTURE: '1', FOLIO_FAKE_MEDIA: '1' });
const [held, again, still, fixed, placed, errs3] = r3.js;
assert.match(JSON.stringify(held[0]), /could not be saved/); assert.deepEqual(held.slice(1), [false, true, 'function', 0], r3.log.slice(-2500));
assert.match(again, /could not be saved|ENOTDIR|EEXIST|not a directory|exists/i); assert.deepEqual(still, [true, 'function']);
assert.equal(fixed, 'savedtrue'); assert.deepEqual(placed, [false, 1]); assert.deepEqual(errs3, []);
assert(fs.readdirSync(path.join(w3.ws, '.asset')).some((f) => /screen-recording-.*\.webm$/.test(f)));
console.log('  ✓ a recording that cannot be saved is kept in memory; closing the window again retries and, once it works, saves and places it');
}
