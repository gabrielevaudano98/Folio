// Toasts (#508): a page with N missing files shows one toast, at most two toasts are on screen with the rest queued, a key
// replaces a toast instead of stacking, a non-blocking error goes away by itself, and the stack sits under the toolbar.
import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path';
import { workspace, runApp, log, step, errors } from './harness.mjs';

const w = workspace('toast-stack', 47652);
fs.writeFileSync(path.join(w.ws, 'ghosts.md'), '# Ghosts\n\n![a](.asset/aaaaaaaa-one.png)\n\n![b](.asset/bbbbbbbb-two.png)\n\n![c](.asset/cccccccc-three.png)\n');
const vis = "[...document.querySelectorAll('#toasts .toast:not(.leaving)')]";
const r = await runApp(w, [{ size: [1400, 900], wait: 1200 },
  { js: "document.querySelector('[data-file=\"ghosts.md\"]').click(); 1", wait: 2500 },
  log(`${vis}.map((t) => t.textContent)`), // 0
  log("(() => { const r = document.querySelector('#toasts').getBoundingClientRect(); return [r.top >= 52, document.querySelector('#toasts').getAttribute('aria-live')]; })()"), // 1
  { js: 'null', wait: 8500 },
  log(`${vis}.length`), // 2
  step("for (const n of ['one', 'two', 'three']) window.__folioToast('e ' + n, { kind: 'error' }); window.__folioToast('k1', { key: 'k' }); window.__folioToast('k2', { key: 'k' })", 300),
  log(`${vis}.map((t) => t.querySelector('p').textContent)`), // 3
  { js: 'null', wait: 8000 },
  log(`${vis}.map((t) => t.querySelector('p').textContent)`), // 4
  errors]);
const j = r.js; assert.equal(j.length, 6, r.log.slice(-1500));
assert.equal(j[0].length, 1); assert.match(j[0][0], /3/); console.log('  ✓ three missing files give one toast');
assert.deepEqual(j[1], [true, 'polite']); console.log('  ✓ the stack sits under the toolbar and is a polite live region');
assert.equal(j[2], 0); console.log('  ✓ a non-blocking error goes away by itself');
assert.equal(j[3].length, 2); console.log('  ✓ two toasts at most are on screen, the others wait');
assert(j[4].some((t) => /k2|three/.test(t)) && !j[4].some((t) => t.includes('k1'))); console.log('  ✓ the queue moves on and a key replaces its toast');
assert.deepEqual(j[5], []);
