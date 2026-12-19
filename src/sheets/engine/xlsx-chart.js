// Folio Sheets — charts in .xlsx (issue #486). A Folio chart is a spec in the sheet's meta (`charts`: type, range, by,
// title, stacked, xtitle, ytitle, labels, at); Excel keeps a chart as DrawingML with one reference per series. This
// module turns one into the other, both ways, through xlsx-kit's chart model (no new dependency).
//   Written: column, bar, line, area, pie, donut, scatter, radar (title, legend, axis titles, stacked, value labels).
//   Not written: funnel and combo charts (a Folio combo mixes bars and lines on two axes; xlsx-kit holds one chart
//   kind per plot area), 3-D, styling. They stay in Folio's file; `skipped` says which.
import * as C from 'xlsx-kit/chart';
import * as D from 'xlsx-kit/drawing';
import { toRange, colName } from '../core/a1.js';

const EMU = 9525; // one pixel
const KIND_OF = { column: 'col', bar: 'bar', line: 'line', area: 'area', pie: 'pie', donut: 'doughnut', doughnut: 'doughnut', scatter: 'scatter', radar: 'radar' };
const quote = (name) => (/^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) ? name : `'${String(name).replace(/'/g, "''")}'`);
const abs = (r, c) => `$${colName(c)}$${r + 1}`;
const absRange = (sheet, r0, c0, r1, c1) => `${quote(sheet)}!${abs(r0, c0)}${r0 === r1 && c0 === c1 ? '' : ':' + abs(r1, c1)}`;

/** the two corners of a chart's data, `A1:C5` → [r0, c0, r1, c1] */
function corners(range) {
  let g = null; try { g = toRange(String(range || '').replace(/^.*!/, '')); } catch { /* text that is not a range ("nope") */ }
  return g ? [g.startRow, g.startColumn, g.endRow, g.endColumn] : null;
}

/** series references for a spec: first row holds the names, first column the categories (the same rule as the grid chart) */
function seriesRefs(sheet, [r0, c0, r1, c1], by) {
  const out = [];
  if (by === 'rows') {
    const cats = absRange(sheet, r0, c0 + 1, r0, c1);
    for (let r = r0 + 1; r <= r1; r++) out.push({ name: absRange(sheet, r, c0, r, c0), cat: cats, val: absRange(sheet, r, c0 + 1, r, c1) });
  } else {
    const cats = absRange(sheet, r0 + 1, c0, r1, c0);
    for (let c = c0 + 1; c <= c1; c++) out.push({ name: absRange(sheet, r0, c, r0, c), cat: cats, val: absRange(sheet, r0 + 1, c, r1, c) });
  }
  return out;
}

/** a Folio chart spec → xlsx-kit ChartSpace, or null when Excel's model cannot hold it */
export function chartToXlsx(spec, sheetName) {
  const kind = KIND_OF[spec?.type || 'column'];
  const box = corners(spec?.range);
  if (!kind || !box) return null;
  const sheet = spec.sheet || sheetName;
  const refs = seriesRefs(sheet, box, spec.by === 'rows' ? 'rows' : 'columns');
  if (!refs.length) return null;
  const labels = spec.labels === true || spec.labels === 'true';
  const dLbls = labels ? { showVal: true, showLegendKey: false, showCatName: false, showSerName: false, showPercent: false } : undefined;
  const bar = (s, i) => ({ ...C.makeBarSeries({ idx: i, val: { ref: s.val }, cat: { ref: s.cat }, tx: { kind: 'ref', ref: s.name } }), ...(dLbls ? { dLbls } : {}) });
  const axIds = [111111111, 222222222];
  const stacked = spec.stacked === true || spec.stacked === 'true';
  let chart;
  if (kind === 'col' || kind === 'bar') chart = C.makeBarChart({ barDir: kind, grouping: stacked ? 'stacked' : 'clustered', series: refs.map(bar), axIds });
  else if (kind === 'line') chart = C.makeLineChart({ grouping: 'standard', series: refs.map(bar), axIds });
  else if (kind === 'area') chart = C.makeAreaChart({ grouping: stacked ? 'stacked' : 'standard', series: refs.map(bar), axIds });
  else if (kind === 'pie') chart = C.makePieChart({ series: refs.slice(0, 1).map(bar), varyColors: true });
  else if (kind === 'doughnut') chart = C.makeDoughnutChart({ series: refs.slice(0, 1).map(bar), varyColors: true, holeSize: 55 });
  else if (kind === 'radar') chart = C.makeRadarChart({ radarStyle: 'marker', series: refs.map(bar), axIds });
  else { // scatter: as Folio draws it, the first value column is x and every later one is y (the first column only labels rows)
    const xs = refs[0];
    const ys = refs.slice(1);
    chart = C.makeScatterChart({ scatterStyle: 'lineMarker', axIds, series: (ys.length ? ys : [xs]).map((s, i) => ({ ...C.makeScatterSeries({ idx: i, tx: { kind: 'ref', ref: s.name }, xVal: { ref: xs.val }, yVal: { ref: s.val } }), ...(dLbls ? { dLbls } : {}) })) });
  }
  const round = kind === 'pie' || kind === 'doughnut';
  const title = (t) => (String(t || '').trim() ? { text: String(t).trim() } : undefined);
  const horizontal = kind === 'bar';
  const plotArea = { chart };
  if (!round) {
    // on a bar chart the horizontal axis holds the values, as in Folio's own chart
    const catTitle = title(horizontal ? spec.ytitle : spec.xtitle), valTitle = title(horizontal ? spec.xtitle : spec.ytitle);
    if (kind === 'scatter') {
      plotArea.catAx = { axId: axIds[0], crossAx: axIds[1], position: 'b', ...(catTitle ? { title: catTitle } : {}) };
      plotArea.valAx = { axId: axIds[1], crossAx: axIds[0], position: 'l', majorGridlines: true, ...(valTitle ? { title: valTitle } : {}) };
    } else {
      plotArea.catAx = { axId: axIds[0], crossAx: axIds[1], position: horizontal ? 'l' : 'b', ...(catTitle ? { title: catTitle } : {}) };
      plotArea.valAx = { axId: axIds[1], crossAx: axIds[0], position: horizontal ? 'b' : 'l', majorGridlines: true, ...(valTitle ? { title: valTitle } : {}) };
    }
  }
  return C.makeChartSpace({ plotArea, ...(title(spec.title) ? { title: spec.title } : {}), legend: { position: 'r' } });
}

