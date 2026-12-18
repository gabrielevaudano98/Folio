// Board draw tools (#517): three pen presets, colour and width, lasso with group move/recolour/resize, the area eraser,
// ink to shape (rectangles, ellipses, arrows) and Present leaving the Draw tab.
import { lit } from './lit.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { workspace, runApp, open, errors, log, step } from './harness.mjs';

const w = workspace('board-ink', 47661);
fs.writeFileSync(path.join(w.ws, 'Tools.board.md'), '# Tools\n\n```board\na: rect "A"\n```\n\n<!-- board-view\na @700,40\n-->\n');
fs.writeFileSync(path.join(w.ws, 'Area.board.md'), '# Area\n\n```board\na: rect "A"\n```\n\n<!-- board-view\na @700,40\npen long @100,100 "M0,0 l200,0"\n-->\n');
fs.writeFileSync(path.join(w.ws, 'Shape.board.md'), '# Shape\n\n```board\na: rect "A"\n```\n\n<!-- board-view\na @700,40\n-->\n');
const B = '.surface-board';
// pointer events at board (model) coordinates; the listeners are on the svg, so an event on a child bubbles to them
const helpers = `window.__bd = {
  svg: () => document.querySelector('${B} .bd-canvas svg'),
  pt: (x, y) => { const v = document.querySelector('${B} .bd-view').transform.baseVal.consolidate().matrix; const r = __bd.svg().getBoundingClientRect(); return [r.left + v.e + x * v.a, r.top + v.f + y * v.d]; },
  fire: (type, x, y, sel) => { const [cx, cy] = __bd.pt(x, y); const el = sel ? document.querySelector('${B} ' + sel) : __bd.svg(); el.dispatchEvent(new (type === 'dblclick' ? MouseEvent : PointerEvent)(type, { bubbles: true, cancelable: true, clientX: cx, clientY: cy, pointerId: 1, button: 0 })); },
  mid: (sel) => { const b = document.querySelector('${B} ' + sel).getBBox(); return [b.x + b.width / 2, b.y + b.height / 2]; },
  drag: (sel, to) => { const [x, y] = __bd.mid(sel); __bd.fire('pointerdown', x, y, sel); __bd.fire('pointermove', (x + to[0]) / 2, (y + to[1]) / 2); __bd.fire('pointermove', to[0], to[1]); __bd.fire('pointerup', to[0], to[1]); },
}; 1`;
const ck = (k) => `document.querySelector('${B} .bd-canvas').dispatchEvent(new KeyboardEvent('keydown',{key:${lit(k)},bubbles:true,cancelable:true}))`;
const kc = (k, mods = '', wait = 250) => step(ck(k), wait);
const count = (sel) => `document.querySelectorAll('${B} ${sel}').length`;


const stroke = (y) => `__bd.fire('pointerdown',100,${y});__bd.fire('pointermove',160,${y + 30});__bd.fire('pointermove',220,${y});__bd.fire('pointermove',280,${y + 30});__bd.fire('pointerup',300,${y})`;
const styles = `[...document.querySelectorAll('${B} .b-drawing path.b-pen')].map((p) => p.getAttribute('style') || '')`;
const lasso = (x0, y0, x1, y1) => `__bd.fire('pointerdown',${x0},${y0});__bd.fire('pointermove',${x1},${y0});__bd.fire('pointermove',${x1},${y1});__bd.fire('pointermove',${x0},${y1});__bd.fire('pointerup',${x0},${y1})`;
const tf = `[...document.querySelectorAll('${B} .b-drawing path.b-pen')].map((p) => p.getAttribute('transform'))`;

