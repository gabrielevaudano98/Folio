// Board pages (#109 pages): a file with `## Page: Name` sections shows a tab bar; a tab opens that page's board, an
// edit on it is written inside its own section, and the first page is left as it was.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { workspace, runApp, open, errors, log, step } from './harness.mjs';

const w = workspace('board-pages', 47733);
const SRC = '# Pg\n\n```board\na: rect "A"\n```\n\n<!-- board-view\na @40,40\n-->\n\n## Page: Second\n\n```board\nb: rect "B"\nc: rect "C"\n```\n';
const file = path.join(w.ws, 'Pg.board.md');
fs.writeFileSync(file, SRC);
const B = '.surface-board';
const count = (sel) => `document.querySelectorAll('${B} ${sel}').length`;
const tabs = `[...document.querySelectorAll('${B} .bd-page')].map((b) => b.textContent + (b.getAttribute('aria-current') ? '*' : ''))`;
const nodes = `document.querySelectorAll('${B} .b-node').length`;

const r = await runApp(w, [{ size: [1400, 900], wait: 1200 },
  open('Pg.board.md'), { js: '1', wait: 1000 },
  log(`[${tabs}, ${nodes}, document.querySelector('${B} .bd-pages').hidden]`), // 0
  step(`document.querySelectorAll('${B} .bd-page')[1].click()`, 600),
  log(`[${tabs}, ${nodes}]`), // 1
  step(`document.querySelectorAll('${B} .bd-page')[0].click()`, 600),
  log(`[${tabs}, ${nodes}]`), // 2
  // a change on the second page is written inside its own section
  step(`document.querySelectorAll('${B} .bd-page')[1].click()`, 600),
  step(`const f=document.querySelector('${B} [data-add-note]');f.value='Second page note';f.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))`, 700),
  errors]);

console.log('\nboard: pages');
const j = r.js, fail = r.log.slice(-2500);
assert.equal(j.length, 4, fail); assert.deepEqual(j[3], [], `no errors: ${JSON.stringify(j[3])}`);
assert.deepEqual(j[0], [['Page 1*', 'Second'], 1, false], fail);
console.log('  ✓ a file with two pages shows two tabs and the first page');
assert.deepEqual(j[1], [['Page 1', 'Second*'], 2], fail);
console.log('  ✓ the second tab opens the second board');
assert.deepEqual(j[2], [['Page 1*', 'Second'], 1], fail);
console.log('  ✓ back on the first page');
const after = fs.readFileSync(file, 'utf8'), at = after.indexOf('## Page: Second');
assert.equal(after.slice(0, at), SRC.slice(0, at), 'the first page is byte for byte as it was');
assert.match(after.slice(at), /```\n\n## Notes\n\n- (\[[^\]]*\] )?Second page note/, after);
console.log('  ✓ a note added on the second page is written under that page, the first page untouched');
