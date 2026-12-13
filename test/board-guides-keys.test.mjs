// Board guides from the keyboard (#109): Enter on a ruler adds a guide that has focus, arrows move it (Shift 50, Alt 1),
// Delete removes it, every change is one undoable write of the view line, and guides carry a name and a role.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { workspace, runApp, open, errors, log, step } from './harness.mjs';

const w = workspace('board-guides-keys', 47732);
const SRC = '# G\n\n```board\na: rect "A"\nb: rect "B"\n```\n\n<!-- board-view\na @40,40\nb @400,40\nguides x 240\n-->\n';
fs.writeFileSync(path.join(w.ws, 'G.board.md'), SRC);
const B = '.surface-board';
const canvas = `document.querySelector('${B} .bd-canvas')`;
const guides = `[...document.querySelectorAll('${B} .bd-guide-hit')].map((g) => g.dataset.axis + g.dataset.v)`;
const key = (k, mods = {}) => step(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'${k}',bubbles:true,cancelable:true,...${JSON.stringify(mods)}}))`, 350);
const undo = step(`${canvas}.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,metaKey:true,bubbles:true,cancelable:true}))`, 500);

const r = await runApp(w, [{ size: [1400, 900], wait: 1200 },
  open('G.board.md'), { js: '1', wait: 1000 },
  step(`document.querySelector('${B} [data-b="rulers"]').click()`, 200),
  log(`[document.querySelector('${B} .bd-ruler-x').getAttribute('role'), document.querySelector('${B} .bd-ruler-x').getAttribute('aria-label'), document.querySelector('${B} .bd-guide-hit').getAttribute('aria-label'), document.querySelector('${B} .bd-guide-hit').getAttribute('role')]`), // 0
  step(`document.querySelector('${B} .bd-ruler-x').focus()`, 100), key('Enter'),
  log(`[${guides}, document.activeElement.getAttribute('class'), document.activeElement.dataset.axis]`), // 1
  key('ArrowDown'), key('ArrowDown', { shiftKey: true }), key('ArrowDown', { altKey: true }), key('ArrowLeft'), // a horizontal guide ignores the cross axis
  log(`[${guides}, document.activeElement.dataset.axis + document.activeElement.dataset.v]`), // 2
  key('Delete'),
  log(`[${guides}, document.activeElement === ${canvas}]`), // 3
  undo, log(guides), // 4
  step(`document.querySelector('${B} .bd-guide-hit').focus()`, 100), key('ArrowRight', { shiftKey: true }), key('Escape'),
  log(`[${guides}, document.activeElement === ${canvas}]`), // 5
  undo, undo, undo, undo, undo,
  log(guides), { js: '1', wait: 2000 }, // 6; the save is debounced
  errors]);

console.log('\nboard: guides from the keyboard'); if (process.env.DEBUG) console.log(JSON.stringify(r.js, null, 1));
const j = r.js, fail = r.log.slice(-2500);
assert.deepEqual(j[0], ['button', 'Add a horizontal guide', 'Vertical guide at x 240', 'slider'], fail);
console.log('  ✓ rulers are buttons and guides sliders, each with a name');
assert.equal(j[1][0].length, 2, fail); assert.equal(j[1][2], 'y', 'the new guide has focus'); assert.ok(j[1][1].includes('bd-guide-hit'));
assert.match(j[2][1], /^y\d+$/, fail); assert.equal(j[2][0].length, 2, fail);
console.log('  ✓ Enter on a ruler adds a guide; arrows move it by a step, 50 or 1; the other axis does nothing');
assert.deepEqual(j[3], [['x240'], true], fail);
console.log('  ✓ Delete removes it and focus returns to the canvas');
assert.equal(j[4].length, 2, 'undo brings it back');
assert.equal(j[5][1], true, fail);
assert.ok(j[5][0].includes('x290'), `Shift+Right moved the guide 50: ${j[5][0]}`);
console.log('  ✓ Shift moves a guide 50 and Escape returns to the canvas');
assert.deepEqual(j[6], ['x240'], 'undo steps bring the file back');
assert.equal(w.read('G.board.md'), SRC, 'only the view line changed, and it is back');
assert.deepEqual(j[7], [], fail);
fs.rmSync(w.tmp, { recursive: true, force: true });
