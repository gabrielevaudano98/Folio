// Slide template import (#430): .potm (macros never read), ODF .otp/.odp, and the safety limits for untrusted packages.
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';
import { parse } from '../node_modules/pptxtojson/dist/index.js';
import { importPowerPoint } from '../src/renderer/slides-import.js';
import { importOdf, parseXml, len } from '../src/renderer/slides-odf.js';
import { loadPackage, LIMITS } from '../src/renderer/slides-package.js';
import { parseDeck } from '../src/renderer/slides-core.js';
const ok = (m) => console.log('  ✓ ' + m);
const ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);

// .potm: a template with a macro part; the macro is reported, never read
{
  const p = new PptxGenJS(); p.layout = 'LAYOUT_WIDE';
  p.defineSlideMaster({ title: 'Title Slide', background: { color: '0A2540' }, objects: [{ placeholder: { options: { name: 'title', type: 'title', x: 1, y: 1, w: 10, h: 1.5 }, text: '' } }] });
  p.addSlide({ masterName: 'Title Slide' }).addText('Hello', { placeholder: 'title' });
  const z = await JSZip.loadAsync(await p.write({ outputType: 'nodebuffer' }));
  z.file('[Content_Types].xml', (await z.file('[Content_Types].xml').async('string')).replace('presentationml.presentation.main+xml', 'presentationml.template.macroEnabled.main+xml'));
  z.file('ppt/vbaProject.bin', 'MACRO-NEVER-READ');
  let report = [];
  const md = await importPowerPoint(ab(await z.generateAsync({ type: 'nodebuffer' })), { parse, name: 'Brand', template: true, onReport: (r) => { report = r; } });
  assert(report.some((l) => /Macros were found and ignored/.test(l))); assert.match(md, /template-name: Brand/); assert(!/MACRO-NEVER-READ/.test(md));
  assert(parseDeck(md).masters.length >= 1); ok('a .potm imports as a template, macros reported and ignored');
}