const r = await runApp(w, [{ size: [1400, 900], wait: 1200 },
  open('Tools.board.md'), { js: '1', wait: 1000 }, { js: helpers, wait: 50 },
  log(`[document.querySelector('${B} [data-b=present]').dataset.rt, document.querySelector('${B} [data-b=pen]').dataset.rt, document.querySelectorAll('${B} [data-preset]').length]`), // 0
  // three pens: the three presets, each its own colour and width
  step(`document.querySelector('${B} [data-preset="0"]').click()`, 100), step(stroke(100), 400),
  step(`document.querySelector('${B} [data-preset="1"]').click()`, 100), step(stroke(200), 400),
  step(`document.querySelector('${B} [data-preset="2"]').click()`, 100), step(stroke(300), 400),
  log(`${styles}`), // 1
  // a preset's colour and width are changed by the controls while its pen is on
  step(`document.querySelector('${B} [data-ink-color="purple"]').click(); const wd = document.querySelector('${B} [data-b=ink-width]'); wd.value = '12'; wd.dispatchEvent(new Event('change', { bubbles: true }))`, 100),
  step(stroke(400), 400),
  log(`${styles}`), // 2
  // the lasso selects every stroke inside it; the colour control then recolours them all, one undo step
  step(`document.querySelector('${B} [data-b=lasso]').click()`, 100), step(lasso(50, 60, 340, 460), 400),
  log(`[${count('.b-drawing.selected')}, document.querySelector('${B} [data-b=lasso]').getAttribute('aria-pressed'), document.querySelector('${B} [data-b=pen]').getAttribute('aria-pressed')]`), // 3
  step(`window.__t0 = ${tf}; window.__w0 = document.querySelector('${B} .b-drawing').getBBox().width; document.querySelector('${B} [data-ink-color="green"]').click()`, 300),
  log(`${styles}`), // 4
  step(`document.querySelector('${B} [data-b=ink-bigger]').click()`, 300),
  log(`[document.querySelector('${B} .b-drawing').getBBox().width > __w0 * 1.1, ${count('.b-drawing.selected')}]`), // 5
  // dragging one of the selected strokes moves them all
  step(`window.__t1 = ${tf}; __bd.drag('.b-drawing[data-d="stroke-2"] .b-draw-hit', [__bd.mid('.b-drawing[data-d="stroke-2"] .b-draw-hit')[0] + 80, __bd.mid('.b-drawing[data-d="stroke-2"] .b-draw-hit')[1] + 20])`, 400),
  log(`[${tf}.every((t, i) => t !== __t1[i]), ${count('.b-drawing')}]`), // 6
  step(`document.querySelector('${B} .bd-canvas').dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,bubbles:true,cancelable:true}))`, 300),
  log(`${tf}.every((t, i) => t === __t1[i])`), // 7
  // the area eraser cuts a stroke in two instead of removing it
  open('Area.board.md'), { js: '1', wait: 1000 },
  step(`document.querySelector('${B} [data-b=eraser]').click(); document.querySelector('${B} [data-b=eraser-area]').click()`, 100),
  step(`__bd.fire('pointerdown',200,70);__bd.fire('pointermove',200,100);__bd.fire('pointermove',200,130);__bd.fire('pointerup',200,130)`, 500),
  log(`[...document.querySelectorAll('${B} .b-drawing')].map((g) => g.dataset.d).join()`), // 8
  // ink to shape: a rough arrow becomes a clean one, a rough rectangle a rectangle
  open('Shape.board.md'), { js: '1', wait: 1000 },
  step(`document.querySelector('${B} [data-preset="0"]').click()`, 100),
  step(`__bd.fire('pointerdown',100,100);__bd.fire('pointermove',160,103);__bd.fire('pointermove',230,99);__bd.fire('pointermove',300,100);__bd.fire('pointermove',282,86);__bd.fire('pointermove',300,100);__bd.fire('pointermove',282,114);__bd.fire('pointerup',283,114)`, 400),
  step(`__bd.fire('pointerdown',100,250);__bd.fire('pointermove',200,252);__bd.fire('pointermove',300,250);__bd.fire('pointermove',302,320);__bd.fire('pointermove',300,390);__bd.fire('pointermove',200,388);__bd.fire('pointermove',100,390);__bd.fire('pointermove',99,320);__bd.fire('pointermove',100,251);__bd.fire('pointerup',100,251)`, 400),
  step(`document.querySelector('${B} [data-b=lasso]').click()`, 100), step(lasso(60, 60, 340, 430), 400),
  log(`[${count('.b-drawing')}, ${count('.b-drawing.selected')}]`),
  step(`document.querySelector('${B} [data-b=autoshape]').click()`, 500),
  log(`[${count('.b-node')}, [...document.querySelectorAll('${B} .b-drawing path.b-pen')].map((p) => (p.getAttribute('d').match(/M/g) || []).length), [...document.querySelectorAll('${B} .b-node')].map((n) => n.dataset.id).join(), ${count('.b-drawing.selected')}]`), // 9
  errors]);

console.log('\nboard: draw tools (pens, lasso, area eraser, ink to shape)'); if (process.env.DEBUG) console.log(JSON.stringify(r.js, null, 1));
const j = r.js, fail = r.log.slice(-2500); 
assert.equal(j.length, 12, fail);
assert.equal(j[0][0], 'view', 'Present is on the View tab only: ' + j[0]); assert.match(j[0][1], /draw/); assert.equal(j[0][2], 3);
const st = j[1]; assert.equal(st.length, 3, fail);
assert.equal(st[0], '', 'the first pen is the plain default'); assert.ok(/--b-stroke:#[0-9a-f]{6}/.test(st[1]) && st[1].includes('--b-sw:4'), st[1]); assert.ok(st[2].includes('--b-sw:8') && st[2] !== st[1], st[2]);
assert.ok(j[2][3].includes('--b-sw:12') && j[2][3] !== j[2][2], 'a changed pen draws with its new colour and width: ' + j[2][3]);
console.log('  ✓ three pens draw with their own colour and width, and the controls change the pen in hand');
assert.deepEqual(j[3], [4, 'false', 'false'], fail);
assert.ok(new Set(j[4].map((s) => s.match(/--b-stroke:(#[0-9a-f]{6})/)?.[1])).size === 1 && /#/.test(j[4][0]), 'the lasso selection is recoloured together: ' + j[4]);
assert.deepEqual(j[5], [true, 4], 'the selection grows');
assert.deepEqual(j[6], [true, 4], 'the whole selection moves'); assert.equal(j[7], true, 'one undo puts the move back');
console.log('  ✓ the lasso selects several strokes; they are recoloured, enlarged and moved together');
assert.equal(j[8], 'stroke-1,stroke-2', 'the area eraser leaves the two ends of the stroke: ' + j[8]);
const area = w.read('Area.board.md'); assert.ok(!area.includes('pen long') && /pen stroke-1 @100,100/.test(area), area);
console.log('  ✓ the area eraser cuts a stroke in two');
assert.equal(j[10][0], 2, 'the rough rectangle became a shape: ' + JSON.stringify(j[10])); assert.deepEqual(j[10][1], [2], 'the rough arrow became a clean one (shaft and head): ' + JSON.stringify(j[10]));
console.log('  ✓ ink to shape makes a rectangle and an arrow');
assert.deepEqual(j[11], [], 'no errors in the page');
console.log('\n4 draw tool checks passed');
fs.rmSync(w.tmp, { recursive: true, force: true });
