// Settings (#159): the gear in the sidebar opens it as a page over the whole window (the notes are out of reach);
// the search is an icon that opens on a click or as soon as you type, and closes when emptied with Escape; categories switch the pane; search looks across every category;
// the Changed filter lists what differs from the defaults; Reset puts one setting back and Reset all every one;
// Interface size and Reduce motion apply to the window. Checked on screen and in settings.json.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import electron from 'electron';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-settings-ui-'));
const ws = path.join(tmp, 'ws'), ud = path.join(tmp, 'ud');
fs.mkdirSync(ws, { recursive: true }); fs.mkdirSync(ud);
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ workspace: ws, openTabs: [], mcpPort: 47643 }));
fs.writeFileSync(path.join(ws, 'a.md'), '# A\n');
const set = (sel, v) => `(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (el.type === 'checkbox') el.checked = ${JSON.stringify(v)}; else el.value = ${JSON.stringify(String(v))}; el.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`;
const panes = "[...document.querySelectorAll('.set-pane')].filter((p) => !p.hidden).map((p) => p.dataset.pane)";
const rows = "[...document.querySelectorAll('#settings-body .row')].filter((r) => r.offsetParent).map((r) => r.dataset.key || r.querySelector('.row-title')?.textContent)";
const search = (q) => `(() => { const i = document.querySelector('#settings-search'); i.value = ${JSON.stringify(String(q))}; i.dispatchEvent(new Event('input')); return [${panes}, ${rows}]; })()`;
const steps = [
  { size: [1400, 900], wait: 1500 },
  // 0: the gear is on screen and opens Settings on General
  { js: "(() => { const b = document.querySelector('#btn-settings'); const r = b.getBoundingClientRect(); const seen = r.width > 0 && r.bottom <= innerHeight && !!b.offsetParent; b.click(); return [seen, b.getAttribute('aria-label'), b.dataset.tip]; })()", log: true, wait: 800 },
  // 1
  { js: `[!document.querySelector('#settings-page').hidden, document.querySelector('#app').inert, document.querySelector('.settings-nav [aria-selected=true]').dataset.pane, ${panes}, document.activeElement.id, document.querySelector('.set-find').dataset.open]`, log: true, wait: 100 },
  // icons on every category; opened with the pointer, the focused category shows no ring; the bar lines up with the content column
  { js: "(() => { const col = document.querySelector('.settings-col').getBoundingClientRect(), find = document.querySelector('.set-find').getBoundingClientRect(), filter = document.querySelector('.set-filter').getBoundingClientRect(); return [[...document.querySelectorAll('.settings-nav [role=tab]')].every((t) => t.querySelector('.set-tab-icon svg')), document.querySelector('.settings-shell').hasAttribute('data-quiet-focus'), Math.abs(find.left - col.left) <= 1, Math.abs(filter.right - col.right) <= 1]; })()", log: true, wait: 100 },
  // 2: a category shows its pane only; arrow keys move between categories
  { js: `(() => { document.querySelector('#set-tab-appearance').click(); const a = ${panes}; const t = document.querySelector('#set-tab-appearance'); t.focus(); t.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); return [a, ${panes}, document.activeElement.id]; })()`, log: true, wait: 100 },
  // 3: typing a letter while Settings is open opens the search with it; search looks across categories
  { js: "(() => { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true, cancelable: true })); return [document.querySelector('.set-find').dataset.open, document.activeElement.id, document.querySelector('#settings-search').value]; })()", log: true, wait: 300 },
  { js: search('dark'), log: true, wait: 100 },
  // 4: also by keyword ("zoom" finds the sizes); a Reset button or a menu option is not what a row is called
  { js: search('reset'), log: true, wait: 100 },
  { js: search('zoom'), log: true, wait: 100 },
  // 5: Escape clears the search and the last category comes back; a second Escape folds the search back into its icon
  { js: `(() => { const i = document.querySelector('#settings-search'); const esc = () => i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); esc(); const a = [i.value, document.querySelector('#settings-body').dataset.view, ${panes}]; esc(); return [...a, document.querySelector('.set-find').dataset.open, !document.querySelector('#settings-page').hidden]; })()`, log: true, wait: 300 },
  // 6: the Changed filter lists only what differs from the defaults (this test runs the AI server on its own port)
  { js: `(() => { document.querySelector('[data-filter=changed]').click(); return [${rows}, document.querySelector('#settings-none').hidden, document.querySelector('#settings-none').textContent]; })()`, log: true, wait: 100 },
  { js: "document.querySelector('[data-filter=all]').click(); 1", wait: 100 },
  { js: set('#set-theme', 'dark'), wait: 500 },
  { js: set('#set-ui-scale', 1.25), wait: 500 },
  { js: set('#set-motion', 'reduce'), wait: 500 },
  { js: set('#set-week', 'monday'), wait: 700 },
  // 7: the changes are marked, counted and listed by Changed; the window follows size and motion
  { js: `(() => { document.querySelector('[data-filter=changed]').click(); return [${rows}, document.querySelector('#set-changed-count').textContent, !document.querySelector('#set-tab-appearance .set-dot').hidden, document.querySelector('#set-tab-general .set-dot').hidden, document.documentElement.dataset.motion, Math.round(devicePixelRatio * 100)]; })()`, log: true, wait: 100 },
  // 8: Reset puts one setting back
  { js: "document.querySelector('[data-reset=theme]').click(); 1", wait: 700 },
  { js: `[document.querySelector('#set-theme').value, ${rows}, document.querySelector('#set-changed-count').textContent]`, log: true, wait: 100 },
  // a port written with a leading zero is the same port: not changed. Escape in a text field only leaves the field;
  // Escape on a switch leaves Settings
  { js: "(() => { const p = document.querySelector('#set-port'); p.value = '047321'; p.dispatchEvent(new Event('input', { bubbles: true })); const changed = document.querySelector('[data-key=mcpPort]').hasAttribute('data-changed'); p.value = '47643'; p.dispatchEvent(new Event('input', { bubbles: true })); p.focus(); p.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); const after = [document.querySelector('#settings-page').hidden, document.activeElement.getAttribute('role')]; const sw = document.querySelector('#set-spellcheck'); sw.focus(); sw.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); return [changed, ...after, document.querySelector('#settings-page').hidden]; })()", log: true, wait: 1200 },
  { js: "document.querySelector('#btn-settings').click(); 1", wait: 500 },
  // Escape outside a field leaves Settings and gives the notes back
  { js: "(() => { document.querySelector('#set-tab-general').focus(); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); return [document.querySelector('#settings-page').hidden, document.querySelector('#app').inert, document.activeElement.id]; })()", log: true, wait: 300 },
  { js: "document.querySelector('#btn-settings').click(); 1", wait: 500 },
  // 9: Reset all asks, then puts every setting back and reloads the window
  { js: "document.querySelector('[data-filter=all]').click(); document.querySelector('#set-tab-general').click(); document.querySelector('[data-reset-all]').click(); 1", wait: 600 },
  { js: "(() => { const d = document.querySelector('#sheet-prompt'); const t = d.querySelector('h2').textContent; d.querySelector('[data-yes]').click(); return t; })()", log: true, wait: 3500 },
  // 10
  { js: "[document.documentElement.dataset.motion || null, Math.round(devicePixelRatio * 100)]", log: true, wait: 100 },
  // 11: after Reset all, the Changed filter is empty and says so
  { js: `(() => { document.querySelector('#btn-settings').click(); document.querySelector('[data-filter=changed]').click(); return [${rows}, document.querySelector('#settings-none').hidden, document.querySelector('#settings-none').textContent]; })()`, log: true, wait: 300 },
  { js: 'window.__folioErrors || []', log: true, wait: 100 },
];
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
const stepsFile = path.join(tmp, 'steps.json'); fs.writeFileSync(stepsFile, JSON.stringify(steps));
const child = spawn(electron, ['.', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { env: { ...process.env, FOLIO_USER_DATA: ud, FOLIO_SHOT: stepsFile, FOLIO_NO_OS_NOTIFY: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; child.stdout.on('data', (d) => (log += d)); child.stderr.on('data', (d) => (log += d));
const timer = setTimeout(() => child.kill(), 180000);
child.on('close', () => {
  clearTimeout(timer);
  const logs = log.split('\n').filter((l) => l.startsWith('js ')).map((l) => JSON.parse(l.slice(3)));
  console.log('\nsettings ui'); if (process.env.DEBUG) console.log(JSON.stringify(logs, null, 1));
  assert.equal(logs.length, 18, log.slice(-3000)); assert.deepEqual(logs.at(-1), []);
  const [gear, open, look, nav, typed, dark, resetWord, zoom, esc, port, changed, reset, fields, left, ask, after, none] = logs;
  assert.equal(gear[0], true); assert.equal(gear[1], 'Settings'); assert.match(gear[2], /^Settings \((⌘|Ctrl\+),\)$/);
  console.log('  ✓ the gear in the sidebar is on screen, named, with its shortcut');
  assert.deepEqual(open, [true, true, 'general', ['general'], 'set-tab-general', 'false']); console.log('  ✓ it opens Settings as a page on General, the notes out of reach, the search folded into its icon');
  assert.deepEqual(look, [true, true, true, true]); console.log('  ✓ every category has its icon, no focus ring after a click, the bar lines up with the content');
  assert.deepEqual(nav, [['appearance'], ['pages'], 'set-tab-pages']); console.log('  ✓ a category shows only its pane; arrow keys move between categories');
  assert.deepEqual(typed, ['true', 'settings-search', 'd']); console.log('  ✓ typing opens the search with what was typed');
  assert.deepEqual(dark[0], ['appearance']); assert.deepEqual(dark[1], ['theme']); console.log('  ✓ search finds a setting in another category');
  assert.deepEqual(resetWord[1], ['Reset all settings']); console.log('  ✓ search reads what a row is called, not its Reset button or menu options');
  assert.deepEqual(zoom[0], ['appearance']); assert.deepEqual(zoom[1], ['uiScale', 'fontSize']); console.log('  ✓ search matches keywords, not only titles');
  assert.deepEqual(esc, ['', 'pane', ['pages'], 'false', true]); console.log('  ✓ Escape clears the search, the category comes back, a second Escape folds the search');
  assert.deepEqual(port.slice(0, 2), [['mcpPort'], true]); console.log('  ✓ the Changed filter lists only settings that differ from the defaults');
  assert.deepEqual(changed, [['theme', 'uiScale', 'motion', 'weekStart', 'mcpPort'], '5', true, true, 'reduce', 125]);
  console.log('  ✓ changed settings are marked, counted per category and listed; size and motion apply to the window');
  assert.deepEqual(reset, ['system', ['uiScale', 'motion', 'weekStart', 'mcpPort'], '4']); console.log('  ✓ Reset puts one setting back');
  assert.deepEqual(fields, [false, false, 'tab', true]); console.log('  ✓ a leading zero is the same port; Escape leaves a text field first, a switch goes straight back');
  assert.deepEqual(left, [true, false, 'btn-settings']); console.log('  ✓ Escape leaves Settings and gives the notes back');
  assert.equal(ask, 'Reset all settings?');
  assert.deepEqual(after, [null, 100]);
  assert.deepEqual(none, [[], false, 'Every setting is at Folio’s default.']);
  const saved = JSON.parse(fs.readFileSync(path.join(ud, 'settings.json'), 'utf8'));
  assert.deepEqual([saved.theme, saved.uiScale, saved.motion, saved.weekStart, saved.workspace, typeof saved.token], ['system', 1, 'system', 'auto', ws, 'string']); assert.equal(saved.mcpPort, 47321);
  console.log('  ✓ Reset all asks first, puts every setting back and keeps the folder and the AI token');
});
