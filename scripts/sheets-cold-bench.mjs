// Cold-open benchmark (issue #488): the first full calculation of a big workbook on the headless Univer engine, with and
// without the computed values a previous session kept (ui/value-cache.js), and the first edit after each.
//   node scripts/sheets-cold-bench.mjs [rows ...]      default 10000 50000   (rows × 2 formulas; 50000 = 100k formulas)
// Each size runs in a fresh engine, the way the app starts its formula worker.
import { createHeadless } from '../src/sheets/engine/headless.js';
import { toUniver } from '../src/sheets/core/convert.js';
import { stressText } from './sheets-bench.mjs';

const sizes = process.argv.slice(2).map(Number).filter((n) => Number.isInteger(n) && n >= 3 && n <= 1_000_000); if (!sizes.length) sizes.push(10000, 50000);
const ms = async (f) => { const t = performance.now(); const v = await f(); return [Math.round(performance.now() - t), v]; };
for (const rows of sizes) {
  const data = toUniver(stressText(rows), { share: true }).data;
  let h = await createHeadless();
  const [cold, wb] = await ms(() => h.open(data));
  const [coldEdit] = await ms(() => wb.setAndSettle('Data', 'D2', 7));
  const snap = JSON.parse(JSON.stringify(wb.save())); // formula cells now carry their values
  h.close(wb);
  h = await createHeadless();
  const [warm, wb2] = await ms(() => h.open(snap));
  const [warmEdit] = await ms(() => wb2.setAndSettle('Data', 'D2', 8));
  h.close(wb2);
  console.log(`${rows} rows (${rows * 2} formulas): cold open ${cold} ms (first edit ${coldEdit} ms) · open with kept values ${warm} ms (first edit ${warmEdit} ms)`);
}
process.exit(0);
