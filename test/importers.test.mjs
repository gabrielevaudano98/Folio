// Importers (src/main/importers.js): WorkFlowy/OPML outlines, Evernote .enex notes, Notion Markdown & CSV zips. Local
// files only; the app writes the pages. Each converter is checked on a small export of the real shape.
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { opmlToMarkdown, enexNotes, notionPages, notionMarkdown, pageName } from '../src/main/importers.js';

let n = 0; const ok = (m) => { n++; console.log('  ✓', m); };
console.log('\nimporters');
const opml = `<?xml version="1.0"?><opml version="2.0"><head><title>Trip &amp; plans</title></head><body>
<outline text="Book flights" _complete="true"/><outline text="Pack" _note="Light bag&#10;Two shirts"><outline text="Passport"/><outline text="Charger"><outline text="USB-C"/></outline></outline><outline text="Hotel"/></body></opml>`;
assert.deepEqual(opmlToMarkdown(opml), { name: 'Trip & plans', markdown: '# Trip & plans\n\n- [x] Book flights\n- Pack\n  Light bag\n  Two shirts\n  - Passport\n  - Charger\n    - USB-C\n- Hotel\n' });
ok('OPML: the outline becomes a nested list, notes under their item, completed items done to-dos');

const enex = `<?xml version="1.0"?><en-export><note><title>Shopping / week 3</title><created>20240131T101500Z</created><content><![CDATA[<?xml version="1.0"?><!DOCTYPE en-note><en-note><div style="x"><en-todo checked="true"/>Milk</div><div><en-todo/>Bread</div><p>See <b>this</b></p><en-media type="image/png" hash="ab"/></en-note>]]></content></note><note><title></title><content><![CDATA[<en-note>Plain</en-note>]]></content></note></en-export>`;
const notes = enexNotes(enex);
assert.equal(notes.length, 2); assert.equal(notes[0].name, 'Shopping week 3'); assert.equal(notes[0].created, '2024-01-31');
assert.match(notes[0].html, /<ul><li><input type="checkbox" checked>Milk<\/li><\/ul><ul><li><input type="checkbox">Bread<\/li><\/ul><p>See <b>this<\/b><\/p>/);
assert.match(notes[0].html, /1 attachment not imported/); assert.doesNotMatch(notes[0].html, /en-media|en-todo/);
assert.deepEqual([notes[1].name, notes[1].html], ['Untitled', 'Plain']);
ok('ENEX: one page per note, named by its title (no path characters), its date, to-dos as task items, attachments said not imported');

assert.equal(notionMarkdown('See [Child](Plan%200123456789abcdef0123456789abcdef/Child%20fedcba9876543210fedcba9876543210.md), [web](https://x.org/a.md) and ![p](Plan%200123456789abcdef0123456789abcdef/photo.png)'),
  'See [[Child]], [web](https://x.org/a.md) and ![p](Plan/photo.png)');
