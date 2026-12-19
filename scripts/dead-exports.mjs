// Exports that no other file of src, test or scripts reads (#564). `node scripts/dead-exports.mjs` prints them;
// test/dead-exports.test.mjs fails when one appears that is not a listed entry point of the command line. A name that appears as text in
// another file counts as read (a cheap scan, not a parser): it can miss a dead export, never invent one.
import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url';

const ROOTS = ['src', 'test', 'scripts', 'build.mjs'];
const walk = (p, out = []) => {
  if (!fs.existsSync(p)) return out;
  const st = fs.statSync(p);
  if (st.isFile()) { if (/\.(m?js|cjs)$/.test(p)) out.push(p); return out; }
  for (const f of fs.readdirSync(p)) { if (f === 'node_modules' || f === 'fixture' || f.startsWith('.')) continue; walk(path.join(p, f), out); }
  return out;
};
export function deadExports(root = '.') {
  const files = ROOTS.flatMap((r) => walk(path.join(root, r)));
  const text = new Map(files.map((f) => [f, fs.readFileSync(f, 'utf8')]));
  const found = [];
  for (const [f, src] of text) {
    if (!f.split(path.sep).includes('src')) continue;
    const names = new Set();
    for (const m of src.matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
    for (const m of src.matchAll(/^export\s*\{([^}]*)\}/gm)) for (const part of m[1].split(',')) { const n = part.trim().split(/\s+as\s+/).pop(); if (n && n !== 'default') names.add(n); }
    for (const n of names) {
      const re = new RegExp(`(?<![\\w$])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w$])`);
      let used = false;
      for (const [g, other] of text) { if (g !== f && re.test(other)) { used = true; break; } }
      // read inside its own file: an export nobody needs, but not dead code
      if (!used && (src.match(new RegExp(re.source, 'g')) || []).length > 1) used = true;
      if (!used) found.push(`${path.relative(root, f).split(path.sep).join('/')}:${n}`);
    }
  }
  return found.sort();
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) console.log(deadExports().join('\n'));
