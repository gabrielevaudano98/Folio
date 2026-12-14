// Slides: embedding the deck's own fonts in an exported .pptx (#445), as far as the font's licence allows.
//
// A deck lists font files in its front matter (`fonts: assets/Brand-Regular.ttf, assets/Brand-Bold.ttf`). PowerPoint embeds
// TrueType fonts as `.fntdata` parts, which are Embedded OpenType (EOT) files. This module reads the font file (TrueType, or WOFF
// which is TrueType compressed), refuses what the font's own embedding permissions or format rule out, wraps the rest in an
// uncompressed EOT and registers it in the package. Nothing here fetches anything: the caller hands over the bytes.

const W = { thin: 100, extralight: 200, light: 300, regular: 400, book: 400, medium: 500, semibold: 600, bold: 700, extrabold: 800, black: 900 };

/** family, weight and style from a font file name (`Brand-BoldItalic.woff2` → Brand, 700, italic), the same reading the deck's @font-face rules use */
export function faceOf(file) {
  const base = String(file).split('/').pop().replace(/\.\w+$/, ''); const [family, ...rest] = base.split(/[-_]/); const tag = rest.join('').toLowerCase();
  return { family, weight: Object.entries(W).find(([k]) => tag.includes(k))?.[1] || 400, italic: tag.includes('italic') };
}

const u16 = (d, o) => (d[o] << 8) | d[o + 1];
const u32 = (d, o) => ((d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3]) >>> 0;
const tag = (d, o) => String.fromCharCode(d[o], d[o + 1], d[o + 2], d[o + 3]);

/** what a font file is: its tables, or why it is not something PowerPoint can embed */
export function sfntTables(d) {
  const kind = tag(d, 0);
  if (kind === 'wOF2') return { error: 'woff2' };
  if (kind === 'OTTO') return { error: 'cff' };
  if (kind !== '\0\x01\0\0' && kind !== 'true') return { error: 'format' };
  const n = u16(d, 4), tables = {};
  for (let i = 0; i < n; i++) { const o = 12 + i * 16; tables[tag(d, o)] = { off: u32(d, o + 8), len: u32(d, o + 12) }; }
  return { tables };
}

/** a WOFF (zlib-compressed TrueType) back to plain TrueType */
export async function unwoff(d) {
  if (tag(d, 0) !== 'wOFF') return d;
  const flavor = d.slice(4, 8), n = u16(d, 12);
  // inflate stops at the table's declared size: a table that claims 1 KB and inflates to 1 GB is refused before it is buffered
  const inflate = async (bytes, orig) => {
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')).getReader(); const chunks = []; let got = 0;
    for (let r; !(r = await reader.read()).done;) { got += r.value.length; if (got > orig) { await reader.cancel(); throw new Error('This font file is damaged.'); } chunks.push(r.value); }
    const out = new Uint8Array(got); let at = 0; for (const c of chunks) { out.set(c, at); at += c.length; } return out;
  };
  const parts = []; let total = 0;
  for (let i = 0; i < n; i++) {
    const o = 44 + i * 20, off = u32(d, o + 4), comp = u32(d, o + 8), orig = u32(d, o + 12);
    total += orig; // a font of tens of MB is not a font: the whole file, not one table, is capped
    if (off + comp > d.length || orig > 64 * 1024 * 1024 || total > 64 * 1024 * 1024) throw new Error('This font file is damaged.');
    const raw = d.slice(off, off + comp);
    parts.push({ tag: d.slice(o, o + 4), checksum: d.slice(o + 16, o + 20), data: comp < orig ? await inflate(raw, orig) : raw });
  }
  let size = 12 + n * 16; for (const p of parts) size += (p.data.length + 3) & ~3;
  const out = new Uint8Array(size), dv = new DataView(out.buffer);
  out.set(flavor, 0); dv.setUint16(4, n);
  let pow = 1, log = 0; while (pow * 2 <= n) { pow *= 2; log++; }
  dv.setUint16(6, pow * 16); dv.setUint16(8, log); dv.setUint16(10, n * 16 - pow * 16);
  let at = 12 + n * 16;
  parts.forEach((p, i) => { const o = 12 + i * 16; out.set(p.tag, o); out.set(p.checksum, o + 4); dv.setUint32(o + 8, at); dv.setUint32(o + 12, p.data.length); out.set(p.data, at); at += (p.data.length + 3) & ~3; });
  return out;
}

