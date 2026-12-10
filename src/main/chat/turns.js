// Folio — turn-level undo for the chat. Before a turn changes a note for the first time, its text is kept; when the turn ends
// Folio keeps a fingerprint of what the turn left. "Undo this turn" puts every note back, except one the person (or anything
// else) changed after the turn: that note is left alone and reported, because undoing would throw their edit away.
// Stored in <folder>/.folio/chat/undo/<conversation id>.json beside the conversation, written with atomic.js.
// Notes only: a folder that was moved or deleted is reported as not restorable here (a deleted one has the step's Restore button).
// Sizes are counted in characters (UTF-16 units), not bytes.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { writeAtomic } from '../atomic.js';
import { settleHunk } from '../../renderer/ai-hunks.js';

export const MAX = { file: 1_000_000, turn: 8_000_000 };
const sha = (t) => crypto.createHash('sha256').update(t, 'utf8').digest('hex');
const ID = /^[a-z0-9-]{8,40}$/;
/** a record with a pending mark (see settle) is made to agree with the text the note holds: true when `h` is a fingerprint it can stand for */
function reconcile(x, h) {
  if (!x.pend) return h === x.after;
  if (h === x.pend.to) { x.after = h; delete x.pend; return true; } // the note was replaced
  if (h === x.after) { if (x.pend.base == null) delete x.base; else x.base = x.pend.base; delete x.pend; return true; } // it was not: the old baseline holds
  return false;
}
/** the line diff of two texts is quadratic when they differ everywhere, and runs on the main process: past this size the review is not offered (Undo this step still is) */
export const DIFF_MAX = { lines: 1500, chars: 100_000 };
const lineCount = (t) => { let n = 1; for (let i = t.indexOf('\n'); i >= 0; i = t.indexOf('\n', i + 1)) n++; return n; };
export const diffable = (a, b) => a.length + b.length <= DIFF_MAX.chars && Math.max(lineCount(a), lineCount(b)) <= DIFF_MAX.lines;

