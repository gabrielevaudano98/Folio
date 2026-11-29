// Picture options (Notion): a selected picture shows Alt text, Replace, Open, Download and Align. Alt text, Replace and Align rewrite only
// that image's Markdown (size and caption kept); Download saves a copy. Checked on disk.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import electron from 'electron';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-media-ui-'));
const ws = path.join(tmp, 'ws'), ud = path.join(tmp, 'ud'), out = path.join(tmp, 'out');
fs.mkdirSync(path.join(ws, '.asset'), { recursive: true }); fs.mkdirSync(ud); fs.mkdirSync(out);
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ workspace: ws, openTabs: [], mcpPort: 47633 }));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
fs.writeFileSync(path.join(ws, '.asset', 'aaaaaaaa-dot.png'), PNG);
const other = path.join(tmp, 'other.png'); fs.writeFileSync(other, Buffer.concat([PNG, Buffer.from([0])])); // different bytes: a new asset name
const page = '# Pics\n\nBefore\n\n![Old alt|80](.asset/aaaaaaaa-dot.png "The caption")\n\nAfter *kept*  as written\n';
fs.writeFileSync(path.join(ws, 'pics.md'), page);
const read = () => fs.readFileSync(path.join(ws, 'pics.md'), 'utf8');
const select = "(() => { const f = document.querySelector('.rich-figure img'); const r = f.getBoundingClientRect(); for (const t of ['mousedown', 'mouseup', 'click']) f.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, clientX: r.left + 2, clientY: r.top + 2, button: 0 })); return 1; })()";
const steps = [
  { size: [1400, 900], wait: 1200 },
  { js: "document.querySelector('[data-file=\"pics.md\"]').click()", wait: 900 },
  { js: "document.querySelector('#view-switch [data-view=\"edit\"]').click()", wait: 1500 },
  { js: select, wait: 300 },
  { js: "[document.querySelector('.rich-figure').classList.contains('media-selected'), getComputedStyle(document.querySelector('.rich-media-bar')).display, [...document.querySelectorAll('.rich-media-tool')].map((b) => b.dataset.media)]", log: true, wait: 100 },
  { js: "document.querySelector('[data-media=\"alt\"]').click(); const i = document.querySelector('.rich-alt-input'); i.value = 'A grey dot'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); 1", wait: 1500 },
  { js: select, wait: 300 },
  { js: "document.querySelector('[data-media=\"download\"]').click(); 1", wait: 1200 },
  { js: select, wait: 300 },
  { js: "document.querySelector('[data-media=\"replace\"]').click(); 1", wait: 2000 },
  { js: select, wait: 300 },
  { js: "document.querySelector('[data-media=\"align-center\"]').click(); 1", wait: 1500 },
  { js: "(() => { const f = document.querySelector('.rich-figure').getBoundingClientRect(), p = document.querySelector('.rich-figure').parentElement.getBoundingClientRect(); return [document.querySelector('.rich-figure img').alt, document.querySelector('.rich-figure').dataset.align, f.width < p.width / 2, Math.abs((f.left + f.right) / 2 - (p.left + p.right) / 2) < 2]; })()", log: true, wait: 100 },
  { js: select, wait: 300 },
  { js: "document.querySelector('[data-media=\"align-right\"]').click(); 1", wait: 1500 },
  { js: "(() => { const f = document.querySelector('.rich-figure').getBoundingClientRect(), p = document.querySelector('.rich-figure').parentElement.getBoundingClientRect(); return [document.querySelector('.rich-figure').dataset.align, Math.abs(f.right - p.right) < 2, f.left - p.left > p.width / 2]; })()", log: true, wait: 100 },
  { js: 'window.__folioErrors || []', log: true, wait: 100 },
];
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
const stepsFile = path.join(tmp, 'steps.json'); fs.writeFileSync(stepsFile, JSON.stringify(steps));
const child = spawn(electron, ['.', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { env: { ...process.env, FOLIO_USER_DATA: ud, FOLIO_SHOT: stepsFile, FOLIO_NO_OS_NOTIFY: '1', FOLIO_EXPORT_DIR: out, FOLIO_PICK_IMAGE: other }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; child.stdout.on('data', (d) => (log += d)); child.stderr.on('data', (d) => (log += d));
const timer = setTimeout(() => child.kill(), 180000);
child.on('close', () => {
  clearTimeout(timer);
  const logs = log.split('\n').filter((l) => l.startsWith('js ')).map((l) => JSON.parse(l.slice(3)));
  console.log('\nmedia options ui'); if (process.env.DEBUG) console.log(JSON.stringify(logs, null, 1));
  assert.equal(logs.length, 4, log.slice(-3000)); assert.deepEqual(logs.at(-1), []);
  assert.deepEqual(logs[0], [true, 'flex', ['alt', 'replace', 'open', 'download', 'align-left', 'align-center', 'align-right']]);
  console.log('  ✓ a selected picture shows Alt text, Replace, Open, Download and Align');
  assert.deepEqual(fs.readdirSync(out), ['dot.png']); assert.deepEqual(fs.readFileSync(path.join(out, 'dot.png')), PNG);
  console.log('  ✓ Download saves a copy of the file under its own name');
  const md = read(); assert.deepEqual(logs[1], ['A grey dot', 'center', true, true]); assert.deepEqual(logs[2], ['right', true, true]);
  assert.match(md, /^# Pics\n\nBefore\n\n!\[A grey dot\|80\|right\]\(\.asset\/[0-9a-f]{8}-other\.png "The caption"\)\n\nAfter \*kept\*  as written\n$/, md);
  assert.doesNotMatch(md, /aaaaaaaa-dot/);
  console.log('  ✓ Alt text and Replace rewrite only the image (size and caption kept, a new file in .asset), Align centres or right-aligns the picture on the page and writes |center or |right; the rest of the page is unchanged');
});
