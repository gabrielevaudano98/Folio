// Folio — atomic file writes. A note is never left half written: the new text goes to a hidden temporary file in the
// same folder, is flushed to disk, then replaces the old file in one rename. A crash or power cut leaves either the old
// note or the new one. There is no in-place fallback: if the rename keeps failing (another program holds the file), the
// write fails with a clear message and the old file stays as it was. Tested in test/atomic.test.mjs.
import fs from 'node:fs/promises';
import fss from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const BUSY = new Set(['EPERM', 'EBUSY', 'EACCES']); // Windows: an antivirus, indexer or sync client has the file open
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmpName = (file) => path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`);
const busyError = (target, e) => Object.assign(new Error(`${path.basename(target)} could not be saved because another program is using it. The file on disk is unchanged; try again in a moment.`), { code: e.code, cause: e });
const readOnly = (target) => Object.assign(new Error(`${path.basename(target)} is read-only, so Folio did not change it.`), { code: 'EACCES' });
/** the replacement keeps the mode of the file it replaces; a read-only file is refused, as a plain write would be */
function modeFor(prev, mode) {
  if (prev && !(prev.mode & 0o200)) return { readOnly: true }; // also the Windows read-only attribute
  return { mode: mode ?? (prev ? prev.mode & 0o7777 : undefined) };
}

/** the current text of a file through one handle (null when there is none), and its stat from the same handle */
async function current(file, { text = false } = {}) {
  let fh;
  try { fh = await fs.open(file, 'r'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  try { return { stat: await fh.stat(), text: text ? await fh.readFile('utf8') : undefined }; } finally { await fh.close().catch(() => {}); }
}
// writes to one file from this process run one after another: an expected-text check and the rename that follows it are
// never interleaved with another Folio write to the same file
const queues = new Map();
function serial(key, fn) {
  const run = (queues.get(key) || Promise.resolve()).then(fn, fn);
  const tail = run.catch(() => {}); queues.set(key, tail);
  tail.then(() => { if (queues.get(key) === tail) queues.delete(key); });
  return run;
}

/** writes data to file atomically; a symbolic link keeps pointing at its target, which receives the text.
 *  `expect` (a string): replace the file only if it still holds exactly that text. The file is read again, through a
 *  fresh handle, as the last step before the rename (the new text is already written and synced), so the window left is
 *  that read and the rename; writes from Folio itself are serialised per file. A mismatch removes the temporary file and
 *  throws an error with code CHANGED_ON_DISK.
 *  `guard` (a synchronous function): called inside the same serialised step, right before the rename and after the expected-text
 *  check. If it throws, the temporary file is removed, the old file stays and the error is passed on. For a policy that may
 *  change while the write waits its turn or is on its way to disk (an AI edit: "Let AI edit notes" turned off, a page locked,
 *  another folder opened). */
export async function writeAtomic(file, data, opts = {}) {
  // queued by the path as given, before anything is awaited, so writes to one path run in the order they were called
  // (resolving the link first let a later call that resolved sooner go first); then by the real target, for aliases
  return serial(path.resolve(file), () => writeResolved(file, data, opts));
}
async function writeResolved(file, data, { mode, expect, guard }) {
  const target = await realTarget(file);
  return serial('real:' + target, async () => {
    const m = modeFor((await current(target))?.stat ?? null, mode);
    if (m.readOnly) throw readOnly(target);
    const tmp = tmpName(target);
    const fh = await fs.open(tmp, 'w', m.mode);
    try { await fh.writeFile(data, typeof data === 'string' ? 'utf8' : undefined); await fh.sync(); }
    catch (e) { await fh.close().catch(() => {}); await fs.rm(tmp, { force: true }); throw e; }
    await fh.close();
    if (m.mode !== undefined) await fs.chmod(tmp, m.mode).catch(() => {}); // open() applies the umask
    if (typeof expect === 'string') {
      const now = await current(target, { text: true }).catch(() => null);
      if (now?.text !== expect) {
        await fs.rm(tmp, { force: true });
        throw Object.assign(new Error('CHANGED_ON_DISK: the file changed since it was read'), { code: 'CHANGED_ON_DISK' });
      }
    }
    await renameInto(tmp, target, guard);
  });
}
/** the file a path really names: a link (even one whose target does not exist yet) writes through to its target */
async function realTarget(file) {
  return fs.realpath(file).catch(async () => {
    const l = await fs.lstat(file).catch(() => null);
    return l?.isSymbolicLink() ? path.resolve(path.dirname(file), await fs.readlink(file)) : file;
  });
}
/** rename with retries while another program holds the file; on failure the temporary file is removed. `guard` (synchronous) is asked
 *  before every attempt, the first and each retry after a wait, with nothing awaited between it and the rename. */
async function renameInto(tmp, target, guard) {
  for (let i = 0; ; i++) {
    try { guard?.(); await fs.rename(tmp, target); return; }
    catch (e) {
      if (BUSY.has(e.code) && i < 6) { await sleep(25 * 2 ** i); continue; } // about 1.6 s in all
      await fs.rm(tmp, { force: true });
      throw BUSY.has(e.code) ? busyError(target, e) : e;
    }
  }
}

/** for a big file written elsewhere first (video export): the real path to write next to and finally replace, checked
 *  up front so a read-only target is refused before any work. Call replaceWith(sameTarget, tmp) at the end. */
export async function replaceableTarget(file) {
  const target = await realTarget(file);
  if (modeFor((await current(target))?.stat ?? null).readOnly) throw readOnly(target);
  return target;
}
/** moves a finished, synced temporary file (in the same folder) onto target with writeAtomic's rules: the replaced file's
 *  mode is kept, a read-only file is refused, a busy file is retried. The temporary file is removed on failure. */
export async function replaceWith(target, tmp, { canceled = () => false } = {}) {
  return serial('real:' + target, async () => {
    const m = modeFor((await current(target))?.stat ?? null);
    if (m.readOnly) { await fs.rm(tmp, { force: true }); throw readOnly(target); }
    if (m.mode !== undefined) await fs.chmod(tmp, m.mode).catch(() => {});
    if (canceled()) { await fs.rm(tmp, { force: true }); throw Object.assign(new Error('Canceled.'), { code: 'CANCELED' }); } // the last moment Cancel can still count
    await renameInto(tmp, target);
  });
}

/** the same for small files written from synchronous code (settings) */
export function writeAtomicSync(file, data, { mode } = {}) {
  let target = file;
  try { target = fss.realpathSync(file); } catch { try { if (fss.lstatSync(file).isSymbolicLink()) target = path.resolve(path.dirname(file), fss.readlinkSync(file)); } catch {} }
  let prev = null; try { prev = fss.statSync(target); } catch {}
  const m = modeFor(prev, mode);
  if (m.readOnly) throw readOnly(target);
  const tmp = tmpName(target);
  const fd = fss.openSync(tmp, 'w', m.mode);
  try { fss.writeFileSync(fd, data); fss.fsyncSync(fd); }
  catch (e) { fss.closeSync(fd); fss.rmSync(tmp, { force: true }); throw e; }
  fss.closeSync(fd);
  if (m.mode !== undefined) try { fss.chmodSync(tmp, m.mode); } catch {}
  for (let i = 0; ; i++) { // the same retries as writeAtomic, waiting without a timer
    try { fss.renameSync(tmp, target); return; }
    catch (e) {
      if (BUSY.has(e.code) && i < 6) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25 * 2 ** i); continue; }
      fss.rmSync(tmp, { force: true }); throw BUSY.has(e.code) ? busyError(target, e) : e;
    }
  }
}

/** creates file with data, never replacing anything: the text is flushed to a hidden temporary file, then linked to the
 * name, which fails with EEXIST if the name is taken (by Folio, an AI or another program) at that very moment. Where
 * the disk has no hard links (FAT, some network drives) the file is created exclusively and written in place. */
export async function writeNew(file, data) {
  const tmp = tmpName(file);
  const fh = await fs.open(tmp, 'wx');
  try { await fh.writeFile(data, typeof data === 'string' ? 'utf8' : undefined); await fh.sync(); }
  catch (e) { await fh.close().catch(() => {}); await fs.rm(tmp, { force: true }).catch(() => {}); throw e; }
  await fh.close().catch(() => {});
  try { await fs.link(tmp, file); }
  catch (e) {
    if (e.code === 'EEXIST') throw e;
    const nf = await fs.open(file, 'wx'); // no hard links here: exclusive create still never replaces a file
    try { await nf.writeFile(data, typeof data === 'string' ? 'utf8' : undefined); await nf.sync(); }
    catch (err) {
      // Unlink while our handle is still open, so the name cannot have been taken by another writer in between.
      // Where the OS refuses to remove an open file (Windows), close first and remove: the only gap left.
      const gone = await fs.rm(file, { force: true }).then(() => true, () => false);
      await nf.close().catch(() => {});
      if (!gone) await fs.rm(file, { force: true }).catch(() => {});
      throw err;
    }
    finally { await nf.close().catch(() => {}); }
  } finally { await fs.rm(tmp, { force: true }).catch(() => {}); }
}
