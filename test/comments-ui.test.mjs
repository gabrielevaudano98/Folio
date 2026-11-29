// Comments (Notion / Docs, #87): a comment on the whole page (its own line under the title), who suggested a change and when
// (a [suggested] tag after it, written by Suggesting mode, shown on the card, gone once accepted), and the list of open
// comments across the workspace. Checked on disk.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import electron from 'electron';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-comments-'));
const ws = path.join(tmp, 'ws'), ud = path.join(tmp, 'ud');
fs.mkdirSync(ws); fs.mkdirSync(ud);
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ workspace: ws, openTabs: [], mcpPort: 47635, authorName: 'Tester' }));
fs.writeFileSync(path.join(ws, 'c.md'), '# C\n\nAlpha beta.\n\nOld text {++added++}{>>Bob, 2026-11-20 09:00: [suggested]<<} here.\n');
fs.writeFileSync(path.join(ws, 'other.md'), '# Other\n\nSee {==this==}{>>Ann, 2026-11-21 10:00: Open question<<} and {==that==}{>>Ann, 2026-11-21 10:00: Done<<}{>>Ann, 2026-11-21 11:00: [resolved]<<}.\n');
const P = "document.querySelector('.rich-prose')";
const steps = [
  { size: [1400, 900], wait: 1200 },
  { js: "document.querySelector('[data-file=\"c.md\"]').click()", wait: 900 },
  { js: "document.querySelector('#view-switch [data-view=\"edit\"]').click()", wait: 1500 },
  { js: "document.querySelector('#dock-tab-review').click(); true", wait: 900 },
  // the suggestion card names who suggested it and when
  { js: "(() => { const c = document.querySelector('.rv-card.rv-change'); return [c.querySelector('.rv-meta b').textContent, !!c.querySelector('.rv-meta span'), document.querySelectorAll('.rv-card.rv-thread').length]; })()", log: true, wait: 100 },
  // Comment on page: a draft under the title; Enter saves it
  { js: "document.querySelector('[data-rv=pageComment]').click(); true", wait: 600 },
  { js: "(() => { const ta = document.querySelector('.rv-draft textarea'); ta.value = 'Overall fine'; ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); return true; })()", wait: 1500 },
  { js: "(() => { const c = [...document.querySelectorAll('.rv-card.rv-thread')]; return c.map((x) => x.querySelector('.rv-on-page')?.textContent || ''); })()", log: true, wait: 100 },
  // Suggesting: typed text becomes a suggestion tagged with the author
  { js: `(() => { const p = [...${P}.querySelectorAll('p')].find((x) => x.textContent === 'Alpha beta.'); ${P}.focus(); const r = document.createRange(); r.selectNodeContents(p); r.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(r); return 1; })()`, wait: 300 },
  { js: "document.querySelector('.ribbon [data-cmd=suggest]').click(); document.execCommand('insertText', false, ' Gamma'); document.execCommand('insertText', false, ' delta'); true", wait: 1500 },
  { js: "[...document.querySelectorAll('.rv-card.rv-change .rv-meta b')].map((b) => b.textContent)", log: true, wait: 100 },
  { js: "document.querySelector('.ribbon [data-cmd=suggest]').click(); true", wait: 1500 },
  // accept everything: the tags go with the changes
  { js: "document.querySelector('[data-rv=acceptAll]').click(); true", wait: 2000 },
  // the open comments of the workspace (command palette → Open comments)
  { js: "window.folio.openComments(['c.md', 'other.md'])", log: true, wait: 100 },
  { js: 'window.__folioErrors || []', log: true, wait: 100 },
];
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
const stepsFile = path.join(tmp, 'steps.json'); fs.writeFileSync(stepsFile, JSON.stringify(steps));
const child = spawn(electron, ['.', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { env: { ...process.env, FOLIO_USER_DATA: ud, FOLIO_SHOT: stepsFile, FOLIO_NO_OS_NOTIFY: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; child.stdout.on('data', (d) => (log += d)); child.stderr.on('data', (d) => (log += d));
const timer = setTimeout(() => child.kill(), 120000);
child.on('close', () => {
  clearTimeout(timer);
  const logs = log.split('\n').filter((l) => l.startsWith('js ')).map((l) => JSON.parse(l.slice(3)));
  console.log('\ncomments ui'); if (process.env.DEBUG) console.log(JSON.stringify(logs, null, 1));
  assert.equal(logs.length, 5, log.slice(-3000)); assert.deepEqual(logs.at(-1), []);
  assert.deepEqual(logs[0], ['Bob', true, 0]);
  console.log('  ✓ a suggestion card names who suggested it and when ([suggested] tag); the tag is not a comment');
  assert.deepEqual(logs[1], ['On the page']);
  assert.deepEqual(logs[2].sort(), ['Bob', 'Tester']);
  const file = fs.readFileSync(path.join(ws, 'c.md'), 'utf8');
  assert.match(file, /^# C\n\n\{>>Tester, \d{4}-\d\d-\d\d \d\d:\d\d: Overall fine<<\}\n\nAlpha beta\. Gamma delta\n\nOld text added here\.\n$/, file);
  console.log('  ✓ Comment on page writes the comment on its own line under the title; the card says On the page');
  console.log('  ✓ Suggesting tags what you type with your name and time; Accept all removes the changes’ markup and their tags');
  const open = logs[3];
  assert.deepEqual(open.map((x) => [x.path, x.text, x.author, x.page]), [['c.md', 'Overall fine', 'Tester', true], ['other.md', 'Open question', 'Ann', false]]);
  assert.equal(open[1].quote, 'this');
  console.log('  ✓ the open comments of the workspace: every unresolved thread with its page, quote, author; resolved ones left out');
});
