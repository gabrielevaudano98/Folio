// Slides → Export → Pictures (PNG) and Animated GIF: one PNG per shown slide at the deck's size in a new folder (a second
// export makes a second folder), and a looping GIF at most 960 wide that waits each slide's advance: (3 s by default).
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import electron from 'electron';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-slides-export-'));
const ws = path.join(tmp, 'ws'), ud = path.join(tmp, 'ud'), out = path.join(tmp, 'out');
for (const d of [ws, ud, out]) fs.mkdirSync(d);
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ workspace: ws, openTabs: [], mcpPort: 47691 }));
const deck = '---\nmarp: true\n---\n\n<!-- _backgroundColor: #ff0000 -->\n<!-- advance: 5s -->\n\n# Red\n\n---\n\n<!-- _backgroundColor: #0000ff -->\n\n# Blue\n\n---\n\n<!-- hidden -->\n\n# Hidden\n\n---\n\n<!-- _backgroundColor: #00ff00 -->\n<!-- advance: 0s -->\n\n# Green\n';
fs.writeFileSync(path.join(ws, 'Deck.slides.md'), deck); fs.writeFileSync(path.join(ws, 'Other.md'), '# Other\n'); fs.writeFileSync(path.join(ws, 'Third.md'), '# Third\n'); // a note not open yet takes a moment to open, so it is still opening when the export starts
// a deck in a folder with a chart whose data sits next to it (a relative source), and the same deck with a source that does not exist
fs.mkdirSync(path.join(ws, 'sub'));
fs.copyFileSync(new URL('./fixture/Budget.sheet.md', import.meta.url), path.join(ws, 'sub', 'Budget.sheet.md'));
const chartDeck = (source) => `---\nmarp: true\n---\n\n# Charts\n\n${Array.from({ length: 12 }, (_, i) => `::: box #c${i} x=${40 + (i % 4) * 300} y=${150 + Math.floor(i / 4) * 190} w=280 h=180\n\`\`\`chart\ntype: column\nsource: ${source}\n\`\`\`\n:::\n`).join('\n')}`; // many charts: they are read one after the other, so the later ones are read after the note has changed
fs.writeFileSync(path.join(ws, 'sub', 'Chart.slides.md'), chartDeck('Budget.sheet.md')); fs.writeFileSync(path.join(ws, 'sub', 'Broken.slides.md'), chartDeck('Missing.sheet.md'));
// each export goes on once its last file is written (at most 30 s), not after a fixed time a busy machine can overrun
const done = (f) => ({ waitFile: path.join(out, f), waitMs: 30000, log: false, wait: 300 });
const steps = [
  { size: [1400, 900], wait: 1200 },
  { js: "document.querySelector('[data-file=\"Deck.slides.md\"]').click();1", wait: 2200 },
  { js: "window.__folioRun('export-png');1", wait: 0 }, done('Deck slides/Deck 03.png'),
  { js: "window.__folioRun('export-png');1", wait: 0 }, done('Deck slides 2/Deck 03.png'),
  { js: "window.__folioRun('export-gif');1", wait: 0 }, done('Deck.gif'),
  { js: "window.__folioRun('export-png'); document.querySelector('[data-file=\"Other.md\"]').click(); 1", wait: 0 }, done('Deck slides 3/Deck 03.png'),
  // charts and references of the deck being exported are read from its own folder, even when another note opens meanwhile
  { js: "document.querySelector('[data-file=\"sub/Chart.slides.md\"]').click();1", wait: 4500 },
  { js: "window.__folioRun('export-png');1", wait: 0 }, done('Chart slides/Chart 01.png'),
  { js: "window.__folioRun('export-png'); document.querySelector('[data-file=\"Third.md\"]').click(); 1", wait: 0 }, done('Chart slides 2/Chart 01.png'),
  { js: "document.querySelector('[data-file=\"sub/Broken.slides.md\"]').click();1", wait: 2500 },
  { js: "window.__folioRun('export-png');1", wait: 0 }, done('Broken slides/Broken 01.png'),
  { js: "Promise.all(['../x.slides.md', '..\\\\x.slides.md'].map((p) => window.folio.exportSlides(p, '<section class=slide></section>', { format: 'png', count: 1 }).then((r) => 'ok ' + r, (e) => 'refused')))", log: true, wait: 3000 },
  { js: "window.folio.exportSlides('Deck.slides.md', '<p></p>', { format: 'png', count: 0 }).then(() => 'exported', (e) => String(e.message || e))", log: true, wait: 500 },
  { js: "window.folio.exportSlides('Deck.slides.md', '<p></p>', { format: 'png', count: 501 }).then(() => 'exported', (e) => String(e.message || e))", log: true, wait: 500 },
  { js: 'window.__folioErrors||[]', log: true, wait: 100 },
];
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
const stepsFile = path.join(tmp, 'steps.json'); fs.writeFileSync(stepsFile, JSON.stringify(steps));
const child = spawn(electron, ['.', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { env: { ...process.env, FOLIO_USER_DATA: ud, FOLIO_SHOT: stepsFile, FOLIO_EXPORT_DIR: out, FOLIO_NO_OS_NOTIFY: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; child.stdout.on('data', (d) => (log += d)); child.stderr.on('data', (d) => (log += d));
const timer = setTimeout(() => child.kill(), 180000);
child.on('close', () => {
  clearTimeout(timer);
  const logs = log.split('\n').filter((l) => l.startsWith('js ')).map((l) => JSON.parse(l.slice(3)));
  console.log('\nslides export (pictures, GIF)');
  assert.deepEqual(logs.at(-1), [], log.slice(-3000));
  assert.equal(logs[0][0], 'refused', 'a path outside the open folder is refused');
  assert(logs[0][1] === 'refused' || path.dirname(logs[0][1].slice(3)) === out, `a backslash name stays inside the chosen folder: ${logs[0][1]}`);
  assert.deepEqual(fs.readdirSync(tmp).sort(), ['out', 'steps.json', 'ud', 'ws'], 'nothing written next to the chosen folder');
  for (const d of fs.readdirSync(out)) if (d.startsWith('..')) fs.rmSync(path.join(out, d), { recursive: true });
  console.log('  ✓ the file name goes through the open-folder check: ../x is refused and ..\\x stays inside the chosen folder');
  assert.match(logs[1], /no shown slides/, 'a deck with every slide hidden is refused');
  assert.match(logs[2], /shows 501 slides; pictures and GIFs export at most 500/, 'a deck over the limit is refused, not cut short');
  assert.deepEqual(fs.readdirSync(out).sort(), ['Broken slides', 'Chart slides', 'Chart slides 2', 'Deck slides', 'Deck slides 2', 'Deck slides 3', 'Deck.gif'], log.slice(-3000));
  const png1 = (d, f) => fs.readFileSync(path.join(out, d, f));
  const chartA = png1('Chart slides', 'Chart 01.png'), chartB = png1('Chart slides 2', 'Chart 01.png');
  assert(!chartA.equals(png1('Broken slides', 'Broken 01.png')), 'the chart with a readable source is drawn (it differs from the one with a missing source)');
  assert(chartA.equals(chartB), 'a note opened during the export does not change where its chart data is read from');
  console.log('  ✓ switching notes while a deck exports still reads its charts from the deck\'s own folder');
  const pngs = fs.readdirSync(path.join(out, 'Deck slides')).sort(); assert.deepEqual(pngs, ['Deck 01.png', 'Deck 02.png', 'Deck 03.png']);
  const colour = pngs.map((f) => { const p = PNG.sync.read(fs.readFileSync(path.join(out, 'Deck slides', f))); const at = (4 * (p.width * 5 + 5)); return [p.width, p.height, p.data[at], p.data[at + 1], p.data[at + 2]]; });
  assert.deepEqual(colour, [[1280, 720, 255, 0, 0], [1280, 720, 0, 0, 255], [1280, 720, 0, 255, 0]]);
  assert.equal(fs.readdirSync(path.join(out, 'Deck slides 2')).length, 3);
  assert.deepEqual(fs.readdirSync(path.join(out, 'Deck slides 3')).sort(), pngs, 'opening another note during an export still exports the deck it started on');
  console.log('  ✓ one PNG per shown slide (hidden skipped) at the deck size, each its own slide; a second export makes a new folder; switching notes mid-export keeps the deck');
  const g = fs.readFileSync(path.join(out, 'Deck.gif'));
  assert.equal(g.subarray(0, 6).toString('latin1'), 'GIF89a'); assert.deepEqual([g.readUInt16LE(6), g.readUInt16LE(8)], [960, 540]);
  let p = 13; const delays = [];
  for (;;) { // walk the blocks
    const t = g[p++]; if (t === 0x3b) break;
    if (t === 0x21) { const label = g[p++]; if (label === 0xf9) delays.push(g.readUInt16LE(p + 2)); for (let n = g[p++]; n; n = g[p++]) p += n; continue; }
    assert.equal(t, 0x2c); p += 9 + 768 + 1; for (let n = g[p++]; n; n = g[p++]) p += n;
  }
  assert.deepEqual(delays, [500, 300, 2]);
  console.log('  ✓ the animated GIF is 960 wide, one frame per shown slide, waiting advance: 5s, 3 s by default, and the shortest frame for advance: 0s');
});
