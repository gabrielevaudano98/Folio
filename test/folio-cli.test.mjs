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

// pages: a link to a page or to a shape on a later page is fine; lint and a missing shape on a later page are found, with file lines
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-pages-'));
  const w = (p, t) => fs.writeFileSync(path.join(dir, p), t);
  w('Flow.board.md', '# Flow\n\n```board\na: rect "A"\n```\n\n## Page: Second\n\n```board\nb: rect "B"\nb -> b\nbad line here\n```\n');
  w('Page.md', '# P\n\n[[Flow.board#b]] [[Flow.board#Second]] [[Flow.board#second]] [[Flow.board#Page 1]]\n');
  let r = folio(['check', dir, '--json'], os.tmpdir()), j = JSON.parse(r.stdout);
  assert.deepEqual(j.errors.map((e) => [e.path, e.code]), [['Flow.board.md', 'syntax']], r.stdout);
  assert.equal(j.errors[0].line, 12, 'the line is in the file, not in the page'); assert.match(j.errors[0].message, /^Line 12/, 'and so is the line in the message');
  w('Page.md', '# P\n\n[[Flow.board#Third]] [[Flow.board#b]]\n');
  r = folio(['check', dir, '--json'], os.tmpdir()); j = JSON.parse(r.stdout);
  assert.deepEqual(j.errors.filter((e) => e.path === 'Page.md').map((e) => [e.line, e.code]), [[3, 'missing-shape']]);
  fs.rmSync(dir, { recursive: true, force: true });
  ok('folio check reads every page of a board: lint lines in the file, links to a page or a shape on any page'); n++;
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
// shapes that name source paths: gone, or changed after the board (git times); and the board against its folder
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-src-'));
  const w = (p, t) => { fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true }); fs.writeFileSync(path.join(dir, p), t); };
  const g = (...a) => git(a, dir);
  const at = (d) => ({ ...process.env, GIT_AUTHOR_DATE: d, GIT_COMMITTER_DATE: d });
  const commit = (msg, d) => { g('add', '-A'); spawnSync('git', ['commit', '-qm', msg], { cwd: dir, env: at(d) }); };
  g('init', '-q', '-b', 'main'); g('config', 'user.email', 't@example.com'); g('config', 'user.name', 'T'); g('config', 'commit.gpgsign', 'false');
  w('services/orders/index.js', 'v1'); w('services/pay.js', 'v1'); w('docs/Spec.md', '# Spec\n\n## Retries\n'); w('Budget.sheet.md', '# Budget\n\n## Costs\n\n| a |\n|---|\n| 1 |\n');
  commit('code', '2026-01-01T10:00:00Z');
  w('Arch.board.md', '# Arch\n\nSee [[Spec#Retries]].\n\n```board\norders: component "Orders" {src: services/orders}\npay: component "Pay [[Spec#Nope]]" {src: services/pay.js}\ngone: rect "Gone" {src: services/gone}\nout: rect "Out" {src: ../../etc}\ncost: rect "Cost" {sheet: "[[Budget.sheet#Costs]]", cell: "[[Budget.sheet#$A$1]]", other: "[[Budget.sheet#Nope]]", day: "[[2026-02-30]]"}\n```\n');
  w('Notes.md', '# Notes\n\n[[Arch.board#orders]] and [[Arch.board#missing]]\n');
  commit('board', '2026-02-01T10:00:00Z');
  w('services/pay.js', 'v2'); commit('pay changed', '2026-03-01T10:00:00Z');
  // a path deleted (not yet committed) is missing; a link that leads out of the folder is outside
  fs.rmSync(path.join(dir, 'services/orders'), { recursive: true });
  // (a symbolic link needs a privilege on Windows: without it, that case is left out)
  const away = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-away-')); let linked = true; try { fs.symlinkSync(away, path.join(dir, 'services/link'), 'dir'); } catch { linked = false; }
  if (linked) { w('Arch.board.md', fs.readFileSync(path.join(dir, 'Arch.board.md'), 'utf8').replace('out: rect "Out" {src: ../../etc}', 'out: rect "Out" {src: ../../etc}\nlnk: rect "Link" {src: services/link}')); g('add', 'Arch.board.md'); spawnSync('git', ['commit', '-qm', 'link'], { cwd: dir, env: at('2026-02-01T10:00:00Z') }); }
  const r = folio(['check', dir, '--json'], os.tmpdir()); const out = JSON.parse(r.stdout);
  const codes = out.warnings.filter((x) => /src/.test(x.code)).map((x) => [x.code, x.message.split(':')[0]]);
  assert.deepEqual(codes, [['missing-src', 'orders'], ['stale-src', 'pay'], ['missing-src', 'gone'], ['src-outside', 'out'], ...(linked ? [['src-outside', 'lnk']] : [])], JSON.stringify(out.warnings));
  assert.match(out.warnings.find((x) => x.code === 'stale-src').message, /2026-03-01.*2026-02-01/);
  // a fresh clone gives every file the same modification time: git times still tell
  const clone = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-clone-')); spawnSync('git', ['clone', '-q', dir, clone]);
  const rc = JSON.parse(folio(['check', clone, '--json'], os.tmpdir()).stdout);
  assert.deepEqual(rc.warnings.filter((x) => x.code === 'stale-src').map((x) => x.message.split(':')[0]), ['pay'], 'stale in a fresh clone too');
  // the MCP check: links out of the board (prose, labels, data), links into it, and the same src warnings
  const { boardConsistency } = await import('../src/main/board-consistency.js');
  const files = ['Arch.board.md', 'Notes.md', 'docs/Spec.md', 'Budget.sheet.md', 'services/orders/index.js', 'services/pay.js'];
  const { issues } = await boardConsistency(dir, './Arch.board.md', files, async (p) => fs.readFileSync(path.join(dir, p), 'utf8'));
  assert.deepEqual(issues.map((x) => [x.path, x.code, x.severity]), [['Arch.board.md', 'missing-heading', 'error'], ['Arch.board.md', 'missing-sheet', 'error'], ['Arch.board.md', 'broken-link', 'error'], ['Notes.md', 'missing-shape', 'error'], ['Arch.board.md', 'missing-src', 'warning'], ['Arch.board.md', 'stale-src', 'warning'], ['Arch.board.md', 'missing-src', 'warning'], ['Arch.board.md', 'src-outside', 'warning'], ...(linked ? [['Arch.board.md', 'src-outside', 'warning']] : [])], JSON.stringify(issues, null, 1));
  fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(clone, { recursive: true, force: true }); fs.rmSync(away, { recursive: true, force: true });
  ok('folio check and check_board_consistency warn about src paths that are gone or changed after the board (git times, also in a fresh clone); links in and out of a board are checked'); n++;
}
console.log(`\n${n} command line checks passed`);
