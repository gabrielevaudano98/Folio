// Layout bounds (#519, #527, #571): nothing in the ribbon or the review panel runs past the window, and the paragraph
// selects show their whole label, at 1400x900 and 900x620.
import assert from 'node:assert/strict';
import { workspace, runApp, open, errors, log } from './harness.mjs';

const w = workspace('bounds', 47651);
// elements of `sel` whose right edge is past the window (a visible one only)
const over = (sel) => `[...document.querySelectorAll('${sel}')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > innerWidth + 0.5 || r.left < -0.5); }).map((e) => e.className + '@' + Math.round(e.getBoundingClientRect().right))`;
const clipped = `[...document.querySelectorAll('#rb-style, #rb-turn')].filter((s) => s.getBoundingClientRect().width > 0 && s.scrollWidth > s.clientWidth).map((s) => s.id)`;
const r = await runApp(w, [
  { size: [1400, 900], wait: 1200 },
  open('pages/review.md'), { js: "document.querySelector('#view-switch [data-view=\"edit\"]').click();1", wait: 1500 },
  { js: "document.querySelector('#dock-tab-review').click();1", wait: 900 },
  log(over('.review-pane *')), // 0
  log(clipped), // 1
  { size: [900, 620], wait: 900 },
  log(clipped), // 2
  open('sheets/Rich.sheet.md'), { js: '1', wait: 1500 },
  log(over('.surface-sheet .rb-tabs > *, .surface-sheet .rb-panel *')), // 3
  errors,
]);
console.log(r.log.split('\n').filter((l) => l.startsWith('js ')).join('\n'));
assert.deepEqual(r.js[0], [], 'review panel inside the window at 1400');
assert.deepEqual(r.js[1], [], 'paragraph selects show their label at 1400');
assert.deepEqual(r.js[2], [], 'paragraph selects show their label at 900');
assert.deepEqual(r.js[3], [], 'Sheets ribbon inside the window at 900');
assert.deepEqual(r.js[4], [], 'no console errors');
console.log('layout bounds ok');
