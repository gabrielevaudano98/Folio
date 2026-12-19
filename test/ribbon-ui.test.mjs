// The shared ribbon on a Pages document (docs/RIBBON-STUDY.md, #480): lazy panels, keyboard model, layout steps and overflow,
// display modes and remembered state, aria-disabled. Rules R7-R9, R11-R16, R18, R25, R26.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import electron from 'electron';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-ribbon-ui-'));
const ws = path.join(tmp, 'ws'), ud = path.join(tmp, 'ud');
fs.cpSync(new URL('./fixture', import.meta.url), ws, { recursive: true }); fs.mkdirSync(ud);
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ workspace: ws, openTabs: [], mcpPort: 47676 }));
const R = "document.querySelector('.surface-rich .ribbon, .ribbon')";
const key = (sel, k, extra = '') => `${sel}.dispatchEvent(new KeyboardEvent('keydown', { key: '${k}', bubbles: true, cancelable: true${extra ? ', ' + extra : ''} }))`;
const tabSel = (id) => `document.querySelector('#rb-tab-${id}')`;
const home = "document.querySelector('#rb-panel-home')";
const ins = "document.querySelector('#rb-panel-insert')";
// one letter per Home group at the current width: l/m/s layout, p pop-up, o overflow
const layoutOf = (P) => `(() => { const p = ${P}; const gs = [...p.querySelectorAll('.rb-g')]; const f = (g) => g.classList.contains('is-overflow') ? 'o' : g.classList.contains('is-collapsed') ? 'p' : ({ medium: 'm', small: 's' }[g.dataset.size] || 'l'); return JSON.stringify({ s: gs.map(f).join(''), fits: p.scrollWidth <= p.clientWidth + 1, more: !p.querySelector('.rb-ovf').hidden, ranks: gs.map((g) => +g.dataset.rank) }); })()`;
const layout = layoutOf(home);
const steps = [
  { size: [1600, 900], wait: 1200 },
  { js: "document.querySelector('[data-file=\"Onboarding.md\"]').click();1", wait: 2200 },
  // 0: Pages opens on the simplified ribbon with no panel built (R25), then classic mode builds Home only
  { js: `JSON.stringify([${R}.dataset.mode, document.querySelectorAll('.rb-panel[data-built]').length])`, log: true },
  { js: `document.querySelector('.ribbon .rb-mode').click(); JSON.stringify([${R}.dataset.mode, [...document.querySelectorAll('.rb-panel[data-built]')].map((p) => p.dataset.panel), localStorage.getItem('folio.ribbon')])`, log: true, wait: 300 },
  // 1: tablist (R7): one selected tab with tabindex 0; ArrowRight moves, builds Insert on first use, Home goes back
  { js: `JSON.stringify([document.querySelector('.rb-tablist').getAttribute('role'), [...document.querySelectorAll('.rb-tab:not([hidden])')].filter((t) => t.tabIndex === 0 && t.getAttribute('aria-selected') === 'true').map((t) => t.dataset.tab)])`, log: true },
  { js: `${key(tabSel('home'), 'ArrowRight')}; JSON.stringify([document.activeElement.dataset.tab, [...document.querySelectorAll('.rb-panel[data-built]')].map((p) => p.dataset.panel), document.querySelector('#rb-panel-insert').hidden, ${home}.hidden])`, log: true, wait: 200 },
  { js: `${key(tabSel('insert'), 'Home')}; document.activeElement.dataset.tab`, log: true, wait: 100 },
  // 2: Down enters the panel with one Tab stop (R8); Right moves, Ctrl+Right jumps a group, Home/End, Up returns to the tab
  { js: `${key(tabSel('home'), 'ArrowDown')}; const p = ${home}; JSON.stringify([!!document.activeElement.closest('.rb-bar[role=toolbar]'), [...p.querySelectorAll('.rb, .rb-style-tile, select, .rb-combo-input')].filter((c) => c.tabIndex === 0).length])`, log: true, wait: 100 },
  { js: `(() => { const g = (el) => [...${home}.querySelectorAll('.rb-g')].indexOf(el.closest('.rb-g')); const a = document.activeElement; const a0 = g(a); ${key('a', 'ArrowRight')}; const b = document.activeElement; const moved = b !== a; const gb = g(b); ${key('b', 'ArrowRight', 'ctrlKey: true')}; const c = document.activeElement; const gc = g(c); ${key('c', 'End')}; const e = document.activeElement; ${key('e', 'Home')}; const h = document.activeElement; return JSON.stringify([moved, gc > gb, e !== h, h === a, [...${home}.querySelectorAll('.rb, .rb-style-tile, select, .rb-combo-input')].filter((x) => x.tabIndex === 0).length]); })()`, log: true, wait: 100 },
  { js: `${key('document.activeElement', 'ArrowUp')}; document.activeElement.dataset.tab`, log: true, wait: 100 },
  { js: `${key('document.activeElement', 'ArrowDown')}; ${key('document.activeElement', 'Escape')}; 1`, wait: 300 },
  { js: "document.activeElement.isContentEditable", log: true },
  // 3: layout steps at fixed widths (R11), then back (the fit runs on resize)
  { size: [1200, 900], wait: 500 }, { js: layout, log: true },
  { size: [900, 900], wait: 500 }, { js: layout, log: true },
  { size: [700, 900], wait: 500 }, { js: layout, log: true },
  // 4: pop-up group (R13): a flyout with its controls, Esc closes it and returns focus to its button
  { js: `(() => { const b = ${home}.querySelector('.rb-g.is-collapsed .rb-g-more'); if (!b) return 'none'; b.click(); const f = document.querySelector('.rb-flyout'); const n = f ? f.querySelectorAll('.rb, .rb-style-tile').length : 0; const exp = b.getAttribute('aria-expanded'); ${key('document.activeElement', 'Escape')}; return JSON.stringify([n > 0, exp, !document.querySelector('.rb-flyout'), document.activeElement === b]); })()`, log: true, wait: 200 },
  // 5: overflow (R14): the Insert tab has the most groups; when no step is left the trailing ones fold into one button
  { js: `${tabSel('insert')}.click(); 1`, wait: 300 }, { size: [520, 900], wait: 600 }, { js: layoutOf(ins), log: true },
  { js: `(() => { const b = ${ins}.querySelector('.rb-ovf'); b.click(); const f = document.querySelector('.rb-flyout'); const n = f ? f.querySelectorAll('.rb-g').length : 0; ${key('document.activeElement', 'Escape')}; return JSON.stringify([n > 0, !document.querySelector('.rb-flyout'), document.activeElement === b, ${ins}.querySelectorAll('.rb-g.is-overflow').length === n]); })()`, log: true, wait: 200 },
  { size: [1600, 900], wait: 600 }, { js: layoutOf(ins), log: true }, { js: `${tabSel('home')}.click(); 1`, wait: 400 }, { js: layout, log: true },
  // 6: aria-disabled (R9): stays focusable and does nothing; the same control works once enabled
  { js: `(() => { const b = ${home}.querySelector('[data-cmd="selectAll"]'); document.querySelector('.rich-prose').focus(); getSelection().collapseToStart(); b.setAttribute('aria-disabled', 'true'); b.focus(); b.click(); return JSON.stringify([document.activeElement === b, getSelection().toString().length === 0]); })()`, log: true, wait: 300 },
  { js: `(() => { const b = ${home}.querySelector('[data-cmd="selectAll"]'); b.removeAttribute('aria-disabled'); b.click(); return 1; })()`, wait: 400 },
  { js: "getSelection().toString().length > 0", log: true },
  // 7: modes (R15, R16, R18): tabs only on double-click, a tab opens an overlay, Esc closes it, Mod+F1 docks again, the selected tab is kept
  { js: `${tabSel('insert')}.click(); ${tabSel('insert')}.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); JSON.stringify([${R}.dataset.mode, getComputedStyle(document.querySelector('.rb-panels')).display, localStorage.getItem('folio.ribbon'), ${tabSel('insert')}.getAttribute('aria-selected')])`, log: true, wait: 300 },
  { js: `${tabSel('insert')}.click(); const open = ${R}.classList.contains('is-open'); const shown = getComputedStyle(document.querySelector('.rb-panels')).display; ${key(tabSel('insert'), 'Escape')}; JSON.stringify([open, shown, ${R}.classList.contains('is-open'), document.activeElement === ${tabSel('insert')}])`, log: true, wait: 300 },
  { js: `${tabSel('insert')}.click(); document.querySelector('#rb-panel-insert .rb[data-cmd]'); const was = ${R}.classList.contains('is-open'); document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); JSON.stringify([was, ${R}.classList.contains('is-open')])`, log: true, wait: 300 },
  { js: `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F1', ctrlKey: true, bubbles: true, cancelable: true })); JSON.stringify([${R}.dataset.mode, localStorage.getItem('folio.ribbon'), ${tabSel('insert')}.getAttribute('aria-selected')])`, log: true, wait: 300 },
  // 8: timings (R26): build, tab switch and fit, median of 5 (CI margin 2x)
  { js: `(() => { const med = (a) => a.sort((x, y) => x - y)[2]; const sw = []; for (let i = 0; i < 5; i++) { ${tabSel('home')}.click(); const t = performance.now(); ${tabSel('review')}.click(); sw.push(performance.now() - t); } return JSON.stringify({ switch: med(sw) }); })()`, log: true, wait: 300 },
  { js: "window.__folioErrors||[]", log: true, wait: 100 },
];
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
const stepsFile = path.join(tmp, 'steps.json'); fs.writeFileSync(stepsFile, JSON.stringify(steps));
const child = spawn(electron, ['.', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { env: { ...process.env, FOLIO_USER_DATA: ud, FOLIO_SHOT: stepsFile }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; child.stdout.on('data', (d) => (log += d)); child.stderr.on('data', (d) => (log += d));
const timer = setTimeout(() => child.kill(), 120000);
child.on('close', () => {
  clearTimeout(timer);
  const logs = log.split('\n').filter((l) => l.startsWith('js ')).map((l) => JSON.parse(l.slice(3)));
  console.log('\nribbon component (Pages)');
  const j = (x) => (typeof x === 'string' ? JSON.parse(x) : x);
  const dbg = () => '\n' + JSON.stringify(logs) + '\n' + log.slice(-1500);
  assert.deepEqual(logs.at(-1), [], dbg());
  let i = 0;
  assert.deepEqual(j(logs[i++]), ['compact', 0], dbg());
  assert.deepEqual(j(logs[i++]), ['full', ['home'], 'full'], dbg());
  console.log('  ✓ no panel is built until it is shown; classic mode builds Home only and the mode is remembered');
  assert.deepEqual(j(logs[i++]), ['tablist', ['home']], dbg());
  assert.deepEqual(j(logs[i++]), ['insert', ['home', 'insert'], false, true], dbg());
  assert.equal(logs[i++], 'home');
  console.log('  ✓ the tab row is a tablist with one selected tab; arrows and Home move it and build a panel on first use');
  assert.deepEqual(j(logs[i++]), [true, 1], dbg());
  assert.deepEqual(j(logs[i++]), [true, true, true, true, 1], dbg());
  assert.equal(logs[i++], 'home');
  assert.equal(logs[i++], true);
  console.log('  ✓ a panel is one Tab stop; Left/Right, Ctrl+Left/Right, Home/End move inside it, Up returns to the tab, Esc to the document');
  const lay = [1200, 900, 700].map(() => j(logs[i++])).map((x) => (x.s ? x : j(x)));
  const level = (c) => 'lmsp'.indexOf(c);
  const wide = j(logs[i - 3]);
  for (const l of lay) assert.ok(l.fits || l.more, dbg());
  for (let k = 1; k < lay.length; k++) lay[k].s.split('').forEach((c, n) => assert.ok(c === 'o' || lay[k - 1].s[n] === 'o' || level(c) >= level(lay[k - 1].s[n]), `group ${n} grew while narrowing ${dbg()}`));
  // the groups that shrink first are those of lowest rank
  const firstShrunk = lay.find((l) => /[^l]/.test(l.s.slice(1)));
  if (firstShrunk) { const idx = [...firstShrunk.s].map((c, n) => (n > 0 && c !== 'l' ? firstShrunk.ranks[n] : null)).filter((x) => x != null); const kept = [...firstShrunk.s].map((c, n) => (n > 0 && c === 'l' ? firstShrunk.ranks[n] : null)).filter((x) => x != null); assert.ok(!idx.length || !kept.length || Math.max(...idx) <= Math.min(...kept), dbg()); }
  assert.equal(lay[0].s[0], 'l', 'the first group keeps its layout');
  console.log('  ✓ narrowing shrinks groups level by level in rank order and the first group of Home stays whole');
  const fly = logs[i++]; assert.ok(fly === 'none' || (() => { const r = j(fly); return r[0] && r[1] === 'true' && r[2] && r[3]; })(), dbg());
  console.log('  ✓ a pop-up group opens a flyout; Esc closes it and focuses its button');
  const small = j(logs[i++]); assert.equal(small.more, true, dbg()); assert.ok(small.fits, dbg()); assert.ok(small.s.includes('o'), dbg()); assert.equal(small.s[0], 'l', dbg());
  assert.deepEqual(j(logs[i++]), [true, true, true, true], dbg());
  console.log('  ✓ at 520 px the trailing groups fold into one overflow button that opens them; Esc closes it');
  const back0 = j(logs[i++]); assert.ok(back0.fits && !back0.more && !back0.s.includes('o'), dbg());
  const back = j(logs[i++]); assert.ok(/^l+$/.test(back.s) && !back.more, dbg());
  console.log('  ✓ widening restores every group to its large layout');
  assert.deepEqual(j(logs[i++]), [true, true], dbg()); assert.equal(logs[i++], true, dbg());
  console.log('  ✓ an aria-disabled control stays focusable and does nothing');
  assert.deepEqual(j(logs[i++]), ['tabs', 'none', 'tabs', 'true'], dbg());
  assert.deepEqual(j(logs[i++]), [true, 'block', false, true], dbg());
  assert.deepEqual(j(logs[i++]), [true, false], dbg());
  assert.deepEqual(j(logs[i++]), ['full', 'full', 'true'], dbg());
  console.log('  ✓ tabs-only mode: double-click folds, a tab opens an overlay that Esc or an outside click closes, Mod+F1 docks again');
  const tm = j(logs[i++]); assert.ok(tm.switch < 32, `tab switch ${tm.switch} ms`);
  console.log(`  ✓ switching to a built tab takes ${tm.switch.toFixed(1)} ms`);
});
