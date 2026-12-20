// Folio Sheets — streaming .xlsx export for very large workbooks (issue #487). The in-memory writer (io.js) builds the
// whole workbook object before zipping it, which does not hold past ~200k rows. This one appends row by row to a file
// through xlsx-kit's write-only workbook, so the memory it needs is one row and the zip's buffer, not the workbook.
// It writes values, formulas, styles, number formats, column widths and sheet names; what a write-only sheet cannot
// hold (merges, validation, conditional formatting, notes, freeze panes, filters, charts, links, names) is reported in
// `dropped`. The window offers it only on very large workbooks (commands.js), and always says what was left out.
import { createWriteOnlyWorkbook } from 'xlsx-kit/streaming';
import { toFile } from 'xlsx-kit/node';
import fs from 'node:fs/promises';
import { toUniver } from '../core/convert.js';
import { readDoc, sheetsOf } from '../core/sheetmd.js';
import { DYN } from './values.js';
import { toExcelFormula } from './xlsx-formula.js';
import { styleToXlsx } from './io.js';


const PX_PER_CHAR = 7;
const CHUNK = 5000;

/** the largest used row of any sheet of a workbook (cheap: reads only the row keys) */
export function rowCount(text) {
  const { data } = toUniver(text);
  let n = 0;
  for (const id of data.sheetOrder) for (const r in data.sheets[id].cellData || {}) if (+r + 1 > n) n = +r + 1;
  return n;
}

/**
 * sheet-md text → .xlsx file at `outPath`.
 * onProgress({ rows, total }) every CHUNK rows; `cancelled()` is checked at the same points; a cancelled or failed
 * export leaves no partial file.
 */
const RESOURCE_LABEL = { SHEET_DATA_VALIDATION_PLUGIN: 'data validation', SHEET_CONDITIONAL_FORMATTING_PLUGIN: 'conditional formatting', SHEET_NOTE_PLUGIN: 'notes', SHEET_FILTER_PLUGIN: 'filters', SHEET_HYPER_LINK_PLUGIN: 'links', SHEET_DEFINED_NAME_PLUGIN: 'defined names' };
const hasData = (v) => v != null && (Array.isArray(v) ? v.length > 0 : typeof v === 'object' ? Object.values(v).some(hasData) : true);

/** what a sheet-md workbook holds that a write-only .xlsx cannot, by name */
export function droppedBy(text, data = toUniver(text).data) {
  const out = new Set();
  for (const r of data.resources || []) { let v = null; try { v = JSON.parse(r.data); } catch { /* not ours */ } if (RESOURCE_LABEL[r.name] && hasData(v)) out.add(RESOURCE_LABEL[r.name]); }
  for (const id of data.sheetOrder) {
    const u = data.sheets[id];
    if (u.mergeData?.length) out.add('merged cells');
    if (u.freeze?.xSplit > 0 || u.freeze?.ySplit > 0) out.add('frozen panes');
    if (u.tabColor) out.add('tab colours');
    if ((u.zoomRatio && u.zoomRatio !== 1) || u.showGridlines === 0) out.add('zoom and gridlines');
    if (Object.values(u.rowData || {}).some((o) => o?.h || o?.hd) || Object.values(u.columnData || {}).some((o) => o?.hd))
      out.add('hidden or resized rows and columns');
    if (u.hidden) out.add('hidden sheets');
  }
  for (const b of sheetsOf(readDoc(text))) if (b.meta?.charts?.length) out.add('charts');
  return [...out];
}

export async function exportXlsxStream(text, outPath, { onProgress = () => {}, cancelled = () => false } = {}) {
  const { data } = toUniver(text);
  const dropped = new Set(droppedBy(text, data));
  let total = 0; for (const id of data.sheetOrder) { let m = 0; for (const r in data.sheets[id].cellData || {}) if (+r + 1 > m) m = +r + 1; total += m; }
  const sink = toFile(outPath);
  const wb = await createWriteOnlyWorkbook(sink);
  let done = 0;
  try {
    for (const id of data.sheetOrder) {
      const u = data.sheets[id];
      const ws = await wb.addWorksheet(u.name);
      const styleOf = (s) => (typeof s === 'string' ? data.styles?.[s] : s) || null;
      const colSt = {}; for (const [c, o] of Object.entries(u.columnData || {})) { if (o?.s) colSt[c] = styleOf(o.s); if (o?.w) ws.setColumnWidth(Number(c) + 1, Math.max(1, Math.round((o.w - 5) / PX_PER_CHAR * 100) / 100)); }
      const cd = u.cellData || {};
      let maxR = -1; for (const r in cd) if (+r > maxR) maxR = +r;
      const made = new Map(); // style key → write-only style
      const styled = (st) => {
        const k = JSON.stringify(st);
        if (!made.has(k)) {
          const m = styleToXlsx(st);
          made.set(k, {
            ...(m.font ? { font: m.font } : {}),
            ...(m.fill ? { fill: m.fill } : {}),
            ...(m.border ? { border: m.border } : {}),
            ...(m.align ? { alignment: m.align } : {}),
            ...(m.numfmt ? { numberFormat: m.numfmt } : {}),
          });
        }
        return made.get(k);
      };
      const styledCols = Object.keys(colSt).map(Number);
      for (let r = 0; r <= maxR; r++) {
        const row = cd[r]; const out = [];
        if (row || styledCols.length) {
          let maxC = -1; for (const c in row || {}) if (+c > maxC) maxC = +c; for (const c of styledCols) if (c > maxC) maxC = c;
          for (let c = 0; c <= maxC; c++) {
            const cell = row?.[c]; const col = colSt[c];
            let v = null;
            if (cell?.f && DYN.test(cell.f)) dropped.add('dynamic array results (only the first value is written)');
            if (cell?.f) v = { kind: 'formula', formula: toExcelFormula(cell.f), t: 'normal' };
            else if (cell?.v != null) v = cell.t === 3 ? !!Number(cell.v) : cell.t === 2 ? Number(cell.v) : String(cell.v);
            const st = col || cell?.s ? { ...(col || {}), ...(styleOf(cell?.s) || {}) } : null;
            out.push(st && Object.keys(st).length && (v != null || cell) ? { value: v, style: styled(st) } : v);
          }
        }
        await ws.appendRow(out);
        done++;
        if (done % CHUNK === 0) {
          if (cancelled()) throw Object.assign(new Error('Export cancelled.'), { cancelled: true });
          onProgress({ rows: done, total });
          await new Promise((r) => setImmediate(r)); // let the engine hear a cancel message
        }
      }
      await ws.close();
    }
    await wb.finalize();
    onProgress({ rows: total, total });
  } catch (e) {
    try { wb.abort(e); } catch { /* already closed */ }
    await fs.rm(outPath, { force: true });
    throw e;
  }
  return { dropped: [...dropped] };
}
