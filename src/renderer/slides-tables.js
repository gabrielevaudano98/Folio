// Folio — merged cells and cell fill in slide tables (#439). A table stays a GFM table inside a `::: box`:
//   | Region | 2025 | 2026 |        a cell that is only `<` joins the cell on its left (colspan),
//   |---|---|---|                   a cell that is only `^` joins the cell above (rowspan),
//   | **Total** | < | 12 |          and `{fill=#e8f0ff}` (or a palette name) at the end of a cell fills it.
// Anything else stays ordinary text, so another editor shows the table with a few odd cells and loses nothing.
import { colorCss } from './slides-span.js';

const FILL = /\s*\{fill=([^}\s]+)\}\s*$/;

export function tablesPlugin(md) {
  md.core.ruler.push('folio_table_cells', (state) => {
    const t = state.tokens; const drop = new Set();
    for (let i = 0; i < t.length; i++) {
      if (t[i].type !== 'table_open') continue;
      const grid = []; let j = i;
      for (; j < t.length && t[j].type !== 'table_close'; j++) {
        if (t[j].type === 'tr_open') grid.push([]);
        else if (/^t[dh]_open$/.test(t[j].type) && grid.length && t[j + 1]?.type === 'inline') grid.at(-1).push({ open: t[j], inline: t[j + 1], at: j, cols: 1, rows: 1 });
      }
      const own = grid.map(() => []); const marks = new Map(); // owner → its marker cells
      grid.forEach((row, r) => row.forEach((cell, c) => {
        const text = cell.inline.content.trim(); let owner = cell;
        if (text === '<' && c > 0) owner = own[r][c - 1];
        else if (text === '^' && r > 0 && own[r - 1][c]) owner = own[r - 1][c];
        own[r][c] = owner;
        if (owner !== cell) {
          (marks.get(owner) || marks.set(owner, []).get(owner)).push({ cell, r, c });
          if (text === '<') owner.cols = Math.max(owner.cols, c - owner.c + 1); else owner.rows = Math.max(owner.rows, r - owner.r + 1);
          return;
        }
        cell.r = r; cell.c = c;
        const m = cell.inline.content.match(FILL); const css = m && colorCss(m[1], true);
        if (css) {
          cell.inline.content = cell.inline.content.replace(FILL, ''); cell.inline.children = [];
          md.inline.parse(cell.inline.content, md, state.env, cell.inline.children);
          const old = cell.open.attrGet('style'); cell.open.attrSet('style', `${old ? old.replace(/;?$/, ';') : ''}background:${css}`);
        }
      }));
      // a span must be a whole rectangle of its own cell and markers: `| A | < |` over `| B | ^ |` is not one, so those markers stay text
      for (const [owner, list] of marks) {
        const ok = (() => { for (let r = owner.r; r < owner.r + owner.rows; r++) for (let c = owner.c; c < owner.c + owner.cols; c++) if (own[r]?.[c] !== owner) return false; return true; })();
        if (!ok) { owner.cols = 1; owner.rows = 1; continue; }
        for (const { cell } of list) { drop.add(cell.at); drop.add(cell.at + 1); drop.add(cell.at + 2); }
      }
      for (const row of grid) for (const cell of row) {
        if (cell.cols > 1) cell.open.attrSet('colspan', String(cell.cols));
        if (cell.rows > 1) cell.open.attrSet('rowspan', String(cell.rows));
      }
      i = j;
    }
    if (drop.size) state.tokens = t.filter((_, k) => !drop.has(k));
  });
}
