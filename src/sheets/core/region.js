// Excel's "current region": the block of non-empty cells around a cell, grown in every direction (touching diagonally counts).
// Pure: `values` is a 2D array starting at row 0, column 0; returns { startRow, endRow, startColumn, endColumn } (the cell alone when it is empty).
const filled = (v) => v !== null && v !== undefined && v !== '';
export function currentRegion(values, row, col) {
  let r0 = row, r1 = row, c0 = col, c1 = col;
  const rows = values.length, cols = values.reduce((n, r) => Math.max(n, r.length), 0);
  const any = (ra, rb, ca, cb) => { for (let r = Math.max(0, ra); r <= Math.min(rows - 1, rb); r++) for (let c = Math.max(0, ca); c <= Math.min(cols - 1, cb); c++) if (filled(values[r]?.[c])) return true; return false; };
  if (!any(row, row, col, col)) return { startRow: row, endRow: row, startColumn: col, endColumn: col };
  for (let grown = true; grown;) {
    grown = false;
    if (any(r0 - 1, r0 - 1, c0 - 1, c1 + 1)) { r0--; grown = true; }
    if (any(r1 + 1, r1 + 1, c0 - 1, c1 + 1)) { r1++; grown = true; }
    if (any(r0 - 1, r1 + 1, c0 - 1, c0 - 1)) { c0--; grown = true; }
    if (any(r0 - 1, r1 + 1, c1 + 1, c1 + 1)) { c1++; grown = true; }
  }
  return { startRow: Math.max(0, r0), endRow: Math.min(rows - 1, r1), startColumn: Math.max(0, c0), endColumn: Math.min(cols - 1, c1) };
}
