// Board connector bend points on the canvas (#109 connectors, #11): a selected connector is dragged by its own line to
// make a bend point (snapping to a guide, else the grid), a bend point is a button with focus that arrows move and
// Delete removes, Shift+B moves focus to one, and every change is one undoable write of the view line only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { workspace, runApp, open, errors, log, step } from './harness.mjs';

const w = workspace('board-waypoints', 47731);
const SRC = '# Wp\n\n```board\na: rect "A"\nb: rect "B"\na -> b "go" =e1\n```\n\n<!-- board-view\na @40,40\nb @400,40\nguides x 315\n-->\n';
fs.writeFileSync(path.join(w.ws, 'Wp.board.md'), SRC);
const B = '.surface-board';
const helpers = `window.__bd = {
  svg: () => document.querySelector('${B} .bd-canvas svg'),
  pt: (x, y) => { const v = document.querySelector('${B} .bd-view').transform.baseVal.consolidate().matrix; const r = __bd.svg().getBoundingClientRect(); return [r.left + v.e + x * v.a, r.top + v.f + y * v.d]; },
  fire: (type, x, y, sel) => { const [cx, cy] = __bd.pt(x, y); const el = sel ? document.querySelector('${B} ' + sel) : __bd.svg(); el.dispatchEvent(new (type === 'dblclick' ? MouseEvent : PointerEvent)(type, { bubbles: true, cancelable: true, clientX: cx, clientY: cy, button: 0, pointerId: 1, buttons: type === 'pointerup' ? 0 : 1 })); },
  mid: (sel) => { const b = document.querySelector('${B} ' + sel).getBBox(); return [b.x + b.width / 2, b.y + b.height / 2]; },
  drag: (sel, to) => { const [x, y] = __bd.mid(sel); __bd.fire('pointerdown', x, y, sel); __bd.fire('pointermove', (x + to[0]) / 2, (y + to[1]) / 2); __bd.fire('pointermove', to[0], to[1]); __bd.fire('pointerup', to[0], to[1]); },
  key: (k, mods = {}) => { const el = document.activeElement; el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...mods })); },
  on: () => { const a = document.activeElement; return a && a.classList.contains('bd-wp') ? 'wp' + a.dataset.i : a && a.classList.contains('bd-canvas') ? 'canvas' : (a && a.tagName); },
}; 1`;
const count = (sel) => `document.querySelectorAll('${B} ${sel}').length`;
const canvas = `document.querySelector('${B} .bd-canvas')`;
const HIT = '.b-edge[data-e] .b-edge-hit';