const nameOf = (d, t, id) => {
  if (!t) return '';
  const count = u16(d, t.off + 2), strings = t.off + u16(d, t.off + 4); let mac = '';
  for (let i = 0; i < count; i++) {
    const o = t.off + 6 + i * 12; if (u16(d, o + 6) !== id) continue;
    const plat = u16(d, o), len = u16(d, o + 8), at = strings + u16(d, o + 10);
    if (plat === 3 || plat === 0) { let s = ''; for (let k = 0; k < len; k += 2) s += String.fromCharCode(u16(d, at + k)); return s; }
    if (plat === 1 && !mac) for (let k = 0; k < len; k++) mac += String.fromCharCode(d[at + k]);
  }
  return mac;
};

/** what the embedding needs to know about a TrueType font (the bytes must be plain TrueType, see `unwoff`) */
export function fontInfo(d) {
  const { tables, error } = sfntTables(d); if (error) return { error };
  const os2 = tables['OS/2'], head = tables.head;
  if (!os2 || !head || !tables.name) return { error: 'format' };
  const o = os2.off, version = u16(d, o);
  return {
    family: nameOf(d, tables.name, 1), style: nameOf(d, tables.name, 2) || 'Regular', fullName: nameOf(d, tables.name, 4) || nameOf(d, tables.name, 1), versionName: nameOf(d, tables.name, 5) || 'Version 1.0',
    weight: u16(d, o + 4), fsType: u16(d, o + 8), italic: !!(u16(d, o + 62) & 1), panose: d.slice(o + 32, o + 42),
    unicodeRange: [42, 46, 50, 54].map((k) => u32(d, o + k)), codePage: version >= 1 ? [u32(d, o + 78), u32(d, o + 82)] : [1, 0], checkSumAdjustment: u32(d, head.off + 8),
  };
}

/** may this font go into a presentation? The font's own embedding permissions (OS/2 fsType) decide: restricted-licence fonts and bitmap-only embedding never go in. */
export function embedVerdict(info) {
  if (info.error === 'woff2') return { ok: false, reason: 'WOFF2 cannot be converted here: use a .ttf or .woff file' };
  if (info.error === 'cff') return { ok: false, reason: 'PowerPoint embeds TrueType fonts only, not CFF (.otf) fonts' };
  if (info.error) return { ok: false, reason: 'not a TrueType font file' };
  if (info.fsType & 0x0002) return { ok: false, reason: 'the font’s licence does not allow embedding' };
  if (info.fsType & 0x0200) return { ok: false, reason: 'the font allows bitmap embedding only' };
  return { ok: true };
}

/** the TrueType font wrapped as an uncompressed Embedded OpenType file (version 2.1), which is what a PowerPoint `.fntdata` part is */
export function toEot(ttf, info) {
  const str = (s) => { const b = new Uint8Array(s.length * 2); for (let i = 0; i < s.length; i++) { b[i * 2] = s.charCodeAt(i) & 255; b[i * 2 + 1] = s.charCodeAt(i) >> 8; } return b; };
  const names = [info.family, info.style, info.versionName, info.fullName].map(str);
  let size = 82 + 2; for (const nm of names) size += 2 + nm.length + 2; // header, names with their paddings, empty root string size
  const total = size + ttf.length, out = new Uint8Array(total), dv = new DataView(out.buffer);
  dv.setUint32(0, total, true); dv.setUint32(4, ttf.length, true); dv.setUint32(8, 0x00020001, true); dv.setUint32(12, 0, true); // no compression, no XOR
  out.set(info.panose, 16); out[26] = 1; out[27] = info.italic ? 1 : 0;
  dv.setUint32(28, info.weight, true); dv.setUint16(32, info.fsType, true); dv.setUint16(34, 0x504c, true);
  info.unicodeRange.forEach((v, i) => dv.setUint32(36 + i * 4, v, true)); info.codePage.forEach((v, i) => dv.setUint32(52 + i * 4, v, true));
  dv.setUint32(60, info.checkSumAdjustment, true); // four reserved longs follow (zero)
  let at = 82; dv.setUint16(80, 0, true); // padding 1
  for (const nm of names) { dv.setUint16(at, nm.length, true); out.set(nm, at + 2); at += 2 + nm.length; dv.setUint16(at, 0, true); at += 2; }
  dv.setUint16(at, 0, true); at += 2; // root string size
  out.set(ttf, at);
  return out;
}

