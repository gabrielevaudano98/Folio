// #532: the Ctrl+P preview of a board shows the drawing (an SVG), not the code of the board block
import { lit } from './lit.mjs';
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import electron from 'electron';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-search-board-'));
const ws = path.join(tmp, 'ws'), ud = path.join(tmp, 'ud');
fs.cpSync(new URL('./fixture', import.meta.url), ws, { recursive: true }); fs.mkdirSync(ud);
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ workspace: ws, openTabs: [], mcpPort: 47677 }));
const ctrlP = "document.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', ctrlKey: true, metaKey: " + String(process.platform === 'darwin') + ", bubbles: true, cancelable: true })); true";
const type = (v) => `(() => { const i = document.querySelector('#search-input'); i.value = ${lit(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`;
const steps = [
  { size: [1400, 900], wait: 1200 },
  { js: ctrlP, wait: 900 },
  { js: type('System'), wait: 1500 },
  { js: "[document.querySelector('#search-list [aria-selected=true] .search-title')?.textContent, !!document.querySelector('#search-preview .search-preview-board svg'), document.querySelector('#search-preview').textContent.includes('@40,120')]", log: true, wait: 100 },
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
  console.log('\nsearch preview of a board');
  assert.deepEqual(logs.at(-1), [], out.slice(-1500));
  assert.equal(logs[0][0], 'System', out.slice(-1500));
  assert.equal(logs[0][1], true, 'the preview is the drawing');
  assert.equal(logs[0][2], false, 'the board code is not shown');
  console.log('  ✓ Ctrl+P: a board is previewed as its drawing, not as code');
});
