// Folio Sheets — computed values of a workbook on a headless Univer (export to .xlsx, scripts). Also finds the cells a
// dynamic array (FILTER, SORT, UNIQUE …) fills, which Excel needs as a range.
import { toUniver } from '../core/convert.js';

/** formulas that fill cells around them (dynamic arrays) */
export const DYN = /\b(FILTER|SORT|SORTBY|UNIQUE|SEQUENCE|RANDARRAY|TRANSPOSE|VSTACK|HSTACK|TOCOL|TOROW|TEXTSPLIT|CHOOSECOLS|CHOOSEROWS|TAKE|DROP|EXPAND|WRAPROWS|WRAPCOLS|MAP|BYROW|BYCOL|SCAN|MAKEARRAY)\s*\(/i;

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
      for (const r of rows) for (const c of Object.keys(cells[r])) {
        const cell = cells[r][c]; if (!cell?.f) continue;
        let v = vals[r]?.[c] ?? null;
        if (DYN.test(cell.f)) {
          // a dynamic array fills the empty cells below and to the right of it: Excel needs that range to show them all
          // the cells the array fills: empty in the file (a style alone does not count), with a result in the engine; read as far as the sheet goes
          // one column and one row are read, not the rectangle: a tall sheet costs the same as a short one
          const sh = data.sheets[id], nr = Math.max(1, (sh.rowCount || 1000) - +r), nc = Math.max(1, (sh.columnCount || 26) - +c);
          const sheet = wb.fwb.getSheetByName(name);
          // the array ends where the next cell of the file starts: read no further than that
          let nrCut = 1; while (nrCut < nr && !(cells[+r + nrCut]?.[+c] && (cells[+r + nrCut][+c].v != null || cells[+r + nrCut][+c].f))) nrCut++;
          let ncCut = 1; while (ncCut < nc && !(cells[+r]?.[+c + ncCut] && (cells[+r][+c + ncCut].v != null || cells[+r][+c + ncCut].f))) ncCut++;
          const down = sheet.getRange(+r, +c, nrCut, 1).getValues(), right = sheet.getRange(+r, +c, 1, ncCut).getValues()[0];
          const own = (dr, dc) => { const x = cells[+r + dr]?.[+c + dc]; return x && (x.v != null || x.f); };
          const filled = (x) => x != null && x !== '';
          let h = 1, w = 1;
          for (let dr = 1; dr < nr && !own(dr, 0); dr++) if (filled(down[dr]?.[0])) h = dr + 1;
          for (let dc = 1; dc < nc && !own(0, dc); dc++) if (filled(right[dc])) w = dc + 1;
          if (h * w > 1) ((spills[name] ||= {})[r] ||= {})[c] = [h, w];
        }
        (out[name][r] ||= {})[c] = v;
      }
    }
    return { out, data, spills };
  } finally { h.close(wb); }
}
