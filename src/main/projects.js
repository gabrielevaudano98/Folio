// Folio — projects. A project is an ordinary folder that holds `.folio/project.json`; in a file manager it looks like
// any other folder. The file carries what the chat and the tree need to treat the folder as a project: a name and
// standing instructions. Converting a folder adds the file, converting it back removes only that file; no note moves.
// Dot folders are ignored by the tree, search and backlinks, so the file never shows up as a note. Documented in
// docs/FORMATS.md (Projects); tested in test/projects.test.mjs.
import fs from 'node:fs/promises';
import path from 'node:path';
import { writeAtomic } from './atomic.js';

export const PROJECT_FILE = path.join('.folio', 'project.json');
const MAX_INSTRUCTIONS = 20000;
const file = (dir) => path.join(dir, PROJECT_FILE);

/** a project file's content, forgiving: unknown keys are kept out, wrong types fall back to the defaults */
export function normalize(raw, fallbackName = '') {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  return {
    version: 1,
    name: typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 120) : fallbackName,
    instructions: typeof o.instructions === 'string' ? o.instructions.slice(0, MAX_INSTRUCTIONS) : '',
    created: Number.isFinite(o.created) ? o.created : 0,
  };
}

/** the project of a folder, or null when it is a plain folder (or the file is unreadable JSON: then it is plain) */
export async function read(dir) {
  let text;
  try { text = await fs.readFile(file(dir), 'utf8'); } catch { return null; }
  try { return normalize(JSON.parse(text), path.basename(dir)); } catch { return null; }
}

/** true when the folder holds a project file; cheap, for the tree */
export async function isProject(dir) {
  try { return (await fs.stat(file(dir))).isFile(); } catch { return false; }
}

export async function create(dir, { name, instructions } = {}) {
  if (await isProject(dir)) throw new Error('This folder is already a project.');
  const p = normalize({ name, instructions, created: Date.now() }, path.basename(dir));
  await fs.mkdir(path.join(dir, '.folio'), { recursive: true });
  await writeAtomic(file(dir), JSON.stringify(p, null, 2) + '\n');
  return p;
}

export async function update(dir, patch = {}) {
  const cur = await read(dir);
  if (!cur) throw new Error('This folder is not a project.');
  const next = normalize({ ...cur, ...(typeof patch.name === 'string' ? { name: patch.name } : {}), ...(typeof patch.instructions === 'string' ? { instructions: patch.instructions } : {}) }, path.basename(dir));
  await writeAtomic(file(dir), JSON.stringify(next, null, 2) + '\n');
  return next;
}

/** back to a plain folder: only the project file goes (and `.folio` itself when that leaves it empty) */
export async function remove(dir) {
  if (!(await isProject(dir))) throw new Error('This folder is not a project.');
  await fs.rm(file(dir));
  try { await fs.rmdir(path.join(dir, '.folio')); } catch { /* other Folio data lives there */ }
  return true;
}
