// Folio — a folder exported as plain Markdown files (Notion "Export with sub-pages"): every page in it and in its sub-folders,
// their .asset files, and an index.md that lists the pages as a nested list. [[Wiki links]] to pages inside the export
// become relative Markdown links so the copy reads anywhere; links to pages outside it stay as written. The source is not changed.
import fs from 'node:fs/promises';
import { constants as C } from 'node:fs';
import path from 'node:path';

const PAGE = /\.(md|markdown|mdx|txt)$/i; // every note type Folio opens (notes.js NOTE_EXT)
const enc = (p) => p.split('/').map(encodeURIComponent).join('/');

/** the files to copy under `abs`: pages and .asset folders, no other hidden folders; paths relative to `abs`, '/'-separated */
export async function listFolder(abs, rel = '') {
  const out = { pages: [], assets: [] };
  for (const e of (await fs.readdir(path.join(abs, rel), { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (e.name === '.asset') { for (const f of await fs.readdir(path.join(abs, r), { recursive: true, withFileTypes: true })) { if (!f.isFile()) continue; const a = path.relative(abs, path.join(f.parentPath ?? f.path, f.name)).split(path.sep).join('/'); if (!a.slice(r.length + 1).startsWith('.')) out.assets.push(a); } continue; } // not .asset/.trash: removed files stay private
      if (e.name.startsWith('.')) continue;
      const sub = await listFolder(abs, r); out.pages.push(...sub.pages); out.assets.push(...sub.assets);
    } else if (e.isFile() && PAGE.test(e.name)) out.pages.push(r);
  }
  return out;
}

/** [[Name]], [[Name|label]], [[Name#Part]] -> [label](relative.md#part) when Name is a page of the export */
export function linkPages(md, from, pages) {
  const dir = path.posix.dirname(from);
  const byName = new Map(); // name -> pages with that name; a path ("Plan/Child") names one page
  for (const p of pages) for (const n of [p.split('/').pop().replace(PAGE, '').toLowerCase(), p.replace(PAGE, '').toLowerCase()]) byName.set(n, [...(byName.get(n) || []), p]);
  const near = (list) => list?.slice().sort((a, b) => path.posix.relative(dir, a).split('/').length - path.posix.relative(dir, b).split('/').length || a.localeCompare(b))[0]; // the same folder first, then the closest
  return md.replace(/(!?)\[\[([^\]|#\n]+)(#[^\]|\n]*)?(?:\|([^\]\n]+))?\]\]/g, (all, bang, name, part, label) => {
    if (bang) return all; // an embedded page stays a Folio embed
    const to = near(byName.get(name.trim().toLowerCase())); if (!to) return all;
    const rel = path.posix.relative(dir === '.' ? '' : dir, to) || to.split('/').pop();
    const anchor = part ? '#' + part.slice(1).trim().toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s+/g, '-') : '';
    return `[${(label || name).trim()}](${enc(rel)}${anchor})`;
  });
}

/** index.md: the folder's pages as a nested list, sub-folders as their own items */
export function folderIndex(title, pages) {
  const lines = [`# ${title}`, '']; const seen = new Set();
  const segs = (p) => p.replace(PAGE, '').split('/'); // a page before the folder of its sub-pages
  const order = pages.slice().sort((a, b) => { const x = segs(a), y = segs(b); for (let i = 0; i < Math.min(x.length, y.length); i++) { const c = x[i].localeCompare(y[i]); if (c) return c; } return x.length - y.length; });
  for (const p of order) {
    const parts = p.split('/');
    for (let i = 0; i < parts.length - 1; i++) { const key = parts.slice(0, i + 1).join('/'); if (seen.has(key)) continue; seen.add(key); if (!pages.includes(`${key}.md`)) lines.push(`${'  '.repeat(i)}- ${parts[i]}`); }
    lines.push(`${'  '.repeat(parts.length - 1)}- [${parts.at(-1).replace(PAGE, '')}](${enc(p)})`);
  }
  return lines.join('\n') + '\n';
}

/** copy the folder `srcAbs` to `destAbs` (a new folder) as described above; returns the number of pages */
export async function exportFolder(srcAbs, destAbs, title = path.basename(srcAbs)) {
  const { pages, assets } = await listFolder(srcAbs);
  await fs.mkdir(destAbs, { recursive: true });
  for (const p of pages) { const to = path.join(destAbs, ...p.split('/')); await fs.mkdir(path.dirname(to), { recursive: true }); await fs.writeFile(to, linkPages(await fs.readFile(path.join(srcAbs, ...p.split('/')), 'utf8'), p, pages), { encoding: 'utf8', flag: 'wx' }); } // new files only: the export folder is new
  for (const a of assets) { const to = path.join(destAbs, ...a.split('/')); await fs.mkdir(path.dirname(to), { recursive: true }); await fs.copyFile(path.join(srcAbs, ...a.split('/')), to, C.COPYFILE_EXCL); }
  let indexName = 'index.md'; while (pages.includes(indexName)) indexName = '_' + indexName; // never over a page of the folder
  await fs.writeFile(path.join(destAbs, indexName), folderIndex(title, pages), { encoding: 'utf8', flag: 'wx' });
  return pages.length;
}