// ODF template
const ODF = `<?xml version="1.0"?><office:document-styles xmlns:office="o" xmlns:style="s" xmlns:fo="f" xmlns:draw="d" xmlns:svg="v" xmlns:presentation="p"><office:styles>
<style:style style:name="Title" style:family="presentation"><style:text-properties fo:font-family="Georgia" fo:color="#112233" fo:font-size="40pt"/></style:style>
<style:style style:name="Outline1" style:family="presentation"><style:text-properties fo:font-family="Arial" fo:color="#222222"/></style:style>
<style:style style:name="gr1" style:family="graphic"><style:graphic-properties draw:fill-color="#e3120b"/></style:style></office:styles>
<office:automatic-styles><style:page-layout style:name="pm1"><style:page-layout-properties fo:page-width="28cm" fo:page-height="15.75cm"/></style:page-layout>
<style:style style:name="dp1" style:family="drawing-page"><style:drawing-page-properties draw:fill="solid" draw:fill-color="#fafaf7"/></style:style></office:automatic-styles>
<office:master-styles><style:master-page style:name="Title-Slide" style:display-name="Title Slide" draw:style-name="dp1"><draw:frame presentation:class="title" presentation:style-name="Title" svg:x="2cm" svg:y="5cm" svg:width="24cm" svg:height="3cm"/><draw:frame presentation:class="outline" svg:x="2cm" svg:y="9cm" svg:width="24cm" svg:height="5cm"/><draw:frame presentation:class="page-number" svg:x="1cm" svg:y="1cm" svg:width="1cm" svg:height="1cm"/></style:master-page></office:master-styles></office:document-styles>`;
const CONTENT = `<?xml version="1.0"?><office:document-content xmlns:office="o" xmlns:draw="d" xmlns:text="t" xmlns:presentation="p" xmlns:xlink="x"><office:body><office:presentation><draw:page draw:master-page-name="Title-Slide"><draw:frame presentation:class="title"><draw:text-box><text:p>Sample title</text:p></draw:text-box></draw:frame><draw:frame><draw:image xlink:href="http://evil.example/x.png"/></draw:frame></draw:page></office:presentation></office:body></office:document-content>`;
const odf = async (extra = {}) => { const z = new JSZip(); z.file('mimetype', 'application/vnd.oasis.opendocument.presentation-template'); z.file('styles.xml', ODF); z.file('content.xml', CONTENT); for (const [k, v] of Object.entries(extra)) z.file(k, v); return ab(await z.generateAsync({ type: 'nodebuffer' })); };
{
  let report = [];
  const md = await importOdf(await odf({ 'Basic/Standard/Module1.xml': '<x/>' }), { name: 'Brand', onReport: (r) => { report = r; } });
  const d = parseDeck(md);
  assert.match(md, /template-name: Brand/); assert.match(md, /paper: "#fafaf7"/); assert.match(md, /accent: "#e3120b"/); assert.match(md, /heading-font: Georgia/); assert.match(md, /body-font: Arial/);
  assert.equal(d.masters.length, 1); assert.match(md, /<!-- master: title-slide only -->/); assert.match(md, /::: box placeholder=title x=\d+\.?\d* y=\d+\.?\d* w=\d+\.?\d* h=\d+\.?\d*/); assert(!/page-number|placeholder=undefined/.test(md));
  assert.match(md, /# Sample title/);
  assert(report.some((l) => /Macros were found and ignored/.test(l)) && report.some((l) => /outside links/.test(l))); assert(!/evil\.example/.test(md));
  ok('an .otp imports as a template: theme, master, placeholders, report of what was left out');
  assert.equal(len('2.54cm'), 96); assert.equal(parseXml('<a>x&#xA0;y&#65;</a>').kids[0].kids[0].text, 'x\u00a0yA'); assert.equal(len('bad'), null);
}

// safety
{
  const lit = await importOdf(await (async () => { const z = new JSZip(); z.file('mimetype', 'application/vnd.oasis.opendocument.presentation-template'); z.file('styles.xml', ODF); z.file('content.xml', CONTENT.replace('Sample title', 'A **b** ![x](http://e/x.png) &lt;!-- c --&gt;')); return ab(await z.generateAsync({ type: 'nodebuffer' })); })(), { name: 'Lit' });
  assert(lit.includes('# A \\*\\*b\\*\\* \\!\\[x')); assert(!/<!--\s*c/.test(lit)); ok('ODF text stays literal: Markdown and comment marks are escaped');
  const lit2 = await importOdf(await (async () => { const z = new JSZip(); z.file('mimetype', 'application/vnd.oasis.opendocument.presentation-template'); z.file('styles.xml', ODF); z.file('content.xml', CONTENT.replace('<text:p>Sample title</text:p>', '<text:p>Sample title</text:p><text:p>1. Step</text:p><text:p>---</text:p>')); return ab(await z.generateAsync({ type: 'nodebuffer' })); })(), { name: 'Lit2' });
  assert(lit2.includes('1\\. Step') && lit2.includes('\\-\\-\\-'), 'list markers and rules are escaped');
  const emptyZip = new JSZip(); emptyZip.file('empty.txt', ''); emptyZip.file('a.txt', 'x'); assert((await loadPackage(ab(await emptyZip.generateAsync({ type: 'nodebuffer' })))).file('empty.txt'), 'an empty part is accepted');
  await assert.rejects(importOdf(await (async () => { const z = new JSZip(); z.file('mimetype', 'text/plain'); return ab(await z.generateAsync({ type: 'nodebuffer' })); })()), /not an OpenDocument/);
  assert.throws(() => parseXml('<!DOCTYPE x [<!ENTITY a "b">]><x>&a;</x>'), /XML feature/);
  const deep = '<a>'.repeat(300); assert.throws(() => parseXml(deep), /nested too deeply/);
  const z = new JSZip(); z.file('../evil.txt', 'x'); await assert.rejects(loadPackage(ab(await z.generateAsync({ type: 'nodebuffer' }))), /unsafe path/);
  const big = new JSZip(); big.file('a.bin', Buffer.alloc(LIMITS.entryBytes + 1024)); await assert.rejects(loadPackage(ab(await big.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))), /too large/);
  const bomb = new JSZip(); bomb.file('a.bin', Buffer.alloc(30 * 1024 * 1024)); await assert.rejects(loadPackage(ab(await bomb.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))), /zip bomb/);
  const many = new JSZip(); for (let i = 0; i < LIMITS.entries + 1; i++) many.file(`f${i}`, ''); await assert.rejects(loadPackage(ab(await many.generateAsync({ type: 'nodebuffer' }))), /too many/);
  ok('untrusted packages: wrong type, DOCTYPE, deep nesting, path escape, oversize part and too many parts are refused');
}
console.log('slides-template-import: ok');
