// #524: with no note open the start view offers a new note, sheet, slides and board (and the recent notes once there are
// some); the type buttons open the new-document sheet for that type.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import electron from 'electron';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-home-empty-'));
const ws = path.join(tmp, 'ws'), ud = path.join(tmp, 'ud');
fs.mkdirSync(ws, { recursive: true }); fs.mkdirSync(ud);
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ workspace: ws, openTabs: [] }));
fs.writeFileSync(path.join(ws, 'a.md'), '# A\n');
const steps = [
  { size: [1400, 900], wait: 1800 },
  { js: "[...document.querySelectorAll('#empty-state [data-act]')].map((b) => b.dataset.act)", log: true, wait: 100 },
  { js: "document.querySelector('#empty-state [data-act=\"new-board\"]').click(); 1", wait: 700 },
  { js: "[!!document.querySelector('dialog[open]')]", log: true, wait: 100 },
  { js: 'window.__folioErrors || []', log: true, wait: 100 },
];
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
const stepsFile = path.join(tmp, 'steps.json'); fs.writeFileSync(stepsFile, JSON.stringify(steps));
const child = spawn(electron, ['.', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { env: { ...process.env, FOLIO_USER_DATA: ud, FOLIO_SHOT: stepsFile, FOLIO_NO_OS_NOTIFY: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; child.stdout.on('data', (d) => (log += d)); child.stderr.on('data', (d) => (log += d));
const timer = setTimeout(() => child.kill(), 120000);
child.on('close', () => {
  clearTimeout(timer);
  const logs = log.split('\n').filter((l) => l.startsWith('js ')).map((l) => JSON.parse(l.slice(3)));
  console.log('\nstart view without a note');
  assert.equal(logs.length, 3, log.slice(-2000));
  assert.deepEqual(logs[0], ['new', 'quick-open', 'new-sheet', 'new-slides', 'new-board']);
  console.log('  ✓ the start view offers a note, quick open, a sheet, slides and a board');
  assert.deepEqual(logs[1], [true]);
  console.log('  ✓ a type button opens the new-document sheet');
  assert.deepEqual(logs[2], []);
});
