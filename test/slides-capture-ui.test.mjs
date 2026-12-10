// Slides → Insert → Screenshot and Screen recording: Folio's own picker (keyboard: arrows, Enter, Esc), the still saved into .asset and
// inserted like Insert → Image, the recording (WebM) with its Stop bar inserted as a media object with a poster, and the display-media
// handler: it grants nothing without a fresh pick. FOLIO_FAKE_CAPTURE stands in for the screens; the second run uses the real ones.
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
process.on('exit', () => { for (const x of [w, w2]) fs.rmSync(x.tmp, { recursive: true, force: true }); }); fs.writeFileSync(path.join(w.ws, 'Capture.slides.md'), deck);
const open = { js: "document.querySelector('[data-file=\"Capture.slides.md\"]').click();1", wait: 2200 };
const ins = (label) => [{ js: "document.querySelector('[data-sl=insert]').click();1", wait: 300 }, { js: menu(label), wait: 900 }];
const key = (k, sel = '.cap-dlg') => ({ js: `(document.activeElement.closest('${sel}') ? document.activeElement : document.querySelector('${sel}')).dispatchEvent(new KeyboardEvent('keydown', { key: '${k}', bubbles: true, cancelable: true }));1`, wait: 250 });
const tiles = "[...document.querySelectorAll('.cap-tile')].map((b) => [b.textContent.trim(), b.getAttribute('aria-checked')])";

const r = await runApp(w, [
  { size: [1500, 950], wait: 1200 }, open,
  // the picker: three fake sources, arrows move the choice, Esc closes without adding anything
  ...ins('Screenshot…'),
  log(tiles, 200),
  log("[document.querySelector('.cap-dlg h2').textContent, document.activeElement.className, document.querySelector('[data-go]').disabled]", 100),
  key('ArrowRight'), key('ArrowRight'), log(tiles, 100),
  key('ArrowLeft'), log("[...document.querySelectorAll('.cap-tile')].map((b) => b.getAttribute('aria-checked') + ':' + b.tabIndex).join(' ')", 100),
  { js: "const c = document.querySelector('[data-hide]'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true }));1", wait: 700 },
  log(tiles, 100),
  key('Escape'), log("!!document.querySelector('.cap-dlg')", 100),
  // a screenshot of the window: Enter on the highlighted tile
  ...ins('Screenshot…'),
  { js: "document.querySelectorAll('.cap-tile')[1].focus();1", wait: 100 }, key('Enter'),
  { js: "1", wait: 2500 },
  log("[!!document.querySelector('.cap-dlg'), !!document.querySelector('.sl-frame .sl-image img')]", 100),
  // a recording with the microphone, stopped from its bar
  ...ins('Screen recording…'),
  { js: "document.querySelectorAll('.cap-tile')[0].click();document.querySelector('[data-mic]').checked = true;document.querySelector('[data-go]').click();1", wait: 2500 },
  log("[!!document.querySelector('.cap-bar'), document.querySelector('.cap-bar .cap-label')?.textContent, document.querySelector('.cap-bar [data-stop]') === document.activeElement]", 100),
  { js: "1", wait: 1500 },
  { js: "document.querySelector('.cap-bar [data-stop]').click();1", wait: 3500 },
  log("[!!document.querySelector('.cap-bar'), [...document.querySelectorAll('.sl-frame .sl-media')].length]", 100),
  errors,
], { FOLIO_FAKE_CAPTURE: '1', FOLIO_FAKE_MEDIA: '1' });

