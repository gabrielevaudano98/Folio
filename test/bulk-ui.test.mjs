// Several sidebar items at once (Notion): Ctrl/⌘-click and Shift-click pick rows; the menu sets one icon on every picked page
// (only the icon line changes), moves them into a folder (one undo step) and moves them to the Trash. Checked on disk.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import electron from 'electron';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-bulk-ui-'));
const ws = path.join(tmp, 'ws'), ud = path.join(tmp, 'ud');
fs.mkdirSync(path.join(ws, 'dest'), { recursive: true }); fs.mkdirSync(ud);
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ workspace: ws, openTabs: [], mcpPort: 47637 }));
fs.writeFileSync(path.join(ws, 'a.md'), '# A\n\nText  kept.\n');
fs.writeFileSync(path.join(ws, 'b.md'), '---\ntitle: Bee\n---\n# B\n');
fs.writeFileSync(path.join(ws, 'c.md'), '# C\n');
fs.writeFileSync(path.join(ws, 'z.md'), '# Z stays\n');
const click = (f, mod) => `document.querySelector('[data-file="${f}"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ${mod}: true })); 1`;
const menu = (f) => `document.querySelector('[data-file="${f}"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 120 })); [...document.querySelectorAll('#menu .menu-item, #menu [role="menuitem"]')].map((e) => e.textContent.trim())`;
const pickItem = (re) => `(() => { const b = [...document.querySelectorAll('#menu .menu-item, #menu [role="menuitem"]')].find((e) => ${re}.test(e.textContent)); b.click(); return 1; })()`;
const steps = [
  { size: [1400, 900], wait: 1500 },
  { js: click('a.md', 'ctrlKey'), wait: 200 }, { js: click('c.md', 'shiftKey'), wait: 300 },
  { js: "[...document.querySelectorAll('#tree .tree-row[aria-selected=\"true\"]')].map((e) => e.dataset.file)", log: true, wait: 100 },
  { js: menu('b.md'), log: true, wait: 300 },
  { js: pickItem('/icon/i'), wait: 1500 },
  { js: "(() => { const c = document.querySelector('.emoji-cell'); const e = c.dataset.e; c.click(); return e; })()", log: true, wait: 2000 },
  { js: click('a.md', 'ctrlKey'), wait: 100 }, { js: click('b.md', 'ctrlKey'), wait: 200 },
  { js: menu('a.md'), wait: 300 }, { js: pickItem('/^Move to/'), wait: 400 },
  { js: "(() => { const i = document.querySelector('#palette-input'); i.value = 'dest'; i.dispatchEvent(new Event('input', { bubbles: true })); return document.querySelector('#palette-input').placeholder; })()", log: true, wait: 300 },
  { js: "document.querySelector('#palette-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); 1", wait: 2000 },
  { js: "[...document.querySelectorAll('#tree [data-file]')].map((e) => e.dataset.file).sort()", log: true, wait: 100 },
  { js: "Promise.all([window.folio.read('dest/a.md'), window.folio.read('dest/b.md')])", log: true, wait: 100 },
  { js: click('dest/a.md', 'ctrlKey'), wait: 100 }, { js: click('dest/b.md', 'ctrlKey'), wait: 200 },
  { js: menu('dest/a.md'), wait: 300 }, { js: pickItem('/Trash/'), wait: 500 },
  { js: "document.querySelector('[data-yes]').click(); 1", wait: 2000 },
  { js: "[...document.querySelectorAll('#tree [data-file]')].map((e) => e.dataset.file).sort()", log: true, wait: 100 },
  // Settings search: only matching rows and their sections stay; nothing matching says so
  { js: "document.querySelector('#btn-more').click(); [...document.querySelectorAll('#menu .menu-item')].find((e) => /^Settings/.test(e.textContent)).click(); 1", wait: 800 },
  { js: "(() => { const i = document.querySelector('#settings-search'); const vis = () => [...document.querySelectorAll('#settings-body .row')].filter((r) => r.offsetParent).length; const all = vis(); i.value = 'week'; i.dispatchEvent(new Event('input')); const one = [...document.querySelectorAll('#settings-body .row')].filter((r) => r.offsetParent).map((r) => r.querySelector('.row-title')?.textContent); i.value = 'zzqx'; i.dispatchEvent(new Event('input')); const none = [vis(), document.querySelector('#settings-none').hidden]; return [all > 2, one, none]; })()", log: true, wait: 200 },
  { js: 'window.__folioErrors || []', log: true, wait: 100 },
];
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
const stepsFile = path.join(tmp, 'steps.json'); fs.writeFileSync(stepsFile, JSON.stringify(steps));
const child = spawn(electron, ['.', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { env: { ...process.env, FOLIO_USER_DATA: ud, FOLIO_SHOT: stepsFile, FOLIO_NO_OS_NOTIFY: '1', FOLIO_FAKE_TRASH: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; child.stdout.on('data', (d) => (log += d)); child.stderr.on('data', (d) => (log += d));
const timer = setTimeout(() => child.kill(), 180000);
child.on('close', () => {
  clearTimeout(timer);
  const logs = log.split('\n').filter((l) => l.startsWith('js ')).map((l) => JSON.parse(l.slice(3)));
  console.log('\nbulk sidebar ui'); if (process.env.DEBUG) console.log(JSON.stringify(logs, null, 1));
  assert.equal(logs.length, 9, log.slice(-3000)); assert.deepEqual(logs.at(-1), []);
  assert.deepEqual(logs[0], ['a.md', 'b.md', 'c.md']);
  assert.ok(logs[1].some((x) => /3 items to Trash/.test(x)) && logs[1].some((x) => /Set icon on 3 pages/.test(x)), logs[1].join('|'));
  console.log('  ✓ Ctrl/⌘-click and Shift-click pick several rows; the menu acts on all of them');
  const e = logs[2];
  assert.equal(fs.readFileSync(path.join(ws, 'c.md'), 'utf8'), `---\nicon: ${e}\n---\n\n# C\n`);
  assert.equal(fs.readFileSync(path.join(ws, 'z.md'), 'utf8'), '# Z stays\n');
  console.log('  ✓ Set icon writes the same icon line into every picked page and nothing else');
  assert.match(logs[3], /2 items/);
  assert.deepEqual(logs[4], ['c.md', 'dest/a.md', 'dest/b.md', 'z.md']);
  assert.deepEqual(logs[5], [`---\nicon: ${e}\n---\n\n# A\n\nText  kept.\n`, `---\ntitle: Bee\nicon: ${e}\n---\n# B\n`]);
  console.log('  ✓ Move to… moves every picked page into the chosen folder');
  assert.deepEqual(logs[6], ['c.md', 'z.md']); assert.deepEqual(fs.readdirSync(path.join(ws, 'dest')), []);
  console.log('  ✓ Move to Trash removes every picked page after one confirmation');
  assert.deepEqual(logs[7], [true, ['Week starts on'], [0, false]]);
  console.log('  ✓ Settings search keeps only the matching rows and says when nothing matches');
});
