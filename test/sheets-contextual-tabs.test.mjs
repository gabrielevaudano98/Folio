// Folio Sheets — contextual ribbon tabs (#494, rules of docs/RIBBON-STUDY.md 3.5): Table Design while the selection is in a table,
// Chart while a chart is picked. They appear and disappear with the selection, a new table opens its tab, a plain selection only
// shows it, the last core tab returns when the context ends, the tabs are in the arrow-key order, and each carries a grey tone.
import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path';
import { workspace, runApp, open, errors } from './harness.mjs';
import { contextTabs } from '../src/sheets/ui/ribbon.js';

assert.deepEqual(contextTabs({}), []);
assert.deepEqual(contextTabs({ table: true }), ['tableDesign']);
assert.deepEqual(contextTabs({ picture: true, table: true, chart: true }), ['tableDesign', 'chartTools', 'pictureTools']);

const w = workspace('sheets-ctx-tabs', 47803);
fs.writeFileSync(path.join(w.ws, 'sheets', 'T.sheet.md'), '## S\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |\n| 3 | 4 |\n');
const S = "document.querySelector('.surface-sheet:not([hidden])').__surface";
const R = "document.querySelector('.surface-sheet.xs:not([hidden]) .ribbon')";
// visible contextual tabs (in tab order), the selected tab, tones
const state = `(()=>{const r=${R};const t=[...r.querySelectorAll('.rb-tab')];return {ctx:t.filter(x=>x.classList.contains('rb-tab-ctx')&&!x.hidden).map(x=>x.dataset.tab),sel:t.find(x=>x.getAttribute('aria-selected')==='true')?.dataset.tab,tones:t.filter(x=>!x.hidden&&x.dataset.tone).map(x=>x.dataset.tone),order:[...r.querySelectorAll('.rb-tab:not([hidden])')].map(x=>x.dataset.tab).slice(-2),filter:${S}.wb().getTableList().map(x=>x.showAutoFilter),tables:${S}.wb().getTableList().length}})()`;
const st = (wait = 400) => ({ js: state, log: true, wait });
const cell = (a) => ({ js: `${S}.ws().getRange('${a}').activate(); 1`, wait: 400 });
// panels are built when their tab is first shown: go to the tab that owns the command, run it, and come back
const click = (cmd) => ({ js: `(() => { const r = ${R}; const prev = r.querySelector('.rb-tab[aria-selected=true]'); let el = r.querySelector('[data-cmd="${cmd}"]'); if (!el) { const t = [...r.querySelectorAll('template[data-tpl]')].find((x) => x.innerHTML.includes('data-cmd="${cmd}"')); r.querySelector('#rb-tab-' + t.dataset.tpl).click(); el = r.querySelector('[data-cmd="${cmd}"]'); } el.click(); if (prev && !prev.classList.contains('rb-tab-ctx')) prev.click(); return 1; })()`, wait: 900 });
const r = await runApp(w, [{ size: [1300, 900], wait: 1500 }, open('sheets/T.sheet.md'), { wait: 3000 },
  st(),                                              // 0 no table: no contextual tab
  cell('A1'), click('x:asTable'), { wait: 900 }, st(), // 1 a new table opens its tab
  cell('D10'), st(),                                 // 2 outside: the tab goes, Home returns
  cell('B2'), st(),                                  // 3 inside again: shown, not switched to
  { js: `${R}.querySelector('.rb-tab[data-tab="automate"]').click(); ${R}.querySelector('.rb-tab[data-tab="automate"]').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true})); 1`, wait: 500 }, st(), // 4 arrow key reaches it
  click('x:tableDedupe'), { js: `${S}.read('A1:B4')`, log: true }, // 4b a single selected cell: the table's rows lose the duplicate
  click('x:tableFilterButtons'), st(),               // 5 filter button off
  click('x:tableToRange'), { wait: 600 }, st(),      // 6 convert to range: table and tab gone
  cell('A1'), click('x:chart:column'), { wait: 1500 },
  { js: `document.querySelector('.xs-chart')?.dispatchEvent(new MouseEvent('dblclick',{bubbles:true})); 1`, wait: 600 }, st(), // 7 chart double-clicked
  click('x:ctx:line'), { js: `${S}.charts.specOf(${S}.charts.list()[0]).type`, log: true, wait: 400 }, // 8 type changed
  cell('F20'), st(),                                 // 9 chart context ends
  errors,
]);
const o = r.js; const errs = o.at(-1); 
let n = 0; const ok = (m) => { n++; console.log('  ✓ ' + m); };
console.log('contextual tabs');
assert.deepEqual(o[0].ctx, []); ok('no contextual tab without an object');
assert.deepEqual(o[1].ctx, ['tableDesign']); assert.equal(o[1].sel, 'tableDesign'); assert.deepEqual(o[1].tones, ['1']);
ok('a new table shows and opens Table Design, with its grey tone');
assert.deepEqual(o[2].ctx, []); assert.equal(o[2].sel, 'home'); ok('moving outside the table hides the tab and the last core tab returns');
assert.deepEqual(o[3].ctx, ['tableDesign']); assert.equal(o[3].sel, 'home'); ok('a plain selection in the table shows the tab without switching to it');
assert.equal(o[4].sel, 'tableDesign'); assert.equal(o[4].order.at(-1), 'tableDesign'); ok('the tab follows the core tabs and is reached with the arrow keys');
assert.deepEqual(o[5], [['A', 'B'], [1, 2], [3, 4], [null, null]]); ok('Remove duplicates in Table Design cleans the table rows from a single selected cell');
assert.deepEqual(o[6].filter, [false]); ok('the Filter button command turns the table filter off');
assert.equal(o[7].tables, 0); assert.deepEqual(o[7].ctx, []); ok('Convert to range removes the table and its tab goes');
assert.deepEqual(o[8].ctx, ['chartTools']); assert.equal(o[8].sel, 'chartTools'); ok('a double-clicked chart shows the Chart tab and opens it');
assert.equal(o[9], 'line'); ok('the Chart tab changes the chart type');
assert.deepEqual(o[10].ctx, []); ok('selecting a cell ends the chart context');
assert.deepEqual(errs, []);
console.log(`\n${n} checks passed`);
