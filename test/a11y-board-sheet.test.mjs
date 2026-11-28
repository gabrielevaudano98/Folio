// Accessibility of the board canvas and the sheet grid (#6, WCAG 2.2 AA): axe-core finds no serious or critical problem;
// shapes and lines have names; shapes are created, selected, moved, resized and connected from the keyboard only; Tab
// never traps the keyboard; the format panel keeps focus where it was; the grid names its active cell and has keyboard
// ways to do what dragging does (select a column, set a column width).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { workspace, runApp, open, errors, log, step } from './harness.mjs';

const axeSrc = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const w = workspace('a11y-bs', 47641);
const audit = (sel) => log(`(async () => { const r = await axe.run(document.querySelector('${sel}'), { resultTypes: ['violations'] }); return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id + ' ' + v.nodes.slice(0, 3).map((n) => n.target.join(' ') + ' ' + (n.html || '').slice(0, 160)).join(' | ')); })()`);
const B = '.surface-board', C = `${B} .bd-canvas`;
// a key on the canvas; logs whether the page let it through (true: not cancelled, so Tab moves focus on)
const ck = (k, mods = '') => `document.querySelector('${C}').dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(k)},bubbles:true,cancelable:true${mods}}))`;
const kc = (k, mods = '', wait = 250) => step(ck(k, mods), wait);
const selIds = `[...document.querySelectorAll('${B} .b-node.selected')].map(e=>e.dataset.id)`;
const edges = `document.querySelectorAll('${B} .b-edge').length`;
const live = `document.querySelector('${B} .bd-live').textContent`;
const active = `(()=>{const c=document.querySelector('${C}');const id=c.getAttribute('aria-activedescendant');const el=id&&document.getElementById(id);return el?[el.getAttribute('role'),el.getAttribute('aria-label')]:null})()`;
// every control in the format panel has an accessible name
const unnamed = `[...document.querySelectorAll('${B} .bd-inspector input, ${B} .bd-inspector select, ${B} .bd-inspector textarea, ${B} .bd-inspector button')].filter((x)=>!(x.labels?.length||x.getAttribute('aria-label')||x.getAttribute('aria-labelledby')||x.textContent.trim())).map((x)=>x.outerHTML.slice(0,80))`;
const S = '.surface-sheet', G = `${S} .sh-grid`;
const gk = (k, mods = '') => `document.querySelector('${G}').dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(k)},bubbles:true,cancelable:true${mods}}))`;
const cellInfo = `(()=>{const g=document.querySelector('${G}');const c=document.getElementById(g.getAttribute('aria-activedescendant'));return [g.tabIndex, c?.cellIndex, c?.parentElement.rowIndex, c?.getAttribute('aria-selected'), c?.getAttribute('aria-description')||'', document.querySelector('${S} .sh-addr').value]})()`;

