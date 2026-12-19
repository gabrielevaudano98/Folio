// Chart editing in the interface: the page chart bar (type, value labels) rewrites one line of the block; the sheet
// chart panel sets donut, combo, secondary axis, axis titles and labels in the sheet's comment. Files checked on disk.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import electron from 'electron';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-charts-ui-'));
const ws = path.join(tmp, 'ws'), ud = path.join(tmp, 'ud');
fs.mkdirSync(ws, { recursive: true }); fs.mkdirSync(ud);
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ workspace: ws, openTabs: [], mcpPort: 47671 }));
const PAGE = '# Sales\n\nBefore the chart.\n\n~~~~ chart\ntype:  column\ntitle: Sales\ndata:\n| Month | Sales |\n| --- | --- |\n| Jan | 10 |\n| Feb | 14 |\n~~~~~\n\n\nAfter the chart.\n'; // an unusual fence and spacing: only the edited spec line may change
fs.writeFileSync(path.join(ws, 'a.md'), PAGE);
const SHEET = fs.readFileSync(new URL('./fixture/Budget.sheet.md', import.meta.url), 'utf8');
fs.writeFileSync(path.join(ws, 'Budget.sheet.md'), SHEET);

// A JavaScript string literal safe to splice into page code: JSON plus escapes for characters JSON leaves raw.
const lit = (v) => JSON.stringify(String(v)).replace(/[<>/\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const PROPS = new Set(['value', 'checked']);
const read = (f) => `folio.read(${lit(f)})`;
const fire = (sel, prop, value, ev = 'change') => {
  if (!PROPS.has(prop)) throw new Error(`unexpected property ${prop}`);
  const v = typeof value === 'boolean' ? String(value) : lit(value);
  return `(() => { const el = document.querySelector(${lit(sel)}); el[${lit(prop)}] = ${v}; el.dispatchEvent(new Event(${lit(ev)}, { bubbles: true })); return true; })()`;
};
const steps = [
  { size: [1500, 950], wait: 1200 },
  { js: "document.querySelector('[data-file=\"a.md\"]').click()", wait: 900 },
  { js: "document.querySelector('#view-switch [data-view=\"edit\"]').click()", wait: 1400 },
  // page: the bar offers the eight types and value labels
  { js: "[...document.querySelectorAll('.rich-chart-type option')].map((o) => o.value).join(',')", log: true, wait: 100 },
  { js: fire('.rich-chart-type', 'value', 'donut'), wait: 1600 },
  { js: read('a.md'), log: true, wait: 100 },
  { js: "document.querySelector('.rich-code-tool[data-tool=labels]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); true", wait: 1600 },
  { js: read('a.md'), log: true, wait: 100 },
  { js: "[!!document.querySelector('.rich-code-preview svg.chart .ch-total'), document.querySelectorAll('.rich-code-preview svg.chart .ch-slice').length, document.querySelector('.rich-code-tool[data-tool=labels]').getAttribute('aria-pressed')]", log: true, wait: 100 },
  // sheet (Folio Sheets on Univer): the chart's spec takes combo, secondary axis, titles and value labels; the panel shows the fields
  { js: "document.querySelector('[data-file=\"Budget.sheet.md\"]').click()", wait: 2500 },
  // #502: a chart that was never moved is drawn to the right of the data, not over it
  { js: `(() => { const s = document.querySelector('.surface-sheet:not([hidden])').__surface; const k = s.charts.list()[0], ws = s.ws(); let right = 0; for (let c = 0; c <= ws.getLastColumn(); c++) right += ws.getColumnWidth(c) ?? 104; const h = s.charts.homeOf(k); return [!!h, h && h.x >= right]; })()`, log: true, wait: 100 },
  { js: `(() => { const s = document.querySelector('.surface-sheet:not([hidden])').__surface; const k = s.charts.list()[0]; s.charts.update(k, { type: 'combo', lines: 'Q3, Q4', secondary: true, y2title: 'Share', xtitle: 'Item', labels: true }); s.panels.open('chart', { key: k }); return k; })()`, log: true, wait: 1800 },
  { js: "[...document.querySelectorAll('.xs-field label, .xs-check, .xs-panel label')].map((l) => l.textContent.trim()).join('|')", log: true, wait: 100 },
  { js: `(() => { const s = document.querySelector('.surface-sheet:not([hidden])').__surface; s.save(true); return 1; })()`, wait: 800 },
  { js: read('Budget.sheet.md'), log: true, wait: 100 },
  { js: `(() => { const s = document.querySelector('.surface-sheet:not([hidden])').__surface; const k = s.charts.list()[0]; s.charts.update(k, { type: 'donut' }); s.panels.open('chart', { key: k }); return 1; })()`, wait: 1500 },
  { js: "[...document.querySelectorAll('.xs-field label')].some((l) => l.textContent.trim() === 'Horizontal axis title')", log: true, wait: 100 },
  { js: `(() => { document.querySelector('.surface-sheet:not([hidden])').__surface.save(true); return 1; })()`, wait: 800 },
  { js: read('Budget.sheet.md'), log: true, wait: 600 },
  // #526: a chart over the data is flagged, and "Move right of data" clears it
  { js: `(async () => { const s = document.querySelector('.surface-sheet:not([hidden])').__surface; const k = s.charts.list()[0]; const out = []; const spec = s.charts.specOf(k); spec.at = { x: 0, y: 40, w: 300, h: 200 }; s.charts.redraw(k); await new Promise((r) => setTimeout(r, 600)); out.push(s.charts.coversData(k), !!document.querySelector('.xs-chart-covers')); s.charts.moveRight(k); await new Promise((r) => setTimeout(r, 900)); out.push(s.charts.coversData(k), !!document.querySelector('.xs-chart-covers')); return out; })()`, log: true, wait: 1800 },
  { js: 'window.__folioErrors||[]', log: true, wait: 100 },
];

const stepsFile = path.join(tmp, 'steps.json'); fs.writeFileSync(stepsFile, JSON.stringify(steps));
const { log, js } = await new Promise((resolve) => {
  const child = spawn(electron, ['.', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { env: { ...process.env, FOLIO_USER_DATA: ud, FOLIO_SHOT: stepsFile }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (out += d));
  const timer = setTimeout(() => child.kill(), 120000);
  child.on('exit', () => { clearTimeout(timer); resolve({ log: out, js: out.split('\n').filter((l) => l.startsWith('js ')).map((l) => JSON.parse(l.slice(3))) }); });
});
console.log('\ncharts (interface)');
assert.deepEqual(js.at(-1), [], log.slice(-2000));
assert.equal(js[0], 'column,bar,line,area,pie,donut,combo,scatter', log.slice(-2000));
assert.equal(js[1], PAGE.replace('type:  column', 'type:  donut'));
console.log('  ✓ page: changing the type rewrites only the type line (the author\'s spacing kept)');
assert.equal(js[2], PAGE.replace('type:  column', 'type:  donut').replace('title: Sales\n', 'title: Sales\nlabels: true\n'));
assert.deepEqual(js[3], [true, 2, 'true']);
console.log('  ✓ page: Value labels adds one line before the data; the donut draws its slices and total');
assert.deepEqual(js[4], [true, true], 'a chart nobody moved is drawn right of the data (#502)');
const labelsText = js[6], sheet = js[7];
const chartsOf = (t) => JSON.parse(t.split('\n').find((l) => l.includes('"charts"')).replace(/^<!-- sheet: /, '').replace(/ -->$/, '')).charts;
assert.deepEqual(chartsOf(sheet), [{ type: 'combo', title: 'Costs by quarter', range: 'A1:G5', stacked: true, lines: 'Q3, Q4', secondary: true, y2title: 'Share', xtitle: 'Item', labels: true }]);
for (const t of ['Lines', 'Lines on a second axis', 'Value labels', 'Horizontal axis title', 'Vertical axis title', 'Second axis title']) assert.ok(labelsText.includes(t), `the chart panel offers "${t}"`);
assert.equal(sheet.slice(sheet.indexOf('## Rates')), SHEET.slice(SHEET.indexOf('## Rates')), 'the other sheet is untouched');
console.log('  ✓ sheet: a combo with two line series on a secondary axis, axis titles and value labels is saved with the chart; the panel offers its fields');
assert.equal(js[8], false);
assert.equal(chartsOf(js[9])[0].type, 'donut', 'the donut is saved');
console.log('  ✓ sheet: a donut hides the axis fields');
assert.deepEqual(js.at(-2), [true, true, false, false], 'a chart over the data is detected and Move right clears it (#526)');
console.log('  ✓ sheet: a chart covering data is detected; Move right of data puts it clear');
fs.rmSync(tmp, { recursive: true, force: true });
