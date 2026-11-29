// Folio file drop and Page info: files dropped from the system onto a page are copied into its .asset folder (pictures shown,
// other files as a link that reads as a file card); the Details panel opens from the page menu and counts backlinks.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import electron from 'electron';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-drop-ui-'));
const ws = path.join(tmp, 'ws'), ud = path.join(tmp, 'ud');
fs.mkdirSync(ws, { recursive: true }); fs.mkdirSync(ud);
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ workspace: ws, openTabs: [], mcpPort: 47616 }));
fs.writeFileSync(path.join(ws, 'a.md'), '# Plan\n\nFirst line\n');
fs.writeFileSync(path.join(ws, 'b.md'), '# B\n\nSee [[a]]\n');
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const drop = `(() => { const pane = document.querySelector('#pane-rich'); const dt = new DataTransfer();
  const bin = Uint8Array.from(atob('${PNG}'), (c) => c.charCodeAt(0));
  dt.items.add(new File([bin], 'dot.png', { type: 'image/png' })); dt.items.add(new File(['report body'], 'report.pdf', { type: 'application/pdf' }));
  // half a second of silence as a real WAV file: the audio player must load it from the page's .asset folder (CSP media-src)
  const n = 4000, wav = new DataView(new ArrayBuffer(44 + n * 2)); const s = (o, t) => [...t].forEach((c, i) => wav.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF'); wav.setUint32(4, 36 + n * 2, true); s(8, 'WAVEfmt '); wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true); wav.setUint32(24, 8000, true); wav.setUint32(28, 16000, true); wav.setUint16(32, 2, true); wav.setUint16(34, 16, true); s(36, 'data'); wav.setUint32(40, n * 2, true);
  dt.items.add(new File([wav.buffer], 'tone.wav', { type: 'audio/wav' })); dt.items.add(new File(['zip'], 'notes.zip', { type: 'application/zip' }));
  const p = document.querySelector('.rich-prose p'); const r = p.getBoundingClientRect();
  const over = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + 20, clientY: r.top + 5 }); pane.dispatchEvent(over);
  const marked = pane.classList.contains('is-file-drop');
  pane.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + 20, clientY: r.top + 5 }));
  return [over.defaultPrevented, marked]; })()`;
const steps = [
  { size: [1400, 900], wait: 1200 },
  { js: "document.querySelector('[data-file=\"a.md\"]').click()", wait: 900 },
  { js: "document.querySelector('#view-switch [data-view=\"edit\"]').click()", wait: 1200 },
  { js: drop, log: true, wait: 2500 },
  { js: "[document.querySelectorAll('.rich-prose img').length, document.querySelectorAll('.rich-filecard').length, [...document.querySelectorAll('.rich-prose > *')].map((e) => e.tagName + '.' + e.className + ':' + e.textContent.slice(0, 30))]", log: true, wait: 200 },
  { js: "new Promise((res) => { const a = document.querySelector('.rich-prose audio'); if (!a) return res(null); const done = () => res([a.controls, a.src.startsWith('file:'), a.duration > 0.4 && a.duration < 0.6, a.error?.code || 0]); if (a.readyState >= 1) done(); else { a.addEventListener('loadedmetadata', done); a.addEventListener('error', done); setTimeout(done, 4000); } })", log: true, wait: 200 },
  { js: "document.querySelector('#btn-more').click(); true", wait: 300 },
  { js: "(() => { const b = [...document.querySelectorAll('#menu .menu-item')].find((e) => /Page info/.test(e.textContent)); if (!b) return null; b.click(); return true; })()", log: true, wait: 900 },
  { js: "(() => { const d = document.querySelector('#dock-info'); return [d.hidden, [...d.querySelectorAll('dt')].map((e) => e.textContent), [...d.querySelectorAll('div')].filter((r) => r.querySelector('dt')?.textContent === 'Backlinks').map((r) => r.querySelector('dd').textContent)]; })()", log: true, wait: 300 },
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
  console.log('\nfile drop ui'); if (process.env.DEBUG) console.log(JSON.stringify(logs, null, 1));
  assert.equal(logs.length, 6, out.slice(-2000)); assert.deepEqual(logs.at(-1), []);
  assert.deepEqual(logs[0], [true, true]);
  const assetDir = path.join(ws, '.asset'); const names = fs.readdirSync(assetDir).filter((n) => !n.startsWith('.')).map((n) => n.replace(/^[0-9a-f]{8}-/, '')).sort();
  assert.deepEqual(names, ['dot.png', 'notes.zip', 'report.pdf', 'tone.wav']);
  console.log('  ✓ dropping files on a page shows the drop outline and copies them into the page’s .asset folder');
  const md = fs.readFileSync(path.join(ws, 'a.md'), 'utf8');
  assert.match(md, /!\[dot\]\(\.asset\/[0-9a-f]{8}-dot\.png\)/); assert.match(md, /!\[report\]\(\.asset\/[0-9a-f]{8}-report\.pdf\)/);
  assert.match(md, /!\[tone\]\(\.asset\/[0-9a-f]{8}-tone\.wav\)/); assert.match(md, /\n\[notes\.zip\]\(\.asset\/[0-9a-f]{8}-notes\.zip\)/);
  assert.deepEqual(logs[1].slice(0, 2), [1, 1]); assert.deepEqual(logs[1][2].map((x) => x.replace(/^(\w+)\.[^:]*:/, '$1:').replace(/^FIGURE:.*/, 'FIGURE:')), ['H1:Plan', 'P:First line', 'FIGURE:', 'FIGURE:', 'FIGURE:', 'P:notes.zip']);
  console.log('  ✓ the picture is shown, a PDF is a card, an archive reads as a file card; the page keeps its other lines');
  assert.deepEqual(logs[2], [true, true, true, 0]);
  console.log('  ✓ a dropped audio file is a real player that loads the local file (video uses the same player and policy)');
  assert.equal(logs[3], true); assert.equal(logs[4][0], false);
  assert.ok(logs[4][1].includes('Words')); assert.deepEqual(logs[4][2], ['1'], 'b.md links to a.md once');
  console.log('  ✓ Page info in the page menu opens the Details panel, which now counts backlinks');
});
