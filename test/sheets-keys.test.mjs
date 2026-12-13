// Folio Sheets keyboard: typing on a selected cell starts the edit; Excel shortcuts Univer lacks (Ctrl+T table, Ctrl+; date, Alt+= AutoSum).
// Real mouse and key events (debugger protocol, see devShot in main.js), then the file on disk.
import assert from 'node:assert/strict';
import { workspace, runApp, open, errors } from './harness.mjs';
import { shortcutFor, todayText, nowText } from '../src/sheets/ui/shortcuts.js';
import { currentRegion } from '../src/sheets/core/region.js';

let n = 0; const ok = (m) => { n++; console.log('ok', m); };
// pure: which key press means what
const key = (code, o = {}) => ({ code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...o });
assert.equal(shortcutFor(key('KeyT', { ctrlKey: true })), 'table'); assert.equal(shortcutFor(key('KeyL', { ctrlKey: true })), null);
assert.equal(shortcutFor(key('KeyT', { metaKey: true }), true), 'table'); assert.equal(shortcutFor(key('KeyT', { metaKey: true })), null);
assert.equal(shortcutFor(key('Semicolon', { ctrlKey: true })), 'date'); assert.equal(shortcutFor(key('Semicolon', { ctrlKey: true, shiftKey: true })), 'time');
assert.equal(shortcutFor(key('Equal', { altKey: true })), 'autosum'); assert.equal(shortcutFor(key('Equal')), null); assert.equal(shortcutFor(key('KeyT', { ctrlKey: true, shiftKey: true })), null);
// Italian layout: ; is Shift+comma, : is Shift+full stop, = is Shift+0 (the typed character decides)
assert.equal(shortcutFor({ ...key('Comma', { ctrlKey: true, shiftKey: true }), key: ';' }), 'date'); assert.equal(shortcutFor({ ...key('Period', { ctrlKey: true, shiftKey: true }), key: ':' }), 'time');
assert.equal(shortcutFor({ ...key('Digit0', { altKey: true, shiftKey: true }), key: '=' }), 'autosum'); assert.equal(shortcutFor({ ...key('Equal', { altKey: true }), key: '≠' }), 'autosum');
assert.match(todayText(new Date(2026, 0, 5)), /^2026-01-05$/); assert.equal(nowText(new Date(2026, 0, 5, 9, 7)), '09:07'); ok('shortcut table: Ctrl+T, Ctrl+; and Ctrl+Shift+;, Alt+=');
// pure: Excel's current region
const grid = [['a', 'b', null], ['c', 'd', null], [null, null, null], [null, null, 'z']];
assert.deepEqual(currentRegion(grid, 1, 1), { startRow: 0, endRow: 1, startColumn: 0, endColumn: 1 });
assert.deepEqual(currentRegion(grid, 2, 0), { startRow: 2, endRow: 2, startColumn: 0, endColumn: 0 }); // an empty cell: just itself
assert.deepEqual(currentRegion(grid, 0, 0), { startRow: 0, endRow: 1, startColumn: 0, endColumn: 1 }); // the far corner of the block
assert.deepEqual(currentRegion(grid, 3, 2), { startRow: 3, endRow: 3, startColumn: 2, endColumn: 2 });
assert.deepEqual(currentRegion([[null]], 0, 0), { startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 }); ok('current region: the block around a cell, an isolated cell, an empty sheet');

