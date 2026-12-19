// Ratchet (#560): lines over 300 characters make diffs and reviews unreadable. The count per file may only go down.
// A file not listed in test/long-lines-baseline.json must have none. After shortening lines, refresh the baseline with
// FOLIO_WRITE_BASELINE=1 node test/long-lines.test.mjs
import fs from 'node:fs'; import path from 'node:path'; import assert from 'node:assert/strict'; import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)), MAX = 300;
const baseFile = path.join(root, 'test/long-lines-baseline.json');
const counts = {};
(function walk(dir) {
  for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = dir + '/' + e.name;
    if (e.isDirectory()) walk(rel);
    else if (/\.(m?js|css)$/.test(e.name)) {
      const n = fs.readFileSync(path.join(root, rel), 'utf8').split(/\r?\n/).filter((l) => l.length > MAX).length;
      if (n) counts[rel] = n;
    }
  }
})('src');
if (process.env.FOLIO_WRITE_BASELINE) {
  fs.writeFileSync(baseFile, JSON.stringify(Object.fromEntries(Object.entries(counts).sort()), null, 1) + '\n');
  console.log('baseline written'); process.exit(0);
}
const base = JSON.parse(fs.readFileSync(baseFile, 'utf8'));
const over = Object.entries(counts).filter(([f, n]) => n > (base[f] || 0)).map(([f, n]) => `${f}: ${n} lines over ${MAX} characters (baseline ${base[f] || 0})`);
console.log('\nlong lines');
assert.deepEqual(over, [], 'new lines over 300 characters (wrap them, or one long string per line is the limit):\n' + over.join('\n'));
console.log('  ✓ no file has more lines over 300 characters than its baseline');
const better = Object.entries(base).filter(([f, n]) => (counts[f] || 0) < n).map(([f]) => f);
if (better.length) console.log('  note: baseline can go down for ' + better.join(', ') + ' (FOLIO_WRITE_BASELINE=1)');
