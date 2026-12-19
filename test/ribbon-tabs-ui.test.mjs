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
const shown = (sel) => `[...document.querySelectorAll('${sel}')].some((e) => e.offsetParent !== null)`;
const tab = (id) => `document.querySelector('.rb-tabs-bar .rb-tab[data-tab="${id}"]')`;
const steps = [
  { size: [1400, 900], wait: 1200 },
  { js: "document.querySelector('[data-file=\"Pitch.slides.md\"]').click();1", wait: 2200 },
  // 0: the tabs of the deck, the selected one
  { js: "JSON.stringify([...document.querySelectorAll('.sl-ribbon .rb-tab')].map((b) => b.dataset.tab + (b.getAttribute('aria-selected') === 'true' ? '*' : '')))", log: true, wait: 100 },
  // 1: Home shows New slide and not the theme; undo is always there
  { js: `JSON.stringify([${shown('.sl-ribbon [data-cmd="sl:add"]')}, ${shown('.sl-ribbon [data-cmd="sl:theme"]')}, ${shown('.sl-ribbon [data-cmd="undo"]')}, ${shown('#btn-undo, #btn-redo')}])`, log: true, wait: 100 },
  // 2: Insert tab: the Insert menu button shows, Arrange does not
  { js: `document.querySelector('.sl-ribbon .rb-tab[data-tab="insert"]').click(); JSON.stringify([${shown('.sl-ribbon [data-cmd="sl:insert"]')}, ${shown('.sl-ribbon [data-cmd="sl:arrange"]')}, ${shown('.sl-ribbon [data-cmd="undo"]')}])`, log: true, wait: 200 },
  // 3: ArrowRight moves to Design and the theme picker shows
  { js: `document.querySelector('.sl-ribbon .rb-tab[data-tab="insert"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); JSON.stringify([document.querySelector('.sl-ribbon .rb-tab[aria-selected="true"]').dataset.tab, ${shown('.sl-ribbon [data-cmd="sl:theme"]')}, ${shown('.sl-ribbon [data-cmd="sl:arrange"]')}])`, log: true, wait: 200 },
  // 4: a ribbon toggle runs the engine control and shows its state (View > Grid)
  { js: "document.querySelector('.sl-ribbon .rb-tab[data-tab=\"view\"]').click(); document.querySelector('.sl-ribbon [data-cmd=\"sl:grid\"]').click(); JSON.stringify([document.querySelector('[data-sl-grid]').checked, document.querySelector('.sl-ribbon [data-cmd=\"sl:grid\"]').getAttribute('aria-pressed')])", log: true, wait: 200 },
  // 4b: KeyTips: Alt alone shows a badge on every tab, N opens Insert and shows its control tips, Esc goes up a level, then hides
  { js: "document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', bubbles: true })); document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt', bubbles: true })); 1", wait: 200 },
  { js: "JSON.stringify([document.querySelectorAll('.rb-keytip').length >= 6, [...document.querySelectorAll('.rb-keytip')].map((b) => b.dataset.tip).includes('N')])", log: true, wait: 100 },
  { js: "document.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true, cancelable: true })); 1", wait: 400 },
  { js: "JSON.stringify([document.querySelector('.sl-ribbon .rb-tab[aria-selected=\"true\"]').dataset.tab, document.querySelectorAll('.rb-keytip').length > 0])", log: true, wait: 100 },
  { js: "document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); 1", wait: 200 },
  { js: "document.querySelectorAll('.rb-keytip').length", log: true, wait: 100 },
  // 5: every control is still in the engine toolbar, and the deck title field moved into the ribbon
  { js: "['add','box','insert','arrange','review','export','present'].every((k) => document.querySelector('.sf-toolbar [data-sl=\"' + k + '\"]')) && !!document.querySelector('.sl-ribbon [data-sl-title]')", log: true, wait: 100 },
  // Transitions tab: choosing Fade writes the slide's directive (the render puts the value back from the deck, so it stays only if it was saved)
  { js: "document.querySelector('.sl-ribbon .rb-tab[data-tab=\"transitions\"]').click(); 1", wait: 300 },
  { js: "{ const t = document.querySelector('.sl-ribbon .rb-panel select[data-cmd=\"sl:transition\"]'); t.value = 'fade'; t.dispatchEvent(new Event('change', { bubbles: true })); } 1", wait: 900 },
  { js: "window.__tr = [document.querySelector('.sl-ribbon .rb-panel select[data-cmd=\"sl:transition\"]').value, document.querySelector('[data-sl-transition]').value]; 1", wait: 100 },
  // 6..9: the board: Home has Auto-layout, Draw has the pen and the ink sliders
  { js: "document.querySelector('[data-file=\"System.board.md\"]').click();1", wait: 2200 },
  { js: `JSON.stringify([${shown('.bd-ribbon [data-cmd="b:layout"]')}, ${shown('.bd-ribbon [data-cmd="b:pen"]')}, ${shown('.bd-ribbon [data-cmd="undo"]')}, ${shown('#btn-undo, #btn-redo')}])`, log: true, wait: 100 },
  { js: `document.querySelector('.bd-ribbon .rb-tab[data-tab="draw"]').click(); JSON.stringify([${shown('.bd-ribbon [data-cmd="b:layout"]')}, ${shown('.bd-ribbon [data-cmd="b:pen"]')}, ${shown('.bd-ribbon [data-b="ink-width"]')}, ${shown('.bd-ribbon [data-cmd="b:eraser"]')}])`, log: true, wait: 200 },
  // 8: a ribbon button drives the engine control (Pen), then the ribbon shows its state (the observer runs after the click)
  { js: "document.querySelector('.bd-ribbon [data-cmd=\"b:pen\"]:not([hidden])').click(); 1", wait: 300 },
  { js: "JSON.stringify([document.querySelector('[data-b=\"pen\"]').getAttribute('aria-pressed'), [...document.querySelectorAll('.bd-ribbon .rb-panel [data-cmd=\"b:pen\"]')].every((b) => b.getAttribute('aria-pressed') === 'true')])", log: true, wait: 100 },
  // the board Review tab: its buttons run palette commands (Version history opens the history view)
  { js: "document.querySelector('.bd-ribbon .rb-tab[data-tab=\"review\"]').click(); 1", wait: 300 },
  { js: "document.querySelector('.bd-ribbon .rb-panel [data-cmd=\"cmd:history\"]').click(); 1", wait: 1200 },
  { js: "window.__bh = document.querySelector('#workspace').dataset.history; document.querySelector('.bd-ribbon .rb-panel [data-cmd=\"cmd:history\"]').click(); 1", wait: 600 },
  // the board Insert tab: Text, Note and Data table add a shape; Connector asks for a selected shape first
  { js: "window.__n0 = document.querySelectorAll('.bd-nodes .b-node').length; document.querySelector('.bd-ribbon .rb-tab[data-tab=\"insert\"]').click(); 1", wait: 300 },
  { js: "for (const c of ['add:text', 'add:note', 'add:table']) document.querySelector('.bd-ribbon .rb-panel [data-cmd=\"' + c + '\"]').click(); 1", wait: 600 },
  { js: "document.querySelector('.bd-ribbon .rb-tab[data-tab=\"layout\"]').click(); 1", wait: 300 },
  { js: "window.__bl = [...document.querySelectorAll('.bd-ribbon .rb-panel [data-cmd]')].map((b) => b.dataset.cmd).filter((c) => /^(align|lay|z):/.test(c)).length; for (const c of ['align:left', 'z:1', 'lay:TB']) document.querySelector('.bd-ribbon .rb-panel [data-cmd=\"' + c + '\"]').click(); 1", wait: 400 },
  { js: "document.querySelector('.bd-ribbon .rb-tab[data-tab=\"review\"]').click(); 1", wait: 300 },
  { js: "document.querySelector('.bd-ribbon .rb-panel [data-cmd=\"b:check\"]').click(); 1", wait: 400 },
  { js: "window.__bk = [...document.querySelectorAll('.toast')].map((t) => t.textContent).filter((t) => /^\\d+ problems found/.test(t) || /^No problems found/.test(t)).map((t) => (t.startsWith('No') ? 'ok' : 'found')).join('|'); 1", wait: 100 },
  { js: "window.__bi = [document.querySelectorAll('.bd-nodes .b-node').length - window.__n0, !!document.querySelector('.bd-ribbon .rb-panel [data-cmd=\"b:connect\"]')]; 1", wait: 100 },
  // 12: Pages: a `cmd:` ribbon button reaches the palette command (View > Split changes the page's view)
  { js: "document.querySelector('[data-file=\"Onboarding.md\"]').click();1", wait: 2200 },
  { js: "const r = [...document.querySelectorAll('.ribbon')].find((x) => x.offsetParent); r.dispatchEvent(new Event('ribbon:build')); r.querySelector('.rb-panel [data-cmd=\"cmd:mode-split\"]').click(); 1", wait: 600 },
  { js: "document.querySelector('#app').dataset.modeView", log: true, wait: 100 },
  // 13: Pages Clipboard group: Paste, Cut and Copy are in Home; a click runs the native command without an error (the window has no focus here, so the clipboard itself is not checked)
  { js: "{ const pm = document.querySelector('.ProseMirror'); pm.focus(); document.querySelectorAll('.ribbon').forEach((x) => x.dispatchEvent(new Event('ribbon:build'))); const got = ['paste', 'cut', 'copy'].map((c) => !!document.querySelector('.ribbon .rb-panel [data-cmd=\"' + c + '\"]')); document.querySelector('.ribbon .rb-panel [data-cmd=\"copy\"]').click(); window.__clipBtns = got; } 1", wait: 400 },
  { js: "window.__clipBtns", log: true, wait: 100 },
  { js: "const b = document.querySelector('.ribbon .rb-search'); window.__srch = b.scrollWidth <= b.clientWidth + 1; b.click(); 1", wait: 400 },
  { js: "[!document.querySelector('#palette').hidden, window.__srch, window.__tr, window.__bh, window.__bi, window.__bl, window.__bk]", log: true, wait: 100 },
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
  assert.deepEqual(j(logs[0]), ['home*', 'insert', 'design', 'transitions', 'animations', 'review', 'present', 'view']);
  console.log('  ✓ the deck ribbon has Home, Insert, Design, Transitions, Animations, Review, Slide Show and View, with Home chosen');
  assert.deepEqual(j(logs[1]), [true, false, true, false], 'one Undo/Redo pair: the top bar one is hidden (#518)');
  assert.deepEqual(j(logs[2]), [true, false, true]);
  console.log('  ✓ each tab shows its own commands; undo stays on every tab');
  assert.deepEqual(j(logs[3]), ['design', true, false]);
  console.log('  ✓ the arrow keys move between tabs');
  assert.deepEqual(j(logs[4]), [true, 'true']);
  assert.deepEqual(j(logs[5]), [true, true]);
  assert.deepEqual(j(logs[6]), ['insert', true]);
  assert.equal(logs[7], 0);
  console.log('  ✓ KeyTips: Alt shows the tab tips, N opens Insert with its control tips, Esc twice hides them');
  assert.equal(logs[8], true);
  console.log('  ✓ a ribbon toggle drives the engine control and shows its state; no control was removed');
  assert.deepEqual(j(logs[9]), [true, false, true, false]);
  assert.deepEqual(j(logs[10]), [false, true, true, true]);
  assert.deepEqual(j(logs[11]), ['true', true]);
  assert.equal(logs[12], 'split');
  assert.deepEqual(j(logs[14]), [true, true, ['fade', 'fade'], 'true', [3, true], 12, 'found']); // the palette opens and the label fits; the Transitions tab kept Fade
  console.log('  ✓ the ribbon\'s Search commands button opens the command palette');
  assert.deepEqual(j(logs[13]), [true, true, true], 'Home has Paste, Cut and Copy');
  console.log('  ✓ Pages: Home has Paste, Cut and Copy, and a click on Copy raises no error');
  console.log('  ✓ Pages: a cmd: ribbon button runs the palette command (View > Split)');
  console.log('  ✓ the board: Home has Auto-layout, Draw has the pen, the ink sliders and the eraser; a ribbon button drives the pen');
});