const w = workspace('sheets-keys', 47395);
const S = "document.querySelector('.surface-sheet').__surface";
const ev = (expr, wait = 400) => ({ js: `(async()=>{try{const v=await (async()=>{${expr}})();return v===undefined?null:JSON.parse(JSON.stringify(v))}catch(e){return 'ERR '+e.message}})()`, log: true, wait });
const A2 = { click: [330, 262], wait: 300 }; // a click on A2 of the fixture workbook
const steps = [{ wait: 2500 }, open('sheets/Rich.sheet.md'), { wait: 4000 },
  // 1 a click, then typing: the characters go into the cell (no double click), Enter commits and moves down
  A2, { keys: ['h', 'i'], wait: 300 }, ev(`return [${S}.wb().isCellEditing()]`), { keys: ['Enter'], wait: 400 },
  ev(`return [${S}.read('A2')[0][0], ${S}.ws().getActiveRange().getA1Notation(), ${S}.wb().isCellEditing()]`),
  // 2 F2 edits in place; Escape gives the old text back
  A2, { keys: ['F2'], wait: 300 }, { keys: ['x'], wait: 200 }, { keys: ['Escape'], wait: 300 }, ev(`return ${S}.read('A2')[0][0]`),
  // F4 while editing a formula toggles the reference at the cursor (Univer's own)
  ev(`${S}.ws().getRange('C8').setFormula('=A2+B2'); return 1`), { click: [560, 400], wait: 300 }, { keys: ['F2'], wait: 400 }, { keys: ['F4'], wait: 400 }, { keys: ['Enter'], wait: 400 },
  ev(`return ['f4', ${S}.ws().getRange('C8').getFormula()]`),
  // 3 Ctrl+T makes a table of the block around the cell, with header, filter buttons and style; it is saved with the file
  A2, { keys: ['Control+t'], wait: 800 },
  ev(`const t = ${S}.wb().getTableList(); const f = ${S}.saveNow(); return [t.length, t[0] && JSON.stringify(t[0].range), /SHEET_TABLE_PLUGIN/.test(f)]`),
  { keys: ['Control+t'], wait: 500 }, ev(`return ${S}.wb().getTableList().length`), // already a table: no second one
  // 4 Ctrl+; and Ctrl+Shift+; put today's date and the time in the active cell; Alt+= sums the numbers above
  ev(`${S}.ws().getRange('H2').activate(); ${S}.focusGrid(); return 1`), { keys: ['Control+;'], wait: 300 }, ev(`return typeof ${S}.ws().getRange('H2').getValue()`),
  ev(`${S}.ws().getRange('F6').activate(); ${S}.focusGrid(); return 1`), { keys: ['Alt+='], wait: 500 }, ev(`return ${S}.ws().getRange('F6').getFormula()`),
  // Univer's own: Ctrl+B / Ctrl+Z
  { click: [330, 330], wait: 300 }, { keys: ['Control+b'], wait: 300 }, ev(`const cd = ${S}.ws().getActiveRange().getCellData(); const st = typeof cd.s === 'string' ? (${S}.wb().save().styles || {})[cd.s] : cd.s; return !!st?.bl`), { keys: ['Control+z'], wait: 300 }, ev(`const cd = ${S}.ws().getActiveRange().getCellData(); const st = typeof cd.s === 'string' ? (${S}.wb().save().styles || {})[cd.s] : cd.s; return !!st?.bl`),
  errors,
];
const r = await runApp(w, steps);
 const f4 = r.js.find((x) => x?.[0] === 'f4')?.[1]; r.js.splice(r.js.findIndex((x) => x?.[0] === 'f4') - 1, 2); // and its setup step, which logs 1
const [typing, typed, escaped, tbl, tbl2, , date, , sum, bold, unbold, errs] = [...r.js.slice(0, 11), r.js.at(-1)]; // each ev step logs its result, the cell-select steps log 1
assert.deepEqual(typing, [true], JSON.stringify(r.js)); assert.deepEqual(typed, ['hi', 'A3', false], JSON.stringify(typed)); ok('a click on a cell then typing replaces its text, with no double click; Enter commits and moves down');
assert.equal(escaped, 'hi'); ok('F2 then Escape leaves the text as it was');
assert.deepEqual(tbl, [1, '{"startRow":0,"endRow":4,"startColumn":0,"endColumn":5}', true], JSON.stringify(tbl)); assert.equal(tbl2, 1); ok('Ctrl+T makes a table of the data block, saved with the file; a second one is refused');
assert.equal(date, 'number'); ok('Ctrl+; writes a date');
assert.equal(sum, '=SUM(F2:F5)'); ok('Alt+= sums the numbers above');
assert.equal(bold, true); assert.equal(unbold, false); ok("Univer's own Ctrl+B bolds the cell and Ctrl+Z undoes it");
assert.equal(f4, '=A2+$B$2'); ok('F4 while editing a formula makes the reference at the cursor absolute');
assert.deepEqual(errs, []); ok('no errors in the window');
console.log(`\n${n} sheets keyboard checks passed`);
