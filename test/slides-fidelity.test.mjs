// Slides → PowerPoint fidelity: a small corpus of decks (test/fidelity/) is exported to .pptx and imported back. For each deck the
// test checks that every word of text, every slide, note, table, chart, transition and animation survives the export (read from
// the package XML) and that the words and slides survive the round trip; it prints the table that docs/SLIDES-STUDY.md quotes.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import electron from 'electron';
import assert from 'node:assert/strict';
import JSZip from 'jszip';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-fidelity-'));
const ws = path.join(tmp, 'ws'), ud = path.join(tmp, 'ud'), out = path.join(tmp, 'out');
fs.cpSync(new URL('./fixture', import.meta.url), ws, { recursive: true }); fs.mkdirSync(ud); fs.mkdirSync(out);
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ workspace: ws, openTabs: [], mcpPort: 47673 }));
const names = ['Flow', 'Placed', 'Motion', 'Charts'];
for (const n of names) fs.copyFileSync(new URL(`./fidelity/${n.toLowerCase()}.slides.md`, import.meta.url), path.join(ws, `${n}.slides.md`));
process.on('exit', () => { if (!process.env.FOLIO_KEEP) fs.rmSync(tmp, { recursive: true, force: true }); else console.log('kept', tmp); });

function run(steps, env = {}) {
  const stepsFile = path.join(tmp, `steps-${Date.now()}.json`); fs.writeFileSync(stepsFile, JSON.stringify(steps));
  return new Promise((resolve) => {
    const child = spawn(electron, ['.', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { env: { ...process.env, FOLIO_USER_DATA: ud, FOLIO_SHOT: stepsFile, FOLIO_EXPORT_DIR: out, FOLIO_NO_OS_NOTIFY: '1', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let log = ''; child.stdout.on('data', (d) => (log += d)); child.stderr.on('data', (d) => (log += d));
    const timer = setTimeout(() => child.kill(), 150000);
    child.on('exit', () => { clearTimeout(timer); resolve({ log, js: log.split('\n').filter((l) => l.startsWith('js ')).map((l) => JSON.parse(l.slice(3))) }); });
  });
}

console.log('\nslides fidelity (PowerPoint export and import)');
const exp = await run([
  { size: [1500, 950], wait: 1200 },
  ...names.flatMap((n) => [{ js: `document.querySelector('[data-file="${n}.slides.md"]').click();1`, wait: 2200 }, { js: "window.__folioRun('export-pptx');1", wait: 6000 }]),
  { js: 'window.__folioErrors||[]', log: true, wait: 100 },
]);
assert.deepEqual(exp.js.at(-1), [], exp.log.slice(-2000));
const imp = await run([
  { size: [1500, 950], wait: 1200 },
  ...names.map(() => ({ js: "window.__folioRun('import-pptx');1", wait: 5000 })),
  { js: 'window.__folioErrors||[]', log: true, wait: 100 },
], { FOLIO_IMPORT_FILE: names.map((n) => path.join(out, `${n}.pptx`)).join('|') });
assert.deepEqual(imp.js.at(-1), [], imp.log.slice(-2000));

// words a person reads in a deck source: no directives, comments, fences' keys or markdown punctuation
const COMMENT = new RegExp('<' + '!--([\\s\\S]*?)--' + '>', 'g'); // a deck comment
const words = (md, { keepNotes = false } = {}) => {
  let t = md.replace(/^---\n[\s\S]*?\n---\n/, '');
  t = t.replace(COMMENT, (c, b) => (keepNotes && !/^\s*(layout|transition|animate|hidden|section|master|_)/.test(b) ? b : ''));
  t = t.replace(/^```chart\n([\s\S]*?)^```/gm, (_, b) => b.split('\n').filter((l) => !/^(type|data|source|secondary|labels):|^\|\s*-/.test(l) && !/^[a-z0-9]+:/.test(l) || /^title:/.test(l)).map((l) => l.replace(/^title:/, '')).join(' '));
  t = t.replace(/^(:::.*|animate:.*)$/gm, (l) => (l.startsWith(':::') ? '' : ''));
  t = t.replace(/\s*\{fill=[^}]*\}/g, ''); // a table cell's fill is syntax, not text (#439)
  return new Set((t.match(/[\p{L}\p{N}]{2,}/gu) || []).map((w) => w.toLowerCase()));
};
const xmlText = (xml) => [...xml.matchAll(/<a:t[^>]*>([^<]*)<\/a:t>/g)].map((m) => m[1]).join(' ');
const rows = [];
for (const n of names) {
  const src = fs.readFileSync(path.join(ws, `${n}.slides.md`), 'utf8');
  const z = await JSZip.loadAsync(fs.readFileSync(path.join(out, `${n}.pptx`)));
  const files = Object.keys(z.files);
  const slideFiles = files.filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f));
  const slideXml = await Promise.all(slideFiles.map((f) => z.file(f).async('string')));
  const noteXml = await Promise.all(files.filter((f) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(f)).map((f) => z.file(f).async('string')));
  const chartXml = files.filter((f) => /^ppt\/charts\/chart\d+\.xml$/.test(f)).length;
  const chartText = (await Promise.all(files.filter((f) => /^ppt\/charts\/chart\d+\.xml$/.test(f)).map((f) => z.file(f).async('string')))).join(' ').replace(/<c:v>([^<]*)<\/c:v>/g, '<a:t>$1</a:t>'); // chart data and titles live in the chart parts
  const all = slideXml.join(' ');
  const packText = new Set((xmlText(all + chartText).match(/[\p{L}\p{N}]{2,}/gu) || []).map((w) => w.toLowerCase()));
  const lostOnExport = [...words(src)].filter((w) => !packText.has(w));
  const srcSlides = src.replace(/^---\n[\s\S]*?\n---\n/, '').split(/\n---\n/).length;
  const imported = fs.readFileSync(path.join(ws, `${n} 2.slides.md`), 'utf8');
  const impWords = words(imported, { keepNotes: true });
  const lostOnImport = [...words(src)].filter((w) => !impWords.has(w));
  const impSlides = imported.replace(/^---\n[\s\S]*?\n---\n/, '').split(/\n---\n/).length;
  const noteWords = [...words(src, { keepNotes: true })].filter((w) => !words(src).has(w));
  const noteText = new Set((xmlText(noteXml.join(' ')).match(/[\p{L}\p{N}]{2,}/gu) || []).map((w) => w.toLowerCase()));
  rows.push({ deck: n, slides: `${srcSlides}→${slideFiles.length}→${impSlides}`, notes: `${noteWords.filter((w) => noteText.has(w)).length}/${noteWords.length}`, tables: (all.match(/<a:tbl>/g) || []).length, charts: chartXml, transitions: (all.match(/<p:transition/g) || []).length, animations: (all.match(/nodeType="(click|with|after)Effect"/g) || []).length, lostExport: lostOnExport.join(' ') || '-', lostImport: lostOnImport.join(' ') || '-' });
  assert.equal(slideFiles.length, srcSlides, `${n}: slide count in the package`);
  assert.deepEqual(lostOnExport, [], `${n}: words missing from the exported package`);
  assert.equal(impSlides, srcSlides, `${n}: slide count after import`);
}
console.table(rows);
for (const r of rows) assert.equal(r.lostImport, '-', `${r.deck}: words lost on the round trip: ${r.lostImport}`);
const by = Object.fromEntries(rows.map((r) => [r.deck, r]));
assert.equal(by.Flow.tables, 1); assert.equal(by.Charts.charts, 2); assert(by.Motion.transitions >= 2 && by.Motion.animations >= 2);
assert(Number(by.Flow.notes.split('/')[1]) > 0 && by.Flow.notes.split('/')[0] === by.Flow.notes.split('/')[1], 'speaker notes are in the package');
console.log('  ✓ every word and slide survive the export and the round trip; the Flow notes and table, the Charts native charts and the Motion transitions and animations are in the package');

// the four import gaps the study found (#437): chart title, layout name, list numbering, heading levels
const flowBack = fs.readFileSync(path.join(ws, 'Flow 2.slides.md'), 'utf8'), chartsBack = fs.readFileSync(path.join(ws, 'Charts 2.slides.md'), 'utf8');
assert.match(chartsBack, /^title: Revenue by month$/m, 'a chart keeps its title');
assert.match(flowBack, /<!-- layout: two-columns -->/, 'a slide keeps its layout name');
assert.match(flowBack, /^1\. First numbered point\n2\. Second numbered point$/m, 'a numbered list counts on');
assert.match(flowBack, /^3\. Third numbered point\n4\. Fourth numbered point$/m, 'a list that follows another keeps its own numbers');
assert.match(flowBack, /^## Numbers$/m, 'a slide title is a heading, not bold text');
console.log('  ✓ the import keeps a chart title, a layout name, list numbers and heading levels');
const { htmlToMd } = await import('../src/renderer/slides-import.js');
assert.match(htmlToMd('<ol start="0"><li>zero</li><li>one</li></ol>').md, /^0\. zero\n1\. one$/, 'a list may start at zero');
console.log('  ✓ an ordered list keeps its own start, zero included');
assert.match(htmlToMd('<p><span style="font-size:36pt;font-weight:bold">Big title</span></p>').md, /^## Big title$/, 'one bold big line is a heading');
assert.doesNotMatch(htmlToMd('<p><span style="font-size:36pt;font-weight:bold">Big</span><span style="font-size:36pt"> and plain</span></p>').md, /^#/, 'mixed bold and plain text stays a paragraph');
console.log('  ✓ only a line that is bold from end to end becomes a heading');

// merged cells and cell fill (#439): the placed table exports with gridSpan/rowSpan and a fill, and comes back with `<`, `^` and `{fill=…}`
{
  const placedBack = fs.readFileSync(path.join(ws, 'Placed 2.slides.md'), 'utf8');
  const px = await JSZip.loadAsync(fs.readFileSync(path.join(out, 'Placed.pptx'))); const sx = (await Promise.all(Object.keys(px.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f)).map((f) => px.file(f).async('string')))).join(' ');
  assert.match(sx, /gridSpan="2"/, 'the header cell spans two columns'); assert.match(sx, /rowSpan="2"/, 'a cell spans two rows'); assert.match(sx, /<a:solidFill><a:srgbClr val="E8F0FF"/i, 'the cell fill is exported');
  assert.match(placedBack, /\| Region \| 2025 \| < \|/); assert.match(placedBack, /\| North \{fill=#e8f0ff\} \| 4 \| 5 \|/); assert.match(placedBack, /\| South \| Total \| \^ \|/);
  console.log('  ✓ a table keeps its merged cells and fills through export and import');
}

// reference renderer (#444): an independent engine (@aiden0z/pptx-renderer, Apache-2.0, dev only) draws each exported .pptx in a real browser window.
// It is not our importer, so it catches a package that Folio reads back but PowerPoint-style viewers would not: slide count and every word of the slide body must be on screen.
{
  const files = names.map((n) => path.join(out, `${n}.pptx`));
  const drawn = await new Promise((resolve) => {
    const child = spawn(electron, ['test/fidelity/render-main.cjs', ...(process.platform === 'linux' ? ['--no-sandbox'] : []), '--', ...files], { stdio: ['ignore', 'pipe', 'pipe'] });
    let log = ''; child.stdout.on('data', (d) => (log += d)); child.stderr.on('data', (d) => (log += d));
    const timer = setTimeout(() => child.kill(), 120000);
    child.on('close', () => { clearTimeout(timer); resolve(log.split('\n').filter((l) => l.startsWith('render ')).map((l) => JSON.parse(l.slice(7)))); });
  });
  assert.equal(drawn.length, names.length, 'the reference renderer answered for every deck');
  const view = [];
  for (const d of drawn) {
    const n = d.file.replace(/\.pptx$/, '');
    assert(d.ok, `${n}: the reference renderer could not open the deck: ${d.error}`);
    const src = fs.readFileSync(path.join(ws, `${n}.slides.md`), 'utf8');
    const srcSlides = src.replace(/^---\n[\s\S]*?\n---\n/, '').split(/\n---\n/).length;
    assert.equal(d.count, srcSlides, `${n}: slides drawn by the reference renderer`);
    const shown = new Set((d.whole.match(/[\p{L}\p{N}]{2,}/gu) || []).map((w) => w.toLowerCase()));
    // chart data is drawn on a canvas, so for a chart deck only the title text can be read back from the page
    const need = n === 'Charts' ? ['revenue'] : [...words(src)];
    const missing = need.filter((w) => !shown.has(w));
    view.push({ deck: n, slides: d.count, drawnObjects: d.shapes, missing: missing.length ? missing.join(' ') : '-' });
    assert.deepEqual(missing, [], `${n}: words the reference renderer does not show`);
    assert(d.shapes > 0, `${n}: the reference renderer drew no objects`);
    if (n === 'Charts') assert(d.canvases >= 2, `Charts: both charts must be drawn, got ${d.canvases}`);
  }
  console.table(view);
  console.log('  ✓ an independent renderer opens every exported deck, draws every slide and shows every word');
}
