// Slides: embedding the deck's fonts in a .pptx (#445). A synthetic TrueType font (head, name, OS/2 tables) stands in for a real one.
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import JSZip from 'jszip';
import { ttf } from './fonts-fixture.mjs';
import { faceOf, unwoff, fontInfo, embedVerdict, toEot, prepareFonts, embedFonts } from '../src/renderer/slides-fonts.js';

function woff(font) { // the same tables, zlib-compressed
  const n = font[5]; const parts = []; for (let i = 0; i < n; i++) { const o = 12 + i * 16; const off = new DataView(font.buffer).getUint32(o + 8), len = new DataView(font.buffer).getUint32(o + 12); parts.push({ tag: Buffer.from(font.slice(o, o + 4)), data: Buffer.from(font.slice(off, off + len)) }); }
  const comp = parts.map((p) => ({ ...p, z: zlib.deflateSync(p.data) }));
  let at = 44 + n * 20; const hdr = Buffer.alloc(at); hdr.write('wOFF', 0, 'latin1'); Buffer.from(font.slice(0, 4)).copy(hdr, 4); hdr.writeUInt16BE(n, 12);
  const bodies = []; comp.forEach((p, i) => { const o = 44 + i * 20; p.tag.copy(hdr, o); hdr.writeUInt32BE(at, o + 4); hdr.writeUInt32BE(p.z.length, o + 8); hdr.writeUInt32BE(p.data.length, o + 12); bodies.push(p.z); at += p.z.length; });
  return new Uint8Array(Buffer.concat([hdr, ...bodies]));
}

console.log('\nslides fonts (embedding in .pptx)');

// names and styles come from the file name, as the deck's @font-face rules read them
assert.deepEqual(faceOf('assets/Brand-BoldItalic.woff2'), { family: 'Brand', weight: 700, italic: true });
assert.deepEqual(faceOf('Inter-Regular.ttf'), { family: 'Inter', weight: 400, italic: false });
console.log('  ✓ a font file name gives its family, weight and style');

// the licence decides
const free = fontInfo(ttf({ fsType: 0 })); assert.equal(free.family, 'Brand'); assert.equal(embedVerdict(free).ok, true);
assert.equal(embedVerdict(fontInfo(ttf({ fsType: 8 }))).ok, true, 'editable embedding is allowed');
assert.equal(embedVerdict(fontInfo(ttf({ fsType: 4 }))).ok, true, 'preview and print embedding is allowed');
assert.match(embedVerdict(fontInfo(ttf({ fsType: 2 }))).reason, /licence/, 'a restricted-licence font never goes in');
assert.match(embedVerdict(fontInfo(ttf({ fsType: 0x200 }))).reason, /bitmap/);
assert.match(embedVerdict(fontInfo(ttf({ flavor: 'OTTO' }))).reason, /TrueType/, 'a CFF font cannot be embedded');
assert.match(embedVerdict(fontInfo(new Uint8Array([0x77, 0x4f, 0x46, 0x32, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).reason, /WOFF2/);
console.log('  ✓ the font’s own embedding permissions decide; formats PowerPoint cannot hold are refused with a reason');

// a WOFF is unpacked to the same TrueType tables
const plain = ttf({ family: 'Brand', italic: true, weight: 700 }), back = await unwoff(woff(plain));
assert.equal(fontInfo(back).family, 'Brand'); assert.equal(fontInfo(back).weight, 700); assert.equal(fontInfo(back).italic, true);
console.log('  ✓ a WOFF font is unpacked to TrueType');

// the EOT wrapper: sizes add up, the font data is the font, the names are in
const info = fontInfo(plain), eot = toEot(plain, info), dv = new DataView(eot.buffer);
assert.equal(dv.getUint32(0, true), eot.length, 'EOTSize'); assert.equal(dv.getUint32(4, true), plain.length, 'FontDataSize');
assert.equal(dv.getUint32(8, true), 0x00020001); assert.equal(dv.getUint32(12, true), 0, 'no compression or XOR'); assert.equal(dv.getUint16(34, true), 0x504c, 'magic');
assert.equal(dv.getUint32(28, true), 700, 'weight'); assert.equal(eot[27], 1, 'italic'); assert.equal(dv.getUint32(60, true), 0x1234abcd, 'checksum adjustment');
const famLen = dv.getUint16(82, true); assert.equal(Buffer.from(eot.subarray(84, 84 + famLen)).toString('utf16le'), 'Brand');
assert.deepEqual([...eot.subarray(eot.length - plain.length)], [...plain], 'the font data ends the file');
console.log('  ✓ the font is wrapped as an uncompressed Embedded OpenType file');

// a deck's files: embedded, or skipped with the reason (restricted licence, other family name, unreadable)
const files = { 'a/Brand-Regular.ttf': ttf({ family: 'Brand' }), 'a/Brand-Bold.woff': woff(ttf({ family: 'Brand', weight: 700 })), 'a/Locked-Regular.ttf': ttf({ family: 'Locked', fsType: 2 }), 'a/Other-Regular.ttf': ttf({ family: 'Elsewhere' }) };
const { done, skipped } = await prepareFonts([...Object.keys(files), 'a/Missing-Regular.ttf'], async (f) => files[f] || null);
assert.deepEqual(done.map((d) => d.file), ['a/Brand-Regular.ttf', 'a/Brand-Bold.woff']);
assert.deepEqual(skipped.map((s) => s.family), ['Locked', 'Other', 'Missing']);
assert.match(skipped[0].reason, /licence/); assert.match(skipped[1].reason, /Elsewhere/); assert.match(skipped[2].reason, /read/);
console.log('  ✓ a deck’s fonts are embedded or skipped with the reason');

// the package: parts, content type, relationships, the font list in schema order
const zip = new JSZip();
zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>');
zip.file('ppt/_rels/presentation.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>');
zip.file('ppt/presentation.xml', '<?xml version="1.0"?><p:presentation xmlns:p="p" xmlns:r="r"><p:sldSz cx="1" cy="1"/><p:notesSz cx="1" cy="1"/><p:defaultTextStyle/></p:presentation>');
assert.equal(await embedFonts(zip, done), true);
const pres = await zip.file('ppt/presentation.xml').async('string'), rels = await zip.file('ppt/_rels/presentation.xml.rels').async('string'), types = await zip.file('[Content_Types].xml').async('string');
assert.ok(pres.includes('embedTrueTypeFonts="1"') && /<p:notesSz[^>]*\/><p:embeddedFontLst>.*<\/p:embeddedFontLst><p:defaultTextStyle/.test(pres), 'the list follows the notes size');
assert.match(pres, /<p:font typeface="Brand"\/><p:regular r:id="rIdFont1"\/><p:bold r:id="rIdFont2"\/>/);
assert.equal((rels.match(/relationships\/font"/g) || []).length, 2); assert.match(types, /Extension="fntdata" ContentType="application\/x-fontdata"/);
assert.ok(zip.file('ppt/fonts/font1.fntdata') && zip.file('ppt/fonts/font2.fntdata'));
assert.equal(await embedFonts(new JSZip(), done), false, 'a package without a presentation part is left alone');
console.log('  ✓ the fonts are registered in the package');
