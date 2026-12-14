// Compare in the real app (#443): Review → Compare with a version lists what changed since an earlier version, slide by slide.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import electron from 'electron';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-compare-'));
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
const ws = path.join(tmp, 'ws'), ud = path.join(tmp, 'ud');
fs.cpSync(new URL('./fixture', import.meta.url), ws, { recursive: true }); fs.mkdirSync(ud);
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ workspace: ws, openTabs: [], mcpPort: 47603 }));
const tab = (id) => `document.querySelector('.rb-tabs-bar .rb-tab[data-tab="${id}"]')`;
const item = (label) => `[...document.querySelectorAll('#menu [data-mi]')].find((b) => b.textContent.includes('${label}'))`;
const steps = [
  { size: [1400, 900], wait: 1200 },
  { js: "document.querySelector('[data-file=\"Pitch.slides.md\"]').click();1", wait: 2200 },
  { js: `${tab('insert')}.click(); document.querySelector('[data-sl="insert"]').click(); 1`, wait: 400 },
  { js: `${item('Action button')}.click();1`, wait: 400 },
  { js: `${item('Next slide')}.click();1`, wait: 2500 },
  { js: `${tab('review')}.click(); document.querySelector('[data-sl="review"]').click(); 1`, wait: 400 },
  { js: `${item('Comments')}.click();1`, wait: 300 },
  { js: "[...document.querySelectorAll('.sl-review [data-rt]')].find((b) => b.dataset.rt === 'compare').click();1", wait: 300 },
  { js: "document.querySelector('[data-cmp=\"version\"]').click();1", wait: 800 },
  { js: "(() => { const b = [...document.querySelectorAll('#menu [data-mi]')].pop(); if (!b) return 'no versions'; b.click(); return 'picked'; })()", log: true, wait: 900 },
  { js: "document.querySelector('.cmp-list')?.textContent || document.querySelector('.sl-review')?.textContent || ''", log: true, wait: 100 },
  { js: "window.__folioErrors||[]", log: true, wait: 100 },
];
const stepsFile = path.join(tmp, 'steps.json'); fs.writeFileSync(stepsFile, JSON.stringify(steps));
const child = spawn(electron, ['.', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { env: { ...process.env, FOLIO_USER_DATA: ud, FOLIO_SHOT: stepsFile }, stdio: ['ignore', 'pipe', 'pipe'] });
let out = ''; child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (out += d));
const timer = setTimeout(() => child.kill(), 90000);
child.on('close', () => {
  clearTimeout(timer);
  const logs = out.split('\n').filter((l) => l.startsWith('js ')).map((l) => JSON.parse(l.slice(3)));
  console.log('\ncompare');
  assert.equal(logs.length, 3, out.slice(-2500));
  const [picked, list, errors] = logs;
  assert.deepEqual(errors, []);
  assert.equal(picked, 'picked', 'the history offers an earlier version: ' + JSON.stringify(logs));
  console.log('  ✓ Review → Compare with a version lists the earlier versions');
  assert.match(list, /changed/i, JSON.stringify(logs)); assert.match(list, /1\./);
  console.log('  ✓ the slide that got the action button is listed as changed');
});
