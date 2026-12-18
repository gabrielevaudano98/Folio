// Board canvas, by pointer (#11, #12, #13): a connector gets a bend point by dragging its +, and loses it by double-click;
// an end dragged onto another shape reconnects it; the pen draws a stroke that is saved as a view line; a sequence
// draws its messages top to bottom with an activation bar; the minimap shows while part of the board is off screen;
// rulers make guides by dragging, and a double-click removes one.
import { lit } from './lit.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { workspace, runApp, open, errors, log, step } from './harness.mjs';

const w = workspace('board-draw', 47643);
fs.writeFileSync(path.join(w.ws, 'Draw.board.md'), '# Draw\n\n```board\na: rect "A"\nb: rect "B"\nc: rect "C"\na -> b "go" =e1\n```\n\n<!-- board-view\na @40,40\nb @400,40\nc @400,300\n-->\n\n## Notes\n\n- [e1] Check the arrow (question)\n');
fs.writeFileSync(path.join(w.ws, 'Views.board.md'), '---\nboard:\n  version: 1\n  views:\n    onlya: id:a\n---\n# Views\n\n```board\na: rect "Aye"\nb: rect "Bee"\n```\n\n<!-- board-view\na @40,40\nb @300,40\npen p1 @500,40 "M0,0 l10,10"\n-->\n\n## Notes\n\n- [b] Check Bee\n');
fs.writeFileSync(path.join(w.ws, 'Big.board.md'), '# Big\n\n```board\na: rect "A"\nz: rect "Z"\n```\n\n<!-- board-view\na @0,0\nz @3000,2000\n-->\n');
fs.writeFileSync(path.join(w.ws, 'Seq.board.md'), '# Seq\n\n```board\nu: lifeline "User"\napi: lifeline "API"\nu ->> api "login"\napi -->> u "token"\n```\n');
fs.writeFileSync(path.join(w.ws, 'Ink.board.md'), '# Ink\n\n```board\na: rect "A"\n```\n\n<!-- board-view\na @40,40\npen keep @400,300 "M0,0 l30,0"\npen old @100,500 "M0,0 l60,0"\npen lock @100,504 "M0 0 L60 0" locked\n-->\n');
fs.writeFileSync(path.join(w.ws, 'Eraser.board.md'), '# Eraser\n\n```board\na: rect "A"\n```\n\n<!-- board-view\na @400,400\npen s1 @100,100 "M0,0 l60,0"\npen wide @100,300 "M0,0 l60,0" {width: 10000}\npen dot @100,500 "M0,0 L100.,0"\n-->\n');
const VOTES = '# Votes\n\n```board\na: rect "A" {votes: 2}\nb: rect "B" {votes: 7}\nc: rect "C"\n```\n\n<!-- board-view\na @40,40\nb @300,40\nc @500,40\n-->\n';
fs.writeFileSync(path.join(w.ws, 'Votes.board.md'), VOTES);
fs.writeFileSync(path.join(w.ws, 'VotesCol.board.md'), '# VotesCol\n\n```board\ng: group "G" {votes: 1}\nh: rect "Hidden" in g {votes: 9}\nc: rect "C" {votes: 3}\n```\n\n<!-- board-view\ng @0,0 400x200 collapsed\nh @20,40\nc @500,40\n-->\n');
const FRAG = '# Frag\n\n```board\nu: lifeline "User"\napi: lifeline "API"\nautonumber\nu ->> api "login"\nalt "ok"\napi -->> u "token"\nelse "no"\napi -->> u "error"\nend\n```\n';
fs.writeFileSync(path.join(w.ws, 'Frag.board.md'), FRAG);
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

