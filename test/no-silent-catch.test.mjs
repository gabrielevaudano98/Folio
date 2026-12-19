// #528: an empty `catch {}` hides real errors. Every catch in src/ either handles the error or says in a comment why it
// can be ignored. Add the reason, not an exception to this test.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const root = new URL('../src', import.meta.url).pathname;
const files = [];
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(m?js|cjs)$/.test(e.name)) files.push(p); } })(root);
const empty = /catch(\s*\(\s*\w+\s*\))?\s*\{\s*\}/g;
const bad = [];
for (const f of files) { const t = fs.readFileSync(f, 'utf8'); t.split('\n').forEach((l, i) => { if (empty.test(l)) bad.push(`${path.relative(root, f)}:${i + 1}`); empty.lastIndex = 0; }); }
console.log('\nno silent catch');
assert.deepEqual(bad, [], `empty catch blocks (add a comment with the reason, or handle the error):\n${bad.join('\n')}`);
console.log('  ✓ no empty catch block in src/');
