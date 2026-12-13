// Slides are edited visually only (#429): the view switcher has no code or split view, the Markdown pane is not on screen,
// and double-clicking text the layout flows turns it into a box and edits it there. The file stays the same plain text.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import electron from 'electron';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-visual-'));
const ws = path.join(tmp, 'ws'), ud = path.join(tmp, 'ud');
fs.cpSync(new URL('./fixture', import.meta.url), ws, { recursive: true }); fs.mkdirSync(ud);
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ workspace: ws, openTabs: [], mcpPort: 47674 }));
fs.writeFileSync(path.join(ws, 'Visual.slides.md'), '---\nmarp: true\ntheme: folio\n---\n\n## Flowed title\n\nFlowed text\n');
const steps = [
  { size: [1400, 900], wait: 1200 },
  { js: "document.querySelector('[data-file=\"Visual.slides.md\"]').click();1", wait: 2200 },
  { js: "[...document.querySelectorAll('[data-view]')].map((b) => b.dataset.view).join()", log: true, wait: 100 },
  { js: "window.__folioRun('mode-split');window.__folioRun('mode-preview');document.querySelector('.surface-slides')?.className.includes('sl-compact')||document.body.dataset.modeView||document.getElementById('app')?.dataset.modeView", log: true, wait: 400 },
  { js: "var r = document.querySelector('.sl-frame [data-flow]').getBoundingClientRect(); document.querySelector('.sl-frame [data-flow]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: r.x + 5, clientY: r.y + 5 })); 1", wait: 900 },
  { js: "!!document.querySelector('.sl-frame .sl-obj [contenteditable=\"true\"], .sl-frame [contenteditable=\"true\"]')", log: true, wait: 100 },
  { js: "(document.querySelector('.sl-cm').closest('.sl-edit-col').getBoundingClientRect().right) <= 0", log: true, wait: 100 },
  { js: 'window.__folioErrors||[]', log: true, wait: 100 },
];
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
const stepsFile = path.join(tmp, 'steps.json'); fs.writeFileSync(stepsFile, JSON.stringify(steps));
const child = spawn(electron, ['.', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { env: { ...process.env, FOLIO_USER_DATA: ud, FOLIO_SHOT: stepsFile }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; child.stdout.on('data', (d) => (log += d)); child.stderr.on('data', (d) => (log += d));
const timer = setTimeout(() => child.kill(), 90000);
child.on('close', () => {
  clearTimeout(timer);
  const logs = log.split('\n').filter((l) => l.startsWith('js ')).map((l) => JSON.parse(l.slice(3)));
  console.log('\nslides: visual editing only');
  assert.deepEqual(logs.at(-1), [], log.slice(-2500));
  assert.equal(logs[0], 'visual', 'only the visual view is offered for slides');
  assert.equal(logs[1], 'visual', 'the code and split shortcuts do nothing');
  console.log('  ✓ the view switcher offers only the visual view, and the code and split commands do nothing');
  const file = fs.readFileSync(path.join(ws, 'Visual.slides.md'), 'utf8');
  assert.match(file, /::: box #[\w-]+ x=[\d.]+ y=[\d.]+ w=[\d.]+ h=[\d.]+/, 'the flowed text became a box');
  assert.equal(logs[2], true, 'the box is being edited on the slide');
  assert.equal(logs[3], true, 'the Markdown pane is off screen');
  console.log('  ✓ double-clicking flowed text makes it a box and opens it for editing; the Markdown pane is not on screen');
});
