// One HTML escape for the whole app (#555): it escapes & < > " ' (so a value is safe in a single-quoted attribute too), and no
// file of src defines a copy of its own.
import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path';
import { esc } from '../src/shared/escape.js';

assert.equal(esc(`<a href="x" title='y'>&</a>`), '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
assert.equal(esc(null), ''); assert.equal(esc(undefined), ''); assert.equal(esc(0), '0'); assert.equal(esc('plain'), 'plain');
console.log('  ✓ esc escapes the five characters and gives \'\' for null');

const files = [];
const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.js$/.test(f.name)) files.push(p); } };
walk('src');
const own = files.filter((f) => !f.endsWith(path.join('shared', 'escape.js')) && /^\s*(?:export\s+)?(?:const\s+esc\s*=|function\s+esc\s*\()/m.test(fs.readFileSync(f, 'utf8')));
assert.deepEqual(own, [], `a local copy of esc (import it from src/shared/escape.js): ${own.join(', ')}`);
console.log('  ✓ no file defines its own esc');