const r = await runApp(w, [{ size: [1400, 900], wait: 1200 },
  open('Wp.board.md'), { js: '1', wait: 1000 }, { js: helpers, wait: 50 },
  // select the connector, then drag its own line up and to a guide at x 315 (the grid would give 320): one bend point
  step(`const [x,y]=__bd.mid('${HIT}');__bd.fire('pointerdown',x,y,'${HIT}');__bd.fire('pointerup',x,y)`, 300),
  log(`[${count('.bd-wp')}, ${count('.bd-wpadd')}]`), // 0: no bend yet, one + on the one segment
  step(`__bd.drag('${HIT}',[318,-80])`, 500),
  log(`[${count('.bd-wp')}, document.querySelector('${B} .bd-wp').getAttribute('aria-label')]`), // 1
  // a plain click on the selected line adds nothing
  step(`const [x,y]=__bd.mid('${HIT}');__bd.fire('pointerdown',x,y,'${HIT}');__bd.fire('pointerup',x,y)`, 300),
  log(count('.bd-wp')), // 2
  // Shift+B moves focus to the bend point; arrows move it (and keep focus), Alt+arrow by one pixel
  step(`${canvas}.focus()`, 50),
  step(`${canvas}.dispatchEvent(new KeyboardEvent('keydown',{key:'B',shiftKey:true,bubbles:true,cancelable:true}))`, 300),
  log('__bd.on()'), // 3
  step(`__bd.key('ArrowRight')`, 300), step(`__bd.key('ArrowDown',{altKey:true})`, 300),
  log(`[__bd.on(), document.querySelector('${B} .bd-wp').getAttribute('aria-label')]`), // 4
  // Delete removes it and focus goes back to the canvas
  step(`__bd.key('Delete')`, 400),
  log(`[${count('.bd-wp')}, __bd.on()]`), // 5
  // undo brings it back (one write per change), redo and undo again leave the file as it began
  step(`${canvas}.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,metaKey:true,bubbles:true,cancelable:true}))`, 500),
  log(count('.bd-wp')), // 6
  // redo takes it away again, undo brings it back
  step(`${canvas}.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,metaKey:true,shiftKey:true,bubbles:true,cancelable:true}))`, 500),
  log(count('.bd-wp')), // 7
  step(`${canvas}.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,metaKey:true,bubbles:true,cancelable:true}))`, 500),
  log(count('.bd-wp')), // 8
  // a bend point has a 24 px hit square under its marker, and a press on it grabs the point
  log(`[${count('.bd-wp-hit')}, Math.round(document.querySelector('${B} .bd-wp-hit').getBoundingClientRect().width)]`), // 9
  // pressing 2 px inside the corner of the hit square (outside the drawn marker; here the guide the point snapped to lies over it) grabs the point; undone after
  step(`const h=document.querySelector('${B} .bd-wp-hit'),r=h.getBoundingClientRect(),cx=r.left+2,cy=r.top+2,t=document.elementFromPoint(cx,cy),lab=()=>document.querySelector('${B} .bd-wp').getAttribute('aria-label'),b=lab();
    const f=(type,x,y)=>t.dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,clientX:x,clientY:y,button:0,pointerId:1,buttons:type==='pointerup'?0:1}));
    f('pointerdown',cx,cy);f('pointermove',cx+30,cy);f('pointermove',cx+80,cy);f('pointerup',cx+80,cy);
    window.__edge=[t.getAttribute('class'),b!==lab()]`, 500),
  step(`${canvas}.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,metaKey:true,bubbles:true,cancelable:true}))`, 500),
  // a second bend point is added and focused, then its addition is undone: focus goes to the one left, not to nowhere
  step(`${canvas}.focus()`, 50),
  step(`${canvas}.dispatchEvent(new KeyboardEvent('keydown',{key:'b',bubbles:true,cancelable:true}))`, 300),
  step(`${canvas}.dispatchEvent(new KeyboardEvent('keydown',{key:'B',shiftKey:true,bubbles:true,cancelable:true}))`, 300),
  step(`${canvas}.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,metaKey:true,bubbles:true,cancelable:true}))`, 400),
  log(`[__bd.on(), ${count('.bd-wp')}]`), // 10
  // double-click removes it too
  step(`const [x,y]=__bd.mid('.bd-wp');__bd.fire('dblclick',x,y,'.bd-wp')`, 500),
  log(count('.bd-wp')), // 7
  log('window.__edge'), // 12
  errors]);

