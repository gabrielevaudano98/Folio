// Folio — scheduled chat tasks (#504, phase 6): a request the person wants asked again every day or every week. The list is
// `<folder>/.folio/tasks.json`. A task never runs by itself: Folio shows it as due and the person starts it, and the run is
// read-only (no file changes, no internet), so nothing happens that was not asked for. Its answer is an ordinary conversation.
// Documented in docs/FORMATS.md (Scheduled tasks); tested in test/chat-tasks.test.mjs.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { writeAtomic } from '../atomic.js';

export const TASKS_FILE = path.join('.folio', 'tasks.json');
export const MAX_TASKS = 30;
const EVERY = ['daily', 'weekly'];
const DAY = 86400000;

/** one task, forgiving: wrong types fall back, an empty request makes it null */
export function cleanTask(raw) {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const prompt = typeof o.prompt === 'string' ? o.prompt.trim().slice(0, 4000) : '';
  if (!prompt) return null;
  const title = typeof o.title === 'string' && o.title.trim() ? o.title.replace(/\s+/g, ' ').trim().slice(0, 80) : prompt.replace(/\s+/g, ' ').slice(0, 60);
  return {
    id: typeof o.id === 'string' && /^[a-z0-9-]{8,40}$/.test(o.id) ? o.id : crypto.randomUUID(),
    title, prompt,
    every: EVERY.includes(o.every) ? o.every : 'daily',
    last: Number.isFinite(o.last) && o.last > 0 ? o.last : 0, // when it was last started, ms
  };
}

/** the file's content as a list; anything unreadable is an empty list */
export function normalize(raw) {
  const list = Array.isArray(raw?.tasks) ? raw.tasks : [];
  const seen = new Set(), out = [];
  for (const t of list) { let c = cleanTask(t); if (c && !(typeof t?.id === 'string' && /^[a-z0-9-]{8,40}$/.test(t.id))) c = { ...c, id: crypto.createHash('sha1').update(`${c.every}\n${c.prompt}`).digest('hex').slice(0, 20) }; // a stored entry without a usable id keeps the same one on every load
    if (c && !seen.has(c.id)) { seen.add(c.id); out.push(c); if (out.length >= MAX_TASKS) break; } }
  return out;
}

const dayStart = (ms) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
/** is the task due: a daily one when it has not started today (local time), a weekly one seven days after its last start; a new one is due at once */
export function isDue(task, now = Date.now()) {
  if (!task.last) return true;
  return task.every === 'weekly' ? dayStart(now) - dayStart(task.last) >= 7 * DAY - 3600000 : dayStart(now) > dayStart(task.last);
}

const file = (root) => path.join(root, TASKS_FILE);
export async function load(root) {
  try { return normalize(JSON.parse(await fs.readFile(file(root), 'utf8'))); } catch { return []; }
}
export async function save(root, tasks) {
  const l = await fs.lstat(path.join(root, '.folio')).catch(() => null);
  if (l?.isSymbolicLink()) throw new Error('The .folio folder is a link, so Folio will not store tasks there.');
  await fs.mkdir(path.join(root, '.folio'), { recursive: true });
  await writeAtomic(file(root), JSON.stringify({ version: 1, tasks: normalize({ tasks }) }, null, 2) + '\n', { mode: 0o600 });
}
