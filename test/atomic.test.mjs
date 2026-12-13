// Folio — atomic writes: the old or the new text, never a half; links keep their target; no temporary files left.
import assert from 'node:assert/strict';
import fs from 'node:fs'; import fsp from 'node:fs/promises'; import os from 'node:os'; import path from 'node:path';
import { writeAtomic, writeAtomicSync, writeNew, replaceableTarget, replaceWith } from '../src/main/atomic.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-atomic-'));
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('  ok', name); };
const present = (f) => fs.readdirSync(path.dirname(f)).includes(path.basename(f)); // listing, not a check-then-use on the path
const leftovers = () => fs.readdirSync(dir).filter((f) => f.endsWith('.tmp'));
console.log('\natomic writes');
await t('creates and replaces a file, leaving no temporary file', async () => {
  const f = path.join(dir, 'a.md');
  await writeAtomic(f, 'one'); await writeAtomic(f, 'two – è');
  assert.equal(fs.readFileSync(f, 'utf8'), 'two – è'); assert.deepEqual(leftovers(), []);
});
await t('many writes in a row end with the last one', async () => {
  const f = path.join(dir, 'b.md');
  await Promise.all(Array.from({ length: 20 }, (_, i) => writeAtomic(f, `v${i}`)));
  assert.match(fs.readFileSync(f, 'utf8'), /^v\d+$/); assert.deepEqual(leftovers(), []);
});
await t('a failed write leaves the old text and no temporary file', async () => {
  const f = path.join(dir, 'c.md'); fs.writeFileSync(f, 'old');
  await assert.rejects(writeAtomic(f, Symbol('not text'))); // fails after the temporary file exists
  assert.equal(fs.readFileSync(f, 'utf8'), 'old'); assert.deepEqual(leftovers(), []);
  assert.throws(() => writeAtomicSync(f, Symbol('not text')));
  assert.equal(fs.readFileSync(f, 'utf8'), 'old'); assert.deepEqual(leftovers(), []);
});
await t('expect: replaces only a file that still holds the expected text', async () => {
  const f = path.join(dir, 'e.md'); fs.writeFileSync(f, 'seen');
  await writeAtomic(f, 'next', { expect: 'seen' }); assert.equal(fs.readFileSync(f, 'utf8'), 'next');
  fs.writeFileSync(f, 'changed outside');
  await assert.rejects(writeAtomic(f, 'mine', { expect: 'next' }), (e) => e.code === 'CHANGED_ON_DISK');
  assert.equal(fs.readFileSync(f, 'utf8'), 'changed outside'); assert.deepEqual(leftovers(), []);
  // two writes from Folio that both expect the same text: they run one after another, so exactly one wins
  const r = await Promise.allSettled([writeAtomic(f, 'first', { expect: 'changed outside' }), writeAtomic(f, 'second', { expect: 'changed outside' })]);
  // which one wins depends on which realpath() lookup answers first, so the test does not name the winner
  const won = r.findIndex((x) => x.status === 'fulfilled'), lost = 1 - won;
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1); assert.equal(r[lost].status, 'rejected'); assert.equal(r[lost].reason.code, 'CHANGED_ON_DISK');
  assert.equal(fs.readFileSync(f, 'utf8'), ['first', 'second'][won]); assert.deepEqual(leftovers(), []);
  // a file that does not exist does not hold the expected text
  await assert.rejects(writeAtomic(path.join(dir, 'gone.md'), 'x', { expect: '' }), (e) => e.code === 'CHANGED_ON_DISK');
});
if (process.platform !== 'win32') await t('the file keeps its mode; a read-only file is refused', async () => {
  const f = path.join(dir, 'private.md'); fs.writeFileSync(f, 'a'); fs.chmodSync(f, 0o600);
  await writeAtomic(f, 'b'); assert.equal(fs.statSync(f).mode & 0o777, 0o600);
  const ro = path.join(dir, 'ro.md'); fs.writeFileSync(ro, 'keep'); fs.chmodSync(ro, 0o444);
  await assert.rejects(writeAtomic(ro, 'new'), /read-only/); assert.equal(fs.readFileSync(ro, 'utf8'), 'keep');
  assert.deepEqual(leftovers(), []);
});
if (process.platform !== 'win32') await t('a symbolic link keeps pointing at its target', async () => {
  const real = path.join(dir, 'real.md'), link = path.join(dir, 'link.md'); fs.writeFileSync(real, 'r'); fs.symlinkSync(real, link);
  await writeAtomic(link, 'through the link');
  assert.ok(fs.lstatSync(link).isSymbolicLink()); assert.equal(fs.readFileSync(real, 'utf8'), 'through the link');
});
if (process.platform !== 'win32') await t('a link whose target does not exist yet writes through to it', async () => {
  const real = path.join(dir, 'later.md'), link = path.join(dir, 'dangling.md'); fs.symlinkSync(real, link);
  await writeAtomic(link, 'created'); assert.ok(fs.lstatSync(link).isSymbolicLink()); assert.equal(fs.readFileSync(real, 'utf8'), 'created');
  const real2 = path.join(dir, 'later2.md'), link2 = path.join(dir, 'dangling2.md'); fs.symlinkSync(real2, link2);
  writeAtomicSync(link2, 'sync'); assert.ok(fs.lstatSync(link2).isSymbolicLink()); assert.equal(fs.readFileSync(real2, 'utf8'), 'sync');
});
await t('a busy rename is retried, then refused without touching the old file', () => {
  const f = path.join(dir, 'busy.json'); fs.writeFileSync(f, 'old'); const real = fs.renameSync; let n = 0;
  const busy = () => Object.assign(new Error('busy'), { code: 'EBUSY' });
  try {
    fs.renameSync = (...a) => { if (++n <= 2) throw busy(); return real(...a); };
    writeAtomicSync(f, 'new'); assert.equal(fs.readFileSync(f, 'utf8'), 'new'); assert.equal(n, 3);
    fs.renameSync = () => { throw busy(); };
    assert.throws(() => writeAtomicSync(f, 'newer'), /another program is using it/);
  } finally { fs.renameSync = real; }
  assert.equal(fs.readFileSync(f, 'utf8'), 'new'); assert.deepEqual(leftovers(), []);
});
await t('writeNew creates a file and never replaces one', async () => {
  const f = path.join(dir, 'new.md'); await writeNew(f, 'first');
  await assert.rejects(writeNew(f, 'second'), (e) => e.code === 'EEXIST');
  assert.equal(fs.readFileSync(f, 'utf8'), 'first'); assert.deepEqual(leftovers(), []);
  // in the order they were called, every time: the queue is taken before the path is resolved (it once raced in CI)
  for (let i = 0; i < 40; i++) {
    fs.writeFileSync(f, 'base');
    const q = await Promise.allSettled([writeAtomic(f, 'a', { expect: 'base' }), writeAtomic(f, 'b', { expect: 'base' }), writeAtomic(f, 'c')]);
    assert.deepEqual(q.map((x) => x.status), ['fulfilled', 'rejected', 'fulfilled'], `round ${i}`); assert.equal(fs.readFileSync(f, 'utf8'), 'c');
  }
  assert.deepEqual(leftovers(), []);
});
if (process.platform !== 'win32') await t('an explicit mode replaces a wider one (the bridge file holds the token)', () => {
  const f = path.join(dir, 'bridge.json'); fs.writeFileSync(f, '{}'); fs.chmodSync(f, 0o644);
  writeAtomicSync(f, '{"a":1}', { mode: 0o600 }); assert.equal(fs.statSync(f).mode & 0o777, 0o600);
});
if (process.platform !== 'win32') await t('replaceWith (video export): keeps the mode, writes through a link, refuses read-only up front and at the end', async () => {
  const real = path.join(dir, 'clip.webm'), link = path.join(dir, 'clip-link.webm');
  fs.writeFileSync(real, 'old'); fs.chmodSync(real, 0o640); fs.symlinkSync(real, link);
  const target = await replaceableTarget(link); assert.equal(fs.realpathSync(target), fs.realpathSync(real));
  const part = path.join(path.dirname(target), '.clip.webm.folio-part'); fs.writeFileSync(part, 'new');
  await replaceWith(target, part);
  assert.equal(fs.readFileSync(link, 'utf8'), 'new'); assert(fs.lstatSync(link).isSymbolicLink(), 'the link is kept');
  assert(!present(part));
  const fd = fs.openSync(real, 'r'); // one handle for the mode, the change to read-only and the text read later
  try {
    assert.equal(fs.fstatSync(fd).mode & 0o777, 0o640);
    fs.fchmodSync(fd, 0o444);
    await assert.rejects(replaceableTarget(real), /read-only/);
    const part2 = path.join(dir, '.clip.webm.2.folio-part'); fs.writeFileSync(part2, 'newer');
    await assert.rejects(replaceWith(real, part2), /read-only/); assert(!present(part2));
    assert.equal(fs.readFileSync(fd, 'utf8'), 'new');
  } finally { fs.closeSync(fd); }
});
await t('replaceWith: a cancel before the rename leaves the old file and no temporary file', async () => {
  const f = path.join(dir, 'keep.webm'); fs.writeFileSync(f, 'old');
  const part = path.join(dir, '.keep.webm.folio-part'); fs.writeFileSync(part, 'new');
  await assert.rejects(replaceWith(f, part, { canceled: () => true }), (e) => e.code === 'CANCELED');
  assert.equal(fs.readFileSync(f, 'utf8'), 'old'); assert(!present(part));
});
await t('guard: runs inside the serialised step, right before the rename, and a refusal leaves the old file and no temporary file', async () => {
  const f = path.join(dir, 'g.md'); fs.writeFileSync(f, 'old');
  let on = true; const guard = () => { if (!on) throw new Error('refused late'); };
  await writeAtomic(f, 'one', { guard }); assert.equal(fs.readFileSync(f, 'utf8'), 'one');
  const p = writeAtomic(f, 'two', { guard }); on = false; // the policy changes after the call, before the write reaches its turn
  await assert.rejects(p, /refused late/); assert.equal(fs.readFileSync(f, 'utf8'), 'one'); assert.deepEqual(leftovers(), []);
  on = true; await writeAtomic(f, 'three', { guard, expect: 'one' }); assert.equal(fs.readFileSync(f, 'utf8'), 'three');
  // after the expected-text check: a changed file wins over the guard's answer, and the guard is not asked for a write that was already refused
  let asked = 0; await assert.rejects(writeAtomic(f, 'x', { expect: 'nope', guard: () => { asked++; } }), (e) => e.code === 'CHANGED_ON_DISK'); assert.equal(asked, 0);
  // a write queued behind another one is judged when it reaches its turn, not when it was called
  let ok = true; const slow = writeAtomic(f, 'first'); const late = writeAtomic(f, 'second', { guard: () => { if (!ok) throw new Error('switched'); } }); ok = false;
  await assert.rejects(late, /switched/); await slow; assert.equal(fs.readFileSync(f, 'utf8'), 'first'); assert.deepEqual(leftovers(), []);
});
await t('guard: asked again before each rename retry while another program holds the file', async () => {
  const f = path.join(dir, 'busy.md'); fs.writeFileSync(f, 'old');
  const real = fsp.rename; let busy = 0; fsp.rename = async (...a) => { if (busy++ < 1) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); return real(...a); };
  let asked = 0; try {
    await assert.rejects(writeAtomic(f, 'new', { guard: () => { if (++asked === 2) throw new Error('turned off meanwhile'); } }), /turned off meanwhile/);
  } finally { fsp.rename = real; }
  assert.equal(asked, 2); assert.equal(fs.readFileSync(f, 'utf8'), 'old'); assert.deepEqual(leftovers(), []);
});
await t('sync version, with a file mode', () => {
  const f = path.join(dir, 'settings.json'); writeAtomicSync(f, '{"a":1}', { mode: 0o600 }); writeAtomicSync(f, '{"a":2}', { mode: 0o600 });
  assert.equal(fs.readFileSync(f, 'utf8'), '{"a":2}'); if (process.platform !== 'win32') assert.equal(fs.statSync(f).mode & 0o777, 0o600);
  assert.deepEqual(leftovers(), []);
});
console.log(`  ${n} passed`);
