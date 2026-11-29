// Folio — a git merge driver for .board.md files: per element, with the same merge as the sync engine (mergeBoards).
// Edits to different shapes, connectors or notes, or to the code and the view of one shape, merge with no conflict
// markers. When both sides change the same field, or both change the prose around the board, the driver falls back to
// git's own line merge (git merge-file), so git reports the conflict as usual.
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { mergeBoards } from '../renderer/board-doc.js';

const run = promisify(execFile);
export const DRIVER = 'folio-board';

/**
 * Merge three versions of a board: { text, clean } where clean means no field changed on both sides. Each side's edits
 * are applied onto the other; the side whose prose is unchanged goes first, since only the graph merges per element.
 */
export function mergeBoardTexts(base, ours, theirs) {
  for (const [mine, onto] of [[theirs, ours], [ours, theirs]]) {
    let r; try { r = mergeBoards(base, mine, onto); } catch { return { text: null, clean: false }; }
    if (r.prose) continue;
    if (r.readOnly || r.extras || r.text == null) return { text: null, clean: false };
    return { text: r.text, clean: !r.conflicts.length, conflicts: r.conflicts };
  }
  return { text: null, clean: false };
}

/** `folio merge-driver %O %A %B [%P]`: writes the merge into %A; 0 when clean, otherwise git merge-file's own result */
export async function runMergeDriver(args, { out = process.stderr } = {}) {
  if (args[0] === '--install') return install(args.slice(1), out);
  const [O, A, B, P] = args;
  if (!O || !A || !B) { out.write('usage: folio merge-driver <base> <ours> <theirs> [path]  |  folio merge-driver --install\n'); return 2; }
  const [base, ours, theirs] = await Promise.all([O, A, B].map((f) => fs.readFile(f, 'utf8')));
  const r = mergeBoardTexts(base, ours, theirs);
  if (r.clean) { await fs.writeFile(A, r.text); return 0; }
  if (r.conflicts?.length) out.write(`folio: ${P || A}: ${r.conflicts.length} field${r.conflicts.length === 1 ? '' : 's'} changed on both sides; falling back to a line merge\n`);
  // git merge-file writes conflict markers into ours and exits with the number of conflicts
  try { await run('git', ['merge-file', '-L', 'ours', '-L', 'base', '-L', 'theirs', A, O, B]); return 0; } catch (e) { return typeof e.code === 'number' ? Math.min(e.code, 127) || 1 : 1; }
}

/** register the driver in this repository: git config merge.folio-board.* and a line in .gitattributes */
async function install(args, out) {
  const cwd = process.cwd();
  const bin = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../bin/folio.mjs');
  const cmd = `node ${JSON.stringify(bin)} merge-driver %O %A %B %P`;
  await run('git', ['config', `merge.${DRIVER}.name`, 'Folio board (per element)'], { cwd });
  await run('git', ['config', `merge.${DRIVER}.driver`, cmd], { cwd });
  const top = (await run('git', ['rev-parse', '--show-toplevel'], { cwd })).stdout.trim();
  const attrs = path.join(top, '.gitattributes');
  let cur = ''; try { cur = await fs.readFile(attrs, 'utf8'); } catch { /* none yet */ }
  const line = `*.board.md merge=${DRIVER}`;
  if (!cur.split(/\r?\n/).includes(line)) await fs.writeFile(attrs, `${cur}${cur && !cur.endsWith('\n') ? '\n' : ''}${line}\n`);
  out.write(`folio: merge driver installed (${line} in .gitattributes; commit it so others use it too)\n`);
  return 0;
}
