// Ink in the real app (#442): Insert → Ink to shape turns a drawn rough rectangle into a clean shape; Insert → Ink pen keeps a free path; Escape ends the pen.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import electron from 'electron';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-ink-'));
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
const ws = path.join(tmp, 'ws'), ud = path.join(tmp, 'ud');
fs.cpSync(new URL('./fixture', import.meta.url), ws, { recursive: true }); fs.mkdirSync(ud);
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ workspace: ws, openTabs: [], mcpPort: 47602 }));
const tab = (id) => `document.querySelector('.rb-tabs-bar .rb-tab[data-tab="${id}"]')`;
const kinds = "[...document.querySelectorAll('.sl-frame .sl-obj')].map((e) => e.className.split(' ').filter((c) => /^sl-(shape|path|line)$/.test(c))[0]?.slice(3)).filter(Boolean)";
const steps = [
  { size: [1400, 900], wait: 1200 },
  { js: "document.querySelector('[data-file=\"Pitch.slides.md\"]').click();1", wait: 2200 },
  { js: `${kinds}`, log: true, wait: 100 },
  { js: `${tab('insert')}.click(); document.querySelector('[data-sl="insert"]').click(); 1`, wait: 400 },
  { js: "[...document.querySelectorAll('#menu [data-mi]')].find((b) => b.textContent.includes('Ink to shape')).click();1", wait: 400 },
  { js: "(() => { const v = document.querySelector('.sl-draw'); const r = v.getBoundingClientRect(); const ev = (t, p) => v.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 1, clientX: r.left + p[0], clientY: r.top + p[1] })); const P = []; for (let t = 0; t <= 1; t += 0.1) P.push([100 + 200 * t, 100 + (Math.round(t * 10) % 2 ? 2 : -1)]); for (let t = 0.1; t <= 1; t += 0.1) P.push([300, 100 + 120 * t]); for (let t = 0.1; t <= 1; t += 0.1) P.push([300 - 200 * t, 220]); for (let t = 0.1; t <= 0.9; t += 0.1) P.push([100, 220 - 120 * t]); P.push([104, 104]); ev('pointerdown', P[0]); P.slice(1).forEach((p) => ev('pointermove', p)); ev('pointerup', P.at(-1)); return !!document.querySelector('.sl-draw'); })()", log: true, wait: 700 },
  { js: `${kinds}`, log: true, wait: 100 },
  { js: "document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); !!document.querySelector('.sl-draw')", log: true, wait: 300 },
  { js: `document.querySelector('[data-sl="insert"]').click(); 1`, wait: 400 },
  { js: "[...document.querySelectorAll('#menu [data-mi]')].find((b) => b.textContent.includes('Ink pen')).click();1", wait: 400 },
  { js: "(() => { const v = document.querySelector('.sl-draw'); const r = v.getBoundingClientRect(); const ev = (t, p) => v.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 1, clientX: r.left + p[0], clientY: r.top + p[1] })); const P = Array.from({ length: 24 }, (_, i) => [60 + i * 10, 300 + 40 * Math.sin(i / 3)]); ev('pointerdown', P[0]); P.slice(1).forEach((p) => ev('pointermove', p)); ev('pointerup', P.at(-1)); return !!document.querySelector('.sl-draw'); })()", log: true, wait: 700 },
  { js: `${kinds}`, log: true, wait: 100 },
  { js: "window.__folioErrors||[]", log: true, wait: 100 },
];
const stepsFile = path.join(tmp, 'steps.json'); fs.writeFileSync(stepsFile, JSON.stringify(steps));
const child = spawn(electron, ['.', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { env: { ...process.env, FOLIO_USER_DATA: ud, FOLIO_SHOT: stepsFile }, stdio: ['ignore', 'pipe', 'pipe'] });
let out = ''; child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (out += d));
const timer = setTimeout(() => child.kill(), 90000);
child.on('close', () => {
  clearTimeout(timer);
  const logs = out.split('\n').filter((l) => l.startsWith('js ')).map((l) => JSON.parse(l.slice(3)));
  console.log('\nink');
  assert.equal(logs.length, 7, out.slice(-2500));
  const [before, stillOn, afterRect, penOff, , afterWave, errors] = [logs[0], logs[1], logs[2], logs[3], logs[4], logs[5], logs[6]];
  assert.deepEqual(errors, []);
  assert.equal(stillOn, true, 'the pen stays on after a stroke');
  assert.equal(afterRect.length, before.length + 1, JSON.stringify(logs)); assert.ok(afterRect.filter((k) => k === 'shape').length > before.filter((k) => k === 'shape').length, 'the rough rectangle became a shape');
  console.log('  ✓ Insert → Ink to shape turns a drawn rough rectangle into a shape and keeps the pen on');
  assert.equal(penOff, false, 'Escape ends the pen');
  assert.equal(afterWave.filter((k) => k === 'path').length, before.filter((k) => k === 'path').length + 1, JSON.stringify(logs));
  console.log('  ✓ Insert → Ink pen keeps a wavy stroke as a free path, and Escape ends the pen');
});
