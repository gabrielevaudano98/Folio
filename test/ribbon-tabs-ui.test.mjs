// Slides and Board toolbars are tabbed like PowerPoint and Visio (#422): one tab's controls at a time, a real tablist that
// the keyboard drives, a fold button, and no control lost (every button is still in the toolbar and still works).
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import electron from 'electron';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-ribbon-'));
const ws = path.join(tmp, 'ws'), ud = path.join(tmp, 'ud');
fs.cpSync(new URL('./fixture', import.meta.url), ws, { recursive: true }); fs.mkdirSync(ud);
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ workspace: ws, openTabs: [], mcpPort: 47675 }));
const shown = (sel) => `(() => { const e = document.querySelector('${sel}'); return !!e && e.offsetParent !== null; })()`;
const tab = (id) => `document.querySelector('.rb-tabs-bar .rb-tab[data-tab="${id}"]')`;
const steps = [
  { size: [1400, 900], wait: 1200 },
  { js: "document.querySelector('[data-file=\"Pitch.slides.md\"]').click();1", wait: 2200 },
  // 0: the tabs of the deck, the selected one
  { js: "JSON.stringify([...document.querySelectorAll('.surface-slides .rb-tab, .rb-tabs-bar .rb-tab')].map((b) => b.dataset.tab + (b.getAttribute('aria-selected') === 'true' ? '*' : '')))", log: true, wait: 100 },
  // 1: Home shows New slide and not Insert; undo is on every tab
  { js: `JSON.stringify([${shown('[data-sl="add"]')}, ${shown('[data-sl="insert"]')}, ${shown('[data-sl="undo"]')}, ${shown('[data-sl="export"]')}])`, log: true, wait: 100 },
  // 2: Insert tab: the Insert menu button shows, New slide does not
  { js: `${tab('insert')}.click(); JSON.stringify([${shown('[data-sl="add"]')}, ${shown('[data-sl="insert"]')}, ${shown('[data-sl="undo"]')}])`, log: true, wait: 200 },
  // 3: ArrowRight moves to Design and the theme picker shows
  { js: `${tab('insert')}.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); JSON.stringify([document.querySelector('.rb-tabs-bar .rb-tab[aria-selected="true"]').dataset.tab, ${shown('[data-sl-theme]')}, ${shown('[data-sl="insert"]')}])`, log: true, wait: 200 },
  // 4: the fold button hides the toolbar and shows it again
  { js: "document.querySelector('.rb-fold').click(); var a = document.querySelector('.sf-toolbar:not(.sl-fmtbar)').hidden; document.querySelector('.rb-fold').click(); JSON.stringify([a, document.querySelector('.sf-toolbar:not(.sl-fmtbar)').hidden])", log: true, wait: 200 },
  // 5: every control is still in the toolbar, shown or not
  { js: "['add','box','insert','arrange','review','export','present'].every((k) => document.querySelector('.sf-toolbar [data-sl=\"' + k + '\"]'))", log: true, wait: 100 },
  // 6..9: the board: Home has Auto-layout, Draw has the pen
  { js: "document.querySelector('[data-file=\"System.board.md\"]').click();1", wait: 2200 },
  { js: `JSON.stringify([${shown('[data-b="layout"]')}, ${shown('[data-b="pen"]')}, ${shown('[data-b="undo"]')}])`, log: true, wait: 100 },
  { js: `document.querySelectorAll('.rb-tabs-bar .rb-tab[data-tab="draw"]').forEach((b) => b.offsetParent && b.click()); JSON.stringify([${shown('[data-b="layout"]')}, ${shown('[data-b="pen"]')}, ${shown('[data-b="eraser"]')}])`, log: true, wait: 200 },
  { js: "window.__folioErrors||[]", log: true, wait: 100 },
];
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
const stepsFile = path.join(tmp, 'steps.json'); fs.writeFileSync(stepsFile, JSON.stringify(steps));
const child = spawn(electron, ['.', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { env: { ...process.env, FOLIO_USER_DATA: ud, FOLIO_SHOT: stepsFile }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; child.stdout.on('data', (d) => (log += d)); child.stderr.on('data', (d) => (log += d));
const timer = setTimeout(() => child.kill(), 90000);
child.on('close', () => {
  clearTimeout(timer);
  const logs = log.split('\n').filter((l) => l.startsWith('js ')).map((l) => JSON.parse(l.slice(3)));
  console.log('\nribbon tabs (Slides and Board)');
  assert.deepEqual(logs.at(-1), [], log.slice(-2500));
  const j = (x) => (typeof x === 'string' ? JSON.parse(x) : x);
  assert.deepEqual(j(logs[0]).filter((x) => /^(home|insert|design|animations|review|view)/.test(x)).slice(0, 6), ['home*', 'insert', 'design', 'animations', 'review', 'view']);
  console.log('  ✓ the deck toolbar has Home, Insert, Design, Animations, Review and View, with Home chosen');
  assert.deepEqual(j(logs[1]), [true, false, true, true]);
  assert.deepEqual(j(logs[2]), [false, true, true]);
  console.log('  ✓ each tab shows its own controls; undo and export stay on every tab');
  assert.deepEqual(j(logs[3]), ['design', true, false]);
  console.log('  ✓ the arrow keys move between tabs');
  assert.deepEqual(j(logs[4]), [true, false]);
  assert.equal(logs[5], true);
  console.log('  ✓ the fold button hides and restores the toolbar, and no control was removed');
  assert.deepEqual(j(logs[6]), [true, false, true]);
  assert.deepEqual(j(logs[7]), [false, true, true]);
  console.log('  ✓ the board: Home has Auto-layout, Draw has the pen and the eraser');
});
