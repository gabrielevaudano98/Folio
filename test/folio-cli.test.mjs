// `folio check` and the git merge driver for .board.md, run as CI and git run them (node bin/folio.mjs).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseBoardDoc, boardModel } from '../src/renderer/board-doc.js';
import { renderBoardSvg } from '../src/renderer/board-render.js';

const BIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../bin/folio.mjs');
const folio = (args, cwd) => spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8' });
const git = (args, cwd) => { const r = spawnSync('git', args, { cwd, encoding: 'utf8' }); return r; };
const ok = (m) => console.log(`  ✓ ${m}`);
console.log('folio command line');
let n = 0;

// folio check: 0 on a clean folder, 1 on a link to a missing shape, a broken link, a lint error or a stale export
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-check-'));
  const w = (p, t) => { fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true }); fs.writeFileSync(path.join(dir, p), t); };
  const board = '# System\n\n```board\napi: rect "API"\ndb: cylinder "DB"\napi -> db =reads\n```\n';
  w('System.board.md', board);
  w('notes/Page.md', '# Page\n\nSee [[System.board#api]], [[System.board#reads]], [[System]] and [[2026-11-23]].\n\n```\n[[Nowhere]] in code is not a link\n```\n');
  w('.git/ignored.md', '[[Nowhere]]');
  w('System.svg', renderBoardSvg(boardModel(parseBoardDoc(board)), { source: board, title: 'System' }));
  let r = folio(['check'], dir);
  assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /3 files checked: 0 errors/);
  w('notes/Page.md', '# Page\n\n[[System.board#nope]]\n\nand [[Nowhere]]\n');
  r = folio(['check', dir, '--json'], os.tmpdir());
  assert.equal(r.status, 1);
  assert.deepEqual(JSON.parse(r.stdout).errors.map((e) => [e.path, e.line, e.code]), [['notes/Page.md', 3, 'missing-shape'], ['notes/Page.md', 5, 'broken-link']]);
  w('notes/Page.md', '# Page\n');
  w('System.board.md', board.replace('db: cylinder "DB"', 'db: cylinder "DB"\nbad line here'));
  r = folio(['check'], dir);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /^System\.board\.md:\d+: error: .*\[syntax\]$/m);
  assert.match(r.stdout, /^System\.svg: error: exported from an older System\.board\.md; export it again \[stale-export\]$/m);
  assert.equal(folio(['check', path.join(dir, 'missing-folder')], dir).status, 2);
  fs.rmSync(dir, { recursive: true, force: true });
  ok('folio check exits 0 on a clean folder and 1 on a missing shape, a broken link, a board lint error or a stale exported image'); n++;
}

// the merge driver: concurrent edits to different elements merge with no conflict markers; the same field conflicts
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-merge-'));
  const g = (...a) => { const r = git(a, dir); return r; };
  g('init', '-q', '-b', 'main'); g('config', 'user.email', 't@example.com'); g('config', 'user.name', 'T'); g('config', 'commit.gpgsign', 'false');
  const r0 = folio(['merge-driver', '--install'], dir);
  assert.equal(r0.status, 0, r0.stderr);
  assert.equal(fs.readFileSync(path.join(dir, '.gitattributes'), 'utf8'), '*.board.md merge=folio-board\n');
  assert.equal(folio(['merge-driver', '--install'], dir).status, 0); assert.equal(fs.readFileSync(path.join(dir, '.gitattributes'), 'utf8'), '*.board.md merge=folio-board\n', 'installing twice adds one line');
  const f = path.join(dir, 'Flow.board.md');
  const base = '# Flow\n\nProse.\n\n```board\na: rect "A"\nb: rect "B"\nc: rect "C"\n\na -> b\n```\n';
  fs.writeFileSync(f, base); g('add', '-A'); g('commit', '-qm', 'base');
  g('checkout', '-qb', 'other');
  fs.writeFileSync(f, base.replace('a: rect "A"', 'a: rect "A (theirs)"').replace('a -> b\n', 'a -> b\nb -> c "next"\n')); g('commit', '-qam', 'theirs');
  g('checkout', '-q', 'main');
  fs.writeFileSync(f, base.replace('b: rect "B"', 'b: diamond "B?"').replace('Prose.', 'Prose, edited.')); g('commit', '-qam', 'ours');
  const m = g('merge', '-q', '--no-edit', 'other');
  assert.equal(m.status, 0, m.stdout + m.stderr);
  const merged = fs.readFileSync(f, 'utf8');
  assert.ok(!/^(<<<<<<<|=======|>>>>>>>)/m.test(merged), merged);
  for (const part of ['Prose, edited.', 'a: rect "A (theirs)"', 'b: diamond "B?"', 'b -> c "next"']) assert.ok(merged.includes(part), `${part} in ${merged}`);
  // the same label changed on both sides: a real conflict, reported by git with markers
  g('checkout', '-qb', 'x'); fs.writeFileSync(f, merged.replace('"A (theirs)"', '"A on x"')); g('commit', '-qam', 'x');
  g('checkout', '-q', 'main'); fs.writeFileSync(f, merged.replace('"A (theirs)"', '"A on main"')); g('commit', '-qam', 'main');
  const c = g('merge', '-q', '--no-edit', 'x');
  assert.notEqual(c.status, 0);
  assert.match(fs.readFileSync(f, 'utf8'), /^<<<<<<< ours\n[\s\S]*A on main[\s\S]*=======\n[\s\S]*A on x[\s\S]*>>>>>>> theirs$/m);
  fs.rmSync(dir, { recursive: true, force: true });
  ok('the git merge driver merges concurrent edits to different elements of a board with no conflict markers; the same field still conflicts'); n++;
}
console.log(`\n${n} command line checks passed`);
