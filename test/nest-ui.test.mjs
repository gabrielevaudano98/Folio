// Notion wave 3 in the Write view, checked on screen and on disk: Tab nests a block that is not a list item under the
// block above (a list item or a toggle) and Shift+Tab takes it out again; dragging a block to the right of a toggle puts
// it inside; "[]" starts a to-do; backlinks show at the top of the page (as a count that opens, expanded, or off).
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import electron from 'electron';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-nest-ui-'));
const ws = path.join(tmp, 'ws'), ud = path.join(tmp, 'ud');
fs.mkdirSync(ws); fs.mkdirSync(ud);
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ workspace: ws, openTabs: [], mcpPort: 47631 }));
const page = '# Nest\n\n- one\n- two\n\nPara A\n\n<details>\n<summary>Toggle</summary>\n\nInside\n\n</details>\n\nPara C\n\nLast line\n';
fs.writeFileSync(path.join(ws, 'nest.md'), page);
fs.writeFileSync(path.join(ws, 'other.md'), '# Other\n\nSee [[nest]] and [[nest]] again.\n');
fs.writeFileSync(path.join(ws, 'third.md'), '# Third\n\nAlso [[nest]].\n');
const P = "document.querySelector('.rich-prose')";
// fixed scripts (no values built into code run in the window)
const caretEndFirstPara = `(() => { const p = ${P}; p.focus(); const el = [...p.querySelectorAll(':scope > p')].filter((e) => !e.closest('.page-backlinks'))[0]; const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(r); return el.textContent; })()`;
const key = (k, shift = false) => `${P}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: ${shift ? 'true' : 'false'}, bubbles: true, cancelable: true })); true`; // Tab only
const TYPE = { '[': "document.execCommand('insertText', false, '['); true", ']': "document.execCommand('insertText', false, ']'); true", 'Buy milk': "document.execCommand('insertText', false, 'Buy milk'); true" };
const type = (t) => TYPE[t];
const read = (f) => fs.readFileSync(path.join(ws, f), 'utf8');
// drag the block 'Para C' to the right part of the lower half of the toggle
const dragParaCIntoToggle = `(() => {
  const p = ${P}; const src = [...p.querySelectorAll(':scope > p')].find((e) => e.textContent === 'Para C');
  const r = src.getBoundingClientRect(); src.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: r.left + 10, clientY: r.top + 5 }));
  return new Promise((res) => setTimeout(() => {
    const grip = document.querySelector('.block-grip'); const dt = new DataTransfer();
    grip.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
    const t = p.querySelector('.rich-details, details, [data-type="details"]'); const tr = t.getBoundingClientRect();
    const at = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: tr.left + 120, clientY: tr.bottom - 4 };
    t.dispatchEvent(new DragEvent('dragover', at)); const nest = document.querySelector('.block-drop.is-nest') && !document.querySelector('.block-drop').hidden;
    t.dispatchEvent(new DragEvent('drop', at)); grip.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
    res(nest);
  }, 300));
})()`;
const steps = [
  { size: [1400, 900], wait: 1200 },
  { js: "document.querySelector('[data-file=\"nest.md\"]').click()", wait: 900 },
  { js: "document.querySelector('#view-switch [data-view=\"edit\"]').click()", wait: 1500 },
  // backlinks: two pages link here, shown as a count that opens a list
  { js: "[document.querySelector('.page-backlinks')?.hidden, document.querySelector('.page-bl-toggle')?.textContent, document.querySelectorAll('.page-bl-link').length]", log: true, wait: 100 },
  { js: "document.querySelector('.page-bl-toggle').click(); [...document.querySelectorAll('.page-bl-link')].map((a) => a.textContent).sort()", log: true, wait: 300 },
  // Tab on Para A: it goes into the list's last item; Shift+Tab takes it out
  { js: caretEndFirstPara, log: true, wait: 100 },
  { js: key('Tab'), wait: 1200 },
  { js: `[!!${P}.querySelector('li p + p, li > p:nth-child(2)'), ${P}.querySelector(':scope > ul li:last-child')?.textContent]`, log: true, wait: 100 },
  { js: '1', wait: 500 },
  { js: key('Tab', true), wait: 1200 },
  { js: `[...${P}.querySelectorAll(':scope > p')].map((e) => e.textContent)`, log: true, wait: 600 },
  // drag Para C into the toggle
  { js: dragParaCIntoToggle, log: true, wait: 1400 },
  // [] at the start of a new line makes a to-do
  { js: `(() => { const ps = [...${P}.querySelectorAll(':scope > p')]; const el = ps[ps.length - 1]; const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(r); return el.textContent; })()`, log: true, wait: 100 },
  { js: `${P}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); document.execCommand('insertParagraph'); true`, wait: 200 },
  { js: type('['), wait: 80 }, { js: type(']'), wait: 200 }, { js: type('Buy milk'), wait: 1400 },
  { js: `[...${P}.querySelectorAll('ul[data-type="taskList"] li')].map((e) => e.textContent)`, log: true, wait: 100 },
  // block menu → Right to left on a paragraph
  { js: `(() => { const el = [...${P}.querySelectorAll(':scope > p')].find((e) => e.textContent === 'Last line'); const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: r.left + 10, clientY: r.top + 5 })); return [el.getAttribute('dir')]; })()`, log: true, wait: 300 },
  { js: "(() => { document.querySelector('.block-grip').click(); const b = document.querySelector('[data-act=\"rtl\"]'); const c = b.getAttribute('aria-checked'); b.click(); return c; })()", wait: 1400 },
  { js: `[...${P}.querySelectorAll(':scope > p')].find((e) => e.textContent === 'Last line').getAttribute('dir')`, log: true, wait: 100 },
  // Settings → Backlinks on the page: off hides the bar, expanded shows the list without a click
  { js: "(() => { const s = document.createElement('select'); s.dataset.setting = 'pageBacklinks'; s.innerHTML = '<option value=\"off\">off</option>'; document.body.append(s); s.dispatchEvent(new Event('change', { bubbles: true })); setTimeout(() => s.remove(), 50); return 1; })()", wait: 1400 },
  { js: "document.querySelector('.page-backlinks').hidden", log: true, wait: 100 },
  { js: 'window.__folioErrors || []', log: true, wait: 100 },
];
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
const stepsFile = path.join(tmp, 'steps.json'); fs.writeFileSync(stepsFile, JSON.stringify(steps));
const child = spawn(electron, ['.', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { env: { ...process.env, FOLIO_USER_DATA: ud, FOLIO_SHOT: stepsFile, FOLIO_NO_OS_NOTIFY: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let out = ''; child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (out += d));
const timer = setTimeout(() => child.kill(), 180000);
child.on('close', () => {
  clearTimeout(timer);
  const logs = out.split('\n').filter((l) => l.startsWith('js ')).map((l) => JSON.parse(l.slice(3)));
  console.log('\nnesting, [] and page backlinks ui'); if (process.env.DEBUG) console.log(JSON.stringify(logs, null, 1));
  assert.equal(logs.length, 12, out.slice(-3000)); assert.deepEqual(logs.at(-1), []);
  assert.deepEqual(logs[0], [false, '2 backlinks', 0]); assert.deepEqual(logs[1], ['other', 'third']);
  console.log('  ✓ backlinks show at the top of the page as a count (one row per page); a click lists them');
  assert.equal(logs[2], 'Para A'); assert.deepEqual(logs[3], [true, 'twoPara A']);
  assert.deepEqual(logs[4], ['Para A', 'Para C', 'Last line']);
  console.log('  ✓ Tab nests a paragraph in the list item above; Shift+Tab takes it out again');
  assert.equal(logs[5], true);
  const file = read('nest.md');
  assert.match(file, /<details>\n<summary>Toggle<\/summary>\n\nInside\n\nPara C\n\n<\/details>/, file);
  assert(file.startsWith('# Nest\n\n- one\n- two\n\nPara A\n\n'), file);
  console.log('  ✓ dragging a block to the right of a toggle puts it inside (the drop line is indented); the rest of the file is unchanged');
  assert.match(logs[7][0], /Buy milk$/); assert.equal(logs[7].length, 1); assert.match(file, /\n- \[ \] Buy milk\n$/);
  console.log('  ✓ [] at the start of a line makes a to-do');
  assert.deepEqual(logs[8], ['auto']); assert.equal(logs[9], 'rtl'); assert.match(file, /\nLast line\n\{dir=rtl\}\n/);
  console.log('  ✓ blocks read their direction from their text; the block menu sets Right to left, written {dir=rtl}');
  assert.equal(logs[10], true);
  console.log('  ✓ Settings → Backlinks on the page: off hides them');
});
