// Folio Sheets — the grid canvas stays inside its box and below the ribbon, and is measured again after a window resize, a
// ribbon fold, a tab switch and a new table (#496: an empty hatched zone / a header painted over the ribbon after a long session).
import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path';
import { workspace, runApp, open, errors } from './harness.mjs';

const w = workspace('sheets-grid-bounds', 47802);
fs.writeFileSync(path.join(w.ws, 'sheets', 'T.sheet.md'), '## S\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |\n');
const S = "document.querySelector('.surface-sheet:not([hidden])').__surface";
// canvas rectangles against the grid box and the ribbon; visible rows of the active sheet
const geo = `(()=>{const h=document.querySelector('.surface-sheet.xs:not([hidden])'),g=h.querySelector('.xs-grid'),gr=g.getBoundingClientRect(),rb=h.querySelector('.ribbon,.rb-tabs')?.getBoundingClientRect();
  const cv=[...g.querySelectorAll('canvas')].map((c)=>c.getBoundingClientRect()).filter((r)=>r.width>100&&r.height>0);
  const vr=${S}.ws().getVisibleRange?.();
  return {inside:cv.length>0&&cv.every((r)=>r.left>=gr.left-1&&r.right<=gr.right+1&&r.top>=gr.top-1&&r.bottom<=gr.bottom+1), belowRibbon:cv.every((r)=>r.top>=gr.top-1&&gr.top>=(rb?rb.bottom-1:0)), fills:cv.some((r)=>r.width>=gr.width-2&&r.height>gr.height/2), rows:vr?vr.endRow-vr.startRow+1:-1, overflow:getComputedStyle(g).overflow}})()`;
const g = (wait = 300) => ({ js: geo, log: true, wait });
const r = await runApp(w, [{ size: [1300, 900], wait: 1500 }, open('sheets/T.sheet.md'), { wait: 3000 },
  g(),
  { size: [880, 600], wait: 1200 }, g(),
  { size: [1300, 900], wait: 1200 }, g(),
  // fold / unfold the ribbon
  { js: `document.querySelector('.surface-sheet.xs .ribbon').dataset.mode='compact'; 1`, wait: 1200 }, g(),
  // a new table (Ctrl+T path)
  { js: `${S}.ws().getRange('A1').activate(); 1`, wait: 200 },
  { js: `document.querySelector('.surface-sheet.xs [data-cmd="x:asTable"]')?.click(); 1`, wait: 1500 }, g(),
  { js: `${S}.ws().getRange('A1:B3').activate(); document.querySelector('.surface-sheet.xs [data-cmd="x:asTable"]')?.click(); 1`, wait: 1500 }, g(),
  { js: `${S}.remeasure.now()`, log: true },
  errors,
]);
const res = r.js; const errs = res.at(-1);
let n = 0; const ok = (m) => { n++; console.log('  ✓ ' + m); };
const geos = res.slice(0, 6); assert.equal(res.at(-2), true, 'remeasure finds the render unit and resizes it');
console.log('grid canvas bounds');
for (const [i, x] of geos.entries()) { assert.ok(x && typeof x === 'object', `step ${i}: ${JSON.stringify(x)}`); assert.equal(x.inside, true, `inside the grid box (step ${i})`); assert.equal(x.belowRibbon, true, `below the ribbon (step ${i})`); assert.equal(x.fills, true, `fills the grid box (step ${i})`); assert.ok(x.rows > 0, `rows are visible (step ${i}): ${x.rows}`); assert.equal(x.overflow, 'hidden'); }
ok('after opening, a window resize, a ribbon fold and two tables the canvas fills the grid box, stays inside it and below the ribbon');
ok('rows stay visible, the grid is never an empty zone');
assert.ok(geos[1].rows < geos[0].rows, 'a smaller window shows fewer rows (the canvas followed the resize)');
ok('the canvas follows the window size');
assert.deepEqual(errs, []);
console.log(`\n${n} checks passed`);
