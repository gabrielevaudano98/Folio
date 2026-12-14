// Folio photo album and action button test: Insert → Photo album adds one slide per picture, Insert → Action button places a linked shape, in the real app (#440).
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import electron from 'electron';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-album-'));
const ws = path.join(tmp, 'ws'), ud = path.join(tmp, 'ud');
fs.cpSync(new URL('./fixture', import.meta.url), ws, { recursive: true }); fs.mkdirSync(ud);
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ workspace: ws, openTabs: [], mcpPort: 47601 }));
const pic = path.join(ws, 'assets', 'cover.png'); fs.copyFileSync(pic, path.join(tmp, 'one.png')); fs.copyFileSync(pic, path.join(tmp, 'two.png'));
const tab = (id) => `document.querySelector('.rb-tabs-bar .rb-tab[data-tab="${id}"]')`;
const slides = "document.querySelectorAll('.sl-thumb').length";
const lines = "[...document.querySelectorAll('.cm-line')].map((l) => l.textContent).filter((t) => t.startsWith(':::') && /link=/.test(t))";
const steps = [
  { size: [1400, 900], wait: 1200 },
  { js: "document.querySelector('[data-file=\"Pitch.slides.md\"]').click();1", wait: 2200 },
  { js: `${slides}`, log: true, wait: 100 },
  { js: `${tab('insert')}.click(); document.querySelector('[data-sl="insert"]').click(); 1`, wait: 400 },
  { js: "[...document.querySelectorAll('#menu [data-mi]')].find((b) => b.textContent.includes('Photo album…')).click();1", wait: 1500 },
  { js: `${slides}`, log: true, wait: 100 },
  { js: `document.querySelector('[data-sl="insert"]').click(); 1`, wait: 400 },
  { js: "[...document.querySelectorAll('#menu [data-mi]')].find((b) => b.textContent.includes('Action button…')).click();1", wait: 400 },
  { js: "[...document.querySelectorAll('#menu [data-mi]')].find((b) => b.textContent.includes('Next slide')).click();1", wait: 900 },
  { js: lines, log: true, wait: 100 },
  { js: "window.__folioErrors||[]", log: true, wait: 100 },
];
const stepsFile = path.join(tmp, 'steps.json'); fs.writeFileSync(stepsFile, JSON.stringify(steps));
const child = spawn(electron, ['.', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { env: { ...process.env, FOLIO_USER_DATA: ud, FOLIO_SHOT: stepsFile, FOLIO_PICK_IMAGE: `${path.join(tmp, 'one.png')}|${path.join(tmp, 'two.png')}` }, stdio: ['ignore', 'pipe', 'pipe'] });
let out = ''; child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (out += d));
const timer = setTimeout(() => child.kill(), 90000);
child.on('exit', () => {
  clearTimeout(timer);
  const logs = out.split('\n').filter((l) => l.startsWith('js ')).map((l) => JSON.parse(l.slice(3)));
  console.log('\nphoto album');
  assert.equal(logs.length, 4, out.slice(-2000));
  const [before, after, btn, errors] = logs;
  assert.deepEqual(errors, []);
  assert.equal(after, before + 2, JSON.stringify(logs)); console.log('  ✓ Insert → Photo album adds one slide for each picture chosen');
  assert.ok(btn.some((l) => /^::: shape .*type=rounded .*link=next /.test(l)), JSON.stringify(btn)); console.log('  ✓ Insert → Action button places a shape that links to the next slide');
  fs.rmSync(tmp, { recursive: true, force: true });
});
