// Folio — `folio check`: a folder of notes checked the way CI needs (no Electron, no window). Exits 1 on errors:
// board lint errors, links to a missing document or to a shape a board does not have, and exported images (SVG or PNG
// carrying their board) that no longer match the board they came from. Warnings are printed and do not fail; among
// them, source paths shapes name ({src: …}) that are gone or changed after the board was last edited.
import fs from 'node:fs/promises';
import path from 'node:path';
import { findRefs, resolveTarget } from '../renderer/refs-syntax.js';
import { diagramKind } from '../renderer/board-diagram-core.js';
import { boardTargets } from '../renderer/board-pages.js';
import { boardIssues } from '../renderer/board-lint.js';
import { sourceFromSvg, pngText, PNG_KEY } from '../renderer/board-render.js';
import { checkSources, createClock } from './board-consistency.js';

const SKIP_DIR = (name) => name.startsWith('.') || name === 'node_modules';
/** every file under root, as /-separated paths relative to it (hidden folders and node_modules left out) */
async function walk(root) {
  const out = [];
  const go = async (dir) => {
    for (const e of await fs.readdir(path.join(root, dir), { withFileTypes: true })) {
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!SKIP_DIR(e.name)) await go(rel); }
      else if (e.isFile()) out.push(rel);
    }
  };
  await go('');
  return out.sort();
}
// a day link ([[2026-11-23]]) is a date: its daily note is made when first opened, so it is never broken
const isDayRef = (t) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(t).trim()); if (!m) return false; const d = new Date(0); d.setUTCFullYear(+m[1], +m[2] - 1, +m[3]); return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]; };
const lineAt = (text, at) => text.slice(0, at).split('\n').length;
const sameBoard = (a, b) => String(a).replace(/\r\n/g, '\n').trimEnd() === String(b).replace(/\r\n/g, '\n').trimEnd();

/**
 * Check a folder. Returns { errors, warnings, files } with each problem as { path, line, code, message }.
 */
export async function checkFolder(root) {
  const files = await walk(root);
  const read = (p) => fs.readFile(path.join(root, p));
  const errors = [], warnings = [];
  const md = files.filter((f) => /\.md$/i.test(f));
  const texts = new Map();
  for (const f of md) texts.set(f, (await read(f)).toString('utf8'));
  const boards = new Map(); let clock = null;
  const boardOf = (f) => { if (!boards.has(f)) boards.set(f, boardTargets(texts.get(f))); return boards.get(f); }; // every page of the file
  for (const f of md) {
    // board lint: errors fail, warnings are shown
    if (/\.board\.md$/i.test(f) && !diagramKind(texts.get(f))) { // Mermaid and PlantUML boards are text: no shapes to lint
      for (const { doc, model, offset } of boardOf(f).pages) {
        for (const i of boardIssues(doc, model, { layout: false })) {
          const item = { path: f, line: (i.line || 0) + (i.line ? offset : 0), code: i.code, message: offset ? i.message.replace(/^Line (\d+)/, (_, n) => `Line ${Number(n) + offset}`) : i.message }; // the message names a line of the page; the file's line is what an editor jumps to
          if (i.severity === 'error') errors.push(item);
          else if (i.severity === 'warning') warnings.push(item);
        }
        // shapes that name source paths: gone, or changed after the board was last edited
        for (const w of await checkSources(root, f, model, () => (clock ||= createClock(root)))) warnings.push({ path: w.path, line: w.line + (w.line ? offset : 0), code: w.code, message: w.message });
      }
    }
    // links and references: the document must exist; on a board, the part must be one of its shapes or connectors
    const text = texts.get(f);
    for (const r of findRefs(text)) {
      if (!r.target || isDayRef(r.target)) continue;
      const to = resolveTarget(r.target, files, f);
      if (!to) { errors.push({ path: f, line: lineAt(text, r.start), code: 'broken-link', message: `${r.raw} points at a document that is not there` }); continue; }
      if (r.part && /\.board\.md$/i.test(to) && texts.has(to)) {
        if (!boardOf(to).has(r.part)) errors.push({ path: f, line: lineAt(text, r.start), code: 'missing-shape', message: `${r.raw}: ${to} has no shape, connector or page "${r.part}"` });
      }
    }
  }
  // an exported picture that carries its board: stale when the board it is named after has changed since
  for (const f of files.filter((x) => /\.(svg|png)$/i.test(x))) {
    const bytes = await read(f);
    const src = /\.svg$/i.test(f) ? sourceFromSvg(bytes.toString('utf8')) : pngText(new Uint8Array(bytes), PNG_KEY);
    if (!src) continue;
    const stem = f.replace(/(\.drawio)?\.(svg|png)$/i, '');
    const board = [`${stem}.board.md`, `${stem}.md`].find((b) => texts.has(b));
    if (!board) continue;
    if (!sameBoard(src, texts.get(board))) errors.push({ path: f, line: 0, code: 'stale-export', message: `exported from an older ${board}; export it again` });
  }
  return { errors, warnings, files: files.length };
}

/** the CLI: `folio check [folder] [--json]`; returns the exit code */
export async function runCheck(args, { out = process.stdout, cwd = process.cwd() } = {}) {
  const json = args.includes('--json');
  const root = path.resolve(cwd, args.find((a) => !a.startsWith('--')) || '.');
  let r;
  try { r = await checkFolder(root); } catch (e) { out.write(`folio check: ${e.message}\n`); return 2; }
  if (json) out.write(JSON.stringify(r, null, 2) + '\n');
  else {
    const fmt = (kind) => (p) => `${p.path}${p.line ? `:${p.line}` : ''}: ${kind}: ${p.message} [${p.code}]\n`;
    for (const p of r.errors) out.write(fmt('error')(p));
    for (const p of r.warnings) out.write(fmt('warning')(p));
    out.write(`${r.files} files checked: ${r.errors.length} error${r.errors.length === 1 ? '' : 's'}, ${r.warnings.length} warning${r.warnings.length === 1 ? '' : 's'}\n`);
  }
  return r.errors.length ? 1 : 0;
}
