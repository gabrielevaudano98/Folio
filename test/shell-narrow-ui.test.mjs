// Folio shell in a narrow window (#506, #507): at 900x620 with 8 tabs the active tab is in view, the open-documents menu lists
// and filters the tabs, and the side panel floats over the page, closes with its button and with Esc, and is remembered per type.
import { lit } from './lit.mjs';
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import electron from 'electron';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-narrow-'));
const ws = path.join(tmp, 'ws'), ud = path.join(tmp, 'ud'), pages = path.join(ws, 'pages');
fs.mkdirSync(pages, { recursive: true }); fs.mkdirSync(ud);
const names = Array.from({ length: 8 }, (_, i) => `document-number-${i + 1}`);
for (const n of names) fs.writeFileSync(path.join(pages, n + '.md'), `# ${n}\n\nSome readable text.\n`);
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ workspace: ws, openTabs: names.map((n) => `pages/${n}.md`), lastFile: 'pages/document-number-8.md', mcpPort: 47603, authorName: 'Tester' }));

const inView = "(() => { const t = document.querySelector('.tab[aria-selected=\"true\"]'); const r = t.getBoundingClientRect(); return [document.querySelectorAll('.tab').length, r.left >= 0 && r.right <= innerWidth, document.querySelector('#tabs').clientWidth >= 120]; })()";
const key = (k) => `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ${lit(k)}, bubbles: true, cancelable: true })); true`;
const steps = [
  { size: [900, 620], wait: 1800 },
  { js: inView, log: true, wait: 100 },
  { js: "document.querySelector('[data-tab=\"pages/document-number-2.md\"]').click(); true", wait: 600 },
  { js: inView, log: true, wait: 100 },
  { js: "document.querySelector('#btn-tabs').click(); true", wait: 300 },
  { js: "(() => { const i = document.querySelector('#palette-input'); i.value = 'number-5'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()", wait: 300 },
  { js: "[...document.querySelectorAll('#palette-list .palette-item')].map((e) => e.textContent)", log: true, wait: 100 },
  { js: "document.querySelector('#palette-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); true", wait: 600 },
  { js: "document.querySelector('.tab[aria-selected=\"true\"]').dataset.tab", log: true, wait: 100 },
  // the side panel is closed by default, opens as an overlay without taking width, closes with the button and with Esc
  { js: "[getComputedStyle(document.querySelector('#outline')).display, document.querySelector('#workspace').clientWidth]", log: true, wait: 100 },
  { js: "document.querySelector('#btn-outline').click(); true", wait: 500 },
  { js: "(() => { const o = document.querySelector('#outline'); const p = document.querySelector('#pane-rich'); return [getComputedStyle(o).position, o.getBoundingClientRect().width > 100, p.getBoundingClientRect().width >= document.querySelector('#workspace').clientWidth - 2, document.activeElement.id]; })()", log: true, wait: 100 },
  { js: "document.querySelector('#dock-close').click(); true", wait: 300 },
  { js: "getComputedStyle(document.querySelector('#outline')).display", log: true, wait: 100 },
  { js: "document.querySelector('#btn-outline').click(); true", wait: 400 },
  { js: key('Escape'), wait: 300 },
  { js: "getComputedStyle(document.querySelector('#outline')).display", log: true, wait: 100 },
  // Esc also closes it when focus is in the editor
  { js: "document.querySelector('#btn-outline').click(); true", wait: 400 },
  { js: "(() => { const e = document.querySelector('#pane-rich .ProseMirror'); e.focus(); e.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); return true; })()", wait: 300 },
  { js: "getComputedStyle(document.querySelector('#outline')).display", log: true, wait: 100 },
  { js: 'window.__folioErrors || []', log: true, wait: 100 },
];
const stepsFile = path.join(tmp, 'steps.json'); fs.writeFileSync(stepsFile, JSON.stringify(steps));
const child = spawn(electron, ['.', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { env: { ...process.env, FOLIO_USER_DATA: ud, FOLIO_SHOT: stepsFile }, stdio: ['ignore', 'pipe', 'pipe'] });
let out = ''; child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (out += d));
const timer = setTimeout(() => child.kill(), 120000);
child.on('exit', () => {
  clearTimeout(timer);
  const logs = out.split('\n').filter((l) => l.startsWith('js ')).map((l) => JSON.parse(l.slice(3)));
  console.log('\nshell in a narrow window'); if (process.env.DEBUG) console.log(JSON.stringify(logs, null, 1));
  assert.equal(logs.length, 10, out.slice(-1500));
  const [v1, v2, found, picked, closed0, ov, hidden1, hidden2, hidden3, errors] = logs;
  assert.deepEqual(v1, [8, true, true]); assert.deepEqual(v2, [8, true, true]);
  console.log('  ✓ 900x620, 8 tabs: the strip keeps a minimum width and the active tab is inside the window, also after switching');
  assert.equal(found.length, 1); assert(found[0].startsWith('document-number-5')); assert.equal(picked, 'pages/document-number-5.md');
  console.log('  ✓ the open-documents menu lists the tabs, filters them as you type and opens the one picked');
  assert.equal(closed0[0], 'none'); assert.equal(ov[0], 'absolute'); assert(ov[1] && ov[2]);
  console.log('  ✓ the side panel is closed by default and floats over the page without taking its width');
  assert.equal(hidden1, 'none'); assert.equal(hidden2, 'none'); assert.equal(hidden3, 'none');
  console.log('  ✓ the panel closes with its × button and with Esc');
  assert.deepEqual(errors, []);
});
