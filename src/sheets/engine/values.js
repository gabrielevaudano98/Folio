// Folio Sheets — computed values of a workbook on a headless Univer (export to .xlsx, scripts). Also finds the cells a
// dynamic array (FILTER, SORT, UNIQUE …) fills, which Excel needs as a range.
import { toUniver } from '../core/convert.js';

/** computed values of every sheet, by sheet name, as { r: { c: value } } (formulas only) */
export async function computedValues(h, text) {
  const { data } = toUniver(text);
  const wb = await h.open(data);
  try {
    const out = {}, spills = {};
    for (const id of data.sheetOrder) {
      const name = data.sheets[id].name; const cells = data.sheets[id].cellData || {};
      const rows = Object.keys(cells).map(Number); if (!rows.length) continue;
      let maxR = 0, maxC = 0; for (const r of rows) { if (r > maxR) maxR = r; for (const c in cells[r]) if (+c > maxC) maxC = +c; } // loops: spreads overflow past ~120k rows
      const vals = wb.fwb.getSheetByName(name).getRange(0, 0, maxR + 1, maxC + 1).getRawValues();
      out[name] = {};
      const DYN = /\b(FILTER|SORT|SORTBY|UNIQUE|SEQUENCE|RANDARRAY|TRANSPOSE|VSTACK|HSTACK|TOCOL|TOROW|TEXTSPLIT|CHOOSECOLS|CHOOSEROWS|TAKE|DROP|EXPAND|WRAPROWS|WRAPCOLS|MAP|BYROW|BYCOL|SCAN|MAKEARRAY)\s*\(/i;
      for (const r of rows) for (const c of Object.keys(cells[r])) {
        const cell = cells[r][c]; if (!cell?.f) continue;
        let v = vals[r]?.[c] ?? null;
        if (DYN.test(cell.f)) {
          // a dynamic array fills the empty cells below and to the right of it: Excel needs that range to show them all
          const sh = data.sheets[id], blk = wb.fwb.getSheetByName(name).getRange(+r, +c, Math.max(1, Math.min(2000, (sh.rowCount || 1000) - +r)), Math.max(1, Math.min(64, (sh.columnCount || 26) - +c))).getValues();
          let h = 1, w = 1; const empty = (dr, dc) => !cells[+r + dr]?.[+c + dc] && blk[dr]?.[dc] != null && blk[dr][dc] !== '';
          while (empty(h, 0)) h++;
          while (empty(0, w)) w++;
          if (h * w > 1) ((spills[name] ||= {})[r] ||= {})[c] = [h, w];
        }
        (out[name][r] ||= {})[c] = v;
      }
    }
    return { out, data, spills };
  } finally { h.close(wb); }
}