/** where a chart sits: Folio's `at` is pixels from the sheet's top-left corner */
export function anchorFor(spec) {
  const at = spec.at || { x: 420, y: 40, w: 480, h: 300 };
  return { kind: 'absolute', pos: { x: Math.round(at.x * EMU), y: Math.round(at.y * EMU) }, ext: { cx: Math.round(at.w * EMU), cy: Math.round(at.h * EMU) } };
}

/** write a sheet's charts into the worksheet; returns the types that could not be written */
export function writeCharts(ws, sheetName, specs) {
  const skipped = [];
  const items = [];
  for (const spec of specs || []) {
    const space = chartToXlsx(spec, sheetName);
    if (!space) { skipped.push(spec?.type || 'column'); continue; }
    items.push(D.makeChartDrawingItem(anchorFor(spec), { space }));
  }
  // the charts Folio imported are replaced by its list, even when it is empty (a chart deleted in Folio leaves the file); the others stay
  const keep = (ws.drawing?.items || []).filter((i) => !ownsChart(i));
  if (keep.length || items.length) ws.drawing = D.makeDrawing([...keep, ...items]);
  else if (ws.drawing) ws.drawing = undefined;
  return skipped;
}

/* ---------- import ---------- */
const stripRef = (ref) => {
  const m = /^(?:'((?:[^']|'')+)'|([^!']+))!(.+)$/.exec(String(ref || ''));
  return m ? { sheet: (m[1] ?? m[2]).replace(/''/g, "'"), range: m[3].replace(/\$/g, '') } : null;
};
const kindOf = (chart) => {
  switch (chart.kind) {
    case 'bar': return chart.barDir === 'bar' ? 'bar' : 'column';
    case 'doughnut': return 'donut';
    case 'line': case 'area': case 'pie': case 'scatter': case 'radar': return chart.kind;
    default: return null; // bubble, stock, surface, 3-D …: Folio has no such chart
  }
};

const byRowsOf = (spec) => spec.by === 'rows';
const toRangeSafe = (r) => { try { return r ? toRange(r) : null; } catch { return null; } }; // a name or table reference is not an A1 range