/** @param {{dir:()=>string|null, read:(rel:string)=>Promise<string|null>, isDir?:(rel:string)=>Promise<boolean>}} d dir: the .folio/chat folder of the open workspace */
export function createTurnLog({ dir, read, isDir = async () => false }) {
  const file = (id, pin) => { if (!ID.test(id)) throw new Error('Bad conversation id.'); const d = pin ?? dir(); if (!d) throw new Error('No folder is open.'); return path.join(d, 'undo', id + '.json'); };
  /** .folio/chat/undo and the file in it must be real: a link would send note text elsewhere */
  const plain = async (id, pin) => { // the folder and the file itself
    const l = await fs.lstat(path.dirname(file(id, pin))).catch(() => null); if (l?.isSymbolicLink() || (l && !l.isDirectory())) throw new Error('The undo folder is a link, so Folio will not keep undo data there.');
    const f = await fs.lstat(file(id, pin)).catch(() => null); if (f && !f.isFile()) throw new Error('The undo file is a link or not a plain file, so Folio will not keep undo data there.');
  };
  const load = async (id, pin) => {
    await plain(id, pin); let raw;
    try { raw = await fs.readFile(file(id, pin), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return { turns: {} }; throw e; } // a read that failed is not "no undo data": saving would overwrite it
    try { const j = JSON.parse(raw); return j && typeof j.turns === 'object' ? j : { turns: {} }; } catch { return { turns: {} }; } // a damaged file is replaced by the next save
  };
  const save = async (id, j, pin) => {
    if (!Object.keys(j.turns).length) return fs.rm(file(id, pin), { force: true });
    await fs.mkdir(path.dirname(file(id, pin)), { recursive: true }); await plain(id, pin); await writeAtomic(file(id, pin), JSON.stringify(j), { mode: 0o600 });
  };
  return {
    /** starts recording a turn; `index` is the position of the person's message in the conversation */
    /** the folder undo data is kept in, fixed now: a turn or an undo that outlives a folder switch keeps writing to the folder it began in */
    pin: () => dir(),
    begin(convId, index) {
      const entries = []; let bytes = 0; const pin = dir();
      return {
        /** call before a step writes: keeps the text of each path the first time the turn touches it */
        async capture(paths) {
          for (const p of paths) {
            if (typeof p !== 'string' || !p || entries.some((e) => e.path === p)) continue;
            const text = await read(p);
            if (text == null) { entries.push(await isDir(p) ? { path: p, folder: true } : { path: p, before: null }); continue; } // a folder moved or deleted cannot be put back from here
            if (text.length > MAX.file || bytes + text.length > MAX.turn) { entries.push({ path: p, big: true, beforeHash: sha(text) }); continue; } // too large to keep: undo says so
            bytes += text.length; entries.push({ path: p, before: text });
          }
        },
        /** the turn is over: note what each path looks like now and keep only the ones that changed */
        async commit() {
          const kept = [];
          for (const e of entries) {
            if (e.folder) { if (await isDir(e.path)) continue; kept.push({ ...e, after: null }); continue; } // still there: nothing happened to it
            const now = await read(e.path); const after = now == null ? null : sha(now);
            if ((e.big ? e.beforeHash : e.before == null ? null : sha(e.before)) === after) continue; // changed and changed back, or never changed
            kept.push({ ...e, after });
          }
          if (!kept.length) return [];
          const j = await load(convId, pin); j.turns[index] = kept; await save(convId, j, pin);
          return kept.map((e) => e.path);
        },
      };
    },
    /** { turnIndex: number of notes } */
    async counts(convId, pin) { const j = await load(convId, pin); return Object.fromEntries(Object.entries(j.turns).map(([i, e]) => [i, e.length])); },
    /** the turns at or after `index` that changed notes, newest first */
    async since(convId, index) { const j = await load(convId); return Object.keys(j.turns).map(Number).filter((i) => i >= index).sort((a, b) => b - a); },
    /** forgets the turns at or after `index` (the conversation was cut back to before them) */
    async forget(convId, index) { const j = await load(convId); for (const i of Object.keys(j.turns)) if (Number(i) >= index) delete j.turns[i]; await save(convId, j); },
    async remove(convId) { await fs.rm(file(convId), { force: true }); },
    /**
     * The notes a turn edited, for the per-change review in the chat: `before` is the baseline (the text the turn started from,
     * moved forward by every change the person accepted) and `after` what the note holds now. Only notes that existed before
     * the turn, still hold what the turn left and are small enough to compare quickly are listed; a created, deleted, moved,
     * too large or since-edited note is named in `left` (Undo this step covers it). A note with nothing left to settle is in neither list.
     * @returns {{files: {path:string, before:string, after:string}[], left: string[]}}
     */
    async review(convId, index, pin = dir()) {
      const e = (await load(convId, pin)).turns[index] || []; const files = [], left = [];
      for (const x of e) {
        if (x.big || x.folder || x.before == null) { left.push(x.path); continue; }
        const now = await read(x.path);
        if (now == null || !reconcile(x, sha(now)) || !diffable(x.base ?? x.before, now)) { left.push(x.path); continue; } // too large to compare quickly: Undo this step
        if ((x.base ?? x.before) !== now) files.push({ path: x.path, before: x.base ?? x.before, after: now });
      }
      return { files, left };
    },
    /**
     * Settles one change (hunk) of a note the turn edited: 'accept' keeps it (it becomes part of the review baseline; Undo this
     * step still goes back to the text before the step, so a step with accepted changes still blocks Retry until it is undone);
     * 'reject' writes the old lines back through `io.put(path, text, expectedText)`. The note must still hold what the step
     * left and the change must read as `expect` ({old, new}), so a button drawn for older text never settles a different change.
     * Order for a write: the record is saved with a pending mark (the fingerprint the note will have, and the old baseline),
     * then the note is written, then the record is finished and the mark removed. A record that still has its mark (a crash, a
     * failed save) is reconciled the next time it is read, by looking at which text the note holds. If the write fails and the
     * note was not replaced, the old baseline is put back; if that save fails too, the error says so. A write that threw after the
     * note was replaced counts as done. The step stays in the record throughout, so Retry stays blocked.
     * `io.check()` throws when the workspace or conversation changed since the review began.
     * @returns {{stale:true}|{before:string, after:string, done:boolean}} done: nothing is left to review in that note
     */
    async settle(convId, index, p, id, action, { expect, text } = {}, io, pin = dir()) {
      const j = await load(convId, pin); const list = j.turns[index] || []; const x = list.find((e) => e.path === p);
      if (!x || x.big || x.folder || x.before == null) return { stale: true };
      const cur = await read(p); io.check?.();
      if (cur == null || !reconcile(x, sha(cur)) || sha(cur) !== x.after) return { stale: true };
      const base = x.base ?? x.before;
      if (!diffable(base, cur)) return { stale: true };
      const next = settleHunk(base, cur, id, action, { expect, text }); if (!next) return { stale: true };
      const wrote = next.after !== cur, old = { base: x.base };
      const finish = async () => { // the note holds next.after: record that, drop the note from the step when it is back to its original text
        x.base = next.before; x.after = sha(next.after); delete x.pend;
        if (next.before === x.before && next.after === x.before) list.splice(list.indexOf(x), 1);
        if (!list.length) delete j.turns[index];
        await save(convId, j, pin);
      };
      if (!wrote) { io.check?.(); await finish(); return { before: next.before, after: next.after, done: next.before === next.after }; }
      x.pend = { to: sha(next.after), base: old.base ?? null }; x.base = next.before;
      io.check?.(); await save(convId, j, pin); // a record that cannot be saved stops here, before the note is touched
      try { await io.put(p, next.after, cur); }
      catch (e) {
        const now = await read(p).catch(() => undefined);
        if (now === undefined) throw new Error(`${e.message} The note could not be read back, so this step keeps its pending mark until Folio can check it.`); // unknown: never guess that the write did not happen
        if (now === null || sha(now) !== x.pend.to) { // the note was not replaced: put the old baseline back
          if (old.base === undefined) delete x.base; else x.base = old.base; delete x.pend;
          try { await save(convId, j, pin); } catch (re) { throw new Error(`${e.message} The record of this step could not be put back either (${re.message}); Folio will sort it out the next time it is read.`); }
          if (e?.code === 'CHANGED_ON_DISK' || /CHANGED_ON_DISK/.test(e?.message || '')) return { stale: true };
          throw e;
        } // the note was replaced and something after it failed: finish below
      }
      try { await finish(); } catch (e) { throw new Error(`The note was changed but the record of this step could not be saved (${e.message}); Folio will sort it out the next time it is read.`); }
      return { before: next.before, after: next.after, done: next.before === next.after };
    },
    /**
     * Puts the notes of the given turns back (pass newest first). `io.put(path, text, exists)` writes a note and
     * `io.drop(path)` moves one the turn created to the Trash. A note changed since the turn is not touched.
     * @returns {{restored:string[], removed:string[], conflicts:string[], tooBig:string[], failed:{path,error}[]}} a turn with a note left over stays listed
     */
    async undo(convId, indexes, io, pin = dir()) {
      const out = { restored: [], removed: [], conflicts: [], tooBig: [], failed: [] };
      const j = await load(convId, pin);
      for (const idx of indexes) {
        const entries = j.turns[idx]; if (!entries) continue;
        let left = [];
        for (const e of [...entries].reverse()) {
          if (e.big || e.folder) { out.tooBig.push(e.path); left.unshift(e); continue; }
          const now = await read(e.path); const nowHash = now == null ? null : sha(now);
          if (!reconcile(e, nowHash)) { out.conflicts.push(e.path); left.unshift(e); continue; }
          try {
            if (e.before == null) { if (now != null) { await io.drop(e.path); out.removed.push(e.path); } }
            else { await io.put(e.path, e.before, now != null); out.restored.push(e.path); }
          } catch (err) { out.failed.push({ path: e.path, error: err.message || String(err) }); left.unshift(e); } // a locked page, say: reported, the rest still goes back
        }
        if (left.length) j.turns[idx] = left; else delete j.turns[idx];
      }
      await save(convId, j, pin);
      return out;
    },
  };
}