const r = await runApp(w, [{ size: [1400, 900], wait: 1200 },
  open('Draw.board.md'), { js: '1', wait: 1000 }, { js: helpers, wait: 50 },
  // select the connector: its two ends and one + show
  step(`const [x,y]=__bd.mid('.b-edge[data-e] .b-edge-hit');__bd.fire('pointerdown',x,y,'.b-edge[data-e] .b-edge-hit');__bd.fire('pointerup',x,y)`, 300),
  log(`[${count('.bd-end')}, ${count('.bd-wpadd')}, ${count('.bd-wp')}]`), // 0
  // drag the + up: one bend point; double-click it: none
  step(`const [x,y]=__bd.mid('.bd-wpadd');__bd.drag('.bd-wpadd',[x,y-120])`, 500),
  log(`[${count('.bd-wp')}, ${count('.bd-wpadd')}]`), // 1
  step(`const [x,y]=__bd.mid('.bd-wp');__bd.fire('dblclick',x,y,'.bd-wp')`, 500),
  log(count('.bd-wp')), // 2
  // drag the arrow's end onto c
  step(`__bd.drag('.bd-end[data-end=to]',[460,330])`, 500),
  log(`[...document.querySelectorAll('${B} .b-edge[data-e]')].map((e)=>e.getAttribute('aria-label'))`), // 3
  // the pen: three points, one stroke
  step(`document.querySelector('${B} [data-b=pen]').click()`, 100),
  step(`__bd.fire('pointerdown',100,420);__bd.fire('pointermove',150,450);__bd.fire('pointermove',200,420);__bd.fire('pointermove',260,470);__bd.fire('pointerup',260,470)`, 500),
  log(`[${count('.b-drawing')}, document.querySelector('${B} [data-b=pen]').getAttribute('aria-pressed')]`), // 4
  // the keyboard: Esc leaves the pen; Tab reaches the stroke and arrows move it; B on the connector adds a bend point, arrows move it
  step(`document.querySelector('${B} .bd-canvas').focus()`, 50), kc('Escape'),
  step(`for(let i=0;i<10;i++){${ck('Tab')};if((document.querySelector('${B} .bd-canvas').getAttribute('aria-activedescendant')||'').endsWith('-d-stroke-1'))break}`, 300),
  log(`[document.querySelector('${B} [data-b=pen]').getAttribute('aria-pressed'), document.querySelector('${B} .bd-canvas').getAttribute('aria-activedescendant')]`), // 5
  kc('ArrowDown', '', 400),
  step(`for(let i=0;i<10;i++){${ck('Tab')};if(document.querySelector('${B} .b-edge.selected'))break}`, 300),
  kc('b', '', 400), kc('ArrowRight', '', 400),
  log(`[${count('.bd-wp')}, document.querySelector('${B} .bd-live').textContent]`), // 6
  // nothing selected: the board's status and a note from the Format panel; then a shape's status draws its pill
  step(`document.querySelector('${B} .bd-canvas').focus()`, 50), kc('Escape', '', 300),
  step(`const s=document.querySelector('${B} [data-board-status]');s.value='In review';s.dispatchEvent(new Event('change',{bubbles:true}))`, 500),
  step(`const f=document.querySelector('${B} [data-add-note]');f.value='Check the retry';f.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))`, 500),
  step(`for(let i=0;i<10;i++){${ck('Tab')};if(document.querySelector('${B} .bd-canvas').getAttribute('aria-activedescendant')?.endsWith('-n0'))break}`, 300),
  step(`const s=document.querySelector('${B} [data-n-status]');s.value='Blocked';s.dispatchEvent(new Event('change',{bubbles:true}))`, 500),
  // a note on a named connector: activating it in the panel selects that connector
  step(`__bd.fire('pointerdown',900,700);__bd.fire('pointerup',900,700)`, 400),
  step(`[...document.querySelectorAll('${B} .bd-note')].find((b)=>b.dataset.note==='e1').click()`, 400),
  log(`[${count('.b-status-blocked')}, ${count('.bd-notes li')}, document.querySelector('${B} .bd-live').textContent, ${count('.b-edge.selected')}]`), // 7
  // a sequence: messages go down, the API is active from the call to the return
  open('Seq.board.md'), { js: '1', wait: 1000 },
  log(`[[...document.querySelectorAll('${B} .b-edge[data-e] .b-edge-line')].map((p)=>p.getAttribute('d')), ${count('.b-act')}]`), // 8
  // a named view: a marquee over everything and Delete touch only the shapes shown; find skips the others
  open('Views.board.md'), { js: '1', wait: 1000 },
  step(`document.querySelector('${B} [data-b="arrange"]').click()`, 300),
  step(`[...document.querySelectorAll('.menu-item')].find((b)=>b.textContent.trim()==='onlya').click()`, 400),
  // Tab walks only what is drawn: the shape shown, then off the board (the hidden pen stroke is not reached)
  kc('Tab'), kc('Tab'), kc('Delete', '', 600),
  // a note on a hidden shape selects nothing, so Delete has nothing to remove
  step(`[...document.querySelectorAll('${B} .bd-note')].find((b)=>b.dataset.note==='b').click()`, 300), kc('Delete', '', 600),
  step(`const f=document.querySelector('${B} .bd-find input');f.value='Bee';f.dispatchEvent(new Event('input',{bubbles:true}))`, 300),
  log(`[${count('.b-node')}, document.querySelector('${B} .bd-find-n').textContent]`), // 9
  step(`__bd.fire('pointerdown',-200,-200);__bd.fire('pointermove',300,200);__bd.fire('pointermove',900,600);__bd.fire('pointerup',900,600)`, 400),
  kc('Delete', '', 800),
  // the minimap: hidden while the whole board fits; shown once zoomed in, a click there moves the view; the button hides it
  open('Big.board.md'), { js: '1', wait: 1000 },
  step(`window.__mm = [document.querySelector('${B} .bd-minimap').hasAttribute('hidden')]`, 50),
  step(`for (let i = 0; i < 6; i++) document.querySelector('${B} [data-b="zoom-in"]').click()`, 300),
  step(`const m = document.querySelector('${B} .bd-minimap'); __mm.push(m.hasAttribute('hidden'), m.querySelectorAll('.bd-mm-frame').length, m.querySelectorAll('.bd-mm-shape').length); window.__t0 = document.querySelector('${B} .bd-view').getAttribute('transform'); const r = m.getBoundingClientRect(); for (const t of ['pointerdown', 'pointerup']) m.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, clientX: r.right - 8, clientY: r.bottom - 8, pointerId: 1, button: 0 }))`, 300),
  step(`__mm.push(document.querySelector('${B} .bd-view').getAttribute('transform') !== __t0); document.querySelector('${B} [data-b="minimap"]').click()`, 200),
  log(`[...__mm, document.querySelector('${B} .bd-minimap').hasAttribute('hidden'), document.querySelector('${B} [data-b="minimap"]').getAttribute('aria-pressed')]`), // 10
  // rulers: drag from the top ruler for a horizontal guide, from the left one for a vertical guide; double-click removes one
  step(`document.querySelector('${B} [data-b="rulers"]').click()`, 200),
  step(`window.__gd = (ruler, x, y) => { const svg = document.querySelector('${B} .bd-canvas svg.bd-svg'), r = svg.getBoundingClientRect(), rl = document.querySelector('${B} ' + ruler).getBoundingClientRect(); const ev = (t, el, cx, cy) => el.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, clientX: cx, clientY: cy, pointerId: 1, button: 0 })); ev('pointerdown', document.querySelector('${B} ' + ruler), rl.left + 5, rl.top + 5); ev('pointermove', svg, r.left + x, r.top + y); ev('pointerup', svg, r.left + x, r.top + y); }; __gd('.bd-ruler-x', 300, 200)`, 500),
  step(`__gd('.bd-ruler-y', 400, 300)`, 500),
  step(`window.__g = [!document.querySelector('${B} .bd-ruler-x').hasAttribute('hidden'), document.querySelectorAll('${B} .bd-guide').length]; const svg = document.querySelector('${B} .bd-canvas svg.bd-svg'); for (let i = 0; i < 2; i++) { const h = document.querySelector('${B} .bd-guide-hit.bd-guide-x'), hr = h.getBoundingClientRect(), o = { bubbles: true, cancelable: true, clientX: hr.left + hr.width / 2, clientY: hr.top + 40, pointerId: 1, button: 0 }; h.dispatchEvent(new PointerEvent('pointerdown', o)); svg.dispatchEvent(new PointerEvent('pointerup', o)); } svg.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: 0, clientY: 0 }))`, 500),
  // a guide drag begun before switching documents (A→B→A) never lands
  step(`const rl = document.querySelector('${B} .bd-ruler-x').getBoundingClientRect(); document.querySelector('${B} .bd-ruler-x').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: rl.left + 5, clientY: rl.top + 5, pointerId: 1, button: 0 }))`, 200),
  open('Draw.board.md'), { js: '1', wait: 800 }, open('Big.board.md'), { js: '1', wait: 800 },
  step(`const svg = document.querySelector('${B} .bd-canvas svg.bd-svg'), r = svg.getBoundingClientRect(); for (const t of ['pointermove', 'pointerup']) svg.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, clientX: r.left + 350, clientY: r.top + 250, pointerId: 1, button: 0 })); __g.push(document.querySelectorAll('${B} .bd-guide').length)`, 500),
  // a guide press disarms on a press elsewhere: a double-click on empty canvas then adds a shape and keeps the guide
  step(`const svg = document.querySelector('${B} .bd-canvas svg.bd-svg'), r = svg.getBoundingClientRect(), h = document.querySelector('${B} .bd-guide-hit'), hr = h.getBoundingClientRect(), ev = (t, el, x, y) => el.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, button: 0 })); ev('pointerdown', h, hr.left + 40, hr.top + hr.height / 2); ev('pointerup', svg, hr.left + 40, hr.top + hr.height / 2); const px = r.left + r.width - 60, py = r.top + r.height - 60; for (let i = 0; i < 2; i++) { ev('pointerdown', svg, px, py); ev('pointerup', svg, px, py); } svg.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: px, clientY: py })); __g.push(document.querySelectorAll('${B} .bd-guide').length)`, 500),
  step(`document.querySelector('${B} [data-b="rulers"]').click()`, 200),
  log(`[...__g,document.querySelectorAll('${B} .bd-guide').length, document.querySelector('${B} .bd-ruler-x').hasAttribute('hidden')]`), // 11
  // ELK from the Layout menu: loaded on first use, then the board is laid out and the engine recorded
  open('Draw.board.md'), { js: '1', wait: 800 },
  step(`window.__pos = () => [...document.querySelectorAll('${B} .b-node[data-id]')].map((g) => g.dataset.id + '@' + g.getAttribute('transform')).sort().join(); window.__p0 = __pos(); document.querySelector('${B} [data-b="layout"]').click()`, 300),
  step(`[...document.querySelectorAll('.menu-item')].find((b) => b.textContent.trim() === 'Layered (ELK)').click()`, 2500),
  // the layout is only shown: Cancel puts the board back, then the same choice applied with Apply
  step(`window.__pv = [!document.querySelector('${B} .bd-preview').hidden, __pos() !== __p0]; document.querySelector('${B} [data-pv="cancel"]').click()`, 300),
  step(`window.__pv.push(__pos() === __p0, document.querySelector('${B} .bd-preview').hidden); document.querySelector('${B} [data-b="layout"]').click()`, 300),
  step(`[...document.querySelectorAll('.menu-item')].find((b) => b.textContent.trim() === 'Layered (ELK)').click()`, 2500),
  step(`document.querySelector('${B} [data-pv="apply"]').click()`, 400),
  log(`[document.querySelectorAll('${B} .b-node').length, __pos() !== __p0, ...__pv]`), // 12
  // the legend: shown by its button, a row per look; the button hides it again
  step(`document.querySelector('${B} [data-b="legend"]').click(); const l = document.querySelector('${B} .bd-legend'); window.__lg = [!l.hasAttribute('hidden'), l.querySelectorAll('.bd-lg-row').length, document.querySelector('${B} [data-b="legend"]').getAttribute('aria-pressed')]; document.querySelector('${B} [data-b="legend"]').click()`, 300),
  log(`[...__lg, document.querySelector('${B} .bd-legend').hasAttribute('hidden')]`), // 13
  // the highlighter draws a wide see-through stroke; the eraser takes whole strokes it passes over and nothing else
  open('Ink.board.md'), { js: '1', wait: 1000 },
  step(`document.querySelector('${B} [data-b=highlighter]').click()`, 100),
  step(`__bd.fire('pointerdown',100,300);__bd.fire('pointermove',160,320);__bd.fire('pointermove',220,300);__bd.fire('pointerup',220,300)`, 500),
  log(`[${count('.b-drawing')}, document.querySelector('${B} [data-b=highlighter]').getAttribute('aria-pressed'), document.querySelector('${B} [data-b=pen]').getAttribute('aria-pressed')]`), // 14
  step(`document.querySelector('${B} [data-b=eraser]').click()`, 100),
  step(`__bd.fire('pointerdown',90,500);__bd.fire('pointermove',130,502);__bd.fire('pointermove',170,500);__bd.fire('pointerup',170,500)`, 500),
  log(`[${count('.b-drawing')}, document.querySelector('${B} [data-b=eraser]').getAttribute('aria-pressed')]`), // 15
  // sequence fragments: a frame with its kind and operand, numbers on the messages, and nothing written on open
  open('Frag.board.md'), { js: '1', wait: 1000 },
  log(`[${count('.b-seq-frame')}, document.querySelector('${B} .b-seq-frame').textContent.replace(/\\s+/g, ' '), ${count('.b-seq-n')}, ${count('.b-seq-frame path.b-dash')}]`), // 16
  // the ranking: shown by its button, most votes first, a row selects its shape, nothing is written
  open('Votes.board.md'), { js: '1', wait: 1000 },
  step(`document.querySelector('${B} [data-b="ranking"]').click()`, 300),
  step(`const rk = document.querySelector('${B} .bd-ranking'); window.__rk = [!rk.hasAttribute('hidden'), [...rk.querySelectorAll('.bd-rk-label')].map((x) => x.textContent).join(), document.querySelector('${B} [data-b="ranking"]').getAttribute('aria-pressed')]; rk.querySelectorAll('.bd-rk-row')[1].click()`, 300),
  log(`[...__rk, document.querySelectorAll('${B} .b-node.selected').length, [...document.querySelectorAll('${B} .b-node.selected')].map((g) => g.dataset.id).join()]`), // 17
  step(`document.querySelector('${B} [data-b="ranking"]').click()`, 300),
  log(`document.querySelector('${B} .bd-ranking').hasAttribute('hidden')`), // 18
  // a voted shape inside a collapsed container is not drawn, so it has no row; the container itself does
  open('VotesCol.board.md'), { js: '1', wait: 1000 },
  step(`document.querySelector('${B} [data-b="ranking"]').click()`, 300),
  log(`[...document.querySelectorAll('${B} .bd-rk-label')].map((x) => x.textContent).join()`), // 19
  step(`document.querySelector('${B} [data-b="ranking"]').click()`, 200),
  // the eraser: the point where the pointer is released counts (no move after the press), its reach uses the width the renderer draws
  // (10000 is not drawn, so a stroke with it reaches as far as a plain one), and a stroke written with a trailing dot is found
  open('Eraser.board.md'), { js: '1', wait: 1000 },
  step(`const eb = document.querySelector('${B} [data-b=eraser]'); if (eb.getAttribute('aria-pressed') !== 'true') eb.click()`, 100), // the tool is still on from the board before
  step(`__bd.fire('pointerdown',100,150);__bd.fire('pointerup',130,100)`, 500),
  log(`[...document.querySelectorAll('${B} .b-drawing')].map((g) => g.dataset.d).join()`), // 20
  step(`__bd.fire('pointerdown',100,330);__bd.fire('pointermove',100,331);__bd.fire('pointerup',100,331)`, 500),
  log(`[...document.querySelectorAll('${B} .b-drawing')].map((g) => g.dataset.d).join()`), // 21
  step(`__bd.fire('pointerdown',150,500);__bd.fire('pointermove',151,501);__bd.fire('pointerup',151,501)`, 500),
  log(`[...document.querySelectorAll('${B} .b-drawing')].map((g) => g.dataset.d).join()`), // 22
  errors]);

