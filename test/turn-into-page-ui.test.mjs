// Folio "Turn into page" (Notion): the block menu turns the chosen block into a page next to this one, named after it,
// and a [[link]] takes its place. The new page holds the block; the source page changes only there. Checked on disk.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import electron from 'electron';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-topage-ui-'));
const ws = path.join(tmp, 'ws'), ud = path.join(tmp, 'ud'), pages = path.join(ws, 'pages');
fs.mkdirSync(pages, { recursive: true }); fs.mkdirSync(ud);
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ workspace: ws, openTabs: [], mcpPort: 47615 }));
fs.writeFileSync(path.join(pages, 'a.md'), '# Plan\n\nAlpha line\n\n## Notes for Ada\n\nBravo line\n\nCharlie line\n');
// footnotes: [^1] is cited only by the block that becomes a page (its definition moves); [^2] also by a block that stays (kept in both)
fs.mkdirSync(path.join(pages, 'Taken')); fs.writeFileSync(path.join(pages, 'Taken', 'x.md'), '# X\n'); // a folder name a rename must not take over
fs.writeFileSync(path.join(pages, 'g.md'), '# G\n\nOne[^a]\n\nTwo[^b]\n\nThree[^b]\n\n[^a]: Note A.\n\n[^b]: Note B.\n');
fs.writeFileSync(path.join(pages, 'f.md'), '# Notes\n\nMoved claim[^1] and shared[^2].\n\nStays here[^2].\n\n[^1]: First source.\n\n[^2]: Second source.\n');
const P = "document.querySelector('.rich-prose')";
// hover a block and wait until its handle stands beside it: the handle is placed on the next animation frame, which a
// busy machine can delay past a fixed wait (then the menu acted on the previously hovered block)
const hover = (sel, n) => `(async () => { const a = ${P}.querySelectorAll(':scope > ${sel}')[${n}]; const bar = (a.closest('.rich-page') || document).querySelector('.block-handle'); for (let i = 0; i < 60; i++) { const r = a.getBoundingClientRect(); a.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: r.left + 10, clientY: r.top + 5 })); await new Promise((d) => requestAnimationFrame(() => requestAnimationFrame(d))); const b = bar && bar.getBoundingClientRect(); if (bar && !bar.hidden && Math.abs(b.top - r.top) < Math.max(24, r.height / 2)) return true; await new Promise((d) => setTimeout(d, 50)); } return false; })()`;
const turn = "(() => { document.querySelector('.block-grip').click(); const b = document.querySelector('[data-act=\"page\"]'); const t = b.textContent; b.click(); return t; })()";
const steps = [
  { size: [1400, 900], wait: 1200 },
  { js: "document.querySelector('[data-dir=\"pages\"]').click()", wait: 500 },
  { js: "document.querySelector('[data-file=\"pages/a.md\"]').click()", wait: 900 },
  { js: "document.querySelector('#view-switch [data-view=\"edit\"]').click()", wait: 1200 },
  { js: hover('p', 0), wait: 200 }, { js: turn, log: true, wait: 1500 },
  { js: hover('h2', 0), wait: 200 }, { js: turn, log: true, wait: 1500 },
  { js: hover('p', 2), wait: 200 }, { js: turn, log: true, wait: 1500 },
  { js: '[...document.querySelectorAll(".rich-prose > *")].map((e) => e.textContent)', log: true, wait: 800 },
  // Shift-click a page link: the page opens in a peek panel beside this one; Escape closes it
  { js: "(() => { const c = document.querySelector('.rich-chip.rich-wikilink'); c.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, shiftKey: true, button: 0 })); return 1; })()", wait: 900 },
  { js: "(() => { const p = document.querySelector('#peek'); const r = [p && !p.hidden, p?.querySelector('.peek-title').textContent, p?.querySelector('.peek-body').textContent.includes('Alpha line'), document.activeElement === p]; p.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); r.push(p.hidden); return r; })()", log: true, wait: 300 },
  // Turn into synced block: the block moves to its own page and ![[it]] shows it here
  { js: hover('p', 3), wait: 200 },
  { js: "(() => { document.querySelector('.block-grip').click(); const b = document.querySelector('[data-act=\"synced\"]'); const t = b.textContent; b.click(); return t; })()", log: true, wait: 1800 },
  { js: "document.querySelector('[data-file=\"pages/f.md\"]').click()", wait: 1200 },
  { js: hover('p', 0), wait: 200 }, { js: turn, log: true, wait: 1800 },
  // one page per block: Esc selects the block, Shift+↓ adds the next, the block menu offers one page per block
  { js: "document.querySelector('[data-file=\"pages/g.md\"]').click()", wait: 1200 },
  { js: `(() => { const p = ${P}; p.focus(); const el = p.querySelectorAll(':scope > p')[0]; const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(r); return 1; })()`, wait: 150 },
  { js: `${P}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); ${P}.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true, bubbles: true, cancelable: true })); 1`, wait: 300 },
  { js: hover('p', 0), wait: 200 },
  { js: "(() => { document.querySelector('.block-grip').click(); const b = document.querySelector('[data-act=\"pages\"]'); if (!b) return null; const t = b.textContent; b.click(); return t; })()", log: true, wait: 2000 },
  { js: "[...document.querySelectorAll('#tree [data-sub]')].map((r) => [r.dataset.file, r.dataset.sub, r.getAttribute('aria-expanded'), r.nextElementSibling.querySelectorAll('[data-file]').length]).concat(document.querySelector('#tree [data-dir=\"pages/a\"]') ? [['folder row shown']] : [])", log: true, wait: 100 },
  // renaming a page with sub-pages renames their folder too
  { js: "document.querySelector('[data-file=\"pages/f.md\"]').click(); 1", wait: 1200 },
  { js: "window.__folioRun('rename'); 1", wait: 600 },
  { js: "{ const i = document.querySelector('#prompt-input'); i.value = 'Facts'; i.closest('form').requestSubmit(); } 1", wait: 2000 },
  // a page with sub-pages cannot take a name whose folder is already there: refused, nothing moves
  { js: "document.querySelector('[data-file=\"pages/g.md\"]').click(); 1", wait: 1200 },
  { js: "window.__folioRun('rename'); 1", wait: 600 },
  { js: "{ const i = document.querySelector('#prompt-input'); i.value = 'Taken'; i.closest('form').requestSubmit(); } 1", wait: 1500 },
  { js: "[...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | ')", log: true, wait: 100 },
  { js: 'window.__folioErrors || []', log: true, wait: 100 },
];
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true })); // after the last assertion, however it ends
const stepsFile = path.join(tmp, 'steps.json'); fs.writeFileSync(stepsFile, JSON.stringify(steps));
const child = spawn(electron, ['.', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { env: { ...process.env, FOLIO_USER_DATA: ud, FOLIO_SHOT: stepsFile, FOLIO_NO_OS_NOTIFY: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let out = ''; child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (out += d));
const timer = setTimeout(() => child.kill(), 180000);
child.on('close', () => {
  clearTimeout(timer);
  const logs = out.split('\n').filter((l) => l.startsWith('js ')).map((l) => JSON.parse(l.slice(3)));
  console.log('\nturn into page ui'); if (process.env.DEBUG) console.log(JSON.stringify(logs, null, 1));
  assert.equal(logs.length, 11, out.slice(-2000)); assert.deepEqual(logs.at(-1), []);
  assert.match(logs[0], /Turn into page/);
  assert.deepEqual(fs.readdirSync(pages).sort(), ['Facts', 'Facts.md', 'Taken', 'a', 'a.md', 'g', 'g.md']);
  assert.match(logs[9], /folder named “Taken” is already there/); assert.deepEqual(fs.readdirSync(path.join(pages, 'Taken')), ['x.md']); assert.deepEqual(fs.readdirSync(path.join(pages, 'g')).sort(), ['One.md', 'Two.md']);
  console.log('  ✓ a rename whose sub-page folder name is taken is refused with a message; nothing moves'); assert.deepEqual(fs.readdirSync(path.join(pages, 'Facts')), ['Moved claim and shared.md']);
  console.log('  ✓ renaming a page with sub-pages renames their folder with it');
  assert.deepEqual(fs.readdirSync(path.join(pages, 'a')).sort(), ['Alpha line.md', 'Bravo line.md', 'Charlie line.md', 'Notes for Ada.md']);
  assert.deepEqual(logs[8], [['pages/a.md', 'pages/a', 'true', 4], ['pages/f.md', 'pages/f', 'true', 1], ['pages/g.md', 'pages/g', 'true', 2]]);
  console.log('  ✓ each new page is a sub-page: in the folder named after the source page, shown under it in the sidebar (no separate folder row)');
  console.log('  ✓ the block menu has Turn into page; each page is named after its block (heading text, first line)');
  assert.equal(fs.readFileSync(path.join(pages, 'a', 'Notes for Ada.md'), 'utf8'), '## Notes for Ada\n');
  assert.equal(fs.readFileSync(path.join(pages, 'a', 'Alpha line.md'), 'utf8'), '# Alpha line\n\nAlpha line\n');
  console.log('  ✓ the new page holds the block (a heading stays the title, other text gets a title line)');
  assert.equal(fs.readFileSync(path.join(pages, 'a.md'), 'utf8'), '# Plan\n\n[[a/Alpha line]]\n\n[[a/Notes for Ada]]\n\n[[a/Bravo line]]\n\n![[a/Charlie line]]\n');
  console.log('  ✓ a [[link]] takes the block’s place; the rest of the source page is unchanged');
  assert.equal(fs.readFileSync(path.join(pages, 'Facts', 'Moved claim and shared.md'), 'utf8'), '# Moved claim and shared\n\nMoved claim[^1] and shared[^2].\n\n[^1]: First source.\n\n[^2]: Second source.\n');
  assert.equal(fs.readFileSync(path.join(pages, 'Facts.md'), 'utf8'), '# Notes\n\n[[pages/Facts/Moved claim and shared]]\n\nStays here[^2].\n\n[^2]: Second source.\n');
  assert.deepEqual(logs[4], [true, 'Alpha line', true, true, true]);
  console.log('  ✓ Shift-click on a page link peeks at it in a panel beside the page; Escape closes it');
  assert.match(logs[5], /synced/);
  assert.equal(fs.readFileSync(path.join(pages, 'a', 'Charlie line.md'), 'utf8'), '# Charlie line\n\nCharlie line\n');
  console.log('  ✓ Turn into synced block moves the block to its own page and embeds it with ![[…]]');
  assert.match(logs[7], /2 pages/);
  assert.equal(fs.readFileSync(path.join(pages, 'g.md'), 'utf8'), '# G\n\n[[g/One]]\n\n[[g/Two]]\n\nThree[^b]\n\n[^b]: Note B.\n');
  assert.equal(fs.readFileSync(path.join(pages, 'g', 'One.md'), 'utf8'), '# One\n\nOne[^a]\n\n[^a]: Note A.\n'); assert.equal(fs.readFileSync(path.join(pages, 'g', 'Two.md'), 'utf8'), '# Two\n\nTwo[^b]\n\n[^b]: Note B.\n');
  console.log('  ✓ with several blocks selected, Turn into pages makes one page per block and a link line for each, each page with the footnotes its block cites');
  console.log('  ✓ footnotes go with the blocks: a definition moves to the new page and stays in the source only while the source still cites it');
});
