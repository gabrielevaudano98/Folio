// Folio format tests: round-trips must be lossless, formulas and charts must compute.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fitShape } from '../src/renderer/board-autoshape.js';
import { iconOf, iconPath, iconNames } from '../src/renderer/board-icons.js';
import { customSvgSrc, parseBoard, serializeBoard, splitBoardDoc, joinBoardDoc, applyEdgeStyle, autoLayout } from '../src/renderer/board-core.js';
import { parseWorkbook, serializeWorkbook, evaluator, shiftFormula } from '../src/renderer/sheet-core.js';
import { readCell, writeText, cellValue } from '../src/sheets/core/cell-text.js';
import { findRefs, resolveTarget, rewriteRefs } from '../src/renderer/refs-syntax.js';
import { resolveRef } from '../src/renderer/refs.js';
import { parseDeck, splitSlides, joinDeck, setDirective, setNotes, parseFrontmatter, setGlobal, zoomTarget, relocateSlide } from '../src/renderer/slides-core.js';
import { scanObjects, setObjectAttrs, setMany, removeObject, addObject, nextId, geometry, alignPatches, distributePatches, zPatches, retarget, nextGroup, locked, groupOf, setObjectBody, inlineSafe, textStyle, linePoints, linePath, fillCss, fillSvg, adjustCss, frameCss, safeColor, replaceImageSrc, pathBlock, polygonsBlock, simplify, pointsPath, parsePoints } from '../src/renderer/slides-objects.js';
import { getSchema } from '@tiptap/core';
import { MarkdownManager } from '@tiptap/markdown';
import { pageExtensions } from '../src/renderer/page-schema.js';
import { portableMarkdown, summaryNodes, summaryHtml } from '../src/renderer/page-syntax.js';
import { headings } from '../src/renderer/markdown.js';
import { INSERTS, CATEGORIES, filterInserts } from '../src/renderer/inserts.js';
import { diagramKind, withDiagramSource, newDiagramDoc, excalidrawScene, excalidrawText } from '../src/renderer/board-diagram-core.js';
import { Window } from 'happy-dom';
import { createPageCodec, splitBlocks, refence } from '../src/renderer/page-core.js';
import { mentionEntries, extractTags, blockIds, linkKind, ymd, statusClass, statusOptions, STATUSES } from '../src/renderer/page-mentions.js';
import { parseTSV, parseCSV, gfmTable, sheetFromTable, compareCells } from '../src/renderer/page-table.js';
import { findMatches, replaceAll } from '../src/renderer/page-find.js';
import { sections, moveSection, shiftSection } from '../src/renderer/page-outline.js';
import { TABS, COMPACT, buildRibbon } from '../src/renderer/page-ribbon.js';
import { EditorState } from '@tiptap/pm/state';
import { listChanges, accept as acceptCm, reject as rejectCm, clean as cleanCm, parseComment, commentBody, docReview, settle, resolveThread, reopenThread, deleteThread, threadResolved, RESOLVED as RESOLVED_MARK } from '../src/renderer/page-critic.js';
import { readAppearance, setAppearance, setCover, coverOf, ownedKeys } from '../src/renderer/page-appearance.js';
import { parseProps, setProp, removeProp, renameProp, newKey, renameTag, setTypeOverrides, inferType } from '../src/renderer/page-props.js';
import { reactionOf, splitThread, myReaction, commentParts, mentionAt } from '../src/renderer/page-reactions.js';
import { findMentions, linkMention, linkAllMentions } from '../src/renderer/refs-syntax.js';
import { formatDate, fillTemplate, askVars, splitTemplate, mergeProps, parseButton, buttonSource, listTemplates, STARTERS, CURSOR, templateMeta, withoutMeta, setMeta, communityItems, templateFileName } from '../src/renderer/page-templates.js';
import { htmlToMarkdown, looksLikeMarkdown, isCodeHtml } from '../src/renderer/page-paste.js';
import { toDocx, pdfOptions, pageCss } from '../src/renderer/page-docx.js';
import { markdownIt } from '../src/renderer/markdown.js';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import { createActionLog, perDoc } from '../src/renderer/history.js';
import { parseChartSpec, toSeries, sheetRange, chartSvg, specToText, setSpecKey, comboLines } from '../src/renderer/chart.js';

const fx = (f) => fs.readFileSync(new URL(`../test/fixture/${f}`, new URL('../', import.meta.url)), 'utf8');
let n = 0; const ok = (m) => { n++; console.log('  ✓', m); };
console.log('\nformats');

// board
const boardText = fx('System.board.md');
const parts = splitBoardDoc(boardText);
const model = parseBoard(parts.code); model.edges.forEach(applyEdgeStyle);
assert.equal(joinBoardDoc(parts, serializeBoard(model)), boardText); ok('board-md round-trip is byte-identical');
assert.equal(model.edges.find((e) => e.op === '..|>').line, 'dashed'); ok('board-md realization is dashed with a hollow triangle');
assert.equal(model.nodes.find((n) => n.id === 'Order').body.length, 5); ok('board-md class bodies keep members');
const auto = parseBoard('a -> b\nb -> c'); autoLayout(auto); assert(auto.nodes.every((x) => x.x != null)); ok('board-md auto layout places implicit nodes');

// sheet
const sheetText = fx('Budget.sheet.md');
const wb = parseWorkbook(sheetText);
assert.equal(serializeWorkbook(wb), sheetText); ok('sheet-md untouched workbook is byte-identical');
const wb2 = parseWorkbook(sheetText); wb2.filter((b) => b.type === 'sheet')[1].rows[1][1] = '475';
const out2 = serializeWorkbook(wb2);
assert(out2.includes(sheetText.split('## Rates')[0].trim())); assert(out2.includes('475')); ok('editing one sheet leaves the other sheets as written');
assert.equal(serializeWorkbook(parseWorkbook(out2)), out2); ok('sheet-md serialization is stable');
const ev = evaluator(wb.filter((b) => b.type === 'sheet')[0]);
assert.equal(ev.value(5, 7), 28050); assert.equal(ev.value(6, 7), 'Over budget'); ok('sheet-md formulas compute (SUM, IF, absolute refs)');
const rates = evaluator(wb.filter((b) => b.type === 'sheet')[1]); assert.equal(rates.value(1, 2), 600); ok('sheet-md VLOOKUP');
assert.equal(shiftFormula('=SUM(A1:B2)+$C$3', 2, 1), '=SUM(B3:C4)+$C$3'); ok('formula references shift, locked ones stay');
const cyc = evaluator({ rows: [['=B1', '=A1']] }); assert.equal(cyc.value(0, 0), '#CYCLE!'); ok('circular references are caught');
{
  const cases = [['42', 42], ["'42", '42'], ['TRUE', true], ["'TRUE", 'TRUE'], ["'=A1", '=A1'], ["'hello", "'hello"], ["''42", "'42"], ['&#32;x&#32;', ' x '], ['a&lt;br>b', 'a<br>b'], ['a<br>b', 'a\nb'], ['R&amp;amp;D', 'R&amp;D']];
  for (const [raw, want] of cases) assert.deepEqual(cellValue(raw), want, raw);
  for (const t of ['42', 'TRUE', '=A1', ' x ', '\ttab', 'a<br>b', 'a\nb', "'42", "'hello", 'R&amp;D', '&#169;', '']) { const w = writeText(t); assert.equal(t === '' ? '' : readCell(w).v, t, JSON.stringify(t)); assert.equal(w.trim(), w); }
  const ev2 = evaluator({ rows: [["'42", '=A1&"x"', '&#32;pad']] }); assert.equal(ev2.value(0, 0), '42'); assert.equal(ev2.value(0, 2), ' pad');
  ok('sheet-md cell text: apostrophe keeps text as text, entities keep blanks and a literal <br>');
}

// slides
const deckText = fx('Pitch.slides.md');
const deck = parseDeck(deckText);
assert(deck.slides.length >= 7); assert.equal(deck.slides[0].layout, 'title'); ok('slides-md parses slides and layouts');
assert.equal(deck.slides[3].layout, 'image-right'); ok('layout directives do not leak to the next slide');
{
  // a deck title with a colon, a quote or a $ is written as valid YAML and reads back the same
  for (const title of ['Q1: Results', 'Say "hi" \\ now', 'Cost $& plan', '#1 pick', '#\\\\ two', 'He said "hi"', "it's", '? odd', 'null', 'yes', '2026', 'Plain title']) {
    const raw = setGlobal('---\nmarp: true\n---\n', 'title', title);
    assert.equal(parseFrontmatter(raw + 'x').data.title, title, title);
    if (/[:#"'\\]|^\?|^(null|yes|\d+)$/.test(title)) assert.match(raw, /\ntitle: ".*"\n/, 'quoted: ' + title);
  }
  const only = '---\ntitle: Solo\n---\n';
  assert.equal(setGlobal(only, 'title', null), '', 'clearing the only key leaves no empty header');
  const cleared = joinDeck(setGlobal(only, 'title', null), ['\n## One', '\n## Two']);
  assert.equal(splitSlides(parseFrontmatter(cleared).body).length, 2, 'both slides survive');
  ok('a deck title with a colon, quote or $ is written as quoted YAML and reads back unchanged');
}
const fm = parseFrontmatter(deckText);
assert.equal(joinDeck(fm.raw, splitSlides(fm.body)), deckText); ok('slides-md split and join are byte-identical');
assert.match(setDirective('## A', 'layout', 'quote'), /<!-- layout: quote -->/); assert.match(setNotes('## A\n', 'Say hi'), /<!--\nSay hi\n-->/); ok('directives and notes are written as Marp comments');
{ // a slide is found again after the deck changed elsewhere (pending notes, a text box, narration: issue #82)
  const b = ['\n# A\n', '\n# B\n', '\n# C\n'];
  assert.equal(relocateSlide(b, ['\n# New\n', ...b], 1), 2); assert.equal(relocateSlide(b, [b[0], b[2]], 1), -1);
  assert.equal(relocateSlide(b, [b[0], '\n# B\n\nmore\n', b[2]], 1), 1); assert.equal(relocateSlide(b, ['\n# X\n', '\n# B\n\nmore\n'], 1), 1);
  assert.equal(relocateSlide(b, [b[2], b[0], b[1]], 1), 2); assert.equal(relocateSlide(b, b, 5), -1);
  ok('relocateSlide finds a slide by its text, its place or its heading, and says when it is gone');
}
assert.match(deck.slides[1].notes, /problem/); ok('HTML comments become speaker notes');

// placed objects (slides-md v2)
const last = deck.slides[deck.slides.length - 1];
assert.equal(last.objects.length, 3); assert.deepEqual(last.objects.map((o) => o.kind), ['box', 'shape', 'image']); ok('slides-md finds boxes, shapes and positioned images, ignoring code fences');
assert.deepEqual(last.objects.map((o) => o.id), ['claim', 'dot', null]); assert.equal(geometry(last.objects[0]).w, 520); ok('objects keep ids and geometry');
assert.match(last.objects[0].body, /::: note/); assert.doesNotMatch(last.content, /Placed text/); assert.match(last.content, /Placed objects/); ok('nested containers stay in the box and flow text excludes objects');
const moved = setObjectAttrs(last.src, 'claim', { x: 100, y: 210.5 });
const before = last.src.split('\n'), after = moved.split('\n');
assert.equal(after.length, before.length); assert.equal(after.filter((l, i) => l !== before[i]).length, 1); assert.match(moved, /::: box #claim x=100 y=210.5 w=520 h=240 fill=#f2f2f2 radius=12/); ok('moving an object rewrites only its opener line');
assert.equal(setObjectAttrs(last.src, 'claim', { x: 80 }), last.src); ok('setting an unchanged value is a no-op');
assert.match(setObjectAttrs(last.src, 2, { w: 300, rotate: 15 }), /\{x=960 y=200 w=300 h=240 crop=0,0,1,.8 rotate=15\}/); ok('images take geometry in curly braces, new attributes append');
assert.doesNotMatch(setObjectAttrs(last.src, 'dot', { fill: null }), /fill=#111/); ok('null removes an attribute');
assert.equal(scanObjects(removeObject(last.src, 'dot')).length, 2); assert.equal(scanObjects(addObject(last.src, `::: box #${nextId(last.src)} x=0 y=0\nHi\n:::`)).length, 4); ok('objects can be added and removed');
assert.equal(setMany(last.src, [['claim', { x: 1 }], ['dot', { x: 2 }]]).split('\n').filter((l, i) => l !== before[i]).length, 2); ok('a group move changes one line per object');
const chunks = splitSlides(fm.body); chunks[chunks.length - 1] = setObjectAttrs(chunks[chunks.length - 1], 'claim', { x: 100 });
const edited = joinDeck(fm.raw, chunks); assert.equal(edited.split('\n').length, deckText.split('\n').length); assert.equal(deckText.split('\n').filter((l, i) => l !== edited.split('\n')[i]).length, 1); ok('an edit in a slide leaves every other slide byte-identical');

// arrange
const A = scanObjects('::: box #a x=10 y=10 w=100 h=50\n:::\n\n::: box #b x=300 y=80 w=200 h=50 z=2\n:::\n\n::: box #c x=700 y=30 w=100 h=100 lock=true group=g1\n:::\n');
assert.deepEqual(alignPatches(A, [0, 1], 'left', { width: 1280, height: 720 }), [[1, { x: 10 }]]); assert.deepEqual(alignPatches(A, [0], 'center', { width: 1280, height: 720 }), [[0, { x: 590 }]]); ok('align to the selection, or to the slide for one object');
const D = distributePatches(A, [0, 1, 2], 'h'); assert.deepEqual(D, [[1, { x: 305 }]]); assert.deepEqual(distributePatches(A, [0, 1], 'h'), []); ok('distribute spreads three or more objects evenly');
assert.deepEqual(zPatches(A, [0], 'front'), [[0, { z: 3 }]]); assert.deepEqual(zPatches(A, [1], 'back'), [[1, { z: -1 }]]); ok('stacking order writes z');
assert(locked(A[2])); assert.equal(groupOf(A[2]), 'g1'); assert.equal(nextGroup(A), 'group-1'); ok('lock and group are plain attributes');
assert.equal(retarget('::: box #a x=10 y=10 w=100 h=50\nHi\n:::', '::: box #a x=0 y=0\n:::'), '::: box #box-1 x=34 y=34 w=100 h=50\nHi\n:::'.replace('#box-1', '#' + nextId('::: box #a x=0 y=0\n:::'))); ok('pasting offsets the copy and gives it a new id');

// text in boxes
assert(inlineSafe('### Title\n- one\n- two\n\n**bold** and *italic* and [a link](https://x.y)')); assert(!inlineSafe('text\n::: note\nx\n:::')); assert(!inlineSafe('![i](a.png)')); assert(!inlineSafe('```js\nx\n```')); assert(!inlineSafe('<b>x</b>')); ok('inline text editing refuses bodies it could not round-trip');
const T = '::: box #a x=1 y=1 w=100 h=50\nOld\n:::\n\n::: box #b x=2 y=2 w=100 h=50\nKeep\n:::\n';
const T2 = setObjectBody(T, 'a', '## New\n- a\n- b'); assert.equal(scanObjects(T2).length, 2); assert.equal(scanObjects(T2)[1].body, 'Keep'); assert.equal(scanObjects(T2)[0].body, '## New\n- a\n- b'); ok('writing a box body leaves the other objects alone');
assert.deepEqual(textStyle({ font: 'serif', size: '40', align: 'center', line: '1.4', valign: 'middle' }), ['font-family:Georgia, "Times New Roman", serif', 'font-size:40px', 'text-align:center', 'line-height:1.4', 'justify-content:center']); ok('text attributes become CSS');

// board ports on the source side
{ const bm = parseBoard('a: rect @0,0\nb: rect @200,0\na.right -> b.left'); assert.equal(bm.nodes.length, 2); assert.equal(bm.edges[0].from, 'a'); assert.equal(bm.edges[0].fromPort, 'right'); ok('a port on the source of an edge is not read as a new node'); }

// references between documents
const files = ['Roadmap.md', 'Budget.sheet.md', 'Pitch.slides.md', 'System.board.md', 'Projects/Meeting notes.md', 'Projects/Pricing ideas.md'];
const roadmap = fx('Roadmap.md');
const R = findRefs(roadmap); assert.deepEqual(R.filter((r) => r.kind === 'value').map((r) => r.target + '#' + r.part), ['Budget.sheet#Costs!H6', 'Budget.sheet#Costs!H7', 'Pitch.slides#1']);
assert.equal(R.filter((r) => r.kind === 'embed').length, 3); assert.equal(findRefs('`{{X#1}}`\n```\n[[Y]]\n```').length, 0); ok('references are found outside code');
assert.equal(resolveTarget('Budget.sheet', files), 'Budget.sheet.md'); assert.equal(resolveTarget('Budget', files), 'Budget.sheet.md'); assert.equal(resolveTarget('Pricing ideas', files, 'Projects/Meeting notes.md'), 'Projects/Pricing ideas.md'); assert.equal(resolveTarget('/Budget.sheet.md', files), 'Budget.sheet.md'); assert.equal(resolveTarget('Nope', files), null); ok('targets resolve by name, type, path and folder');
const env = { files, from: 'Roadmap.md', read: async (p) => fx(p) };
const total = await resolveRef('Budget.sheet#Costs!H6', env); assert.equal(total.kind, 'sheet'); assert.match(total.value, /28[.,\s]?050/);
assert.equal((await resolveRef('Budget.sheet#Costs!H7', env)).value, 'Over budget'); assert.match((await resolveRef('Budget.sheet#Costs!A1:H5', env)).html, /<table class="ref-table">.*Engineering/); ok('sheet references give formatted cell values and range tables');
assert.equal((await resolveRef('Pitch.slides#1', env)).value, 'Folio'); assert.match((await resolveRef('System.board', env)).html, /<svg class="ref-board"/); assert.match((await resolveRef('System.board#api', env)).value, /Orders API/); ok('slide titles and boards resolve');
assert.match((await resolveRef('Roadmap#Linked results', env)).value, /Linked results/); await assert.rejects(resolveRef('Budget.sheet#Nope!A1', env), /no sheet named Nope/); await assert.rejects(resolveRef('Missing#x', env), /not found/); ok('page sections resolve and errors explain what is missing');
const meeting = fx('Projects/Meeting notes.md');
const movedRefs = rewriteRefs(meeting, 'Projects/Meeting notes.md', 'Budget.sheet.md', 'Finance/Plan 2027.sheet.md', files);
assert.match(movedRefs, /\[\[Plan 2027\.sheet#Costs!H6\|the total\]\]/); assert.match(movedRefs, /\{\{\/Finance\/Plan 2027\.sheet\.md#Costs!H6\}\}/);
assert.equal(movedRefs.split('\n').filter((l, i) => l !== meeting.split('\n')[i]).length, 1); ok('renaming a document rewrites only the references to it, in the style they were written');
{
  const { loadExternals } = await import('../src/renderer/refs.js');
  const { formulaRefs, evaluator: ev2, parseWorkbook: pw } = await import('../src/renderer/sheet-core.js');
  const calc = '## Plan\n\n| A | B |\n| --- | --- |\n| Budget | ={{Budget.sheet#Costs!H6}} |\n| Double | =B2*2 |\n| Q1 sum | =SUM({{Budget.sheet#Costs!D2:D5}}) |\n| Missing | ={{Nope#A1}} |\n';
  assert.deepEqual(formulaRefs(calc), ['Budget.sheet#Costs!H6', 'Budget.sheet#Costs!D2:D5', 'Nope#A1']);
  const ext = await loadExternals(calc, { files, from: 'Calc.sheet.md', read: async (p) => fx(p), seen: ['Calc.sheet.md'] });
  const e2 = ev2(pw(calc).find((b) => b.type === 'sheet'), { external: ext });
  assert.equal(e2.value(1, 1), 28050); assert.equal(e2.value(2, 1), 56100); assert.equal(e2.value(3, 1), 6690); assert.equal(e2.value(4, 1), '#REF!');
  ok('sheet formulas can use values and ranges from other documents');
  const loop = { 'A.sheet.md': '## S\n\n| x |\n| --- |\n| ={{B.sheet#S!A2}} |\n', 'B.sheet.md': '## S\n\n| x |\n| --- |\n| ={{A.sheet#S!A2}} |\n' };
  const extA = await loadExternals(loop['A.sheet.md'], { files: Object.keys(loop), from: 'A.sheet.md', read: async (p) => loop[p], seen: ['A.sheet.md'] });
  assert.equal(ev2(pw(loop['A.sheet.md']).find((b) => b.type === 'sheet'), { external: extA }).value(1, 0), '#REF!'); ok('a reference loop between sheets is reported, not followed forever');
}

// inserted objects: lines, connectors, icons, media
{
  const ins = deck.slides.find((x) => x.title === 'Inserted objects');
  assert.deepEqual(ins.objects.map((o) => o.kind), ['shape', 'shape', 'line', 'line', 'icon', 'media']); ok('lines, icons and media are placed objects');
  const byId = Object.fromEntries(ins.objects.filter((o) => o.id && o.kind !== 'line').map((o) => [o.id, geometry(o)]));
  assert.deepEqual(linePoints(ins.objects[2], byId), [[360, 320], [760, 360]]); ok('a connector runs between the facing sides of its two objects');
  assert.deepEqual(linePoints(ins.objects[3], byId), [[120, 560], [520, 560]]); assert.equal(linePath([[0, 0], [10, 10]], 'elbow'), 'M0,0 L5,0 L5,10 L10,10'); ok('free lines use x y w h, elbow routes bend once');
  const moved = setObjectAttrs(ins.src, 'a', { y: 100 }); const d2 = parseDeck(joinDeck(fm.raw, [moved]));
  const s2 = d2.slides[0]; const by2 = Object.fromEntries(s2.objects.filter((o) => o.id && o.kind !== 'line').map((o) => [o.id, geometry(o)]));
  assert.deepEqual(linePoints(s2.objects[2], by2)[0], [360, 160]); assert.equal(moved.split('\n').filter((l, i) => l !== ins.src.split('\n')[i]).length, 1); ok('moving an object moves its connector without rewriting the connector');
}

// format (P6)
assert.equal(fillCss('#f2f2f2'), '#f2f2f2'); assert.equal(fillCss('linear(#111,#888,45)'), 'linear-gradient(45deg, #111, #888)'); assert.equal(fillCss('radial(#fff,#000)'), 'radial-gradient(circle, #fff, #000)');
assert.equal(fillCss('red;background:url(x)'), null); assert.equal(safeColor('expression(alert(1))'), null); ok('fills accept colours and gradients and refuse anything else');
assert.match(fillSvg('linear(#111,#888,90)', 'g1').defs, /<linearGradient id="g1" x1="0" y1="0.5" x2="1" y2="0.5">/); assert.equal(fillSvg('linear(#111,#888,90)', 'g1').fill, 'url(#g1)'); ok('shapes get SVG gradients');
assert.deepEqual(adjustCss('brightness:1.2,grayscale:1,blur:3,evil:9,contrast:99'), ['brightness(1.2)', 'grayscale(1)', 'blur(3px)', 'contrast(3)']); ok('picture adjustments are clamped and filtered');
assert.deepEqual(frameCss({ kind: 'box', attrs: { shadow: 'soft', border: '2', stroke: '#333', dash: 'true' } }), ['filter:drop-shadow(0 6px 18px rgba(0,0,0,.18))', 'border:2px dashed #333']); assert.deepEqual(frameCss({ kind: 'image', attrs: { mask: 'circle' } }), ['clip-path:circle(50% at 50% 50%)']); ok('shadows, borders and picture masks');
assert.equal(replaceImageSrc('![Cover](assets/a.png "t"){x=1 y=2 w=3 h=4}', 0, 'assets/b.png'), '![Cover](assets/b.png "t"){x=1 y=2 w=3 h=4}'); ok('replacing a picture keeps its alt text, title and geometry');
{
  const blk = pathBlock('p1', [[100, 100], [300, 100], [200, 300]], ' closed=true'); assert.equal(blk, '::: path #p1 x=100 y=100 w=200 h=200 points="0,0 1,0 0.5,1" closed=true :::');
  const [o] = scanObjects(blk); assert.equal(o.kind, 'path'); assert.deepEqual(parsePoints(o.attrs.points), [[0, 0], [1, 0], [0.5, 1]]); ok('free shapes store points relative to their box');
  assert.equal(pointsPath([[0, 0], [1, 0], [0.5, 1]], true, false), 'M0,0 L1,0 L0.5,1 Z'); assert.match(pointsPath([[0, 0], [1, 0], [0.5, 1]], true, true), /^M0,0 C/); ok('points become straight or smooth paths');
  assert.equal(simplify([[0, 0], [1, 0.1], [2, 0], [3, 0.1], [10, 0]], 1).length, 2); assert(simplify(Array.from({ length: 41 }, (_, i) => [Math.sin((i / 40) * 2 * Math.PI) * 60, Math.cos((i / 40) * 2 * Math.PI) * 60]), 2.5).length >= 6); ok('drawn strokes are simplified, closed loops keep their shape');
  assert.equal(polygonsBlock('m', [[[[0, 0], [100, 0], [100, 50], [0, 50], [0, 0]]]]), '::: path #m x=0 y=0 w=100 h=50 d="M0,0L1,0L1,1L0,1L0,0Z" :::'); ok('merged outlines become an even-odd path');
}

// themes, masters and templates (P7)
{
  const { parseDeck: pd, setGlobal: sg, SIZES: SZ } = await import('../src/renderer/slides-core.js');
  const brand = fx('Brand.slides.md'), report = fx('Report.slides.md');
  const r0 = pd(report); assert.equal(r0.masters.length, 1); assert.equal(r0.shown.length, 2); assert.deepEqual(r0.slides.map((x) => x.number), [null, 1, 2]); ok('master slides are not numbered or shown');
  const r = pd(report, { template: brand });
  assert.equal(r.theme, 'paper'); assert.equal(r.global.accent, '#0a5c36'); assert.equal(r.global['heading-font'], 'Georgia'); assert.equal(r.global.title, 'Quarterly report'); ok('a template deck gives its theme and tokens, the deck keeps its own title');
  assert.deepEqual(r.masters.map((m) => [m.master, !!m.fromTemplate]), [['all', true], ['title', false]]); ok('masters come from the template and from the deck');
  assert.equal(r.slides[1].layout, 'title'); assert.deepEqual(SZ['1:1'], [1080, 1080]); assert.deepEqual(pd('---\nsize: 9:16\n---\n\n# x').width, 720); ok('slide sizes include square, portrait and A4');
  assert.equal(sg('---\nmarp: true\naccent: #111\n---\n', 'accent', null), '---\nmarp: true\n---\n'); assert.equal(sg('---\nmarp: true\n---\n', 'heading-font', 'Georgia'), '---\nmarp: true\nheading-font: Georgia\n---\n'); ok('front matter keys are set and removed');
}

// slide management (P8)
{
  const { parseDeck: pd, setFlag, addComment, removeComment, sectionsOf } = await import('../src/renderer/slides-core.js');
  const { checkDeck, contrast } = await import('../src/renderer/slides-a11y.js');
  const t = '---\nmarp: true\n---\n\n<!-- section: Intro -->\n# Hello\n\n---\n\n<!-- hidden -->\n## Secret\n\n<!-- comment (Ana, 2026-11-19): Tighten this -->\n\n---\n\n<!-- section: Results -->\n## Numbers\n\n<!--\nSpeaker note\n-->\n';
  const d = pd(t);
  assert.deepEqual(d.slides.map((x) => [x.hidden, x.section]), [[false, 'Intro'], [true, null], [false, 'Results']]); assert.deepEqual(d.shown.map((x) => x.index), [0, 2]); assert.deepEqual(d.slides.map((x) => x.number), [1, 2, 3]); ok('hidden slides keep their number and are left out of the show');
  assert.deepEqual(sectionsOf(d).map((x) => [x.name, x.slides]), [['Intro', [0, 1]], ['Results', [2]]]); ok('sections run until the next section');
  assert.deepEqual(d.slides[1].comments.map((c) => [c.author, c.date, c.text]), [['Ana', '2026-11-19', 'Tighten this']]); assert.equal(d.slides[1].notes, ''); assert.equal(d.slides[2].notes, 'Speaker note'); ok('comments are not speaker notes');
  const c1 = addComment('## X\n', { author: 'Bo', date: '2026-11-20', text: 'Line one\nline --> two' }); assert.equal(c1, '## X\n\n<!-- comment (Bo, 2026-11-20): Line one line —> two -->\n');
  assert.equal(removeComment(c1, 0), '## X\n'); assert.equal(setFlag('## X\n', 'hidden', true), '<!-- hidden -->\n## X\n'); assert.equal(setFlag('<!-- hidden -->\n## X\n', 'hidden', false), '## X\n'); ok('comments and flags are added and removed as single lines');
  assert.equal(Math.round(contrast('#000000', '#ffffff')), 21); assert(contrast('#777777', '#ffffff') < 4.5);
  const bad = pd('---\nmarp: true\nink: "#aaaaaa"\n---\n\nNo title here\n\n![](a.png)\n\n::: box #tiny x=0 y=0 w=100 h=40 size=12 color=#cccccc fill=#ffffff\nhello\n:::\n\n---\n\n## Same\n\n---\n\n## Same\n');
  const kinds = checkDeck(bad).map((x) => x.kind).sort(); assert.deepEqual(kinds, ['alt', 'contrast', 'contrast', 'contrast', 'contrast', 'duplicate', 'duplicate', 'size', 'title']);
  ok('the accessibility checker finds missing titles, picture descriptions, low contrast, tiny text and duplicate titles');
}

// pages: lossless Markdown in the page editor (with a DOM, as in the app: TipTap reads inline HTML only when it has one)
{
  const win = new Window(); win.document.write('<!DOCTYPE html><html><body></body></html>');
  Object.assign(globalThis, { window: win, document: win.document, DOMParser: win.DOMParser });
  const ext = pageExtensions(); const schema = getSchema(ext);
  const codec = createPageCodec(new MarkdownManager({ extensions: ext, markedOptions: { gfm: true } }));
  const open = (text) => { const m = codec.load(text); const doc = schema.nodeFromJSON(m.json); assert(codec.bind(m, doc)); return { m, doc, kids: Array.from({ length: doc.childCount }, (_, i) => doc.child(i)) }; };
  const withKids = (kids) => schema.node('doc', null, kids);
  const para = (t) => schema.node('paragraph', null, t ? [schema.text(t)] : []);
  const corpus = fs.readdirSync(new URL('../test/fixture/pages/', new URL('../', import.meta.url))).filter((f) => f.endsWith('.md'));
  assert(corpus.length >= 6);
  for (const f of corpus) {
    const text = fx('pages/' + f);
    const { m, doc, kids } = open(text);
    assert.equal(codec.save(m, doc), text, `${f}: opening and saving changes nothing`);
    // edit each rich paragraph in turn: only its own text may change
    m.blocks.forEach((b, k) => {
      if (b.raw || b.count !== 1 || kids[m.first[k]].type.name !== 'paragraph') return;
      const next = kids.slice(); next[m.first[k]] = para('Edited.');
      const head = text.slice(0, text.indexOf(b.src)), tail = text.slice(text.indexOf(b.src) + b.src.length);
      assert.equal(codec.save(m, withKids(next)), head + 'Edited.' + tail, `${f}: editing block ${k} touches only that block`);
    });
  }
  ok(`page corpus (${corpus.length} files): opening is byte-identical, editing a paragraph rewrites only that paragraph`);

  { // a CRLF page stays CRLF: what the editor writes (an edited, inserted or re-serialized block) uses the page's line ending
    const page = '# Title\r\n\r\nFirst para.\r\n\r\n- one\r\n- two\r\n\r\nLast para.\r\n';
    const { m, doc, kids } = open(page);
    assert.equal(codec.save(m, doc), page, 'opening a CRLF page changes nothing');
    const edited = kids.slice(); edited[1] = para('First edited.');
    assert.equal(codec.save(m, withKids(edited)), page.replace('First para.', 'First edited.'));
    const added = [...kids.slice(0, 3), para('Inserted.'), ...kids.slice(3)];
    assert.equal(codec.save(m, withKids(added)), page.replace('- two\r\n\r\n', '- two\r\n\r\nInserted.\r\n\r\n'));
    const tail = [...kids, para('New last.')];
    assert.equal(codec.save(m, withKids(tail)), page + '\r\nNew last.\r\n');
    m.orig = null; const all = codec.save(m, withKids(kids.map((k) => schema.nodeFromJSON(k.toJSON()))));
    assert.ok(!/(^|[^\r])\n/.test(all), 'an unbound save writes CRLF too: ' + JSON.stringify(all));
    // an edited fenced code block keeps its own fence and info string, and the page's CRLF inside and around it
    const fenced = '# Code\r\n\r\n~~~~js title="a.js"\r\nconst a = 1;\r\n~~~~\r\n\r\nAfter.\r\n';
    const fc = open(fenced); const at = fc.kids.findIndex((x) => x.type.name === 'codeBlock'); assert(at >= 0);
    const ek = fc.kids.map((x, i) => (i === at ? schema.node('codeBlock', x.attrs, [schema.text('const a = 2;\nconst b = 3;')]) : x));
    assert.equal(codec.save(fc.m, withKids(ek)), fenced.replace('const a = 1;\r\n', 'const a = 2;\r\nconst b = 3;\r\n'));
    // a page with mixed endings is not converted: the editor's own text keeps LF, as before
    const mixed = '# T\r\n\r\nA.\n\nB.\r\n';
    const mx = open(mixed); const e2 = mx.kids.slice(); e2[1] = para('A2.');
    assert.equal(codec.save(mx.m, withKids(e2)), '# T\n\nA2.\n\nB.\r\n');
  }
  ok('a CRLF page keeps CRLF when a paragraph is edited, inserted or the page is written whole');

  // W2-B: a date mention with a time, an end or a reminder is plain text after the day link: lossless, editable, and rewriting
  // the paragraph writes the same characters back (Folio writes →; a hand-typed -> is read, see FORMATS.md)
  {
    const page = '# Dates\n\nCall Ada [[2026-12-01]]{09:00 remind 30m} about **budget**.\n\n- [ ] Trip [[2026-12-03]]{→ 2026-12-05} and [[2026-12-01]]{09:00 → 10:30 remind}\n- [ ] Rent [[2026-12-01]]{remind 1d} [status:: Doing]\n\nNot a tail: [[2026-12-07]]{see notes} and [[Plan]]{x}.\n';
    const { m, doc, kids } = open(page);
    assert.equal(codec.save(m, doc), page); assert(!m.blocks.some((b) => b.raw), 'every block stays editable');
    m.orig = null; assert.equal(codec.save(m, withKids(kids.map((k) => schema.nodeFromJSON(k.toJSON())))), page, 'serializing every block again gives the same text');
    const next = kids.slice(); next[1] = para('Call Ada [[2026-12-01]]{09:30 remind 1h} about it.');
    const o2 = open(page); assert.equal(codec.save(o2.m, withKids([o2.kids[0], next[1], ...o2.kids.slice(2)])), page.replace('[[2026-12-01]]{09:00 remind 30m} about **budget**.', '[[2026-12-01]]{09:30 remind 1h} about it.'));
    const h = markdownIt.render('Due [[2026-12-01]]{09:00 remind 30m} and [[2026-12-07]]{see}');
    assert(h.includes('wikilink-date is-remind') && h.includes('9:00') && !h.includes('remind 30m') && h.includes('{see}'), h);
    ok('date mentions with time, end and reminder round-trip byte for byte, edit as text, and read as one date in the Read view');
  }

  const obs = open(fx('pages/obsidian.md'));
  assert(!obs.m.blocks.some((b) => b.raw)); ok('an Obsidian page (footnotes, maths, callouts, comments) is fully editable');
  const html = open(fx('pages/html.md')).m.blocks.filter((b) => b.raw).map((b) => b.src);
  assert(!html.some((s) => s.startsWith('<details>')) && html.some((s) => s.startsWith('<!--')) && html.some((s) => s.includes('<kbd>')));
  ok('HTML the editor cannot hold becomes raw blocks instead of being rewritten; <details> is a toggle');
  const st = open(fx('pages/structure.md'));
  assert(!st.m.blocks.some((b) => b.raw), st.m.blocks.filter((b) => b.raw).map((b) => b.src).join('|'));
  const kinds = new Set(); st.doc.descendants((n) => { kinds.add(n.type.name + (n.attrs?.heading ? n.attrs.heading : '')); });
  for (const k of ['breadcrumb', 'toc', 'blockquote', 'details', 'details2', 'columns', 'column', 'pageBreak']) assert(kinds.has(k), k);
  ok('toggles, toggle headings, columns, contents, breadcrumb, page breaks and callouts are editable blocks');
  { // wave 3: more than five columns are an editable block (up to eight), round-trip byte for byte; nine stay as written
    const cols = (n) => `:::: columns\n${Array.from({ length: n }, (_, i) => `::: column\nC${i + 1}\n:::`).join('\n')}\n::::\n`;
    for (const n of [6, 8]) { const o = open(cols(n)); assert(!o.m.blocks.some((b) => b.raw), String(n)); assert.equal(o.kids[0].type.name, 'columns'); assert.equal(o.kids[0].childCount, n); assert.equal(codec.save(o.m, o.doc), cols(n)); }
    const six = open(cols(6)); const c = six.kids[0]; const next = c.copy(c.content.replaceChild(5, schema.node('column', null, [para('Changed')])));
    assert.equal(codec.save(six.m, withKids([next])), cols(6).replace('C6', 'Changed'));
    const nine = open(cols(9)); assert(nine.m.blocks[0].raw); assert.equal(codec.save(nine.m, nine.doc), cols(9));
    ok('six to eight columns are editable and round-trip; an edit rewrites only that row; nine columns stay as written');
  }
  { // wave 3: text direction per block, {dir=rtl} after a paragraph (with alignment {align=right dir=rtl}) or a heading
    const src = '# Title\n\nمرحبا بالعالم\n{dir=rtl}\n\nשלום\n{align=center dir=rtl}\n\n## כותרת {dir=rtl}\n\nCentred\n{align=center}\n\nPlain line\n';
    const o = open(src); assert(!o.m.blocks.some((b) => b.raw), o.m.blocks.filter((b) => b.raw).map((b) => b.src).join('|'));
    assert.deepEqual(o.kids.map((k) => [k.attrs.dir ?? null, k.attrs.textAlign ?? null]), [[null, null], ['rtl', null], ['rtl', 'center'], ['rtl', null], [null, 'center'], [null, null]]);
    assert.equal(codec.save(o.m, o.doc), src);
    const k = o.kids.slice(); k[5] = k[5].type.create({ ...k[5].attrs, dir: 'rtl' }, k[5].content);
    assert.equal(codec.save(o.m, withKids(k)), src.replace('Plain line\n', 'Plain line\n{dir=rtl}\n'));
    const k2 = o.kids.slice(); k2[1] = k2[1].type.create({ ...k2[1].attrs, dir: null }, k2[1].content);
    assert.equal(codec.save(o.m, withKids(k2)), src.replace('مرحبا بالعالم\n{dir=rtl}', 'مرحبا بالعالم'));
    const h = markdownIt.render(src); assert.match(h, /<p dir="rtl"[^>]*>مرحبا/); assert.match(h, /<p data-align="center" dir="rtl"[^>]*>שלום/); assert.match(h, /<h2[^>]*dir="rtl"[^>]*>כותרת<\/h2>/); assert.doesNotMatch(h, /\{dir=/);
    assert.equal(portableMarkdown(src), '# Title\n\nمرحبا بالعالم\n\nשלום\n\n## כותרת\n\nCentred\n\nPlain line\n');
    assert.equal(portableMarkdown(src.replace(/\n/g, '\r\n')), '# Title\n\nمرحبا بالعالم\n\nשלום\n\n## כותרת\n\nCentred\n\nPlain line\n'.replace(/\n/g, '\r\n'));
    ok('text direction {dir=rtl} (alone or with {align=…}) round-trips, edits only its block, reads in the Read view and leaves portable Markdown');
  }
  { // wave 3: a bookmark's fetched title and description are the link's text and Markdown title
    const src = '# Title\n\n[https://site.com/a](https://site.com/a)\n';
    const o = open(src); const s = o.kids[1].type.schema; const link = o.kids[1].firstChild.marks.find((m) => m.type.name === 'link');
    const k = o.kids.slice(); k[1] = k[1].type.create(k[1].attrs, s.text('Site page', [s.marks.link.create({ ...link.attrs, title: 'What it is about' })]));
    const out = codec.save(o.m, withKids(k)); assert.equal(out, '# Title\n\n[Site page](https://site.com/a "What it is about")\n');
    const back = open(out); assert.equal(codec.save(back.m, back.doc), out); assert.equal(back.kids[1].firstChild.marks.find((m) => m.type.name === 'link').attrs.title, 'What it is about');
    ok('a bookmark with its fetched title and description is written [Title](url "Description") and round-trips');
  }
  { // wave 3: who suggested a change ([suggested] tag) and a comment on the page (a thread alone on its line) round-trip
    const src = '# Title\n\n{>>Ada, 2026-11-29 10:00: Overall fine<<}\n\nOne {--old--}{++new++}{>>Bob, 2026-11-29 11:00: [suggested]<<} two {==x==}{>>Cy, 2026-11-29 12:00: Why?<<}.\n';
    const o = open(src); assert(!o.m.blocks.some((b) => b.raw)); assert.equal(codec.save(o.m, o.doc), src);
    const items = docReview(o.doc).filter((x) => x.kind !== 'hl');
    assert.deepEqual(items.map((x) => [x.kind, x.author || x.comments?.[0].author, x.date || '', !!x.page]), [['thread', 'Ada', '', true], ['del', 'Bob', '2026-11-29 11:00', false], ['ins', 'Bob', '2026-11-29 11:00', false], ['thread', 'Cy', '', false]]);
    let st = EditorState.create({ doc: o.doc }); const ins = docReview(st.doc).find((x) => x.kind === 'ins'); st = st.apply(settle(st, ins, true));
    assert.equal(codec.save(o.m, st.doc), src.replace('{--old--}{++new++}{>>Bob, 2026-11-29 11:00: [suggested]<<}', '{--old--}{>>Bob, 2026-11-29 11:00: [suggested]<<}new')); // the deletion is still open: the tag now follows it
    assert.equal(acceptCm(src, src.indexOf('{++')), src.replace('{--old--}{++new++}{>>Bob, 2026-11-29 11:00: [suggested]<<}', '{--old--}{>>Bob, 2026-11-29 11:00: [suggested]<<}new'));
    assert.equal(acceptCm(src), src.replace('{--old--}{++new++}{>>Bob, 2026-11-29 11:00: [suggested]<<}', 'new')); assert.equal(rejectCm(src), src.replace('{--old--}{++new++}{>>Bob, 2026-11-29 11:00: [suggested]<<}', 'old'));
    assert.equal(rejectCm(src, src.indexOf('{++')), src.replace('{++new++}', '')); // the deletion is still open: the tag stays and names it
    { let s2 = EditorState.create({ doc: o.doc }); const one = docReview(s2.doc).find((x) => x.kind === 'ins'); s2 = s2.apply(settle(s2, one, false)); const left = docReview(s2.doc).find((x) => x.kind === 'del'); assert.equal(left.author, 'Bob'); } // in the editor too
    assert.equal(acceptCm('a {++b++}{>>Bob, 2026-11-29 11:00: [suggested]<<} c {--d--}{>>Ann, 2026-11-29 12:00: [suggested]<<}.\n'), 'a b c .\n');
    { const { openThreads: ot } = await import('../src/main/critic-text.js'); assert.deepEqual(ot('x {==y==}{>>A, 2026-11-29 10:00: Q<<}{>>B, 2026-11-29 10:01: [resolved]<<}{>>C, 2026-11-29 10:02: 👍🏽<<}\n'), []); } // a skin-tone reaction after [resolved] keeps it resolved
    const h = markdownIt.render(src); assert.doesNotMatch(h, /\[suggested\]/);
    const { openThreads } = await import('../src/main/critic-text.js');
    assert.deepEqual(openThreads(src).map((t) => [t.text, t.page, t.quote]), [['Overall fine', true, ''], ['Why?', false, 'x']]);
    ok('a [suggested] tag names who suggested the changes before it and goes with them; a thread alone on its line is a page comment; both round-trip');
  }
  { // F1: formatting in a toggle title is written as inline HTML inside <summary> and comes back as marks
    const lit = '<details>\n<summary>**Bold** title</summary>\n\nBody text\n\n</details>\n';
    const l = open(lit); assert.equal(l.kids[0].child(0).textContent, '**Bold** title'); assert.equal(codec.save(l.m, l.doc), lit);
    const t = '<details>\n<summary>Plain <strong>bold <em>both</em></strong> <a href="https://x.org/?a=1&amp;b=2">link</a> <code>a&lt;b</code> <s>x</s></summary>\n\nBody text\n\n</details>\n';
    const o = open(t); const sum = o.kids[0].child(0);
    assert.deepEqual(sum.content.content.map((x) => [x.text, x.marks.map((mk) => mk.type.name).join('+')]), [['Plain ', ''], ['bold ', 'bold'], ['both', 'bold+italic'], [' ', ''], ['link', 'link'], [' ', ''], ['a<b', 'code'], [' ', ''], ['x', 'strike']]);
    assert.equal(sum.child(4).marks[0].attrs.href, 'https://x.org/?a=1&b=2'); assert.equal(codec.save(o.m, o.doc), t);
    // a mark added in the editor (what the bubble menu does) is saved, and loads back as the same mark
    const { bold, italic } = schema.marks;
    const mk = (title, h = 0) => schema.nodes.details.create({ heading: h }, [schema.nodes.detailsSummary.create(null, title), schema.nodes.detailsContent.create(null, [para('Body text')])]);
    const edited = open(lit); const doc2 = withKids([mk([schema.text('Bold', [bold.create()]), schema.text(' title <em> & &amp;')])]);
    const saved = codec.save(edited.m, doc2); assert.equal(saved, '<details>\n<summary><strong>Bold</strong> title &lt;em> & &amp;amp;</summary>\n\nBody text\n\n</details>\n');
    const back = open(saved); assert.equal(back.kids[0].child(0).textContent, 'Bold title <em> & &amp;'); assert.deepEqual(back.kids[0].child(0).child(0).marks.map((x) => x.type.name), ['bold']); assert.equal(codec.save(back.m, back.doc), saved);
    const cm = codec.save(edited.m, withKids([mk([schema.text('B', [bold.create()]), schema.text(' <!-- note --> 1 < 2')])])); assert.equal(cm, '<details>\n<summary><strong>B</strong> &lt;!-- note --> 1 &lt; 2</summary>\n\nBody text\n\n</details>\n');
    { const b2 = open(cm); assert.equal(b2.kids[0].child(0).textContent, 'B <!-- note --> 1 < 2'); assert.equal(codec.save(b2.m, b2.doc), cm); assert.doesNotMatch(markdownIt.render(cm), /<!-- note/); }
    const hd = codec.save(edited.m, withKids([mk([schema.text('Big', [italic.create()])], 2)])); assert.equal(hd, '<details>\n<summary><h2><em>Big</em></h2></summary>\n\nBody text\n\n</details>\n');
    assert.equal(open(hd).kids[0].child(0).child(0).marks[0].type.name, 'italic');
    // hand-written HTML Folio would write differently stays literal text, byte for byte
    for (const raw of ['<em><strong>x</strong></em> y', '<strong>open', '<b>old</b> tag', 'a < b &lt; <strong>c</strong>', '<a>bare</a> <strong>c</strong>']) { const x = `<details>\n<summary>${raw}</summary>\n\nBody text\n\n</details>\n`; const r = open(x); assert.equal(codec.save(r.m, r.doc), x, raw); }
    const { markdownIt: mdi } = await import('../src/renderer/markdown.js'); assert.match(mdi.render(t), /<summary>Plain <strong>bold <em>both<\/em><\/strong> <a href="https:\/\/x.org\/\?a=1&amp;b=2">link<\/a>/);
    assert.deepEqual(summaryNodes('<a>bare</a> <strong>c</strong>'), [{ type: 'text', text: '<a>bare</a> <strong>c</strong>' }]); // a bare <a> (no href) next to a real mark stays literal text, never throws
    ok('toggle titles keep bold, italic, links and code as inline HTML in <summary>; literal titles stay byte-identical; the Read view shows them'); }
  { // #86: colour, comments and suggestions in a toggle title, in the page's own syntax inside <summary>
    const T = (title) => `<details>\n<summary>${title}</summary>\n\nBody text\n\n</details>\n`;
    const shape = (sum) => sum.content.content.map((x) => [x.isText ? x.text : x.type.name, x.marks.map((mk) => mk.type.name + (mk.type.name === 'folioColor' ? ':' + (mk.attrs.color || '') + '/' + (mk.attrs.bg || '') : '')).join('+')]);
    const src = T('Plan [urgent]{color=red} {==check <strong>this</strong>==}{>>Ann, 2026-11-20 10:00: why?<<} {++new++} {--old--} {~~a~>b~~} <a href="https://x.org">link</a>');
    const o = open(src); const sum = o.kids[0].child(0);
    assert.deepEqual(shape(sum), [['Plan ', ''], ['urgent', 'folioColor:red/'], [' ', ''], ['check ', 'criticHl'], ['this', 'bold+criticHl'], ['criticComment', ''], [' ', ''], ['new', 'criticIns'], [' ', ''], ['old', 'criticDel'], [' ', ''], ['criticSub', ''], [' ', ''], ['link', 'link']]);
    assert.equal(sum.child(5).attrs.body, 'Ann, 2026-11-20 10:00: why?'); assert.equal(codec.save(o.m, o.doc), src, 'opening and saving changes nothing');
    { // a colour span sits outside a link (outermost first): written that way, the link's colour is read too
      const l = open(T('[<a href="https://x.org">l</a>]{bg=yellow} end')); assert.deepEqual(shape(l.kids[0].child(0)), [['l', 'link+folioColor:/yellow'], [' end', '']]); assert.equal(codec.save(l.m, l.doc), T('[<a href="https://x.org">l</a>]{bg=yellow} end')); }
    const { bold, folioColor, criticHl, criticIns } = schema.marks; const { criticComment } = schema.nodes;
    const mk = (title, h = 0) => schema.nodes.details.create({ heading: h }, [schema.nodes.detailsSummary.create(null, title), schema.nodes.detailsContent.create(null, [para('Body text')])]);
    const red = folioColor.create({ color: 'red' });
    const cases = [
      // what the colour menu and the comment command make in a title
      [[schema.text('Due '), schema.text('Friday', [red]), schema.text(' ok', [red, bold.create()])], 'Due [Friday<strong> ok</strong>]{color=red}'],
      [[schema.text('Read ', []), schema.text('this', [criticHl.create()]), criticComment.create({ body: 'Bo, 2026-11-21 09:00: source?' })], 'Read {==this==}{>>Bo, 2026-11-21 09:00: source?<<}'],
      // literal text that would read as colour or CriticMarkup is escaped, with or without other formatting
      [[schema.text('{==x==} and [a]{color=red}')], '&#123;==x==&#125; and [a]&#123;color=red}'],
      [[schema.text('B', [bold.create()]), schema.text(' {++y++} 1<2 &amp;')], '<strong>B</strong> &#123;++y++&#125; 1&lt;2 &amp;amp;'],
      [[schema.text('a [b] c', [red])], '[a &#91;b&#93; c]{color=red}'],
      [[schema.text('x{', [criticIns.create()]), schema.text('}')], '{++x&#123;++}}'],
    ];
    for (const [title, want] of cases) {
      const saved = codec.save(open(T('x')).m, withKids([mk(title)])); assert.equal(saved, T(want), want);
      const back = open(saved); const again = back.kids[0].child(0);
      assert.deepEqual(again.toJSON(), schema.nodes.detailsSummary.create(null, title).toJSON(), `${want} reads back as the same title`);
      assert.equal(codec.save(back.m, back.doc), saved);
    }
    { const sp = codec.save(open(T('x')).m, withKids([mk([schema.text('Title ')])])); assert.equal(sp, T('Title')); assert.equal(open(sp).kids[0].type.name, 'details', 'a title typed with a trailing space stays an editable toggle'); }
    const hd = codec.save(open(T('x')).m, withKids([mk([schema.text('Big', [red])], 3)])); assert.equal(hd, '<details>\n<summary><h3>[Big]{color=red}</h3></summary>\n\nBody text\n\n</details>\n');
    // titles from before stay byte for byte: brackets and braces that are not this syntax, F1 titles with a [ in them
    for (const raw of ['<strong>Notes</strong> [draft]', 'Plain [a]{.class}', '{==open', '<strong>x</strong> {==a', '[x]{color=teal} y', '[<strong>x]{color=red}</strong>', '{>>c<<} <b>x</b>']) { const r = open(T(raw)); assert.equal(codec.save(r.m, r.doc), T(raw), raw); assert.equal(r.kids[0].type.name, 'details', `${raw}: still an editable toggle`); }
    assert.deepEqual(shape(open(T('<strong>Notes</strong> [draft]')).kids[0].child(0)), [['Notes', 'bold'], [' [draft]', '']]);
    // random titles: whatever the editor holds is written and read back as the same title, and saved again unchanged
    let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    const pool = [[], [bold.create()], [red], [criticHl.create()], [criticIns.create(), schema.marks.italic.create()], [schema.marks.link.create({ href: 'https://e.x/[1]?a&b' }), red], [schema.marks.code.create()]];
    const chars = 'ab []{}<>&;=+-~#/\\x';
    for (let k = 0; k < 400; k++) {
      const title = []; const n = 1 + rnd(4);
      for (let j = 0; j < n; j++) {
        if (rnd(6) === 0) { title.push(criticComment.create({ body: 'Ann: ok' }, null, pool[rnd(3)])); continue; }
        let t = ''; for (let c = 1 + rnd(5); c > 0; c--) t += chars[rnd(chars.length)];
        title.push(schema.text(t, pool[rnd(pool.length)]));
      }
      title.unshift(schema.text('S')); title.push(schema.text('E')); // (space at either end of a title is trimmed: checked below)
      const want = schema.nodes.detailsSummary.create(null, title);
      const saved = codec.save(open(T('x')).m, withKids([mk(title)])); const back = open(saved); assert.equal(back.kids[0].type.name, 'details', saved);
      assert.deepEqual(back.kids[0].child(0).toJSON(), want.toJSON(), saved); assert.equal(codec.save(back.m, back.doc), saved);
    }
    // the Read view draws colour and comments in a title the way the Write view does
    const renderPage = (x) => markdownIt.render(x); // (render() then sanitises: it keeps data-color, data-author… and mark, ins, del)
    const h = renderPage(src); const head = h.slice(h.indexOf('<summary>'), h.indexOf('</summary>'));
    assert.match(head, /<span data-color="red">urgent<\/span>/); assert.match(head, /<mark class="critic-hl">check <\/mark><mark class="critic-hl"><strong>this<\/strong><\/mark><span class="critic-comment"[^>]*data-author="Ann"/);
    assert.match(head, /<ins class="critic-ins">new<\/ins>/); assert.match(head, /<span class="critic-sub"><del class="critic-del">a<\/del><ins class="critic-ins">b<\/ins><\/span>/);
    assert(renderPage(T('<strong>Notes</strong> [draft]')).includes('<summary><strong>Notes</strong> [draft]</summary>'), 'a title without colour or comments is left as written');
    ok('toggle titles keep colour, comments and suggestions (page syntax inside <summary>); literal look-alikes are escaped; 400 random titles round-trip; the Read view draws them'); }
  { const { parseCallout, calloutMarker } = await import('../src/renderer/callouts.js');
    assert.deepEqual(['faq', 'tldr', 'error', 'cite', 'weird'].map((k) => parseCallout(`[!${k}] x`).type), ['question', 'abstract', 'danger', 'quote', 'note']);
    const c = parseCallout('[!callout|💡 yellow]- Read me'); assert.deepEqual([c.emoji, c.color, c.fold, c.title, c.label], ['💡', 'yellow', '-', 'Read me', 'Callout']);
    assert.equal(calloutMarker({ kind: 'tip', emoji: '🚀', color: 'green', fold: '+' }), '[!tip|🚀 green]+'); ok('callouts: Obsidian types and aliases, Notion icon and colour, fold'); }
  { const { markdownIt } = await import('../src/renderer/markdown.js');
    const h = markdownIt.render(fx('pages/structure.md'));
    assert.match(h, /<details class="callout callout-question callout-c-orange">/); assert.match(h, /<details class="callout callout-success callout-c-green" open>/);
    assert.match(h, /class="md-columns"[\s\S]*class="md-column"/); assert.match(h, /class="md-toc"[\s\S]*href="#appendix"/); assert.match(h, /class="md-breadcrumb"/); assert.match(h, /class="page-break"/);
    assert.match(h, /callout-emoji[^>]*>💡/); ok('the Read view draws callouts (folded as details), columns, contents with links, breadcrumb and page breaks'); }

  const g = open(fx('pages/gfm.md')); const gt = fx('pages/gfm.md');
  const li = g.m.blocks.findIndex((b) => b.src.startsWith('* Star'));
  const list = g.kids[g.m.first[li]];
  const longer = list.copy(list.content.addToEnd(schema.node('listItem', null, [para('Added')])));
  const out = codec.save(g.m, withKids(g.kids.map((n, i) => (i === g.m.first[li] ? longer : n))));
  assert.match(out, /^\* Last\n\* Added$/m); assert(out.includes('1) Parenthesis numbering')); ok('a rewritten list keeps the author\'s bullet marker');

  const ins = codec.save(g.m, withKids([...g.kids.slice(0, 2), para('New paragraph'), ...g.kids.slice(2)]));
  const firstTwo = g.m.blocks[0].src + g.m.blocks[0].sep + g.m.blocks[1].src;
  assert(ins.startsWith(firstTwo + '\n\nNew paragraph\n\n' + g.m.blocks[2].src)); assert(ins.endsWith(gt.slice(gt.indexOf(g.m.blocks[2].src)))); ok('inserting a paragraph adds lines and leaves the rest as written');

  const del = codec.save(g.m, withKids(g.kids.filter((_, i) => i !== g.m.first[1])));
  assert(!del.includes('A first paragraph')); assert(del.includes(g.m.blocks[2].src) && del.startsWith(g.m.blocks[0].src)); ok('deleting a block removes only that block');

  const hp = open(fx('pages/html.md')); const r = hp.kids.findIndex((n) => n.type.name === 'folioRaw' && n.attrs.source.startsWith('<p align'));
  const edRaw = codec.save(hp.m, withKids(hp.kids.map((n, i) => (i === r ? n.type.create({ source: '<p align="right">Moved</p>' }) : n))));
  assert.equal(edRaw, fx('pages/html.md').replace('<p align="center">Centred paragraph</p>', '<p align="right">Moved</p>')); ok('a raw block edited as source is written back as typed');
  {
    // a code block edited in the editor (here: a chart's type from the page chart bar) keeps the author's fence
    const page = '# Fences\n\nBefore.\n\n~~~~ chart\ntype:  column\ntitle: Sales\ndata:\n| Month | Sales |\n| --- | --- |\n| Jan | 10 |\n~~~~~\n\n\nAfter.\n\n```js\nlet a = 1;\n```\n';
    const o = open(page); const at = o.kids.findIndex((n) => n.type.name === 'codeBlock' && n.attrs.language === 'chart'); assert(at >= 0, 'the chart is a code block');
    const swap = (i, text) => withKids(o.kids.map((n, j) => (j === i ? schema.node('codeBlock', n.attrs, text ? [schema.text(text)] : []) : n)));
    const typed = setSpecKey(o.kids[at].textContent, 'type', 'donut');
    assert.equal(codec.save(o.m, swap(at, typed)), page.replace('type:  column', 'type:  donut'));
    assert.equal(codec.save(o.m, swap(at, setSpecKey(o.kids[at].textContent, 'labels', true))), page.replace('title: Sales\n', 'title: Sales\nlabels: true\n'));
    const js = o.kids.findIndex((n) => n.attrs?.language === 'js');
    assert.equal(codec.save(o.m, swap(js, 'let a = 2;\n```\nx')), page.replace('```js\nlet a = 1;\n```', '````js\nlet a = 2;\n```\nx\n````'), 'text that would close the fence gets a longer fence');
    assert.equal(refence('```js\nx\n```', 'js', ''), '```js\n```'); assert.equal(refence('```js\nx\n```', 'py', 'y'), null); assert.equal(refence('  ```\nx\n  ```', '', 'y'), null);
    ok('an edited code block keeps its own fence (~~~, length, info string) and the blank lines around it');
  }

  const fmText = fx('pages/obsidian.md'); const fmEd = open(fmText);
  const h = fmEd.kids.slice(); h[0] = schema.node('heading', { level: 1 }, [schema.text('Renamed')]);
  assert(codec.save(fmEd.m, withKids(h)).startsWith(fmText.match(/^---[\s\S]*?---\n\n/)[0] + '# Renamed\n')); ok('front matter is kept byte for byte');

  assert(!obs.m.json.content.some((n) => n.type === 'paragraph' && !n.content?.length)); ok('loading adds no empty paragraphs');
  const trail = open(fx('pages/obsidian.md')); const withTrail = withKids([...trail.kids, para('')]); const t2 = codec.load(fx('pages/obsidian.md'));
  assert(codec.bind(t2, withTrail)); assert.equal(codec.save(t2, withTrail), fx('pages/obsidian.md')); ok('the editor\'s trailing empty paragraph belongs to no block');
  // D1 syntax: each form reads and writes back unchanged, and is a real node or mark
  const forms = {
    'Water H<sub>2</sub>O and E = mc<sup>2</sup>.': ['subscript', 'superscript'],
    'Euler $e^{i\\pi} + 1 = 0$ is neat.': ['inlineMath'],
    '$$\n\\frac{a}{b}\n$$': ['blockMath'],
    'A claim[^n1] and a note^[Said in place.].\n\n[^n1]: The source, with **bold**.': ['footnoteRef', 'footnoteInline', 'footnoteDef'],
    'Visible %%only for me%% text.': ['hiddenComment'],
    'A [red word]{color=red} and [marked]{color=blue bg=yellow}.': ['folioColor'],
    'Centred paragraph\n{align=center}': ['textAlign:center'],
    '## Right heading {align=right}': ['textAlign:right'],
    'Prices $5 and $10 stay text.': [],
  };
  for (const [src, want] of Object.entries(forms)) {
    const { m, doc } = open(src);
    assert.equal(codec.save(m, doc), src); assert(!m.blocks.some((b) => b.raw), `${src} should not be raw`);
    const seen = new Set(); doc.descendants((n) => { seen.add(n.type.name); n.marks.forEach((k) => seen.add(k.type.name)); if (n.attrs?.textAlign) seen.add('textAlign:' + n.attrs.textAlign); });
    for (const w of want) assert(seen.has(w), `${src} → ${w}`);
    if (!want.length) assert(!seen.has('inlineMath'));
  }
  ok('superscript, subscript, maths, footnotes, hidden comments, colour and alignment read and write back unchanged');
  const made = schema.node('doc', null, [schema.node('paragraph', { textAlign: 'center' }, [schema.text('Hi ', []), schema.text('there', [schema.marks.folioColor.create({ color: 'green' })]), schema.text(' x', [schema.marks.superscript.create()])])]);
  assert.equal(codec.save(codec.load(''), made), 'Hi [there]{color=green} <sup>x</sup>\n{align=center}\n'); ok('colour, alignment and superscript made in the editor write Folio Markdown');
  assert.equal(portableMarkdown('A [word]{color=red bg=yellow} here.\n{align=center}\n\n## T {align=right}\n'), 'A word here.\n\n## T\n'); ok('portable export removes Folio-only colour and alignment');
  assert.deepEqual(headings('# A [red]{color=red} title {align=center}\n## B %%x%%').map((h) => h.text), ['A red title', 'B']); ok('the outline shows headings without Folio syntax');

  { const sb = open('Line one\nline two with **bold**\nline three');
    assert.equal(sb.doc.firstChild.content.content.filter((n) => n.type.name === 'softBreak').length, 2); assert(!sb.doc.textContent.includes('\n') || sb.doc.firstChild.textContent.split('\n').length === 3);
    const ed2 = sb.doc.firstChild.copy(sb.doc.firstChild.content.addToEnd(schema.text(' end')));
    assert.equal(codec.save(sb.m, withKids([ed2])), 'Line one\nline two with **bold**\nline three end\n');
    ok('a line that continues the paragraph is a soft break node and is written back as a newline'); }
  { const nc = open('> [!callout|💡 yellow] Read this first\n> Body.\n\nNext.'); const q = nc.kids[0];
    const para = q.firstChild; const changed = q.copy(q.content.replaceChild(0, para.copy(para.content.append(schema.node('paragraph', null, [schema.text('!')]).content))));
    assert.equal(codec.save(nc.m, withKids([changed, nc.kids[1]])), '> [!callout|💡 yellow] Read this first\n> Body.!\n\nNext.'); ok('editing a Notion callout keeps its marker unescaped'); }
  { const md = open(fx('pages/media.md'));
    assert(!md.m.blocks.some((b) => b.raw)); assert.equal(codec.save(md.m, md.doc), fx('pages/media.md'));
    const imgs = []; md.doc.descendants((n) => { if (n.type.name === 'image') imgs.push(n.attrs); });
    assert.deepEqual([imgs[0].src, imgs[0].alt, imgs[0].size, imgs[0].title], ['assets/team.png', 'Team photo', '400', 'The team in Turin']);
    const { mediaKind, webProvider } = await import('../src/renderer/page-syntax.js');
    assert.deepEqual(imgs.map((a) => mediaKind(a.src)), ['image', 'image', 'video', 'audio', 'pdf', 'web']);
    assert.equal(webProvider('https://youtu.be/dQw4w9WgXcQ').thumb, 'https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg'); assert.equal(webProvider('https://example.com'), null);
    for (const u of ['https://other.example/?youtube.com/watch?v=dQw4w9WgXcQ', 'https://other.example/youtu.be/dQw4w9WgXcQ', 'https://notyoutube.com/watch?v=dQw4w9WgXcQ', 'https://google.other.com/maps', 'javascript:alert(1)//youtube.com/watch?v=dQw4w9WgXcQ']) assert.equal(webProvider(u), null, u); // the site is matched on the real host
    assert.equal(webProvider('https://m.youtube.com/shorts/abcdefg').name, 'YouTube'); assert.equal(webProvider('https://www.google.co.uk/maps').name, 'Google Maps');
    const k = md.kids.findIndex((n) => n.type.name === 'image' && n.attrs.size === '400');
    const resized = codec.save(md.m, withKids(md.kids.map((n, i) => (i === k ? n.type.create({ ...n.attrs, size: '250', title: 'New caption' }) : n))));
    assert.equal(resized, fx('pages/media.md').replace('![Team photo|400](assets/team.png "The team in Turin")', '![Team photo|250](assets/team.png "New caption")'));
    ok('images keep width (|400) and caption; video, audio, PDF and web embeds use the image syntax; resizing rewrites one line');
    {
      const al = '# A\n\n![Team|400|center](a.png "Cap")\n\n![Logo|right](b.png)\n\n![a|b|left|200](c.png)\n\n![|center](d.png)\n';
      const ao = open(al); const ai = []; ao.doc.descendants((n) => { if (n.type.name === 'image') ai.push([n.attrs.alt, n.attrs.size, n.attrs.align]); });
      assert.deepEqual(ai, [['Team', '400', 'center'], ['Logo', null, 'right'], ['a|b|left', '200', null], ['', null, 'center']]);
      assert.equal(codec.save(ao.m, ao.doc), al);
      const ak = ao.kids.findIndex((n) => n.type.name === 'image' && n.attrs.align === 'right');
      assert.equal(codec.save(ao.m, withKids(ao.kids.map((n, i) => (i === ak ? n.type.create({ ...n.attrs, align: null }) : n)))), al.replace('![Logo|right]', '![Logo]'));
      const { markdownIt: mdi } = await import('../src/renderer/markdown.js'); const ah = mdi.render(al); assert.match(ah, /<figure class="md-figure" data-align="center"><img src="a.png" alt="Team" title="Cap" style="width:400px" data-align="center">/); assert.match(ah, /<img src="b.png" alt="Logo" data-align="right">/);
      assert.equal(portableMarkdown(al), al.replace('|center]', ']').replace('|right]', ']').replace('![|center]', '![]'));
      const kept = '```md\n![Code|center](a.png)\n```\n\n~~~\n![Tilde|right](a.png)\n~~~\n\nSee `![Span|left](a.png)` and ![Clip|right](clip.mp4)\n\n![Out|center](a.png)\n';
      assert.equal(portableMarkdown(kept), kept.replace('![Out|center]', '![Out]'));
      assert.equal(portableMarkdown('   ## Indented {align=center}\n'), '   ## Indented\n');
      const mo = open('![Clip|right](clip.mp4)\n\n![Talk|200|left](talk.mp3)\n'); const mi = []; mo.doc.descendants((n) => { if (n.type.name === 'image') mi.push([n.attrs.alt, n.attrs.size, n.attrs.align]); });
      assert.deepEqual(mi, [['Clip|right', null, null], ['Talk|200|left', null, null]]); assert.equal(codec.save(mo.m, mo.doc), '![Clip|right](clip.mp4)\n\n![Talk|200|left](talk.mp3)\n');
      assert.match(mdi.render('![Wide|400x300](w.png)'), /<img src="w.png" alt="Wide" style="width:400px">/);
      ok('image alignment ![Alt|400|center](…) round-trips, clearing it rewrites one line, reads in the Read view and leaves portable Markdown (code and media kept; width only, as in the editor)');
    }
    const { markdownIt } = await import('../src/renderer/markdown.js'); const h = markdownIt.render(fx('pages/media.md'));
    assert.match(h, /<figure class="md-figure"><img src="assets\/team.png" alt="Team photo" title="The team in Turin" style="width:400px"><figcaption>The team in Turin<\/figcaption><\/figure>/);
    assert.match(h, /<video class="md-media" controls preload="metadata" data-src="assets\/demo.mp4"/); assert.match(h, /<audio class="md-media"/);
    assert.match(h, /class="md-card md-file" href="assets\/report-2026.pdf"/); assert.match(h, /class="md-card md-embed"[\s\S]*img.youtube.com/);
    assert.match(h, /<p class="md-bookmark" data-host="folio.app"/); assert.match(h, /<p class="md-filecard" data-host="budget.xlsx"/);
    ok('the Read view draws figures with captions, players, PDF and embed cards, bookmarks and file cards'); }
  { const ch = open(fx('pages/chips.md'));
    assert(!ch.m.blocks.some((b) => b.raw), ch.m.blocks.filter((b) => b.raw).map((b) => b.src).join('|')); assert.equal(codec.save(ch.m, ch.doc), fx('pages/chips.md'));
    ok('links, days, people, tags, inline fields and emoji are plain text: the page opens and saves byte-identical, with no raw blocks');
    const { markdownIt } = await import('../src/renderer/markdown.js'); const h = markdownIt.render(fx('pages/chips.md'));
    assert(h.includes('<span class="md-tag">#project/alpha</span>') && h.includes('<span class="md-tag">#design-system</span>') && h.includes('<span class="md-tag">#todo</span>'));
    assert(!h.includes('md-tag">#code') && !h.includes('md-tag">#</span>') && h.includes('C#'));
    assert(h.includes('md-status is-blue" data-key="status">In progress</span>') && h.includes('md-status is-green" data-key="status">Done</span>') && h.includes('<span class="md-field" data-key="owner"><b>owner</b> Ada</span>'));
    assert(h.includes('wikilink wikilink-date') && h.includes('data-wikilink="2026-11-21"'));
    assert.equal(headings(fx('pages/chips.md'))[0].text, 'Weekly note #q4');
    ok('the Read view draws tags and status chips, and a heading keeps its #tag in the outline'); }
  { // D6: a column's alignment is written once, in the rule under the header; other rows stay as written
    const src = '# T\n\n| Name | Qty |\n| --- | --- |\n| Pear | 3 |\n| Apple | 10 |\n\nAfter.\n';
    const t = open(src); const ti = t.kids.findIndex((k) => k.type.name === 'table'); const table = t.kids[ti];
    const rows = []; table.forEach((r) => { const cells = []; r.forEach((c, _, i) => cells.push(i === 1 ? c.type.create({ ...c.attrs, align: 'center' }, c.content) : c)); rows.push(r.type.create(r.attrs, cells)); });
    const out = codec.save(t.m, withKids(t.kids.map((k, i) => (i === ti ? table.type.create(table.attrs, rows) : k))));
    assert.match(out, /\| -+ \| :-+: \|/, out); assert(out.startsWith('# T\n\n') && out.endsWith('\n\nAfter.\n')); ok('centring a table column writes :---: and leaves the rest of the page as written'); }
  { // D7: find and replace work across bold text inside a paragraph; replace all is one transaction
    const f = open('# Find\n\nalpha **beta** Alpha\n\nnot alphabet\n');
    let st = EditorState.create({ doc: f.doc });
    assert.equal(findMatches(st.doc, 'alpha').length, 3); assert.equal(findMatches(st.doc, 'alpha', { wholeWord: true }).length, 2); assert.equal(findMatches(st.doc, 'alpha', { matchCase: true }).length, 2);
    assert.equal(findMatches(st.doc, 'alphabeta', {}).length, 0); assert.equal(findMatches(st.doc, 'alpha beta', {}).length, 1); assert.equal(findMatches(st.doc, 'al(p)', { regex: true }).length, 3); assert.equal(findMatches(st.doc, '(', { regex: true }).length, 0);
    let steps = 0; const n = replaceAll(st, (tr) => { st = st.apply(tr); steps++; }, 'alpha', 'omega', { wholeWord: true });
    assert.equal(n, 2); assert.equal(steps, 1); assert.equal(codec.save(f.m, st.doc), '# Find\n\nomega **beta** omega\n\nnot alphabet\n');
    st = EditorState.create({ doc: f.doc }); replaceAll(st, (tr) => { st = st.apply(tr); }, '(al)pha', '$1to', { regex: true });
    assert.equal(codec.save(f.m, st.doc), '# Find\n\nalto **beta** Alto\n\nnot altobet\n');
    ok('find: case, whole words, patterns, across bold text; replace all is one step and keeps formatting'); }
  { // D9: templates
  const now = new Date(2026, 10, 20, 9, 5);
  assert.equal(formatDate(now, 'dddd D MMMM YYYY, HH:mm [at] h a'), 'Friday 20 November 2026, 09:05 at 9 am'); assert.equal(formatDate(now), '2026-11-20');
  const f = fillTemplate('# {{title}}\n{{date}} {{ time }} {{date:DD/MM}} {{yesterday}} {{tomorrow}} {{weekday}} {{Budget.sheet#A1}} {{cursor}}', { title: 'Plan', now });
  assert.equal(f, `# Plan\n2026-11-20 09:05 20/11 2026-11-19 2026-11-21 Friday {{Budget.sheet#A1}} ${CURSOR}`);
  ok('template variables: title, dates and times with formats, yesterday and tomorrow; Folio live values {{…}} are left alone');
  const mt = '---\nnote: Atlas\n---\nWe met about Atlas on Monday, and `Atlas` in code, [[Atlas]] linked, [the Atlas page](a.md), atlas lower.\n```\nAtlas\n```\nAtlasX and Atlases are other words.';
  const ms = findMentions(mt, 'Atlas'); assert.deepEqual(ms.map((m) => m.match), ['Atlas', 'atlas']);
  assert(linkMention(mt, ms[0], 'Atlas').includes('about [[Atlas]] on Monday') && linkMention(mt, ms[1], 'Atlas').includes('[[Atlas|atlas]] lower'));
  assert.deepEqual(findMentions('Abc and ABC', 'ABC').length, 2); assert.deepEqual(findMentions('x Atlas', 'At'), []);
  const all = linkAllMentions(mt, 'Atlas');
  assert.equal(all.count, 2); assert(all.text.includes('about [[Atlas]] on Monday') && all.text.includes('[[Atlas|atlas]] lower'));
  assert.equal(all.text.replace(/\[\[Atlas\|atlas\]\]/, 'atlas').replace('about [[Atlas]] on', 'about Atlas on'), mt, 'only the two mentions changed');
  assert.equal(linkAllMentions(all.text, 'Atlas').count, 0, 'running it again changes nothing');
  ok('unlinked mentions: whole words outside front matter, code, links and references; the link keeps the case as written; Link all does every one in a single pass');
  assert.equal(reactionOf('👍'), '👍'); assert.equal(reactionOf(' ❤️ '), '❤️'); assert.equal(reactionOf('👍🏽'), '👍🏽'); assert.equal(reactionOf('🇮🇹'), '🇮🇹');
  assert.equal(reactionOf('👍👍'), ''); assert.equal(reactionOf('ok 👍'), ''); assert.equal(reactionOf('1'), ''); assert.equal(reactionOf(''), '');
  const th = splitThread([{ author: 'Ada', text: 'Check this' }, { author: 'Bob', text: '👍' }, { author: 'Cy', text: 'Agreed' }, { author: 'Ada', text: '👍' }, { author: 'Bob', text: '🎉' }]);
  assert.deepEqual(th.messages.map((m) => m.k), [0, 2]); assert.deepEqual(th.reactions.map((r) => [r.emoji, r.authors.join('+')]), [['👍', 'Bob+Ada'], ['🎉', 'Bob']]);
  assert.equal(splitThread([{ author: 'Ada', text: '👍' }]).messages.length, 1, 'the first comment is always a message');
  assert.equal(myReaction(th.reactions[0], 'Ada'), 3); assert.equal(myReaction(th.reactions[0], 'Zed'), -1);
  assert.deepEqual(commentParts('Hi [[People/Ada Lovelace]] and [[Plan#Goals|the plan]], [[People/Bob|@Bob]]!'), [{ text: 'Hi ' }, { link: 'People/Ada Lovelace', label: 'Ada Lovelace', person: true }, { text: ' and ' }, { link: 'Plan', label: 'the plan', person: false }, { text: ', ' }, { link: 'People/Bob', label: 'Bob', person: true }, { text: '!' }]);
  assert.deepEqual(mentionAt('Thanks @ad', 10), { query: 'ad', from: 7 }); assert.deepEqual(mentionAt('@', 1), { query: '', from: 0 }); assert.equal(mentionAt('mail a@b', 8), null); assert.equal(mentionAt('hi @ada and', 11), null);
  ok('comments: a one-emoji reply is a reaction (grouped, toggled by its author), a [[People/Name]] link is a mention; the file gains no new syntax');
  const ask = '# {{ask:Project name}}\nOwner: {{ask:Owner|people}} {{ask:Owner|people}}\nDue {{ask:Due|date}}\n{{ask:Notes|long}}';
  assert.deepEqual(askVars(ask), [{ label: 'Project name', kind: 'text' }, { label: 'Owner', kind: 'people' }, { label: 'Due', kind: 'date' }, { label: 'Notes', kind: 'long' }]);
  assert.equal(fillTemplate(ask, { answers: { 'Project name': 'Atlas', Owner: 'Ada', Due: '2026-12-01' } }), '# Atlas\nOwner: [[Ada]] [[Ada]]\nDue 2026-12-01\n');
  assert.equal(fillTemplate('{{ask:Name}} {{ask:X|people}}', { keepAsk: true }), '[Name] [X]'); assert.equal(fillTemplate('a{{ask:Name}}b'), 'ab');
  ok('template questions: {{ask:Label}}, |people (a link), |date, |long; asked once per label; empty when skipped, [Label] in previews');
  assert.deepEqual(splitTemplate('---\ntags: [a]\n---\n\n# T\n'), { fm: '---\ntags: [a]\n---\n', body: '# T\n' });
  assert.equal(mergeProps('---\ntags: [x, A]\nowner: Ada\n---\n', '---\ntags: [a, meeting]\nowner: Bob\ndate: 2026-11-20\n---\n'), '---\ntags: [x, A, meeting]\nowner: Ada\ndate: 2026-11-20\n---\n');
  assert.equal(mergeProps('', '---\ntags: [daily]\n---\n'), '---\ntags:\n  - daily\n---\n'); ok("a template's properties join the page's: new keys added, tags joined, existing values kept");
  const b = { label: 'New meeting', template: 'Meeting notes', where: 'above' };
  assert.deepEqual(parseButton(buttonSource(b).replace(/^```template-button\n|```$/g, '')), b); assert.deepEqual(parseButton('template: Decision log'), { label: 'New Decision log', template: 'Decision log', where: 'below' });
  const btn = open(buttonSource(b) + '\n'); assert(!btn.m.blocks.some((x) => x.raw)); assert.equal(codec.save(btn.m, btn.doc), buttonSource(b) + '\n');
  ok('a template button is a ```template-button``` fence (readable anywhere) and round-trips');
  const list = listTemplates(['Templates/Meeting notes.md', 'Templates/Team/Standup.md', 'Templates/Deck.slides.md', 'Other/x.md'], { 'Templates/Meeting notes.md': { category: 'Rituals', description: 'Ours' } });
  assert.deepEqual(list.slice(0, 2).map((t) => [t.id, t.name, t.category, t.desc, t.source]), [['Templates/Meeting notes.md', 'Meeting notes', 'Rituals', 'Ours', 'mine'], ['Templates/Team/Standup.md', 'Standup', 'Team', '', 'mine']]);
  assert(!list.some((t) => t.starter && t.name === 'Meeting notes') && list.some((t) => t.id === 'starter:okrs') && list.filter((t) => t.starter).length === STARTERS.length - 1);
  ok('your Templates/ pages come first (folders and the template: map give categories) and replace starters of the same name');
  const tm = '---\ntemplate:\n  description: Agenda and notes\n  category: Meetings\n  icon: 📝\ntags: [meeting]\n---\n# {{title}}\n';
  assert.deepEqual(templateMeta(tm), { description: 'Agenda and notes', category: 'Meetings', icon: '📝' });
  assert.equal(withoutMeta(tm), '---\ntags: [meeting]\n---\n# {{title}}\n'); assert.equal(withoutMeta('---\ntemplate:\n  category: X\n---\n# A\n'), '# A\n'); assert.equal(withoutMeta('# A\n'), '# A\n');
  assert.equal(setMeta('# A\n', { category: 'Docs', description: 'Hi: there' }), '---\ntemplate:\n  category: Docs\n  description: "Hi: there"\n---\n\n# A\n');
  assert.equal(setMeta(tm, { category: 'Planning' }), tm.replace('Meetings', 'Planning')); assert.equal(templateMeta(setMeta(tm, { icon: '' })).icon, undefined);
  ok('a template describes itself in a template: map that never reaches the pages made from it');
  const ci = communityItems({ templates: [{ id: 'lean', name: 'Lean canvas', file: 'lean.md', category: 'Strategy', icon: '🧑‍💼x' }, { name: 'Evil', file: 'https://evil.example/x.md' }, { name: 'Up', file: '../x.md' }, { file: 'noname.md' }] }, 'https://x.org/c/index.json');
  assert.deepEqual(ci.map((t) => [t.id, t.url, t.icon]), [['community:lean', 'https://x.org/c/lean.md', '🧑‍💼x']]); assert.equal(templateFileName('A/B: c?'), 'A B c');
  ok('the community index only lists files next to it; names become safe file names');
  const dir = new URL('../community/templates/', new URL('../', import.meta.url)); const idx = JSON.parse(fs.readFileSync(new URL('index.json', dir), 'utf8'));
  const now9 = new Date(2026, 10, 20, 9, 5);
  for (const t of [...STARTERS.map((x) => ({ name: x.name, text: x.text })), ...idx.templates.map((x) => ({ name: x.name, text: fs.readFileSync(new URL(x.file, dir), 'utf8') }))]) {
    const text = fillTemplate(withoutMeta(t.text), { title: t.name, now: now9 }).split(CURSOR).join('');
    const o = open(text); assert(!o.m.blocks.some((x) => x.raw), t.name + ': ' + o.m.blocks.filter((x) => x.raw).map((x) => x.src).join('|')); assert.equal(codec.save(o.m, o.doc), text, t.name);
    assert(parseProps(text).props.length >= 1 && !text.includes('template:'), t.name);
  }
  ok(`all ${STARTERS.length} collection and ${idx.templates.length} community templates are fully editable and open without changes`);
  }


  { // D10: CriticMarkup is editable, round-trips, and the review helpers work on the document
    const r = open(fx('pages/review.md'));
    assert(!r.m.blocks.some((b) => b.raw), r.m.blocks.filter((b) => b.raw).map((b) => b.src).join('|')); assert.equal(codec.save(r.m, r.doc), fx('pages/review.md'));
    const items = docReview(r.doc);
    assert.deepEqual(items.map((i) => i.kind + ':' + (i.text ?? i.quote)), ['ins:within 30 days', 'del: as soon as possible', 'sub:30', 'thread:Liability is capped.']);
    assert.equal(items[3].comments[0].text, 'Check with legal.');
    let st = EditorState.create({ doc: r.doc }); const tr = st.tr; for (const it of items.filter((i) => i.kind !== 'thread')) settle(st, it, true, tr); st = st.apply(tr);
    assert.equal(codec.save(r.m, st.doc), '# Contract review\n\nThe supplier will deliver within 30 days.\nPayment terms 30 days. {==Liability is capped.==}{>>Check with legal.<<}\n\nNormal paragraph without marks.\n');
    st = EditorState.create({ doc: r.doc }); st = st.apply(deleteThread(st, docReview(st.doc)[3]));
    assert(codec.save(r.m, st.doc).includes('days. Liability is capped.\n\nNormal'));
    ok('CriticMarkup opens as editable marks and nodes, saves byte-identical; accept all and delete a thread change only those blocks');
    // F2: Resolve keeps the thread and marks it resolved with a [resolved] reply; Reopen removes the marker; a reply reopens it
    const src = fx('pages/review.md'); st = EditorState.create({ doc: r.doc });
    st = st.apply(resolveThread(st, docReview(st.doc)[3], st.tr, 'Bob'));
    const res = codec.save(r.m, st.doc); const mk = /\{>>Bob, \d{4}-\d{2}-\d{2} \d{2}:\d{2}: \[resolved\]<<\}/;
    assert.match(res, new RegExp('\\{==Liability is capped\\.==\\}\\{>>Check with legal\\.<<\\}' + mk.source)); assert.equal(res.replace(mk, ''), src);
    const th = docReview(st.doc)[3]; assert.equal(th.resolved, true); assert.equal(th.comments[0].text, 'Check with legal.');
    assert.equal(resolveThread(st, th).docChanged, false, 'resolving twice adds nothing');
    { let d = EditorState.create({ doc: r.doc }); d = d.apply(d.tr.insert(docReview(d.doc)[3].end, d.schema.nodes.criticComment.create({ body: commentBody('Bob', '') })));
      assert.equal(resolveThread(d, docReview(d.doc)[3], d.tr, 'Bob').docChanged, false, 'a thread with an empty draft reply is not resolved (Resolve all skips it)'); }
    assert.equal(parseComment(commentBody('A'.repeat(60), RESOLVED_MARK, '2026-11-27 10:00')).text, RESOLVED_MARK, 'a long author name is cut so the marker still parses');
    const reo = open(res); assert.equal(codec.save(reo.m, reo.doc), res); assert.equal(docReview(reo.doc).at(-1).resolved, true, 'resolved survives a reload');
    let s2 = EditorState.create({ doc: reo.doc }); s2 = s2.apply(reopenThread(s2, docReview(s2.doc).at(-1))); assert.equal(codec.save(reo.m, s2.doc), src); assert.equal(docReview(s2.doc).at(-1).resolved, false);
    s2 = EditorState.create({ doc: reo.doc }); s2 = s2.apply(s2.tr.insert(docReview(s2.doc).at(-1).end, s2.schema.nodes.criticComment.create({ body: commentBody('Ada', 'Not yet', '2026-11-27 11:00') })));
    assert.equal(docReview(s2.doc).at(-1).resolved, false, 'a reply after [resolved] reopens'); s2 = s2.apply(s2.tr.insert(docReview(s2.doc).at(-1).end, s2.schema.nodes.criticComment.create({ body: commentBody('Ada', '👍', '2026-11-27 11:00') }))); assert.equal(docReview(s2.doc).at(-1).resolved, false, 'a second reply keeps the thread open');
    assert.equal(threadResolved([{ text: 'a' }, { text: '[resolved]' }, { text: '👍' }]), true); assert.equal(threadResolved([{ text: '[resolved]' }]), false);
    ok('Resolve keeps the comments and adds a [resolved] reply (lossless, survives reload); Reopen and a new reply reopen; Delete removes'); }
  const empty = codec.load(''); const ed = schema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph' }] }); codec.bind(empty, ed);
  assert.equal(codec.save(empty, ed), ''); assert.equal(splitBlocks('\n\n').blocks.length, 0); ok('an empty page stays empty');
  for (const k of ['window', 'document', 'DOMParser']) delete globalThis[k];
  await win.happyDOM.close();
}

// inline pickers: [[ @ # :
{
  const files = ['Notes/Plan.md', 'Notes/Roadmap.md', 'People/Ada Lovelace.md', 'Budget.sheet.md', 'Journal/2026-11-19.md'];
  const stemOf = (p) => p.split('/').pop().replace(/(\.(slides|board|sheet))?\.md$/i, '');
  const ctx = { files, from: 'Notes/Plan.md', refName: stemOf, now: () => new Date('2026-11-20T10:00:00'),
    headingsOf: async () => [{ text: 'Goals', level: 2 }, { text: 'Risks', level: 2 }],
    blocksOf: async (p) => (p === 'Notes/Plan.md' ? [{ id: 'abc123', text: 'Ship the editor' }] : []),
    tags: async () => [{ tag: 'q4', count: 3 }, { tag: 'project/alpha', count: 1 }] };
  const ins = async (k, q) => (await mentionEntries(k, q, ctx)).map((e) => e.insert || (e.create ? 'create:' + e.create : null));
  assert.deepEqual((await ins('link', 'road'))[0], '[[Roadmap]]'); assert((await ins('link', 'road')).includes('create:road')); assert(!(await ins('link', 'Roadmap')).some((x) => String(x).startsWith('create:')));
  assert((await ins('link', 'ada')).includes('[[Ada Lovelace]]')); assert(!(await ins('link', '')).includes('[[Plan]]'));
  ok('[[ lists documents and people by fuzzy name, offers to create a page, and leaves out the page you are on');
  assert.deepEqual(await ins('plus', 'road'), await ins('link', 'road')); assert.deepEqual(await ins('plus', 'ideas'), []);
  ok('+name (Notion) offers the same pages and Create as [[; with no page matching it offers nothing, so +ideas then Enter stays text');
  assert.deepEqual(await ins('link', 'Roadmap#'), ['[[Roadmap#Goals]]', '[[Roadmap#Risks]]']); assert.deepEqual(await ins('link', '#ri'), ['[[#Risks]]']);
  assert.deepEqual(await ins('link', 'Plan#^'), ['[[Plan#^abc123]]']); assert.equal((await mentionEntries('link', 'Roadmap#^', ctx))[0].disabled, true);
  ok('[[Note# lists headings and [[Note#^ lists blocks that already have an id; a block-less page says how to make one');
  assert.deepEqual((await ins('at', '')).slice(0, 3), ['[[2026-11-20]]', '[[2026-11-21]]', '[[2026-11-19]]']);
  assert.deepEqual((await ins('at', 'next friday'))[0], '[[2026-11-27]]'); assert.equal((await ins('at', 'tomorrow'))[0], '[[2026-11-21]]');
  assert.equal((await ins('at', 'domani'))[0], '[[2026-11-21]]'); assert.equal((await ins('at', 'tra 3 giorni'))[0], '[[2026-11-23]]'); assert.equal((await ins('at', '25 dec'))[0], '[[2026-12-25]]');
  ok('@ understands dates in English and Italian (tomorrow, next friday, domani, tra 3 giorni, 25 dec) and links the daily note');
  assert.equal((await ins('at', 'tomorrow 9am'))[0], '[[2026-11-21]]{09:00}'); assert.equal((await ins('at', '3 dec - 5 dec'))[0], '[[2026-12-03]]{→ 2026-12-05}');
  assert.deepEqual((await ins('at', 'remind tomorrow 9am')).slice(0, 1), ['[[2026-11-21]]{09:00 remind}']);
  assert.deepEqual((await ins('at', 'ricordami domani alle 9')).slice(0, 1), ['[[2026-11-21]]{09:00 remind}']);
  assert.equal((await ins('at', 'remind monday'))[0], '[[2026-11-23]]{remind}'); assert.equal((await mentionEntries('at', 'rem', ctx))[0].group, 'Reminders');
  assert.ok((await ins('at', 'remind tomorrow 9am')).every((x) => !/\[\[[^\]]* \d/.test(x)), 'never a time inside the brackets');
  ok('@tomorrow 9am adds the time, @3 dec - 5 dec a range, and @remind / @ricordami write a reminder after the day link');
  const at = await mentionEntries('at', 'ada', ctx); assert.equal(at[0].group, 'People');
  assert(!at.some((e) => e.insert === '[[2026-11-19]]')); ok('@ puts people first and does not list daily notes as pages');
  assert.deepEqual((await ins('at', 'done')).filter((x) => x.startsWith('[status')), ['[status:: Done]']); assert.equal((await ins('at', 'status')).filter((x) => x.startsWith('[status')).length, 4);
  ok('@status offers the status chips');
  assert.deepEqual(await ins('tag', 'q'), ['#q4 ', '#q ']); assert.deepEqual(await ins('tag', 'alp'), ['#project/alpha ', '#alp ']); assert.deepEqual(await ins('tag', ''), []);
  assert.deepEqual(await ins('tag', '123'), []); ok('# lists known tags by use, offers a new one, and ignores bare numbers');
  assert.equal((await ins('emoji', 'smile'))[0], '😄'); assert.equal((await ins('emoji', 'rocket'))[0], '🚀'); assert.deepEqual(await ins('emoji', 's'), []); assert.deepEqual(await ins('emoji', 'zzzzqq'), []);
  ok(': finds emoji by name and keyword and inserts the character itself');
  assert.deepEqual(extractTags('---\ntags: [a, B]\n---\n# T\nHi #q4 and #q4, C# no, #123 no, `#code`\n```\n#fence\n```\n(#paren) #Q4'), ['a', 'B', 'q4', 'paren']);
  assert.deepEqual(extractTags('---\ntags:\n  - x\n  - y z\n---\nbody #w'), ['x', 'y z', 'w']); ok('tags come from front matter and the text, outside code, once each');
  assert.deepEqual(blockIds('Para one ^abc\n- [ ] task ^t-1\nplain\n## Head ^h'), [{ id: 'abc', text: 'Para one' }, { id: 't-1', text: 'task' }, { id: 'h', text: 'Head' }]); ok('block ids are read from the end of lines');
  assert.equal(linkKind('2026-11-21', files, 'a.md'), 'date'); assert.equal(linkKind('Ada Lovelace', files, 'a.md'), 'person'); assert.equal(linkKind('Roadmap#Goals', files, 'a.md'), 'doc'); assert.equal(linkKind('Nope', files, 'a.md'), 'missing');
  assert.equal(statusClass('In progress'), 'blue'); assert.equal(statusClass('Done'), 'green'); assert.equal(statusClass('Whatever'), 'gray'); assert.equal(ymd(new Date(2026, 0, 5)), '2026-01-05'); ok('a link knows whether it is a day, a person, a page or missing; status words get their colour');
  assert.deepEqual(statusOptions('# no front matter'), STATUSES); assert.deepEqual(statusOptions('---\ntitle: A\n---\n'), STATUSES);
  assert.deepEqual(statusOptions('---\nfolio:\n  status: [Idea, "In design", Shipped]\n---\nx'), ['Idea', 'In design', 'Shipped']);
  assert.deepEqual(statusOptions('---\nfolio:\n  status:\n    - Draft\n    - Review\ntags: [a]\n---\nx'), ['Draft', 'Review']);
  ok('status options come from front matter folio.status (inline or list), else the defaults');
  setTypeOverrides({ owner: 'link', due: 'text', count: 'number' });
  assert.equal(inferType('Owner', '[[People/Ada]]'), 'link'); assert.equal(inferType('due', '2026-11-20'), 'text'); assert.equal(inferType('count', 'many'), 'text'); assert.equal(inferType('count', 3), 'number'); // a type that does not fit the value is ignored
  setTypeOverrides({}); assert.equal(inferType('due', '2026-11-20'), 'date'); ok('property types chosen per workspace override inference only when the value fits');
  assert(INSERTS.some((i) => i.id === 'today' && /^\[\[\d{4}-\d{2}-\d{2}\]\]$/.test(i.md)) && filterInserts('status', { recent: [] })[0].item.id === 'status'); ok('/today, /tomorrow and /status are in the / menu');
}

// D6, D7: tables from the clipboard, sections, the ribbon
{
  assert.deepEqual(parseTSV('Name\tQty\nPear\t3\nApple\t10\n'), [['Name', 'Qty'], ['Pear', '3'], ['Apple', '10']]);
  assert.deepEqual(parseTSV('a\t"b\tc"\n"x ""y"""\t'), [['a', 'b\tc'], ['x "y"', '']]); assert.equal(parseTSV('no tabs here'), null); assert.deepEqual(parseTSV('a\tb\nc'), [['a', 'b'], ['c', '']]);
  assert.deepEqual(parseCSV('Name;Qty\nPear;3'), [['Name', 'Qty'], ['Pear', '3']]);
  assert.deepEqual(parseCSV('Name,Qty\n"Pear, green",3\nApple,10\n'), [['Name', 'Qty'], ['Pear, green', '3'], ['Apple', '10']]);
  assert.equal(parseCSV('Alice, Bob\nCarol, Dan'), null, 'two lines of commas could be prose'); assert.equal(parseCSV('a,b\nc,d,e\nf,g'), null, 'uneven lines are not a table');
  assert.equal(parseCSV('one sentence, with a comma.'), null); assert.equal(parseCSV('{"a": 1,\n"b": 2,\n"c": 3}'), null, 'code is left alone'); assert.equal(parseCSV('a,\n1,2\n3,4'), null, 'an empty header cell is suspicious');
  ok('paste: comma- or semicolon-separated lines become a table only when nothing else fits (same field count, quotes, short cells, not code)');
  ok('cells copied from Excel or Sheets (tabs, quoted cells) become rows; plain text does not');
  assert.equal(gfmTable([['A', 'B|C'], ['1', '2']], [null, 'right']), '| A | B\\|C |\n| --- | ---: |\n| 1 | 2 |');
  assert.equal(sheetFromTable('Costs', [['Item', 'Price'], ['Pen', '2']]), '# Costs\n\n## Sheet1\n\n| Item | Price |\n| --- | --- |\n| Pen | 2 |\n');
  assert.deepEqual(['10', '', '9', 'b', 'A', '1,000'].sort(compareCells), ['9', '10', '1,000', 'A', 'b', '']); ok('a table becomes a sheet; sorting puts numbers by value, then text, empty cells last');
  const doc = 'Title\n=====\n\nIntro\n\n## A\n\na\n\n### A1\n\nx\n\n## B\n\nb\n\n```\n## not a heading\n```\n';
  assert.deepEqual(sections(doc).map((h) => [h.line, h.level, h.end]), [[0, 1, 21], [5, 2, 13], [9, 3, 13], [13, 2, 21]]);
  assert.equal(moveSection(doc, 13, 5), 'Title\n=====\n\nIntro\n\n## B\n\nb\n\n```\n## not a heading\n```\n\n## A\n\na\n\n### A1\n\nx\n');
  assert.equal(moveSection(doc, 5, -1), 'Title\n=====\n\nIntro\n\n## B\n\nb\n\n```\n## not a heading\n```\n\n## A\n\na\n\n### A1\n\nx\n');
  assert.equal(moveSection(doc, 5, 9), doc); ok('outline sections: a heading with everything under it (setext too, never inside code); moving one moves it whole');
  assert.equal(shiftSection(doc, 5, 1), doc.replace('### A1', '#### A1').replace('## A\n', '### A\n')); assert.equal(shiftSection(doc, 5, -1), doc.replace('### A1', '## A1').replace('## A\n', '# A\n'));
  assert.equal(shiftSection('## A\n\n###### deep\n', 0, 1), '## A\n\n###### deep\n'); assert.equal(shiftSection('Title\n=====\n\n## B\n', 0, 1), 'Title\n-----\n\n### B\n');
  ok('promote and demote change a heading and its sub-headings together, never past H1 or H6');
  const ids = TABS.flatMap((t) => t.groups.flatMap((g) => (g.items || []).flat(2).map((b) => b.cmd)));
  for (const id of ids.filter((x) => x.startsWith('ins:'))) assert(INSERTS.some((i) => i.id === id.slice(4)), id);
  assert.deepEqual(TABS.map((t) => t.label), ['Home', 'Insert', 'Layout', 'References', 'Review', 'View', 'Table']); assert(TABS.every((t) => t.groups.every((g) => g.label)));
  const html = buildRibbon({ icons: new Proxy({}, { get: () => '<svg></svg>' }), styleOptions: '' });
  assert(html.includes('data-mode="compact"') && html.includes('role="tablist"') && (html.match(/role="tabpanel"/g) || []).length === 6 && COMPACT.length >= 5);
  ok("the ribbon has Word's tabs with labelled groups, a compact row, and every Insert button is a registry item");
  assert.deepEqual(headings('---\ntitle: x\n---\n\nTitle\n=====\n\nPara\nmore\n---\n\n- item\n---\n\n***\n---\n').map((h) => [h.line, h.level, h.text]), [[4, 1, 'Title'], [7, 2, 'Para more']]);
  ok('the outline reads setext headings (=== and ---), not lists or thematic breaks'); }

// D8: properties (front matter) and tags
{
  const t = '---\ntitle: My page # note\ntags: [q4, project/alpha]\naliases:\n  - One\n  - "Two: x"\ndone: false\ncount: 3\ndue: 2026-12-01\nowner: "[[Ada]]"\nfolio:\n  status: [a, b]\n---\n# Body #q4\n';
  assert.deepEqual(parseProps(t).props.map((p) => [p.key, p.type]), [['title', 'text'], ['tags', 'tags'], ['aliases', 'list'], ['done', 'checkbox'], ['count', 'number'], ['due', 'date'], ['owner', 'link'], ['folio', 'object']]);
  assert.deepEqual(parseProps(t).props[2].value, ['One', 'Two: x']); assert.equal(parseProps(t).props[0].value, 'My page');
  ok('front matter reads as typed properties (text, tags, list, checkbox, number, date, link); nested maps are read-only');
  const only = (a, b) => { const x = a.split('\n'), y = b.split('\n'); return y.filter((l) => !x.includes(l)); };
  assert.deepEqual(only(t, setProp(t, 'done', true)), ['done: true']);
  assert.deepEqual(only(t, setProp(t, 'aliases', ['One', 'Three'])), ['  - Three']);
  assert.deepEqual(only(t, setProp(t, 'tags', ['q4', 'q1'])), ['tags: [q4, q1]']);
  assert.equal(setProp(t, 'folio', 'x'), t); assert.equal(setProp(t, 'title', 'a: b').includes('title: "a: b"'), true);
  assert(setProp(t, 'new', 'hi').includes('  status: [a, b]\nnew: hi\n---\n# Body #q4\n'));
  assert.equal(removeProp(t, 'count').includes('count:'), false); assert(renameProp(t, 'due', 'deadline').includes('\ndeadline: 2026-12-01\n')); assert.equal(renameProp(t, 'due', 'title'), t);
  ok('changing a property rewrites only its lines; comments, quoting, order and nested values stay; lists keep their style');
  assert.equal(setProp('# Hi\n', 'tags', ['a'], 'tags'), '---\ntags:\n  - a\n---\n\n# Hi\n'); assert.equal(removeProp('---\nx: 1\n---\n# Hi\n', 'x'), '# Hi\n');
  assert.equal(setProp('', 'done', false, 'checkbox'), '---\ndone: false\n---\n'); assert.equal(newKey(t), 'property'); assert.equal(newKey(setProp(t, 'property', '')), 'property 2');
  ok('the first property creates the front matter; removing the last removes it');
  { // #86: a reminder on a date property is one `<name>-remind:` line; the page opens byte for byte and edits touch only that line
    const { setPropRemind, propReminders } = await import('../src/renderer/page-props.js');
    const src = '---\ndue: 2026-12-01 09:30\ndue-remind: 30m\nowner: "[[Ada]]"\n---\n# Plan\n\nBody.\n';
    const pg = (() => { const win = new Window(); win.document.write('<!DOCTYPE html><html><body></body></html>'); Object.assign(globalThis, { window: win, document: win.document, DOMParser: win.DOMParser }); const ext = pageExtensions(); const codec = createPageCodec(new MarkdownManager({ extensions: ext, markedOptions: { gfm: true } })); const m = codec.load(src); const doc = getSchema(ext).nodeFromJSON(m.json); codec.bind(m, doc); const out = codec.save(m, doc); for (const k of ['window', 'document', 'DOMParser']) delete globalThis[k]; return out; })();
    assert.equal(pg, src, 'opening and saving changes nothing');
    assert.deepEqual(propReminders(src).map((r) => [r.key, r.remind]), [['due', '30m']]);
    assert.deepEqual(only(src, setPropRemind(src, 'due', '1d')), ['due-remind: 1d']); assert.equal(setPropRemind(src, 'due', null), src.replace('due-remind: 30m\n', ''));
    assert.equal(setPropRemind(setPropRemind(src, 'due', null), 'due', '30m'), src, 'removed and set again: the same bytes');
    assert.deepEqual(only(src, setProp(src, 'due', '2026-12-02 09:30', 'datetime')), ['due: 2026-12-02 09:30'], 'changing the date keeps its reminder line');
    ok('a date property’s reminder (`due-remind: 30m`) round-trips byte for byte; setting, changing, removing it writes only its line');
  }
  { // F3: a CRLF file keeps CRLF; only the edited property's line changes
    const c = t.replace(/\n/g, '\r\n');
    assert.equal(setProp(c, 'done', true), c.replace('done: false', 'done: true'));
    assert.equal(setProp(c, 'aliases', ['One', 'Three']), c.replace('  - "Two: x"', '  - Three'));
    assert.equal(removeProp(c, 'count'), c.replace('count: 3\r\n', '')); assert.equal(renameProp(c, 'due', 'deadline'), c.replace('due:', 'deadline:'));
    assert.equal(setProp(c, 'new', 'hi'), c.replace('  status: [a, b]\r\n', '  status: [a, b]\r\nnew: hi\r\n'));
    assert.equal(setProp('# Hi\r\n', 'done', true), '---\r\ndone: true\r\n---\r\n\r\n# Hi\r\n');
    assert.equal(setProp('---  \nx: 1\n---\t\n# Hi\n', 'x', 2), '---  \nx: 2\n---\t\n# Hi\n'); assert.equal(setProp('---\r\nx: 1\r\n---', 'x', 2), '---\r\nx: 2\r\n---');
    ok('a property edit keeps the file\'s line ending (CRLF) and the --- lines as written'); }
  assert.equal(renameTag(t, 'project', 'work'), t.replace('project/alpha', 'work/alpha'));
  assert.equal(renameTag('a #q4 b `#q4` #q4x (#q4)\n```\n#q4\n```\n#Q4.', 'q4', 'q1'), 'a #q1 b `#q4` #q4x (#q1)\n```\n#q4\n```\n#q1.');
  assert.equal(renameTag(t, 'q4', 'bad tag'), t);
  ok('renaming a tag changes it in the text and the front matter, nested tags too, never inside code or longer tags'); }

// D10: CriticMarkup on any text (Read view, exports, AI tools)
{
  const t = 'Hello {++new ++}world{-- old--}. {~~cat~>dog~~} and {==this==}{>>Ada, 2026-11-20 14:05: Why?<<}{>>Bob, 2026-11-20 15:00: Because<<} `{++code++}`';
  assert.deepEqual(listChanges(t).map((c) => c.kind + ':' + c.text), ['ins:new ', 'del: old', 'sub:dog', 'hl:this', 'comment:Ada, 2026-11-20 14:05: Why?', 'comment:Bob, 2026-11-20 15:00: Because']);
  assert.equal(acceptCm(t), 'Hello new world. dog and {==this==}{>>Ada, 2026-11-20 14:05: Why?<<}{>>Bob, 2026-11-20 15:00: Because<<} `{++code++}`');
  assert.equal(rejectCm(t), 'Hello world old. cat and {==this==}{>>Ada, 2026-11-20 14:05: Why?<<}{>>Bob, 2026-11-20 15:00: Because<<} `{++code++}`');
  assert.equal(cleanCm(t), 'Hello new world. dog and this `{++code++}`'); assert.equal(acceptCm(t, listChanges(t)[1].from), t.replace('{-- old--}', ''));
  assert.deepEqual(parseComment('Ada, 2026-11-20 14:05: Why? Yes: really'), { author: 'Ada', date: '2026-11-20 14:05', text: 'Why? Yes: really' }); assert.deepEqual(parseComment('Plain note'), { author: '', date: '', text: 'Plain note' });
  assert.equal(commentBody('Ada, Inc', 'a <<b', '2026-11-20 10:00'), 'Ada  Inc, 2026-11-20 10:00: a ‹‹b');
  ok('CriticMarkup: list, accept, reject (one or all), clean; never inside code; comments carry author and time'); }

// the / menu registry
{
  assert(INSERTS.every((i) => CATEGORIES.includes(i.cat) && (i.turn || i.run) && i.label && (i.icon || i.badge)));
  assert.equal(new Set(INSERTS.map((i) => i.id)).size, INSERTS.length); ok('every insert has a category, an action and an icon, and a unique id');
  const all = filterInserts('', { recent: ['math', 'h2'] });
  assert.deepEqual(all.slice(0, 2).map((x) => [x.group, x.item.id]), [['Recent', 'math'], ['Recent', 'h2']]); assert.equal(all.filter((x) => x.group !== 'Recent' && !x.item.block).length, INSERTS.length);
  assert.deepEqual([...new Set(all.slice(2 + INSERTS.length).map((x) => x.group))], ['Actions', 'Colour']);
  ok('with no query the menu shows recent items, then every category, then the actions and colours of the block (Notion)');
  {
    const h2 = filterInserts('h2', { recent: [], hasText: true }).slice(0, 2);
    assert.deepEqual(h2.map((x) => [x.item.id, x.mode]), [['h2', 'insert'], ['h2', 'turn']]);
    assert.equal(filterInserts('h2', { recent: [] })[0].mode, undefined);
    const full = filterInserts('', { recent: [], hasText: true });
    assert(full.some((x) => x.group === 'Turn into' && x.item.id === 'h1') && full.filter((x) => x.group === 'Basic' && x.item.turn).every((x) => x.mode === 'insert'));
    ok('on a line with text, a block is offered twice: insert below, or turn this line into it');
    assert.deepEqual(filterInserts('red', { recent: [] }).slice(0, 2).map((x) => x.item.id), ['colour-red', 'bg-red']);
    assert.equal(filterInserts('delete', { recent: [] })[0].item.id, 'act-delete'); assert(filterInserts('delete', { recent: [] })[0].item.danger);
    assert.equal(filterInserts('dup', { recent: [] })[0].item.id, 'act-duplicate'); assert.equal(filterInserts('move up', { recent: [] })[0].item.id, 'act-up');
    assert.equal(filterInserts('2 col', { recent: [] })[0].item.id, 'columns-2'); assert.equal(filterInserts('tdl', { recent: [] })[0].item.id, 'task');
    assert.deepEqual([...new Set(filterInserts('turn', { recent: [], hasText: true }).map((x) => x.mode))], ['turn']); assert(filterInserts('turn', { recent: [], hasText: true }).length >= 9);
    ok('/turn lists every block the line can become');
    ok('/red, /delete, /dup, /move up, /2 col and initials (/tdl) find colours, actions and blocks');
  }
  assert.equal(filterInserts('h2', { recent: [] })[0].item.id, 'h2'); assert.equal(filterInserts('todo', { recent: [] })[0].item.id, 'task');
  assert.equal(filterInserts('equation', { recent: [] })[0].item.id, 'math'); assert.equal(filterInserts('[[', { recent: [] })[0].item.id, 'link');
  assert(filterInserts('cal', { recent: [] }).slice(0, 6).every((x) => x.item.id.startsWith('callout'))); assert.equal(filterInserts('columns', { recent: [] })[0].item.id, 'columns-2'); assert.equal(filterInserts('toggle', { recent: [] })[0].item.id, 'toggle'); assert.equal(filterInserts('toc', { recent: [] })[0].item.id, 'toc');
  ok('search matches labels and aliases (h2, todo, equation, [[, columns, toggle, toc)');
  const t = filterInserts('3x4', { recent: [] }); assert.equal(t.length, 1); assert.deepEqual(t[0].args, { rows: 3, cols: 4 }); assert.deepEqual(filterInserts('table 2×5', { recent: [] })[0].args, { rows: 2, cols: 5 });
  ok('/3x4 inserts a table of that size');
  assert.equal(filterInserts('zzzz', { recent: [] }).length, 0); ok('no match gives an empty menu');
}

// SmartArt and Design ideas (P9)
{
  const { parseItems, smartArt, SMART_TYPES } = await import('../src/renderer/slides-smartart.js');
  const { designIdeas, BLOCKS } = await import('../src/renderer/slides-designer.js');
  const { parseDeck: pd } = await import('../src/renderer/slides-core.js');
  assert.deepEqual(parseItems('- A\n  - a1\n- B\n1. C'), [{ text: 'A', depth: 0, children: [{ text: 'a1', depth: 2, children: [] }] }, { text: 'B', depth: 0, children: [] }, { text: 'C', depth: 0, children: [] }]); ok('diagram lists keep their nesting');
  for (const [t] of SMART_TYPES) { const h = smartArt(t, '- One\n- Two\n  - sub\n- <b>Three</b>', 800, 400); assert.match(h, /<svg class="sm-svg"/, t); assert.match(h, /One/); assert.doesNotMatch(h, /<b>Three<\/b>/, `${t} escapes text`); }
  ok(`all ${SMART_TYPES.length} diagram types draw and escape their text`);
  const slide = '\n<!-- section: Plan -->\n## Our plan\n\n- Research\n- Design\n- Build\n- Launch\n\n<!--\nSay it slowly\n-->\n';
  const ids = designIdeas(slide).map((x) => x.id); assert(['cards', 'process', 'chevron', 'cycle', 'pyramid'].every((k) => ids.includes(k)), ids.join());
  const applied = designIdeas(slide).find((x) => x.id === 'process').chunk; assert.match(applied, /<!-- section: Plan -->/); assert.match(applied, /Say it slowly/); assert.match(applied, /::: smartart type=process x=88 y=200 w=1104 h=260\n- Research\n- Design\n- Build\n- Launch\n:::/);
  ok('design ideas offer diagrams and layouts and keep sections and notes');
  assert.equal(designIdeas('## Plan\n\n- 2025: Pilot\n- 2026: Launch\n')[0].id, 'timeline'); assert(designIdeas('## Team\n\n![](a.png)\n\nWe ship\n').some((x) => x.id === 'image-right')); assert(designIdeas('## 42%\n\nGrowth\n').some((x) => x.id === 'big-number'));
  assert.equal(designIdeas('::: box x=1 y=1\nHi\n:::\n').length, 0); ok('dates suggest a timeline, pictures suggest picture layouts, hand-placed slides get no ideas');
  for (const [, , body] of BLOCKS) assert.equal(pd('---\nmarp: true\n---\n\n' + body).slides.length, 1); ok('building blocks are single slides');
}

// templates and placeholders
{
  const T = await import('../src/renderer/slides-templates.js');
  const { parseDeck: pd, placeholdersFor, splitTitle, mastersFor } = await import('../src/renderer/slides-core.js');
  assert.equal(T.BUILTIN.length, 8);
  for (const text of T.BUILTIN) {
    const info = T.templateInfo(text); const d = pd(text);
    assert(info.name && info.description && info.variants.length === 2, info.name);
    assert.deepEqual(d.masters.map((m) => m.master), ['all', 'title', 'section'], info.name);
    assert(d.shown.length >= 3, info.name); assert(d.global.paper && d.global.accent && d.global['heading-font'], info.name);
    for (const v of info.variants) assert.equal(Object.keys(v.tokens).length, 5, `${info.name} ${v.name}`);
  }
  ok('the 8 built-in templates have tokens, variants, masters for all/title/section and sample slides');
  const swiss = T.BUILTIN.find((x) => T.templateInfo(x).name === 'Swiss');
  const deckText = T.newDeckFrom({ ...T.templateInfo(swiss), text: swiss, builtin: true }, 'Launch plan');
  assert.match(deckText, /^---\nmarp: true\ntemplate: Templates\/Swiss\.slides\ntitle: Launch plan\n---\n/); assert.match(deckText, /# Launch plan/); assert.doesNotMatch(deckText, /<!-- master/); ok('a new deck links the template and copies its sample slides');
  const d = pd(deckText, { template: swiss });
  const ttl = d.slides.find((x) => x.layout === 'title'), body = d.slides.find((x) => x.layout === 'default'), two = d.slides.find((x) => x.layout === 'two-columns');
  assert.deepEqual(Object.keys(placeholdersFor(d, ttl)).sort(), ['subtitle', 'title']); assert.deepEqual(mastersFor(d, ttl).map((m) => m.master), ['title']); ok('title only: the title master replaces the all-slides master');
  assert.deepEqual(Object.keys(placeholdersFor(d, body)).sort(), ['body', 'title']); assert.deepEqual(Object.keys(placeholdersFor(d, two)), []); assert.deepEqual(mastersFor(d, two).map((m) => m.master), ['all']); ok('content slides use the title and body placeholders; two-column slides keep their layout and the decorations');
  assert.deepEqual(splitTitle('Intro\n\n## Title\n\n- a'), { title: '## Title', rest: 'Intro\n\n- a' }); assert.deepEqual(splitTitle('```\n# not\n```\nx'), { title: '', rest: '```\n# not\n```\nx' }); ok('the title is the first heading outside code');
  const applied = T.applyTemplate('---\nmarp: true\ntheme: graphite\naccent: "#ff0000"\ntitle: Mine\n---\n\n# Hi\n', { ...T.templateInfo(swiss), text: swiss, builtin: true });
  assert.equal(applied, '---\nmarp: true\ntitle: Mine\ntemplate: Templates/Swiss.slides\n---\n\n# Hi\n'); ok('applying a template removes the deck\'s own design keys and keeps its slides');
  const saved = T.templateFromDeck(deckText, { name: 'Mine', description: 'For me' }, swiss); const si = T.templateInfo(saved); const sd = pd(saved);
  assert.equal(si.name, 'Mine'); assert.equal(sd.global.accent, '#e3120b'); assert.equal(sd.masters.length, 3); assert(sd.shown.length >= 3); assert.equal(si.variants.length, 2); ok('Save as template keeps the effective design, the masters and sample slides');
}

// charts
const spec = parseChartSpec('type: line\ntitle: T\nsource: Budget.sheet.md\nsheet: Costs\nrange: A1:G5\nby: rows');
const s = toSeries(sheetRange(sheetText, spec.sheet, spec.range), 'rows');
assert.deepEqual(s.categories, ['Q1', 'Q2', 'Q3', 'Q4']); assert.equal(s.series.length, 4); ok('chart series in rows skip text rows');
assert.match(chartSvg(s, spec), /<svg class="chart"/); ok('chart renders to SVG');
{
  // existing specs keep their exact text; the new keys round-trip in a fixed order
  for (const t of ['type: line\ntitle: T\nsource: Budget.sheet.md\nsheet: Costs\nrange: A1:G5\nby: rows', 'type: column\ntitle: Costs by quarter\nsource: Budget.sheet.md\nsheet: Costs\nrange: A1:G5\nstacked: true']) assert.equal(specToText(parseChartSpec(t)), t);
  assert.deepEqual(Object.keys(parseChartSpec('type: pie\ntitle: X')).sort(), ['by', 'stacked', 'title', 'type'], 'no new keys appear on an old spec');
  const full = 'type: combo\ntitle: Revenue and margin\nsource: Budget.sheet.md\nsheet: Costs\nrange: A1:G5\nstacked: true\nlines: Margin\nsecondary: true\nlabels: true\nxtitle: Month\nytitle: Euro\ny2title: Margin (%)';
  const fs1 = parseChartSpec(full); assert.equal(specToText(fs1), full); assert.equal(fs1.labels, true); assert.equal(fs1.secondary, true); assert.equal(fs1.y2title, 'Margin (%)');
  assert.equal(parseChartSpec('Type: Donut\nxTitle: Month\nLabels: false').xtitle, 'Month'); assert.equal(specToText(parseChartSpec('type: donut\nlabels: false')), 'type: donut');
  ok('chart spec: old specs byte-identical, donut, combo, axis titles and labels round-trip');
  // a chart edited from the page bar changes one line and nothing else
  const block = 'type:   column\ntitle: Sales\ndata:\n| a | b: c |\n| --- | --- |\n| x | 1 |';
  assert.equal(setSpecKey(block, 'type', 'donut'), block.replace('type:   column', 'type:   donut'));
  assert.equal(setSpecKey(block, 'labels', true), 'type:   column\ntitle: Sales\nlabels: true\ndata:\n| a | b: c |\n| --- | --- |\n| x | 1 |');
  assert.equal(setSpecKey(setSpecKey(block, 'labels', true), 'labels', false), block);
  assert.equal(setSpecKey('type: line\nrange: A1:B3\n', 'xtitle', 'Month'), 'type: line\nrange: A1:B3\nxtitle: Month\n');
  assert.equal(setSpecKey(block, 'b', 'x'), 'type:   column\ntitle: Sales\nb: x\ndata:\n| a | b: c |\n| --- | --- |\n| x | 1 |', 'data rows are never read as keys');
  ok('chart spec: setSpecKey rewrites one line in place, adds before data, removes on false');
  // drawing: donut, combo with a secondary axis, axis titles and value labels
  const d = { categories: ['Jan', 'Feb', 'Mar'], series: [{ name: 'Revenue', values: [1200, 1500, 900] }, { name: 'Costs', values: [800, 900, 950] }, { name: 'Margin', values: [33, 40, -5] }] };
  const count = (svg, re) => (svg.match(re) || []).length;
  // numbers are drawn in the host's locale: build the expected text with the same formatter
  const nf = (v) => new Intl.NumberFormat(undefined, { notation: Math.abs(v) >= 10000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(v);
  const reEsc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const dn = chartSvg({ categories: d.categories, series: [d.series[0]] }, { type: 'donut', labels: true });
  assert.equal(count(dn, /class="ch-slice"/g), 3); assert.match(dn, new RegExp(`class="ch-total"[^>]*>${reEsc(nf(3600))}<`)); assert(dn.includes(`>${nf(1500)}<`)); assert.doesNotMatch(dn, /%</); assert.match(dn, / A[\d.]+,[\d.]+ 0 0 0 /, 'inner arc drawn back');
  assert.match(chartSvg({ categories: ['a'], series: [{ name: 'S', values: [5] }] }, { type: 'donut' }), /fill-rule="evenodd"/); ok('donut draws ring slices, the total in the middle and value labels');
  { // the centre text fits the hole: shrunk on a small donut, left out when even small text would not fit
    const big = chartSvg({ categories: ['a', 'b'], series: [{ name: 'A very long series name indeed', values: [123456789.5, 1] }] }, { type: 'donut' }, { width: 640, height: 360 });
    const sz = Number(big.match(/class="ch-total"[^>]*style="font-size:(\d+)px"/)[1]); assert(sz >= 10 && sz <= 20);
    const sub = big.match(/class="ch-sub"[^>]*>([^<]*)</)?.[1] || ''; assert(sub.length <= 18 && (sub === '' || sub.endsWith('…')), sub);
    const tiny = chartSvg({ categories: ['a', 'b'], series: [{ name: 'S', values: [1234567, 7654321] }] }, { type: 'donut' }, { width: 120, height: 110 });
    assert.doesNotMatch(tiny, /ch-sub/); const ts = tiny.match(/class="ch-total"[^>]*style="font-size:(\d+)px"/); assert(!ts || Number(ts[1]) < 20);
    ok('the donut total shrinks to fit its hole and the series name is cut or left out');
  }
  assert.deepEqual(comboLines(d.series, {}), [false, false, true]); assert.deepEqual(comboLines(d.series, { lines: 'costs, margin' }), [false, true, true]); assert.deepEqual(comboLines(d.series, { lines: 'Nope' }), [false, false, true]);
  const cb = chartSvg(d, parseChartSpec('type: combo\nsecondary: true\nlabels: true\nxtitle: Month\nytitle: Euro\ny2title: Margin (%)'));
  assert.equal(count(cb, /class="ch-bar"/g), 6); assert.equal(count(cb, /class="ch-line" d="M\d/g), 1); assert.equal(count(cb, /class="ch-axis"/g), 3); assert.match(cb, /rotate\(-90\)" text-anchor="middle">Euro</); assert.match(cb, /rotate\(90\)" text-anchor="middle">Margin \(%\)</);
  assert(count(cb, /class="ch-tick ch-tick2"/g) >= 3, 'secondary ticks'); assert.match(cb, new RegExp(`class="ch-tick ch-tick2"[^>]*>${reEsc(nf(40))}<`)); assert.equal(count(cb, /class="ch-val"/g), 9);
  assert.match(cb, /<g transform="translate\(\d+(\.\d+)?,0\)"><path class="ch-line" d="M-2,-4 L14,-4" style="stroke:var\(--ch-3\)"\/><path d="M6,-9.5/, 'the line series shows a line and its mark in the legend');
  const one = chartSvg(d, parseChartSpec('type: combo')); assert.equal(count(one, /class="ch-tick ch-tick2"/g), 0); assert.equal(count(one, /class="ch-axis"/g), 0); assert.equal(count(one, /class="ch-val"/g), 0);
  ok('combo draws bars and a line, with a secondary axis only when asked; axis titles and value labels');
  const hb = chartSvg(d, { type: 'bar', xtitle: 'Euro', labels: true }); assert.match(hb, /class="ch-axis" x="[\d.]+" y="\d+" text-anchor="middle">Euro</); assert(hb.includes(`text-anchor="end">${nf(-5)}<`), 'negative bar label on the left');
  assert.equal(count(chartSvg(d, { type: 'pie', xtitle: 'x', ytitle: 'y' }), /ch-axis/g), 0); ok('bar labels sit past the bar end; pies ignore axis titles');
  {
    // a negative column that reaches the bottom of the axis keeps its label inside the bar, above the category labels
    const neg = chartSvg({ categories: ['a', 'b'], series: [{ name: 'S', values: [10, -10] }] }, { type: 'column', labels: true });
    const cat = Number(neg.match(/class="ch-cat" x="[\d.]+" y="([\d.]+)"/)[1]);
    const lowBar = neg.match(/<rect class="ch-bar" x="[\d.]+" y="([\d.]+)" width="[\d.]+" height="([\d.]+)"[^>]*><title>S, b/);
    const negY = Number(neg.match(new RegExp(`class="ch-val" x="[\\d.]+" y="([\\d.]+)"[^>]*>${reEsc(nf(-10))}<`))[1]);
    assert(negY <= Number(lowBar[1]) + Number(lowBar[2]) && negY < cat - 10, `negative label ${negY} inside the bar, clear of categories at ${cat}`);
    const room = chartSvg({ categories: ['a', 'b'], series: [{ name: 'S', values: [100, -5] }] }, { type: 'column', labels: true });
    const rb = room.match(/<rect class="ch-bar" x="[\d.]+" y="([\d.]+)" width="[\d.]+" height="([\d.]+)"[^>]*><title>S, b/); const ry = Number(room.match(new RegExp(`class="ch-val" x="[\\d.]+" y="([\\d.]+)"[^>]*>${reEsc(nf(-5))}<`))[1]);
    assert(ry > Number(rb[1]) + Number(rb[2]), 'with room below, the label sits under the negative bar end');
    // stacked: negatives stack down from zero, so a negative segment is drawn and labelled
    const st = chartSvg({ categories: ['a'], series: [{ name: 'P', values: [30] }, { name: 'N', values: [-20] }, { name: 'M', values: [-10] }] }, { type: 'column', stacked: true, labels: true });
    const seg = (nm) => st.match(new RegExp(`<rect class="ch-bar" x="[\\d.]+" y="([\\d.]+)" width="[\\d.]+" height="([\\d.]+)"[^>]*><title>${nm}, a`)).slice(1).map(Number);
    const [py, ph] = seg('P'), [ny, nh] = seg('N'), [my, mh] = seg('M');
    assert(nh > 0 && mh > 0, 'negative segments have a height'); assert.equal(Math.round((py + ph) * 10), Math.round(ny * 10), 'N starts at zero, where P ends'); assert.equal(Math.round((ny + nh) * 10), Math.round(my * 10), 'M continues below N');
    assert(Math.abs(nh - 2 * mh) < 0.01 && Math.abs(ph - 1.5 * nh) < 0.01, 'segment lengths follow the values'); assert(st.includes(`>${nf(-20)}<`), 'negative segment labelled');
    assert(my + mh <= Number(st.match(/class="ch-cat" x="[\d.]+" y="([\d.]+)"/)[1]) - 16 + 0.01, 'the axis reaches the negative total');
    // areas: every run between blank cells is closed down to the baseline
    const ar = chartSvg({ categories: ['a', 'b', 'c', 'd', 'e'], series: [{ name: 'S', values: [1, 2, null, 3, 4] }] }, { type: 'area' });
    const fills = [...ar.matchAll(/<path class="ch-area" d="([^"]+)"/g)].map((m) => m[1]); assert.equal(fills.length, 2);
    for (const f of fills) assert.match(f, /^M[\d.]+,[\d.]+ L[\d.]+,[\d.]+ +L[\d.]+,[\d.]+ L[\d.]+,[\d.]+Z$/, f);
    const one = chartSvg({ categories: ['a', 'b'], series: [{ name: 'S', values: [1, 2] }] }, { type: 'area' }); assert.equal(count(one, /class="ch-area"/g), 1);
    ok('negative labels stay clear of category labels; stacked negatives stack down from zero; area gaps close each run');
  }
}

// paste and Word: HTML from other apps becomes Markdown; a page exports to a Word file with real structure
{
  const win = new Window(); win.document.write('<!DOCTYPE html><html><body></body></html>');
  Object.assign(globalThis, { window: win, document: win.document, DOMParser: win.DOMParser });
  const word = `<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><style>p.MsoNormal{}</style></head><body><p class=MsoTitle>Quarterly plan<o:p></o:p></p><p class=MsoNormal>We <b>ship</b> the <i>new</i> editor and <span style='background:yellow;mso-highlight:yellow'>hit</span> targets.</p><p class=MsoListParagraphCxSpFirst style='mso-list:l0 level1 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>·<span>&nbsp;&nbsp;</span></span><![endif]>First</p><p class=MsoListParagraphCxSpMiddle style='mso-list:l0 level2 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>o<span>&nbsp;&nbsp;</span></span><![endif]>Nested</p><p class=MsoListParagraphCxSpLast style='mso-list:l0 level1 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>·<span>&nbsp;</span></span><![endif]>Second</p><p class=MsoNormal><o:p>&nbsp;</o:p></p><table class=MsoTableGrid><tr><td><p>Name</p></td><td><p>Score</p></td></tr><tr><td><p>Ada</p></td><td><p align=right>10</p></td></tr></table></body></html>`;
  const w = htmlToMarkdown(word);
  assert.equal(w.source, 'word');
  assert.equal(w.markdown, '# Quarterly plan\n\nWe **ship** the *new* editor and ==hit== targets.\n\n- First\n  - Nested\n- Second\n\n| Name | Score |\n| --- | ---: |\n| Ada | 10 |'.replace('---: |\n| Ada | 10 |', '--- |\n| Ada | 10  |'), w.markdown);
  const gd = htmlToMarkdown('<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-abc"><h1><span style="font-size:20pt">Title</span></h1><p><span style="font-weight:700">Bold</span><span> and </span><span style="font-style:italic">it</span><span> </span><a href="https://x.com"><span>link</span></a><span style="text-decoration:line-through"> gone</span></p><ul><li><p>a</p></li><li><p>b</p></li></ul></b>');
  assert.equal(gd.source, 'gdocs'); assert.equal(gd.markdown, '# Title\n\n**Bold** and *it* [link](https://x.com) ~~gone~~\n\n- a\n- b');
  const web = htmlToMarkdown('<article><h2>Hi</h2><p>Text <code>x</code> H<sub>2</sub>O</p><pre><code class="language-js">let a = 1;\nlet b;</code></pre><button>x</button><figure><img src="data:image/png;base64,AAAA" alt="A"><figcaption>Cap</figcaption></figure></article>');
  assert.equal(web.markdown, '## Hi\n\nText `x` H<sub>2</sub>O\n\n```js\nlet a = 1;\nlet b;\n```\n\n![A](data:image/png;base64,AAAA "Cap")'); assert.deepEqual(web.images, ['data:image/png;base64,AAAA']);
  assert(looksLikeMarkdown('# Title\ntext') && looksLikeMarkdown('see **this**') && !looksLikeMarkdown('just a sentence.') && !looksLikeMarkdown('a\tb\nc\td'));
  assert(isCodeHtml('<div style="font-family:Consolas;white-space:pre">x</div>') && !isCodeHtml('<p style="font-family:Consolas;white-space:pre">x</p>'));
  ok('paste: Word (lists, tables, highlight), Google Docs and web HTML become clean Markdown; images are collected; Markdown-looking text is detected');

  const src = 'Lead.\n\n# Plan\n\n[TOC]\n\nIntro **bold** [link](https://e.com) [[Wiki]]. Claim[^1]. Text {++added++} and {--gone--} and {~~old~>new~~}. {==Look==}{>>Ada, 2026-11-20 14:05: Check this<<}{>>Bob, 2026-11-20 15:00: Done<<}\n\n## Lists\n\n- a\n  - b\n- c\n\n1. one\n2. two\n\n> [!warning] Careful\n> Body text\n\n| A | B |\n| :-- | --: |\n| 1 | 2 |\n\n```js\nlet a = 1;\n```\n\n<div class="page-break"></div>\n\nEnd\n\n[^1]: Source.\n';
  const root = new DOMParser().parseFromString('<!DOCTYPE html><body>' + markdownIt.render(src), 'text/html').body;
  const bytes = await toDocx(root, { title: 'Plan', author: 'Tester', page: { size: 'Letter', landscape: true, header: true } });
  const zip = await JSZip.loadAsync(bytes); const xml = (f) => zip.file(f).async('string');
  const doc = await xml('word/document.xml'); const cm = await xml('word/comments.xml'); const ext = await xml('word/commentsExtended.xml');
  assert(doc.includes('w:pgSz w:w="15840" w:h="12240" w:orient="landscape"'), 'page size'); assert(doc.includes('w:pStyle w:val="Heading1"') && doc.includes('w:pStyle w:val="Heading2"'), 'headings');
  assert(/<w:ins [^>]*w:author="Tester"[^>]*>[\s\S]*?added/.test(doc) && /<w:del [^>]*>[\s\S]*?<w:delText[^>]*>gone/.test(doc) && /<w:delText[^>]*>old/.test(doc) && /<w:ins [^>]*>[\s\S]*?new/.test(doc), 'tracked changes');
  assert(cm.includes('w:author="Ada"') && cm.includes('w:author="Bob"') && cm.includes('Check this') && ext.includes('paraIdParent'), 'comments and reply'); assert(doc.includes('commentRangeStart') && doc.includes('commentReference'), 'comment anchors');
  assert(doc.includes('<w:tbl>') && doc.includes('w:val="right"') && doc.includes('Consolas') && doc.includes('w:type="page"') && doc.includes('w:numPr') && doc.includes('TOC \\h'), 'table, alignment, code, page break, lists, contents field');
  assert((await xml('word/footnotes.xml')).includes('Source.') && doc.includes('footnoteReference') && (await xml('word/footer1.xml')).includes('PAGE') && (await xml('word/header1.xml')).includes('Plan'), 'footnote, footer, header');
  const back = (await mammoth.convertToHtml({ buffer: Buffer.from(bytes) })).value;
  assert(back.includes('<h1>') && back.includes('<strong>') && back.includes('<table>') && back.includes('<ol>') && back.includes('<ul>') && back.includes('href="https://e.com"') && back.includes('Careful') && back.includes('Look'), back);
  const clean = await toDocx(root, { title: 'Plan', reviewMarks: false }); const cz = await JSZip.loadAsync(clean);
  assert(!(await cz.file('word/document.xml').async('string')).includes('<w:del ') && !(await cz.file('word/document.xml').async('string')).includes('commentRangeStart'), 'clean export');
  const pdfo = pdfOptions({ size: 'A5', landscape: true, margins: 'narrow', header: true }, 'T&C'); assert(Math.abs(pdfo.pageSize.width - 148 / 25.4) < 1e-9 && pdfo.landscape && pdfo.margins.left === 0.5 && pdfo.headerTemplate.includes('T&amp;C') && pdfo.footerTemplate.includes('pageNumber'));
  assert.equal(pageCss({ size: 'Letter', landscape: true, margins: 'wide' }), '@page{size:Letter landscape;margin:1in 2in 1in 2in}');
  ok('Word export: headings, lists, table with alignment, code, footnote, contents field, page break, header and footer, page size; suggestions become tracked changes and comments with replies; clean drops them; PDF page setup');
  { // #86: a resolved thread ([resolved] as its last reply) is a resolved Word comment, and the marker is not a reply
    const docxOf = async (md) => { const z = await JSZip.loadAsync(await toDocx(new DOMParser().parseFromString('<!DOCTYPE html><body>' + markdownIt.render(md), 'text/html').body, { title: 'R', author: 'Tester' })); const f = (n) => z.file(n)?.async('string'); return { cm: await f('word/comments.xml'), ext: await f('word/commentsExtended.xml') }; };
    const done = (ext) => [...ext.matchAll(/<w15:commentEx [^>]*?\/>/g)].map((x) => [/w15:paraIdParent=/.test(x[0]), (/w15:done="(\d)"/.exec(x[0]) || [])[1] || '']);
    const r1 = await docxOf('A {==claim==}{>>Ada, 2026-11-20 14:05: Source?<<}{>>Bob, 2026-11-20 15:00: Added<<}{>>Ada, 2026-11-21 09:00: [resolved]<<} and {==open==}{>>Bob, 2026-11-20 16:00: Later<<}{>>Ada, 2026-11-20 17:00: Ok<<}.\n');
    assert(!r1.cm.includes('[resolved]'), 'the marker is not exported as a reply'); assert.equal((r1.cm.match(/<w:comment /g) || []).length, 4);
    assert.deepEqual(done(r1.ext), [[false, '1'], [true, '1'], [false, ''], [true, '']], r1.ext);
    const r2 = await docxOf('Just {==this==}{>>Ada, 2026-11-20 14:05: Fix<<}{>>Bob, 2026-11-21 10:00: [resolved]<<}.\n');
    assert(!r2.cm.includes('[resolved]') && r2.cm.includes('Fix')); assert.deepEqual(done(r2.ext), [[false, '1']], 'a resolved comment with no replies is resolved too');
    const r3 = await docxOf('Re {==this==}{>>Ada, 2026-11-20 14:05: Fix<<}{>>Bob, 2026-11-21 10:00: [resolved]<<}{>>Ada, 2026-11-22 10:00: Not yet<<}.\n');
    assert(!r3.cm.includes('[resolved]') && r3.cm.includes('Not yet')); assert.deepEqual(done(r3.ext), [[false, ''], [true, '']], 'a reply after [resolved] reopens the thread');
    ok('Word export: a resolved thread is a resolved Word comment (with or without replies), its [resolved] marker is not a reply; a reopened thread is open');
  }
  for (const k of ['window', 'document', 'DOMParser']) delete globalThis[k];
}

{
  const { docInfo, infoRows, size, ago } = await import('../src/renderer/page-info.js');
  const t = '---\ntitle: X\n---\n# One\n\nHello [link](a.md) and [[Other]] #tag\n\n- [x] a\n- [ ] b\n\n```js\nconst ignored = 1;\n```\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n![pic](.asset/x.png) ![[Embed]] {==w==}{>>c<<} {++add++}\n';
  const i = docInfo(t);
  assert.equal(i.headings, 1); assert.equal(i.links, 2); assert.equal(i.images, 1); assert.equal(i.embeds, 1); assert.equal(i.tables, 1); assert.equal(i.codeBlocks, 1);
  assert.deepEqual(i.tasks, { done: 1, open: 1 }); assert.equal(i.comments, 1); assert.equal(i.suggestions, 1); assert.deepEqual(i.tags, ['tag']);
  assert(!/ignored/.test(JSON.stringify(i)) && i.words >= 8 && i.minutes === 1);
  assert.equal(size(900), '900 B'); assert.equal(size(2048), '2.0 KB'); assert.equal(ago(1000, 1000 + 5 * 60000), '5 min ago');
  assert(infoRows(i, 'a.md', { size: 100, mtimeMs: Date.now() }).some(([k, v]) => k === 'Tasks' && v === '1 of 2 done'));
  ok('Info: words, headings, links, images, embeds, tables, tasks, comments and suggestions are counted; code and front matter are not words');
}

// motion: transitions and animations
{
  const M = await import('../src/renderer/slides-motion.js');
  const mt = fx('Motion.slides.md'); const md = parseDeck(mt);
  const s1 = md.slides[0], s2 = md.slides[1];
  assert.deepEqual(s1.animations.map((a) => [a.target, a.effect, a.kind, a.trigger, a.duration, a.delay, a.repeat, a.by]), [['a', 'fade-in', 'entrance', 'click', 0.5, 0, 1, null], ['b', 'fly-in-up', 'entrance', 'with', 0.4, 0.2, 1, null], ['b', 'pulse', 'emphasis', 'after', 0.6, 0, 2, 'paragraph']]); ok('animation lines parse: target, effect, trigger, duration, delay, repeat, by paragraph');
  assert.equal(s2.transition, 'morph 0.8s'); assert.deepEqual(M.parseTransition(s2.transition), { name: 'morph', duration: 0.8 }); assert.equal(md.global.transition, 'fade'); ok('transitions per slide and for the whole deck');
  assert.equal(s1.notes, ''); assert.equal(s2.animations[0].target, 'body'); ok('animation blocks are not speaker notes');
  for (const a of s1.animations) assert.equal(M.parseAnim(M.animText(a)).effect, a.effect);
  assert.deepEqual(s1.animations.map(M.animText), ['#a fade-in', '#b fly-in-up with 0.4s delay=200ms', '#b pulse after repeat=2 by=paragraph']); const ch2 = { ...s1.animations[1], duration: 0.8 }; assert.equal(M.animText(ch2), '#b fly-in-up with 800ms delay=200ms'); ok('animation lines write back as they were typed; changed ones are rewritten');
  const fm2 = parseFrontmatter(mt); const ch = splitSlides(fm2.body);
  assert.equal(joinDeck(fm2.raw, ch.map((c, i) => M.setAnimations(c, parseDeck(mt).slides[i].animations))), mt); ok('rewriting the animations of every slide leaves the file byte-identical');
  const ch0 = M.setAnimations(ch[0], [...s1.animations.slice(1), s1.animations[0]]); assert.match(ch0, /animate: #b fly-in-up with 0.4s delay=200ms\nanimate: #b pulse after repeat=2 by=paragraph\nanimate: #a fade-in\n-->/); assert.equal(scanObjects(ch0).length, 2); ok('reordering animations rewrites only the animation block');
  assert.equal(M.setAnimations(ch[0], []).includes('animate'), false); ok('removing every animation removes the block');
  const steps = M.buildSteps(s1.animations, (a) => (a.target === 'b' ? 3 : 1));
  assert.deepEqual(steps.map((st) => st.map((x) => [x.anim.effect, x.anim.part ?? null, +x.start.toFixed(2)])), [[['fade-in', null, 0], ['fly-in-up', null, 0.2], ['pulse', 0, 0.6]], [['pulse', 1, 0]], [['pulse', 2, 0]]]); ok('build steps: with joins the click, after waits for the previous end, by paragraph adds a click per paragraph');
  assert.deepEqual(M.hiddenAtStart(s1.animations).map((a) => a.target), ['a', 'b']); ok('objects that enter start hidden');
  assert.equal(Object.keys(M.TRANSITIONS).length >= 24, true); for (const t of Object.keys(M.TRANSITIONS)) assert.equal(M.transitionFrames(t).length, 2); for (const e of Object.keys(M.EFFECTS)) assert(M.keyframes(M.parseAnim(`#x ${e}`)).length >= 2); ok('24+ transitions and every effect have keyframes');
}

// incremental lists (Marp fragmented lists) and Marp transition names (#9)
{
  const M = await import('../src/renderer/slides-motion.js');
  const { fragmentCount } = await import('../src/renderer/slides-core.js');
  const src = '---\nmarp: true\ntransition: push\n---\n\n# Steps\n\n* one\n* two\n  * two, deeper\n\n- not built\n\n1) first\n2) second\n\n1. not built\n\n::: box #b x=80 y=80 w=400 h=200\n* in a box\n:::\n\n---\n\n<!-- _transition: iris-in 1s -->\n\n```\n* code is text\n```\n\n<!-- master -->\n';
  const d = parseDeck(src);
  assert.deepEqual(d.slides.map(fragmentCount), [6, 0]); ok('fragmented lists: * bullets and 1) numbers build (nested ones too, in boxes too); -, + and 1. lists and code do not');
  const fm0 = parseFrontmatter(src); assert.equal(joinDeck(fm0.raw, splitSlides(fm0.body)), src); ok('a deck with fragmented lists and Marp transitions round-trips byte for byte');
  const builds = M.withFragments(d.slides[0].animations, 6); assert.equal(builds[0].target, M.FRAGMENTS); assert.equal(builds[0].effect, 'appear'); assert.equal(M.withFragments([], 0).length, 0);
  assert.equal(M.buildSteps(M.withFragments([M.parseAnim('#b fade-in')], 3), (a) => (a.target === M.FRAGMENTS ? 3 : 1)).length, 4); ok('fragmented items build one per click before the slide\'s own animation lines');
  assert.deepEqual(M.hiddenAtStart(builds).map((a) => a.target), [M.FRAGMENTS]); ok('fragmented items start hidden');
  assert.deepEqual(M.parseTransition(d.global.transition), { name: 'push-left', duration: 0.5 }); assert.equal(d.slides[1].transition, 'iris-in 1s'); assert.deepEqual(M.parseTransition(d.slides[1].transition), { name: 'iris', duration: 1 });
  for (const [marp, folio] of Object.entries(M.MARP_TRANSITIONS)) { assert(M.TRANSITIONS[folio], `${marp} maps to a Folio transition`); assert.equal(M.parseTransition(marp).name, folio); }
  assert.equal(M.parseTransition('no-such-thing').name, 'fade'); ok('Marp transition names (push, cover, iris-in, …) and _transition play as the nearest Folio transition; unknown names fade');
  const PM = await import('../src/renderer/slides-pptx-motion.js');
  const O = await import('../src/renderer/slides-objects.js');
  assert.deepEqual(O.listMarkers('* a\n  * b\n1) c'), { bullet: '*', ordered: ')' }); assert.deepEqual(O.listMarkers('- a\n* b\n1. c\n2) d'), { bullet: 'mixed', ordered: 'mixed' }); assert.deepEqual(O.listMarkers('Text *em* here'), { bullet: null, ordered: null });
  assert.equal(O.keepMarkers('- a\n  - b\n\n1. c\n2. d\n\n- new', { bullet: '*', ordered: ')' }), '* a\n  * b\n\n1) c\n2) d\n\n* new'); assert.equal(O.keepMarkers('- a\n1. b', { bullet: '-', ordered: '.' }), '- a\n1. b'); ok('the on-canvas editor keeps * and 1) markers of a box that builds; mixed markers are detected');
  assert.equal(PM.transitionXml('wipe 0.3s'), '<p:transition spd="fast"><p:wipe dir="l"/></p:transition>'); ok('a Marp transition exports as the matching PowerPoint transition');
  const X = await import('../src/renderer/slides-pptx.js');
  const runs = [{ text: 'Title', options: { breakLine: true } }, { text: 'one', options: { _frag: 1, breakLine: true } }, { text: 'two ', options: { _frag: 2 } }, { text: 'bold', options: { _frag: 2, bold: true, breakLine: true } }, { text: 'line', options: { _frag: 3, breakLine: true } }, { text: 'wrapped', options: { _frag: 3, breakLine: true } }, { text: 'plain', options: {} }];
  assert.deepEqual(X.fragmentRanges(runs), [[1, 1], [2, 2], [3, 4]]); assert(runs.every((r) => !('_frag' in r.options))); ok('fragmented items map to the PowerPoint paragraphs pptxgenjs writes (runs and line breaks counted), and the marks come off');
  const slideXml = '<p:sp><p:nvSpPr><p:cNvPr id="2" name="folio-body"/></p:nvSpPr><p:txBody><a:p><a:r><a:t>T</a:t></a:r></a:p><a:p></a:p><a:p></a:p></p:txBody></p:sp><p:sp><p:nvSpPr><p:cNvPr id="5" name="!!b"/></p:nvSpPr><p:txBody><a:p></a:p></p:txBody></p:sp>';
  const ft = PM.fragmentTargets(slideXml, [{ name: 'folio-body', ranges: [[1, 1], [2, 2]] }, { name: '!!b', ranges: [[0, 0]] }, { name: 'missing', ranges: [[0, 0]] }]);
  assert.deepEqual(ft, [{ spid: '2', paras: 3, pick: [[1, 1], [2, 2]] }, { spid: '5', paras: 1, pick: [[0, 0]] }]);
  const tx = PM.timingXml(M.withFragments([M.parseAnim('#b pulse')], 3), { ...PM.shapeIndex(slideXml), [M.FRAGMENTS]: ft });
  assert.deepEqual([...tx.matchAll(/<p:pRg st="(\d+)" end="(\d+)"\/>/g)].map((m) => [+m[1], +m[2], m.index]).map(([a, b]) => [a, b]), [[1, 1], [2, 2], [0, 0]]);
  assert.equal((tx.match(/nodeType="clickEffect"/g) || []).length, 4); assert.match(tx, /<p:bldP spid="2" grpId="0" build="p"/); ok('PowerPoint export: each fragmented item is its own click, by paragraph, before the slide\'s animations');
}

// rulers and Place: a block of the slide text becomes a free box in one minimal edit (#92)
{
  const { flowBlocks, placeFlowBlock } = await import('../src/renderer/slides-core.js');
  const chunk = '\n<!-- layout: title -->\n# Big title <!-- note -->\n\nIntro line\n\n- One\n- Two\n\n::: box #a x=1 y=2 w=3 h=4\nIn a box\n:::\n\n> Quote\n';
  const bl = flowBlocks(chunk);
  assert.deepEqual(bl.map((b) => [b.k, b.type, b.from, b.to, b.clean]), [[0, 'heading', 2, 2, true], [1, 'paragraph', 4, 4, true], [2, 'bullet_list', 6, 7, true], [3, 'blockquote', 13, 13, true]]);
  ok('flowBlocks finds the top-level blocks of the slide text and their lines, skipping directives and placed objects');
  const placed = placeFlowBlock(chunk, 2, { x: 80.4, y: 200, w: 400, h: 90.6 });
  assert.equal(placed, '\n<!-- layout: title -->\n# Big title <!-- note -->\n\nIntro line\n\n::: box #a x=1 y=2 w=3 h=4\nIn a box\n:::\n\n> Quote\n\n::: box #box-1 x=80 y=200 w=400 h=91\n- One\n- Two\n:::\n');
  ok('Place moves the block\'s lines unchanged into a new ::: box at whole pixels; the rest of the slide is byte-identical');
  assert.equal(placeFlowBlock(chunk, 0, { x: 0, y: 0, w: 10, h: 10 }, { align: 'center' }).match(/::: box #box-1 .*\n# Big title <!-- note -->\n:::/)[0].split('\n')[0], '::: box #box-1 x=0 y=0 w=10 h=10 align=center');
  const deck = '---\nmarp: true\n---\n\n' + placed; const fm = parseFrontmatter(deck); assert.equal(joinDeck(fm.raw, splitSlides(fm.body)), deck);
  assert.deepEqual(parseDeck(deck).slides[0].objects.map((o) => o.id), ['a', 'box-1']); ok('a placed block round-trips and parses as a box; alignment is carried as align=');
  const mixed = 'Text\n::: box #x x=0 y=0 w=1 h=1\nB\n:::\nmore text';
  assert.deepEqual(flowBlocks(mixed).map((b) => [b.from, b.to, b.clean]), [[0, 4, false]]); assert.equal(placeFlowBlock(mixed, 0, { x: 0, y: 0, w: 1, h: 1 }), mixed);
  assert.equal(placeFlowBlock(chunk, 9, { x: 0, y: 0, w: 1, h: 1 }), chunk); ok('a block that shares lines with a placed object (or does not exist) is left alone');
  const { withoutComments } = await import('../src/renderer/slides-core.js');
  assert.equal(withoutComments('a <!-- x --> b <!--y-->c'), 'a  b c'); assert.equal(withoutComments('no comments'), 'no comments');
  for (const tricky of ['a <!-- open', '<!<!-- x -->-- y', '<!--<!-- x -->', 'x <!-- a --> <!-- b']) assert.equal(withoutComments(tricky), tricky === '<!--<!-- x -->' ? '' : null, tricky);
  const sneaky = '\n# Title <!-- note\n\nText\n'; assert(!flowBlocks(sneaky).some((b) => b.clean && b.from <= 1 && b.to >= 1)); assert.equal(placeFlowBlock(sneaky, 0, { x: 0, y: 0, w: 1, h: 1 }), sneaky);
  ok('comments are taken out one at a time up to the first -->; a line left with an open or rebuilt <!-- is never treated as plain text, so it is not moved');
}

// per-word colour and size, WordArt-style effects and text columns (#93)
{
  const SP = await import('../src/renderer/slides-span.js');
  assert.deepEqual(SP.parseSpanAttrs('color=red bg=yellow'), { color: 'red', bg: 'yellow' }); // the page syntax, unchanged
  assert.deepEqual(SP.parseSpanAttrs('size=48 color=#0a5c36 outline=#111,2 glow=yellow,10 text-shadow=soft gradient=red,blue,45'), { size: '48', color: '#0a5c36', outline: '#111,2', glow: 'yellow,10', 'text-shadow': 'soft', gradient: 'red,blue,45' });
  for (const bad of ['foo=1', 'color=rebeccapurple', 'size=big', 'size=1000', 'outline=#111,2,3', 'gradient=red', 'text-shadow=huge', 'color=red color=blue', 'color=red;x:1', '']) assert.equal(SP.parseSpanAttrs(bad), null, bad);
  ok('a styled word takes the page keys (color, bg) and more (size, outline, glow, text-shadow, gradient); anything unknown or malformed is plain text');
  assert.deepEqual(SP.spanCss({ color: 'red', size: '48' }), ['color:var(--content-red)', '-webkit-text-fill-color:currentColor', 'font-size:48px']); assert.equal(SP.colorCss('blue', true), 'var(--content-blue-bg)');
  const fx = SP.effectCss({ outline: '#111,3', glow: 'yellow', 'text-shadow': 'hard', gradient: 'red,#00f' });
  assert.deepEqual(fx.css, ['-webkit-text-stroke:3px #111', 'paint-order:stroke fill', 'text-shadow:0 0 10px var(--content-yellow), 0 0 20px var(--content-yellow), 3px 3px 0 rgba(0,0,0,.85)']);
  assert.equal(fx.grad, 'linear-gradient(90deg, var(--content-red), #00f)'); assert.equal(SP.columnsCss({ columns: '3', gap: '20' }), 'column-count:3;column-gap:20px'); assert.equal(SP.columnsCss({ columns: '1' }), null);
  ok('author colours are --content-* tokens; effects become text-stroke, text-shadow and a clipped gradient; columns=N gap= become CSS columns');
  const src = '---\nmarp: true\n---\n\n# A [big]{size=96 color=red} word, [this]{color=blue bg=yellow} and [x]{nope=1}\n\n::: box #art x=80 y=300 w=700 h=160 outline=#111,2 gradient=red,blue,90 columns=2 gap=24 text-shadow=soft glow=pink,8\nWord[Art]{gradient=green,purple}\n:::\n';
  const fm = parseFrontmatter(src); assert.equal(joinDeck(fm.raw, splitSlides(fm.body)), src);
  const art = parseDeck(src).slides[0].objects[0]; assert.deepEqual([art.attrs.outline, art.attrs.gradient, art.attrs.columns, art.attrs['text-shadow'], art.attrs.glow], ['#111,2', 'red,blue,90', '2', 'soft', 'pink,8']);
  const moved = setObjectAttrs(splitSlides(fm.body)[0], 0, { x: 100 }); assert.match(moved, /^::: box #art x=100 y=300 w=700 h=160 outline=#111,2 gradient=red,blue,90 columns=2 gap=24 text-shadow=soft glow=pink,8$/m);
  ok('a deck with styled words, box effects and columns round-trips byte for byte; moving the box keeps every attribute');
  const { SlideSpan } = await import('../src/renderer/slides-text.js');
  const StarterKit = (await import('@tiptap/starter-kit')).default; const Highlight = (await import('@tiptap/extension-highlight')).default;
  const ext = [StarterKit.configure({ codeBlock: false }), Highlight, SlideSpan]; const mgr = new MarkdownManager({ extensions: ext, markedOptions: { gfm: true } });
  const viaEditor = (m) => mgr.serialize(getSchema(ext).nodeFromJSON(mgr.parse(m)).toJSON());
  for (const m of ['A [big **bold**]{size=72 color=red} word', '- [one]{gradient=red,blue,0 outline=#111,2}\n- two', '[a]{color=red} and [b]{glow=yellow,10 size=40}']) assert.equal(viaEditor(m), m);
  ok('the on-canvas text editor keeps styled words exactly as written (keys in their order)');
  const X = await import('../src/renderer/slides-pptx.js');
  assert.deepEqual(X.parseTextShadow('rgb(255, 204, 0) 0px 0px 12px, rgba(0, 0, 0, 0.85) 3px 3px 0px'), [{ color: 'rgb(255, 204, 0)', x: 0, y: 0, blur: 12 }, { color: 'rgba(0, 0, 0, 0.85)', x: 3, y: 3, blur: 0 }]);
  assert.deepEqual(X.parseLinearGradient('linear-gradient(45deg, oklch(0.5 0.17 25), rgb(0, 0, 255) 100%)'), { angle: 45, stops: ['oklch(0.5 0.17 25)', 'rgb(0, 0, 255)'] });
  const rpr = '<a:r><a:rPr lang="x-fx-1" altLang="en-US" sz="2400" dirty="0"><a:ln w="19050"><a:solidFill><a:srgbClr val="111111"/></a:solidFill></a:ln><a:solidFill><a:srgbClr val="000000"/></a:solidFill><a:effectLst><a:glow rad="1"><a:srgbClr val="FFCC00"/></a:glow></a:effectLst><a:latin typeface="Inter"/></a:rPr><a:t>Hi</a:t></a:r><a:rPr lang="x-fx-2" altLang="en-US" dirty="0"/>';
  const done = X.applyTextFx(rpr, { 1: { gradient: { angle: 180, stops: ['FF0000', '0000FF'] }, shadow: { color: '000000', alpha: 0.5, blur: 4, dist: 2, dir: 90 } } });
  assert.equal(done, '<a:r><a:rPr lang="en-US" sz="2400" dirty="0"><a:ln w="19050"><a:solidFill><a:srgbClr val="111111"/></a:solidFill></a:ln><a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:srgbClr val="FF0000"/></a:gs><a:gs pos="100000"><a:srgbClr val="0000FF"/></a:gs></a:gsLst><a:lin ang="5400000" scaled="0"/></a:gradFill><a:effectLst><a:glow rad="1"><a:srgbClr val="FFCC00"/></a:glow><a:outerShdw blurRad="38100" dist="19050" dir="5400000" algn="ctr" rotWithShape="0"><a:srgbClr val="000000"><a:alpha val="50000"/></a:srgbClr></a:outerShdw></a:effectLst><a:latin typeface="Inter"/></a:rPr><a:t>Hi</a:t></a:r><a:rPr lang="en-US" dirty="0"/>');
  ok('PowerPoint export: a gradient fill replaces the run colour and a shadow joins the glow, in schema order; markers come off');
  const sp = '<p:sp><p:nvSpPr><p:cNvPr id="4" name="!!cols"/></p:nvSpPr><p:txBody><a:bodyPr wrap="square" rtlCol="0"></a:bodyPr></p:txBody></p:sp><p:sp><p:nvSpPr><p:cNvPr id="5" name="other"/></p:nvSpPr><p:txBody><a:bodyPr wrap="square"/></p:txBody></p:sp>';
  assert.equal(X.applyColumns(sp, [{ name: '!!cols', n: 2, gap: 24 }]), sp.replace('<a:bodyPr wrap="square" rtlCol="0">', '<a:bodyPr wrap="square" rtlCol="0" numCol="2" spcCol="228600">'));
  ok('PowerPoint export: text columns are numCol and spcCol on the box\'s text body');
}

// review fixes on the slides leftovers (#9, #92, #93)
{
  const O = await import('../src/renderer/slides-objects.js'); const M = await import('../src/renderer/slides-motion.js'); const PM = await import('../src/renderer/slides-pptx-motion.js');
  const C = await import('../src/renderer/slides-core.js'); const SP = await import('../src/renderer/slides-span.js'); const X = await import('../src/renderer/slides-pptx.js');
  assert.deepEqual(O.listMarkers('* one\n* two\n\n- - -\n\n***\n'), { bullet: '*', ordered: null }); assert.deepEqual(O.listMarkers('> * quoted\n> - other'), { bullet: 'mixed', ordered: null });
  ok('list markers: rules (- - -, ***) are not items; lists in quotes count');
  assert.equal(C.fragmentCount(C.parseDeck('> * a\n> * b\n').slides[0]), 2); ok('incremental items in a quote are counted');
  for (const bad of ['text-shadow=constructor', 'text-shadow=toString', 'gradient=red,,blue', 'gradient=,red,blue']) assert.equal(SP.parseSpanAttrs(bad), null, bad);
  assert.deepEqual(SP.effectCss({ 'text-shadow': 'constructor' }).css, []); ok('only real effect names and complete gradients make a styled word');
  const { SlideSpan, patchSpanAttrs } = await import('../src/renderer/slides-text.js');
  const StarterKit = (await import('@tiptap/starter-kit')).default; const ext = [StarterKit.configure({ codeBlock: false }), SlideSpan]; const mgr = new MarkdownManager({ extensions: ext, markedOptions: { gfm: true } });
  const viaEditor = (m) => mgr.serialize(getSchema(ext).nodeFromJSON(mgr.parse(m)).toJSON());
  assert.equal(viaEditor('[word]{ color=red  size=40 }'), '[word]{ color=red  size=40 }'); assert.match(viaEditor('x [a\\]b]{color=red} y'), /\]\{color=red\}/);
  assert.equal(patchSpanAttrs('color=red size=40', 'glow', 'yellow,10'), 'color=red size=40 glow=yellow,10'); assert.equal(patchSpanAttrs('size=40', 'color', 'blue'), 'size=40 color=blue'); assert.equal(patchSpanAttrs('color=red', 'color', null), '');
  ok('the editor keeps a span\'s attribute text as written (spaces too) and finds spans with escaped brackets; a style patch keeps each run\'s other keys');
  const one = M.withFragments([M.parseAnim('#b fade-in')], 1);
  const tx = PM.timingXml(one, { ...PM.shapeIndex('<p:sp><p:nvSpPr><p:cNvPr id="2" name="folio-body"/></p:nvSpPr><p:txBody><a:p></a:p><a:p></a:p></p:txBody></p:sp><p:sp><p:nvSpPr><p:cNvPr id="5" name="!!b"/></p:nvSpPr></p:sp>'), [M.FRAGMENTS]: [{ spid: '2', paras: 2, pick: [[1, 1]] }] });
  assert.match(tx, /<p:pRg st="1" end="1"\/>/); ok('PowerPoint export: a lone incremental item builds its own paragraph, not the whole text box');
  const lead = M.withFragments([M.parseAnim('#a fade-in after'), M.parseAnim('#b fade-in')], 2);
  assert.deepEqual(lead.map((a) => a.target), ['a', M.FRAGMENTS, 'b']); ok('lines that start with the slide still do; the incremental items take the clicks after them');
  const ft = PM.fragmentTargets('<p:sp><p:nvSpPr><p:cNvPr id="2" name="folio-body"/></p:nvSpPr><p:txBody><a:p></a:p></p:txBody></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="folio-body"/></p:nvSpPr><p:txBody><a:p></a:p><a:p></a:p></p:txBody></p:sp>', [{ name: 'folio-body', nth: 1, ranges: [[0, 0], [1, 1]] }]);
  assert.deepEqual(ft, [{ spid: '3', paras: 2, pick: [[0, 0], [1, 1]] }]); ok('PowerPoint export: an incremental list after another frame of the same name is found by its place');
  const ent = C.parseDeck('* one\n\n::: box #n x=0 y=0 w=10 h=10\n* a\n* b\n:::\n\n<!--\nanimate: #n fade-in\n-->\n').slides[0];
  assert.deepEqual([...C.enteringIds(ent.animations)], ['n']); assert.equal(C.fragmentCount(ent), 1);
  assert.equal(C.fragmentCount(C.parseDeck('* one\n* two\n\n<!--\nanimate: body fade-in\n-->\n').slides[0]), 0); ok('items inside an object that enters by animation appear with it, not one per click');
  const crlf = '\r\n## Head\r\n\r\nText\r\n'; const placed = C.placeFlowBlock(crlf, 0, { x: 1, y: 2, w: 3, h: 4 });
  assert.notEqual(placed, crlf); assert(!/(^|[^\r])\n/.test(placed), JSON.stringify(placed)); assert.match(placed, /::: box #box-1 x=1 y=2 w=3 h=4\r\n## Head\r\n:::/); ok('Place on a CRLF slide writes CRLF lines only');
  assert.deepEqual(C.phFlowMap('Intro\n\n# Title\n\n- a\n- b', '# Title', 'Intro\n\n- a\n- b'), { title: [1], rest: [0, 2] }); assert.equal(C.phFlowMap('a\n# T\nb', '# T', 'a\nb').rest, null);
  ok('placeholder text is numbered as the whole slide text is, so Place finds it; where taking the title out changes the rest, it is not offered');
  const { showSteps } = await import('../src/renderer/slides-anim-pane.js');
  const st = showSteps(C.parseDeck('* a\n* b\n\n::: box #x x=0 y=0 w=1 h=1\nX\n:::\n\n<!--\nanimate: #x pulse\n-->\n').slides[0]);
  assert.equal(st.length, 3); assert.equal(st[2][0].anim.target, 'x'); ok('the Animations pane numbers clicks as the show plays them, incremental items first');
  const faded = X.applyTextFx('<a:rPr lang="x-fx-1" altLang="en-US" dirty="0"><a:ln w="19050"><a:solidFill><a:srgbClr val="111111"/></a:solidFill></a:ln></a:rPr>', { 1: { lineAlpha: 0.5 } });
  assert.equal(faded, '<a:rPr lang="en-US" dirty="0"><a:ln w="19050"><a:solidFill><a:srgbClr val="111111"><a:alpha val="50000"/></a:srgbClr></a:solidFill></a:ln></a:rPr>'); ok('PowerPoint export: a faded box fades its text outline too');
}

// interactivity: links, zooms, custom shows, auto-advance
{
  const lt = fx('Links.slides.md'); const ld = parseDeck(lt);
  const z = ld.slides[0].objects.find((o) => o.kind === 'zoom');
  assert.equal(z.attrs.section, 'Detail'); assert.equal(zoomTarget(ld, z.attrs).title, 'Detail one'); assert.equal(zoomTarget(ld, { slide: '4' }).title, 'The end'); assert.equal(zoomTarget(ld, { slide: '9' }), null); ok('zoom objects point at a slide or the first slide of a section');
  const P = await import('../src/renderer/slides-present.js');
  assert.deepEqual(Object.fromEntries(Object.entries(P.customShows(ld)).map(([k, v]) => [k, v.map((x) => x.number)])), { short: [1, 3] }); ok('custom shows list slides by number, ranges allowed');
  assert.equal(ld.slides[3].advance, '1s'); assert.equal(ld.slides[2].advance, null); ok('auto-advance is a one-slide directive');
}

// PowerPoint interop: package reading, text conversion, and a .pptx made by pptxgenjs back to slides-md
{
  const I = await import('../src/renderer/slides-import.js');
  const X = await import('../src/renderer/slides-pptx.js');
  const H = await import('../src/renderer/slides-handouts.js');
  assert.deepEqual(I.themeTokens('<a:dk1><a:sysClr val="windowText" lastClr="111111"/></a:dk1><a:lt1><a:srgbClr val="FAFAF7"/></a:lt1><a:accent1><a:srgbClr val="0A5C36"/></a:accent1><a:majorFont><a:latin typeface="Georgia"/></a:majorFont><a:minorFont><a:latin typeface="+mn-lt"/></a:minorFont>'), { paper: '#fafaf7', ink: '#111111', accent: '#0a5c36', 'heading-font': 'Georgia' }); ok('a PowerPoint theme becomes deck tokens (system colours and theme-font references handled)');
  assert.equal(I.folioLayout('title'), 'title'); assert.equal(I.folioLayout('secHead'), 'section'); assert.equal(I.folioLayout('', 'Folio · two-columns'), 'two-columns'); assert.equal(I.folioLayout('', 'Diapositiva titolo'), 'default'); assert.equal(I.folioLayout(undefined, 'Title Slide'), 'title'); ok('PowerPoint layouts map to Folio layouts, including the ones Folio wrote');
  const ph = I.placeholders('<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title 1"/><p:nvPr><p:ph type="ctrTitle"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="952500" y="0"/><a:ext cx="9525000" cy="952500"/></a:xfrm></p:spPr><p:txBody><a:bodyPr anchor="b"/><a:lstStyle><a:lvl1pPr algn="ctr"><a:defRPr sz="4400"/></a:lvl1pPr></a:lstStyle></p:txBody></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Body"/><p:nvPr><p:ph idx="1"/></p:nvPr></p:nvSpPr></p:sp>');
  assert.deepEqual(ph.map((p) => [p.id, p.role, p.valign, p.size, p.align]), [['2', 'title', 'bottom', 44, 'center'], ['3', 'body', null, null, null]]); assert.deepEqual(ph[0].geom, { x: 952500, y: 0, w: 9525000, h: 952500 }); ok('layout placeholders keep their role, box, anchor, size and alignment');
  const hm = I.htmlToMd('<p style="text-align: center;"><span style="font-size: 36pt;color: #111111;font-weight: bold;">Big idea</span></p><p><span style="font-size: 18pt;">Plain <span style="font-weight:bold;">bold </span>and <span style="font-style: italic;">it</span> &amp; more</span></p><ul><li><span style="font-size:18pt">One</span></li><ul><li><span style="font-size:18pt">Deeper</span></li></ul><li><span style="font-size:18pt">Two</span></li></ul><p><span style="font-size:18pt"># not a heading</span></p>');
  assert.equal(hm.md, '# Big idea\n\nPlain **bold** and *it* & more\n\n- One\n  - Deeper\n- Two\n\n\\# not a heading'); assert.equal(hm.look.size, 18); ok('PowerPoint text becomes Markdown: emphasis outside spaces, nested lists, bigger paragraphs as headings, literal markers escaped');
  assert.equal(I.unitPath('M 0 0 L 200 0 L 100 50 Z', 200, 100), 'M 0 0 L 1 0 L 0.5 0.5 Z'); ok('free-form outlines scale into the unit box');
  assert.deepEqual(X.pathPoints('M0,0 L1,0 C1,1 0,1 0,0 Z', 2, 4), [{ x: 0, y: 0, moveTo: true }, { x: 2, y: 0 }, { x: 0, y: 0, curve: { type: 'cubic', x1: 2, y1: 4, x2: 0, y2: 4 } }, { close: true }]); assert.equal(X.pathPoints('M0 0 A1 1 0 0 1 1 1', 1, 1), null); ok('outlines become PowerPoint freeform points (arcs fall back to a picture)');
  assert.equal(X.pickFont('-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI Variable Display", "Segoe UI", system-ui'), 'Segoe UI'); assert.equal(X.pickFont("'Inter', system-ui"), 'Inter'); assert.equal(X.pickFont('"New York", "Iowan Old Style", serif'), 'Georgia'); assert.equal(X.pickFont('"SF Mono", ui-monospace, monospace'), 'Consolas'); ok('font stacks export as a font PowerPoint can find on any machine');
  const cells = H.handoutCells(3, 1280, 720); assert.equal(cells.length, 3); assert(cells.every((c) => c.lines && c.w <= 794 / 2)); assert.equal(H.handoutCells(6, 1280, 720).length, 6); assert(H.handoutCells(9, 1280, 720).every((c) => c.x >= 56 && c.x + c.w <= 794 - 55)); ok('handout grids fit the page; three per page get note lines');

  // a real package: masters with placeholders, a hidden slide in a section, shapes, a line, a table and notes
  const PptxGenJS = (await import('pptxgenjs')).default;
  const p = new PptxGenJS(); p.layout = 'LAYOUT_WIDE';
  p.defineSlideMaster({ title: 'Title Slide', background: { color: '0A2540' }, objects: [{ rect: { x: 0, y: 7, w: 13.333, h: 0.5, fill: { color: 'FF6600' } } }, { placeholder: { options: { name: 'title', type: 'title', x: 1, y: 2, w: 11, h: 2, fontSize: 48 }, text: '' } }] });
  p.defineSlideMaster({ title: 'Title and Content', background: { color: 'FFFFFF' }, objects: [{ placeholder: { options: { name: 'title', type: 'title', x: 0.5, y: 0.4, w: 12, h: 1 }, text: '' } }, { placeholder: { options: { name: 'body', type: 'body', x: 0.5, y: 1.6, w: 12, h: 5 }, text: '' } }] });
  p.addSection({ title: 'Intro' });
  const s1 = p.addSlide({ masterName: 'Title Slide', sectionTitle: 'Intro' }); s1.addText('Quarterly review', { placeholder: 'title' });
  const s2 = p.addSlide({ masterName: 'Title and Content', sectionTitle: 'Intro' }); s2.addText('Results', { placeholder: 'title' });
  s2.addText([{ text: 'Revenue up', options: { bullet: true, breakLine: true } }, { text: 'Costs flat', options: { bullet: true } }], { placeholder: 'body' });
  s2.addShape('ellipse', { x: 10, y: 5, w: 2, h: 2, fill: { color: '0A5C36' } }); s2.addShape('line', { x: 1, y: 6.5, w: 4, h: 0, line: { color: '333333', width: 2, endArrowType: 'triangle' } });
  s2.addNotes('Say the number first.'); s2.hidden = true;
  s2.addTable([[{ text: 'A' }, { text: 'B' }], [{ text: '1' }, { text: '2' }]], { x: 6, y: 5, w: 3 });
  const buf = await p.write({ outputType: 'nodebuffer' });
  const { parse } = await import('../node_modules/pptxtojson/dist/index.js');
  const md = await I.importPowerPoint(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), { parse, name: 'Review' });
  const d = parseDeck(md);
  assert.equal(d.masters.length, 2); assert.deepEqual(d.masters.map((m) => m.only), [true, true]); ok('each PowerPoint layout in use becomes a layout master');
  const tm = d.masters.find((m) => /title/.test(m.master)); assert.equal(tm.directives._backgroundColor ?? tm.directives.backgroundColor, '#0a2540'); assert((tm.objects || []).some((o) => o.attrs.placeholder === 'title')); assert((tm.objects || []).some((o) => o.attrs.fill === '#ff6600')); ok('masters keep their background, decorations and title placeholder');
  const shown = d.slides.filter((x) => !x.master);
  assert.equal(shown[0].layout, 'title'); assert.match(shown[0].raw ?? md, /# Quarterly review/); ok('titles become flow headings that fill the master placeholder');
  assert.equal(shown[1].hidden, true); assert.equal(shown[0].section, 'Intro'); assert.match(md, /- Revenue up\n- Costs flat/); assert.match(shown[1].notes || md, /Say the number first\./); ok('body text, hidden slides, sections and speaker notes come across');
  assert.match(md, /::: shape #s\d+ type=ellipse x=960 y=480 w=192 h=192 fill=#0a5c36/); assert.match(md, /::: line #l\d+ x=96 y=624 w=384 h=0 head=arrow stroke=#333333/); assert.match(md, /\| A \| B \|\n\| --- \| --- \|\n\| 1 \| 2 \|/); ok('shapes, arrows and tables land at the same geometry on the 1280×720 canvas');
  const ifm = parseFrontmatter(md); assert.equal(joinDeck(ifm.raw, splitSlides(ifm.body)), md); ok('an imported deck round-trips byte for byte');
  const PM = await import('../src/renderer/slides-pptx-motion.js');
  assert.equal(PM.transitionXml('push-left 1s', 5), '<p:transition spd="slow" advTm="5000"><p:push dir="l"/></p:transition>'); assert.deepEqual(PM.readTransition('<p:transition spd="slow" advTm="5000"><p:push dir="l"/></p:transition>'), { transition: 'push-left 1s', advance: '5s' });
  const tx = PM.timingXml(parseDeck(fx('Motion.slides.md')).slides[0].animations, { a: [{ spid: '3', paras: 1 }], b: [{ spid: '4', paras: 3 }] });
  assert.deepEqual(PM.readAnimations(tx, (id) => ({ 3: 'a', 4: 'b' })[id]), ['#a fade-in', '#b fly-in-up with 400ms delay=200ms', '#b pulse after by=paragraph']); ok('transitions and animations round-trip through PowerPoint timing XML');
  const tpl = await I.importPowerPoint(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), { parse, name: 'Review', template: true });
  const td = parseDeck(tpl); assert.match(tpl, /template-name: Review/); assert.equal(td.masters.length, 2); assert.equal(td.slides.filter((x) => !x.master).length, 2); ok('a template import keeps the layouts as masters with one sample slide each');
}

// audience Q&A: the local page takes questions and the presenter reads them
{
  const QA = await import('../src/main/qa.js');
  const { url, qr } = await QA.startQa('Pitch');
  assert.match(url, /^http:\/\/[\d.]+:\d+\/$/); assert.match(qr, /^<svg/);
  const port = new URL(url).port; const base = `http://127.0.0.1:${port}`;
  const page = await (await fetch(base + '/')).text(); assert.match(page, /Questions · Pitch/); assert.match(page, /<form method="post" action="\/ask">/);
  const res = await fetch(base + '/ask', { method: 'POST', body: new URLSearchParams({ q: 'What about <b>pricing</b>?', n: 'Ada' }), redirect: 'manual' });
  assert.equal(res.status, 303); assert.equal((await fetch(base + '/../etc/passwd')).status, 404);
  assert.deepEqual(QA.pollQa().map((q) => [q.text, q.name]), [['What about <b>pricing</b>?', 'Ada']]);
  QA.stopQa(); ok('Q&A: a question page on the local network, questions reach the presenter, nothing else is served');
}

{ // history: per-document stacks and the file-action log
  const undo = [], redo = []; const docs = perDoc(undo, redo); const a = {}, b = {};
  assert.equal(docs.bind(a), true); undo.push('a1', 'a2'); redo.push('ar');
  assert.equal(docs.bind(a), false);
  assert.equal(docs.bind(b), true); assert.deepEqual([undo, redo], [[], []]); undo.push('b1');
  assert.equal(docs.bind(a), true); assert.deepEqual([undo, redo], [['a1', 'a2'], ['ar']]);
  docs.bind(b); assert.deepEqual(undo, ['b1']);
  ok('history: each document keeps its own undo and redo stacks');

  const log = createActionLog(3); const calls = [];
  const op = (name, fail = 0) => { let f = fail; return { label: name, undo: async () => { calls.push('u' + name); if (f-- > 0) throw new Error('boom'); }, redo: async () => { calls.push('r' + name); } }; };
  log.push(op('1')); log.push(op('2')); log.push(op('3')); log.push(op('4'));
  assert.equal(log.peek('undo').label, '4'); await log.run('undo'); await log.run('undo'); await log.run('undo');
  assert.deepEqual(calls, ['u4', 'u3', 'u2']); assert.equal(log.canUndo, false); assert.equal(log.peek('redo').label, '2');
  await log.run('redo'); assert.equal(calls.at(-1), 'r2'); log.push(op('5')); assert.equal(log.canRedo, false);
  ok('history: the file-action log undoes, redoes and forgets redo steps after a new action');

  const flaky = createActionLog(); flaky.push(op('x', 2));
  await assert.rejects(flaky.run('undo')); assert.equal(flaky.canUndo, true);
  await assert.rejects(flaky.run('undo')); assert.equal(flaky.canUndo, false);
  ok('history: a failing file action is kept for one retry, then dropped so it cannot block the log');

  const slow = createActionLog(); const order = [];
  const gate = []; slow.push({ label: 'a', undo: () => new Promise((r) => gate.push(() => { order.push('a'); r(); })), redo() {} });
  slow.push({ label: 'b', undo: () => new Promise((r) => gate.push(() => { order.push('b'); r(); })), redo() {} });
  const p1 = slow.run('undo'), p2 = slow.run('undo');
  await new Promise((r) => setTimeout(r, 20)); assert.equal(gate.length, 1); gate[0](); await p1;
  await new Promise((r) => setTimeout(r, 20)); gate[1](); await p2;
  assert.deepEqual(order, ['b', 'a']);
  ok('history: two quick undo presses run one after the other');
}

// headings(): fences close only on the same character and length, ATX headings may be indented up to 3 spaces
{
  const h = headings('# One\n\n````\n~~~\n# not a heading\n```\n# still code\n````\n\n   ## Two\n\n    ### code, four spaces\n\n# C#\n\n## Closed ##\n');
  assert.deepEqual(h.map((x) => [x.level, x.text]), [[1, 'One'], [2, 'Two'], [1, 'C#'], [2, 'Closed']]);
  ok('headings: a fence closes on its own marker, indented ATX headings count, a trailing # in a title stays');
  assert.deepEqual(sections('```\n```x\n# inside\n```\n# Real\n').map((x) => x.line), [4]); ok('outline sections close a fence the same way headings() does');
}

{ // review fixes for PR #52 findings
  const { parseCallout } = await import('../src/renderer/callouts.js');
  for (const k of ['constructor', 'toString', 'hasOwnProperty', 'valueOf']) { const c = parseCallout(`[!${k}] x`); assert.equal(c.type, 'note'); assert.ok(c.color); }
  ok('callouts: a type named like an Object property ([!constructor]) is a plain note and does not throw');
  const { DAY } = await import('../src/renderer/page-mentions.js');
  assert.ok(DAY.test('2026-11-21') && DAY.test('2024-02-29') && DAY.test('0099-02-28')); assert.ok(!DAY.test('2026-02-31') && !DAY.test('2025-02-29') && !DAY.test('2026-13-01') && !DAY.test('2026-00-10') && !DAY.test('Notes'));
  ok('daily notes: only a real calendar day is a daily note (2026-02-31 is not)');
  const pt = await import('../src/main/page-tools.js');
  assert.deepEqual(pt.sections('---\n# a YAML comment\ntitle: x\n---\n# Real\nbody\n').map((h) => [h.text, h.line]), [['Real', 5]]);
  assert.deepEqual(pt.sections(' ---\n# Shown\n---\n').map((h) => h.text), ['Shown']); // an indented --- is not front matter
  assert.deepEqual(pt.sections('---\r\n# c\r\n---\r\n# A\r\ntext\r\n## B #\r\n').map((h) => [h.text, h.line]), [['A', 4], ['B', 6]]);
  ok('page tools: the "# comments" in YAML front matter are not headings; CRLF files work');
  const doc = '# Parent\n## A\n# Other\n## Goals\n';
  assert.throws(() => pt.findSection(doc, 'Parent > Goals'), /not found/); assert.equal(pt.findSection(doc, 'Other > Goals').line, 4);
  assert.equal(pt.findSection('# Plan\n## Q1\n### Goals\n', 'Plan > Goals').line, 3);
  ok('page tools: a heading path follows the real parents and never crosses into another top-level section');
  const { parseLog, validHash } = await import('../src/main/git-log.js');
  const SEP = '\x1f'; const h64 = 'a'.repeat(64);
  assert.ok(validHash(h64) && validHash('a'.repeat(40)) && !validHash('a'.repeat(65)));
  if (parseLog) assert.equal(parseLog(`${h64}${SEP}Ada${SEP}1700000000${SEP}msg`).length, 1);
  ok('git history: SHA-256 repositories (64-character commit ids) are listed');
}

{ // review fixes for PR #52 findings (second batch)
  const { refsIn } = await import('../src/main/assets.js');
  assert.deepEqual(refsIn('![](assets/photo(1).png) and .asset/a(2).b.png').map((r) => r.decoded), ['assets/photo(1).png', '.asset/a(2).b.png']);
  ok('assets: a name with (1) in it is one reference, as in a Markdown link');
  const { parseTSV } = await import('../src/renderer/page-table.js');
  assert.equal(parseTSV(Array(600).fill('a\tb').join('\n')), null); assert.equal(parseTSV(Array(60).fill('x').join('\t')), null);
  assert.deepEqual(parseTSV('a\tb\n1\t2'), [['a', 'b'], ['1', '2']]);
  ok('pasted tables: past 500 rows or 50 columns the paste stays text, and parsing stops early');
}

{
  const { lazySrc } = await import('../src/renderer/slides-core.js');
  const html = lazySrc('<p><img src="https://example.com/a.png" alt="web"> <img alt="disk" src="file:///etc/a.png"> <img class="x" src="pics/a.png"> <img src="a.png" srcset="https://example.com/b.png 2x"></p>');
  assert.ok(!/<img\b[^>]*\ssrc="/.test(html) && !/srcset/.test(html), html);
  assert.ok(html.includes('data-src="https://example.com/a.png"') && html.includes('data-src="file:///etc/a.png"') && html.includes('data-src="pics/a.png"'), html);
  ok('slide text pictures keep their address in data-src, so the view checks it before anything is requested');
}

// escaping: backslashes in board labels, image titles and table cells (one escape pass, backslash first, legacy text left as written)
{
  const m = parseBoard('a: rect "C:\\new \\"x\\" \\\\ end" @0,0\nb: rect "plain" @10,10\na -> b "p\\\\q"');
  const again = parseBoard(serializeBoard(m));
  assert.deepEqual(again.nodes.map((x) => x.label), m.nodes.map((x) => x.label)); assert.equal(again.edges[0].label, m.edges[0].label);
  const odd = parseBoard('a: rect "x" @0,0'); odd.nodes[0].label = 'back\\slash \\n "quote"\nline';
  assert.equal(parseBoard(serializeBoard(odd)).nodes[0].label, odd.nodes[0].label);
  const legacy = 'a: rect "C:\\folder" @0,0'; assert.equal(serializeBoard(parseBoard(legacy)).trim(), legacy);
  ok('board labels with backslashes, quotes and newlines round-trip; a legacy label with a lone backslash keeps its bytes');
}
assert.equal(gfmTable([['a\\|b', 'c\\']], []).split('\n')[0], '| a\\\\\\|b | c\\ |'); ok('table cells: a backslash before a pipe is doubled, so the pipe stays a pipe');
{
  const T = await import('../src/renderer/slides-templates.js');
  const deck = T.newDeckFrom({ text: '---\nmarp: true\n---\n\n<!-- layout: title -->\n\n# Old title\n\nBody\n', path: 'a.md', name: 'a' }, 'New $& $1 title');
  assert.ok(deck.includes('# New $& $1 title') && !deck.includes('Old title'), deck); ok('a new deck from a template takes the title literally ($ patterns are not expanded)');
  const inC = T.newDeckFrom({ text: '---\nmarp: true\n---\n\n<!--\n# not a title\n-->\n\n# Real\n', path: 'a.md', name: 'a' }, 'T');
  assert.ok(inC.includes('# not a title') && inC.includes('\n# T\n') && !inC.includes('# Real'), inC); ok('a # line inside a comment is not taken for the title');
  const crlf = T.newDeckFrom({ text: '---\r\nmarp: true\r\n---\r\n\r\n# Old\r\n\r\nBody\r\n', path: 'a.md', name: 'a' }, 'T');
  assert.ok(crlf.includes('# T\r\n'), JSON.stringify(crlf)); ok('retitling keeps a CRLF line ending');
}
{
  const hostile = '| a |\n|' + ' '.repeat(50000) + '-'.repeat(50000) + 'x';
  const t0 = Date.now(); parseWorkbook(hostile); assert.ok(Date.now() - t0 < 1000); ok('sheet separator-row check stays fast on hostile input');
}

{
  const ext = pageExtensions(); const mgr = new MarkdownManager({ extensions: ext, markedOptions: { gfm: true } });
  const roundtrip = (md) => mgr.serialize(mgr.parse(md)).trim();
  for (const md of ['![a](x.png "C:\\folder")', '![a](x.png "say \\"hi\\"")', '| a    | b   |\n| ---- | --- |\n| x\\|y | z   |']) assert.equal(roundtrip(md), md);
  ok('image titles and table cells with backslashes, quotes and pipes parse and serialize back unchanged');
}

{ // W2-C: page appearance keys: each one adds or removes only its own line; CRLF stays CRLF; defaults leave no trace
  for (const eol of ['\n', '\r\n']) {
    const body = `# Title${eol}${eol}Text${eol}`;
    const fmOf = (extra) => `---${eol}title: Hi${eol}${extra}tags: [a]${eol}---${eol}`;
    const base = fmOf('') + body;
    for (const [key, val, line] of [['font', 'serif', 'font: serif'], ['font', 'mono', 'font: mono'], ['small-text', true, 'small-text: true'], ['full-width', true, 'full-width: true'], ['toc', true, 'toc: true'], ['cover', '.asset/ab12cd34-pic.png', 'cover: .asset/ab12cd34-pic.png'], ['cover', 'gradient-3', 'cover: gradient-3']]) {
      const on = setAppearance(base, key, val);
      assert.equal(on, base.replace(`tags: [a]${eol}`, `tags: [a]${eol}${line}${eol}`), `${key} adds only its line`);
      assert.equal(setAppearance(on, key, key === 'font' ? '' : false), base, `${key} removed restores the file byte for byte`);
    }
    const cov = setAppearance(base, 'cover', '.asset/x.png'); const moved = setAppearance(cov, 'cover-y', 30);
    assert.equal(moved, cov.replace(`cover: .asset/x.png${eol}`, `cover: .asset/x.png${eol}cover-y: 30${eol}`));
    assert.equal(setAppearance(moved, 'cover-y', 50), cov, 'the default position removes cover-y');
    assert.equal(setCover(moved, ''), base, 'removing the cover takes cover-y with it');
    assert.equal(setCover(moved, 'gradient-2'), moved.replace('cover: .asset/x.png', 'cover: gradient-2').replace(`cover-y: 30${eol}`, ''), 'a new cover resets its position');
    // a page with no front matter gets one and loses it again
    const bare = `# T${eol}`; const on = setAppearance(bare, 'toc', true);
    assert.equal(setAppearance(on, 'toc', false), bare, 'a page with no front matter returns to none');
  }
  const a = readAppearance('---\nfont: mono\nsmall-text: true\nfull-width: true\ntoc: true\ncover: .asset/p.png\ncover-y: 20\n---\nx\n');
  assert.deepEqual([a.font, a.small, a.full, a.toc, a.cover?.kind, a.coverY], ['mono', true, true, true, 'asset', 20]);
  assert.equal(readAppearance('---\ncover: https://example.com/a.png\n---\n').cover, null, 'a web address is never a cover');
  assert.equal(coverOf('.asset/../../etc/passwd'), null); assert.equal(coverOf('pics/a.png'), null); assert.equal(coverOf('gradient-9'), null);
  assert.equal(readAppearance('---\nfont: comic\nsmall-text: false\n---\n').font, '', 'values it does not know are ignored');
  assert.deepEqual([...ownedKeys('---\nfont: serif\ncover: https://x.y/z.png\ncover-y: 5\nowner: Ada\ntoc: true\n---\n')].sort(), ['font', 'toc'], 'only understood keys are hidden from the properties');
  ok('page appearance: font, small-text, full-width, toc, cover and cover-y each change only their own line (LF and CRLF), defaults leave no trace, web covers are refused');
}

/* ---------- #86: a comment's or suggestion's words in a toggle title are escaped HTML, decoded when read ---------- */
{
  const nodes = [{ type: 'text', text: 'Plan ' }, { type: 'criticComment', attrs: { body: 'Ann: </summary> <b>x</b> & &amp; ok' } }, { type: 'criticSub', attrs: { old: '<i>a', new: 'b &lt; c' } }];
  const html = summaryHtml(nodes);
  assert.equal(html, 'Plan {>>Ann: &lt;/summary> &lt;b>x&lt;/b> & &amp;amp; ok<<}{~~&lt;i>a~>b &amp;lt; c~~}');
  assert.deepEqual(summaryNodes(html), nodes, 'read back to the same words');
  const page = `<details>\n<summary>${html}</summary>\n\nBody\n\n</details>\n`;
  const out = markdownIt.render(page);
  assert.equal(out.match(/<\/summary>/g).length, 1, 'a `</summary>` in a comment does not close the title'); assert.doesNotMatch(out, /<b>x<\/b>|<i>a/);
  assert.match(markdownIt.render('<DETAILS>\n<SUMMARY>Plan [x]{color=red}</SUMMARY>\n\nBody\n\n</DETAILS>\n'), /data-color="red"/, 'upper-case tags are drawn too');
  ok('a comment or suggestion in a toggle title is escaped inside <summary> (`<`, entity-looking `&`) and decoded when read: `</summary>` or a tag in it stays text');
}

/* ---------- #86: app-wide appearance defaults (Settings); a page writes only what differs from them ---------- */
{
  const D = { font: 'serif', small: true, full: true };
  for (const eol of ['\n', '\r\n']) {
    const base = ['---', 'title: T', 'owner: Ada', '---', '# T', '', 'Body.', ''].join(eol);
    // with the defaults on, turning an option off for one page writes an explicit line; back to the default removes it
    for (const [key, off, line] of [['small-text', false, 'small-text: false'], ['full-width', false, 'full-width: false'], ['font', '', 'font: sans']]) {
      const one = setAppearance(base, key, off, D);
      assert.equal(one, base.replace(`owner: Ada${eol}`, `owner: Ada${eol}${line}${eol}`), `${key} differing from the default is one line`);
      assert.equal(setAppearance(one, key, key === 'font' ? 'serif' : true, D), base, `${key} back to the default restores the file byte for byte`);
      assert.deepEqual([...ownedKeys(one)], [key], `${key}: ${String(off)} belongs to the appearance, not the properties`);
    }
    // the same values as the defaults leave no trace; with no defaults the old behaviour stands
    assert.equal(setAppearance(base, 'font', 'serif', D), base); assert.equal(setAppearance(base, 'small-text', true, D), base);
    assert.equal(setAppearance(base, 'font', 'serif'), base.replace(`owner: Ada${eol}`, `owner: Ada${eol}font: serif${eol}`));
    assert.equal(setAppearance(base, 'small-text', false), base); assert.equal(setAppearance(base, 'font', 'sans'), base);
  }
  const r = (fm, d) => { const a = readAppearance(`---\n${fm}\n---\nx\n`, d); return [a.font, a.small, a.full]; };
  assert.deepEqual(r('title: x', D), ['serif', true, true], 'a page that says nothing follows Settings');
  assert.deepEqual(r('font: sans\nsmall-text: false\nfull-width: false', D), ['', false, false], 'its own lines win over Settings');
  assert.deepEqual(r('font: mono\nsmall-text: true', {}), ['mono', true, false]);
  assert.deepEqual(r('font: comic\nsmall-text: maybe', D), ['serif', true, true], 'values it does not understand are ordinary properties');
  assert.deepEqual([...ownedKeys('---\nfont: comic\nsmall-text: maybe\n---\n')], []);
  // a value the appearance does not own, or a read-only map, is never removed by choosing the default
  for (const [fm, key, v] of [['font: comic', 'font', ''], ['small-text: maybe', 'small-text', false], ['full-width:\n  a: 1', 'full-width', false], ['font:\n  a: 1', 'font', 'serif'], ['toc: later', 'toc', false]]) {
    const pg = `---\n${fm}\n---\nx\n`; assert.equal(setAppearance(pg, key, v), pg, `${fm} kept`);
  }
  assert.equal(setAppearance('---\nfull-width:\n  a: 1\n---\nx\n', 'full-width', true), '---\nfull-width:\n  a: 1\n---\nx\n', 'a read-only map is not overwritten');
  assert.deepEqual(r('small-text: "false"\nfull-width: \'true\'', D), ['serif', false, true], 'quoted booleans read as booleans');
  { const { exportDocument } = await import('../src/renderer/markdown.js'); assert.match(exportDocument('T', '<p>x</p>', '', ' data-font="serif" data-small-text'), /<article class="prose" data-font="serif" data-small-text><p>x<\/p><\/article>/, 'the export carries the appearance'); }
  ok('app-wide appearance defaults: a page follows Settings for font, small text and full width, and writes `font: sans` or `small-text: false` only when it differs; back to the default restores the file byte for byte');
}


// board-md v1: code (meaning), board-view (layout), notes; the line-preserving writer
{
  const { parseBoardDoc, boardModel, writeBoardDoc, separateLayout, mergeBoards, loadBoard } = await import('../src/renderer/board-doc.js');
  const { applyOps, restoreOp, textHunk, revertHunk } = await import('../src/renderer/board-ops.js');
  const { renderBoardSvg, sourceFromSvg, pngWithText, pngText, markerDefs } = await import('../src/renderer/board-render.js');
  const { parseMermaid, boardFromMermaid, boardToMermaid } = await import('../src/renderer/board-mermaid.js');
  const edit = (text, ops) => { const doc = parseBoardDoc(text); return writeBoardDoc(doc, applyOps(boardModel(doc), ops).model); };
  const changed = (a, b) => { const A = a.split('\n'), B = b.split('\n'); const out = []; for (let i = 0; i < Math.max(A.length, B.length); i++) if (A[i] !== B[i]) out.push(i); return out; };
  const split = '# Flow\n\nSome prose.\n\n```board\nstart: terminator "Start"\nidea: rect "Write   the idea"  #draft {owner: me}  // keep me\nok: diamond "Clear?"\n\nstart -> idea\nidea -> ok, start\nok -> idea "no" =retry\n```\n\n<!-- board-view\nstart @40,60\nidea @230,55 160x60\nok @430,45 {fill: #e3e3e3}\nretry {route: orthogonal} from=bottom to=bottom\n-->\n\n## Notes\n\n- [ok] Is this the right question? (question)\n';

  // opening writes nothing: old inline boards, split boards, a board with no positions, a broken view section
  for (const t of [boardText, split, split.replace(/\n<!-- board-view[\s\S]*?-->\n/, ''), split.replace('-->\n', ''), split.replace(/\n/g, '\r\n')]) {
    const doc = parseBoardDoc(t); assert.equal(writeBoardDoc(doc, boardModel(doc)), t);
  }
  ok('board-md v1: opening a board (inline, split, unplaced, truncated view, CRLF) writes nothing back');
  const sm = loadBoard(split);
  assert.equal(sm.doc.mode, 'split'); assert.equal(loadBoard(boardText).doc.mode, 'inline');
  assert.deepEqual(sm.model.nodes.find((n) => n.id === 'idea').data, { owner: 'me' }); assert.deepEqual(sm.model.nodes.find((n) => n.id === 'idea').tags, ['draft']);
  assert.equal(sm.model.edges.length, 4); assert.equal(sm.model.edges.find((e) => e.id === 'retry').style.route, 'orthogonal');
  assert.equal(sm.model.edges.find((e) => e.id === 'retry').fromPort, 'bottom');
  assert.equal(sm.model.nodes.find((n) => n.id === 'ok').style.fill, '#e3e3e3');
  assert.deepEqual(sm.model.notes.map((x) => [x.on, x.kind]), [[['ok'], 'question']]);
  ok('board-md v1: code holds ids, kinds, labels, #tags, {data}, fan-out and =id; the view holds places and styles; notes are a Markdown list');

  // the minimal diff
  let out = edit(split, [{ op: 'update', id: 'ok', label: 'Clear enough?' }]);
  assert.deepEqual(changed(split, out), [7]); assert.match(out.split('\n')[7], /^ok: diamond "Clear enough\?"$/);
  out = edit(split, [{ op: 'update', id: 'idea', label: 'Idea' }]);
  assert.equal(out.split('\n')[6], 'idea: rect "Idea"  #draft {owner: me}  // keep me');
  ok('board-md v1: renaming a shape changes exactly its code line, keeping the spacing, tags, data and comment around the label');
  out = edit(split, [{ op: 'move', id: 'idea', x: 300, y: 80 }]);
  assert.deepEqual(changed(split, out), [16]); assert.equal(out.split('\n')[16], 'idea @300,80 160x60');
  out = edit(split.replace(/\n<!-- board-view[\s\S]*?-->\n/, ''), [{ op: 'move', id: 'ok', x: 400, y: 100 }]);
  assert.ok(out.includes('```\n\n<!-- board-view\nok @400,100\n-->\n\n## Notes'), 'a board with no places gets a view section with one line');
  out = edit(boardText, [{ op: 'move', id: 'api', x: 410, y: 100 }]);
  assert.deepEqual(changed(boardText, out), [9]); assert.equal(out.split('\n')[9], 'api: component "Orders API" @410,100');
  ok('board-md v1: moving a shape touches only its board-view line (or, on an old inline board, only its position)');
  out = edit(split, [{ op: 'update_connector', from: 'idea', to: 'start', label: 'back' }]);
  assert.equal(out.replace('idea -> ok\nidea -> start "back"\n', 'idea -> ok, start\n'), split);
  out = edit(split, [{ op: 'connect', from: 'ok', to: 'start', label: 'yes' }]);
  assert.deepEqual(out.replace('ok -> start "yes"\n', ''), split);
  ok('board-md v1: a fan-out keeps its other targets; a new connector adds one line and leaves the others alone');
  out = edit(split, [{ op: 'front', ids: ['start'] }]);
  assert.equal(changed(split, out).length, 3); assert.match(out, /ok @430,45 \{fill: #e3e3e3\}\nstart @40,60\n/);
  ok('board-md v1: bring to front moves one view line');
  // architecture rules: `forbid` lines are kept as written, with their trailing comment, through opening and unrelated edits
  const arch = '# Architecture\n\n```board\nweb: rect "Web" #ui\napi: rect "API" #service\ndb: cylinder "Database" #data\ncache: rect "Cache" {layer: data}\n\nweb -> api -> db\nweb -> db "shortcut"\napi -- cache\n```\n\n<!-- board-view\nlayout dagre 3.1.3 LR\nforbid #ui -> #data // the UI goes through the API\nforbid #service -> layer data\n-->\n';
  { const d = parseBoardDoc(arch); assert.equal(writeBoardDoc(d, boardModel(d)), arch); assert.deepEqual(loadBoard(arch).model.forbids, [{ from: '#ui', to: '#data' }, { from: '#service', to: 'layer data' }]); }
  out = edit(arch, [{ op: 'update', id: 'web', label: 'Website' }]);
  assert.deepEqual(changed(arch, out).length, 1); assert.match(out, /^web: rect "Website" #ui$/m);
  for (const l of ['forbid #ui -> #data // the UI goes through the API', 'forbid #service -> layer data']) assert.ok(out.split('\n').includes(l), l);
  out = edit(arch, [{ op: 'move', id: 'api', x: 300, y: 40 }]);
  assert.ok(out.includes('forbid #ui -> #data // the UI goes through the API\nforbid #service -> layer data\n-->'), 'a move leaves the rules and their comment alone');
  ok('board-md v1: forbid rules round-trip unchanged, comment included, through opening and unrelated edits');
  // auto shapes are not pinned by an edit elsewhere
  const unplaced = split.replace(/\n<!-- board-view[\s\S]*?-->\n/, '');
  out = edit(unplaced, [{ op: 'update', id: 'start', label: 'Begin' }]);
  assert.ok(!out.includes('board-view') && !/@\d/.test(out), 'auto-placed shapes stay unplaced');
  out = edit(unplaced, [{ op: 'layout', dir: 'TB' }]);
  assert.match(out, /<!-- board-view\nlayout dagre [\d.]+ TB\n/); assert.equal(loadBoard(out).model.nodes.filter((n) => n.auto).length, 0);
  ok('board-md v1: an edit never pins auto-placed shapes; an explicit layout pins them and records the engine');
  // locks
  out = edit(split, [{ op: 'lock', ids: ['ok'], locked: true }]);
  assert.match(out, /\nok @430,45 \{fill: #e3e3e3\} locked\n/);
  assert.throws(() => edit(out, [{ op: 'move', id: 'ok', x: 0, y: 0 }]), /locked/);
  assert.equal(edit(out, [{ op: 'lock', ids: ['ok'], locked: false }]), split);
  ok('board-md v1: lock is a view word; a locked shape refuses to move; unlocking restores the bytes');
  // versions and unknown lines
  const v2 = '---\nboard: { version: 2 }\n---\n' + split;
  assert.equal(parseBoardDoc(v2).readOnly, true); assert.throws(() => edit(v2, [{ op: 'update', id: 'ok', label: 'x' }]), /newer|read-only/i);
  const orphan = split.replace('-->\n', 'gone @1,1\n-->\n');
  assert.ok(parseBoardDoc(orphan).warnings.some((w) => w.kind === 'orphan'));
  assert.match(edit(orphan, [{ op: 'move', id: 'start', x: 50, y: 60 }]), /\ngone @1,1\n/);
  const bad = split.replace('ok: diamond "Clear?"', 'ok diamond "Clear?"');
  assert.match(parseBoardDoc(bad).errors[0].fix || '', /ok: /);
  assert.ok(edit(bad, [{ op: 'move', id: 'start', x: 50, y: 60 }]).includes('ok diamond "Clear?"'), 'an unreadable line is kept byte for byte');
  ok('board-md v1: a newer version opens read-only; orphan view lines and unreadable lines are kept; errors say how to fix them');
  // Separate layout
  const sep = separateLayout(boardText);
  assert.ok(!/@\d/.test(sep.split('<!-- board-view')[0])); assert.equal(separateLayout(sep), sep);
  const pic = (t) => { const m = loadBoard(t).model; return JSON.stringify([m.nodes.map((n) => [n.id, n.label, n.x, n.y, n.w, n.h, n.style]), m.edges.map((e) => [e.from, e.to, e.label, e.line, e.start, e.end, e.style, e.fromPort, e.toPort])]); };
  assert.equal(pic(sep), pic(boardText)); assert.equal(revertHunk(sep, textHunk(boardText, sep)), boardText);
  ok('board-md v1: Separate layout moves places and styles under the block without changing the picture; undo restores the bytes');
  // undo: exact by hunk, by inverse ops when the text moved on
  let t = split; const hist = [];
  for (let i = 0; i < 100; i++) { const next = edit(t, [{ op: 'move', id: 'idea', x: 230 + i * 10, y: 55 }]); hist.push(textHunk(t, next)); t = next; }
  while (hist.length) t = revertHunk(t, hist.pop());
  assert.equal(t, split);
  const d0 = parseBoardDoc(split), m0 = boardModel(d0), t1 = edit(split, [{ op: 'remove', ids: ['ok'] }]), m1 = loadBoard(t1).model;
  const back = loadBoard(writeBoardDoc(parseBoardDoc(t1), applyOps(m1, [restoreOp(m0, m1)]).model)).model;
  assert.deepEqual(back.nodes.map((n) => [n.id, n.label, n.x, n.y]).sort(), m0.nodes.map((n) => [n.id, n.label, n.x, n.y]).sort());
  assert.equal(back.edges.length, m0.edges.length);
  ok('board-md v1: 100 moves undo to the original bytes; when the text moved on, the inverse ops bring the removed shape and its connectors back');
  // merge
  const mine = edit(split, [{ op: 'update', id: 'ok', label: 'Mine' }]), theirs = edit(split, [{ op: 'move', id: 'ok', x: 500, y: 45 }]);
  let mg = mergeBoards(split, mine, theirs);
  assert.deepEqual(mg.conflicts, []); assert.match(mg.text, /ok: diamond "Mine"/); assert.match(mg.text, /ok @500,45/);
  mg = mergeBoards(split, mine, edit(split, [{ op: 'update', id: 'ok', label: 'Theirs' }]));
  assert.equal(mg.conflicts.length, 1); assert.match(mg.text, /"Theirs"/);
  assert.equal(mergeBoards(split, mine.replace('Some prose.', 'Edited prose.'), theirs).text, null);
  ok('board-md v1: unsaved edits merge per field with a change on disk; the same field on both sides keeps the file and reports it');
  // Mermaid
  const mer = parseMermaid('flowchart TD\n  A[Start] --> B{Ok?}\n  B -->|yes| C(Done)\n  B -.-> A\n  subgraph S [Group]\n    C\n  end\n  classDef hot fill:#f00\n');
  assert.deepEqual(mer.nodes.map((n) => [n.id, n.shape]), [['A', 'rect'], ['B', 'diamond'], ['C', 'rounded'], ['S', 'group']]);
  assert.equal(mer.nodes.find((n) => n.id === 'C').parent, 'S'); assert.ok(mer.report.some((r) => /classDef/.test(r.text)));
  const fromM = boardFromMermaid('flowchart LR\n  a --> b\n', { title: 'M' });
  assert.equal(loadBoard(fromM.text).model.edges.length, 1);
  assert.match(boardToMermaid(loadBoard(split).model).text, /^flowchart LR\n/);
  ok('board-md v1: Mermaid flowcharts import (shapes, labels, subgraphs as groups, a report of what is skipped) and export');
  {
    // class, ER, state and sequence diagrams: imported into board code, which reads back the same (round trip)
    const back = (src) => { const r = boardFromMermaid(src, { title: 'U' }); const m = loadBoard(r.text).model; assert.equal(writeBoardDoc(parseBoardDoc(r.text), m), r.text); return { m, report: r.report, node: (id) => m.nodes.find((x) => x.id === id), edge: (a, b) => m.edges.find((e) => e.from === a && e.to === b) }; };
    const c = back('classDiagram\n  class Animal {\n    <<interface>>\n    +String name\n    +eat() void\n    +int age\n  }\n  Duck --|> Animal\n  Animal <|-- Fish\n  Zoo "1" *-- "many" Animal : holds\n  Duck : +swim()\n  namespace Pond {\n    class Lily\n  }\n  note "x"\n');
    assert.equal(c.node('Animal').shape, 'interface'); assert.deepEqual(c.node('Animal').body, ['+String name', '+int age', '--', '+eat() void'], 'attributes above methods');
    assert.equal(c.edge('Duck', 'Animal').op, '-|>'); assert.equal(c.edge('Fish', 'Animal').op, '-|>', '<|-- points from the subclass');
    assert.equal(c.edge('Zoo', 'Animal').op, '*--'); assert.equal(c.edge('Zoo', 'Animal').label, '1 · holds · many');
    assert.equal(c.node('Lily').parent, 'Pond'); assert.ok(c.report.some((r) => /note/.test(r.reason)));
    const e = back('erDiagram\n  CUSTOMER ||--o{ ORDER : places\n  ORDER {\n    int id PK\n    string ref UK "the ref"\n  }\n  ORDER }|..|{ LINE-ITEM : contains\n');
    assert.equal(e.node('ORDER').shape, 'table'); assert.deepEqual(e.node('ORDER').body, ['id: int PK', 'ref: string UK']);
    assert.deepEqual([e.edge('CUSTOMER', 'ORDER').label, e.edge('CUSTOMER', 'ORDER').start, e.edge('CUSTOMER', 'ORDER').end], ['places', 'onlyOne', 'zeroMany'], 'cardinalities are crow’s-foot ends');
    assert.deepEqual([e.edge('ORDER', 'LINE-ITEM').start, e.edge('ORDER', 'LINE-ITEM').end], ['oneMany', 'oneMany']); assert.ok(!e.report.some((r) => /crow/.test(r.reason))); assert.equal(e.edge('ORDER', 'LINE-ITEM').op, '..', 'non-identifying is dashed');
    const s = back('stateDiagram-v2\n  [*] --> Still\n  Still --> Moving : push\n  state "Moving fast" as Moving {\n    [*] --> Slow\n    Slow --> [*]\n  }\n  Moving --> [*]\n  state Pick <<choice>>\n  note right of Still\n    a note\n  end note\n');
    assert.equal(s.node('_start').shape, 'initial'); assert.equal(s.node('_final').shape, 'final'); assert.equal(s.node('_start_Moving').parent, 'Moving');
    assert.equal(s.node('Moving').label, 'Moving fast'); assert.equal(s.node('Moving').shape, 'group'); assert.equal(s.node('Pick').shape, 'diamond');
    assert.equal(s.edge('Still', 'Moving').label, 'push'); assert.equal(s.report.filter((r) => /note/.test(r.reason)).length, 1, 'a note block is skipped whole');
    const q = back('sequenceDiagram\n  participant A as Alice\n  actor B\n  A->>B: Hello\n  loop every minute\n    B-->>A: Hi\n  end\n  A-)C: async\n');
    assert.deepEqual(q.m.nodes.map((n) => [n.id, n.shape, n.label]), [['A', 'lifeline', 'Alice'], ['B', 'lifeline', 'B'], ['C', 'lifeline', 'C']]);
    assert.deepEqual(q.m.edges.map((x) => [x.from, x.to, x.op, x.label]), [['A', 'B', '->>', 'Hello'], ['B', 'A', '-->>', 'Hi'], ['A', 'C', '->>', 'async']], 'messages in code order');
    assert.ok(!q.report.some((r) => /loop/.test(r.reason)), 'a loop is imported now');
    assert.ok(q.m.directives.map((d) => d.w).join() === 'loop,end');
    // merged into a board, a class only named in a relation changes nothing already there
    const { mergeOpsFromMermaid } = await import('../src/renderer/board-mermaid.js');
    const have = loadBoard(boardFromMermaid('classDiagram\n  class Fish {\n    +fins\n  }\n').text).model;
    assert.ok(!mergeOpsFromMermaid(have, parseMermaid('classDiagram\n  Fish --|> Animal\n')).some((o) => o.op === 'update' && o.id === 'Fish'));
    assert.match(parseMermaid('gantt\n  title x\n').report[0].reason, /class, ER, state and sequence/);
    // ...but a re-imported class updates the member lines of the shape already there
    assert.ok(mergeOpsFromMermaid(have, parseMermaid('classDiagram\n  class Fish {\n    +fins\n    +swim()\n  }\n')).some((o) => o.op === 'update' && o.id === 'Fish' && o.body?.includes('+swim()')));
    // names that normalise alike stay two shapes; inline bodies; an attribute after a method still goes above it
    const k = parseMermaid('classDiagram\n  a.b --> n_a_b\n  class C { +go(); +int x }\n');
    assert.deepEqual(k.nodes.map((x) => x.id), ['n_a_b', 'n_a_b_2', 'C']); assert.deepEqual(k.edges.map((x) => [x.from, x.to]), [['n_a_b', 'n_a_b_2']]);
    assert.deepEqual(k.nodes[2].body, ['+int x', '--', '+go()']);
    // a state called link, style or title is a state, not a keyword
    const kw = parseMermaid('stateDiagram-v2\n  link --> style : go\n  title --> link\n');
    assert.deepEqual(kw.edges.map((x) => [x.from, x.to]), [['link', 'style'], ['title', 'link']]); assert.equal(kw.title, '');
    // the header alone on its line: D2's `classDiagram: Foo` is not Mermaid
    const { detectDiagram } = await import('../src/renderer/board-formats.js');
    assert.notEqual(detectDiagram('classDiagram: Foo\n'), 'mermaid'); assert.equal(detectDiagram('classDiagram\n  A --> B\n'), 'mermaid');
    assert.equal(detectDiagram('stateDiagram-v2\n  A --> B\n'), 'mermaid'); assert.notEqual(detectDiagram('erDiagram-v2\n'), 'mermaid', 'only class and state headers take -v2');
    assert.equal(parseMermaid('CLASSDIAGRAM\n  A --> B\n').edges.length, 1, 'any case, as detection');
    const { isMermaidFlowchart } = await import('../src/renderer/board-mermaid.js');
    assert.equal(isMermaidFlowchart('erDiagram: notes'), false); assert.equal(isMermaidFlowchart('erDiagram\n  A ||--o{ B : x'), true);
  }
  {
    // pages: `## Page: Name` sections split and join byte for byte; a page is a board file of its own
    const { splitPages, joinPages, addPage, pageIndex, pageLineOffset, PAGE_HEAD } = await import('../src/renderer/board-pages.js');
    const one = '---\nboard:\n  version: 1\n---\n\n# P\n\n```board\na: rect "A"\n```\n\n## Notes\n\n- [a] hi (task)\n';
    assert.deepEqual(splitPages(one).map((p) => p.name), [null], 'a file without pages is one page'); assert.equal(joinPages(splitPages(one)), one);
    const two = addPage(one);
    assert.ok(two.startsWith(one + '\n## Page: Page 2\n\n```board\n```\n'), 'a page is added at the end, after a blank line'); assert.equal(two.endsWith('```\n'), true);
    assert.deepEqual(splitPages(two).map((p) => p.name), [null, 'Page 2']); assert.equal(joinPages(splitPages(two)), two);
    assert.equal(splitPages(two)[0].text, one + '\n', 'the first page is the file as it was, and the blank line before the heading');
    assert.equal(addPage(two).includes('## Page: Page 3'), true); assert.throws(() => addPage(two, 'Page 2'), /already/);
    assert.equal(addPage(one.slice(0, -1)).includes('\n\n## Page: Page 2\n'), true, 'a file with no final newline still gets a blank line');
    assert.equal(addPage('', 'X'), '## Page: X\n\n```board\n```\n'); assert.ok(addPage('a\r\n', 'X').includes('a\r\n\r\n## Page: X\r\n\r\n```board\r\n```\r\n'), 'CRLF kept');
    assert.equal(addPage('## Page: Page 3\n\n```board\n```\n').includes('## Page: Page 2'), true, 'the first free default name, gaps included');
    assert.throws(() => addPage('```board\na: rect "A"\n'), /inside a code block/, 'a file that ends inside a fence cannot take a page'); assert.throws(() => addPage('x <!-- board-view\na @1,1\n'), /inside a code block or a comment/);
    assert.deepEqual(splitPages('t <!-- c\n## Page: no\n-->\n## Page: yes\n').map((p) => p.name), [null, 'yes'], 'a comment opened after text on its line');
    const named = splitPages(addPage(addPage(one, 'B'), 'C'));
    assert.equal(pageIndex(named, 'B', 0), 1); assert.equal(pageIndex(named, 'gone', 9), 2, 'a missing page falls back, kept inside the pages'); assert.equal(pageIndex(named, null, 1), 0, 'the first page is name null');
    assert.equal(pageLineOffset(named, 0), 0); assert.equal(pageLineOffset(named, 1), named[0].text.split('\n').length - 1, 'lines before page 2');
    // a newer-format first page: every page of the file is read-only (the surface reads it from the first page)
    assert.equal(parseBoardDoc('---\nboard:\n  version: 99\n---\n\n```board\n```\n\n## Page: B\n\n```board\n```\n').readOnly, true);
    // a heading inside a fence or the view comment is not a page; Pages, ## Page without a name, and ## Page:x spellings
    const tricky = '```board\na: rect "A"\n```\n\n<!-- board-view\n## Page: not\n-->\n\n```md\n## Page: nor\n```\n\n## Pages\n## Page:\n## Page:   Real name  \n\n```board\nb: rect "B"\n```\n';
    assert.deepEqual(splitPages(tricky).map((p) => p.name), [null, 'Real name']); assert.equal(joinPages(splitPages(tricky)), tricky);
    assert.equal(PAGE_HEAD.test('## Page: x'), true); assert.equal(PAGE_HEAD.test('### Page: x'), false); assert.equal(PAGE_HEAD.test(' ## Page: x'), false);
    // each page parses and writes as a board file: editing page 2 leaves page 1 untouched
    const pg = splitPages(two + '\n').slice(0), second = pg[1].text;
    const d2 = parseBoardDoc(second), m2 = boardModel(d2); assert.equal(d2.hasBlock, true); assert.equal(m2.nodes.length, 0);
    const edited = writeBoardDoc(d2, applyOps(m2, [{ op: 'add', id: 'z', label: 'Z' }]).model);
    assert.ok(edited.includes('z: rect "Z"') && edited.startsWith('## Page: Page 2\n'), 'a page is edited in place'); pg[1].text = edited;
    const back = splitPages(joinPages(pg)); assert.equal(back[0].text, one + '\n', 'page 1 byte for byte'); assert.equal(parseBoardDoc(back[1].text).errors.length, 0);
    assert.equal(boardModel(parseBoardDoc(joinPages(pg))).nodes.map((n) => n.id).join(), 'a', 'readers of the file (MCP, check) see the first page');
    // rename and remove a further page: only its heading changes, or the page goes; the others stay byte for byte
    const { renamePage, removePage } = await import('../src/renderer/board-pages.js');
    const three = addPage(addPage(one, 'B'), 'C'), ren = renamePage(three, 'B', ' Bee  two ');
    assert.deepEqual(splitPages(ren).map((p) => p.name), [null, 'Bee two', 'C']); assert.equal(ren, three.replace('## Page: B\n', '## Page: Bee two\n'));
    assert.equal(renamePage(three, 'B', 'B'), three, 'the same name is a no-op');
    assert.equal(renamePage(three.replace(/\n/g, '\r\n'), 'C', 'D'), three.replace(/\n/g, '\r\n').replace('## Page: C', '## Page: D'), 'CRLF kept');
    assert.throws(() => renamePage(three, 'B', 'C'), /already a page/); assert.throws(() => renamePage(three, 'B', '  '), /needs a name/);
    assert.throws(() => renamePage(three, null, 'X'), /first page/); assert.throws(() => renamePage(three, 'Nope', 'X'), /no page called/);
    assert.equal(removePage(three, 'C'), addPage(one, 'B') + '\n', 'the text before the page is kept as it was');
    assert.equal(removePage(addPage(one + '\n\n', 'B'), 'B'), one + '\n\n', 'a file that ended with blank lines keeps them');
    assert.throws(() => renamePage(one + '\n## Page: D\n\n## Page: D\n', 'D', 'E'), /Two pages/); assert.throws(() => removePage(one + '\n## Page: D\n\n## Page: D\n', 'D'), /Two pages/);
    assert.equal(renamePage(one + '\n## Page:  D  \n', 'D', 'D'), one + '\n## Page:  D  \n', 'the same name keeps odd spacing');
    assert.deepEqual(splitPages(removePage(three, 'B')).map((p) => p.name), [null, 'C']); assert.equal(removePage(three, 'B'), three.replace(/## Page: B\n[^]*?(?=## Page: C)/, ''));
    assert.throws(() => removePage(three, null), /first page/);
    // links and embeds name a page too: a shape on any page, else a page by name (names ignore case and spacing)
    const { boardTargets, pageSlice, pageForPart } = await import('../src/renderer/board-pages.js');
    const lk = '```board\na: rect "A"\n```\n\n## Page: Second\n\n```board\nb: rect "B"\nb -> a =e1\n```\n';
    const bt = boardTargets(lk);
    assert.deepEqual([bt.has('a'), bt.has('b'), bt.has('e1'), bt.has('second'), bt.has('Page 1'), bt.has('nope')], [true, true, true, true, true, false]);
    assert.equal(boardTargets('```board\na: rect "A"\n```\n').has('Page 1'), false, 'a one-page board has no page to link to');
    assert.equal(pageSlice(lk, 'Second').join('X'), lk.slice(0, lk.indexOf('## Page')) + 'X', 'join puts the page back'); assert.equal(pageSlice(lk).i, 0); assert.throws(() => pageSlice(lk, 'x'), /no page called/);
    assert.deepEqual([pageForPart(lk, 'b').part, pageForPart(lk, 'b').text.startsWith('## Page: Second'), pageForPart(lk, 'Second').part, pageForPart(lk, 'Page 1').text.includes('a: rect')], ['b', true, '', true]);
    assert.equal(pageForPart(lk, 'e1').text.startsWith('## Page: Second'), true, 'a connector id on a later page'); assert.equal(pageForPart(lk, 'page 1').text.includes('a: rect'), true);
    const { partTarget } = await import('../src/renderer/board-pages.js'), lkp = pageSlice(lk).pages;
    assert.deepEqual([partTarget(lkp, 'a'), partTarget(lkp, 'b'), partTarget(lkp, 'e1'), partTarget(lkp, 'second'), partTarget(lkp, 'Page 1'), partTarget(lkp, 'nope'), partTarget(lkp, '')], [{ i: 0, id: 'a' }, { i: 1, id: 'b' }, { i: 1, id: 'e1' }, { i: 1, id: null }, { i: 0, id: null }, null, null]);
    assert.equal(partTarget(pageSlice('```board\na: rect "A"\n```\n').pages, 'Page 1'), null, 'a one-page board has no page to jump to');
    assert.deepEqual(partTarget(pageSlice(lk.replace('Page: Second', 'Page: Page 1')).pages, 'page 1'), { i: 1, id: null }, 'a page really called Page 1 wins over the first page label');
    const env2 = { files: ['L.board.md'], from: 'N.md', read: async () => lk };
    assert.match((await resolveRef('L.board#Second', env2)).html, /<svg/); assert.match((await resolveRef('L.board#b', env2)).html, /ref-hit/);
  }
  {
    // named views: front matter board → views → name: filter; the file round-trips; a status write keeps them
    const { viewModel, parseViewFilter, boardViews } = await import('../src/renderer/board-views.js');
    const vt = '---\nboard:\n  version: 1\n  views:\n    backend: in:be\n\n    status: tag:hot, -kind:cylinder\n    __proto__: id:ui\n---\n\n# V\n\n```board\nbe: group "Backend"\napi: rect "API" in be\ndb: cylinder "DB" in be #hot\nui: rect "UI" #hot\nui -> api\napi -> db\n```\n';
    const vd = parseBoardDoc(vt), vm = boardModel(vd);
    assert.deepEqual({ ...vd.settings.views }, { backend: 'in:be', status: 'tag:hot, -kind:cylinder', ['__proto__']: 'id:ui' }, 'a blank line inside views, and a view called __proto__'); assert.equal(vd.warnings.length, 0);
    assert.equal(viewModel(vm, 'tag:hot, what is this').nodes.length, 0, 'a term it cannot read shows nothing, not the whole board');
    assert.equal(writeBoardDoc(vd, vm), vt, 'round trip');
    assert.deepEqual(viewModel(vm, 'in:be').nodes.map((x) => x.id), ['be', 'api', 'db']); assert.deepEqual(viewModel(vm, 'in:be').edges.map((x) => x.to), ['db'], 'connectors between shown shapes only');
    assert.deepEqual(viewModel(vm, vd.settings.views.status).nodes.map((x) => x.id), ['ui'], 'a minus term excludes');
    assert.deepEqual(viewModel(vm, 'id:api').nodes.map((x) => x.id), ['be', 'api'], 'the container that holds a shown shape stays');
    assert.deepEqual(parseViewFilter('tag:a, what is this, b').bad, ['what is this']); assert.equal(boardViews({ views: 'x' }).length, 0);
    const st = writeBoardDoc(vd, { ...vm, settings: { ...vm.settings, status: 'approved' } });
    assert.ok(st.includes('    status: tag:hot, -kind:cylinder\n') && st.includes('  status: approved\n'), 'a view named status is not the board status');
    assert.deepEqual({ ...parseBoardDoc(st).settings.views }, { ...vd.settings.views }, 'the status line goes after the views, blank line and all'); assert.equal(parseBoardDoc(st).settings.status, 'approved');
    // Structurizr: identifiers of word characters, distinct; only the hierarchy Structurizr allows
    const { boardToStructurizr } = await import('../src/renderer/board-views.js');
    const sz = boardToStructurizr(loadBoard('```board\na-b: rect "A"\na_b: rect "B"\nc: rect "C" #component\nu: actor "U"\napp: rect "App" in u\nsys: group "S"\nk: rect "K" in sys\nkk: rect "KK" in k\nkkk: rect "KKK" in kk\na-b -> a_b\nu -> app\n```\n').model);
    for (const part of ['a_b = softwareSystem "A"', 'a_b_2 = softwareSystem "B"', 'a_b -> a_b_2', 'c = softwareSystem "C"', 'app = softwareSystem "App"', 'u -> app', 'k = container "K"', 'kk = component "KK"', 'kkk = softwareSystem "KKK"']) assert.ok(sz.text.includes(part), `${part} in\n${sz.text}`);
    assert.ok(!/[\w]-[\w]* = /.test(sz.text)); assert.equal(sz.warnings.filter((w) => /top level|no container around|no software system/.test(w)).length, 3, sz.warnings.join('\n'));
  }
  {
    // CSV/TSV: one row per shape, re-imported by id (no duplicates; a changed row touches only its line); SQL DDL ⇄ ER
    const { parseCsv, boardToCsv, parseSql, boardToSql, parseCsvRows } = await import('../src/renderer/board-data.js');
    const { boardFromImport, detectDiagram } = await import('../src/renderer/board-formats.js');
    const { mergeOpsFromMermaid } = await import('../src/renderer/board-mermaid.js');
    const { applyOps } = await import('../src/renderer/board-ops.js');
    assert.deepEqual(parseCsvRows('a,b\n"x, ""y""",2\r\n"multi\nline",3\n').rows, [['a', 'b'], ['x, "y"', '2'], ['multi\nline', '3']]);
    const csv = 'id,name,parent,team,kind\nceo,Ada,,Board,\ncto,Bob,ceo,Tech,\ndev1,Cy,cto,Tech,ellipse\ndev2,Di,cto,Tech,blob\n';
    const p1 = parseCsv(csv);
    assert.deepEqual(p1.nodes.map((n) => [n.id, n.label, n.shape, n.data.team]), [['ceo', 'Ada', 'rect', 'Board'], ['cto', 'Bob', 'rect', 'Tech'], ['dev1', 'Cy', 'ellipse', 'Tech'], ['dev2', 'Di', 'rect', 'Tech']]);
    assert.deepEqual(p1.edges.map((e) => [e.from, e.to]), [['ceo', 'cto'], ['cto', 'dev1'], ['cto', 'dev2']]); assert.equal(p1.engine, 'tree');
    assert.ok(p1.report.some((r) => /blob/.test(r.text)));
    const b1 = boardFromImport(p1, { title: 'Org' }).text, m1 = loadBoard(b1).model;
    assert.ok(m1.nodes.every((n) => n.x != null), 'laid out as a tree');
    // the same CSV again: nothing to do; one changed cell: one line changes
    assert.deepEqual(mergeOpsFromMermaid(m1, parseCsv(csv)), []);
    const ops = mergeOpsFromMermaid(m1, parseCsv(csv.replace('dev2,Di,cto,Tech', 'dev2,Di,cto,Ops')));
    assert.deepEqual(ops, [{ op: 'update', id: 'dev2', data: { team: 'Ops' } }]);
    const d1 = parseBoardDoc(b1), b2 = writeBoardDoc(d1, applyOps(boardModel(d1), ops).model);
    const changed = b2.split('\n').filter((l, i) => l !== b1.split('\n')[i]); assert.equal(changed.length, 1, changed.join('\n')); assert.match(changed[0], /^dev2: .*team: Ops/);
    // CSV out and back: same shapes, data and tree
    const back = parseCsv(boardToCsv(m1).text);
    assert.deepEqual(back.nodes.map((n) => [n.id, n.label, n.shape, n.data.team]), p1.nodes.map((n) => [n.id, n.label, n.shape, n.data.team])); assert.deepEqual(back.edges.map((e) => [e.from, e.to]), p1.edges.map((e) => [e.from, e.to]));
    assert.equal(parseCsv('name\tteam\nAda\tX\n').nodes[0].data.team, 'X', 'TSV, and the first column is the identity');
    // the separator is counted outside quotes; quoted cells keep their spaces; unquoted cells and ids are trimmed
    assert.equal(parseCsvRows('"a;b;c",d\n1,2\n').sep, ',');
    const sp = parseCsv('id , label,note\n a ,"  Spaced  ","  kept "\n').nodes[0];
    assert.deepEqual([sp.id, sp.label, sp.data.note], ['a', '  Spaced  ', '  kept ']);
    // values a data field cannot hold are written another way and reported; the import goes on
    const odd = parseCsv('id,note,label\na,"x; {y}\nz","Two\r\nlines"\nb,ok,B\n');
    assert.deepEqual([odd.nodes[0].data.note, odd.nodes[0].label, odd.nodes.length], ['x, (y) z', 'Two\nlines', 2]);
    assert.ok(odd.report.some((r) => r.line === 2 && /line break/.test(r.reason)));
    assert.equal(loadBoard(boardFromImport(odd, { title: 'Odd' }).text).model.nodes.length, 2);
    // a column the file does not have keeps the board's kind, label, container and tags; own data keys only
    assert.deepEqual(mergeOpsFromMermaid(m1, parseCsv('id,team\ndev1,Tech\n')), []);
    assert.deepEqual(mergeOpsFromMermaid(m1, parseCsv('id,constructor,toString\nceo,,\n')), []);
    // a changed parent replaces the old arrow; a cleared one removes it
    const reparent = mergeOpsFromMermaid(m1, parseCsv('id,parent\ndev2,ceo\ndev1,\n'));
    const m3 = applyOps(m1, reparent).model;
    assert.deepEqual(m3.edges.map((e) => [e.from, e.to]).sort(), [['ceo', 'cto'], ['ceo', 'dev2']]);
    // with two plain arrows into a shape, which one was the parent is not known: none is removed
    const m4 = applyOps(m1, [{ op: 'connect', from: 'ceo', to: 'dev1', arrow: '->' }]).model;
    assert.deepEqual(mergeOpsFromMermaid(m4, parseCsv('id,parent\ndev1,\n')).filter((o) => o.op === 'disconnect'), []);
    // SQL DDL → ER and back
    const ddl = '-- shop\nCREATE TABLE customer (\n  id uuid PRIMARY KEY,\n  email text NOT NULL UNIQUE\n);\nCREATE TABLE "order" (\n  id serial,\n  customer_id uuid NOT NULL REFERENCES customer(id),\n  total numeric(10, 2),\n  PRIMARY KEY (id),\n  CHECK (total >= 0)\n);\nCREATE TABLE line (order_id int, sku text);\nALTER TABLE line ADD CONSTRAINT fk FOREIGN KEY (order_id) REFERENCES "order" (id);\n';
    assert.equal(detectDiagram(ddl), 'sql');
    const sq = parseSql(ddl);
    assert.deepEqual(sq.nodes.map((n) => [n.id, n.body]), [['customer', ['id: uuid PK', 'email: text UK']], ['order', ['id: serial PK', 'customer_id: uuid FK', 'total: numeric(10, 2)']], ['line', ['order_id: int FK', 'sku: text']]]);
    assert.deepEqual(sq.edges.map((e) => [e.from, e.to, e.label]), [['order', 'customer', 'customer_id → id'], ['line', 'order', 'order_id → id']]);
    assert.ok(sq.report.some((r) => /constraint other than a key/.test(r.reason)));
    const er = loadBoard(boardFromImport(sq, { title: 'Shop' }).text).model;
    const out = boardToSql(er).text;
    for (const part of ['CREATE TABLE customer (\n  id uuid,\n  email text UNIQUE,\n  PRIMARY KEY (id)\n);', 'FOREIGN KEY (customer_id) REFERENCES customer (id)', 'CREATE TABLE "order"', 'FOREIGN KEY (order_id) REFERENCES "order" (id)']) assert.ok(out.includes(part), `${part} in\n${out}`);
    const again = parseSql(out);
    const byId = (xs) => [...xs].sort((x, y) => String(x[0]).localeCompare(String(y[0])));
    assert.deepEqual(byId(again.nodes.map((n) => [n.id, n.body])), byId(sq.nodes.map((n) => [n.id, n.body])), 'DDL out and back');
    assert.deepEqual(byId(again.edges.map((e) => [e.from, e.to])), byId(sq.edges.map((e) => [e.from, e.to])));
    // quoted names with spaces and dashes, strings with parentheses, an ALTER TABLE alone, a composite UNIQUE
    const qd = parseSql('CREATE TABLE "my table" ("first name" text PRIMARY KEY, "x-y" int REFERENCES "other-t"("k k"), note text DEFAULT \')(\', UNIQUE (note, "x-y"));\n');
    const mt = qd.nodes.find((n) => n.label === 'my table');
    assert.deepEqual(mt.body, ['"first name": text PK', '"x-y": int FK', 'note: text']);
    assert.deepEqual(qd.edges.map((e) => [e.from, e.label]), [[mt.id, 'x-y → k k']]);
    assert.ok(qd.nodes.some((n) => n.label === 'other-t' && n.implicit));
    assert.ok(qd.report.some((r) => /several columns/.test(r.reason)));
    const qOut = boardToSql(loadBoard(boardFromImport(qd, { title: 'Q' }).text).model).text;
    assert.ok(qOut.includes('CREATE TABLE "my table" (\n  "first name" text,'), qOut);
    assert.deepEqual(parseSql(qOut).nodes.find((n) => n.label === 'my table').body, mt.body, 'quoted names out and back');
    assert.ok(parseSql('CREATE TABLE app.users (id int);').report.some((r) => /schema dropped/.test(r.reason) && r.text === 'app.users'));
    // -- inside a string is not a comment
    assert.deepEqual(parseSql("CREATE TABLE s (a text DEFAULT 'a--b', b int, c text DEFAULT '/*', d int); -- end").nodes[0].body, ['a: text', 'b: int', 'c: text', 'd: int']);
    // a member type that is not a plain SQL type, or a label with a line break, never becomes raw SQL
    const inj = boardToSql({ nodes: [{ id: 'a', label: 'a', shape: 'table', body: ['id: int); DROP TABLE x; -- PK'] }, { id: 'b', label: 'b', shape: 'table', body: ['n: numeric(10, 2)'] }], edges: [{ from: 'a', to: 'b', op: '->', label: 'x\nDROP TABLE y' }] });
    assert.ok(!/DROP/.test(inj.text.replace(/^--.*$/gm, '')) && inj.text.includes('n numeric(10, 2)') && inj.warnings.some((w) => /not a plain SQL type/.test(w)), inj.text);
    const alt = parseSql('ALTER TABLE a ADD FOREIGN KEY (b_id) REFERENCES b (id);');
    assert.deepEqual([alt.nodes.map((n) => n.id).sort(), alt.edges.map((e) => [e.from, e.to])], [['a', 'b'], [['a', 'b']]]);
    assert.ok(boardToSql({ nodes: [{ id: 'g', shape: 'group' }, { id: 't', shape: 'table', body: ['id: int PK'] }], edges: [] }).warnings.some((w) => /containers/.test(w)));
    // a foreign key to columns other than the primary key keeps them; `between` is quoted
    const uk = boardToSql({ nodes: [{ id: 'a', label: 'a', shape: 'table', body: ['id: int PK', 'code: text UK'] }, { id: 'b', label: 'between', shape: 'table', body: ['a_code: text'] }], edges: [{ from: 'b', to: 'a', op: '->', label: 'a_code → code' }] }).text;
    assert.ok(uk.includes('FOREIGN KEY (a_code) REFERENCES a (code)') && uk.includes('CREATE TABLE "between"'), uk);
    // data headers named like style keys, columns Folio reads or starting with a digit stay data under another name
    const dk = parseCsv('id,label,fill,Name,2024\na,A,red,x,y\n');
    assert.deepEqual([dk.nodes[0].data, dk.nodes[0].dataKeys], [{ data_fill: 'red', data_Name: 'x', _2024: 'y' }, ['data_fill', 'data_Name', '_2024']]);
    assert.deepEqual(loadBoard(boardFromImport(dk, { title: 'K' }).text).model.nodes[0].data, { data_fill: 'red', data_Name: 'x', _2024: 'y' });
    const cl = boardToCsv({ nodes: [{ id: 'a', label: 'A', shape: 'rect', tags: [], data: { type: 'svc' } }], edges: [] });
    assert.ok(cl.text.startsWith('id,label,kind,in,tags,data_type\n') && cl.warnings.some((w) => /data_type/.test(w)), cl.text);
    // headers that come out as one data name are told apart, on import and on export
    const dup = parseCsv('id,fill,data_fill\na,1,2\n');
    assert.deepEqual([dup.nodes[0].data, dup.report.some((r) => /same data name/.test(r.reason))], [{ data_fill: '1', data_fill_2: '2' }, true]);
    const dupOut = boardToCsv({ nodes: [{ id: 'a', label: 'A', shape: 'rect', tags: [], data: { type: 's', data_type: 'd' } }], edges: [] });
    assert.ok(dupOut.text.startsWith('id,label,kind,in,tags,data_type,data_type_2\n') && dupOut.warnings.some((w) => /data_type_2/.test(w)), dupOut.text);
    // spaces at either end of a value are quoted, so they come back
    assert.equal(parseCsv(boardToCsv({ nodes: [{ id: 'a', label: ' A ', shape: 'rect', tags: [], data: {} }], edges: [] }).text).nodes[0].label, ' A ');
    // a labelled connector the board drew between a row and its parent is left as it is
    const m5 = applyOps(m1, [{ op: 'update_connector', id: m1.edges.find((e) => e.to === 'dev1').key, label: 'leads' }]).model;
    assert.deepEqual(mergeOpsFromMermaid(m5, parseCsv('id,parent\ndev1,cto\n')), []);
    // cells a spreadsheet would run as formulas get a leading ' on export, taken off on import
    const fx = boardToCsv({ nodes: [{ id: 'a', label: '=HYPERLINK("x")', shape: 'rect', tags: [], data: { n: '-5', at: '@me' } }], edges: [] }).text;
    assert.ok(fx.includes(`"'=HYPERLINK(""x"")"`) && fx.includes("'-5") && fx.includes("'@me"), fx);
    const fxBack = parseCsv(fx).nodes[0]; assert.deepEqual([fxBack.label, fxBack.data.n, fxBack.data.at], ['=HYPERLINK("x")', '-5', '@me']);
    // arrows in a loop are not a parent column, and the export says so
    const lp = boardToCsv({ nodes: [{ id: 'a', label: 'a', shape: 'rect' }, { id: 'b', label: 'b', shape: 'rect' }], edges: [{ from: 'a', to: 'b', op: '->' }, { from: 'b', to: 'a', op: '->' }] });
    assert.ok(!lp.text.includes('parent') && lp.warnings.some((w) => /loop/.test(w)));
    // SQL detection is a linear scan: a long run of dashes answers at once
    const t0 = Date.now(); assert.equal(detectDiagram('-'.repeat(50000) + '\nx'), null); assert.equal(detectDiagram('--' + '-'.repeat(50000) + '\n/* c */ create table t (a int);'), 'sql'); assert.ok(Date.now() - t0 < 1000);
  }
  ok('board-md v1: CSV/TSV import by identity column (re-import updates one line, a parent column is a tree) and export; SQL DDL to ER tables and back');
  ok('board-md v1: named views in the front matter (by tag, container, kind or id, with exclusions) round-trip and filter the board');
  ok('board-md v1: Mermaid class, ER, state and sequence diagrams import as board code (members, attributes, start and end states, lifelines and messages) and round-trip');
  // images carry their board
  const svg1 = renderBoardSvg(sm.model, { title: 'Flow', source: split }), svg2 = renderBoardSvg(loadBoard(split).model, { title: 'Flow', source: split });
  assert.equal(svg1, svg2); assert.match(svg1, /<title[^>]*>Flow<\/title>/); assert.match(svg1, /<desc[^>]*>3 shapes/); assert.equal(sourceFromSvg(svg1), split);
  const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]);
  assert.equal(pngText(pngWithText(png, 'folio-board', split)), split);
  ok('board-md v1: SVG export is byte-identical, accessible, and carries the board; a PNG carries it in an iTXt chunk');
  // quoting: a backslash is escaped, so a label never ends in \" that eats its own closing quote
  {
    const { quote } = await import('../src/renderer/board-doc.js');
    for (const label of ['a\\', 'a\\"b', 'x\\ny', 'line\nbreak', '"q"', 'back\\\\slash']) {
      assert.equal(loadBoard('```board\nn: rect ' + quote(label) + '\n```\n').model.nodes[0].label, label, quote(label));
    }
    assert.equal(quote('a\\b"c\nd'), '"a\\\\b\\"c\\nd"');
    assert.equal(loadBoard('```board\nn: rect "C:\\dir"\n```\n').model.nodes[0].label, 'C:\\dir', 'a lone backslash from an older file is kept');
    ok('board-md v1: labels escape backslashes, quotes and line breaks and read back the same; a lone backslash is kept');
  }
  // the view comment ends where HTML ends it: --> or --!>
  {
    const bang = split.replace(/\n-->\n/, '\n--!>\n');
    const bd = parseBoardDoc(bang);
    assert.equal(bd.viewTruncated, false); assert.equal(boardModel(bd).nodes.find((n) => n.id === 'ok').x, 430);
    assert.equal(writeBoardDoc(bd, boardModel(bd)), bang);
    const moved = edit(bang, [{ op: 'move', id: 'start', x: 50, y: 60 }]);
    assert.deepEqual(changed(bang, moved), [15]); assert.ok(moved.includes('\n--!>\n'));
    const early = split.replace('idea @230,55 160x60\n', 'idea @230,55 160x60 --!>\n');
    assert.equal(loadBoard(early).model.nodes.find((n) => n.id === 'ok').auto, true, 'lines after the comment closed are not view lines');
    assert.throws(() => edit(split, [{ op: 'update', id: 'ok', style: { fill: '#fff-->' } }]), /cannot contain --/);
    assert.throws(() => edit(split, [{ op: 'update_connector', id: 'retry', style: { stroke: 'a--!>' } }]), /cannot contain --/);
    ok('board-md v1: the view section closes at --> or --!> as in HTML, and a style that would close it is refused');
  }
  // connector heads are scanned without a pattern built from the operators
  {
    const heads = (t) => loadBoard('```board\n' + t + '\n```\n').model.edges.map((e) => `${e.from}${e.fromPort ? '.' + e.fromPort : ''} ${e.op} ${e.to}`);
    assert.deepEqual(heads('a->b'), ['a -> b']);
    assert.deepEqual(heads('a-b --> c-d'), ['a-b --> c-d']);
    assert.deepEqual(heads('A o-- B'), ['A o-- B']);
    assert.deepEqual(heads('a.right <-> b , c'), ['a.right <-> b', 'a.right <-> c']);
    assert.deepEqual(heads('x ..|> y -|> z'), ['x ..|> y', 'y -|> z']);
    ok('board-md v1: connector heads (operators, ports, fan-out, chains, ids with dashes) are read by a scanner');
  }
  // review fixes: resizing a locked shape is refused; an empty board takes a Mermaid flowchart's direction; muted export text is legible
  {
    const { mergeOpsFromMermaid } = await import('../src/renderer/board-mermaid.js');
    const locked = edit(split, [{ op: 'lock', ids: ['ok'], locked: true }]);
    for (const geo of [{ w: 300 }, { h: 90 }, { x: 0, y: 0 }]) assert.throws(() => edit(locked, [{ op: 'update', id: 'ok', ...geo }]), /locked/);
    const empty = loadBoard('# M\n\n```board\n```\n');
    const tb = applyOps(empty.model, mergeOpsFromMermaid(empty.model, parseMermaid('flowchart TB\n  a --> b\n'))).model;
    const [a, b] = ['a', 'b'].map((id) => tb.nodes.find((n) => n.id === id));
    assert.ok(b.y > a.y && b.x === a.x && !a.auto && !b.auto, 'top to bottom');
    assert.ok(!mergeOpsFromMermaid(sm.model, parseMermaid('flowchart TB\n  x --> y\n')).some((o) => o.op === 'layout'), 'a board with shapes keeps its own direction');
    const muted = renderBoardSvg(loadBoard('```board\nt: table "T" [\n  id uuid PK\n]\n```\n').model).match(/\.b-muted\{fill:(#[0-9a-f]{6})\}/)[1];
    const lum = (hex) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
    assert.ok(1.05 / (lum(muted) + 0.05) >= 4.5, `${muted} on white`);
    ok('board-md v1: a locked shape refuses resizing too; an empty board takes a Mermaid flowchart\'s direction; muted export text has 4.5:1 contrast');
  }
  {
    // custom shapes: kind `custom` with data `svg` (a picture in the folder): round-trips, draws the picture, refuses unsafe paths
    const text = '# C\n\n```board\nlogo: custom "Logo" {svg: icons/logo.svg}\nbad: custom "Bad" {svg: https://x.test/a.svg}\nup: custom "Up" {svg: ../a.svg}\nrect: custom "Png" {svg: a.png}\nnone: custom "None"\n```\n';
    const cm = loadBoard(text);
    assert.equal(writeBoardDoc(cm.doc, cm.model), text);
    assert.deepEqual(cm.model.nodes.map((n) => [n.shape, customSvgSrc(n)]), [['custom', 'icons/logo.svg'], ['custom', null], ['custom', null], ['custom', null], ['custom', null]]);
    const svg = renderBoardSvg(cm.model, { images: new Map([['icons/logo.svg', 'data:image/svg+xml;base64,AAAA']]) });
    assert.equal((svg.match(/<image class="b-image" href="data:image\/svg\+xml;base64,AAAA"/g) || []).length, 1);
    assert.equal((svg.match(/<image /g) || []).length, 1, 'only the valid svg is drawn as a picture');
    assert.equal((svg.match(/class="b-image-wait"/g) || []).length, 4); assert.equal((svg.match(/class="b-shape" style="fill:transparent/g) || []).length, 5, "every custom shape keeps a hit area");
    ok('board-md v1: a custom shape draws the SVG its data names (round-trips; addresses, .. and non-SVG pictures are not drawn)');
    // icon packs: kind `icon` and the data key `icon` round-trip, draw a glyph (canvas shapeSvg and standalone export), unknown names draw a frame
    const itext = '# I\n\n```board\ndb: icon "DB" {icon: database}\nbad: icon "Bad" {icon: nope}\napi: rect "API" {icon: Cloud}\nplain: rect "Plain"\nodd: rect "Odd" {icon: nope}\n```\n';
    const im = loadBoard(itext);
    assert.equal(writeBoardDoc(im.doc, im.model), itext);
    assert.deepEqual(im.model.nodes.map((n) => [n.shape, iconOf(n)]), [['icon', 'database'], ['icon', null], ['rect', 'cloud'], ['rect', null], ['rect', null]]);
    const isvg = renderBoardSvg(im.model);
    assert.equal((isvg.match(/<g transform="translate\([^)]*\) scale\([^)]*\)" stroke-linecap="round"/g) || []).length, 2, 'the icon shape and the corner glyph');
    assert.equal((isvg.match(/class="b-image-wait"/g) || []).length, 1, 'an unknown icon name draws the dashed frame on the icon shape only');
    assert.ok(iconNames().includes('database') && iconPath(' DATABASE ') && !iconPath('nope') && !iconPath(null));
    ok('board-md v1: icon packs draw a glyph by kind icon or data icon (round-trips; unknown name is a dashed frame)');
    // the library button adds the shape through one `add` op: the SVG path lands in the data and survives a reload
    const added = edit('# C\n\n```board\na: rect "A"\n```\n', [{ op: 'add', kind: 'custom', label: 'logo', x: 40, y: 40, w: 120, h: 80, data: { svg: '.asset/abcdef12-logo.svg' } }]);
    assert.deepEqual(loadBoard(added).model.nodes.map((n) => [n.shape, customSvgSrc(n)]), [['rect', null], ['custom', '.asset/abcdef12-logo.svg']]);
    assert.equal(writeBoardDoc(loadBoard(added).doc, loadBoard(added).model), added);
    ok('board-md v1: a custom shape added by an op keeps its SVG path and round-trips');
    // the picture path rule: no leading blank/control char, no scheme, no `..` (also newline-split, %2e-encoded or double-encoded %25)
    const { IMAGE_SRC_RE } = await import('../src/renderer/board-core.js');
    for (const bad of [' a.svg', '\ta.svg', '\na.svg', 'javascript:x.svg', 'a/../b.svg', 'a/%2e%2e/b.svg', '%2E./b.svg', 'x\n../b.svg', 'x/\n../b.svg', '../b.svg', 'a/..', 'a/%252e%252e/b.svg', '%252e./b.svg', 'a/%25252e%25252e/b.svg', 'a/%5c../b.svg', '..%2fb.svg', 'a/%2E%2Fb.svg', 'a%2fb/%2e%2e/c.png']) assert.ok(!IMAGE_SRC_RE.test(bad), JSON.stringify(bad));
    for (const good of ['a.svg', '.asset/abcdef12-logo.svg', 'a/b..c/d.png', 'a/..b/c.png', 'my%20pic.png', 'a%20b/c%20d.svg']) assert.ok(IMAGE_SRC_RE.test(good), good);
    // export: with an images map a custom shape whose picture did not load draws the dashed frame, never the bare path; the standalone CSS styles it
    const miss = loadBoard('# C\n\n```board\nlogo: custom "Logo" {svg: icons/logo.svg}\n```\n').model;
    const withMap = renderBoardSvg(miss, { images: new Map() });
    assert.ok(!withMap.includes('<image ') && withMap.includes('class="b-image-wait"') && /\.b-image-wait\{fill:none;stroke:#[0-9a-f]{6};stroke-dasharray/.test(withMap));
    assert.ok(renderBoardSvg(miss).includes('href="icons/logo.svg"'), 'no map: the bare path stays');
    ok('board-md v1: the picture path rule is strict; an unloaded custom shape exports as a dashed frame');
  }
  {
    // accessibility lint: text below 4.5:1 (3:1 when large), shapes and connectors below 3:1, with the shape id
    const { boardIssues } = await import('../src/renderer/board-lint.js');
    const lint = (code) => { const { doc, model } = loadBoard('# A\n\n```board\n' + code + '\n```\n'); return boardIssues(doc, model, { layout: false }).filter((i) => i.code.startsWith('low-contrast')).map((i) => [i.code, i.ids.join(' '), i.message]); };
    assert.deepEqual(lint('a: rect "A"\nb: rect "B"\nc: text "C"\ng: group "G"\na -> b'), [], 'the themes pass on their own');
    // both colours set: one finding, whatever the theme
    assert.deepEqual(lint('a: rect "A" {color: #777777; fill: #888888}'), [['low-contrast-text', 'a', 'The label of a has a contrast of 1.2:1 (#777777 on #888888), below 4.5:1']]);
    // a white fill keeps the theme's text: dark ink on white fails in the dark theme only
    assert.deepEqual(lint('b: rect "B" {fill: #ffffff}').map((i) => i[2]), ['The label of b has a contrast of 1.2:1 (#e8e8e8 on #ffffff), below 4.5:1 in the dark theme']);
    // 3:1 is enough from 24px; a 3:1 pair is reported at the default size
    assert.deepEqual(lint('c: text "Big" {color: #949494; size: 24}'), []);
    assert.deepEqual(lint('c: text "Small" {color: #949494}'), [['low-contrast-text', 'c', 'The label of c has a contrast of 3.0:1 (#949494 on #ffffff), below 4.5:1 in the light theme']]);
    // a pale border on a white fill does not stand out on a white board; a pale connector neither
    const pale = lint('d: rect "D" {stroke: #eeeeee; fill: #ffffff; color: #1c1c1c}\ne: rect "E"\nd -> e {stroke: #eeeeee}');
    assert.deepEqual(pale.map((i) => [i[0], i[1]]), [['low-contrast-border', 'd'], ['low-contrast-connector', 'd e']]);
    assert.match(pale[0][2], /in the light theme$/);
    // a label inside a dark container is measured against the container's fill
    assert.deepEqual(lint('g: group "G" {fill: #1c1c1c; color: #ffffff}\nt: text "T" in g').map((i) => [i[0], i[1]]), [['low-contrast-text', 't']]);
    // labels where the canvas draws them: a server's below it, a lifeline's on its head, a start state's not at all
    assert.deepEqual(lint('s: server "S" {fill: #000000}\nstart: initial {color: #eeeeee}'), []);
    assert.deepEqual(lint('l: lifeline "L" {fill: #000000}').map((i) => [i[0], i[1]]), [['low-contrast-text', 'l']]);
    // a group filled with a colour that cannot be measured: its label is skipped, not measured against the board
    assert.deepEqual(lint('g: group "G" {fill: rgba(0,0,0,.5); color: #eeeeee}'), []);
    // a frame's title is drawn at 12px bold whatever its size, in its header (the shape fill)
    assert.deepEqual(lint('f: frame "F" {color: #949494; size: 30}').map((i) => [i[0], i[1], /below 4\.5:1 in the light theme$/.test(i[2])]), [['low-contrast-text', 'f', true]]);
    // a note with member lines still has its title measured on its fill
    assert.deepEqual(lint('n: note "N" {fill: #000000} [\n  first point\n]').map((i) => [i[0], i[1]]), [['low-contrast-text', 'n']]);
    // opacity is blended in
    assert.ok(lint('o: rect "O" {opacity: 0.3}').some((i) => i[0] === 'low-contrast-text' && i[1] === 'o'));
    // a malformed style rule never stops the lint
    { const { doc, model } = loadBoard('# A\n\n```board\na: rect "A" #x {fill: #888888; color: #777777}\n```\n'); model.rules = [{ match: 5, style: {} }]; assert.ok(boardIssues(doc, model, { layout: false }).some((i) => i.code === 'low-contrast-text')); }
    ok('board accessibility lint: text below 4.5:1 (3:1 when large), shapes and connectors below 3:1, per theme, with the shape id');
  }
  {
    // conditional rules: `when key op value {style}` in the view, kept as typed, applied in file order before a shape's own style
    const { effectiveStyle } = await import('../src/renderer/board-render.js');
    const w0 = '# W\n\n```board\na: rect "A" #x {status: Blocked; n: 7}\nb: rect "B" {status: ok}\nc: rect "C"\nwhen: rect "When"\na -> b\na -> c\nc -> b =e1\n```\n\n<!-- board-view\n#x {stroke: #111111}\nwhen status = blocked {fill: #dddddd; stroke: #222222} // late\nwhen connections >= 2 {color: #333333}\nwhen n != "7" {fill: #eeeeee}\nwhen n < 10 {width: 3}\nwhen @5,5\na {stroke: #999999}\nwhen @5,5 80x40\n-->\n';
    assert.equal(writeBoardDoc(parseBoardDoc(w0), boardModel(parseBoardDoc(w0))), w0, 'opening writes nothing');
    const wm = loadBoard(w0).model, st = (id) => effectiveStyle(wm, wm.nodes.find((n) => n.id === id));
    assert.deepEqual(wm.rules.map((r) => r.when || r.match), ['#x', { key: 'status', op: '=', value: 'blocked' }, { key: 'connections', op: '>=', value: '2' }, { key: 'n', op: '!=', value: '7' }, { key: 'n', op: '<', value: '10' }]);
    assert.deepEqual(st('a'), { fill: '#dddddd', stroke: '#999999', color: '#333333', width: '3' }, 'case-insensitive text match, later rule over earlier, own style last, numbers compare as numbers (7 = "7")');
    assert.deepEqual(st('b'), { color: '#333333' }, 'connections counts both ends; a missing key never matches, even with !=');
    assert.deepEqual(st('c'), { color: '#333333' }); assert.equal(wm.nodes.find((n) => n.id === 'when').x, 5, 'a shape named when keeps its view line');
    const e1 = effectiveStyle(wm, wm.edges.find((e) => e.id === 'e1')); assert.deepEqual(e1, {}, 'connectors are not matched'); { const em = { ...wm, edges: wm.edges.map((e) => ({ ...e, data: { status: 'blocked', n: '7' } })) }; assert.deepEqual(effectiveStyle(em, em.edges[0]), {}, 'not even with the data a shape would match'); }
    assert.match(renderBoardSvg(wm), /--b-stroke:#999999|#999999/);
    { const c0 = '# C\n\n```board\ng: group "G"\na: rect "A" in g\nb: rect "B"\na -> b\n```\n\n<!-- board-view\nwhen connections = 1 {fill: #ff0000}\nwhen toString != x {color: #00ff00}\ng @0,0 300x200 collapsed\n-->\n';
      const cm = loadBoard(c0).model, svg = renderBoardSvg(cm); assert.doesNotMatch(svg, /#00ff00/, 'an inherited name such as toString is not a data key');
      assert.equal(svg.split('#ff0000').length - 1, 1, 'only B is red: collapsing reroutes a connector to the container but gives it no connection (same as the canvas model)'); assert.deepEqual(effectiveStyle(cm, cm.nodes.find((n) => n.id === 'g')), {}); }
    assert.equal(edit(w0, [{ op: 'move', id: 'c', x: 1, y: 2 }]).split('\n').filter((l) => l.startsWith('when ')).join('|'), w0.split('\n').filter((l) => l.startsWith('when ')).join('|'), 'an edit leaves the rule lines alone');
    ok('board conditional rules: when status = blocked / connections >= 2 {style}, round-trip, file order, own style wins');
  }
  {
    // dot votes: the `votes` data key, a pill in the drawing and export, set_data validation, rank by votes
    const { votesOf, rankByVotes } = await import('../src/renderer/board-doc.js');
    const v0 = '# V\n\n```board\na: rect "A" {votes: 2}\nb: rect "B" {votes: 7}\nc: rect "C" {votes: lots}\nd: rect "D" {votes: 7}\n```\n\n<!-- board-view\nlayout dagre 1 LR\na @0,0\nb @200,0\nc @400,0\nd @600,0\n-->\n';
    const vm = loadBoard(v0).model;
    assert.deepEqual(vm.nodes.map(votesOf), [2, 7, 0, 7]);
    assert.deepEqual(rankByVotes(vm), [{ id: 'b', label: 'B', votes: 7 }, { id: 'd', label: 'D', votes: 7 }, { id: 'a', label: 'A', votes: 2 }]);
    const vsvg = renderBoardSvg(vm, {}); assert.equal(vsvg.split('class="b-votes"').length - 1, 3); assert.match(vsvg, /\.b-votes rect\{/, 'the pill is styled in the standalone export CSS');
    const v1 = edit(v0, [{ op: 'set_data', id: 'a', data: { votes: 9 } }]);
    assert.equal(votesOf(loadBoard(v1).model.nodes[0]), 9); assert.equal(v1.split('\n').length, v0.split('\n').length);
    assert.equal(edit(v1, [{ op: 'set_data', id: 'a', data: { votes: null } }]), v0.replace(' {votes: 2}', ''), 'clearing the key leaves the line without it');
    assert.equal(edit(v0, [{ op: 'set_data', id: 'a', data: { votes: 0 } }]), v0.replace(' {votes: 2}', ''), '0 clears the key');
    for (const bad of [-1, 1.5, 'many', 10000, [7]]) assert.throws(() => edit(v0, [{ op: 'set_data', id: 'a', data: { votes: bad } }]), /votes is a whole number/);
    assert.equal(edit(v0, [{ op: 'move', id: 'a', x: 1, y: 2 }]).split('\n').slice(0, 7).join('\n'), v0.split('\n').slice(0, 7).join('\n'));
    ok('board dot votes: round-trip, badge in the export, set_data validation, rank by votes');
  }
  {
    // guides: one view line, read and written back as it is, changed by the guides op, merged per coordinate
    const { normGuides } = await import('../src/renderer/board-doc.js');
    const { rulerTicks, snapToGuides, guidesText, parseGuidesText, moveGuide } = await import('../src/renderer/board-guides.js');
    // the Guides dialog and the keyboard share one text form with the view line
    assert.equal(guidesText({ x: [240, 480], y: [120] }), 'x 240 480 y 120'); assert.equal(guidesText(null), '');
    assert.deepEqual(parseGuidesText('x 240, 480 y 120'), { x: [240, 480], y: [120] }); assert.deepEqual(parseGuidesText(' '), { x: [], y: [] });
    for (const bad of ['240', 'z 1', 'x 1.5', 'x a', 'x', 'x 1 y', 'x ' + Array.from({ length: 51 }, (_, i) => i).join(' ')]) assert.equal(parseGuidesText(bad), null, bad);
    assert.deepEqual(moveGuide([10, 20], 10, 50), [20, 60]); assert.deepEqual(moveGuide([10, 20], 10, null), [20]); assert.deepEqual(moveGuide([10, 20], 10, 10), [20], 'onto another guide: one');
    const g0 = '# G\n\n```board\na: rect "A"\nb: rect "B"\n```\n\n<!-- board-view\nlayout dagre 1 LR\nguides x 240 480 y 120\na @0,0\nb @300,0\n-->\n';
    assert.equal(writeBoardDoc(parseBoardDoc(g0), boardModel(parseBoardDoc(g0))), g0, 'opening writes nothing');
    assert.deepEqual(loadBoard(g0).model.guides, { x: [240, 480], y: [120] });
    const g1 = edit(g0, [{ op: 'guides', y: [120, 300.4] }]);
    assert.equal(g1, g0.replace('guides x 240 480 y 120', 'guides x 240 480 y 120 300'), 'one line changes; a side left out stays');
    assert.equal(edit(g0, [{ op: 'guides', x: [], y: [] }]), g0.replace('guides x 240 480 y 120\n', ''), 'no guides, no line');
    // a board without guides gets the line after its layout record; a board with only code gets a view section
    const plain = g0.replace('guides x 240 480 y 120\n', '');
    assert.equal(edit(plain, [{ op: 'guides', x: [40] }]), g0.replace('guides x 240 480 y 120', 'guides x 40'));
    const code = '# C\n\n```board\na: rect "A"\n```\n';
    assert.match(edit(code, [{ op: 'guides', y: [10] }]), /<!-- board-view\nguides y 10\n-->/);
    // inline geometry moves to a view section, as with drawings
    assert.match(edit('# I\n\n```board\na: rect "A" @10,10\n```\n', [{ op: 'guides', x: [5] }]), /```board\na: rect "A"\n```[\s\S]*<!-- board-view\nguides x 5\na @10,10\n-->/);
    // undo brings the bytes back; bad values are refused
    const d0 = parseBoardDoc(g0), r = applyOps(boardModel(d0), [{ op: 'guides', x: [1, 2] }]);
    assert.equal(writeBoardDoc(d0, applyOps(r.model, r.inverse).model), g0);
    assert.throws(() => applyOps(boardModel(d0), [{ op: 'guides', x: ['a'] }]), /guides x is a list of numbers/);
    // two guides lines read as one; normGuides sorts, rounds and drops repeats
    assert.deepEqual(loadBoard(g0.replace('a @0,0', 'guides x 10\na @0,0')).model.guides, { x: [10, 240, 480], y: [120] });
    assert.deepEqual(normGuides({ x: [3, 1.6, 1, 3], y: [] }), { x: [1, 2, 3], y: [] }); assert.equal(normGuides({ x: [], y: [] }), null);
    // a merge keeps a guide added on each side and drops one removed on one side
    const mine = edit(g0, [{ op: 'guides', x: [240, 480, 600] }]), theirs = edit(g0, [{ op: 'guides', y: [50] }]);
    const mg = mergeBoards(g0, mine, theirs);
    assert.deepEqual(loadBoard(mg.text).model.guides, { x: [240, 480, 600], y: [50] });
    // a shape may be named guides; a changed guides line keeps its comment; a new layout line goes before the guides
    const named = '# N\n\n```board\nguides: rect "G"\n```\n';
    const nw = edit(named, [{ op: 'guides', x: [30] }]); assert.deepEqual(loadBoard(nw).model.guides, { x: [30], y: [] }); assert.equal(loadBoard(nw).model.nodes[0].id, 'guides');
    assert.match(edit(g0.replace('guides x 240 480 y 120', 'guides x 240 480 y 120  // grid'), [{ op: 'guides', x: [1] }]), /\nguides x 1 y 120 {2}\/\/ grid\n/);
    assert.match(edit(code.replace('```\n', '```\n\n<!-- board-view\nguides x 5\n-->\n'), [{ op: 'layout', engine: 'grid' }]), /<!-- board-view\nlayout grid [^\n]*\nguides x 5\n/);
    // rulers: major ticks at least 60px apart, labelled in board units; snapping takes the nearest edge or centre
    const tk = rulerTicks({ x: 0, y: 0, k: 1 }, 'x', 300).filter((t) => t.major);
    assert.deepEqual(tk.map((t) => t.value), [0, 100, 200, 300]);
    assert.deepEqual(rulerTicks({ x: 50, y: 0, k: 0.5 }, 'x', 200).filter((t) => t.major).map((t) => [t.value, t.px]), [[0, 50], [200, 150]]);
    assert.deepEqual(snapToGuides({ x: 236, y: 0, w: 100, h: 40 }, { x: [240], y: [25] }, 6), { dx: 4, dy: 5, x: 240, y: 25 });
    assert.deepEqual(snapToGuides({ x: 100, y: 0, w: 100, h: 40 }, { x: [240] }, 6), { dx: 0, dy: 0, x: null, y: null });
    ok('board guides: one view line that opens unchanged, a guides op that rewrites only it (undo, inline boards, new sections), merged per coordinate; ruler ticks and snapping');
  }
  {
    // layers: a shape's `layer` data, a `layer name hidden locked` view line, the layer op, undo, merge, export
    const { withoutHiddenLayers, isLocked, layerNames, layerOf } = await import('../src/renderer/board-layers.js');
    const { renderBoardSvg } = await import('../src/renderer/board-render.js');
    const l0 = '# L\n\n```board\na: rect "A" {layer: drafts}\nb: rect "B"\nc: rect "C" {layer: drafts}\na -> b =e1\nb -> c\n```\n\n<!-- board-view\nlayout dagre 1 LR\nlayer drafts // notes\na @0,0\nb @200,0\nc @400,0\n-->\n';
    assert.equal(writeBoardDoc(parseBoardDoc(l0), boardModel(parseBoardDoc(l0))), l0, 'opening writes nothing');
    assert.deepEqual(loadBoard(l0).model.layers, { drafts: { hidden: false, locked: false } });
    assert.deepEqual(layerNames(loadBoard(l0).model), ['drafts']);
    // the op rewrites only its line, keeps the note, and undo brings the bytes back
    const l1 = edit(l0, [{ op: 'layer', name: 'drafts', hidden: true }]);
    assert.equal(l1, l0.replace('layer drafts // notes', 'layer drafts hidden // notes'));
    assert.equal(edit(l1, [{ op: 'layer', name: 'drafts', hidden: false }]), l0.replace('layer drafts // notes\n', ''), 'both flags off: no line');
    assert.equal(edit(l1, [{ op: 'layer', name: 'drafts', locked: true }]), l0.replace('layer drafts // notes', 'layer drafts hidden locked // notes'));
    const d0 = parseBoardDoc(l0), r0 = applyOps(boardModel(d0), [{ op: 'layer', name: 'drafts', locked: true }]);
    assert.equal(writeBoardDoc(d0, applyOps(r0.model, r0.inverse).model), l0);
    assert.deepEqual(r0.model.layers.drafts, { hidden: false, locked: true });
    // a layer new to the view goes after the layout record; a board with only code gets a view section; inline geometry moves to it
    const plain = l0.replace('layer drafts // notes\n', '');
    assert.equal(edit(plain, [{ op: 'layer', name: 'drafts', locked: true }]), l0.replace('layer drafts // notes', 'layer drafts locked'));
    assert.match(edit('# C\n\n```board\na: rect "A" {layer: x}\n```\n', [{ op: 'layer', name: 'x', hidden: true }]), /<!-- board-view\nlayer x hidden\n-->/);
    assert.match(edit('# I\n\n```board\na: rect "A" @10,10\n```\n', [{ op: 'layer', name: 'x', hidden: true }]), /```board\na: rect "A"\n```[\s\S]*<!-- board-view\nlayer x hidden\na @10,10\n-->/);
    // removing a layer takes its shapes off it (one undo step); names are checked
    const rm = loadBoard(edit(l0, [{ op: 'layer', name: 'drafts', remove: true }]));
    assert.deepEqual(rm.model.layers, {}); assert.ok(rm.model.nodes.every((n) => layerOf(n) == null));
    { const rr = applyOps(loadBoard(l0).model, [{ op: 'layer', name: 'drafts', remove: true }]); assert.equal(writeBoardDoc(parseBoardDoc(l0), applyOps(rr.model, rr.inverse).model), l0, 'undo puts the layer and its shapes back'); }
    assert.throws(() => applyOps(loadBoard(l0).model, [{ op: 'layer', name: '__proto__', hidden: true }]), /name is the layer/);
    assert.throws(() => applyOps(loadBoard(l0).model, [{ op: 'set_data', data: { layer: 'x' } }]), /name the shape/);
    { const m = loadBoard(l0).model; assert.equal(isLocked({ ...m, layers: { null: { locked: true } } }, m.nodes[1]), false, 'no layer is no layer called null'); }
    assert.throws(() => applyOps(loadBoard(l0).model, [{ op: 'layer', name: 'two words', hidden: true }]), /name is the layer/);
    assert.throws(() => applyOps(loadBoard(l0).model, [{ op: 'layer', name: 'x', hidden: 'yes' }]), /hidden is true or false/);
    // style rules (op rules, MCP set_rules): one view line each; a rule already there is kept byte for byte, a dropped one goes, undo restores
    { const r0 = '# R\n\n```board\na: rect "A" #hot {status: blocked}\nb: rect "B"\na -> b\n```\n\n<!-- board-view\nlayout dagre 1 LR\n#hot {fill: #fdd} // keep this note\na @0,0\nb @200,0\n-->\n';
      const two = [{ tag: 'hot', style: { fill: '#fdd' } }, { when: { key: 'status', op: '=', value: 'blocked' }, style: { stroke: '#d33' } }];
      const r1 = edit(r0, [{ op: 'rules', rules: two }]);
      assert.equal(r1, r0.replace('#hot {fill: #fdd} // keep this note\n', '#hot {fill: #fdd} // keep this note\nwhen status = blocked {stroke: #d33}\n'), 'a new rule is one new line after the others');
      assert.deepEqual(loadBoard(r1).model.rules.map((x) => x.match), ['#hot', 'when']);
      assert.equal(edit(r1, [{ op: 'rules', rules: two.slice(0, 1) }]), r0, 'dropping the rule restores the file');
      assert.equal(edit(r0, [{ op: 'rules', rules: [{ tag: 'hot', style: { fill: '#fdd' } }] }]), r0, 'the same rules change nothing');
      assert.ok(!edit(r0, [{ op: 'rules', rules: [] }]).includes('#hot {fill'), 'an empty list removes them');
      assert.equal(edit(r0, [{ op: 'rules', rules: [{ when: { key: 'owner', op: '=', value: 'Ada Lovelace' }, style: { fill: '#eee' } }] }]).match(/when owner = "Ada Lovelace" \{fill: #eee\}/)?.length, 1, 'a value with a space is quoted and read back');
      const d = parseBoardDoc(r0), rr = applyOps(boardModel(d), [{ op: 'rules', rules: two }]);
      assert.equal(writeBoardDoc(d, applyOps(rr.model, rr.inverse).model), r0, 'undo');
      assert.match(edit('# N\n\n```board\na: rect "A" #hot\n```\n', [{ op: 'rules', rules: two.slice(0, 1) }]), /<!-- board-view\n#hot \{fill: #fdd\}\n-->/, 'a board with only code gets a view section');
      assert.throws(() => applyOps(loadBoard(r0).model, [{ op: 'rules', rules: [{ tag: 'x y', style: { fill: 'red' } }] }]), /tag is a tag name/);
    }
    assert.throws(() => applyOps(loadBoard(l0).model, [{ op: 'set_data', id: 'b', data: { layer: 'two words' } }]), /layer name may use/);
    assert.equal(loadBoard(edit(l0, [{ op: 'set_data', ids: ['a', 'b'], data: { layer: 'x' } }])).model.nodes.filter((n) => layerOf(n) === 'x').length, 2, 'set_data takes ids');
    // a locked layer locks its shapes like `locked` does; force overrides; a locked shape is still unlocked by its own flag only
    const lk = loadBoard(l1.replace('hidden', 'locked')).model;
    assert.equal(isLocked(lk, lk.nodes[0]), true); assert.equal(isLocked(lk, lk.nodes[1]), false);
    assert.throws(() => applyOps(lk, [{ op: 'move', id: 'a', x: 5, y: 5 }]), /a is locked/);
    assert.throws(() => applyOps(lk, [{ op: 'remove', id: 'c' }]), /c is locked/);
    assert.equal(applyOps(lk, [{ op: 'move', id: 'a', x: 5, y: 5 }], { force: true }).model.nodes[0].x, 5);
    applyOps(lk, [{ op: 'move', id: 'b', x: 5, y: 5 }]);
    // a hidden layer is not drawn or exported: its shapes, what is in them and the connectors on them; nothing is deleted
    const hm = loadBoard(l1).model, shown = withoutHiddenLayers(hm);
    assert.deepEqual(shown.nodes.map((n) => n.id), ['b']); assert.equal(shown.edges.length, 0); assert.equal(hm.nodes.length, 3);
    { const m0 = loadBoard(l0).model; assert.equal(withoutHiddenLayers(m0), m0, 'nothing hidden: the same model'); }
    const nest = loadBoard('# N\n\n```board\ng: group "G" {layer: x}\nk: rect "K" in g\n```\n<!-- board-view\nlayer x hidden\n-->\n').model;
    assert.equal(withoutHiddenLayers(nest).nodes.length, 0, 'a container on a hidden layer takes its children with it');
    const svg = renderBoardSvg(hm), svg0 = renderBoardSvg(loadBoard(l0).model);
    assert.ok(!svg.includes('>A<') && svg.includes('>B<') && svg0.includes('>A<'), 'the SVG export leaves a hidden layer out');
    // a merge keeps a layer changed on one side only, and the file's state when both changed it
    const mine = edit(l0, [{ op: 'layer', name: 'drafts', hidden: true }]), theirs = edit(l0, [{ op: 'move', id: 'b', x: 210, y: 0 }]);
    assert.match(mergeBoards(l0, mine, theirs).text, /layer drafts hidden/);
    { const mc = mergeBoards(l0, mine, edit(l0, [{ op: 'layer', name: 'drafts', locked: true }])); assert.match(mc.text, /layer drafts locked\b(?! hidden)/); assert.equal(mc.conflicts.length, 1, 'a clash is reported'); }
    ok('board layers: membership in data, hidden and locked in a view line (opens unchanged, rewritten alone, undone, merged), locked layers refuse moves, hidden layers are not drawn or exported');
  }
  // third review round: writer, merge, cycles, style whitelist, Mermaid, SVG source
  {
    const { boardIssues, describeBoard } = await import('../src/renderer/board-lint.js');
    const { cleanStyle } = await import('../src/renderer/board-render.js');
    const { mergeOpsFromMermaid, importFromBoard } = await import('../src/renderer/board-mermaid.js');
    // a shape named only by a connector, then declared, gets its own line
    const prom = edit('```board\na -> b\n```\n', [{ op: 'add', id: 'b', kind: 'diamond', label: 'B' }]);
    assert.ok(prom.includes('b: diamond "B"'), prom); assert.ok(!loadBoard(prom).model.nodes.find((x) => x.id === 'b').implicit);
    // a view section without its closing --> loses a removed shape's line once, with no copy of the tail
    const trunc = '```board\na: rect\nb: rect\n```\n\n<!-- board-view\na @10,20\nb @30,40\n';
    const tr = edit(trunc, [{ op: 'remove', ids: ['b'] }]);
    assert.equal(tr.split('a @10,20').length, 2, tr); assert.ok(!tr.includes('b @'), tr);
    assert.equal(edit(trunc, []), trunc);
    // a view comment opened and closed on one line
    const one = '```board\na: rect\n```\n\n<!-- board-view --> after\n';
    assert.equal(edit(one, []), one);
    const om = edit(one, [{ op: 'move', id: 'a', x: 5, y: 6 }]);
    assert.ok(om.includes('a @5,6') && om.includes('after'), om); assert.equal(loadBoard(om).model.nodes[0].x, 5);
    // merge: local comments and unreadable lines are not dropped; a connector deleted here but edited there is a conflict
    const mb = '```board\na: rect "A"\nb: rect\na -> b "x"\n```\n';
    const ex = mergeBoards(mb, mb.replace('b: rect\n', 'b: rect // mine\n'), mb.replace('"A"', '"Theirs"'));
    assert.equal(ex.text, null); assert.equal(ex.extras, true);
    assert.equal(mergeBoards(mb, mb.replace('b: rect\n', 'b: rect\n???\n'), mb.replace('"A"', '"Theirs"')).extras, true);
    const dc = mergeBoards(mb, mb.replace('a -> b "x"\n', ''), mb.replace('"x"', '"y"'));
    assert.ok(dc.conflicts.some((c) => c.field === 'deleted-locally'), JSON.stringify(dc.conflicts));
    // containers in a cycle: refused by ops, reported by lint, laid out without hanging, still listed
    const cyc = '```board\ng1: group in g2\ng2: group in g1\nx: rect in g1\n```\n';
    const cm = loadBoard('```board\ng1: group\ng2: group in g1\n```\n');
    assert.throws(() => applyOps(cm.model, [{ op: 'set_parent', id: 'g1', parent: 'g2' }]), /cycle|inside|contain/i);
    const cy = loadBoard(cyc);
    assert.ok(boardIssues(cy.doc, cy.model).some((i) => i.code === 'parent-cycle'));
    const d = describeBoard(cy.model); for (const id of ['g1:', 'g2:', 'x:']) assert.ok(d.includes(id), d);
    // style values outside the whitelist never reach the SVG
    assert.deepEqual(cleanStyle({ fill: '#fff" onload="x', bold: false, line: 'wavy', width: '2' }), { width: '2' });
    const inj = loadBoard('```board\na: rect\n```\n'); inj.model.nodes[0].style = { fill: 'red"/><script>', stroke: '#123456' };
    const svgI = renderBoardSvg(inj.model); assert.ok(!svgI.includes('<script>') && svgI.includes('#123456'));
    // a shape in a group inside a placed container is laid out inside it, and the container grows
    const nest = loadBoard('```board\nbox: frame @0,0\ng: group in box\nk1: rect in g\nk2: rect in g\nk1 -> k2\n```\n').model;
    autoLayout(nest); const nb = (id) => nest.nodes.find((x) => x.id === id);
    for (const id of ['k1', 'k2']) assert.ok(nb(id).x >= nb('box').x && nb(id).y >= nb('box').y && nb(id).x + nb(id).w <= nb('box').x + nb('box').w && nb(id).y + nb(id).h <= nb('box').y + nb('box').h, id);
    // Mermaid: bare ::: reported, a failed statement leaves no half shapes, a-b and a_b stay apart, --o keeps its circle end
    const bare = parseMermaid('flowchart LR\n  a[A]:::\n  b --> c\n');
    assert.ok(bare.report.length >= 1, JSON.stringify(bare.report));
    const bad = parseMermaid('flowchart LR\n  p[P] --> q[Q --> \n  z --> y\n');
    assert.ok(!bad.nodes.some((x) => x.id === 'q'), JSON.stringify(bad.nodes));
    const ids2 = boardToMermaid(loadBoard('```board\na-b: rect\na_b: rect\na-b -> a_b\n```\n').model).text;
    const used = [...ids2.matchAll(/^\s+([\w]+)\[/gm)].map((x) => x[1]); assert.equal(new Set(used).size, 2, ids2); assert.ok(used.includes('a_b'), ids2);
    const circ = loadBoard('```board\n```\n');
    const co = applyOps(circ.model, mergeOpsFromMermaid(circ.model, parseMermaid('flowchart LR\n  a --o b\n'))).model;
    assert.equal(co.edges[0].end, 'circle', JSON.stringify(co.edges[0]));
    // the board source survives a literal </folio:board> in a label
    const lit = loadBoard('```board\na: rect "x </folio:board> y"\n```\n');
    assert.equal(sourceFromSvg(renderBoardSvg(lit.model, { source: lit.doc.text })), lit.doc.text);
    // remove and move need ids; a shape without a position cannot be nudged
    assert.throws(() => applyOps(sm.model, [{ op: 'remove' }]), /id/);
    assert.throws(() => applyOps(loadBoard('```board\na: rect\n```\n').model, [{ op: 'move', id: 'a', dx: 5 }]), /no position yet/);
    // a plain line has no direction for reachability
    const rl = loadBoard('# R\n\n```board\ns: initial\nm: rect\nz: rect\ns -> m "go"\nz -- m "x"\n```\n');
    assert.ok(!boardIssues(rl.doc, rl.model).some((i) => i.code === 'unreachable'));
    // importing a board keeps placed positions
    const ib = importFromBoard(loadBoard('```board\na: rect @100,200\nb: rect\na -> b\n```\n').model);
    assert.equal(ib.nodes.find((x) => x.id === 'a').x, 100); assert.equal(ib.nodes.find((x) => x.id === 'b').x, undefined);
    ok('board-md v1: declared implicit shapes, truncated and one-line view sections, merge extras and deletions, container cycles, style whitelist, nested layout, Mermaid edge cases, SVG source with a literal end tag');
  }
  // #11 waypoints and reconnecting: through update_connector, written to the view, read back the same
  {
    const { edgeAnchors, waypointIndex } = await import('../src/renderer/board-core.js');
    const src = '```board\na: rect @0,0\nb: rect @300,0\nc: rect @300,200\na -> b "go"\n```\n';
    const bent = edit(src, [{ op: 'update_connector', from: 'a', to: 'b', via: [[150, -80], [250, -80]] }]);
    assert.ok(bent.includes('a: rect\nb: rect\nc: rect\na -> b "go" =e1\n```'), bent); // an inline board moves its layout to the view
    assert.match(bent, /<!-- board-view\n(?:.*\n)*.* via 150,-80 250,-80\n(?:.*\n)*-->/, bent);
    const rb = loadBoard(bent).model; assert.deepEqual(rb.edges[0].via, [[150, -80], [250, -80]]);
    assert.equal(writeBoardDoc(parseBoardDoc(bent), rb), bent, 'unchanged board writes the same bytes');
    const anc = edgeAnchors(rb.nodes[0], rb.nodes[1], rb.edges[0]);
    assert.equal(anc.length, 4); assert.deepEqual(anc.slice(1, 3), [[150, -80], [250, -80]]);
    assert.equal(waypointIndex(anc, [200, -70]), 1, 'a point near the middle segment goes between the two waypoints');
    const cleared = edit(bent, [{ op: 'update_connector', from: 'a', to: 'b', via: null }]);
    assert.ok(!cleared.includes('via'), cleared); assert.equal(loadBoard(cleared).model.edges[0].via ?? null, null);
    const moved = edit(src, [{ op: 'update_connector', from: 'a', to: 'b', new_to: 'c' }]);
    assert.ok(moved.includes('a -> c "go"') && !moved.includes('a -> b'), moved);
    assert.throws(() => edit(src, [{ op: 'update_connector', from: 'a', to: 'b', new_to: 'zz' }]), /No shape "zz"/);
    ok('board-md v1: waypoints and reconnected ends go through update_connector and round-trip through the view');
  // #12 sequence diagrams: ->> and -->> round-trip; messages between lifelines run top to bottom with activation bars
  {
    const { applySequence, SEQ, edgePath } = await import('../src/renderer/board-core.js');
    const { boardIssues } = await import('../src/renderer/board-lint.js');
    const src = '# Login\n\n```board\nu: lifeline "User"\napi: lifeline "API"\ndb: lifeline "DB"\nu ->> api "login"\napi ->> db "find user"\ndb -->> api "row"\napi ->> api "check"\napi -->> u "token"\nu ->> api "login"\n```\n';
    const L = loadBoard(src);
    assert.deepEqual(L.model.edges.map((e) => e.op), ['->>', '->>', '-->>', '->>', '-->>', '->>']);
    assert.equal(writeBoardDoc(L.doc, L.model), src, 'unchanged board writes the same bytes');
    const relabeled = edit(src, [{ op: 'update_connector', from: 'db', to: 'api', label: 'user row' }]);
    assert.ok(relabeled.includes('db -->> api "user row"') && relabeled.includes('u ->> api "login"\napi ->> db'), relabeled);
    assert.ok(edit(src, [{ op: 'connect', from: 'u', to: 'db', arrow: '->>' }]).includes('u ->> db'));
    // drawn: lifelines in a row (in message order), messages in code order, each one step lower
    const m = { ...L.model, nodes: L.model.nodes.map((n) => ({ ...n })), edges: L.model.edges.map((e) => ({ ...e })) };
    autoLayout(m);
    const [u, api, db] = ['u', 'api', 'db'].map((id) => m.nodes.find((n) => n.id === id));
    assert.ok(u.y === api.y && api.y === db.y && u.x < api.x && api.x < db.x, JSON.stringify([u, api, db].map((n) => [n.x, n.y])));
    const bars = applySequence(m);
    const ys = m.edges.map((e) => e.seq.y);
    for (let i = 1; i < ys.length; i++) assert.ok(ys[i] > ys[i - 1], `message ${i} is below message ${i - 1}`);
    assert.equal(ys[0], u.y + SEQ.head + SEQ.first);
    // api is active from the first login to its token; db from find user to row; the last login opens a bar to the end
    const apiBars = bars.filter((b) => b.id === 'api').map((b) => [b.y, b.y + b.h]);
    assert.ok(apiBars.some(([a, b]) => a === ys[0] && b === ys[4]), JSON.stringify(apiBars));
    assert.ok(bars.some((b) => b.id === 'db' && b.y === ys[1] && b.y + b.h === ys[2]));
    assert.ok(m.nodes.every((n) => n.y + n.h > ys.at(-1)), 'lifelines grow to hold every message');
    const p = edgePath(u, api, { ...m.edges[0], style: {} }); assert.match(p.d, /^M[\d.]+,[\d.]+ H[\d.]+$/, p.d);
    assert.ok(!boardIssues(L.doc, L.model).some((i) => i.code === 'duplicate-connector'), 'a message sent twice is not a duplicate');
    const svg = renderBoardSvg(L.model); assert.ok(svg.includes('login') && (svg.match(/class="b-shape" x=/g) || []).length >= 3, 'activation bars in the export');
    ok('board-md v1: sequence messages (->>, -->>) round-trip; lifelines in a row, messages top to bottom, activation bars, lifelines grow');
  }
  // autoshape: a closed rough pen stroke becomes the best-fitting shape; one undo step; open strokes are refused
  {
    const ring = (n, f) => Array.from({ length: n }, (_, i) => f((i / n) * 2 * Math.PI));
    const jig = (p, i) => [p[0] + ((i * 7) % 5) - 2, p[1] + ((i * 11) % 5) - 2];
    const circle = ring(40, (a) => [100 + 50 * Math.cos(a), 100 + 30 * Math.sin(a)]).map(jig);
    assert.equal(fitShape([...circle, circle[0]]).kind, 'ellipse');
    assert.equal(fitShape([[0, 0], [60, 2], [118, -1], [120, 40], [121, 80], [60, 82], [0, 79], [1, 40], [0, 3]]).kind, 'rect');
    assert.equal(fitShape([[50, 0], [100, 40], [50, 80], [0, 40], [50, 1]]).kind, 'diamond');
    assert.equal(fitShape([[50, 0], [100, 80], [0, 80], [50, 2]]).kind, 'triangle');
    assert.equal(fitShape(ring(30, (a) => [100 + 50 * Math.cos(a), 100 + 50 * Math.sin(a)]).slice(0, 24)), null, 'a C-shaped arc is open');
    assert.equal(fitShape([[0, 0], [50, 10], [100, 40], [150, 90]]), null, 'an open stroke is not a shape');
    const base = '```board\na: rect "A"\n```\n\n<!-- board-view\na @0,0\n-->\n';
    const drawn = edit(base, [{ op: 'draw', kind: 'pen', id: 'p', x: 200, y: 50, src: 'M0,0 l60,2 58,-3 2,40 1,40 -61,2 -60,-3 1,-40 -1,-38', style: { stroke: '#333', width: 3 } }]);
    const D = loadBoard(drawn), r = applyOps(D.model, [{ op: 'autoshape', id: 'p', as: 'box' }]);
    assert.ok(!r.model.drawings.some((d) => d.id === 'p'));
    const box = r.model.nodes.find((n) => n.id === 'box');
    assert.deepEqual([box.shape, box.x, box.y, box.style.stroke, box.style.width], ['rect', 200, 49, '#333', '3']);
    const out = writeBoardDoc(D.doc, r.model), O = loadBoard(out);
    assert.equal(writeBoardDoc(O.doc, O.model), out, 'round-trips');
    assert.equal(writeBoardDoc(D.doc, applyOps(r.model, r.inverse).model), drawn, 'one undo gives the stroke back');
    assert.throws(() => applyOps(D.model, [{ op: 'autoshape', id: 'nope' }]), /No pen stroke/);
    const k = applyOps(D.model, [{ op: 'autoshape', id: 'p', kind: 'ellipse' }]).model.nodes.find((n) => n.id === 'ellipse'); assert.equal(k.shape, 'ellipse', 'kind forces the shape');
    assert.throws(() => applyOps(D.model, [{ op: 'autoshape', id: 'p', as: 'a' }]), /cannot be used/);
    const wd = applyOps(D.model, [{ op: 'draw', kind: 'pen', id: 'w', x: 0, y: 0, src: 'M0,0 l60,0 0,40 -60,0 0,-40', style: { width: 4 } }, { op: 'draw', kind: 'pen', id: 'two', x: 0, y: 0, src: 'M0,0 L100,0 M100,100 L0,100 M0,0' }]).model;
    assert.equal(applyOps(wd, [{ op: 'autoshape', id: 'w' }]).model.nodes.find((n) => n.id === 'rect').style.width, '4', 'width alone is kept');
    assert.throws(() => applyOps(applyOps(D.model, [{ op: 'draw', kind: 'pen', id: 'big', x: 0, y: 0, src: 'M0,0 l10000,0 0,100 -10000,0 0,-100' }]).model, [{ op: 'autoshape', id: 'big' }]), /bigger than a shape/);
    assert.throws(() => applyOps(wd, [{ op: 'autoshape', id: 'two' }]), /not a closed shape/);
    assert.ok(applyOps(applyOps(D.model, [{ op: 'update_drawing', id: 'p', locked: true }]).model, [{ op: 'autoshape', id: 'p' }], { force: true }).model.nodes.some((n) => n.id === 'rect'), 'force converts a locked stroke');
    assert.throws(() => applyOps(applyOps(D.model, [{ op: 'update_drawing', id: 'p', locked: true }]).model, [{ op: 'autoshape', id: 'p' }]), /locked/);
    ok('autoshape: a closed rough stroke becomes the best-fitting rect, ellipse, diamond or triangle; open and locked strokes are refused; one undo');
  }
  // a highlighter stroke is a pen stroke with a wide, see-through look: nothing new in the format
  {
    const base = '```board\na: rect "A"\n```\n\n<!-- board-view\na @0,0\n-->\n';
    const hl = edit(base, [{ op: 'draw', kind: 'pen', id: 'hl', x: 5, y: 8, src: 'M0,0 l40,0', style: { stroke: '#9a9a9a', width: 14, opacity: 0.45 } }]);
    assert.ok(hl.includes('pen hl @5,8 "M0,0 l40,0" {stroke: #9a9a9a; width: 14; opacity: 0.45}'), hl);
    const H = loadBoard(hl); assert.equal(writeBoardDoc(H.doc, H.model), hl);
    assert.ok(renderBoardSvg(H.model).includes('opacity:0.45'), 'the export draws it see-through');
    assert.equal(edit(hl, [{ op: 'erase', id: 'hl' }]), base, 'erasing it gives the file back');
    const two = edit(hl, [{ op: 'draw', kind: 'pen', id: 'p2', x: 0, y: 0, src: 'M0 0 L10 10' }]), T2 = loadBoard(two), er = applyOps(T2.model, [{ op: 'erase', ids: ['hl', 'p2'] }]);
    assert.equal(writeBoardDoc(T2.doc, applyOps(er.model, er.inverse).model), two, 'one erase of several strokes is one undo');
    const { penPaths } = await import('../src/renderer/board-core.js');
    assert.deepEqual(penPaths('M0 0 L10 0 M100,0 l5,0'), [[[0, 0], [10, 0]], [[100, 0], [105, 0]]], 'spaces or commas, and a move starts a new subpath');
    assert.deepEqual(penPaths('M0,0 L3-4 l-.5.5'), [[[0, 0], [3, -4], [2.5, -3.5]]], 'a sign or a leading dot separates coordinates');
    ok('board-md v1: a highlighter stroke (pen with stroke, width and opacity) round-trips and erases');
    { // #517: draw tools (pure parts): lasso, area eraser, scaling, arrows
      const K = await import('../src/renderer/board-ink.js'), AS = await import('../src/renderer/board-autoshape.js');
      const line = { id: 'l', kind: 'pen', x: 0, y: 0, src: 'M0,0 l100,0', style: {}, locked: false }, far = { id: 'f', kind: 'pen', x: 500, y: 500, src: 'M0,0 l10,0', style: {}, locked: false }, lk = { ...line, id: 'k', locked: true };
      assert.deepEqual(K.lassoIds([line, far, lk], [[-10, -10], [120, -10], [120, 10], [-10, 10]]), ['l'], 'the lasso takes the unlocked strokes inside it');
      const cut = K.eraseArea(line, [[50, -10], [50, 10]], 6);
      assert.equal(cut.length, 2, 'a trail across a stroke leaves two pieces'); assert.ok(cut[0].x === 0 && cut[1].x > 50);
      assert.equal(K.eraseArea(line, [[50, 100], [50, 120]], 6), null, 'a trail that misses it changes nothing');
      assert.deepEqual(K.eraseArea(line, [[-5, 0], [105, 0]], 6), [], 'a trail along the whole stroke leaves nothing');
      assert.equal(K.eraseArea({ ...line, src: 'M0,0 l100,0 M200,0 l2,0' }, [[50, -10], [50, 10]], 6).length, 3, 'an untouched short part is kept');
      assert.equal(K.scaleSrc('M0,0 l80.8.8', 1.25), 'M0,0 l101 1', 'numbers stay apart');
      assert.equal(K.scaleSrc('M0,0 c10,0 20,5.5 30,10 s-4,2 5,5', 2), 'M0,0 c20,0 40,11 60,20 s-8,4 10,10');
      assert.equal(AS.fitArrow([[0, 0], [100, 2], [200, 0]]).kind, 'line');
      const arrow = AS.fitArrow([[0, 0], [60, 2], [120, 0], [102, -12], [120, 0], [102, 12]]);
      assert.equal(arrow.kind, 'arrow'); assert.deepEqual(arrow.to, [120, 0]);
      const ap = AS.arrowPath(arrow); assert.match(ap.src, /^M0,0 l120,0 M[-\d]+,[-\d]+ L120,0 L[-\d]+,[-\d]+$/, ap.src);
      assert.equal(AS.fitArrow([[0, 0], [50, 50], [0, 100], [50, 150]]), null, 'a zigzag is not an arrow');
      const m = applyOps(boardModel(parseBoardDoc('```board\na: rect\n```\n')), [{ op: 'draw', kind: 'pen', ...ap }]).model;
      assert.ok(writeBoardDoc(parseBoardDoc('```board\na: rect\n```\n'), m).includes(`"${ap.src}"`), 'an arrow is an ordinary pen stroke of two parts');
      ok('board draw tools: lasso, area eraser, scaling and arrow recognition work on ordinary pen strokes (no new syntax)');
    }
    { // #530: the canvas pen writes a simplified curve (c, then s), readable ids; old `l` strokes open unchanged
      const { penCurveFromTrace, penPoints, drawingBox } = await import('../src/renderer/board-core.js');
      const trace = Array.from({ length: 300 }, (_, i) => { const a = i / 299 * Math.PI * 1.5; return [100 + 120 * Math.cos(a) + (i % 2) * 0.3, 200 + 120 * Math.sin(a)]; }); // a long jittery arc
      const cur = penCurveFromTrace(trace);
      assert.match(cur.src, /^M0,0 c[-\d,]+ [-\d,]+ s[-\d, ]+$/, cur.src);
      assert.ok(cur.src.length < 400, `a long stroke is short: ${cur.src.length} bytes`);
      const pts = penPoints(cur.src); assert.ok(pts.length > 100, 'the curve is read as sampled points, so its box follows it');
      assert.ok(drawingBox({ kind: 'pen', x: 0, y: 0, src: 'M0,0 C0,1000 100,1000 100,0', style: {} }).h > 700, 'the box covers the bulge');
      assert.ok(penCurveFromTrace([[0, 0], [30, 0], [30, 30], [0, 30], [0, 0]]).src.length > 12, 'a loop closing on its start is kept');
      assert.ok(penPoints(penCurveFromTrace([[0, 0], [20, 0], [10, 0]]).src).some((p) => p[0] >= 19.9), 'a reversal past an end is kept');
      { const sq = [[0, 0]]; for (let k = 0; k < 750; k++) sq.push([1000, 0], [1000, 1000], [0, 1000], [0, 0]); assert.ok(penCurveFromTrace(sq).src.length <= 19000, 'even a hostile stroke fits'); }
      assert.ok(penCurveFromTrace(Array.from({ length: 3000 }, (_, i) => [i, 10 * (i % 2)])).src.length <= 19000, 'a very long stroke still fits');
      assert.deepEqual(penCurveFromTrace([[5, 5], [9, 5]]), { x: 5, y: 5, src: 'M0,0 l4,0' }, 'a short trace stays a line');
      const rel = penPoints('M0,0 c1,1 2,2 10,0 s5,5 10,10'), abs = penPoints('M0,0 C1,1 2,2 10,0 S15,5 20,10');
      assert.deepEqual(rel, abs, 'relative and absolute curves read alike'); assert.deepEqual(rel.at(-1), [20, 10]); assert.deepEqual(rel[8], [10, 0]);
      const d = edit(base, [{ op: 'draw', kind: 'pen', x: cur.x, y: cur.y, src: cur.src }, { op: 'draw', kind: 'pen', x: 0, y: 0, src: 'M0,0 l4,4' }]);
      assert.ok(d.includes(`pen stroke-1 @${cur.x},${cur.y} "${cur.src}"`) && d.includes('pen stroke-2 @0,0'), 'readable unique ids');
      const D = loadBoard(d); assert.equal(writeBoardDoc(D.doc, D.model), d, 'a curved stroke round-trips');
      assert.ok(renderBoardSvg(D.model).includes(`d="${cur.src}"`), 'drawn as the same curve');
      assert.ok(drawingBox(D.model.drawings[0]).w > 100);
      const old = edit(base, [{ op: 'draw', kind: 'pen', id: 'pen', x: 1, y: 2, src: 'M0,0 l51,51 51,-38' }]), O = loadBoard(old);
      assert.equal(writeBoardDoc(O.doc, O.model), old, 'an old polyline opens and is written back unchanged');
    }
  }
  // #109 sequence fragments, activations and autonumber: lines between the messages, byte for byte; ops; Mermaid in and out
  {
    const { applySequence, seqSvg } = await import('../src/renderer/board-core.js');
    const { structureOf } = await import('../src/renderer/board-sequence.js');
    const { boardIssues } = await import('../src/renderer/board-lint.js');
    const src = '# S\n\n```board\nu: lifeline "User"\napi: lifeline "API"\ndb: lifeline "DB"\nautonumber\nu ->> api "login"\nactivate api\nloop "retry"   // comment\n  api ->> db "find"\n  alt "found"\n    db -->> api "row"\n  else "missing"\n    db -->> api "none"\n  end\nend\ndeactivate api\napi -->> u "token"\n```\n';
    const L = loadBoard(src);
    assert.equal(writeBoardDoc(L.doc, L.model), src, 'fragments, activate and autonumber write the same bytes');
    assert.equal(L.model.errors.length, 0, JSON.stringify(L.model.errors));
    const st = structureOf(L.model);
    assert.deepEqual(st.autonumber, { start: 1, from: 1 });
    assert.deepEqual(st.fragments.map((f) => [f.kind, f.label, f.from, f.to, f.depth]), [['loop', 'retry', 2, 4, 0], ['alt', 'found', 3, 4, 1]]);
    assert.deepEqual(st.fragments[1].branches.map((b) => [b.word, b.label, b.at]), [['else', 'missing', 4]]);
    assert.deepEqual(st.activations.map((a) => [a.id, a.from, a.to]), [['api', 1, 4]]);
    // a message added later goes after the fragments, not into them; relabelling keeps every directive line
    const more = edit(src, [{ op: 'connect', from: 'u', to: 'db', arrow: '->>', label: 'extra' }]);
    assert.ok(more.includes('end\ndeactivate api\napi -->> u "token"\nu ->> db "extra"\n```'), more);
    assert.ok(edit(src, [{ op: 'update_connector', from: 'api', to: 'db', label: 'look up' }]).includes('loop "retry"   // comment\n  api ->> db "look up"'));
    // drawn: the frames sit around their messages, nested one inside the other, numbers on every message
    const m = { ...L.model, nodes: L.model.nodes.map((n) => ({ ...n })), edges: L.model.edges.map((e) => ({ ...e })) };
    autoLayout(m); const bars = applySequence(m);
    assert.equal(m.seq.frames.length, 2); assert.equal(m.seq.marks.length, 5);
    const [outer, inner] = m.seq.frames, ys = m.edges.map((e) => e.seq.y);
    assert.ok(outer.y < ys[1] && outer.y + outer.h > ys[3] && inner.y > outer.y && inner.y + inner.h < outer.y + outer.h, JSON.stringify([outer, inner, ys]));
    assert.ok(inner.branches[0].y > ys[2] && inner.branches[0].y < ys[3], 'the else divider sits between its operands');
    assert.deepEqual(m.edges.map((e) => e.seq.n), [1, 2, 3, 4, 5]);
    assert.deepEqual(bars.filter((b) => b.id === 'api').map((b) => [b.y, b.y + b.h]), [[ys[0], ys[3]]], 'explicit activate and deactivate draw one bar, not one per call');
    const svg = seqSvg(m); assert.ok(svg.under.includes('>loop<') && svg.under.includes('[missing]') && svg.over.includes('>5<'));
    assert.ok(renderBoardSvg(L.model).includes('[retry]'), 'the export draws the frames');
    // lint: an end with nothing open, and a fragment never closed, are reported with their lines
    const bad = loadBoard('```board\na: lifeline\nb: lifeline\nopt "x"\na ->> b\nend\nend\nloop\nelse\n```\n').model;
    assert.deepEqual(bad.errors.map((e) => e.msg), ['end closes nothing', 'else does not belong in a loop', 'loop is not closed'].sort((x, y) => bad.errors.findIndex((e) => e.msg === x) - bad.errors.findIndex((e) => e.msg === y)));
    // the op: replace the structure by message numbers, exact undo, and a refusal of overlapping fragments
    const plain = '```board\nu: lifeline\na: lifeline\nu ->> a "one"\na ->> a "two"\na -->> u "three"\n```\n';
    const out = edit(plain, [{ op: 'sequence', autonumber: 5, fragments: [{ kind: 'par', label: 'both', from: 1, to: 3, branches: [{ label: 'other', at: 3 }] }, { kind: 'opt', from: 2, to: 2 }], activations: [{ id: 'a', from: 1, to: 3 }] }]);
    assert.equal(out, '```board\nu: lifeline\na: lifeline\nautonumber 5\npar "both"\nu ->> a "one"\nactivate a\nopt\na ->> a "two"\nend\nand "other"\na -->> u "three"\ndeactivate a\nend\n```\n', out);
    const doc0 = parseBoardDoc(plain), r = applyOps(boardModel(doc0), [{ op: 'sequence', autonumber: true, fragments: [{ kind: 'loop', from: 1, to: 2 }] }]);
    assert.equal(writeBoardDoc(doc0, applyOps(r.model, r.inverse).model), plain, 'undo gives the exact bytes back');
    assert.equal(edit(out, [{ op: 'sequence', autonumber: false, fragments: [], activations: [] }]), plain, 'clearing removes the lines');
    assert.throws(() => edit(plain, [{ op: 'sequence', fragments: [{ kind: 'loop', from: 1, to: 2 }, { kind: 'opt', from: 2, to: 3 }] }]), /nest but not overlap/);
    assert.throws(() => edit(plain, [{ op: 'sequence', fragments: [{ kind: 'loop', from: 1, to: 9 }] }]), /message number from 0 to 3/);
    assert.throws(() => edit(plain, [{ op: 'sequence', fragments: [{ kind: 'opt', from: 1, to: 2, branches: [{ at: 2 }] }] }]), /one part/);
    assert.deepEqual(edit(out, [{ op: 'disconnect', from: 'a', to: 'a' }]).split('\n').filter((l) => /^(par|opt|end|and)/.test(l)), ['par "both"', 'opt', 'end', 'and "other"', 'end'], 'removing a message keeps the lines');
    assert.ok(!boardIssues(loadBoard(out).doc, loadBoard(out).model).some((i) => /not closed/.test(i.message || '')));
    // Mermaid in: fragments, activations (+ and -), autonumber; out: the same text again
    const mm = 'sequenceDiagram\n  autonumber\n  participant A\n  participant B\n  A->>+B: hi\n  loop every minute\n    B->>B: tick\n  end\n  alt ok\n    B-->>-A: yes\n  else no\n    B-->>A: no\n  end\n';
    const imp = boardFromMermaid(mm, { title: 'M' }), back = loadBoard(imp.text);
    assert.equal(writeBoardDoc(back.doc, back.model), imp.text);
    assert.ok(/autonumber\nA ->> B "hi"\nactivate B\nloop "every minute"\nB ->> B "tick"\nend\nalt "ok"\nB -->> A "yes"\ndeactivate B\nelse "no"\nB -->> A "no"\nend\n/.test(imp.text), imp.text);
    assert.ok(!imp.report.some((r) => /loop|alt|activate|autonumber/.test(r.text)), JSON.stringify(imp.report));
    const exp = boardToMermaid(back.model).text;
    assert.ok(/^sequenceDiagram\n  title M\n  participant A\n  participant B\n  autonumber\n  A->>B: hi\n  activate B\n  loop every minute\n    B->>B: tick\n  end\n  alt ok\n    B-->>A: yes\n    deactivate B\n  else no\n    B-->>A: no\n  end\n$/.test(exp), exp);
    assert.equal(boardFromMermaid(exp).text.replace(/^[\s\S]*?```board/, ''), imp.text.replace(/^[\s\S]*?```board/, ''), 'export then import gives the same board');
    // review: break and critical/option, an empty fragment, a branch after the last message, edits keep comments, undo of a removed message
    const crit = '```board\nu: lifeline\ns: lifeline\ncritical "connect"\nu ->> s "open"\noption "timeout"\ns -->> u "late"\nend\nbreak "stop"\nu ->> s "x"\nend\nopt "none yet"\nend\n```\n';
    const C = loadBoard(crit); assert.equal(writeBoardDoc(C.doc, C.model), crit); assert.equal(C.model.errors.length, 0);
    const cs = structureOf(C.model);
    assert.deepEqual(cs.fragments.map((f) => [f.kind, f.from, f.to]), [['critical', 1, 2], ['break', 3, 3], ['opt', 4, 3]]);
    assert.deepEqual(cs.fragments[0].branches.map((b) => [b.word, b.label, b.at]), [['option', 'timeout', 2]]);
    const cm = { ...C.model, nodes: C.model.nodes.map((n) => ({ ...n })), edges: C.model.edges.map((e) => ({ ...e })) }; autoLayout(cm); applySequence(cm);
    assert.equal(cm.seq.frames.length, 3); assert.ok(cm.seq.frames.every((f) => [f.x, f.y, f.w, f.h].every(Number.isFinite)), JSON.stringify(cm.seq.frames));
    assert.ok(seqSvg(cm).under.includes('>critical<') && !seqSvg(cm).under.includes('NaN'));
    const late = loadBoard('```board\na: lifeline\nb: lifeline\nalt\na ->> b\nelse "after"\nend\n```\n').model;
    const lm = { ...late, nodes: late.nodes.map((n) => ({ ...n })), edges: late.edges.map((e) => ({ ...e })) }; autoLayout(lm); applySequence(lm);
    assert.ok(!JSON.stringify(lm.seq).includes('null') && !seqSvg(lm).under.includes('NaN'), 'a branch past the last message is drawn');
    assert.equal(edit(crit, [{ op: 'sequence', fragments: structureOf(C.model).fragments.map((f) => ({ kind: f.kind, label: f.label, from: f.from, to: f.to, branches: f.branches })) }]), crit, 'the same structure through the op changes no byte');
    assert.equal(edit('```board\na: lifeline\nb: lifeline\nloop "x"  // keep\na ->> b\nend\n```\n', [{ op: 'sequence', fragments: [{ kind: 'loop', label: 'y', from: 1, to: 1 }] }]), '```board\na: lifeline\nb: lifeline\nloop "y"  // keep\na ->> b\nend\n```\n', 'an edited line keeps its comment');
    assert.throws(() => edit(crit, [{ op: 'sequence', fragments: [{ kind: 'alt', from: 1, to: 2, branches: 'x' }] }]), /branches is a list/);
    assert.throws(() => edit(crit, [{ op: 'sequence', fragments: [{ kind: 'alt', from: 1, to: 2, branches: [null] }] }]), /a branch is/);
    const un = edit(crit, []); { const d0 = parseBoardDoc(crit), r2 = applyOps(boardModel(d0), [{ op: 'disconnect', from: 'u', to: 's', index: 0 }]); const back2 = writeBoardDoc(d0, applyOps(r2.model, r2.inverse).model); assert.equal(back2, crit, 'undo of a removed message restores its fragments too'); assert.equal(un, crit); }
    assert.ok(!renderBoardSvg(C.model, { ids: ['u'] }).includes('b-seq-frame'), 'a render of chosen shapes has no frames');
    // Mermaid: odd characters in labels, an empty fragment, an unmatched deactivate
    const odd = boardFromMermaid('sequenceDiagram\n  A->>B: a #59; b #35;1\n  opt empty\n  end\n  deactivate A\n', {});
    assert.ok(odd.text.includes('"a ; b #1"') && odd.report.some((r) => /deactivate/.test(r.reason)), odd.text + JSON.stringify(odd.report));
    assert.equal(structureOf(loadBoard(odd.text).model).fragments[0].to, 1 - 0, 'the empty fragment stays empty (after message 1)');
    assert.ok(boardToMermaid(loadBoard(odd.text).model).text.includes('a #59; b #35;1'), 'export encodes ; and #');
    // review round 2: nesting changes, comments with quotes, same-batch removals, code points, views, merges
    const nest = '```board\na: lifeline\nb: lifeline\nopt "inner"\na ->> b "x"\nend\n```\n';
    assert.equal(edit(nest, [{ op: 'sequence', fragments: [{ kind: 'loop', label: 'outer', from: 1, to: 1 }, { kind: 'opt', label: 'inner', from: 1, to: 1 }] }]), '```board\na: lifeline\nb: lifeline\nloop "outer"\nopt "inner"\na ->> b "x"\nend\nend\n```\n', 'a new outer fragment goes outside the kept one');
    assert.ok(edit('```board\na: lifeline\nb: lifeline\nloop "x" // say "keep"\na ->> b\nend\n```\n', [{ op: 'sequence', fragments: [{ kind: 'loop', label: 'y', from: 1, to: 1 }] }]).includes('loop "y" // say "keep"'));
    const three = '```board\na: lifeline\nb: lifeline\na ->> b "m1"\nloop\na ->> b "m2"\nend\na ->> b "m3"\n```\n';
    assert.equal(edit(three, [{ op: 'disconnect', from: 'a', to: 'b', index: 1 }, { op: 'sequence', autonumber: true }]), '```board\na: lifeline\nb: lifeline\nautonumber\na ->> b "m1"\nloop\nend\na ->> b "m3"\n```\n', 'a loop whose message went in the same batch stays empty');
    assert.throws(() => edit(three, [{ op: 'sequence', activations: [{ id: 'a', from: 1, to: 3 }, { id: 'a', from: 2 }] }]), /nest but not overlap/);
    assert.doesNotThrow(() => edit(three, [{ op: 'sequence', activations: [{ id: 'a', from: 1, to: 2 }, { id: 'a', from: 2, to: 3 }] }]), 'bars that touch at one message are two bars');
    assert.equal(structureOf(loadBoard(edit(three, [{ op: 'sequence', fragments: [{ kind: 'alt', from: 1, to: 1, branches: [{ label: 'e', at: 2 }] }] }])).model).fragments[0].branches[0].at, 2, 'an empty last operand is accepted');
    assert.ok(boardFromMermaid('sequenceDiagram\n  A->>B: smile #128512;\n').text.includes('smile \u{1F600}'));
    const dd = boardFromMermaid('sequenceDiagram\n  accDescr: x #35;1\n  A->>B: hi\n'); assert.ok(loadBoard(dd.text).model.description.includes('x #1') || dd.text.includes('x #1'), dd.text);
    assert.ok(boardToMermaid(loadBoard('```board\na: lifeline\nb: lifeline\nopt "x"\nend\n```\n').model).text.startsWith('sequenceDiagram'), 'lifelines with fragments and no messages export as a sequence');
    const { viewModel } = await import('../src/renderer/board-views.js');
    const vm = viewModel(loadBoard('```board\na: lifeline\nb: lifeline\nc: lifeline\nloop\na ->> b\nend\nautonumber\nb ->> c\n```\n').model, 'id:b,id:c');
    assert.ok(vm.nodes.some((n) => n.id === 'b') && vm.nodes.some((n) => n.id === 'c') && !vm.nodes.some((n) => n.id === 'a') && vm.edges.length === 1, 'the filter keeps b, c and their message');
    assert.equal(structureOf(vm).fragments[0].to, 0, 'a view drops the loop with its message and keeps the numbering after it');
    const base = '```board\na: lifeline "A"\nb: lifeline\nloop\na ->> b\nend\na ->> b\n```\n', mine = base.replace('loop\na ->> b\nend\na ->> b', 'a ->> b\nloop\na ->> b\nend'), theirs = base.replace('"A"', '"AA"');
    assert.equal(mergeBoards(base, mine, theirs).extras, true, 'a moved fragment is not merged over a changed label');
    // round 3
    assert.ok(boardFromMermaid('sequenceDiagram\n  participant A as "Alice"\n  A->>A: x\n').text.includes('"Alice"') && !boardFromMermaid('sequenceDiagram\n  participant A as "Alice"\n  A->>A: x\n').text.includes('""Alice""'), 'a quoted alias is not quoted twice');
    const fan = '```board\na: lifeline\nb: lifeline\nc: lifeline\na ->> b, c\n```\n';
    const fanned = loadBoard(edit(fan, [{ op: 'sequence', fragments: [{ kind: 'loop', label: 'x', from: 1, to: 1 }] }]));
    assert.equal(structureOf(fanned.model).fragments[0].to, 1, 'a fragment ends after the first connector of a fan-out');
    assert.equal(fanned.model.edges.length, 2, 'both connectors are still there');
    const openLoop = '```board\na: lifeline\nb: lifeline\nloop "x"\na ->> b\n```\n';
    const olo = edit(openLoop, [{ op: 'sequence', autonumber: true }]); assert.ok(olo.includes('loop "x"') && !/^end$/m.test(olo), 'an op that omits fragments keeps an unclosed one open');
    assert.ok(structureOf(loadBoard(edit(three, [{ op: 'sequence', fragments: [{ kind: 'loop', label: 'two\nlines', from: 1, to: 2 }] }])).model).fragments[0].label.includes('\n'), 'a label may hold a line break');
    ok('board-md v1: sequence fragments (loop, alt/else, opt, par/and, break, critical), activate/deactivate and autonumber round-trip, draw as frames, go through the sequence op and Mermaid');
  }
  // #13 images and pen strokes: view-only lines, through draw / update_drawing / erase, round-trip byte for byte
  {
    const base = '```board\na: rect "A"\n```\n\n<!-- board-view\na @0,0\n-->\n';
    const drawn = edit(base, [{ op: 'draw', kind: 'image', x: 200, y: 10, w: 160, h: 90, src: 'assets/shot.png' }, { op: 'draw', kind: 'pen', id: 'p1', x: 5, y: 120, src: 'M0,0 l4,2 6,1 3,-2', style: { stroke: '#d33', width: 2 } }]);
    assert.equal(drawn, '```board\na: rect "A"\n```\n\n<!-- board-view\na @0,0\nimage image @200,10 160x90 "assets/shot.png"\npen p1 @5,120 "M0,0 l4,2 6,1 3,-2" {stroke: #d33; width: 2}\n-->\n');
    const D = loadBoard(drawn);
    assert.deepEqual(D.model.drawings.map((d) => [d.kind, d.id, d.x, d.y]), [['image', 'image', 200, 10], ['pen', 'p1', 5, 120]]);
    assert.equal(writeBoardDoc(D.doc, D.model), drawn, 'unchanged drawings write the same bytes');
    const moved = edit(drawn, [{ op: 'update_drawing', id: 'p1', dx: 10, dy: -5 }]);
    assert.ok(moved.includes('pen p1 @15,115 "M0,0 l4,2 6,1 3,-2" {stroke: #d33; width: 2}') && moved.includes('image image @200,10 160x90'), moved);
    const r = applyOps(D.model, [{ op: 'erase', id: 'image' }]);
    assert.ok(!writeBoardDoc(D.doc, r.model).includes('image image'));
    assert.deepEqual(applyOps(r.model, r.inverse).model.drawings, D.model.drawings, 'undo brings the drawing back');
    // what is refused, and what is kept as it is
    for (const bad of [{ src: 'https://x.org/a.png' }, { src: '/etc/a.png' }, { src: '../up.png' }, { src: 'a.exe' }]) assert.throws(() => edit(base, [{ op: 'draw', kind: 'image', x: 0, y: 0, w: 10, h: 10, ...bad }]), /inside the folder/);
    assert.throws(() => edit(base, [{ op: 'draw', kind: 'pen', src: 'M0,0 Q1,1 2,2' }]), /C\/c\/S\/s/);
    assert.throws(() => edit(base, [{ op: 'draw', kind: 'pen', id: 'a', src: 'M0,0 l1,1' }]), /cannot be used/);
    assert.throws(() => edit(drawn, [{ op: 'add', id: 'p1', kind: 'rect' }]), /names a drawing/);
    const odd = base.replace('-->', 'image x @0,0 "javascript:alert(1)"\n-->');
    const O = loadBoard(odd); assert.equal(O.model.drawings.length, 0); assert.ok(O.doc.warnings.some((w) => w.kind === 'view'));
    assert.equal(writeBoardDoc(O.doc, O.model), odd, 'an unreadable drawing line is kept');
    // drawn in the export, escaped; a shape named image or pen still has its view line
    const svg = renderBoardSvg(D.model);
    assert.ok(svg.includes('<image ') && svg.includes('href="assets/shot.png"') && svg.includes('class="b-pen"') && svg.includes('d="M0,0 l4,2 6,1 3,-2"'), svg.slice(-600));
    const named = loadBoard('```board\nimage: rect\npen: rect\n```\n\n<!-- board-view\nimage @10,10\npen @200,10\n-->\n').model;
    assert.deepEqual(named.nodes.map((n) => [n.id, n.x]), [['image', 10], ['pen', 200]]);
    // an inline board moves its layout to the view when it gets a drawing
    assert.match(edit('```board\na: rect @0,0\n```\n', [{ op: 'draw', kind: 'pen', src: 'M0,0 l1,1' }]), /```board\na: rect\n```\n\n<!-- board-view\na @0,0\npen stroke-1 @0,0 "M0,0 l1,1"\n-->\n/);
    ok('board-md v1: images and pen strokes are view lines; draw, update_drawing and erase round-trip and undo; unsafe pictures and paths are refused or kept unread');
  }
  // #132 review: drawings merge per id; drawing ids stay unique; a locked drawing does not move; lifelines do not land on auto shapes; embeds show bars
  {
    const base = '```board\na: rect\n```\n\n<!-- board-view\na @0,0\npen p @0,0 "M0,0 l5,5"\n-->\n';
    const mine = base.replace('pen p @0,0', 'pen p @40,40'), theirs = base.replace('a: rect', 'a: rect "Theirs"');
    const mg = mergeBoards(base, mine, theirs);
    assert.ok(mg.text && mg.text.includes('pen p @40,40') && mg.text.includes('a: rect "Theirs"'), JSON.stringify(mg));
    assert.equal(mergeBoards(base, mine, base.replace('pen p @0,0', 'pen p @9,9')).conflicts[0].field, 'drawing');
    const withPen = loadBoard(base).model;
    assert.throws(() => applyOps(withPen, [{ op: 'connect', from: 'a', to: 'a', id: 'p' }]), /taken/);
    assert.throws(() => applyOps(loadBoard('```board\na: rect\nb: rect\na -> b =e1\n```\n\n<!-- board-view\npen p @0,0 "M0,0 l1,1"\n-->\n').model, [{ op: 'update_connector', id: 'e1', new_id: 'p' }]), /cannot be used/);
    const locked = loadBoard(base.replace('"M0,0 l5,5"', '"M0,0 l5,5" locked')).model;
    assert.throws(() => applyOps(locked, [{ op: 'update_drawing', id: 'p', dx: 10 }]), /locked/);
    const mix = loadBoard('```board\nu: lifeline\nv: lifeline\nr: rect\nu ->> v\n```\n').model;
    autoLayout(mix); const [u, v, r] = ['u', 'v', 'r'].map((id) => mix.nodes.find((n) => n.id === id));
    assert.ok(r.x >= v.x + v.w, `the auto rect is right of the lifelines: ${JSON.stringify([u.x, v.x, r.x])}`);
    const { boardSvg } = await import('../src/renderer/refs.js');
    const emb = boardSvg('```board\nu: lifeline\nv: lifeline\nu ->> v "go"\nv -->> u\n```\n\n<!-- board-view\npen sk @0,300 "M0,0 l5,5"\n-->\n');
    assert.ok(emb.includes('class="ref-act"') && emb.includes('class="b-pen"'), emb);
    ok('board-md v1: drawings merge per id, ids stay unique, locked drawings do not move, lifelines keep clear of auto shapes, embeds draw bars and strokes');
  }
  // #109 layout: engines behind one interface, pinned shapes stay, collapsed containers, routing around shapes
  {
    const { edgePath, pathHits, blockers, applyCollapse } = await import('../src/renderer/board-core.js');
    const { ENGINES } = await import('../src/renderer/board-layout.js');
    assert.deepEqual(Object.keys(ENGINES), ['dagre', 'elk', 'tree', 'org', 'radial', 'mindmap', 'circle', 'grid', 'route']);
    // 10 pinned + 30 auto: laying out only the auto ones moves none of the pinned
    let code = '```board\n', view = '<!-- board-view\n';
    for (let i = 0; i < 10; i++) { code += `p${i}: rect\n`; view += `p${i} @${i * 150},0\n`; }
    for (let i = 0; i < 30; i++) code += `a${i}: rect\n`;
    for (let i = 0; i < 29; i++) code += `a${i} -> a${i + 1}\n`;
    code += 'p0 -> a0\n```\n\n'; view += '-->\n';
    const big = loadBoard(code + view).model;
    const after = applyOps(big, [{ op: 'layout', scope: 'auto' }]).model;
    for (let i = 0; i < 10; i++) { const n = after.nodes.find((x) => x.id === `p${i}`); assert.deepEqual([n.x, n.y], [i * 150, 0]); }
    assert.ok(after.nodes.filter((n) => n.id.startsWith('a')).every((n) => !n.auto && n.x != null));
    // adding one shape moves no other
    const added = edit(code + view, [{ op: 'add', id: 'z', kind: 'rect' }]);
    assert.ok(added.endsWith('\n\n' + view), 'the view section is byte for byte the same');
    assert.match(added.split('<!-- board-view')[0], /\nz: rect\n/, 'the new shape is in the code');
    const moved = loadBoard(added).model.nodes;
    for (const n of big.nodes) { const m = moved.find((q) => q.id === n.id); assert.deepEqual([m.x, m.y, m.auto], [n.x, n.y, n.auto], n.id); }
    // tree: a parent above its children, children side by side in connector order; the view records the engine
    const tsrc = '```board\nr: rect\nb1: rect\nb2: rect\nc1: rect\nr -> b1\nr -> b2\nb1 -> c1\n```\n';
    const tr = edit(tsrc, [{ op: 'layout', engine: 'tree', dir: 'TB' }]);
    assert.match(tr, /\nlayout tree 1 TB\n/);
    const T = Object.fromEntries(loadBoard(tr).model.nodes.map((n) => [n.id, n]));
    assert.ok(T.r.y < T.b1.y && T.b1.y === T.b2.y && T.b1.x < T.b2.x && T.c1.y > T.b1.y, JSON.stringify(T));
    assert.ok(Math.abs((T.r.x + 60) - ((T.b1.x + T.b2.x) / 2 + 60)) <= 10, 'the parent is centred over its children');
    // circle: everyone at the same distance from the middle; grid: rows; radial: the root in the middle
    const C = loadBoard(edit(tsrc, [{ op: 'layout', engine: 'circle' }])).model.nodes;
    const cx = C.reduce((s, n) => s + n.x + 60, 0) / 4, cy = C.reduce((s, n) => s + n.y + 30, 0) / 4, ds = C.map((n) => Math.hypot(n.x + 60 - cx, n.y + 30 - cy));
    assert.ok(Math.max(...ds) - Math.min(...ds) <= 15, JSON.stringify(ds));
    const G = loadBoard(edit(tsrc, [{ op: 'layout', engine: 'grid' }])).model.nodes; assert.equal(new Set(G.map((n) => n.y)).size, 2);
    const R = Object.fromEntries(loadBoard(edit(tsrc, [{ op: 'layout', engine: 'radial' }])).model.nodes.map((n) => [n.id, n]));
    const rc = [R.r.x + 60, R.r.y + 30], d1 = Math.hypot(R.b1.x + 60 - rc[0], R.b1.y + 30 - rc[1]), d2 = Math.hypot(R.c1.x + 60 - rc[0], R.c1.y + 30 - rc[1]);
    assert.ok(d2 > d1 && d1 > 50, JSON.stringify([d1, d2]));
    assert.throws(() => edit(tsrc, [{ op: 'layout', engine: 'nope' }]), /Unknown layout "nope"/);
    // ELK: refused until loaded; then layered like dagre, recorded with its pinned version, containers sized around
    // their shapes, and the record round-trips
    {
      const { loadEngine, loadEnginesFor, ELK_VERSION } = await import('../src/renderer/board-layout.js');
      const overlap = (ns) => ns.some((a, i) => ns.some((b, j) => j > i && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h));
      assert.throws(() => edit(tsrc, [{ op: 'layout', engine: 'elk' }]), /elk layout is not loaded yet/);
      await loadEnginesFor([{ op: 'layout', engine: 'elk' }, { op: 'add', id: 'q' }]); await loadEngine('elk');
      assert.equal(ELK_VERSION, JSON.parse(fs.readFileSync('node_modules/elkjs/package.json', 'utf8')).version, 'the recorded version is the bundled one');
      const el = edit(tsrc, [{ op: 'layout', engine: 'elk', dir: 'TB' }]);
      assert.match(el, /\nlayout elk 0\.12\.2 TB\n/);
      const E = Object.fromEntries(loadBoard(el).model.nodes.map((n) => [n.id, n]));
      assert.ok(E.r.y < E.b1.y && E.b1.y === E.b2.y && E.c1.y > E.b1.y && !overlap(Object.values(E)), JSON.stringify(E));
      assert.equal(edit(el, []), el, 'a board laid out by ELK opens and writes back unchanged');
      const lr = Object.fromEntries(loadBoard(edit(tsrc, [{ op: 'layout', engine: 'elk' }])).model.nodes.map((n) => [n.id, n]));
      assert.ok(lr.r.x < lr.b1.x && lr.b1.x < lr.c1.x, 'the board direction (LR) is the default');
      const nest = loadBoard(edit('```board\ng: group "G"\nx: rect in g\ny: rect in g\nz: rect\nx -> y\ny -> z\nz -> g\n```\n', [{ op: 'layout', engine: 'elk' }])).model.nodes;
      const g = nest.find((n) => n.id === 'g');
      for (const id of ['x', 'y']) { const n = nest.find((q) => q.id === id); assert.ok(n.x >= g.x && n.y >= g.y + 30 && n.x + n.w <= g.x + g.w && n.y + n.h <= g.y + g.h, id); }
      assert.ok(!overlap(nest.filter((n) => n.id !== 'g')), 'nothing overlaps');
      // an empty container is laid out with its connectors (dagre puts it in a row below)
      const em = Object.fromEntries(loadBoard(edit('```board\na: rect\nb: rect\ne: group "E"\na -> e\ne -> b\n```\n', [{ op: 'layout', engine: 'elk' }])).model.nodes.map((n) => [n.id, n]));
      assert.ok(em.a.x < em.e.x && em.e.x < em.b.x, 'ELK ranks an empty container between its connectors: ' + JSON.stringify(em));
      // a locked shape stays where it is under ELK too
      const lk = edit('```board\na: rect\nb: rect\na -> b\n```\n\n<!-- board-view\na @500,500 locked\n-->\n', [{ op: 'layout', engine: 'elk' }]);
      assert.match(lk, /\na @500,500 locked\n/);
    }
    // mind map: the root in the middle, branches on both sides growing outwards, nothing overlapping; an outline (a
    // Markdown list or a Mermaid mindmap) imports as one, merges by id, and exports back to the same list
    {
      const { parseOutline, boardToOutline, isOutline } = await import('../src/renderer/board-data.js');
      const { detectDiagram, boardFromImport } = await import('../src/renderer/board-formats.js');
      const { mergeOpsFromMermaid } = await import('../src/renderer/board-mermaid.js');
      const ov = (ns) => ns.some((a, i) => ns.some((b, j) => j > i && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h));
      const list = '- Trip\n  - Plan\n    - Book flights\n    - Book hotel\n  - Pack\n    - Clothes\n  - Budget\n  - Visit\n    - Museum\n';
      assert.ok(isOutline(list) && detectDiagram(list) === 'outline' && detectDiagram('mindmap\n  root((A))\n    B\n') === 'outline');
      assert.ok(!isOutline('- one\n- two\n') && !isOutline('Some prose\n  - and a list\n') && detectDiagram('- a\n- b\n') === null && !isOutline('%% note\n- a\n  - b\n') && isOutline('%% c\nmindmap\n  A\n'), 'a flat list, prose or a %% line outside a mindmap is not an outline');
      const imp = boardFromImport(parseOutline(list), { title: 'Trip' });
      assert.match(imp.text, /\nlayout mindmap 1 LR\n/);
      assert.match(imp.text, /\nTrip -> Plan\n/); assert.match(imp.text, /\nPlan -> Book_flights\n/);
      const M = Object.fromEntries(loadBoard(imp.text).model.nodes.map((n) => [n.id, n]));
      const cx = (n) => n.x + n.w / 2;
      const sides = ['Plan', 'Pack', 'Budget', 'Visit'].map((id) => Math.sign(cx(M[id]) - cx(M.Trip)));
      assert.ok(sides.includes(1) && sides.includes(-1), 'branches on both sides: ' + sides);
      assert.ok(Math.sign(cx(M.Book_flights) - cx(M.Trip)) === Math.sign(cx(M.Plan) - cx(M.Trip)) && Math.abs(cx(M.Book_flights) - cx(M.Trip)) > Math.abs(cx(M.Plan) - cx(M.Trip)), 'a branch grows outwards');
      assert.ok(Math.abs(cx(M.Museum) - cx(M.Trip)) > Math.abs(cx(M.Visit) - cx(M.Trip)));
      assert.ok(!ov(Object.values(M)), 'nothing overlaps');
      assert.equal(boardToOutline(loadBoard(imp.text).model).text, list, 'out and back gives the same outline');
      // re-import with a new item merges by id: nothing doubles, a moved item gets its new parent arrow
      const doc0 = parseBoardDoc(imp.text), m0 = boardModel(doc0);
      const re = writeBoardDoc(doc0, applyOps(m0, mergeOpsFromMermaid(m0, parseOutline(list.replace('  - Budget\n', '  - Budget\n    - Book hotel\n').replace('    - Book hotel\n  - Pack', '  - Pack') + '  - Insurance\n'))).model);
      const R2 = loadBoard(re).model;
      assert.equal(R2.nodes.length, 10); assert.equal(R2.nodes.filter((n) => n.id === 'Book_hotel').length, 1);
      assert.ok(R2.edges.some((e) => e.from === 'Budget' && e.to === 'Book_hotel') && !R2.edges.some((e) => e.from === 'Plan' && e.to === 'Book_hotel'), 'the moved item has its new parent arrow only');
      // Mermaid mindmap: wrappers and ids, icons reported; plain lists keep f(x) as a label; tabs and numbered items
      const mm = parseOutline('%% a comment\nmindmap\n  %% another\n  root((Mind map))\n    a[Origins]\n      ::icon(fa fa-book)\n      Long history\n    (Research)\n');
      assert.deepEqual(mm.nodes.map((n) => [n.id, n.label, n.treeParent ?? null]), [['root', 'Mind map', null], ['a', 'Origins', 'root'], ['Long_history', 'Long history', 'a'], ['Research', 'Research', 'root']]);
      assert.equal(mm.report[0].reason, 'icons are not carried over');
      assert.deepEqual(parseOutline('1. f(x)\n\t2. g\n\t- [ ] task :::x\n').nodes.map((n) => [n.label, n.treeParent ?? null]), [['f(x)', null], ['g', 'n_f_x_'], ['[ ] task :::x', 'n_f_x_']]);
      assert.deepEqual(parseOutline('- a\n  - a\n  - a\n- a_2\n').nodes.map((n) => n.id), ['a', 'a_2', 'a_3', 'a_2_2'], 'repeated labels get _2, _3 and never collide');
      // a root of the outline leaves an arrow the board has into it
      const rb = '```board\nx: rect\nGoal: rect\nx -> Goal\n```\n', rd = parseBoardDoc(rb), rm = boardModel(rd);
      assert.match(writeBoardDoc(rd, applyOps(rm, mergeOpsFromMermaid(rm, parseOutline('- Goal\n  - Sub\n'))).model), /\nx -> Goal\n/);
      // the export: cross links and labels on connectors are reported, line breaks joined
      const ex = boardToOutline(loadBoard('```board\na: rect "A"\nb: rect "B\\nline"\nc: rect\na -> b "go"\nb -> c\nc -> a\na --> c\n```\n').model);
      assert.equal(ex.text, '- A\n  - B line\n    - c\n');
      assert.deepEqual(ex.warnings, ['1 connector outside the tree is not carried over', '1 connector other than a plain arrow (->) is not carried over', 'connector labels are not carried over', 'labels with line breaks are written on one line']);
    }
    // legend: one entry per look, named by a shared tag (a rule's), else the kind; connectors by style, named by a
    // shared label, else the arrow; text and containers left out; one look alone gives no legend; nothing is written
    {
      const { boardLegend } = await import('../src/renderer/board-legend.js');
      const lsrc = '```board\ng: group "G"\nt: text "note"\napi: rect "API" #svc\ndb: cylinder "DB" #store\nq: cylinder "Q" #store\nweb: rect "Web" #svc\nx: rect "X"\napi -> db "reads"\nweb -> q "reads"\napi --> x\n```\n\n<!-- board-view\n#svc {fill: #dbeafe}\nx {fill: #fee2e2}\n-->\n';
      const L = boardLegend(loadBoard(lsrc).model);
      assert.deepEqual(L.shapes.map((s) => [s.label, s.shape, s.fill, s.count]), [['#svc', 'rect', '#dbeafe', 2], ['#store', 'cylinder', null, 2], ['rect', 'rect', '#fee2e2', 1]], JSON.stringify(L.shapes));
      assert.deepEqual(L.connectors.map((c) => [c.label, c.line, c.count]), [['reads', 'solid', 2], ['-->', 'dashed', 1]], JSON.stringify(L.connectors));
      assert.deepEqual(boardLegend(loadBoard('```board\na: rect\nb: rect\n```\n').model), { shapes: [], connectors: [] }, 'one look: no legend');
      const er = boardLegend(loadBoard('```board\na: rect\nb: rect\nc: rect\na -> b #async\nb -> c\n```\n\n<!-- board-view\n#async {line: dashed}\n-->\n').model).connectors;
      assert.deepEqual(er.map((c) => [c.label, c.line]), [['#async', 'dashed'], ['->', 'solid']], 'a rule by tag that dashes connectors is its own look: ' + JSON.stringify(er));
      assert.equal(edit(lsrc, []), lsrc, 'the legend is derived: opening the board writes nothing');
    }
    // presentation: the frames are the steps (a numeric `step` first, then reading order); skipped ones and shapes that
    // are no frame are left out; nothing is written; the view only moves when the shape is off screen
    {
      const { boardSteps, viewShowing } = await import('../src/renderer/board-present.js');
      const psrc = '```board\nc: frame "C" {step: 4}\na: frame "A"\nb: frame "B"\nd: frame "D" {step: 1}\nx: rect "X"\n```\n\n<!-- board-view\nc @0,400 200x100\na @300,0 200x100\nb @0,0 200x100\nd @600,0 200x100\nx @0,200\n-->\n';
      const pm = loadBoard(psrc).model;
      assert.deepEqual(boardSteps(pm).map((x) => x.id), ['d', 'c', 'b', 'a'], JSON.stringify(boardSteps(pm)));
      assert.deepEqual(boardSteps(pm, new Set(['b'])).map((x) => x.id), ['d', 'c', 'a']);
      assert.deepEqual(boardSteps({ nodes: [{ id: 'g', shape: 'frame', x: 0, y: 0, w: 5, h: 5, ghost: true }] }), []);
      assert.deepEqual(boardSteps({ nodes: [{ id: 'k', shape: 'frame', x: 0, y: 0, w: 5, h: 5, collapsed: true }, { id: 'p', shape: 'frame', x: 0, y: 9, w: 5, h: 5, data: { step: true } }, { id: 'q', shape: 'frame', x: 0, y: 3, w: 5, h: 5 }, { id: 'r', shape: 'frame', x: 0, y: 20, w: 5, h: 5, data: { step: '2' } }] }).map((x) => x.id), ['r', 'q', 'p'], 'collapsed skipped; a bare step is no number');
      const v = { x: 0, y: 0, k: 1 }, size = { width: 800, height: 600 };
      assert.equal(viewShowing(v, { x: 10, y: 10, w: 50, h: 50 }, size), v, 'on screen: the same view');
      assert.deepEqual(viewShowing(v, { x: 2000, y: 1000, w: 100, h: 100 }, size), { k: 1, x: 400 - 2050, y: 300 - 1050 });
      assert.equal(edit(psrc, []), psrc, 'presenting is derived: opening the board writes nothing');
    }
    // PowerPoint from frames: one slide per step, each the frame's image fitted and centred; a step with no image is skipped
    {
      const { framesToPptx, fitOnSlide } = await import('../src/renderer/board-pptx.js');
      const { boardSteps } = await import('../src/renderer/board-present.js');
      const { default: JSZip } = await import('jszip');
      const pm = loadBoard('```board\nb: frame "B"\na: frame "A" {step: 1}\nc: frame "C"\nx: rect "X"\n```\n\n<!-- board-view\nb @0,0 400x300\na @500,0 200x300\nc @0,400 100x100\nx @0,200\n-->\n').model;
      const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
      const seen = [];
      const bytes = await framesToPptx(boardSteps(pm), async (st) => { seen.push(st.id); return st.id === 'c' ? null : png; }, { title: 'T' });
      assert.deepEqual(seen, ['a', 'b', 'c'], 'step order');
      const zip = await JSZip.loadAsync(bytes);
      const slides = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f));
      assert.equal(slides.length, 2, 'a frame with no image has no slide');
      const descr = async (i) => (await zip.file(`ppt/slides/slide${i}.xml`).async('string')).match(/descr="([^"]*)"/)?.[1];
      assert.deepEqual([await descr(1), await descr(2)], ['A', 'B'], 'slides are the step 1 frame, then B; the frame with no image has none');
      assert.deepEqual(fitOnSlide(200, 300), { x: 4.167, y: 0, w: 5, h: 7.5 }, 'fits the height, centred');
      assert.deepEqual(boardSteps({ nodes: [] }), [], 'no frames: nothing to export');
    }
    // BPMN: task, events and gateways are kinds of their own, in the library, drawn with their markers, labelled below
    // the small ones, round-tripping through the file and through draw.io
    {
      const { SHAPES, LIBRARY, shapeSvg, labelBox, defaultSize } = await import('../src/renderer/board-core.js');
      const { boardToDrawio, readDrawio } = await import('../src/renderer/board-interop.js');
      const kinds = ['task', 'event-start', 'event-intermediate', 'event-end', 'gateway', 'gateway-parallel', 'gateway-inclusive'];
      assert.ok(kinds.every((k) => SHAPES.includes(k)) && LIBRARY.find(([s]) => s === 'BPMN')[1].map(([k]) => k).join() === [...kinds, 'document', 'cylinder', 'note', 'swimlane'].join());
      const svg = (k) => { const [w, h] = defaultSize(k); return shapeSvg({ shape: k, w, h, style: {}, body: [] }); };
      assert.equal((svg('event-intermediate').match(/<circle/g) || []).length, 2); assert.match(svg('event-end'), /stroke-width:3\.5/);
      assert.match(svg('gateway'), /M\S+ L\S+ M/); assert.match(svg('gateway-parallel'), / V\S+ M\S+ H/); assert.match(svg('gateway-inclusive'), /<circle/);
      for (const k of kinds.slice(1)) assert.ok(labelBox({ shape: k, w: 40, h: 40, body: [] }).y >= 40, `${k}: label below`);
      assert.equal(LIBRARY.find(([s]) => s === 'Containers')[1].find(([k]) => k === 'swimlane')[1], 'Swimlane');
      // the BPMN names are translated: each carries a key that both locales have
      const en = (await import('../src/renderer/locales/en.js')).default, it = (await import('../src/renderer/locales/it.js')).default;
      for (const [, , key] of LIBRARY.find(([s]) => s === 'BPMN')[1]) if (key) assert.ok(en[key] && it[key], key);
      // an event's ports are on its circle, also in a box wider than tall
      const { ports } = await import('../src/renderer/board-core.js');
      assert.deepEqual(ports({ shape: 'event-start', x: 0, y: 0, w: 120, h: 40 }).right, [80, 20]);
      // a label below is checked against the canvas, not the shape's own fill, and does not count as overflowing
      const { boardIssues } = await import('../src/renderer/board-lint.js');
      const ld = parseBoardDoc('```board\ne: event-end "A rather long caption under it"\nf: rect\ne -> f\n```\n\n<!-- board-view\ne {fill: #111111}\n-->\n');
      const codes = boardIssues(ld, boardModel(ld)).filter((x) => (x.ids || [x.id]).includes('e')).map((x) => x.code);
      assert.ok(!codes.includes('low-contrast-text') && !codes.includes('label-overflow'), JSON.stringify(codes));
      // an export reserves room for a label below at its size
      const vh = (size) => Number(/viewBox="[-\d.]+ [-\d.]+ [\d.]+ ([\d.]+)"/.exec(renderBoardSvg(loadBoard(`\`\`\`board\ne: event-end "Done here"\n\`\`\`\n\n<!-- board-view\ne @0,0 {size: ${size}}\n-->\n`).model))[1]);
      assert.ok(vh(80) >= vh(13) + 80, `a big caption below fits the export: ${vh(13)} → ${vh(80)}`);
      const bsrc = '```board\ns: event-start "Order in"\nt: task "Check stock"\ng: gateway "In stock?"\np: gateway-parallel\no: gateway-inclusive "Any"\ni: event-intermediate "Wait"\ne: event-end "Done"\ns -> t\nt -> g\ng -> p "yes"\np -> o\no -> i\ni -> e\n```\n';
      assert.equal(edit(bsrc, []), bsrc, 'BPMN kinds parse and write back unchanged');
      const bm = loadBoard(edit(bsrc, [{ op: 'layout' }])).model;
      const back = await readDrawio(boardToDrawio(bm).text);
      assert.deepEqual(back.nodes.map((n) => n.shape).sort(), ['event-end', 'event-intermediate', 'event-start', 'gateway', 'gateway-inclusive', 'gateway-parallel', 'task'], 'draw.io out and back keeps the BPMN kinds');
    }
    // ER crow's-foot ends: connector ends like the arrowheads (one marker each, chosen in ops and the menu), kept in the
    // file and through draw.io
    {
      const { MARKERS } = await import('../src/renderer/board-core.js');
      const { boardToDrawio, readDrawio } = await import('../src/renderer/board-interop.js');
      const defs = markerDefs();
      for (const k of MARKERS) assert.ok(defs.includes(`id="m-${k}-e"`) && defs.includes(`id="m-${k}-s"`), k);
      const csrc = '```board\nc: table\no: table\nc -- o "places" {start: onlyOne; end: zeroMany}\n```\n';
      assert.equal(edit(csrc, []), csrc, 'crow’s-foot ends in code write back unchanged');
      const cm = loadBoard(csrc).model.edges[0]; assert.deepEqual([cm.start, cm.end], ['onlyOne', 'zeroMany']);
      assert.match(edit(csrc, [{ op: 'connect', from: 'o', to: 'c', arrow: '--', start: 'many', end: 'one' }]), /start: many/);
      assert.throws(() => edit(csrc, [{ op: 'connect', from: 'o', to: 'c', arrow: '--', end: 'crow' }]), /end is one of .*zeroMany/);
      const dx = boardToDrawio(loadBoard(edit(csrc, [{ op: 'layout' }])).model).text;
      assert.match(dx, /endArrow=ERzeroToMany/); assert.match(dx, /startArrow=ERmandOne/);
      const de = (await readDrawio(dx)).edges[0];
      assert.deepEqual([de.from, de.to, de.op, de.start, de.end], ['c', 'o', '--', 'onlyOne', 'zeroMany'], 'draw.io out and back keeps the ends');
      const de2 = (await readDrawio(dx.replace('endArrow=ERzeroToMany', 'endArrow=block;endFill=0'))).edges[0];
      assert.deepEqual([de2.start, de2.end], ['onlyOne', 'triangle'], 'a head beside a crow’s foot keeps its kind');
      const de3 = (await readDrawio(dx.replace('startArrow=ERmandOne', 'startArrow=none'))).edges[0];
      assert.deepEqual([de3.start, de3.end], [null, 'zeroMany'], 'a head removed in draw.io is cleared, not kept');
      const de4 = (await readDrawio(dx.replace('startArrow=ERmandOne', 'startArrow=none').replace('endArrow=ERzeroToMany', 'endArrow=none'))).edges[0];
      assert.deepEqual([de4.op, de4.start, de4.end], ['--', null, null], 'a line with no heads clears both ends');
      // #363: a plain arrow whose custom end was swapped back to a classic arrow in draw.io loses the custom end on re-import
      {
        const psrc = '```board\na: rect\nb: rect\na -> b {end: open} =e1\n```\n';
        const ptxt = edit(psrc, [{ op: 'layout' }]), pm0 = loadBoard(ptxt).model, pdx = boardToDrawio(pm0).text;
        assert.match(pdx, /endArrow=open/);
        const { mergeOpsFromMermaid: pmo } = await import('../src/renderer/board-mermaid.js');
        assert.deepEqual(pmo(pm0, await readDrawio(pdx)), [], 'an unchanged re-import changes nothing');
        const cm0 = loadBoard(edit(psrc.replace('end: open', 'end: circle'), [{ op: 'layout' }])).model;
        assert.deepEqual(pmo(cm0, await readDrawio(boardToDrawio(cm0).text)), [], 'a circle end survives an unchanged re-import');
        const lp = await readDrawio(pdx.replace('endArrow=open', 'endArrow=none;startArrow=classic').replace(/source="a"|target="b"/g, 'source="a" target="a"').replace(/(source="a" target="a") source="a" target="a"/, '$1'));
        assert.deepEqual([lp.edges[0].op, lp.edges[0].start, lp.edges[0].end], ['->', null, 'arrow'], 'a start-only self-loop is reversed like any other');
        const pops = pmo(pm0, await readDrawio(pdx.replace('endArrow=open', 'endArrow=classic')));
        assert.equal(pops.length, 1, JSON.stringify(pops));
        assert.equal(applyOps(pm0, pops).model.edges[0].end, 'arrow');
        assert.doesNotMatch(writeBoardDoc(parseBoardDoc(ptxt), applyOps(pm0, pops).model), /\{end/, 'the default arrow is written as no custom end');
      }
      const rv = applyOps(loadBoard(csrc).model, [{ op: 'update_connector', from: 'c', to: 'o', start: 'many', reverse: true }]).model.edges[0];
      assert.deepEqual([rv.from, rv.start, rv.end], ['o', 'many', 'onlyOne'], 'explicit ends are given as the connector ends up, after a reverse');
      const { boardToExcalidraw } = await import('../src/renderer/board-interop.js');
      assert.ok(boardToExcalidraw(loadBoard(csrc).model).warnings.some((w) => /crow/.test(w)), 'Excalidraw has no crow’s feet: said');
      // a re-import of the ER diagram updates the cardinalities of a connector it matches
      const { parseMermaid: pm, mergeOpsFromMermaid: mo } = await import('../src/renderer/board-mermaid.js');
      const er0 = loadBoard(csrc).model, mops = mo(er0, pm('erDiagram\n  c ||--|{ o : places\n'));
      assert.deepEqual(mops.filter((o) => o.op === 'update_connector').map((o) => [o.start, o.end]), [[undefined, 'oneMany']]);
      assert.equal(applyOps(er0, mops).model.edges[0].end, 'oneMany'); assert.deepEqual(mo(er0, pm('erDiagram\n  c ||--o{ o : places\n')), []);
    }
    // a group moves with what is in it under another engine
    const grp = loadBoard(edit('```board\ng: group\nx: rect in g\ny: rect in g\nz: rect\ng -> z\n```\n', [{ op: 'layout', engine: 'circle' }])).model.nodes;
    const gg = grp.find((n) => n.id === 'g');
    for (const id of ['x', 'y']) { const n = grp.find((q) => q.id === id); assert.ok(n.x >= gg.x && n.y >= gg.y && n.x + n.w <= gg.x + gg.w && n.y + n.h <= gg.y + gg.h, id); }
    // collapse: one view word; drawn small with a count, connectors end at it; expanding gives back the same bytes
    const csrc = '```board\ng: group "G"\nx: rect in g\ny: rect in g\nz: rect\nx -> y\nx -> z\n```\n\n<!-- board-view\ng @0,0 400x200\nx @20,40\ny @200,40\nz @600,40\n-->\n';
    const col = edit(csrc, [{ op: 'collapse', id: 'g' }]);
    assert.ok(col.includes('\ng @0,0 400x200 collapsed\n'), col);
    assert.equal(edit(col, [{ op: 'collapse', id: 'g', collapsed: false }]), csrc);
    assert.throws(() => edit(csrc, [{ op: 'collapse', id: 'z' }]), /not a container/);
    const drawn = loadBoard(col).model; const hidden = applyCollapse(drawn);
    assert.deepEqual([...hidden].sort(), ['x', 'y']);
    assert.deepEqual(drawn.nodes.map((n) => n.id), ['g', 'z']); assert.equal(drawn.nodes[0].hiddenCount, 2); assert.equal(drawn.nodes[0].h, 44);
    assert.deepEqual(drawn.edges.map((e) => `${e.from}>${e.to}`), ['g>z'], 'x -> y is inside, x -> z now leaves the group');
    assert.ok(renderBoardSvg(loadBoard(col).model).includes('+2'));
    // routing: 200 connectors over a grid of shapes, none crosses a shape that is not its end
    const nodes = []; for (let r = 0; r < 12; r++) for (let c = 0; c < 15; c++) nodes.push({ id: `n${r}_${c}`, shape: 'rect', x: c * 200, y: r * 140, w: 100, h: 50 });
    let seed = 7; const rnd = (k) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % k; };
    let worst = 0, total = 0, routed = 0;
    for (let i = 0; i < 200; i++) {
      const a = nodes[rnd(nodes.length)]; let b = nodes[rnd(nodes.length)]; if (b === a) b = nodes[(nodes.indexOf(a) + 7) % nodes.length];
      const t0 = performance.now(); const p = edgePath(a, b, { style: {} }, nodes); const dt = performance.now() - t0;
      total += dt; worst = Math.max(worst, dt);
      assert.ok(!pathHits(p.pts.slice(1, -1), blockers(a, b, nodes)), `${a.id} -> ${b.id} crosses a shape: ${JSON.stringify(p.pts)}`);
      if (pathHits(edgePath(a, b, { style: {} }).pts.slice(1, -1), blockers(a, b, nodes))) routed++;
    }
    assert.ok(routed > 20, `some connectors had to go around (${routed})`);
    assert.ok(total / 200 < 5, `one connector routes in a few ms on average (2 ms on an idle machine) (${(total / 200).toFixed(2)} ms, worst ${worst.toFixed(1)})`);
    // #135 review: no overlaps in tree, radial and circle; collapse on an inline board and with a comment; locked containers; embeds
    {
      const { boardSvg } = await import('../src/renderer/refs.js');
      const overlap = (ns) => ns.some((a, i) => ns.some((b, j) => j > i && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h));
      const wide = '```board\nr: rect\na: rect "a"\nb: rect "b"\na1: rect\nb1: rect\nr -> a\nr -> b\na -> a1\nb -> b1\n```\n\n<!-- board-view\na 400x60\nb 400x60\n-->\n';
      for (const engine of ['tree', 'radial', 'circle']) assert.ok(!overlap(loadBoard(edit(wide, [{ op: 'layout', engine, dir: 'TB' }])).model.nodes), `${engine}: wide parents do not overlap`);
      let fan = '```board\nhub: rect\n'; for (let i = 0; i < 24; i++) fan += `k${i}: rect\nhub -> k${i}\n`; fan += '```\n';
      assert.ok(!overlap(loadBoard(edit(fan, [{ op: 'layout', engine: 'radial' }])).model.nodes), 'radial: 24 children of one shape do not overlap');
      const squares = '```board\np: rect\nq: rect\n```\n\n<!-- board-view\np 300x300\nq 300x300\n-->\n';
      assert.ok(!overlap(loadBoard(edit(squares, [{ op: 'layout', engine: 'circle' }])).model.nodes), 'circle: two large squares do not overlap');
      // an inline board gets a view section when a container collapses, and keeps it collapsed
      const inl = edit('```board\ng: group @0,0 300x200\nx: rect in g @10,10\n```\n', [{ op: 'collapse', id: 'g' }]);
      assert.ok(inl.includes('\ng @0,0 300x200 collapsed\n'), inl); assert.equal(loadBoard(inl).model.nodes[0].collapsed, true);
      // expanding a line that only said collapsed keeps its comment
      assert.ok(edit('```board\ng: group\nx: rect in g\n```\n\n<!-- board-view\ng collapsed // keep me\n-->\n', [{ op: 'collapse', id: 'g', collapsed: false }]).includes('\ng // keep me\n'));
      // a locked container is not moved or resized by a layout, and what is in it stays inside it
      const lk = '```board\ng: group\nx: rect in g\ny: rect in g\nz: rect\nw: rect\nz -> w\n```\n\n<!-- board-view\ng @500,500 locked\n-->\n';
      for (const engine of ['dagre', 'circle']) {
        const before = loadBoard(lk).model, g0 = before.nodes.find((n) => n.id === 'g'), laid = applyOps(before, [{ op: 'layout', engine }]).model;
        const g1 = laid.nodes.find((n) => n.id === 'g'); assert.deepEqual([g1.x, g1.y, g1.w, g1.h, !!g1.sized], [500, 500, g0.w, g0.h, !!g0.sized], `${engine}: the locked container neither moves nor resizes`);
        const out = edit(lk, [{ op: 'layout', engine }]); assert.ok(out.includes('\ng @500,500 locked\n'), out);
        const L = Object.fromEntries(loadBoard(out).model.nodes.map((n) => [n.id, n]));
        for (const id of ['x', 'y']) assert.ok(L[id].x >= L.g.x && L[id].y >= L.g.y, `${engine}: ${id} is inside the locked container`);
      }
      // embeds: arrowheads, and a shape hidden in a collapsed container marks the container
      const emb = '```board\ng: group\nx: rect in g\nz: rect\nx -> z\n```\n\n<!-- board-view\ng @0,0 300x200 collapsed\nx @20,40\nz @500,40\n-->\n';
      const svg = boardSvg(emb, 'x');
      assert.match(svg, /marker-end="url\(#rm-arrow-e\)"/); assert.match(svg, /<marker id="rm-arrow-e"/);
      assert.match(svg, /class="ref-hit"/); assert.throws(() => boardSvg(emb, 'nope'), /no shape nope/);
      const ex = renderBoardSvg(loadBoard(emb).model, { ids: ['x'] });
      assert.match(ex, /collapsed with 1 shape inside/); assert.match(ex, /\+1/);
    }
    ok('board layout: engines (dagre, tree, radial, circle, grid), pinned shapes stay, collapse round-trips, 200 connectors routed around shapes');
  }
  {
    // the minimap: the board and the visible frame fit in the map; a click centres the view there at the same zoom
    const { minimapGeometry, viewAtMinimap } = await import('../src/renderer/board-minimap.js');
    const boxes = [{ x: 0, y: 0, w: 100, h: 50 }, { x: 900, y: 450, w: 100, h: 50, container: true }, { x: NaN, y: 0 }];
    const canvas = { w: 400, h: 300 }, map = { w: 180, h: 120 };
    const all = minimapGeometry(boxes, { x: 0, y: 0, k: 0.3 }, canvas, map);
    assert.equal(all.fits, true, 'the whole board on screen');
    const g = minimapGeometry(boxes, { x: 0, y: 0, k: 1 }, canvas, map);
    assert.equal(g.fits, false); assert.equal(g.rects.length, 2); assert.equal(g.rects[1].container, true);
    for (const b of [...g.rects, g.frame]) assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= map.w + 1e-9 && b.y + b.h <= map.h + 1e-9, JSON.stringify(b));
    // the frame is the canvas at board 0,0 to 400,300
    assert.ok(Math.abs(g.frame.w / g.frame.h - 400 / 300) < 1e-9);
    // a click on the far shape's centre puts that board point in the middle of the canvas
    const c = g.rects[1], v = viewAtMinimap(g, c.x + c.w / 2, c.y + c.h / 2, { x: 0, y: 0, k: 2 }, canvas);
    assert.equal(v.k, 2); assert.ok(Math.abs(950 * 2 + v.x - 200) < 1e-6 && Math.abs(475 * 2 + v.y - 150) < 1e-6, JSON.stringify(v));
    // a view far from every shape still shows its frame inside the map
    const off = minimapGeometry(boxes, { x: 5000, y: 5000, k: 1 }, canvas, map);
    assert.ok(off.frame.x >= 0 && off.frame.x + off.frame.w <= map.w + 1e-9 && off.frame.y >= 0 && off.frame.y + off.frame.h <= map.h + 1e-9);
    // a shape far smaller than a map pixel: its marker grows around its centre, so a click there centres the shape
    const tiny = minimapGeometry([{ x: 0, y: 0, w: 100, h: 100 }, { x: 1e6, y: 0, w: 100, h: 100 }], { x: 0, y: 0, k: 1 }, canvas, map);
    const tm = tiny.rects[1], tv = viewAtMinimap(tiny, tm.x + tm.w / 2, tm.y + tm.h / 2, { x: 0, y: 0, k: 1 }, canvas);
    assert.ok(Math.abs(1e6 + 50 + tv.x - 200) < 1, JSON.stringify(tv));
    ok('board minimap: shapes and the visible frame fit the map, a whole board on screen needs none, a click centres the view there');
  }
  // #109 notes, status and the diff between versions
  {
    const { diffBoards } = await import('../src/renderer/board-diff.js');
    const { boardIssues } = await import('../src/renderer/board-lint.js');
    const src = '---\ntitle: Pay\nboard:\n  version: 1\n---\n```board\na: rect "A"\nb: rect "B"\na -> b\n```\n\n## Notes\n\n  * [a] Keep me (decision)\n- [b] Why? (question)\n\nAfter the notes.\n';
    // a changed note rewrites only its line (bullet and indent stay); new notes follow the last; the block-form status
    const r = applyOps(loadBoard(src).model, [{ op: 'resolve_note', note: 2 }, { op: 'add_note', on: 'a', text: 'Owner?', kind: 'task', owner: 'bo' }, { op: 'set_status', status: 'approved' }]);
    const out = writeBoardDoc(parseBoardDoc(src), r.model);
    assert.equal(out, '---\ntitle: Pay\nboard:\n  version: 1\n  status: Approved\n---\n```board\na: rect "A"\nb: rect "B"\na -> b\n```\n\n## Notes\n\n  * [a] Keep me (decision)\n- [b] Why? (done)\n- [a] Owner? @bo (task)\n\nAfter the notes.\n');
    const undoOp = restoreOp(loadBoard(src).model, loadBoard(out).model);
    assert.equal(writeBoardDoc(parseBoardDoc(out), applyOps(loadBoard(out).model, [undoOp]).model), src, 'undo from the text gives back the exact bytes');
    assert.equal(writeBoardDoc(parseBoardDoc(src), applyOps(r.model, r.inverse).model), src, 'the inverse batch gives back the exact bytes');
    // remove_note drops its line; clearing the status drops its key; CRLF stays CRLF
    const crlf = src.replace(/\n/g, '\r\n');
    const gone = edit(crlf, [{ op: 'remove_note', note: 1 }, { op: 'set_status', status: 'Draft' }]);
    assert.ok(!gone.includes('Keep me') && gone.includes('\r\n  status: Draft\r\n') && !/[^\r]\n/.test(gone), JSON.stringify(gone));
    assert.equal(edit(gone, [{ op: 'set_status', status: null }]), crlf.replace('  * [a] Keep me (decision)\r\n', ''));
    // a ## Notes heading with no items yet, and an inline board: front matter, then notes
    assert.ok(edit('```board\na: rect\n```\n\n## Notes\n\nText.\n', [{ op: 'add_note', text: 'hi' }]).endsWith('## Notes\n\n- hi\n\nText.\n'));
    assert.equal(edit('```board\na: rect @0,0\n```\n', [{ op: 'set_status', id: 'a', status: 'Blocked' }, { op: 'set_status', status: 'In review' }]), '---\nboard: { status: In review }\n---\n```board\na: rect @0,0 {status: Blocked}\n```\n');
    assert.throws(() => edit(src, [{ op: 'set_status', status: 'Done' }]), /status is Draft, In review, Approved, Blocked/);
    assert.throws(() => edit(src, [{ op: 'add_note', text: 'two\nlines' }]), /one line/);
    // a note on a shape that is gone is linted; a status shows on the shape in the export
    const lint = loadBoard(src.replace('[b] Why?', '[zz] Why?'));
    assert.ok(boardIssues(lint.doc, lint.model).some((i) => i.code === 'note-missing-shape' && i.ids[0] === 'zz'));
    assert.match(renderBoardSvg(loadBoard('```board\na: rect {status: Approved}\n```\n').model), /class="b-status b-status-approved".*Approved/);
    // the diff: a label change on a connector without id, a note marked done, the board status
    const D = diffBoards(loadBoard(src).model, loadBoard(edit(src, [{ op: 'update_connector', from: 'a', to: 'b', label: 'next' }, { op: 'resolve_note', note: 1 }, { op: 'set_status', status: 'Blocked' }])).model);
    assert.deepEqual(D.changes.map((c) => c.type), ['connector', 'note-changed', 'board-status']);
    assert.deepEqual(D.changes[0].fields, ['label']);
    // the overlay's boxes: a removed auto shape has one once the old board is laid out; a move keeps the old size
    const old = loadBoard('```board\na: rect\ngone: rect\n```\n\n<!-- board-view\na @0,0 120x60\n-->\n').model; autoLayout(old);
    const D2 = diffBoards(old, loadBoard('```board\na: rect\n```\n\n<!-- board-view\na @300,0 200x90\n-->\n').model);
    assert.deepEqual(D2.changes.map((c) => c.type), ['moved', 'resized', 'removed']);
    assert.deepEqual(D2.changes[0].size, [120, 60]); assert.equal(D2.changes[2].box.length, 4);
    ok('board-md v1: notes and statuses round-trip (one line each, CRLF, block or inline front matter, undo to the same bytes); missing anchors linted; diff by kind');
  }
  // #109 renaming a shape id: connectors, shapes inside it and notes anchored to it follow; its line keeps its place
  // and comment; undo gives the text back byte for byte
  {
    const t = '# R\n\n```board\ng: group "G"\napi: rect "API" in g // keep\nc: rect "C" in api\ndb: cylinder "DB"\napi -> db "reads"\napi.right -> db =e1\n```\n\n<!-- board-view\napi @10,20 {fill: #eeeeee}\ne1 {route: curved}\n-->\n\n## Notes\n\n- [api] Check this (question)\n- [db, api] both\n';
    const doc = parseBoardDoc(t), m = boardModel(doc);
    const r = applyOps(m, [{ op: 'update', id: 'api', new_id: 'gateway' }]);
    const out = writeBoardDoc(doc, r.model);
    assert.equal(out, t.replace(/\bapi\b/g, 'gateway'));
    assert.equal(writeBoardDoc(parseBoardDoc(out), applyOps(r.model, r.inverse).model), t, 'undo restores the old id everywhere');
    for (const bad of ['db', 'e1', '9x', 'a b']) assert.throws(() => applyOps(m, [{ op: 'update', id: 'api', new_id: bad }]), /cannot be used/);
    assert.equal(writeBoardDoc(doc, applyOps(m, [{ op: 'update', id: 'api', new_id: 'api' }]).model), t, 'the same id changes nothing');
    ok('board-md v1: renaming a shape id carries its connectors, contents and notes, keeps its line and comment, and undoes exactly');
  }
  // #109 D2, Graphviz DOT and JSON Canvas: in, out, and back in with the same meaning (JSON Canvas also the same places)
  {
    const F = await import('../src/renderer/board-formats.js');
    const meaning = (m) => JSON.stringify([m.nodes.map((n) => [n.id, n.shape, n.label, n.parent || null]).sort(), m.edges.map((e) => [e.from, e.to, e.line, !!e.start, !!e.end, e.label || ''])]);
    const d2 = 'direction: down\n# comment\napi: "Orders API" {shape: rectangle}\ndb: Orders DB {shape: cylinder}\nbackend: Backend {\n  svc: Service\n  svc -> db: reads\n}\nuser: {shape: person}\nuser -> api: calls {style.stroke-dash: 3}\napi -> backend.svc\na -> b <- c\nx <-> y\nx -- z\napi.style.fill: red\n';
    const P = F.parseD2(d2);
    assert.equal(P.direction, 'TB');
    assert.deepEqual(P.nodes.filter((n) => n.parent).map((n) => [n.id, n.parent]), [['svc', 'backend'], ['db_2', 'backend']], 'a reference inside a container is relative to it');
    assert.deepEqual(P.edges.map((e) => [e.from, e.op, e.to, e.label]), [['svc', '->', 'db_2', 'reads'], ['user', '-->', 'api', 'calls'], ['api', '->', 'svc', ''], ['a', '->', 'b', ''], ['c', '->', 'b', ''], ['x', '<->', 'y', ''], ['x', '--', 'z', '']]);
    assert.equal(P.nodes.find((n) => n.id === 'user').shape, 'actor'); assert.ok(P.report.some((r) => /styles are not imported/.test(r.reason)));
    const B1 = F.boardFromImport(P, { title: 'D2' }).text, M1 = loadBoard(B1).model;
    assert.equal(meaning(loadBoard(F.boardFromImport(F.parseD2(F.boardToD2(M1).text)).text).model), meaning(M1), 'D2 out and back in keeps the meaning');
    assert.match(F.boardToD2(M1).text, /^direction: down\n/); assert.match(F.boardToD2(M1).text, /\nbackend\.svc -> backend\.db_2: "reads"\n/);
    const dot = 'strict digraph G {\n  rankdir=LR; // left to right\n  node [shape=box];\n  a [label="A\\nline"]; b;\n  subgraph cluster_x { label="X"; c [shape=cylinder]; }\n  a -> b -> c [label="go", style=dashed];\n  b -> a [dir=both];\n  c -> d [arrowhead=empty];\n  a:e -> d;\n  e [shape=ellipse, color=red];\n}\n';
    const Q = F.parseDot(dot);
    assert.equal(Q.direction, 'LR'); assert.deepEqual(Q.nodes.map((n) => [n.id, n.shape, n.label, n.parent]), [['a', 'rect', 'A\nline', null], ['b', 'rect', 'b', null], ['x', 'group', 'X', null], ['c', 'cylinder', 'c', 'x'], ['d', 'rect', 'd', null], ['e', 'ellipse', 'e', null]]);
    assert.deepEqual(Q.edges.map((e) => [e.from, e.op, e.to, e.label]), [['a', '-->', 'b', 'go'], ['b', '-->', 'c', 'go'], ['b', '<->', 'a', ''], ['c', '-|>', 'd', ''], ['a', '->', 'd', '']]);
    assert.ok(Q.report.some((r) => /ports/.test(r.reason)) && Q.report.some((r) => /color/.test(r.text)));
    const M2 = loadBoard(F.boardFromImport(Q).text).model;
    assert.equal(meaning(loadBoard(F.boardFromImport(F.parseDot(F.boardToDot(M2).text)).text).model), meaning(M2), 'DOT out and back in keeps the meaning');
    assert.match(F.boardToDot(M2).text, /subgraph "cluster_x" \{\n {4}label="X";/);
    const canvas = { nodes: [{ id: 'g1', type: 'group', x: 0, y: 0, width: 500, height: 300, label: 'Team' }, { id: '8af3', type: 'text', x: 20, y: 40, width: 200, height: 60, text: 'Hello', color: '4' }, { id: 'f', type: 'file', x: 600, y: 40, width: 200, height: 60, file: 'Notes/A.md' }, { id: 'l', type: 'link', x: 600, y: 200, width: 200, height: 60, url: 'https://example.com' }], edges: [{ id: 'e1', fromNode: '8af3', fromSide: 'right', toNode: 'f', toSide: 'left', label: 'see' }, { id: 'e2', fromNode: 'f', toNode: 'l', toEnd: 'none' }] };
    const C = F.parseCanvas(JSON.stringify(canvas));
    const B3 = F.boardFromImport(C, { title: 'Canvas' }).text, M3 = loadBoard(B3).model;
    const at = (id) => { const n = M3.nodes.find((x) => x.id === id); return [n.x, n.y, n.w, n.h, n.parent || null]; };
    assert.deepEqual([at('g1'), at('n_8af3'), at('f')], [[0, 0, 500, 300, null], [20, 40, 200, 60, 'g1'], [600, 40, 200, 60, null]]);
    assert.ok(B3.includes('n_8af3 -> f "see" =e1') && B3.includes('\ne1 from=right to=left\n') && B3.includes('f -- l'), B3);
    const out = JSON.parse(F.boardToCanvas(M3).text);
    assert.deepEqual(out.nodes.map((n) => [n.id, n.type, n.x, n.y, n.width, n.height]), [['g1', 'group', 0, 0, 500, 300], ['f', 'file', 600, 40, 200, 60], ['l', 'link', 600, 200, 200, 60], ['n_8af3', 'text', 20, 40, 200, 60]]);
    assert.deepEqual(out.edges, [{ id: 'e1', fromNode: 'n_8af3', toNode: 'f', fromSide: 'right', toSide: 'left', label: 'see' }, { id: 'e2', fromNode: 'f', toNode: 'l', toEnd: 'none' }]);
    assert.equal(F.boardToCanvas(loadBoard(F.boardFromImport(F.parseCanvas(F.boardToCanvas(M3).text)).text).model).text, F.boardToCanvas(M3).text, 'a canvas Folio wrote comes back byte for byte');
    assert.throws(() => F.parseCanvas('{"edges": []}'), /no nodes list/);
    assert.ok(F.boardToCanvas({ ...M3, drawings: [{}] }).warnings.some((w) => /freehand drawing/.test(w)), 'drawings are warned, not dropped silently');
    // a connector to a container goes to a node inside it, clipped at the cluster, and comes back to the container
    {
      const M = loadBoard('# C\n\n```board\ng: group "G"\nh: group "H" in g\nc: rect "C" in h\na: rect "A"\ne: group "E"\na -> g\ng -> a "back"\na -> e\n```\n').model;
      const D = F.boardToDot(M);
      assert.match(D.text, /^digraph "C" \{\n {2}compound=true;\n/); assert.ok(D.text.includes('  "a" -> "c" [lhead="cluster_g"];\n') && D.text.includes('  "c" -> "a" [ltail="cluster_g", label="back"];\n'), D.text);
      assert.ok(D.warnings.some((w) => /a -> e: a connector to an empty container/.test(w)) && !/"g" ->|-> "g"/.test(D.text));
      const back = F.parseDot(D.text);
      assert.deepEqual(back.edges.map((x) => [x.from, x.to, x.label]), [['a', 'g', ''], ['g', 'a', 'back']]); assert.ok(!back.report.some((r) => /lhead|ltail/.test(r.text)), JSON.stringify(back.report));
    }
    // Mermaid: a node first named outside any subgraph and then inside one belongs to it
    assert.equal(parseMermaid('flowchart LR\n  x --> a\n  subgraph S\n    a[A] --> b\n  end\n').nodes.find((n) => n.id === 'a').parent, 'S');
    // a connector matched by its =id follows the import's new ends
    {
      const { mergeOpsFromMermaid } = await import('../src/renderer/board-mermaid.js');
      const have = loadBoard('# E\n\n```board\na: rect "A"\nb: rect "B"\nc: rect "C"\na -> b =e1\n```\n').model;
      const ops = mergeOpsFromMermaid(have, { nodes: [], edges: [{ id: 'e1', from: 'a', to: 'c', op: '->', label: '' }], report: [] });
      assert.deepEqual(ops, [{ op: 'update_connector', id: 'e1', new_to: 'c' }]);
      assert.deepEqual(applyOps(have, ops).model.edges.map((x) => [x.id, x.from, x.to]), [['e1', 'a', 'c']]);
    }
    // DOT detection skips leading comments with a linear scan: inputs that made the old regex backtrack finish at once
    assert.equal(F.detectDiagram('/* a */\n// b\n# c\n  /* d\n e */ strict digraph G {a -> b}'), 'dot');
    for (const bad of ['/*' + '*//*'.repeat(100000), '//\n'.repeat(100000) + 'x', '/*'.repeat(100000), '# a\n/* b */'.repeat(50000) + 'graph']) {
      const t0 = performance.now(); assert.equal(F.detectDiagram(bad), null); assert.ok(performance.now() - t0 < 500, `detectDiagram took ${performance.now() - t0} ms`);
    }
    assert.equal(F.boardToDot(loadBoard('# Q\n\n```board\na: rect "say \\"hi\\""\n```\n').model).text.includes('"a" [label="say \\"hi\\""'), true, 'quotes are escaped');
    // a shape the import only names in a connection keeps its kind, label and container on merge (all formats)
    {
      const { mergeOpsFromMermaid } = await import('../src/renderer/board-mermaid.js');
      const have = loadBoard('# M\n\n```board\ng: group "G"\na: rect "A"\nb: diamond "Ok?" in g\n```\n').model;
      for (const p of [F.parseDot('digraph { a -> b; }'), F.parseD2('a -> b'), parseMermaid('flowchart LR\n  a --> b\n')]) assert.deepEqual(mergeOpsFromMermaid(have, p), [{ op: 'connect', from: 'a', to: 'b', arrow: '->' }]);
      assert.deepEqual(mergeOpsFromMermaid(have, F.parseDot('digraph { b [shape=box]; }')), [{ op: 'update', id: 'b', kind: 'rect', label: 'b', in: null }], 'a node statement is a declaration');
    }
    assert.deepEqual([d2, dot, JSON.stringify(canvas), 'flowchart LR\na-->b', 'just some prose.', '<svg></svg>'].map(F.detectDiagram), ['d2', 'dot', 'canvas', 'mermaid', null, 'svg']);
    ok('board-md v1: D2, Graphviz DOT and JSON Canvas import (with a report) and export; out and back in keeps the meaning, a canvas keeps places, sizes and sides');
  }
  // #110 draw.io and Excalidraw: in (with a report), out, and back in with the same meaning, places and sizes
  {
    const F = await import('../src/renderer/board-formats.js');
    const I = await import('../src/renderer/board-interop.js');
    const geo = (m) => JSON.stringify([m.nodes.map((n) => [n.id, n.shape, n.label, n.parent || null, n.x, n.y, n.w, n.h, n.style?.stroke || null]).sort(), m.edges.map((e) => [e.from, e.to, e.op, e.label || '', e.fromPort || null, e.toPort || null]), (m.drawings || []).map((d) => [d.kind, d.x, d.y, d.src])]);
    const xml = `<?xml version="1.0"?><mxfile host="drawio"><diagram id="p1" name="One"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="grp" value="Backend" style="swimlane;startSize=24;" vertex="1" parent="1"><mxGeometry x="100" y="100" width="300" height="200" as="geometry"/></mxCell>
<mxCell id="2" value="&lt;b&gt;Orders&lt;/b&gt;&lt;br&gt;API" style="rounded=1;whiteSpace=wrap;html=1;strokeColor=#ff0000;" vertex="1" parent="grp"><mxGeometry x="20" y="40" width="120" height="60" as="geometry"/></mxCell>
<object label="DB" link="https://example.com/db" owner="me" id="db"><mxCell style="shape=cylinder3;" vertex="1" parent="1"><mxGeometry x="500" y="140" width="80" height="80" as="geometry"/></mxCell></object>
<mxCell id="fn" value="Fn" style="shape=mxgraph.aws4.lambda;" vertex="1" parent="1"><mxGeometry x="500" y="300" width="60" height="60" as="geometry"/></mxCell>
<mxCell id="e1" value="" style="edgeStyle=orthogonalEdgeStyle;dashed=1;exitX=1;exitY=0.5;entryX=0;entryY=0.5;" edge="1" parent="1" source="2" target="db"><mxGeometry relative="1" as="geometry"/></mxCell>
<mxCell id="lab" value="reads" style="edgeLabel;" vertex="1" connectable="0" parent="e1"><mxGeometry x="-0.1" relative="1" as="geometry"/></mxCell>
<mxCell id="e2" style="endArrow=block;endFill=0;" edge="1" parent="1" source="fn" target="db"><mxGeometry relative="1" as="geometry"/></mxCell>
<mxCell id="e3" style="startArrow=diamondThin;startFill=0;endArrow=none;" edge="1" parent="1" source="db" target="grp"><mxGeometry relative="1" as="geometry"/></mxCell>
<mxCell id="loose" value="x" edge="1" parent="1" source="db"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel></diagram><diagram id="p2" name="Two"><mxGraphModel><root/></mxGraphModel></diagram></mxfile>`;
    const D = await I.readDrawio(xml);
    assert.deepEqual(D.nodes.map((n) => [n.id, n.shape, n.label, n.parent, n.x, n.y, n.w, n.h]), [['grp', 'swimlane', 'Backend', null, 100, 100, 300, 200], ['db', 'cylinder', 'DB', null, 500, 140, 80, 80], ['fn', 'rect', 'Fn', null, 500, 300, 60, 60], ['n_2', 'rounded', 'Orders\nAPI', 'grp', 120, 140, 120, 60]]);
    assert.deepEqual([D.nodes[3].style, D.nodes[1].data], [{ stroke: '#ff0000' }, { link: 'https://example.com/db' }]);
    assert.deepEqual(D.edges.map((e) => [e.from, e.op, e.to, e.label, e.fromPort || null, e.toPort || null, e.style?.route || null]), [['n_2', '-->', 'db', 'reads', 'right', 'left', 'orthogonal'], ['fn', '-|>', 'db', '', null, null, null], ['db', 'o--', 'grp', '', null, null, null]]);
    for (const re of [/1 more page is not imported/, /shape mxgraph\.aws4\.lambda drawn as a rectangle/, /loose end/, /custom properties/]) assert.ok(D.report.some((r) => re.test(r.reason)), `${re} in ${JSON.stringify(D.report)}`);
    // a compressed page (raw deflate of the URI-encoded model, base64) reads the same
    const model = xml.slice(xml.indexOf('<mxGraphModel>'), xml.indexOf('</mxGraphModel>') + 15);
    const packed = Buffer.from(await new Response(new Blob([encodeURIComponent(model)]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()).toString('base64');
    const Z = await I.readDrawio(`<mxfile><diagram id="z" name="Z">${packed}</diagram></mxfile>`);
    assert.deepEqual([Z.nodes, Z.edges], [D.nodes, D.edges], 'a compressed page reads like a plain one');
    // a compressed page is inflated up to a limit: a small deflate bomb is refused, not expanded
    await assert.rejects(I.readDrawio(`<mxfile><diagram id="z">${packed}</diagram></mxfile>`, { maxPage: 512 }), /expands to more than/);
    const bomb = Buffer.from(await new Response(new Blob([new Uint8Array(32 * 1024 * 1024)]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()).toString('base64');
    assert.ok(bomb.length < 100000); await assert.rejects(I.readDrawio(`<mxfile><diagram id="b">${bomb}</diagram></mxfile>`), /expands to more than 20 MB/);
    // a diamond start with an end arrow: aggregation kept, the end arrow reported (draw.io and Excalidraw)
    const dia = await I.readDrawio(xml.replace('startArrow=diamondThin;startFill=0;endArrow=none;', 'startArrow=diamondThin;startFill=0;endArrow=classic;'));
    assert.equal(dia.edges.find((e) => e.from === 'db').op, 'o--'); assert.ok(dia.report.some((r) => r.text === 'e3' && /end arrow of an aggregation/.test(r.reason)));
    // board → draw.io → board keeps meaning, places, sizes and colours; a file Folio wrote comes back byte for byte
    const B = loadBoard(F.boardFromImport(D, { title: 'Drawio' }).text).model;
    const out = I.boardToDrawio(B);
    assert.ok(out.text.startsWith('<mxfile host="Folio">') && out.text.includes('style="shape=cylinder3;whiteSpace=wrap;folio=cylinder;"') && out.text.includes('<UserObject id="db" label="DB" link="https://example.com/db">'), out.text);
    assert.ok(out.text.includes('value="Orders&#10;API"') && out.text.includes('parent="grp"><mxGeometry x="20" y="40" width="120" height="60"'), 'children are placed relative to their container');
    const B2 = loadBoard(F.boardFromImport(await I.readDrawio(out.text), { title: "Drawio" }).text).model;
    assert.equal(geo(B2), geo(B), 'draw.io out and back in keeps the board');
    assert.equal(I.boardToDrawio(B2).text, out.text);
    // a .drawio.svg: Folio's picture with the draw.io file inside
    const svg = I.drawioSvg('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>', out.text);
    assert.equal(F.detectDiagram(svg), 'drawio');
    assert.equal(geo(loadBoard(F.boardFromImport(await I.readDrawio(svg)).text).model), geo(B));
    await assert.rejects(I.readDrawio('<svg></svg>'), /carries no draw.io diagram/);
    await assert.rejects(I.readDrawio('<html></html>'), /no mxGraphModel/);
    // Terraform state (JSON): resources tagged by type, dependencies as connectors, round-trips through the board writer
    {
      const { parseTfstate } = await import('../src/renderer/board-terraform.js');
      const st = JSON.stringify({ version: 4, terraform_version: '1.9.0', serial: 1, resources: [
        { mode: 'managed', type: 'aws_vpc', name: 'main', provider: 'provider["registry.terraform.io/hashicorp/aws"]', instances: [{ attributes: {} }] },
        { mode: 'managed', type: 'aws_instance', name: 'web', instances: [{ dependencies: ['aws_vpc.main', 'aws_vpc.main', 'data.aws_ami.u', 'module.x'] }, { dependencies: [] }] },
        { mode: 'data', type: 'aws_ami', name: 'u', instances: [{}] }, { module: 'module.net', mode: 'managed', type: 'aws_subnet', name: 's', instances: [{ dependencies: ['module.net.aws_vpc.v'] }] }, { name: 'bad' }] });
      assert.equal(F.detectDiagram(st), 'tfstate');
      assert.equal(F.detectDiagram('{"resources":[]}'), null);
      const T = parseTfstate(st);
      assert.deepEqual(T.nodes.map((n) => [n.id, n.tags, n.shape]), [['aws_vpc_main', ['aws_vpc'], 'rect'], ['aws_instance_web', ['aws_instance'], 'rect'], ['data_aws_ami_u', ['aws_ami'], 'rounded'], ['module_net_aws_subnet_s', ['aws_subnet'], 'rect']]);
      assert.deepEqual(T.nodes[0].data, { type: 'aws_vpc', provider: 'aws' });
      assert.equal(T.nodes[1].data.instances, '2');
      assert.deepEqual(T.edges.map((e) => [e.from, e.to]), [['aws_instance_web', 'aws_vpc_main'], ['aws_instance_web', 'data_aws_ami_u']]);
      assert.equal(T.report.length, 3, 'a loose resource and two dependencies outside the state are listed');
      assert.throws(() => parseTfstate('{"a":1}'), /not Terraform state/);
      assert.throws(() => parseTfstate('nope'), /not valid JSON/);
      const text = F.boardFromImport(T, { title: 'Infra' }).text;
      assert.equal(edit(text, []), text, 'the imported board writes back unchanged');
      const m = loadBoard(text).model;
      const byId = (a, b) => (a[0] < b[0] ? -1 : 1);
      assert.deepEqual(m.nodes.map((n) => [n.id, n.tags.join(), n.data.type]).sort(byId), T.nodes.map((n) => [n.id, n.tags.join(), n.data.type]).sort(byId));
      assert.deepEqual(m.edges.map((e) => [e.from, e.to]).sort((a, b) => (a[1] < b[1] ? -1 : 1)), [['aws_instance_web', 'aws_vpc_main'], ['aws_instance_web', 'data_aws_ami_u']].sort((a, b) => (a[1] < b[1] ? -1 : 1)));
      // keyed modules, aliased providers, characters data cannot hold
      const K = parseTfstate(JSON.stringify({ serial: 1, resources: [{ module: 'module.net["a;b"]', mode: 'managed', type: 'aws_vpc', name: 'v', provider: 'provider["registry.terraform.io/hashicorp/aws"].east', instances: [{}] }, { module: 'module.net["a;b"]', mode: 'managed', type: 'aws_subnet', name: 's', instances: [{ dependencies: ['module.net.aws_vpc.v'] }] }] }));
      assert.equal(K.edges.length, 1); assert.equal(K.report.length, 0);
      assert.deepEqual([K.nodes[0].data.provider, K.nodes[0].data.module], ['aws', 'module.net["a b"]']);
      assert.doesNotThrow(() => F.boardFromImport(K, { title: 'k' }));
    }
    // BPMN 2.0 XML: in (kinds, lanes, flows, DI bounds), out, and back in with the same meaning
    {
      const { parseBpmn, boardToBpmn } = await import('../src/renderer/board-bpmn.js');
      const bx = `<?xml version="1.0"?><bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" id="d"><bpmn:process id="p"><bpmn:laneSet id="ls"><bpmn:lane id="ln" name="Sales"><bpmn:flowNodeRef>t1</bpmn:flowNodeRef></bpmn:lane></bpmn:laneSet>
<bpmn:startEvent id="s" name="Start"/><bpmn:userTask id="t1" name="Review &amp; sign"/><bpmn:exclusiveGateway id="g"/><bpmn:endEvent id="e" name="Done"/><bpmn:dataStoreReference id="ds" name="CRM"/><bpmn:textAnnotation id="an"><bpmn:text>note</bpmn:text></bpmn:textAnnotation>
<bpmn:sequenceFlow id="f1" sourceRef="s" targetRef="t1"/><bpmn:sequenceFlow id="f2" name="ok" sourceRef="t1" targetRef="g"/><bpmn:sequenceFlow id="f3" sourceRef="g" targetRef="e"/><bpmn:association id="as" sourceRef="an" targetRef="t1"/><bpmn:sequenceFlow id="bad" sourceRef="g" targetRef="nope"/></bpmn:process>
<bpmndi:BPMNDiagram id="di"><bpmndi:BPMNPlane id="pl" bpmnElement="p"><bpmndi:BPMNShape id="x" bpmnElement="t1"><dc:Bounds x="200" y="80" width="100" height="80"/></bpmndi:BPMNShape></bpmndi:BPMNPlane></bpmndi:BPMNDiagram></bpmn:definitions>`;
      assert.equal(F.detectDiagram(bx), 'bpmn');
      assert.equal(F.detectDiagram('<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"/>'), 'bpmn');
      const BP = parseBpmn(bx);
      assert.deepEqual(BP.nodes.map((n) => [n.id, n.shape, n.label, n.parent]), [['ln', 'swimlane', 'Sales', null], ['s', 'event-start', 'Start', null], ['t1', 'task', 'Review & sign', 'ln'], ['g', 'gateway', '', null], ['e', 'event-end', 'Done', null], ['ds', 'cylinder', 'CRM', null], ['an', 'note', 'note', null]]);
      assert.deepEqual([BP.nodes[2].x, BP.nodes[2].y, BP.nodes[2].w, BP.nodes[2].h, BP.nodes[1].x], [200, 80, 100, 80, undefined]);
      assert.deepEqual(BP.edges.map((e) => [e.from, e.op, e.to, e.label]), [['s', '->', 't1', ''], ['t1', '->', 'g', 'ok'], ['g', '->', 'e', ''], ['an', '..', 't1', '']]);
      assert.equal(BP.report.length, 1);
      assert.throws(() => parseBpmn('<x/>'), /not BPMN/);
      const bm = loadBoard(F.boardFromImport(BP, { title: 'Flow' }).text).model;
      const out = boardToBpmn(bm);
      assert.match(out.text, /<startEvent id="s" name="Start"\/>/);
      assert.match(out.text, /<lane id="ln" name="Sales">/);
      const bm2 = loadBoard(F.boardFromImport(parseBpmn(out.text), { title: 'Flow' }).text).model;
      // shapes without bounds were laid out on export: the second import has the places the file gave, the rest is the same
      assert.deepEqual(bm2.nodes.map((n) => [n.id, n.shape, n.label, n.parent || null]).sort(), bm.nodes.map((n) => [n.id, n.shape, n.label, n.parent || null]).sort());
      assert.deepEqual(bm2.nodes.find((n) => n.id === 't1').x, 200);
      const lines = (t) => t.split('\n').sort();
      assert.deepEqual(lines(boardToBpmn(bm2).text), lines(out.text));
      // a message flow (dashed with an end) goes in a collaboration; a kind BPMN lacks is a task, with a warning
      const mf = boardToBpmn({ ...bm, nodes: [...bm.nodes, { id: 'r', shape: 'rect', label: 'R', x: 0, y: 0, w: 10, h: 10 }], edges: [...bm.edges, { from: 'e', to: 'r', op: '-->', line: 'dashed', end: 'arrow', label: 'msg' }] });
      assert.match(mf.text, /<collaboration[\s\S]*<messageFlow[^>]*sourceRef="e" targetRef="r"/);
      assert.deepEqual(mf.warnings, ['r: rect drawn as a task']);
      const dsE = boardToBpmn({ ...bm, edges: [...bm.edges, { from: 't1', to: 'ds', op: '->', line: 'solid', end: 'arrow' }] }).text;
      assert.match(dsE, /<association id="[^"]+" sourceRef="t1" targetRef="ds"\/>/);
      assert.ok(!/flowNodeRef>(ds|an)</.test(dsE));
    }
    // Visio (.vsdx): a zip of XML parts; shapes (kind kept), glued connectors, arrows and dashes survive a round trip
    {
      const { parseVsdx, boardToVsdx } = await import('../src/renderer/board-vsdx.js');
      const { loadBoard } = await import('../src/renderer/board-doc.js');
      const mod = loadBoard(F.boardFromImport({ direction: 'LR', report: [], nodes: [
        { id: 'a', shape: 'diamond', label: 'Start', x: 10, y: 20, w: 120, h: 60 }, { id: 'b', shape: 'rect', label: 'Next & <end>', x: 300, y: 200, w: 100, h: 50 }, { id: 'c', shape: 'rect', label: 'Lonely', x: 0, y: 400, w: 120, h: 60 }],
      edges: [{ from: 'a', to: 'b', op: '->', label: 'go' }, { from: 'b', to: 'c', op: '..', label: '', start: null, end: null }] }, { title: 'V' }).text).model;
      const out = await boardToVsdx(mod);
      assert.equal(out.bytes[0], 0x50, 'a zip');
      const back = await parseVsdx(out.bytes);
      assert.deepEqual(back.nodes.map((n) => [n.id, n.shape, n.label, n.x, n.y, n.w, n.h]), mod.nodes.map((n) => [n.id, n.shape, n.label, n.x, n.y, n.w, n.h]));
      assert.deepEqual(back.edges.map((e) => [e.from, e.to, e.op, e.label]), [['a', 'b', '->', 'go'], ['b', 'c', '..', '']]);
      const again = await parseVsdx((await boardToVsdx(loadBoard(F.boardFromImport(back, { title: 'V' }).text).model)).bytes);
      assert.deepEqual(again.edges.map((e) => [e.from, e.to, e.op]), back.edges.map((e) => [e.from, e.to, e.op]));
      // a label the board ops would refuse (backslash) is cleaned, so one shape cannot abort the whole merge
      const odd = await parseVsdx((await boardToVsdx({ ...mod, nodes: mod.nodes.map((n) => (n.id === 'c' ? { ...n, label: 'C:\\Temp' } : n)) })).bytes);
      assert.equal(odd.nodes.find((n) => n.id === 'c').label, 'C:/Temp');
      await assert.rejects(() => parseVsdx(new Uint8Array([1, 2, 3])), /not a Visio file/);
      const JSZip = (await import('jszip')).default, z = new JSZip();
      z.file('x.txt', 'hi');
      await assert.rejects(async () => parseVsdx(await z.generateAsync({ type: 'uint8array' })), /not Visio/);
    }
    // Excalidraw: shapes with bound text, bound arrows, frames, freehand
    const base = { angle: 0, strokeColor: '#1e1e1e', backgroundColor: 'transparent', isDeleted: false, groupIds: [] };
    const scene = { type: 'excalidraw', version: 2, elements: [
      { ...base, id: 'fr', type: 'frame', x: 0, y: 0, width: 400, height: 300, name: 'Team' },
      { ...base, id: 'r1', type: 'rectangle', x: 20, y: 40, width: 160, height: 80, roundness: { type: 3 }, frameId: 'fr', backgroundColor: '#ffec99', boundElements: [{ id: 't1', type: 'text' }] },
      { ...base, id: 't1', type: 'text', x: 30, y: 60, width: 100, height: 25, text: 'Hello', originalText: 'Hello', containerId: 'r1' },
      { ...base, id: 'el', type: 'ellipse', x: 500, y: 40, width: 100, height: 100, strokeColor: '#e03131' },
      { ...base, id: 'note', type: 'text', x: 500, y: 200, width: 80, height: 25, text: 'free text' },
      { ...base, id: 'a1', type: 'arrow', x: 180, y: 80, width: 320, height: 10, points: [[0, 0], [320, 10]], startBinding: { elementId: 'r1' }, endBinding: { elementId: 'el' }, startArrowhead: null, endArrowhead: 'triangle_outline', strokeStyle: 'dashed' },
      { ...base, id: 'at', type: 'text', x: 300, y: 70, width: 40, height: 25, text: 'is a', containerId: 'a1' },
      { ...base, id: 'f1', type: 'freedraw', x: 50, y: 400, width: 30, height: 10, points: [[0, 0], [10, 5], [30, 10]], strokeWidth: 2 },
      { ...base, id: 'l1', type: 'arrow', x: 0, y: 500, width: 50, height: 0, points: [[0, 0], [50, 0]], groupIds: ['g'] },
      { ...base, id: 'img', type: 'image', x: 700, y: 0, width: 50, height: 50 },
      { ...base, id: 'gone', type: 'rectangle', x: 0, y: 0, width: 5, height: 5, isDeleted: true },
    ] };
    const X = I.parseExcalidraw(JSON.stringify(scene));
    assert.deepEqual(X.nodes.map((n) => [n.id, n.shape, n.label, n.parent, n.x, n.y, n.w, n.h]), [['fr', 'frame', 'Team', null, 0, 0, 400, 300], ['el', 'ellipse', '', null, 500, 40, 100, 100], ['note', 'text', 'free text', null, 500, 200, 80, 25], ['img', 'rect', '', null, 700, 0, 50, 50], ['r1', 'rounded', 'Hello', 'fr', 20, 40, 160, 80]]);
    assert.deepEqual([X.nodes[4].style, X.nodes[1].style], [{ fill: '#ffec99' }, { stroke: '#e03131' }]);
    assert.deepEqual(X.edges, [{ from: 'r1', to: 'el', op: '..|>', label: 'is a', id: 'a1' }]);
    assert.deepEqual(X.drawings.map((d) => [d.id, d.x, d.y, d.src]), [['f1', 50, 400, 'M0,0 l10,5 20,5'], ['l1', 0, 500, 'M0,0 l50,0']]);
    for (const re of [/image is drawn as an empty rectangle/, /not bound to two shapes/, /groups have no box/]) assert.ok(X.report.some((r) => re.test(r.reason)), `${re} in ${JSON.stringify(X.report)}`);
    assert.throws(() => I.parseExcalidraw('{"type":"excalidraw"}'), /no elements list/);
    // board → Excalidraw → board keeps shapes, connectors and pen strokes; a scene Folio wrote comes back byte for byte
    const XB = loadBoard(F.boardFromImport(X, { title: 'Ex' }).text).model;
    assert.equal(XB.drawings.length, 2, 'freehand arrives in the pen layer');
    const xs = I.boardToExcalidraw(XB), sc = JSON.parse(xs.text);
    assert.equal(sc.type, 'excalidraw'); assert.ok(sc.elements.find((e) => e.id === 'r1').boundElements.some((b) => b.type === 'text'));
    const arrow = sc.elements.find((e) => e.type === 'arrow');
    assert.deepEqual([arrow.startBinding.elementId, arrow.endBinding.elementId, arrow.endArrowhead, arrow.strokeStyle, arrow.points[0], arrow.x], ['r1', 'el', 'triangle_outline', 'dashed', [0, 0], 180]);
    const XB2 = loadBoard(F.boardFromImport(I.parseExcalidraw(xs.text)).text).model;
    assert.equal(geo(XB2), geo(XB), 'Excalidraw out and back in keeps the board');
    assert.equal(I.boardToExcalidraw(XB2).text, xs.text);
    // label elements never take an id the scene already uses (a shape named a_label, an arrow, another label)
    {
      const CB = loadBoard('# L\n\n```board\na: rect "A"\na_label: rect "B"\na -> a_label "go" =a_label_2\n```\n').model;
      const ids = JSON.parse(I.boardToExcalidraw(CB).text).elements.map((e) => e.id);
      assert.equal(new Set(ids).size, ids.length, ids.join(' ')); assert.deepEqual(ids, ['a', 'a_label_3', 'a_label', 'a_label_label', 'a_label_2', 'a_label_2_label']);
    }
    // a board of pen strokes alone still makes a scene (Excalidraw holds freehand)
    assert.deepEqual(JSON.parse(I.boardToExcalidraw({ ...XB, nodes: [], edges: [] }).text).elements.map((e) => e.type), ['freedraw', 'freedraw']);
    // a dotted arrow has no board equivalent: drawn dashed, and the report says so
    const dotted = I.parseExcalidraw({ elements: [...scene.elements.filter((e) => e.id !== 'a1'), { ...scene.elements.find((e) => e.id === 'a1'), strokeStyle: 'dotted' }] });
    const comp = I.parseExcalidraw({ elements: [...scene.elements.filter((e) => e.id !== 'a1'), { ...scene.elements.find((e) => e.id === 'a1'), startArrowhead: 'diamond', endArrowhead: 'arrow', strokeStyle: 'solid' }] });
    assert.equal(comp.edges[0].op, '*--'); assert.ok(comp.report.some((r) => r.text === 'a1' && /end arrow of an aggregation/.test(r.reason)));
    // a Folio board merged from its SVG brings tags, data, member lines, connector ports and style, and its drawings
    {
      const { importFromBoard, mergeOpsFromMermaid } = await import('../src/renderer/board-mermaid.js');
      const src = loadBoard('# S\n\n```board\nc: class "Order" #core {owner: me} [\n  +id: int\n]\nd: rect "D"\nc.right -> d #flow {kind: calls}\n```\n').model;
      const withPen = applyOps(src, [{ op: 'draw', kind: 'pen', id: 'p1', x: 5, y: 6, src: 'M0,0 l4,2', style: { stroke: '#ff0000' } }]).model;
      const empty = loadBoard('# E\n\n```board\n```\n').model;
      const got = applyOps(empty, mergeOpsFromMermaid(empty, importFromBoard(withPen))).model;
      const c = got.nodes.find((n) => n.id === 'c');
      assert.deepEqual([c.tags, c.data, c.body], [['core'], { owner: 'me' }, ['+id: int']]);
      assert.deepEqual([got.edges[0].fromPort, got.edges[0].tags, got.edges[0].data], ['right', ['flow'], { kind: 'calls' }]);
      assert.deepEqual(got.drawings.map((d) => [d.id, d.kind, d.x, d.y, d.src, d.style.stroke]), [['p1', 'pen', 5, 6, 'M0,0 l4,2', '#ff0000']]);
    }
    assert.equal(dotted.edges[0].op, '..|>'); assert.ok(dotted.report.some((r) => r.text === 'a1' && /dotted arrow is drawn dashed/.test(r.reason)));
    // HTML labels: markup goes in one scan, so nested or broken tags cannot leave a tag behind
    for (const [html, text] of [['<scr<script>ipt>alert(1)</script>', 'ipt>alert(1)'], ['<b>a</b><br>b<div>c</div>', 'a\nbc'], ['x<<img src=x onerror=1>>y', 'x>y'], ['a<script', 'a'], ['&lt;b&gt; &amp; 1', '<b> & 1']]) assert.equal(I.htmlText(html), text, html);
    for (const p of ['<scr<script>ipt>', '<<script>script>', '<sc<!-- -->ript>', '<</script>/script>']) assert.ok(!/<\s*\/?\s*script/i.test(I.htmlText(p)), p);
    const evil = await I.readDrawio('<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="v" value="&lt;scr&lt;script&gt;ipt&gt;x" style="html=1;" vertex="1" parent="1"><mxGeometry width="80" height="40" as="geometry"/></mxCell></root></mxGraphModel>');
    assert.equal(evil.nodes[0].label, 'ipt>x');
    assert.deepEqual(I.penPoints('M0,0 l10,5 20,5 L3-4'), [[0, 0], [10, 5], [30, 10], [3, -4]]);
    assert.deepEqual([JSON.stringify(scene), xml, out.text].map(F.detectDiagram), ['excalidraw', 'drawio', 'drawio']);
    // the XML reader scans linearly: inputs built to make a regex backtrack finish at once
    for (const bad of ['<a ' + 'b="'.repeat(100000), '<!--'.repeat(100000), '<a b=' + "'".repeat(100000), '<'.repeat(100000), '&#'.repeat(100000) + ';']) {
      const t0 = performance.now(); I.parseXml(bad); assert.ok(performance.now() - t0 < 500, `parseXml took ${performance.now() - t0} ms`);
    }
    ok('board-md v1: draw.io (.drawio, compressed, .drawio.svg) and Excalidraw import with a report and export; out and back in keeps shapes, places, connectors and pen strokes');
  }
  // #363 board follow-ups: heads, nesting, labels, comments, pen paths
  {
    const I = await import('../src/renderer/board-interop.js');
    const C = await import('../src/renderer/board-core.js');
    const { parseBoardDoc, boardModel, writeBoardDoc, loadBoard } = await import('../src/renderer/board-doc.js');
    const { applyOps } = await import('../src/renderer/board-ops.js');
    const { boardFromMermaid, boardToMermaid } = await import('../src/renderer/board-mermaid.js');
    const { structureOf } = await import('../src/renderer/board-sequence.js');
    const edit = (text, ops) => { const doc = parseBoardDoc(text); return writeBoardDoc(doc, applyOps(boardModel(doc), ops).model); };
    // sequence: an empty fragment written inside the last slot of its parent stays inside it, through Mermaid and through the op
    const nestedMm = 'sequenceDiagram\n  A->>B: hi\n  loop x\n    B->>A: m\n    opt y\n    end\n  end\n';
    const nested = boardFromMermaid(nestedMm, {}).text;
    assert.ok(nested.includes('loop "x"\nB ->> A "m"\nopt "y"\nend\nend\n'), nested);
    assert.deepEqual(structureOf(loadBoard(nested).model).fragments.map((f) => [f.kind, f.depth]), [['loop', 0], ['opt', 1]]);
    // two fragments over the same range are accepted by the op and nest in the order given
    const plain = '```board\nu: lifeline\na: lifeline\nu ->> a "one"\na ->> a "two"\n```\n';
    assert.ok(edit(plain, [{ op: 'sequence', fragments: [{ kind: 'loop', from: 1, to: 2 }, { kind: 'opt', from: 1, to: 2 }] }]).includes('loop\nopt\nu ->> a "one"\na ->> a "two"\nend\nend\n'));
    // Mermaid: wrapping quotes of a fragment or branch label survive, a backslash stays in a title and a description
    const q = boardFromMermaid('sequenceDiagram\n  title a\\b\n  A->>B: hi\n  alt "yes"\n    B->>A: m\n  else "no"\n    B->>A: n\n  end\n', {}).text;
    assert.ok(q.includes('# a\\b') && q.includes('alt "\\"yes\\""') && q.includes('else "\\"no\\""'), q);
    const mm = boardToMermaid(loadBoard(q).model).text; assert.ok(mm.includes('alt "yes"') && mm.includes('else "no"'), mm);
    // anchoring a directive inside a fan-out line keeps the indent of its connectors and a comment written with no space before it
    const fan = '```board\na: lifeline\nb: lifeline\nc: lifeline\n  a ->> b, c//note\n```\n';
    assert.equal(edit(fan, [{ op: 'sequence', fragments: [{ kind: 'loop', from: 1, to: 1 }] }]), '```board\na: lifeline\nb: lifeline\nc: lifeline\nloop\n  a ->> b\nend\n  a ->> c//note\n```\n');
    assert.equal(edit(fan, [{ op: 'sequence', fragments: [] }]), fan, 'nothing to change, nothing rewritten');
    // pen paths: a leading or trailing dot is a number; the Excalidraw export reads the path as the canvas does
    assert.deepEqual(C.penPaths('M.5.5L100.,0 l.5-.5'), [[[0.5, 0.5], [100, 0], [100.5, -0.5]]]);
    assert.deepEqual(I.penPoints('M.5.5 l10.,5.'), [[0.5, 0.5], [10.5, 5.5]]);
    const pen = { direction: null, settings: {}, nodes: [], edges: [], drawings: [{ id: 'p1', kind: 'pen', x: 10, y: 20, src: 'M.5.5 l10.,5' }] };
    const ex = JSON.parse(I.boardToExcalidraw(pen).text).elements.find((x) => x.id === 'p1');
    assert.deepEqual(ex.points.map((p) => p.map((v) => Math.round(v * 10) / 10)), [[0, 0], [10, 5]], JSON.stringify(ex.points));
    // an embedded board draws its container shapes first, the sequence frames over them
    const { boardSvg } = await import('../src/renderer/refs.js');
    const svg = boardSvg('```board\nu: lifeline\nv: lifeline\ng: group "Group"\nu ->> v "go"\nloop "x"\nv -->> u "back"\nend\n```\n');
    assert.ok(svg.includes('b-seq-frame') && svg.indexOf('Group') > -1 && svg.indexOf('Group') < svg.indexOf('b-seq-frame'), 'containers are drawn before the sequence frames');
    // a `//` inside a quoted label is not a comment: a split fan-out line does not copy it onto the last connector
    const qfan = '```board\na: lifeline\nb: lifeline\nc: lifeline\n  a ->> b, c "x // y"\n```\n';
    const qout = edit(qfan, [{ op: 'sequence', fragments: [{ kind: 'loop', from: 1, to: 1 }] }]);
    assert.equal(qout, '```board\na: lifeline\nb: lifeline\nc: lifeline\nloop\n  a ->> b "x // y"\nend\n  a ->> c "x // y"\n```\n');
    // hostile pen paths read fast
    for (const hostile of ['M' + '1'.repeat(50000) + 'x', 'M1' + ' '.repeat(50000) + 'x', 'M' + '1.'.repeat(30000), 'M1' + ' ,'.repeat(30000) + 'x']) { const t1 = Date.now(); C.penPaths(hostile); assert.ok(Date.now() - t1 < 1000, 'a hostile path reads in linear time'); }
    // pen paths with trailing and leading dots are kept byte for byte by a board, and a long digit run reads fast
    const dots = '```board\na: rect\n```\n\n<!-- board-view\npen p1 @10,10 "M.5.5 L100.,0 l.5-.5"\n-->\n';
    assert.equal(edit(dots, [{ op: 'update', id: 'a', label: 'A' }]).includes('pen p1 @10,10 "M.5.5 L100.,0 l.5-.5"'), true);
    { const t0 = Date.now(); C.penPaths('M' + '1'.repeat(20000) + ' 1'); assert.ok(Date.now() - t0 < 500, 'no catastrophic backtracking'); }
    const acc = boardFromMermaid('sequenceDiagram\n  accDescr: x\\y\n  A->>B: hi\n  alt #92;z\n    B->>A: m\n  end\n', {}).text;
    assert.ok(acc.includes('x\\y') && acc.includes('alt "/z"'), acc);
    ok('board-md v1: follow-ups of #363: draw.io heads, nested empty fragments, fragment label quotes, fan-out anchors, pen paths and embeds');
  }
  }
}

// 3D models (#94): `::: model` objects, lossless and editable one line at a time (the poster stands in for them in exports: slides-model-ui test)
{
  const { parseOrbit, formatOrbit } = await import('../src/renderer/slides-model-core.js');
  const src = '---\nmarp: true\n---\n\n# Robot\n\n::: model #model-1 src=.asset/1a2b3c4d-robot.glb poster=.asset/5e6f7a8b-robot-poster.png orbit=-35.5,12,0.8 autorotate=true alt="A small robot" x=120 y=180 w=640 h=420 :::\n\nText after the model.\n\n---\n\n# Second\n\n::: model #model-2 src=".asset/aa11bb22-two words.gltf" x=1 y=2 w=300 h=200 :::\n\n<!-- a comment -->\n';
  const fmM = parseFrontmatter(src);
  assert.equal(joinDeck(fmM.raw, splitSlides(fmM.body)), src); ok('a deck with 3D model objects round-trips byte for byte');
  const dm = parseDeck(src); const objs = dm.slides[0].objects; assert.deepEqual(objs.map((o) => o.kind), ['model']);
  assert.deepEqual([objs[0].id, objs[0].attrs.src, objs[0].attrs.poster, objs[0].attrs.orbit, objs[0].attrs.autorotate, objs[0].attrs.alt], ['model-1', '.asset/1a2b3c4d-robot.glb', '.asset/5e6f7a8b-robot-poster.png', '-35.5,12,0.8', 'true', 'A small robot']);
  assert.deepEqual(geometry(objs[0]), { ...geometry(objs[0]), x: 120, y: 180, w: 640, h: 420 }); assert.equal(dm.slides[1].objects[0].attrs.src, '.asset/aa11bb22-two words.gltf'); ok('src, poster, orbit, autorotate, alt and the box are read; a quoted name with spaces too');
  const chunk0 = splitSlides(fmM.body)[0];
  const turned = setObjectAttrs(chunk0, 'model-1', { orbit: formatOrbit({ az: 10, el: 20, dist: 1.5 }), poster: '.asset/99887766-robot-view.png' });
  assert.equal(chunk0.split('\n').filter((l, i) => l !== turned.split('\n')[i]).length, 1); assert.match(turned, /orbit=10,20,1\.5/); assert.match(turned, /poster=\.asset\/99887766-robot-view\.png/); assert.match(turned, /autorotate=true alt="A small robot" x=120/);
  assert.equal(setObjectAttrs(turned, 'model-1', { orbit: null }).includes('orbit='), false); ok('turning the model changes only its own line; a cleared orbit leaves no trace');
  assert.deepEqual(parseOrbit(parseDeck(joinDeck(fmM.raw, [turned, ...splitSlides(fmM.body).slice(1)])).slides[0].objects[0].attrs.orbit), { az: 10, el: 20, dist: 1.5 });
}
// hand-drawn board look: render only, deterministic, nothing written to the file
{
  const { loadBoard } = await import('../src/renderer/board-doc.js');
  const { renderBoardSvg, sourceFromSvg } = await import('../src/renderer/board-render.js');
  const src = '```board\na: rect "A"\nb: rect "B"\na -> b\n```\n';
  const { model } = loadBoard(src);
  const plain = renderBoardSvg(model, { source: src }), a = renderBoardSvg(model, { source: src, sketch: true }), b = renderBoardSvg(model, { source: src, sketch: true });
  assert.equal(a, b); assert.doesNotMatch(plain, /b-sketch/);
  assert.match(a, /<svg [^>]*class="b-sketch"/); assert.match(a, /<filter id="b-sketch" filterUnits="userSpaceOnUse"[^>]*>.*seed="7"/); // user-space region: a flat horizontal or vertical line has an empty bounding box and must not vanish
   assert.match(a, /\.b-sketch \.b-shape[^}]*filter:url\(#b-sketch\)/);
  assert.equal(sourceFromSvg(a), src); ok('the hand-drawn export is deterministic, styled in the SVG itself and embeds the unchanged board source');
}
// board render features (#109): line jumps, flow, label place, start/end labels, port points, inline Markdown, placeholders, tooltips
{
  const { parseBoardDoc, boardModel, writeBoardDoc, loadBoard } = await import('../src/renderer/board-doc.js');
  const { applyOps } = await import('../src/renderer/board-ops.js');
  const { renderBoardSvg, inlineRuns, fillPlaceholders, FLOW_CSS } = await import('../src/renderer/board-render.js');
  const src = '# X\n\n```board\na: rect "A" {owner: ann; tooltip: Owned by %owner%}\nb: rect "B"\nc: rect "C"\nd: rect "D"\na -> b "**go** to %id%" =e1 {startLabel: 1; endLabel: n}\nc -> d =e2\n```\n\n<!-- board-view\na @0,0 100x60\nb @300,0 100x60\nc @150,-100 100x60\nd @150,100 100x60\ne1 {jumps; flow; underline} from=0.25,1 to=left labelat=0.35\ne2 {route: straight}\n-->\n';
  const doc = parseBoardDoc(src), model = boardModel(doc);
  assert.equal(writeBoardDoc(doc, model), src); // opening writes nothing
  const e1 = model.edges.find((e) => e.id === 'e1');
  assert.deepEqual([e1.fromPort, e1.toPort, e1.labelAt, e1.style.jumps, e1.style.flow, e1.style.underline, e1.data.startLabel], ['0.25,1', 'left', 0.35, true, true, true, '1']);
  ok('a view line with a fraction port, labelat, and jumps/flow/underline flags reads and round-trips byte for byte');
  const edit = (ops) => writeBoardDoc(doc, applyOps(boardModel(doc), ops).model);
  const moved = edit([{ op: 'update_connector', id: 'e1', labelAt: 0.8 }]);
  assert.equal(moved.split('\n').filter((l, i) => l !== src.split('\n')[i]).length, 1); assert.match(moved, /e1 \{jumps; flow; underline\} from=0\.25,1 to=left labelat=0\.8\n/);
  assert.equal(edit([{ op: 'update_connector', id: 'e1', labelAt: null }]).includes('labelat'), false);
  assert.match(edit([{ op: 'update_connector', id: 'e2', fromPort: '0.5,0', labelAt: 0.5 }]), /\ne2 \{route: straight\} from=0\.5,0 labelat=0\.5\n/);
  assert.throws(() => applyOps(boardModel(doc), [{ op: 'update_connector', id: 'e1', labelAt: 2 }]), /labelAt/);
  assert.throws(() => applyOps(boardModel(doc), [{ op: 'update_connector', id: 'e1', fromPort: '1.5,0' }]), /port/);
  assert.match(edit([{ op: 'update_connector', id: 'e2', style: { flow: true, jumps: true } }]), /\ne2 \{route: straight; flow; jumps\}\n/);
  ok('update_connector sets labelAt and fraction ports (one line changes) and refuses a value outside 0..1');
  // inline form: a fraction port moves the layout to a view section (the code line has no place for it)
  const inl = '```board\na: rect "A" @0,0\nb: rect "B" @200,0\na -> b =e1\n```\n', idoc = parseBoardDoc(inl);
  const iw = writeBoardDoc(idoc, applyOps(boardModel(idoc), [{ op: 'update_connector', id: 'e1', fromPort: '0.5,1' }]).model);
  assert.match(iw, /e1 [^\n]*from=0\.5,1/); assert.equal(parseBoardDoc(iw).errors.length, 0); assert.equal(boardModel(parseBoardDoc(iw)).edges[0].fromPort, '0.5,1');
  ok('a fraction port on an inline board separates its layout and reads back');
  // rendering
  const svg = renderBoardSvg(loadBoard(src).model);
  assert.match(svg, /<tspan font-weight="600">go<\/tspan>/); assert.match(svg, /to e1/); assert.match(svg, /<title>Owned by ann<\/title>/); assert.match(svg, /text-decoration="underline"/);
  assert.ok(svg.includes(FLOW_CSS) && /class="b-edge-line b-flow"/.test(svg)); assert.match(svg, />1<\/text>/); assert.match(svg, />n<\/text>/);
  assert.equal(renderBoardSvg(loadBoard(src).model), svg); // deterministic
  const plain = renderBoardSvg(loadBoard('```board\na: rect "A" @0,0\nb: rect "B" @200,0\na -> b "x*y 50% a_b_c"\n```\n').model);
  assert.ok(!plain.includes('b-flow') && !plain.includes('keyframes') && !plain.includes('<title>A') && plain.includes('x*y 50% a_b_c')); ok('a board without these features draws as before (no flow rule, plain text kept)');
  // line jumps: the later connector hops over the one it crosses; the earlier is a plain line
  const x = '```board\na: rect "A"\nb: rect "B"\nc: rect "C"\nd: rect "D"\na -> b =h\nc -> d =v\n```\n\n<!-- board-view\na @0,100 60x40\nb @400,100 60x40\nc @200,0 60x40\nd @200,300 60x40\nh {route: straight}\nv {route: straight; jumps}\n-->\n';
  const jx = renderBoardSvg(loadBoard(x).model), noj = renderBoardSvg(loadBoard(x.replace('; jumps', '')).model);
  assert.match(jx, /d="M230,40 L230,114 A6,6 0 0 1 230,126 L230,300"/); assert.ok(!noj.includes(' A6,6')); ok('line jumps: a connector with jumps hops over a crossing one at a right angle; without the flag nothing changes');
  // inline Markdown and placeholders
  assert.equal(inlineRuns('plain 2*3 and a_b'), null); assert.equal(inlineRuns('x * y * z'), null);
  assert.deepEqual(inlineRuns('a **b** _c_ ++d++ `e` [f](https://x.org)').filter((r) => r.t.trim()).map((r) => [r.t, !!r.b, !!r.i, !!r.u, !!r.code, r.href || '']), [['a ', false, false, false, false, ''], ['b', true, false, false, false, ''], ['c', false, true, false, false, ''], ['d', false, false, true, false, ''], ['e', false, false, false, true, ''], ['f', false, false, true, false, 'https://x.org']]);
  assert.equal(inlineRuns('[ref](https://example.org/a_(b))').find((r) => r.href).href, 'https://example.org/a_(b)'); // balanced parentheses stay in the address
  assert.equal(inlineRuns('[ref](https://example.org/a_(b)'), null); // unbalanced: not a link
  assert.equal(inlineRuns('[x](javascript:alert(1))'), null); // only web and mail addresses become links
  assert.equal(fillPlaceholders('%owner% %missing% %id%', { id: 'q', data: { owner: 'ann' } }), 'ann %missing% q'); ok('inline Markdown (bold, italic, underline, code, links) and %key% placeholders; look-alikes and unsafe links stay plain');
}
assert.deepEqual(parseChartSpec('type: column\ndata:\n| | S |\n|---|:---:|\n| -5 C | 3 |\n| --x | 4 |\n| Jan | 5 |').data.map((r) => r[0]), ['', '-5 C', '--x', 'Jan']); ok('chart data: only a row of dashes is the separator, so a category such as -5 C keeps its values');
{ // an Excalidraw board (#465): the scene is JSON in the ```excalidraw block, one element per line; the rest of the file stays byte for byte
  const doc = newDiagramDoc('excalidraw', 'Sketch'), rect = { id: 'r1', type: 'rectangle', x: 10, y: 20, width: 100, height: 50, version: 1 };
  assert.equal(diagramKind(doc), 'excalidraw'); assert.deepEqual(excalidrawScene(doc).elements, []);
  const next = withDiagramSource(doc, excalidrawText({ elements: [rect, { ...rect, id: 'r2', isDeleted: true }], appState: { viewBackgroundColor: '#fff' }, files: {} }), 'excalidraw');
  assert.deepEqual(excalidrawScene(next).elements, [rect]); assert.match(next, /^# Sketch\n/);
  assert.equal(withDiagramSource(next, excalidrawText(excalidrawScene(next)), 'excalidraw'), next); ok('an Excalidraw board round-trips byte for byte and keeps the text around its block');
}
console.log(`\n${n} format checks passed`);