/** what a deck's font files become: one entry per file, embedded or with the reason it is not */
export async function prepareFonts(files, load) {
  const done = [], skipped = [];
  for (const file of files) {
    const face = faceOf(file);
    try {
      const raw = await load(file); if (!raw) { skipped.push({ file, ...face, reason: 'the file could not be read' }); continue; }
      const ttf = await unwoff(raw), info = fontInfo(ttf), verdict = embedVerdict(info);
      if (!verdict.ok) { skipped.push({ file, ...face, reason: verdict.reason }); continue; }
      if (info.family.replace(/\s+/g, '').toLowerCase() !== face.family.replace(/\s+/g, '').toLowerCase()) { skipped.push({ file, ...face, reason: `the font calls itself “${info.family}”, not “${face.family}”` }); continue; }
      done.push({ file, ...face, family: face.family, eot: toEot(ttf, info) });
    } catch (e) { skipped.push({ file, ...face, reason: e.message || 'unreadable' }); }
  }
  return { done, skipped };
}

/** register the prepared fonts in an opened .pptx package (a JSZip): parts, content type, relationships and the embedded font list */
export async function embedFonts(zip, fonts) {
  if (!fonts.length) return false;
  const rels = await zip.file('ppt/_rels/presentation.xml.rels')?.async('string'), pres = await zip.file('ppt/presentation.xml')?.async('string'), types = await zip.file('[Content_Types].xml')?.async('string');
  if (!rels || !pres || !types) return false;
  let r = rels, n = 0; const byFamily = new Map();
  for (const f of fonts) {
    n++; const id = `rIdFont${n}`; zip.file(`ppt/fonts/font${n}.fntdata`, f.eot);
    r = r.replace('</Relationships>', `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font" Target="fonts/font${n}.fntdata"/></Relationships>`);
    const slot = f.weight >= 600 ? (f.italic ? 'boldItalic' : 'bold') : (f.italic ? 'italic' : 'regular');
    const e = byFamily.get(f.family) || {}; e[slot] ||= id; byFamily.set(f.family, e);
  }
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const list = `<p:embeddedFontLst>${[...byFamily].map(([fam, e]) => `<p:embeddedFont><p:font typeface="${esc(fam)}"/>${['regular', 'bold', 'italic', 'boldItalic'].filter((k) => e[k]).map((k) => `<p:${k} r:id="${e[k]}"/>`).join('')}</p:embeddedFont>`).join('')}</p:embeddedFontLst>`;
  // the schema puts the list after the notes size (and any smart tags), before custom shows and the default text style
  let p = pres.replace(/<p:embeddedFontLst>[\s\S]*?<\/p:embeddedFontLst>/, '');
  const after = ['</p:smartTags>', '<p:smartTags/>', '<p:notesSz'].find((t) => p.includes(t));
  if (!after) return false;
  p = after === '<p:notesSz' ? p.replace(/<p:notesSz\b[^>]*\/>/, (m) => m + list) : p.replace(after, after + list);
  p = p.replace(/<p:presentation\b([^>]*)>/, (m, a) => (/embedTrueTypeFonts=/.test(a) ? m : `<p:presentation${a} embedTrueTypeFonts="1">`));
  zip.file('ppt/_rels/presentation.xml.rels', r); zip.file('ppt/presentation.xml', p);
  if (!/Extension="fntdata"/.test(types)) zip.file('[Content_Types].xml', types.replace(/<Types\b[^>]*>/, (m) => m + '<Default Extension="fntdata" ContentType="application/x-fontdata"/>'));
  return true;
}
