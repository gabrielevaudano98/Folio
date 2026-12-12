// Folio — a board checked against the folder around it: shapes that name source paths ({src: services/orders}) whose
// path is gone or changed after the board was last edited, links from the board that lead nowhere (a page, a heading,
// a sheet, another board's shape), and links into the board that name a shape it does not have. Used by `folio check`
// and the check_board_consistency MCP tool. Times come from git when the folder is a repository (a fresh clone gives
// every file the same modification time), from the file system otherwise.
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { findRefs, resolveTarget } from '../renderer/refs-syntax.js';
import { boardTargets } from '../renderer/board-pages.js';

const lineAt = (text, at) => text.slice(0, at).split('\n').length;
// a real date ([[2026-11-23]]) is a daily note made when first opened; 2026-02-30 is no date, so an ordinary link
const isDayRef = (t) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(t).trim()); if (!m) return false; const d = new Date(0); d.setUTCFullYear(+m[1], +m[2] - 1, +m[3]); return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]; };
const lineOf = (n) => n.src?.code?.[0] || 0;

/**
 * when a path last changed: git's last commit time for a clean tracked path, else the newest modification time. git
 * runs asynchronously and only once a path is asked about (a board with no src never starts it).
 */
export function createClock(root) {
  const git = (args) => new Promise((done) => execFile('git', ['-C', root, ...args], { encoding: 'utf8', timeout: 10000, maxBuffer: 16 << 20 }, (err, out) => done(err ? null : out)));
  let ready = null, inRepo = false; const dirty = new Set();
  const init = () => (ready ||= (async () => {
    inRepo = (await git(['rev-parse', '--is-inside-work-tree']))?.trim() === 'true';
    // git status names paths from the top of the repository; the folder may be a subfolder of it
    const prefix = inRepo ? ((await git(['rev-parse', '--show-prefix'])) || '').trim() : '';
    if (inRepo) for (const e of ((await git(['status', '--porcelain', '-z', '--untracked-files=all'])) || '').split('\0')) if (e.length > 3 && e.slice(3).startsWith(prefix)) dirty.add(e.slice(3 + prefix.length));
  })());
  const touchedUnder = (rel) => [...dirty].some((d) => d === rel || d.startsWith(rel.replace(/\/$/, '') + '/'));
  const mtime = async (abs, depth = 0) => {
    const st = await fs.stat(abs);
    if (!st.isDirectory() || depth > 6) return st.mtimeMs;
    let t = st.mtimeMs, n = 0;
    for (const e of await fs.readdir(abs, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name === 'node_modules' || e.isSymbolicLink() || ++n > 2000) continue; // a link inside may lead anywhere: not followed
      t = Math.max(t, await mtime(path.join(abs, e.name), depth + 1));
    }
    return t;
  };
  const clock = async (rel) => {
    const abs = path.join(root, rel);
    await fs.stat(abs); // first: a path deleted from the folder is missing, whatever git last committed
    await init();
    if (inRepo && !touchedUnder(rel)) { const out = (await git(['log', '-1', '--format=%ct', '--', rel]))?.trim(); if (out) return Number(out) * 1000; }
    return mtime(abs);
  };
  clock.isClock = true;
  return clock;
}

/** the source paths a board's shapes name: [{ id, line, src, rel }] (rel null when it leaves the folder) */
export function sourceRefs(model, boardRel) {
  const out = [];
  for (const n of model.nodes) {
    const v = n.data?.src; if (v == null || v === '') continue;
    for (const raw of String(v).split(',').map((s) => s.trim()).filter(Boolean)) {
      // ./ and ../ are from the board's folder; anything else from the top of the folder
      const joined = /^\.\.?\//.test(raw) ? path.posix.join(path.posix.dirname(boardRel), raw) : raw.replace(/^\/+/, '');
      const rel = path.posix.normalize(joined);
      out.push({ id: n.id, line: lineOf(n), src: raw, rel: rel.startsWith('..') || path.posix.isAbsolute(rel) ? null : rel.replace(/\/$/, '') });
    }
  }
  return out;
}

/** missing and stale source paths of one board: [{ path, line, code, message, id }] (all warnings) */
export async function checkSources(root, boardRel, model, getClock = () => createClock(root)) {
  const refs = sourceRefs(model, boardRel), out = [];
  if (!refs.length) return out;
  const clock = getClock.isClock ? getClock : getClock(); // a clock, or a function that makes one when first needed
  const realRoot = await fs.realpath(root);
  const boardAt = await clock(boardRel);
  for (const r of refs) {
    const at = { path: boardRel, line: r.line, id: r.id };
    if (!r.rel) { out.push({ ...at, code: 'src-outside', message: `${r.id}: src ${r.src} leaves the folder; it is not checked` }); continue; }
    // inside the folder, symbolic links followed: a link that leads out of it is not read
    let real;
    try { real = await fs.realpath(path.join(root, r.rel)); } catch { out.push({ ...at, code: 'missing-src', message: `${r.id}: src ${r.src} is not there (moved or deleted?)` }); continue; }
    const inside = path.relative(realRoot, real);
    if (inside.startsWith('..') || path.isAbsolute(inside)) { out.push({ ...at, code: 'src-outside', message: `${r.id}: src ${r.src} leads out of the folder; it is not checked` }); continue; }
    let t;
    try { t = await clock(r.rel); } catch { out.push({ ...at, code: 'missing-src', message: `${r.id}: src ${r.src} is not there (moved or deleted?)` }); continue; }
    if (t > boardAt + 1000) out.push({ ...at, code: 'stale-src', message: `${r.id}: ${r.src} changed on ${new Date(t).toISOString().slice(0, 10)}, after the board was last edited (${new Date(boardAt).toISOString().slice(0, 10)}); check the diagram still matches` });
  }
  return out;
}

