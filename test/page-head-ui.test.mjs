// The page header and the sidebar (Notion): the Write view shows where the page sits, each folder clickable (it is shown in
// the sidebar), and a star that adds the page to Favorites (settings.json, never the page); a page's front matter icon is
// drawn in the tree and follows a save. Checked on screen and on disk.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import electron from 'electron';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-head-ui-'));
const ws = path.join(tmp, 'ws'), ud = path.join(tmp, 'ud');
fs.mkdirSync(path.join(ws, 'docs', 'sub'), { recursive: true }); fs.mkdirSync(ud);
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ workspace: ws, openTabs: [], mcpPort: 47635 }));
const page = '---\nicon: 🚀\n---\n# Launch\n\nBody.\n';
fs.writeFileSync(path.join(ws, 'docs', 'sub', 'launch.md'), page);
fs.writeFileSync(path.join(ws, 'plain.md'), '---\nicon: not an emoji\n---\n# Plain\n');
const steps = [
  { size: [1400, 900], wait: 1500 },
  { js: "document.querySelector('[data-dir=\"docs\"]').click(); 1", wait: 300 },
  { js: "document.querySelector('[data-dir=\"docs/sub\"]').click(); 1", wait: 600 },
  { js: "[document.querySelector('[data-file=\"docs/sub/launch.md\"] .glyph').textContent, document.querySelector('[data-file=\"plain.md\"] .glyph').textContent, !!document.querySelector('[data-file=\"plain.md\"] .glyph svg')]", log: true, wait: 100 },
  { js: "document.querySelector('[data-file=\"docs/sub/launch.md\"]').click()", wait: 900 },
  { js: "document.querySelector('#view-switch [data-view=\"edit\"]').click()", wait: 1200 },
  { js: "[document.querySelector('#page-head').hidden, [...document.querySelectorAll('#page-head .page-crumb')].map((e) => e.tagName + ':' + e.textContent), document.querySelector('.page-star').getAttribute('aria-pressed')]", log: true, wait: 100 },
  // a folder crumb: the folder is collapsed first, the click expands it and focuses its row
  { js: "document.querySelector('[data-dir=\"docs\"]').click(); document.querySelector('[data-crumb-dir=\"docs/sub\"]').click(); [document.activeElement?.dataset?.dir, document.querySelector('[data-dir=\"docs\"]').getAttribute('aria-expanded')]", log: true, wait: 300 },
  { js: "document.querySelector('.page-star').click(); 1", wait: 1200 },
  { js: "[document.querySelector('.page-star').getAttribute('aria-pressed'), [...document.querySelectorAll('#favorites-list .quick-open')].map((e) => e.dataset.open)]", log: true, wait: 100 },
  { js: 'window.__folioErrors || []', log: true, wait: 100 },
];
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
const stepsFile = path.join(tmp, 'steps.json'); fs.writeFileSync(stepsFile, JSON.stringify(steps));
const child = spawn(electron, ['.', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { env: { ...process.env, FOLIO_USER_DATA: ud, FOLIO_SHOT: stepsFile, FOLIO_NO_OS_NOTIFY: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; child.stdout.on('data', (d) => (log += d)); child.stderr.on('data', (d) => (log += d));
const timer = setTimeout(() => child.kill(), 180000);
child.on('close', () => {
  clearTimeout(timer);
  const logs = log.split('\n').filter((l) => l.startsWith('js ')).map((l) => JSON.parse(l.slice(3)));
  console.log('\npage header ui'); if (process.env.DEBUG) console.log(JSON.stringify(logs, null, 1));
  assert.equal(logs.length, 5, log.slice(-3000)); assert.deepEqual(logs.at(-1), []);
  assert.deepEqual(logs[0], ['🚀', '', true]);
  console.log('  ✓ the sidebar draws a page’s icon (front matter icon:); a value that is not an emoji keeps the page glyph');
  assert.equal(logs[1][0], false); assert.deepEqual(logs[1][1], ['BUTTON:ws', 'BUTTON:docs', 'BUTTON:sub', 'SPAN:launch']); assert.equal(logs[1][2], 'false');
  assert.deepEqual(logs[2], ['docs/sub', 'true']);
  console.log('  ✓ the page header shows where the page sits; a folder click expands and focuses it in the sidebar');
  assert.deepEqual(logs[3], ['true', ['docs/sub/launch.md']]);
  const st = JSON.parse(fs.readFileSync(path.join(ud, 'settings.json'), 'utf8')); assert.deepEqual(st.favorites[ws], ['docs/sub/launch.md']);
  assert.equal(fs.readFileSync(path.join(ws, 'docs', 'sub', 'launch.md'), 'utf8'), page);
  console.log('  ✓ the star adds the page to Favorites (settings.json); the page file is untouched');
});
