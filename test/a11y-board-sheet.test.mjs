// Accessibility of the board canvas (#6, WCAG 2.2 AA): axe-core finds no serious or critical problem on the board or the
// sheet surface; shapes and lines have names; shapes are created, selected, moved, resized and connected from the
// keyboard only; Tab never traps the keyboard; the format panel keeps focus where it was.
import { lit } from './lit.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { workspace, runApp, open, errors, log, step } from './harness.mjs';

const axeSrc = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const w = workspace('a11y-bs', 47641);
const audit = (sel) => log(`(async () => { const r = await axe.run(document.querySelector('${sel}'), { resultTypes: ['violations'] }); return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id + ' ' + v.nodes.slice(0, 3).map((n) => n.target.join(' ') + ' ' + (n.html || '').slice(0, 160)).join(' | ')); })()`);
const B = '.surface-board', C = `${B} .bd-canvas`;
// a key on the canvas; logs whether the page let it through (true: not cancelled, so Tab moves focus on)
const ck = (k, mods = '') => `document.querySelector('${C}').dispatchEvent(new KeyboardEvent('keydown',{key:${lit(k)},bubbles:true,cancelable:true${mods}}))`;
const kc = (k, mods = '', wait = 250) => step(ck(k, mods), wait);
const selIds = `[...document.querySelectorAll('${B} .b-node.selected')].map(e=>e.dataset.id)`;
const edges = `document.querySelectorAll('${B} .b-edge').length`;
const live = `document.querySelector('${B} .bd-live').textContent`;
const active = `(()=>{const c=document.querySelector('${C}');const id=c.getAttribute('aria-activedescendant');const el=id&&document.getElementById(id);return el?[el.getAttribute('role'),el.getAttribute('aria-label')]:null})()`;
// every control in the format panel has an accessible name
const unnamed = `[...document.querySelectorAll('${B} .bd-inspector input, ${B} .bd-inspector select, ${B} .bd-inspector textarea, ${B} .bd-inspector button')].filter((x)=>!(x.labels?.length||x.getAttribute('aria-label')||x.getAttribute('aria-labelledby')||x.textContent.trim())).map((x)=>x.outerHTML.slice(0,80))`;
const S = '.surface-sheet';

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

  // ----- dark mode, then the spreadsheet (Univer since #122): axe on the surface Folio hands to it
  { js: "document.documentElement.dataset.mode = 'dark'; 1", wait: 400 }, audit(B), // 24
  open('sheets/Rich.sheet.md'), { wait: 5000 },
  audit(S), // 25
  log(`[[...document.querySelectorAll('${S} [tabindex]')].filter((x)=>x.tabIndex>0).length, document.querySelector('${S} [data-u-comp="sheet-bar-append-button"]')?.getAttribute('aria-label'), document.querySelector('${S} [data-u-comp="defined-name"] input')?.getAttribute('aria-label')]`), // 26
  // #513: no empty button or 0-height item in the status bar; the ribbon combo arrows and Univer's zoom thumb and menu are 24 px targets
  log(`[...document.querySelectorAll('#statusbar > *')].filter((e)=>{const r=e.getBoundingClientRect();return !e.classList.contains('statusbar-spacer')&&!e.hidden&&getComputedStyle(e).display!=='none'&&(r.height===0||(e.tagName==='BUTTON'&&!(e.textContent.trim()||e.getAttribute('aria-label'))))}).map((e)=>e.id||e.className)`), // 26
  log(`[...document.querySelectorAll('.rb-combo-btn, ${S} button[class*="univer-size-3.5"], ${S} [class*="univer-w-[68px]"] > button')].filter((e)=>{const r=e.getBoundingClientRect();return r.width>0&&(r.width<24||r.height<24)}).map((e)=>(e.getAttribute('aria-label')||e.className.toString().slice(0,30))+' '+Math.round(e.getBoundingClientRect().width)+'x'+Math.round(e.getBoundingClientRect().height))`), // 27
  errors]);

console.log('\naccessibility: board (and axe on the sheet)'); if (process.env.DEBUG) console.log(JSON.stringify(r.js, null, 1));
const j = r.js, fail = r.log.slice(-2500);
assert.equal(j.length, 30, fail);
for (const i of [0, 5, 24, 25]) assert.deepEqual(j[i], [], `axe step ${i}: ${JSON.stringify(j[i])}`);
console.log('  ✓ axe-core: no serious or critical problem on the board (with and without a selection, light and dark) and the sheet');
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
assert.deepEqual(j[26], [0, 'Add sheet', 'Cell address']);
console.log('  ✓ the sheet (Univer): no positive tabindex; the add-sheet button and the cell-address box have names');
assert.deepEqual(j[27], [], 'status bar: no empty or 0-height item'); assert.deepEqual(j[28], [], 'targets of at least 24 px');
console.log('  ✓ the status bar has no empty button or 0-height item; combo arrows, zoom thumb and menu are at least 24 px');
assert.deepEqual(j.at(-1), []);