const slug = (s) => String(s).trim().toLowerCase().replace(/\s+/g, ' ');
// fenced code is not prose: a # line inside it is no heading
const prose = (text) => { let fence = null; return String(text).split('\n').filter((l) => { const f = /^\s*(`{3,}|~{3,})/.exec(l); if (f) { if (!fence) fence = f[1]; else if (l.trim().startsWith(fence)) fence = null; return false; } return !fence; }).join('\n'); };
const headings = (text) => new Set([...prose(text).matchAll(/^#{1,6}\s+(.+?)\s*#*\s*$/gm)].map((m) => slug(m[1])));
const sheetNames = (text) => new Set([...prose(text).matchAll(/^##\s+(.+?)\s*$/gm)].map((m) => slug(m[1])));

/**
 * A board against its folder: { issues: [{ path, line, code, severity, message }] }. files: every path in the folder;
 * readText(rel): its text. Outbound links (to a page, a heading of it, a sheet of a workbook, a shape of another board),
 * inbound links naming a shape this board does not have, and source paths.
 */
export async function boardConsistency(root, boardRelIn, files, readText, clock = () => createClock(root), { capped = false } = {}) {
  const boardRel = path.posix.normalize(String(boardRelIn).replace(/\\/g, '/')).replace(/^\.\//, ''); // ./Arch.board.md is Arch.board.md
  const text = await readText(boardRel), mine = boardTargets(text), issues = [];
  let clockOnce; const theClock = () => (clockOnce ||= clock()); // one clock for every page: git is asked once
  const cache = new Map(); const textOf = async (p) => { if (!cache.has(p)) cache.set(p, await readText(p).catch(() => '')); return cache.get(p); };
  // the file's prose, and what its shapes say (labels, member lines, data): the code block is skipped by findRefs
  const refs = findRefs(text).map((r) => ({ ...r, line: lineAt(text, r.start) }));
  for (const { model, offset } of mine.pages) {
    const at = (n) => (n ? n + offset : 0);
    for (const n of model.nodes) for (const s of [n.label, ...(n.body || []), ...Object.values(n.data || {})]) for (const r of findRefs(String(s ?? ''))) refs.push({ ...r, line: at(lineOf(n)) });
    for (const e of model.edges) for (const s of [e.label, ...Object.values(e.data || {})]) for (const r of findRefs(String(s ?? ''))) refs.push({ ...r, line: at(e.src?.code?.[0] || 0) });
  }
  for (const r of refs) {
    if (!r.target || isDayRef(r.target)) continue;
    const at = { path: boardRel, line: r.line, severity: 'error' };
    const to = resolveTarget(r.target, files, boardRel);
    if (!to && capped) continue; // the listing stopped short: a target not in it may still be there
    if (!to) { issues.push({ ...at, code: 'broken-link', message: `${r.raw} points at a document that is not there` }); continue; }
    if (!r.part || r.part.startsWith('^')) continue;
    const t = await textOf(to);
    if (/\.board\.md$/i.test(to)) { if (!boardTargets(t).has(r.part)) issues.push({ ...at, code: 'missing-shape', message: `${r.raw}: ${to} has no shape, connector or page "${r.part}"` }); }
    else if (/\.sheet\.md$/i.test(to)) { const name = r.part.split('!')[0]; if (!/^\$?[A-Z]+\$?\d+(:\$?[A-Z]+\$?\d+)?$/i.test(r.part) && !sheetNames(t).has(slug(name.replace(/^'|'$/g, '')))) issues.push({ ...at, code: 'missing-sheet', message: `${r.raw}: ${to} has no sheet "${name}"` }); }
    else if (/\.md$/i.test(to) && !/\.slides\.md$/i.test(to) && !headings(t).has(slug(r.part))) issues.push({ ...at, code: 'missing-heading', message: `${r.raw}: ${to} has no heading "${r.part}"` });
  }
  // links into this board: the shape they name must be here
  for (const f of files) {
    if (f === boardRel || !/\.md$/i.test(f)) continue;
    const t = await textOf(f);
    for (const r of findRefs(t)) {
      if (!r.target || !r.part || r.part.startsWith('^') || resolveTarget(r.target, files, f) !== boardRel) continue;
      if (!mine.has(r.part)) issues.push({ path: f, line: lineAt(t, r.start), severity: 'error', code: 'missing-shape', message: `${r.raw}: this board has no shape, connector or page "${r.part}"` });
    }
  }
  for (const { model, offset } of mine.pages) for (const w of await checkSources(root, boardRel, model, theClock)) issues.push({ ...w, line: w.line + (w.line ? offset : 0), severity: 'warning' });
  return { issues };
}