console.log('\nboard: connector bend points (pointer and keyboard)'); if (process.env.DEBUG) console.log(JSON.stringify(r.js, null, 1));
const j = r.js, fail = r.log.slice(-2500);
assert.equal(j.length, 14, fail);
assert.deepEqual(j[0], [0, 1], fail);
assert.equal(j[1][0], 1, fail); assert.match(j[1][1], /^Bend point 1 of 1, x 315, y -?\d+\./, fail);
console.log('  ✓ dragging the selected connector by its line makes a bend point, snapped to a guide');
assert.equal(j[2], 1, 'a click on the line adds no bend point');
console.log('  ✓ a plain click on the line only selects it');
assert.equal(j[3], 'wp0', fail); assert.equal(j[4][0], 'wp0', 'focus stays on the bend point after each move');
assert.match(j[4][1], /x 325, y -79\b/, `one grid step right, one pixel down: ${j[4][1]}`);
assert.equal(j[5][0], 0, fail); assert.equal(j[5][1], 'canvas', fail);
console.log('  ✓ Shift+B focuses a bend point; arrows move it and keep focus; Delete removes it and returns to the canvas');
assert.equal(j[6], 1, 'undo restores the bend point');
assert.equal(j[7], 0, 'redo removes it again'); assert.equal(j[8], 1, 'and undo restores it');
assert.equal(j[9][0], 1); assert.ok(j[9][1] >= 24, `a hit square of at least 24 px: ${j[9][1]}`);
assert.equal(j[10][1], 1, fail); assert.notEqual(j[10][0], 'body', 'focus is never left on nothing'); assert.equal(j[10][0], 'wp0', 'undoing the addition moves focus to the bend point that is left');
assert.equal(j[11], 0, 'a double-click removes it');
const out = w.read('Wp.board.md');
assert.equal(out, SRC, 'the file is back to its first bytes: only the view line ever changed');
console.log('  ✓ undo restores it; the file round-trips to its original bytes');
assert.deepEqual(j[12], ['bd-guide-hit bd-guide-x', true], 'a press at the hit square’s edge, under the guide the bend point snapped to, grabs the bend point and moves it');
console.log('  ✓ a press at the edge of the 24 px hit square grabs the bend point');

// two bends 20 px apart: the + between them stays above the bends' hit squares, and dragging it adds a third bend
fs.writeFileSync(path.join(w.ws, 'Wp2.board.md'), '# Wp2\n\n```board\na: rect "A"\nb: rect "B"\na -> b "go" =e1\n```\n\n<!-- board-view\na @40,40\nb @400,40\ne1 via 200,-40 220,-40\n-->\n');
const r2 = await runApp(w, [{ size: [1400, 900], wait: 1200 },
  open('Wp2.board.md'), { js: '1', wait: 1000 }, { js: helpers, wait: 50 },
  step(`const [x,y]=__bd.mid('${HIT}');__bd.fire('pointerdown',x,y,'${HIT}');__bd.fire('pointerup',x,y)`, 300),
  log(`(() => { const a = document.querySelector('${B} .bd-wpadd[data-i="1"]').getBoundingClientRect(), x = a.left + a.width / 2, y = a.top + a.height / 2, t = document.elementFromPoint(x, y); return [t.getAttribute('class'), Math.round(document.querySelectorAll('${B} .bd-wp')[1].getBoundingClientRect().left - document.querySelectorAll('${B} .bd-wp')[0].getBoundingClientRect().left)]; })()`),
  step(`const a = document.querySelector('${B} .bd-wpadd[data-i="1"]').getBoundingClientRect(), x = a.left + a.width / 2, y = a.top + a.height / 2, t = document.elementFromPoint(x, y), pe = (type, dy) => (type === 'pointerdown' ? t : __bd.svg()).dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y + dy, button: 0, pointerId: 1, buttons: type === 'pointerup' ? 0 : 1 })); pe('pointerdown', 0); pe('pointermove', 20); pe('pointermove', 50); pe('pointerup', 50)`, 500),
  log(count('.bd-wp')),
  errors]);
assert.equal(r2.js.length, 3, r2.log.slice(-2500));
assert.equal(r2.js[0][0], 'bd-wpadd', `the + between two close bends is on top: ${r2.js[0]}`);
assert.equal(r2.js[1], 3, 'dragging it adds a bend point');
assert.match(w.read('Wp2.board.md'), /\ne1 via -?\d+,-?\d+ -?\d+,-?\d+ -?\d+,-?\d+\n/, 'the file has three via points on e1');
assert.deepEqual(r2.js[2], [], r2.log.slice(-2500));
console.log('  ✓ with two bends 20 px apart the + between them is not covered by their hit squares');
assert.deepEqual(j[13], [], fail);
fs.rmSync(w.tmp, { recursive: true, force: true });