const r = await runApp(w, [{ size: [1400, 900], wait: 1200 }, { js: axeSrc + ';1', wait: 100 },
  open('System.board.md'), { js: '1', wait: 1000 },
  audit(B), // 0
  // ----- Tab walks the board in reading order and names what it selects
  step(`document.querySelector('${C}').focus()`, 100), kc('Tab'),
  log(`[${selIds}, ${active}, ${live}]`), // 1
  // Alt+arrow picks the nearest shape that way; Alt+Shift+arrow resizes; arrows move and say where
  kc('ArrowDown', ',altKey:true'), log(`${selIds}`), // 2
  log(`(()=>{const id=${selIds}[0];return document.querySelector('${B} .bd-inspector [data-geo=w]').value})()`), // 3
  kc('ArrowRight', ',altKey:true,shiftKey:true', 400),
  log(`[document.querySelector('${B} .bd-inspector [data-geo=w]').value, ${live}]`), // 4
  audit(B), log(unnamed), // 5, 6
  // ----- the format panel keeps focus on the control that was used (a commit redraws it)
  step(`const s=document.querySelector('${B} .bd-inspector select[data-n=line]');s.focus();s.value='dashed';s.dispatchEvent(new Event('change',{bubbles:true}))`, 400),
  log(`[document.activeElement?.matches('${B} .bd-inspector select[data-n=line]'), document.activeElement?.value]`), // 7
  step(`const b=document.querySelector('${B} .bd-inspector [data-fill="#cfcfcf"]');b.focus();b.click()`, 400),
  log(`[document.activeElement?.dataset.fill, document.activeElement?.getAttribute('aria-label'), document.activeElement?.getAttribute('aria-pressed')]`), // 8
  // ----- connect from the panel (no dragging)
  log(edges), // 9
  step(`const s=document.querySelector('${B} .bd-inspector [data-connect]');s.focus();s.value=s.options[1].value;s.dispatchEvent(new Event('change',{bubbles:true}))`, 500),
  log(`[${edges}, ${live}, document.activeElement?.matches('[data-connect]')]`), // 10
  // ----- create a shape from the library with the keyboard, name it, connect it with C
  log(`document.querySelectorAll('${B} .bd-tile[tabindex="0"]').length`), // 11
  step(`document.querySelector('${B} .bd-tile[tabindex="0"]').focus()`, 100),
  step(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}))`, 150),
  log(`[document.activeElement.dataset.shape, document.querySelectorAll('${B} .bd-tile[tabindex="0"]').length, document.activeElement.getAttribute('aria-label')]`), // 12
  step(`document.activeElement.click()`, 500),
  log(`[document.activeElement?.classList.contains('bd-editor'), ${selIds}]`), // 13
  step(`const e=document.activeElement;e.value='Keyboard made';e.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))`, 500),
  log(`[document.activeElement?.classList.contains('bd-canvas'), ${active}]`), // 14
  kc('c'), log(live), // 15
  kc('Tab'), log(`[${live}, document.querySelectorAll('${B} .bd-target').length]`), // 16
  log(edges), kc('Enter', '', 500), log(`[${edges}, ${live}]`), // 17, 18
  kc('c'), kc('Escape'), log(live), // 19
  // ----- Tab past the last item lets focus leave; with nothing selected, arrows scroll the view
  step(`for(let i=0;i<60;i++){const ok=${ck('Tab')};if(ok){window.__left=i;break}}`, 300),
  log(`[window.__left>0, ${selIds}.length, document.querySelectorAll('${B} .b-edge.selected').length]`), // 20
  log(`document.querySelector('${B} .bd-view').getAttribute('transform')`), kc('ArrowRight'), log(`document.querySelector('${B} .bd-view').getAttribute('transform')`), // 21, 22
  // ----- deleting from the panel puts focus back on the canvas, not on the page
  kc('Tab'), step(`const b=document.querySelector('${B} .bd-inspector [data-ins=delete]');b.focus();b.click()`, 500),
  log(`document.activeElement?.classList.contains('bd-canvas')`), // 23

  // ----- the sheet grid
  open('Budget.sheet.md'), { js: '1', wait: 1000 },
  audit(S), // 24
  log(`[[...document.querySelector('${S} [role=tablist]').children].every((x)=>x.getAttribute('role')==='tab'), [...document.querySelectorAll('${S} .sh-tab')].map((x)=>x.tabIndex)]`), // 25
  step(`document.querySelector('${G}').focus()`, 100), log(cellInfo), // 26
  step(gk('ArrowDown'), 100), step(gk('End'), 150), log(cellInfo), // 27
  log(`[${gk('Tab', ',shiftKey:true')}]`), step(gk('Home'), 100), log(`${gk('Tab', ',shiftKey:true')}`), // 28, 29
  step(gk('Escape'), 50), log(`${gk('Tab')}`), log(`${gk('Tab')}`), // 30 (leaves), 31 (moves right again)
  step(gk(' ', ',ctrlKey:true'), 150), log(`document.querySelector('${S} .sh-addr').value`), // 32
  step(gk(' ', ',shiftKey:true'), 150), log(`document.querySelector('${S} .sh-addr').value`), // 33
  // the keyboard context menu opens on the active cell; Column width… sets a width without dragging
  step(gk('Home'), 100),
  step(`document.querySelector('${G}').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))`, 400),
  step(`[...document.querySelectorAll('#menu .menu-item')].find((x)=>/Column width/.test(x.textContent)).click()`, 600),
  step(`const i=document.querySelector('#prompt-input');i.value='222';i.closest('form').requestSubmit()`, 900),
  log(`document.activeElement?.matches('${G}')`), // 34
  // sheet tabs: arrows move between sheets, one tab stop
  step(`document.querySelector('${S} .sh-tab[aria-selected=true]').focus()`, 100),
  step(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}))`, 400),
  log(`[document.activeElement?.textContent, document.activeElement?.getAttribute('aria-selected'), [...document.querySelectorAll('${S} .sh-tab')].map((x)=>x.tabIndex)]`), // 35
  { js: "document.documentElement.dataset.mode = 'dark'; 1", wait: 400 }, audit(S), // 36
  open('System.board.md'), { js: '1', wait: 800 }, audit(B), // 37
  errors]);