console.log('\nboard: waypoints, reconnecting, pen, sequence (pointer)'); if (process.env.DEBUG) console.log(JSON.stringify(r.js, null, 1));
const j = r.js, fail = r.log.slice(-2500);
assert.equal(j.length, 24, fail);
assert.deepEqual(j[0], [2, 1, 0], fail);
assert.deepEqual(j[1], [1, 2]); assert.equal(j[2], 0);
console.log('  ✓ dragging the + on a connector adds a bend point; double-clicking it removes it');
assert.match(j[3][0], /to C\b|C,/, JSON.stringify(j[3]));
const draw = w.read('Draw.board.md');
assert.ok(draw.includes('a -> c "go" =e1'), draw);
console.log('  ✓ dragging an end onto another shape reconnects the connector');
assert.deepEqual(j[4], [1, 'true']);
assert.match(draw, /\npen stroke-1 @100,430 "M0,0 (?:l|c)[-\d, sc]+"\n/, draw);
console.log('  ✓ the pen draws a stroke, saved as a compact view line');
assert.equal(j[5][0], 'false'); assert.match(j[5][1], /-d-stroke-1$/);
assert.equal(j[6][0], 1); assert.match(j[6][1], /x \d+, y \d+/);
assert.match(draw, /\ne1 (?:to=\w+ )?via \d+,\d+\n/, draw);
console.log('  ✓ the keyboard reaches and moves a drawing, and adds and moves a bend point (B, arrows)');
const after = w.read('Draw.board.md');
assert.equal(j[7][0], 1, JSON.stringify(j[7])); assert.equal(j[7][1], 0, 'the connector panel shows'); assert.equal(j[7][3], 1, 'the note on e1 selects that connector');
assert.ok(after.startsWith('---\nboard: { status: In review }\n---\n# Draw\n') && after.includes('a: rect "A" {status: Blocked}') && after.endsWith('\n## Notes\n\n- [e1] Check the arrow (question)\n- Check the retry\n'), after);
console.log('  ✓ the Format panel sets the board status, adds a note and sets a shape status, which draws its pill');
const [paths, acts] = j[8];
const ys = paths.map((d) => Number(/^M[\d.]+,([\d.]+)/.exec(d)[1]));
assert.equal(paths.length, 2); assert.ok(ys[1] > ys[0], JSON.stringify(paths)); assert.equal(acts, 1);
assert.equal(w.read('Seq.board.md'), '# Seq\n\n```board\nu: lifeline "User"\napi: lifeline "API"\nu ->> api "login"\napi -->> u "token"\n```\n', 'opening a sequence writes nothing');
console.log('  ✓ a sequence draws its messages top to bottom with an activation bar, and opening it writes nothing');