const [t0, head, t2, t1, t3, closed, afterShot, bar, afterRec, errs] = r.js;
assert.deepEqual(errs, [], r.log.slice(-3000));
assert.equal(t0.length, 3); assert(t0.every(([, c]) => c === 'false')); assert(t0.map(([n]) => n).includes('Fake screen') && t0.map(([n]) => n).includes('Folio'));
assert.deepEqual(head, ['Take a screenshot', 'cap-tile', true], 'the first tile has the focus and nothing is chosen yet');
assert.equal(t2.filter(([, c]) => c === 'true').length, 1); assert.equal(t2[2][1], 'true', 'arrow keys move the choice along the tiles');
assert.match(t1, /true:0/); console.log('  ✓ the picker lists screens and windows; arrows choose, one tile is in the tab order');
assert.deepEqual(t3.map(([n]) => n), ['Fake screen', 'Fake window'], 'Hide Folio\'s window leaves its own window out'); assert.equal(closed, false); console.log('  ✓ Hide Folio\'s own window filters the list; Esc closes the picker and adds nothing');
assert.deepEqual(afterShot, [false, true]); console.log('  ✓ Enter takes the screenshot and it appears on the slide as a picture');
assert.deepEqual(bar, [true, 'Recording', true], 'the recording bar shows with the Stop button focused'); assert.deepEqual(afterRec, [false, 1]);
const text = w.read('Capture.slides.md');
const shot = text.match(/^!\[(screenshot-[\d-]+)\]\((\.asset\/[0-9a-f]{8}-screenshot-[\d-]+\.png)\)\{x=\d+ y=\d+ w=\d+ h=\d+\}$/m); assert(shot, text);
const png = PNG.sync.read(fs.readFileSync(path.join(w.ws, shot[2]))); assert.deepEqual([png.width, png.height], [640, 400]); console.log('  ✓ the still is a PNG in .asset, inserted exactly like Insert, Image');
const rec = text.match(/^::: media #media-1 src=(\.asset\/[0-9a-f]{8}-screen-recording-[\d-]+\.webm) poster=(\.asset\/[0-9a-f]{8}-screen-recording-[\d-]+\.png) x=\d+ y=\d+ w=640 h=\d+ :::$/m); assert(rec, text);
const webm = fs.readFileSync(path.join(w.ws, rec[1])); assert(webm.length > 1000, `${webm.length} bytes`); assert.deepEqual([...webm.subarray(0, 4)], [0x1a, 0x45, 0xdf, 0xa3], 'a WebM file');
PNG.sync.read(fs.readFileSync(path.join(w.ws, rec[2]))); console.log('  ✓ Stop saves a WebM in .asset and inserts a media object with a poster picture; the bar goes away');

// the display-media handler: no pick, no capture (no fake sources and no fake media switch here, so the real handler answers)
const dm = "navigator.mediaDevices.getDisplayMedia({ video: true }).then((s) => 'granted', (e) => e.name)";
const r2 = await runApp(w2, [
  { size: [1200, 800], wait: 1500 },
  log(dm, 1200),
  log("folio.capture.arm('screen:1:0').then(() => 'armed', (e) => e.message)", 200),
  log(dm, 1200),
  log("folio.capture.arm('window:1:0').then(() => 'armed', (e) => e.message).then(() => " + dm + ")", 1200),
  // the real grant path: list what the picker would list, arm one listed source, the first request gets it and the second is refused
  log("folio.capture.sources({}).then((r) => r.sources.filter((s) => s.kind === 'screen').map((s) => s.id))", 1500),
  log("folio.capture.sources({}).then((r) => { const s = r.sources.find((x) => x.kind === 'screen'); return s ? folio.capture.arm(s.id).then(() => " + dm + ".then((a) => " + dm + ".then((b) => [a, b]))) : 'no-screen'; })", 3000),
  errors,
], {});
const [d1, armedMsg, d2, d3, screens, oneShot, errs2] = r2.js;
assert.deepEqual([d1, armedMsg, d2, d3, errs2], ['NotAllowedError', 'Pick the screen or window again.', 'NotAllowedError', 'NotAllowedError', []], r2.log.slice(-2500));
if (screens.length && oneShot !== 'no-screen') {
  // the first request passes Folio's handler (it is granted, or the display itself cannot be captured here: AbortError, NotReadableError); only a NotAllowedError would mean Folio refused it
  assert.notEqual(oneShot[0], 'NotAllowedError', 'the armed source reaches the first request: ' + JSON.stringify(oneShot)); assert.equal(oneShot[1], 'NotAllowedError', 'and only the first: ' + JSON.stringify(oneShot));
  console.log('  ✓ an armed, listed source is granted once; the next request is refused');
} else console.log('  - this display offers no screen source: the one-shot grant is covered by test/capture.test.mjs only');
console.log('  ✓ getDisplayMedia without a fresh pick is refused, and a source the picker never listed cannot be armed');

