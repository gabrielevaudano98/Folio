// Export benchmark: the in-memory .xlsx writer against the streaming one (engine/xlsx-stream.js), one run per process so
// the peak memory is its own.   node scripts/sheets-export-bench.mjs mem|stream ROWS     e.g. for m in mem stream; do node --max-old-space-size=3072 scripts/sheets-export-bench.mjs $m 600000; done
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { exportXlsx } from '../src/sheets/engine/io.js';
import { exportXlsxStream } from '../src/sheets/engine/xlsx-stream.js';

const [mode, rowsArg] = process.argv.slice(2); const rows = Number(rowsArg) || 300000;
if (!['mem', 'stream'].includes(mode)) { console.error('usage: sheets-export-bench.mjs mem|stream ROWS'); process.exit(2); }
const body = ['| N | Twice | Name |', '| --: | --: | --- |']; for (let i = 2; i <= rows + 1; i++) body.push(`| ${i} | =A${i}*2 | n${i} |`);
const text = `## Big\n\n${body.join('\n')}\n`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-bench-')); const out = path.join(dir, 'bench.xlsx');
const t = performance.now();
try {
  if (mode === 'stream') await exportXlsxStream(text, out); else fs.writeFileSync(out, await exportXlsx(text));
  console.log(`${mode} ${rows} rows: ${Math.round(performance.now() - t)} ms, max RSS ${Math.round(process.resourceUsage().maxRSS / 1024)} MB, file ${(fs.statSync(out).size / 1e6).toFixed(1)} MB`);
} catch (e) { console.log(`${mode} ${rows} rows: FAILED ${e.message.slice(0, 80)}`); }
fs.rmSync(dir, { recursive: true, force: true });
