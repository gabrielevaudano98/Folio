// Board in a narrow window (#507, follow-up of #540): below 1000 px the shape library and the Format panel start closed, each opens
// and closes with its own toggle (and Esc inside it), so neither can hide the canvas for good.
import assert from 'node:assert/strict';
import { workspace, runApp, open, errors, log, step } from './harness.mjs';

const w = workspace('board-narrow', 47649);
const B = '.surface-board';
const disp = (s) => `getComputedStyle(document.querySelector('${B} ${s}')).display`;
const press = (s) => step(`document.querySelector('${B} ${s}').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))`, 200);
const r = await runApp(w, [{ size: [900, 620], wait: 1200 }, open('System.board.md'), { js: '1', wait: 800 },
  log(`[${disp('.bd-lib')}, ${disp('.bd-inspector')}]`), // 0
  step(`document.querySelector('${B} [data-b=panel-lib]').click()`, 200),
  log(`[${disp('.bd-lib')}, ${disp('.bd-inspector')}, document.querySelector('${B} [data-b=panel-lib]').getAttribute('aria-pressed')]`), // 1
  press('.bd-lib'), log(`${disp('.bd-lib')}`), // 2
  step(`document.querySelector('${B} [data-b=panel-format]').click()`, 200), log(`${disp('.bd-inspector')}`), // 3
  step(`document.querySelector('${B} [data-b=panel-format]').click()`, 200), log(`${disp('.bd-inspector')}`), // 4
  // #516: "Open code" shows the syntax sheet full screen; Esc closes it
  step(`document.querySelector('${B} [data-b=panel-format]').click()`, 200),
  step(`document.querySelector('${B} [data-ins=open-code]').click()`, 300),
  log(`(()=>{const d=document.querySelector('dialog.bd-code-full'),r=d.getBoundingClientRect();return [d.open,r.width===innerWidth,r.height===innerHeight,d.querySelector('pre').textContent.includes('cylinder')]})()`), // 5
  step(`document.querySelector('dialog.bd-code-full [data-close]').click()`, 200), log(`document.querySelectorAll('dialog.bd-code-full').length`), // 6
  errors]);
const j = r.js; assert.equal(j.length, 8, r.log.slice(-1200));
const [a, b, c, d, e, full, gone, errs] = j; assert.deepEqual(errs, []);
assert.deepEqual(a, ['none', 'none']); console.log('  ✓ the shape library and the Format panel start closed in a narrow window');
assert.notEqual(b[0], 'none'); assert.equal(b[1], 'none'); assert.equal(b[2], 'true'); assert.equal(c, 'none'); console.log('  ✓ the Shapes toggle opens the library and Esc closes it');
assert.notEqual(d, 'none'); assert.equal(e, 'none'); console.log('  ✓ the Format toggle opens and closes the panel');
assert.deepEqual(full, [true, true, true, true]); assert.equal(gone, 0); console.log('  ✓ Open code shows the syntax sheet full screen and Close removes it');