/** the charts of a worksheet as Folio specs; `px(col, row)` gives a cell's pixel position (anchors in cells) */
export function readCharts(ws, sheetName, px) {
  return (ws.drawing?.items || []).map((item) => specOfItem(item, sheetName, px)).filter(Boolean);
}
/** true for a chart Folio imports and so owns: export replaces these and keeps every other chart of the source file */
export const ownsChart = (item) => !!specOfItem(item, '', () => ({ x: 0, y: 0 }));
function specOfItem(item, sheetName, px) {
  {
    if (item.content.kind !== 'chart') return null;
    const space = item.content.chart.space; if (!space) return null;
    const chart = space.plotArea?.chart; const type = chart && kindOf(chart); if (!type) return null;
    const series = chart.series || [];
    const first = series[0]; if (!first) return null;
    const val = (s) => s.val?.ref || s.yVal?.ref;
    const v0 = stripRef(type === 'scatter' ? first.xVal?.ref || val(first) : val(first)); // scatter: the range starts at the x column
    const g0 = v0 && toRangeSafe(v0.range), gl = toRangeSafe(stripRef(val(series[series.length - 1]))?.range);
    if (!g0 || !gl) return null; // series from a defined name or a table: left in the original file, not drawn by Folio
    const spec = { type };
    let r0 = Math.max(0, g0.startRow - 1), k0 = Math.max(0, g0.startColumn - 1), r1 = g0.endRow, k1 = gl.endColumn;
    if (type === 'scatter' ? g0.startRow === g0.endRow && g0.startColumn !== g0.endColumn : series.length > 1 ? gl.startRow !== g0.startRow : g0.startRow === g0.endRow && g0.startColumn !== g0.endColumn) { spec.by = 'rows'; r1 = gl.endRow; k1 = g0.endColumn; }
    spec.range = `${colName(k0)}${r0 + 1}:${colName(k1)}${r1 + 1}`;
    if (v0.sheet !== sheetName) spec.sheet = v0.sheet;
    // only a chart that Folio would write back as the same series is Folio's: a gap or a reordered series stays in the file untouched
    const dataCols = byRowsOf(spec) ? corners(spec.range)[2] - corners(spec.range)[0] : corners(spec.range)[3] - corners(spec.range)[1];
    const expected = type === 'pie' || type === 'donut' ? 1 : type === 'scatter' ? Math.max(1, dataCols - 1) : dataCols;
    if (series.length !== expected) return null; // checked before the references are built: a far-off row would build a huge list
    const want = seriesRefs(v0.sheet, corners(spec.range), byRowsOf(spec) ? 'rows' : 'columns');
    const same = (a, b) => { const x = stripRef(a), y = stripRef(b); return !!x && !!y && x.sheet === y.sheet && x.range === y.range; };
    const ys = type === 'scatter' ? (want.length > 1 ? want.slice(1) : want) : want;
    if (series.some((x, i) => !same(val(x), ys[i]?.val) || (type !== 'scatter' && x.cat?.ref && !same(x.cat.ref, want[0].cat)) || (type === 'scatter' && !same(x.xVal?.ref, want[0].val)))) return null;
    const title = space.title?.text ?? space.title?.tx?.paragraphs?.[0]?.runs?.map?.((x) => x.text).join('');
    if (title) spec.title = String(title);
    const horizontal = chart.kind === 'bar' && chart.barDir === 'bar';
    const catT = space.plotArea.catAx?.title?.text, valT = space.plotArea.valAx?.title?.text;
    // xlsx-kit reads only the first value axis of a scatter chart (its horizontal one): the vertical title stays in the file
    if (type === 'scatter') { if (valT) spec.xtitle = String(valT); }
    else if (catT) spec[horizontal ? 'ytitle' : 'xtitle'] = String(catT);
    if (type !== 'scatter' && valT) spec[horizontal ? 'xtitle' : 'ytitle'] = String(valT);
    if (chart.grouping === 'stacked' || chart.grouping === 'percentStacked') spec.stacked = true;
    if (first.dLbls?.showVal) spec.labels = true;
    const a = item.anchor;
    let at = null;
    if (a.kind === 'absolute') at = { x: a.pos.x / EMU, y: a.pos.y / EMU, w: a.ext.cx / EMU, h: a.ext.cy / EMU };
    else if (a.kind === 'oneCell') {
      const p = px(a.from.col, a.from.row);
      at = { x: p.x + a.from.colOff / EMU, y: p.y + a.from.rowOff / EMU, w: a.ext.cx / EMU, h: a.ext.cy / EMU };
    } else if (a.kind === 'twoCell') {
      const p = px(a.from.col, a.from.row),
        q = px(a.to.col, a.to.row);
      at = {
        x: p.x + a.from.colOff / EMU,
        y: p.y + a.from.rowOff / EMU,
        w: Math.max(1, q.x + a.to.colOff / EMU - p.x - a.from.colOff / EMU),
        h: Math.max(1, q.y + a.to.rowOff / EMU - p.y - a.from.rowOff / EMU),
      };
    }
    if (at) spec.at = { x: Math.round(at.x), y: Math.round(at.y), w: Math.round(at.w), h: Math.round(at.h) };
    return spec;
  }
}
