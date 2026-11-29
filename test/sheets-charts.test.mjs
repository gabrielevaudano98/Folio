// Folio Sheets — the chart keys of docs/FORMATS.md (Charts) reach the grid's ECharts option: donut, combo (lines,
// secondary), value labels and the three axis titles. The file format is shared with pages and slides (renderer/chart.js).
import assert from 'node:assert/strict';
import { chartOption } from '../src/sheets/ui/charts.js';

const values = [['Month', 'Revenue', 'Cost', 'Margin'], ['Jan', 10, 6, 40], ['Feb', 12, 7, 42], ['Mar', 9, 8, 11]];
let n = 0; const ok = (m) => { n++; console.log('  ✓ ' + m); };
console.log('sheet charts');

const donut = chartOption(values, { type: 'donut', labels: true });
assert.equal(donut.series[0].type, 'pie'); assert.deepEqual(donut.series[0].radius, ['38%', '68%']); assert.equal(donut.series[0].label.formatter, '{b}: {c}');
assert.equal(chartOption(values, { type: 'doughnut' }).series[0].radius[0], '38%'); assert.equal(chartOption(values, { type: 'donut' }).series[0].label.formatter, '{b}: {d}%');
ok('a donut is a ring; value labels replace percentages; the old spelling "doughnut" still reads');

const combo = chartOption(values, { type: 'combo', lines: 'Margin', secondary: true, y2title: 'Margin (%)', ytitle: 'Euro', xtitle: 'Month' });
assert.deepEqual(combo.series.map((s) => s.type), ['bar', 'bar', 'line']);
assert.deepEqual(combo.series.map((s) => s.yAxisIndex), [0, 0, 1]); assert.equal(combo.yAxis.length, 2);
assert.equal(combo.yAxis[1].name, 'Margin (%)'); assert.equal(combo.yAxis[0].name, 'Euro'); assert.equal(combo.xAxis.name, 'Month');
ok('a combo draws the named series as lines on a second axis, with the three axis titles');

const dflt = chartOption(values, { type: 'combo' });
assert.deepEqual(dflt.series.map((s) => s.type), ['bar', 'bar', 'line']); assert.ok(!Array.isArray(dflt.yAxis));
assert.deepEqual(chartOption(values, { type: 'combo', lines: 'Nothing' }).series.map((s) => s.type), ['bar', 'bar', 'line']);
ok('without lines the last series is the line, without secondary there is one value axis, an unknown name falls back');

const stacked = chartOption(values, { type: 'combo', stacked: true, lines: 'Cost' });
assert.deepEqual(stacked.series.map((s) => s.stack), ['all', undefined, 'all']);
ok('in a combo only the bar series stack');

const bar = chartOption(values, { type: 'bar', xtitle: 'Values', ytitle: 'Months' });
assert.equal(bar.xAxis.type, 'value'); assert.equal(bar.xAxis.name, 'Values'); assert.equal(bar.yAxis.name, 'Months');
ok('on a bar chart xtitle names the horizontal (value) axis');

const labels = chartOption(values, { type: 'column', labels: true }), plain = chartOption(values, { type: 'column' });
assert.equal(labels.series[0].label.show, true); assert.equal(plain.series[0].label, undefined); assert.equal(chartOption(values, { type: 'pie' }).xAxis, undefined);
ok('labels only when asked; a pie has no axes');
console.log(`\n${n} checks passed`);
