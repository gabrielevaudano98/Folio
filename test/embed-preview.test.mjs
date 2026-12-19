// #532: the Ctrl+P preview of a board shows the drawing (an SVG), not the code of the board block
import { lit } from './lit.mjs';
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import electron from 'electron';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-embed-'));
const ws = path.join(tmp, 'ws'), ud = path.join(tmp, 'ud');
fs.cpSync(new URL('./fixture', import.meta.url), ws, { recursive: true }); fs.mkdirSync(ud);
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ workspace: ws, openTabs: [], mcpPort: 47678 }));
const ctrlP = "document.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', ctrlKey: true, metaKey: " + String(process.platform === 'darwin') + ", bubbles: true, cancelable: true })); true";
const type = (v) => `(() => { const i = document.querySelector('#search-input'); i.value = ${lit(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`;
const steps = [
  { size: [1400, 900], wait: 1200 },
  { js: `document.querySelector('[data-file="Roadmap.md"]').click();1`, wait: 3000 },
  { js: `[...document.querySelectorAll('.rich-embed')].map((b) => [b.querySelector('span').textContent, b.querySelectorAll('.rich-embed-body table').length, b.querySelectorAll('.rich-embed-body svg').length])`, log: true, wait: 600 },
  { js: 'window.__folioErrors||[]', log: true, wait: 100 },
];
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
const stepsFile = path.join(tmp, 'steps.json'); fs.writeFileSync(stepsFile, JSON.stringify(steps));
const child = spawn(electron, ['.', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { env: { ...process.env, FOLIO_USER_DATA: ud, FOLIO_SHOT: stepsFile }, stdio: ['ignore', 'pipe', 'pipe'] });
let out = ''; child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (out += d));
const timer = setTimeout(() => child.kill(), 60000);
child.on('exit', () => {
  clearTimeout(timer);
  const logs = out.split('\n').filter((l) => l.startsWith('js ')).map((l) => JSON.parse(l.slice(3)));
  console.log('\nembedded sheet range and board');
  assert.deepEqual(logs.at(-1), [], out.slice(-1500));
  const by = Object.fromEntries(logs[0].map(([t, tables, svgs]) => [t, [tables, svgs]]));
  assert.deepEqual(by['Budget.sheet#Costs!A1:H5'], [1, 0], 'the range is drawn as a table: ' + JSON.stringify(logs[0]));
  assert.deepEqual(by['System.board'], [0, 1], 'the board is drawn: ' + JSON.stringify(logs[0]));
  console.log('  ✓ an embedded sheet range shows its cells and an embedded board its drawing');
});
