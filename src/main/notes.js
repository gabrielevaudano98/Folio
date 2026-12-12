// Folio — notes core. Pure Node, shared by the app (IPC + HTTP MCP) and the stdio MCP bridge.
import fs from 'node:fs/promises';
import fss from 'node:fs';
import path from 'node:path';
import { findRefs, resolveTarget, rewriteRefs, findMentions } from '../renderer/refs-syntax.js';
import { writeAtomic, writeNew } from './atomic.js';
import { parseQuery, matchContent, iconOf } from '../renderer/search-core.js';

export const NOTE_EXT = ['.md', '.markdown', '.mdx', '.txt'];
const IGNORE = new Set(['node_modules', '.git', '.obsidian', '.trash', '.DS_Store', 'dist', 'build']);
const MAX_FILES = 5000;

export class NotesError extends Error {}

export function createNotes(getRoot) {
  const root = () => {
    const r = getRoot();
    if (!r) throw new NotesError('No folder is open in Folio. Open a folder first.');
    return path.resolve(r);
  };

  /** the real location of a path, following links; a path that does not exist yet is judged by its nearest existing parent */
  function real(p) {
    let cur = p; const rest = [];
    for (;;) {
      try { const r = fss.realpathSync(cur); return rest.length ? path.join(r, ...rest.reverse()) : r; }
      catch (e) {
        if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') throw e;
        if (fss.lstatSync(cur, { throwIfNoEntry: false })?.isSymbolicLink()) throw new NotesError('That path is a broken link, so it is not available.');
        const up = path.dirname(cur); if (up === cur) return p;
        rest.push(path.basename(cur)); cur = up;
      }
    }
  }
  const inside = (base, p) => p === base || p.startsWith(base + path.sep);

  /**
   * Turn a path inside the workspace into an absolute one, or throw. It refuses paths that leave the workspace
   * (also through a link), hidden files and folders (.git, .env, .ssh), and, when asked, the workspace folder itself.
   * `allowAsset` lets the app's own asset code reach the visible `.asset` folders (never the MCP tools).
   */
  function resolve(rel, { mustBeNote = false, notRoot = false, allowAsset = false } = {}) {
    if (typeof rel !== 'string' || !rel.trim()) throw new NotesError('A relative path is required.');
    const base = root();
    const abs = path.resolve(base, rel.replace(/^[/\\]+/, ''));
    if (!inside(base, abs)) throw new NotesError(`Path escapes the workspace: ${rel}`);
    if (abs === base) { if (notRoot) throw new NotesError('The workspace folder itself cannot be changed this way.'); return abs; }
    let realBase; try { realBase = fss.realpathSync(base); } catch { realBase = base; }
    const realAbs = real(abs);
    if (!inside(realBase, realAbs)) throw new NotesError(`Path leaves the workspace through a link: ${rel}`);
    // hidden means hidden by name or by where a link really leads (public -> .git)
    const hidden = (from, to) => path.relative(from, to).split(path.sep).some((seg) => seg.startsWith('.') && !(allowAsset && seg === '.asset'));
    if (hidden(base, abs) || hidden(realBase, realAbs)) throw new NotesError(`Hidden files and folders are not available: ${rel}`);
    if (mustBeNote && !NOTE_EXT.includes(path.extname(abs).toLowerCase())) {
      throw new NotesError(`Only Markdown or text files can be written (${NOTE_EXT.join(', ')}).`);
    }
    return abs;
  }
  /** an absolute path that must lie inside the workspace (same checks as resolve) */
  function contain(absPath, opts) {
    const rel = path.relative(root(), path.resolve(absPath));
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw new NotesError(`Path escapes the workspace: ${absPath}`);
    return resolve(rel, opts);
  }
  const relOf = (abs) => path.relative(root(), abs).split(path.sep).join('/');

  const linkOk = (abs) => { try { contain(abs); return true; } catch { return false; } };

  async function walk(dir, out, depth = 0) {
    if (depth > 12) { out.deep = true; return; } // deeper folders are not listed: whoever needs the whole folder is told (notePaths' capped)
    if (out.length >= MAX_FILES) return;
    let entries;
    try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith('.') || IGNORE.has(e.name)) continue;
      const abs = path.join(dir, e.name);
      if (e.isSymbolicLink() && !linkOk(abs)) continue; // a link that leaves the workspace is not part of it
      if (e.isDirectory()) await walk(abs, out, depth + 1);
      else if (NOTE_EXT.includes(path.extname(e.name).toLowerCase())) out.push(abs);
    }
  }

  async function tree(dir = root(), depth = 0) {
    let entries;
    try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return []; }
    const nodes = [];
    for (const e of entries) {
      if (e.name.startsWith('.') || IGNORE.has(e.name)) continue;
      const abs = path.join(dir, e.name);
      if (e.isSymbolicLink() && !linkOk(abs)) continue;
      if (e.isDirectory()) {
        if (depth >= 10) continue;
        const children = await tree(abs, depth + 1);
        if (e.name === 'assets' && !children.length) continue; // a legacy picture folder holds no pages: not shown
        nodes.push({ type: 'dir', name: e.name, path: relOf(abs), children });
      } else if (NOTE_EXT.includes(path.extname(e.name).toLowerCase())) {
        nodes.push({ type: 'file', name: e.name, path: relOf(abs) });
      }
    }
    return nodes.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, undefined, { numeric: true }) : a.type === 'dir' ? -1 : 1));
  }

  async function list({ folder = '', limit = 500 } = {}) {
    const start = folder ? resolve(folder) : root();
    const files = [];
    await walk(start, files);
    const stats = await Promise.all(files.slice(0, limit).map(async (f) => {
      const s = await fs.stat(f).catch(() => null);
      return { path: relOf(f), bytes: s?.size ?? 0, modified: s ? new Date(s.mtimeMs).toISOString() : null };
    }));
    return stats.sort((a, b) => (b.modified || '').localeCompare(a.modified || ''));
  }

  /** every note's path, unsorted and without stat (a whole-folder scan only needs the names); capped: the listing stopped at MAX_FILES */
  async function notePaths() {
    const files = []; await walk(root(), files);
    return { paths: files.slice(0, MAX_FILES).map(relOf), capped: files.length >= MAX_FILES || !!files.deep }; // walk() can pass the cap inside one folder
  }

  async function read(rel, { fromLine, toLine } = {}) {
    const abs = resolve(rel);
    let text;
    try { text = await fs.readFile(abs, 'utf8'); } catch { throw new NotesError(`Note not found: ${rel}`); }
    if (fromLine || toLine) {
      const lines = text.split('\n');
      const a = Math.max(1, fromLine || 1), b = Math.min(lines.length, toLine || lines.length);
      return lines.slice(a - 1, b).join('\n');
    }
    return text;
  }

  async function write(rel, content, { overwrite = true, expect } = {}) { // expect: write only if the note still holds exactly that text (checked by writeAtomic right before the replace)
    const abs = resolve(rel, { mustBeNote: true });
    if (!overwrite) { // exclusive create: an existing note is never read or replaced, and nothing can appear in between
      await fs.mkdir(path.dirname(abs), { recursive: true });
      await writeNew(abs, content).catch((e) => Promise.reject(e.code === 'EEXIST' ? new NotesError(`A note already exists at ${rel}.`) : e));
      return { path: relOf(abs), before: null, after: content, created: true };
    }
    const before = await fs.readFile(abs, 'utf8').catch((e) => (e.code === 'ENOENT' || e.code === 'ENOTDIR' ? null : Promise.reject(e))); // one read, no exists-then-read gap
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await writeAtomic(abs, content, typeof expect === 'string' ? { expect } : {});
    return { path: relOf(abs), before, after: content, created: before === null };
  }

  async function edit(rel, edits) {
    const abs = resolve(rel, { mustBeNote: true });
    const before = await read(rel);
    let text = before;
    for (const [i, e] of edits.entries()) {
      const count = text.split(e.oldText).length - 1;
      if (count === 0) throw new NotesError(`Edit ${i + 1}: oldText not found in ${rel}. Read the note again and copy the text exactly.`);
      if (count > 1 && !e.replaceAll) throw new NotesError(`Edit ${i + 1}: oldText appears ${count} times; add surrounding context or set replaceAll.`);
      text = e.replaceAll ? text.split(e.oldText).join(e.newText) : text.replace(e.oldText, () => e.newText);
    }
    await writeAtomic(abs, text);
    return { path: relOf(abs), before, after: text, created: false };
  }

  async function append(rel, addition, { underHeading } = {}) {
    const abs = resolve(rel, { mustBeNote: true });
    const before = await fs.readFile(abs, 'utf8').catch(() => '');
    let text;
    if (underHeading) {
      const lines = before.split('\n');
      const idx = lines.findIndex((l) => /^#{1,6}\s/.test(l) && l.replace(/^#+\s*/, '').trim().toLowerCase() === underHeading.trim().toLowerCase());
      if (idx === -1) throw new NotesError(`Heading not found: ${underHeading}`);
      const level = lines[idx].match(/^#+/)[0].length;
      let end = lines.length;
      for (let j = idx + 1; j < lines.length; j++) {
        const m = lines[j].match(/^(#{1,6})\s/);
        if (m && m[1].length <= level) { end = j; break; }
      }
      while (end > idx + 1 && lines[end - 1].trim() === '') end--;
      lines.splice(end, 0, addition);
      text = lines.join('\n');
    } else {
      text = before ? before.replace(/\n*$/, '\n\n') + addition + '\n' : addition + '\n';
    }
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await writeAtomic(abs, text);
    return { path: relOf(abs), before, after: text, created: !before };
  }

  async function search(query, { regex = false, caseSensitive = false, limit = 100, folder = '' } = {}) {
    if (!query) throw new NotesError('A query is required.');
    let re;
    try { re = new RegExp(regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), caseSensitive ? '' : 'i'); }
    catch (e) { throw new NotesError(`Invalid regular expression: ${e.message}`); }
    const files = [];
    await walk(folder ? resolve(folder) : root(), files);
    const results = [];
    for (const f of files) {
      const text = await fs.readFile(f, 'utf8').catch(() => '');
      const lines = text.split('\n');
      const name = path.basename(f);
      const nameHit = re.test(name);
      const matches = [];
      lines.forEach((l, i) => { if (re.test(l)) matches.push({ line: i + 1, text: l.trim().slice(0, 240) }); });
      if (matches.length || nameHit) {
        results.push({ path: relOf(f), matches: matches.slice(0, 8), total: matches.length });
        if (results.length >= limit) break;
      }
    }
    return results;
  }

  /*
   * The search window (Ctrl+P): every note's text is kept in memory, keyed by path and checked against mtime and size,
   * so after the first pass only changed notes are read again. An empty query returns every note with its last edit and
   * page icon (the recent list); a query returns the notes whose text has every term, with a snippet. Read in batches,
   * so the main process never holds the CPU for long.
   */
  const textCache = { root: '', map: new Map(), bytes: 0 };
  const CACHE_MAX = 96 * 1024 * 1024, CACHE_FILE_MAX = 2 * 1024 * 1024;
  async function loadNote(abs) {
    const st = await fs.stat(abs).catch(() => null);
    if (!st) return null;
    const c = textCache.map.get(abs);
    if (c && c.m === st.mtimeMs && c.s === st.size) return c;
    if (c) { textCache.bytes -= c.text.length * 4; textCache.map.delete(abs); }
    return readEntry(abs);
  }
  /** the first `size` bytes behind a handle, as text */
  async function readUpTo(fh, size) {
    const buf = Buffer.allocUnsafe(size); let n = 0;
    while (n < size) { const { bytesRead } = await fh.read(buf, n, size - n, n); if (!bytesRead) break; n += bytesRead; }
    return buf.subarray(0, n).toString('utf8');
  }
  /** stat and text from one handle, so the size and date stored with the text belong to that text */
  async function readEntry(abs) {
    const fh = await fs.open(abs, 'r').catch(() => null);
    if (!fh) return null;
    let st, text = '';
    try {
      st = await fh.stat().catch(() => null);
      if (st && st.size <= CACHE_FILE_MAX * 4) text = await readUpTo(fh, st.size).catch(() => ''); // never more than was stat'ed, even if the file grows meanwhile
    } finally { await fh.close().catch(() => {}); }
    if (!st) return null;
    const created = Math.min(st.birthtimeMs > 0 ? st.birthtimeMs : st.mtimeMs, st.mtimeMs); // a copy that kept its old mtime was created no later than that
    if (st.size > CACHE_FILE_MAX * 4) return { m: st.mtimeMs, s: st.size, c: created, text: '', low: '', icon: '' }; // a huge file is listed, not searched
    const e = { m: st.mtimeMs, s: st.size, c: created, text, low: text.toLowerCase(), icon: iconOf(text) };
    const prev = textCache.map.get(abs); if (prev) { textCache.bytes -= prev.text.length * 4; textCache.map.delete(abs); } // a concurrent find may have stored it meanwhile
    if (st.size <= CACHE_FILE_MAX && textCache.bytes + text.length * 4 <= CACHE_MAX) { textCache.map.set(abs, e); textCache.bytes += text.length * 4; }
    return e;
  }
  /* paths: only these notes (inside the folder, at most MAX_FILES), for the ones a capped walk did not reach */
  async function find(query = '', { folder = '', limit = 400, paths = null } = {}) {
    const base = root();
    if (textCache.root !== base) { textCache.root = base; textCache.map.clear(); textCache.bytes = 0; }
    const q = parseQuery(query);
    const files = [];
    if (Array.isArray(paths)) { // each is checked like any path (real path included), 100 at a time so the main process stays free
      const list = paths.slice(0, MAX_FILES);
      for (let i = 0; i < list.length; i += 100) {
        for (const p of list.slice(i, i + 100)) { try { files.push(resolve(p, { mustBeNote: true })); } catch { /* outside the folder or not a note */ } }
        if (i + 100 < list.length) { await new Promise((r) => setImmediate(r)); if (root() !== base) return []; } // another folder opened meanwhile: these paths were its predecessor's
      }
    }
    else await walk(folder ? resolve(folder) : base, files);
    if (!folder && !paths) { const seen = new Set(files); for (const [k, v] of textCache.map) if (!seen.has(k)) { textCache.bytes -= v.text.length * 4; textCache.map.delete(k); } }
    const out = [];
    for (let i = 0; i < files.length; i += 48) {
      const batch = files.slice(i, i + 48);
      const notes = await Promise.all(batch.map(loadNote));
      if (root() !== base) return []; // the folder changed while reading: paths relative to the new one would be wrong
      batch.forEach((abs, k) => {
        const n = notes[k]; if (!n) return;
        const row = { path: relOf(abs), modified: Math.round(n.m), created: Math.round(n.c || n.m), icon: n.icon };
        if (!q.terms.length) { out.push(row); return; }
        const hit = matchContent(n.text, q.terms, { low: n.low });
        if (hit) out.push({ ...row, ...hit });
      });
    }
    if (q.terms.length && out.length > limit) out.sort((a, b) => b.total - a.total).length = limit;
    return out;
  }

  async function outline(rel) {
    const text = await read(rel);
    const out = [];
    let fence = false;
    text.split('\n').forEach((l, i) => {
      if (/^\s*(```|~~~)/.test(l)) fence = !fence;
      const m = !fence && l.match(/^(#{1,6})\s+(.*)$/);
      if (m) out.push({ level: m[1].length, text: m[2].replace(/\s+#+\s*$/, '').trim(), line: i + 1 });
    });
    return out;
  }

  async function move(from, to) {
    const a = resolve(from, { notRoot: true });
    const isDir = (await fs.stat(a).catch(() => null))?.isDirectory();
    const b = resolve(to, { mustBeNote: !isDir, notRoot: true });
    if (await fs.stat(b).then(() => true, () => false)) throw new NotesError(`Destination exists: ${to}`);
    await fs.mkdir(path.dirname(b), { recursive: true });
    await fs.rename(a, b);
    return { from: relOf(a), to: relOf(b) };
  }

  /* references between documents */
  async function allTexts() {
    const files = (await list({ limit: 20000 })).map((f) => f.path);
    const texts = await Promise.all(files.map((f) => fs.readFile(resolve(f), 'utf8').catch(() => '')));
    return { files, texts };
  }
  /** after a move, point every reference that targeted `from` at `to`; returns the paths rewritten, with `.failed`
   * listing the files that could not be updated (one failure does not stop the others) and `.skipped` the ones `skip(rel)`
   * left as they are (a locked page keeps its old link) */
  async function rewriteAfterMove(from, to, onBefore, { skip } = {}) {
    const { files, texts } = await allTexts();
    const before = files.map((f) => (f === to ? from : f));
    const changed = []; changed.failed = []; changed.skipped = [];
    for (let i = 0; i < files.length; i++) {
      if (!texts[i] || !/\[\[|\{\{/.test(texts[i])) continue;
      const next = rewriteRefs(texts[i], before[i], from, to, before);
      if (next === texts[i]) continue;
      if (skip?.(files[i], before[i])) { changed.skipped.push(files[i]); continue; }
      try { if (onBefore) await onBefore(files[i], texts[i]); await writeAtomic(resolve(files[i]), next); changed.push(files[i]); } catch { changed.failed.push(files[i]); }
    }
    return changed;
  }
  async function backlinks(target) {
    const { files, texts } = await allTexts(); const want = relOf(resolve(target)); const out = [];
    files.forEach((f, i) => {
      const lines = texts[i].split('\n');
      for (const r of findRefs(texts[i])) if (resolveTarget(r.target, files, f) === want) {
        const line = texts[i].slice(0, r.start).split('\n').length;
        out.push({ path: f, line, kind: r.kind, ref: r.raw, text: lines[line - 1].trim().slice(0, 200) });
      }
    });
    return out;
  }
  /** documents that name `target` in plain text without linking to it */
  async function unlinkedMentions(target) {
    const { files, texts } = await allTexts(); const want = relOf(resolve(target)); const out = [];
    const name = want.split('/').pop().replace(/(\.(slides|board|sheet))?\.(md|markdown|mdx|txt)$/i, '');
    files.forEach((f, i) => { if (f === want || !/\.(md|markdown|mdx|txt)$/i.test(f)) return; for (const m of findMentions(texts[i], name)) if (out.length < 300) out.push({ path: f, name, ...m }); });
    return out;
  }
  const isDayRef = (t) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(t).split('#')[0].trim()); if (!m) return false; const d = new Date(0); d.setUTCFullYear(+m[1], +m[2] - 1, +m[3]); return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]; };
  async function brokenLinks(only) {
    const { files, texts } = await allTexts(); const out = [];
    files.forEach((f, i) => {
      if (only && f !== relOf(resolve(only))) return;
      // a day link ([[2026-11-23]]) is a date, not a missing page: its daily note is made when it is first opened
      for (const r of findRefs(texts[i])) if (r.target && !isDayRef(r.target) && !resolveTarget(r.target, files, f)) out.push({ path: f, line: texts[i].slice(0, r.start).split('\n').length, ref: r.raw });
    });
    return out;
  }

  return { root, resolve, contain, relOf, tree, list, read, write, edit, append, search, find, outline, move, rewriteAfterMove, backlinks, unlinkedMentions, brokenLinks, allFiles: async () => (await list({ limit: 20000 })).map((f) => f.path), notePaths };
}
