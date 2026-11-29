// Importing another app's export (Notion "Markdown & CSV" zip) from ••• → Import: a folder named after the file, one page
// per exported page with its sub-pages in their folder, links between them as [[wiki links]], pictures copied into .asset.
// Checked on disk. (OPML and Evernote are converted by the same code path; their converters are in importers.test.mjs.)
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import electron from 'electron';
import JSZip from 'jszip';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-import-ui-'));
const ws = path.join(tmp, 'ws'), ud = path.join(tmp, 'ud');
fs.mkdirSync(ws); fs.mkdirSync(ud);
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ workspace: ws, openTabs: [], mcpPort: 47633 }));
fs.writeFileSync(path.join(ws, 'home.md'), '# Home\n');
const id = '0123456789abcdef0123456789abcdef', cid = 'fedcba9876543210fedcba9876543210';
const zip = new JSZip();
zip.file(`Plan ${id}.md`, `# Plan\n\nGo to [Child](Plan%20${id}/Child%20${cid}.md).\n\n![photo](Plan%20${id}/photo.png)\n`);
zip.file(`Plan ${id}/Child ${cid}.md`, '# Child\n\nHi\n');
zip.file(`Plan ${id}/photo.png`, fs.readFileSync(new URL('../build/icon.png', import.meta.url)));
const importFile = path.join(tmp, 'Notion export.zip'); fs.writeFileSync(importFile, await zip.generateAsync({ type: 'uint8array' }));
const exportDir = path.join(tmp, 'out'); fs.mkdirSync(exportDir);
const steps = [
  { size: [1400, 900], wait: 1200 },
  { js: "document.querySelector('[data-file=\"home.md\"]').click()", wait: 900 },
  { js: "document.querySelector('#btn-more').click(); true", wait: 400 },
  { js: "[...document.querySelectorAll('#menu .menu-item')].find((b) => b.textContent.startsWith('Import')).click(); true", wait: 3000 },
  { js: 'document.querySelector(".toast")?.textContent || ""', log: true, wait: 100 },
  // the imported folder exported back as plain Markdown with sub-pages and an index (sidebar → right-click the folder)
  { js: "(() => { const r = document.querySelector('[data-dir=\"Notion export\"]'); const b = r.getBoundingClientRect(); r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 20, clientY: b.top + 5 })); return 1; })()", wait: 400 },
  { js: "[...document.querySelectorAll('#menu .menu-item')].find((b) => b.textContent.startsWith('Export folder')).click(); true", wait: 2000 },
  { js: 'window.__folioErrors || []', log: true, wait: 100 },
];
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
const stepsFile = path.join(tmp, 'steps.json'); fs.writeFileSync(stepsFile, JSON.stringify(steps));
const child = spawn(electron, ['.', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { env: { ...process.env, FOLIO_USER_DATA: ud, FOLIO_SHOT: stepsFile, FOLIO_NO_OS_NOTIFY: '1', FOLIO_IMPORT_FILE: importFile, FOLIO_EXPORT_DIR: exportDir }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; child.stdout.on('data', (d) => (log += d)); child.stderr.on('data', (d) => (log += d));
const timer = setTimeout(() => child.kill(), 120000);
child.on('close', () => {
  clearTimeout(timer);
  const logs = log.split('\n').filter((l) => l.startsWith('js ')).map((l) => JSON.parse(l.slice(3)));
  console.log('\nimport ui'); if (process.env.DEBUG) console.log(JSON.stringify(logs, null, 1));
  assert.equal(logs.length, 2, log.slice(-3000)); assert.deepEqual(logs.at(-1), []);
  assert.match(logs[0], /Imported 2 pages from Notion export/);
  const dir = path.join(ws, 'Notion export');
  const plan = fs.readFileSync(path.join(dir, 'Plan.md'), 'utf8');
  const m = /!\[photo\]\(([^)]+)\)/.exec(plan); assert.ok(m, plan);
  assert.equal(plan, `# Plan\n\nGo to [[Child]].\n\n![photo](${m[1]})\n`);
  assert.match(decodeURI(m[1]), /^\.asset\/.*photo\.png$/); assert.ok(fs.existsSync(path.join(dir, decodeURI(m[1]))));
  assert.equal(fs.readFileSync(path.join(dir, 'Plan', 'Child.md'), 'utf8'), '# Child\n\nHi\n');
  console.log('  ✓ a Notion zip becomes a folder of pages: ids gone, sub-pages in their folder, [[links]], pictures in .asset');
  const out = path.join(exportDir, 'Notion export');
  assert.equal(fs.readFileSync(path.join(out, 'index.md'), 'utf8'), '# Notion export\n\n- [Plan](Plan.md)\n  - [Child](Plan/Child.md)\n');
  assert.equal(fs.readFileSync(path.join(out, 'Plan.md'), 'utf8'), `# Plan\n\nGo to [Child](Plan/Child.md).\n\n![photo](${m[1]})\n`);
  assert.ok(fs.existsSync(path.join(out, decodeURI(m[1])))); assert.equal(fs.readFileSync(path.join(out, 'Plan', 'Child.md'), 'utf8'), '# Child\n\nHi\n');
  assert.equal(fs.readFileSync(path.join(dir, 'Plan.md'), 'utf8'), plan); // the source is unchanged
  console.log('  ✓ Export folder writes its pages, sub-pages and .asset files as plain Markdown with an index.md; [[links]] become relative links');
});