console.log('\naccessibility: board and sheet'); if (process.env.DEBUG) console.log(JSON.stringify(r.js, null, 1));
const j = r.js, fail = r.log.slice(-2500);
assert.equal(j.length, 39, fail);
for (const i of [0, 5, 24, 36, 37]) assert.deepEqual(j[i], [], `axe step ${i}: ${JSON.stringify(j[i])}`);
console.log('  ✓ axe-core: no serious or critical problem on the board (with and without a selection) and the sheet, light and dark');
const [sel1, ad1, say1] = j[1];
assert.equal(sel1.length, 1); assert.equal(ad1[0], 'img'); assert.ok(ad1[1].length > 2, ad1);
assert.ok(say1.startsWith(ad1[1]) && /x \d+, y \d+, \d+ by \d+/.test(say1), say1);
assert.equal(j[2].length, 1); assert.notDeepEqual(j[2], sel1, 'Alt+Down moves to another shape');
assert.equal(Number(j[4][0]), Number(j[3]) + 10, 'Alt+Shift+Right is 10 wider'); assert.match(j[4][1], /by/);
assert.deepEqual(j[6], [], 'every control in the format panel has a name');
console.log('  ✓ Tab selects shapes by name (aria-activedescendant) and says where they are; Alt+arrows pick a neighbour; Alt+Shift+arrows resize');
assert.deepEqual(j[7], [true, 'dashed']); assert.equal(j[8][0], '#cfcfcf'); assert.match(j[8][1], /^Grey \d+ %$/); assert.equal(j[8][2], 'true');
console.log('  ✓ the format panel keeps focus on the list or swatch just used; swatches have names, not hex codes');
assert.equal(j[10][0], j[9] + 1); assert.match(j[10][1], /^Connected /); assert.equal(j[10][2], true);
console.log('  ✓ "Connect to" in the panel adds a line without dragging');
assert.equal(j[11], 1, 'the library is one tab stop');
assert.equal(j[12][1], 1); assert.ok(j[12][0] && j[12][2]);
assert.equal(j[13][0], true, 'a new shape opens its label editor'); assert.equal(j[13][1].length, 1);
assert.equal(j[14][0], true); assert.match(j[14][1][1], /^Keyboard made, /);
assert.match(j[15], /^Connect Keyboard made/); assert.match(j[16][0], /^To .*Enter connects/); assert.equal(j[16][1], 1);
assert.equal(j[18][0], j[17] + 1); assert.match(j[18][1], /^Connected Keyboard made, .* to /);
assert.equal(j[19], 'Connecting cancelled');
console.log('  ✓ a shape is created from the library, named and connected with the keyboard alone (C, Tab, Enter)');
assert.deepEqual(j[20], [true, 0, 0], 'Tab past the last item clears the selection and is not cancelled');
assert.notEqual(j[21], j[22], 'arrows scroll the view when nothing is selected');
assert.equal(j[23], true, 'after Delete in the panel focus is on the canvas');
console.log('  ✓ no keyboard trap on the canvas; arrows scroll; focus never falls to the page');
assert.deepEqual(j[25], [true, [0, -1]], 'the tablist holds only tabs, one tab stop');
assert.deepEqual(j[26].slice(0, 4), [0, 1, 1, 'true']);
const [, ci, ri, , desc] = j[27]; assert.equal(ri, 2); assert.ok(ci > 1); assert.match(desc, /^Formula =SUM\(/);
console.log('  ✓ the grid is one focus stop that names its active cell, with the formula as its description');
assert.deepEqual(j[28], [false], 'Shift+Tab inside a row moves left'); assert.equal(j[29], true, 'Shift+Tab in the first column leaves');
assert.equal(j[30], true, 'Esc then Tab leaves the grid'); assert.equal(j[31], false, 'the next Tab moves right again');
assert.match(j[32], /^[A-Z]+1:[A-Z]+\d+$/); assert.match(j[33], /^A\d+:[A-Z]+\d+$/);
console.log('  ✓ no keyboard trap in the grid; Ctrl+Space and Shift+Space select a column and a row');
assert.equal(j[34], true);
assert.ok(/"width":222/.test(w.read('Budget.sheet.md')), 'Column width… wrote the width');
assert.deepEqual(j[35].slice(1), ['true', [-1, 0]]); assert.equal(j[35][0], 'Rates');
assert.deepEqual(j.at(-1), []);
console.log('  ✓ the context menu opens from the keyboard and sets a column width; sheet tabs move with the arrows');
