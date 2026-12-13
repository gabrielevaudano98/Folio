// The video export controller (src/main/video-export.js): a Cancel that arrives while run() is still opening its temporary
// file is not lost. run() rejects as canceled, deletes the file and never creates the render window.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createVideoExport } from '../src/main/video-export.js';

console.log('\nvideo export controller');
const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-video-export-'));
const target = path.join(dir, 'Deck.mp4');
let windows = 0;
const handlers = [];
const ctl = createVideoExport({
  BrowserWindow: class { constructor() { windows++; throw new Error('no window may be created'); } },
  ipcMain: { handle: (...a) => handlers.push(a), on: (...a) => handlers.push(a) },
  preloadPath: 'x', htmlPath: 'y',
});
const realOpen = fs.open; // the controller calls fs.open on this very object
try {
  let release; const gate = new Promise((r) => { release = r; });
  fs.open = async (...a) => { await gate; return realOpen(...a); }; // opening the file takes a while
  const job = ctl.run({ size: { width: 8, height: 8 } }, { target });
  assert.equal(ctl.busy(), true, 'busy while the file opens');
  ctl.cancel(); // the person cancels now: no job exists yet
  release();
  await assert.rejects(job, (e) => e.code === 'CANCELED', 'run() ends as canceled');
  assert.equal(windows, 0, 'no render window was created');
  assert.deepEqual(await fs.readdir(dir), [], 'the temporary file is deleted');
  assert.equal(ctl.busy(), false);
  console.log('  ok: a Cancel during the file open ends the export before any window exists and leaves no file behind');

  fs.open = realOpen;
  const again = ctl.run({ size: { width: 8, height: 8 } }, { target }); // the cancel flag does not leak into the next export
  await assert.rejects(again, /no window may be created/);
  assert.equal(windows, 1, 'the next export gets as far as its window');
  console.log('  ok: the next export is not affected by the earlier cancel');
} finally { fs.open = realOpen; await fs.rm(dir, { recursive: true, force: true }); }

// captureStage: an empty snapshot is retried, not encoded; one that stays empty is a readable error
{
  const { captureStage } = await import('../src/main/video-export.js');
  const img = (w, h, empty = false) => ({ isEmpty: () => empty, getSize: () => ({ width: w, height: h }), resize: ({ width, height }) => img(width, height), toBitmap: () => Buffer.alloc(w * h * 4) });
  const seq = (...imgs) => { let n = 0; return { calls: () => n, capturePage: async () => imgs[Math.min(n++, imgs.length - 1)] }; };
  const fast = { wait: 0, sleep: async () => {} };
  const a = seq(img(0, 0, true), img(0, 0, true), img(4, 2));
  const r = await captureStage(a, 4, 2, fast);
  assert.equal(r.data.length, 32); assert.equal(a.calls(), 3, 'two empty snapshots were retried');
  const c = seq(img(2, 1), img(4, 2)); await captureStage(c, 4, 2, fast); assert.equal(c.calls(), 2, 'an undersized snapshot is retried, not stretched');
  const b = seq(img(8, 4)); // a high-density screen captures more pixels: scaled down to the asked size
  assert.equal((await captureStage(b, 4, 2, fast)).data.length, 32);
  await assert.rejects(captureStage(seq(img(0, 0, true)), 4, 2, { ...fast, tries: 3 }), /no picture of the slide/);
  console.log('  ok: an empty snapshot is retried; one that stays empty fails with a readable error');
}