assert.deepEqual(j[9], [1, 'No match'], 'a view draws its shapes only, and find skips the others');
const views = w.read('Views.board.md');
assert.ok(views.includes('b: rect "Bee"') && !views.includes('a: rect "Aye"') && views.includes('pen p1 @500,40'), views);
console.log('  ✓ with a named view, a marquee over everything and Delete remove only the shapes shown; find skips the others');
assert.deepEqual(j[10], [true, false, 1, 2, true, true, 'false'], 'minimap: hidden when all fits, shown when zoomed in, moves the view, turned off by its button');
console.log('  ✓ the minimap shows while part of the board is off screen, a click on it moves the view, and its button turns it off');
assert.deepEqual(j[11], [true, 2, 1, 1, 1, true], 'rulers: two guides made by dragging, one removed by a double-click, a drag begun before A→B→A not committed, a double-click elsewhere after a guide press keeps the guide, rulers turned off');
assert.match(w.read('Big.board.md'), /\nguides y -?\d+\n/, 'the horizontal guide is kept in the view section, and the stale drag added nothing');
assert.ok(!/\nguides /.test(w.read('Draw.board.md')), 'the stale guide drag never lands on the other document');
console.log('  ✓ dragging from a ruler makes a guide kept in the file; a double-click removes one');
assert.deepEqual(j[12].slice(2), [true, true, true, true], 'the layout is shown first (Cancel restores the board)'); assert.ok(j[12][0] > 0 && j[12][1], 'ELK moved the shapes: ' + JSON.stringify(j[12])); assert.match(w.read('Draw.board.md'), /\nlayout elk 0\.12\.2 \w\w\n/, 'the Layout menu runs ELK and records it');
console.log('  ✓ the Layout menu loads ELK on first use, lays the board out and records the engine');
assert.ok(j[13][0] && j[13][1] >= 2 && j[13][2] === 'true' && j[13][3], 'the legend shows a row per look and its button hides it: ' + JSON.stringify(j[13]));
assert.ok(!/legend/i.test(w.read('Draw.board.md')), 'the legend is never written');
console.log('  ✓ the Legend button shows a row per look the board uses, and hides it again');
assert.deepEqual(j[14], [4, 'true', 'false']);
assert.deepEqual(j[15], [3, 'true']);
const ink = w.read('Ink.board.md');
assert.ok(/\npen stroke-1 @100,\d+ "M0,0 (?:l|c)[-\d, sc]+" \{stroke: #9a9a9a; width: 14; opacity: 0.45\}\n/.test(ink), ink);
assert.ok(ink.includes('pen keep @400,300 "M0,0 l30,0"') && !ink.includes('pen old') && ink.includes('pen lock @100,504'), ink);
console.log('  ✓ the highlighter saves a wide see-through stroke and the eraser removes only the strokes it passes over');
assert.deepEqual(j[16], [1, 'alt[ok][no]', 3, 1], JSON.stringify(j[16]));
assert.equal(w.read('Frag.board.md'), FRAG, 'opening a sequence with fragments writes nothing');
console.log('  ✓ a sequence fragment is drawn as a frame with its operands, the messages are numbered, and opening writes nothing');
assert.deepEqual(j[17].slice(0, 3), [true, 'B,A', 'true'], JSON.stringify(j[17]));
assert.deepEqual(j[17].slice(3), [1, 'a'], 'the second row selects its own shape, A: ' + JSON.stringify(j[17]));
assert.equal(j[19], 'C,G', 'a shape hidden in a collapsed container is not ranked: ' + JSON.stringify(j[19]));
assert.equal(j[18], true, 'its button hides it again'); assert.equal(w.read('Votes.board.md'), VOTES, 'the ranking is never written');
console.log('  ✓ the Ranking button lists the shapes by votes, a row selects its shape, and nothing is written');
assert.equal(j[20], 'wide,dot', 'a release over a stroke erases it, though the pointer never moved after the press');
assert.equal(j[21], 'wide,dot', 'a 10000 width is not drawn, so the stroke reaches no further than a plain one');
assert.equal(j[22], 'wide', 'a stroke with a trailing-dot coordinate is found by the eraser');
const er = w.read('Eraser.board.md'); assert.ok(er.includes('pen wide @100,300') && !er.includes('pen s1') && !er.includes('pen dot'), er);
console.log('  ✓ the eraser counts where the pointer is released, uses the drawn width and finds trailing-dot coordinates');
assert.deepEqual(j[23], [], 'no errors in the page');
console.log('\n12 board drawing checks passed');
fs.rmSync(w.tmp, { recursive: true, force: true });
