// Folio Home screen (#495): shown when no file is open, lists files of every type, filters by type and search, opens a file,
// and starts a new document from a type card.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import electron from 'electron';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-home-ui-'));
const ws = path.join(tmp, 'ws'), ud = path.join(tmp, 'ud');
fs.mkdirSync(ws, { recursive: true }); fs.mkdirSync(ud);
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ workspace: ws, openTabs: [], homeAtStart: true, mcpPort: 47614 }));
fs.writeFileSync(path.join(ws, 'a.md'), '# Alpha\n'); fs.writeFileSync(path.join(ws, 'b.slides.md'), '# Deck\n'); fs.writeFileSync(path.join(ws, 'c.board.md'), '# Board\n');
const rows = "[...document.querySelectorAll('#home-results .home-open')].map((e) => e.dataset.open).sort()";
const steps = [
  { size: [1400, 900], wait: 1800 },
  { js: "(() => [!document.querySelector('#home').hidden, document.querySelectorAll('#home-cards [data-new]').length, document.querySelector('#home-tabs [aria-selected=true]').dataset.tab])()", log: true },
  { js: "(() => " + rows + ")()", log: true },
  { js: "document.querySelector('#home-chips [data-kind=slides]').click(); (" + rows + ")", log: true },
  { js: "document.querySelector('#home-chips [data-kind=all]').click(); const q = document.querySelector('#home-q'); q.value = 'a.md'; q.dispatchEvent(new Event('input')); (" + rows + ")", log: true },
  { js: "document.querySelector('#home-results [data-open=\"a.md\"]').click(); true", wait: 900 },
  { js: "[document.querySelector('#home').hidden, document.querySelector('#tabs').textContent.includes('a')]", log: true },
  { js: "document.querySelector('#btn-home').click(); document.querySelector('#home-tabs [data-tab=recent]').click(); (" + rows + ")", log: true, wait: 400 },
  { js: "window.__folioErrors || []", log: true, wait: 100 },
];
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true })); // after the last assertion, however it ends
const stepsFile = path.join(tmp, 'steps.json'); fs.writeFileSync(stepsFile, JSON.stringify(steps));
const child = spawn(electron, ['.', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { env: { ...process.env, FOLIO_USER_DATA: ud, FOLIO_SHOT: stepsFile, FOLIO_NO_OS_NOTIFY: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let out = ''; child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (out += d));
const timer = setTimeout(() => child.kill(), 180000);
child.on('close', () => {
  clearTimeout(timer);
  const logs = out.split('\n').filter((l) => l.startsWith('js ')).map((l) => JSON.parse(l.slice(3)));
  console.log('\nhome ui'); if (process.env.DEBUG) console.log(JSON.stringify(logs, null, 1));
  assert.equal(logs.length, 7, out.slice(-2000)); assert.deepEqual(logs.at(-1), []);
  const [open, all, slides, search, opened, recent] = logs;
  assert.deepEqual(open.slice(0, 2), [true, 4]); assert.equal(open[2], 'all', 'with nothing opened yet the Home starts on All files');
  assert.deepEqual(all, ['a.md', 'b.slides.md', 'c.board.md']);
  assert.deepEqual(slides, ['b.slides.md']); assert.deepEqual(search, ['a.md']);
  console.log('  ✓ Home opens with no file open, lists every type, filters by type and by search');
  assert.equal(opened[0], true); assert.deepEqual(recent, ['a.md']);
  console.log('  ✓ opening a file closes Home and Recent then lists it');
});