assert.equal(notionMarkdown('[Other name](Other%200000000000000000000000000000000a.md)'), '[[Other|Other name]]');
const zip = new JSZip();
zip.file('Plan 0123456789abcdef0123456789abcdef.md', '# Plan\n\nGo to [Child](Plan%200123456789abcdef0123456789abcdef/Child%20fedcba9876543210fedcba9876543210.md).\n\n![p](Plan%200123456789abcdef0123456789abcdef/photo.png)\n');
zip.file('Plan 0123456789abcdef0123456789abcdef/Child fedcba9876543210fedcba9876543210.md', '# Child\n\nHi\n');
zip.file('Plan 0123456789abcdef0123456789abcdef/photo.png', new Uint8Array([137, 80, 78, 71]));
zip.file('../evil.md', 'x');
const r = await notionPages(await JSZip.loadAsync(await zip.generateAsync({ type: 'uint8array' })));
assert.deepEqual(r.pages.map((p) => p.path).sort(), ['Plan.md', 'Plan/Child.md', 'evil.md']); // ../ is dropped: the page lands inside the import folder
assert.equal(r.pages.find((p) => p.path === 'Plan.md').markdown, '# Plan\n\nGo to [[Child]].\n\n![p](Plan/photo.png)\n');
assert.deepEqual(r.files.map((f) => [f.path, f.bytes.length]), [['Plan/photo.png', 4]]);
const outer = new JSZip(); outer.file('Export-1.zip', await zip.generateAsync({ type: 'uint8array' }));
assert.equal((await notionPages(await JSZip.loadAsync(await outer.generateAsync({ type: 'uint8array' })))).pages.length, 3);
const many = new JSZip(); for (let i = 0; i < 6; i++) many.file(`p${i}.md`, 'x');
await assert.rejects(notionPages(await JSZip.loadAsync(await many.generateAsync({ type: 'uint8array' })), { maxFiles: 5 }), /more than 5/);
const bomb = new JSZip(); bomb.file('big.md', 'x'.repeat(2 * 1024 * 1024)); bomb.file('big2.md', 'y'.repeat(2 * 1024 * 1024));
await assert.rejects(notionPages(await JSZip.loadAsync(await bomb.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })), { maxBytes: 3 * 1024 * 1024 }), /larger than/);
const nestBomb = new JSZip(); nestBomb.file('inner.zip', await bomb.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }));
await assert.rejects(notionPages(await JSZip.loadAsync(await nestBomb.generateAsync({ type: 'uint8array' })), { maxBytes: 3 * 1024 * 1024 }), /larger than/);
ok('Notion zip: names lose their ids, sub-pages keep their folder, links between pages become [[wiki links]], pictures their new path; nested zip read, ../ kept inside, size and count capped');
assert.equal(pageName('  a/b:c*?  '), 'a b c'); assert.equal(pageName('...'), 'Untitled');
ok('page names carry no path characters');
const { linkPages, folderIndex } = await import('../src/main/folder-export.js');
const pages = ['Plan.md', 'Plan/Child.md', 'Notes/Ideas.md'];
assert.equal(linkPages('See [[Child]], [[Ideas|my ideas]], [[Plan#Next steps]], ![[Child]] and [[Elsewhere]].', 'Plan/Child.md', pages),
  'See [Child](Child.md), [my ideas](../Notes/Ideas.md), [Plan](../Plan.md#next-steps), ![[Child]] and [[Elsewhere]].');
assert.equal(folderIndex('Work', pages), '# Work\n\n- Notes\n  - [Ideas](Notes/Ideas.md)\n- [Plan](Plan.md)\n  - [Child](Plan/Child.md)\n');
assert.equal(linkPages('[[Ideas]]', 'Plan/Child.md', ['Notes/Ideas.md', 'Plan/Ideas.md', 'Plan/Child.md']), '[Ideas](Ideas.md)'); // the page beside it first, as Folio opens it
assert.equal(linkPages('[[Ideas]]', 'Top.md', ['A/Deep/Ideas.md', 'Z/Ideas.md', 'Top.md']), '[Ideas](A/Deep/Ideas.md)'); // else the first of that name, as Folio
assert.equal(notionMarkdown('![p](../Assets%200123456789abcdef0123456789abcdef/photo.png)'), '![p](../Assets/photo.png)');
{ // the export: .mdx pages too, no .asset/.trash, an index that never replaces a page
  const fsp = await import('node:fs/promises'); const os = await import('node:os'); const pth = await import('node:path');
  const src = await fsp.mkdtemp(pth.join(os.tmpdir(), 'folio-fx-')); const { exportFolder } = await import('../src/main/folder-export.js');
  await fsp.mkdir(pth.join(src, 'w', '.asset', '.trash'), { recursive: true });
  await fsp.writeFile(pth.join(src, 'w', 'INDEX.MD'), '# Index page\n'); await fsp.writeFile(pth.join(src, 'w', '_index.md'), '# Other\n'); await fsp.writeFile(pth.join(src, 'w', 'doc.mdx'), '# Doc\n');
  await fsp.writeFile(pth.join(src, 'w', '.asset', 'kept.png'), 'k'); await fsp.writeFile(pth.join(src, 'w', '.asset', '.trash', '1~gone.png'), 'g');
  assert.equal(await exportFolder(pth.join(src, 'w'), pth.join(src, 'out'), 'w'), 3);
  assert.deepEqual((await fsp.readdir(pth.join(src, 'out'))).sort(), ['.asset', 'INDEX.MD', '__index.md', '_index.md', 'doc.mdx']);
  assert.equal(await fsp.readFile(pth.join(src, 'out', 'INDEX.MD'), 'utf8'), '# Index page\n'); assert.deepEqual(await fsp.readdir(pth.join(src, 'out', '.asset')), ['kept.png']);
  await fsp.rm(src, { recursive: true, force: true });
}
ok('folder export: [[links]] to exported pages become relative links (others and embeds stay); the index nests sub-pages, folders without a page are plain items; the nearest page of a name wins; .mdx exported, .asset/.trash not, the index never replaces a page; Notion ../ links kept');
console.log(`${n} importer checks passed`);
