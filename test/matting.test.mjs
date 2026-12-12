// Folio — background removal (#95): the catalogue entries, the consent gate and download pipeline (fake network, no real
// model), the engine process protocol (fake process) and the picture maths on a tiny fixture. The real model is never downloaded.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { COMPONENTS, validateCatalog, keepOrtFile } from '../src/main/features/catalog.js';
import { createInstaller } from '../src/main/features/installer.js';
import { createMatting, MATTING_IDS } from '../src/main/matting.js';
import { removeBackground } from '../src/renderer/slides-matting.js';
import { toInput, toMask, applyMask, inputSize, MAX_PIXELS, SIZE } from '../src/renderer/matting-core.js';

console.log('\nbackground removal');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
function tar(entries) {
  const blocks = [];
  for (const e of entries) {
    const h = Buffer.alloc(512), data = Buffer.from(e.data || '');
    h.write(e.name, 0); h.write('0000644', 100); h.write('0000000', 108); h.write('0000000', 116); h.write(data.length.toString(8).padStart(11, '0'), 124); h.write('00000000000', 136); h.write('0', 156); h.write('ustar\u000000', 257);
    h.fill(' ', 148, 156); let sum = 0; for (const b of h) sum += b; h.write(sum.toString(8).padStart(6, '0') + '\u0000 ', 148);
    blocks.push(h, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  return zlib.gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}
{
  assert.deepEqual(validateCatalog(), [], 'the catalogue is sound');
  for (const id of MATTING_IDS) {
    const f = COMPONENTS[id].files[0];
    assert.match(f.url, /^https:\/\//); assert.match(f.sha256, /^[0-9a-f]{64}$/); assert.ok(f.bytes > 0 && COMPONENTS[id].license);
  }
  assert.ok(keepOrtFile('dist/ort.wasm.min.js') && !keepOrtFile('dist/ort.min.js.map') && !keepOrtFile('dist/ort-wasm-simd-threaded.jsep.wasm'));
  console.log('  ✓ both components are pinned (https, SHA-256, size, licence); only the Node WASM files of the runtime are kept');
}

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-matting-'));
const model = crypto.randomBytes(5000);
const rt = tar([{ name: 'package/package.json', data: '{}' }, { name: 'package/dist/ort.wasm.min.js', data: 'x' }, { name: 'package/dist/ort-wasm-simd-threaded.mjs', data: 'm' }, { name: 'package/dist/ort-wasm-simd-threaded.wasm', data: 'w' }, { name: 'package/dist/ort.min.js.map', data: 'no' }]);
const comps = {
  'onnx-runtime-web': { ...COMPONENTS['onnx-runtime-web'], files: [{ ...COMPONENTS['onnx-runtime-web'].files[0], url: 'https://test.invalid/rt.tgz', sha256: sha(rt), bytes: rt.length }] },
  'u2netp-matting': { ...COMPONENTS['u2netp-matting'], files: [{ ...COMPONENTS['u2netp-matting'].files[0], url: 'https://test.invalid/m.onnx', sha256: sha(model), bytes: model.length }] },
};
let served = { '/rt.tgz': rt, '/m.onnx': model }, fetched = [];
const fakeFetch = async (url) => { fetched.push(url); const b = served[new URL(url).pathname]; return b ? { status: 200, body: (async function* () { yield b; })() } : { status: 404 }; };
const installer = createInstaller({ root, platformKey: 'linux-x64', fetch: fakeFetch, components: comps });
const handlers = {}, forks = [];
const utilityProcess = { fork(file, args, opts) {
  const c = new EventEmitter(); c.opts = opts; c.sent = [];
  c.postMessage = (m) => { c.sent.push(m); setImmediate(() => c.emit('message', { id: m.id, ok: true, value: new Float32Array(SIZE * SIZE).fill(0.5).buffer })); };
  c.kill = () => { c.killed = true; setImmediate(() => c.emit('exit', 0)); }; forks.push(c); return c;
} };
createMatting({ installer, h: (n, f) => { handlers[n] = f; }, utilityProcess, workerPath: '/w.cjs', components: comps, idleMs: 30, callMs: 500 });
{
  const st = await handlers['matting:state']();
  assert.equal(st.ready, false); assert.equal(st.bytes, rt.length + model.length);
  assert.ok(st.parts.every((p) => p.url.startsWith('https://') && p.sha256.length === 64 && p.license && p.bytes > 0), 'the dialog gets address, hash, licence and size');
  for (const bad of [undefined, false, 'yes', 1, {}]) await assert.rejects(handlers['matting:install'](bad), /Confirm/);
  await assert.rejects(handlers['matting:run'](new Float32Array(3 * SIZE * SIZE)), /Download/);
  assert.equal(fetched.length, 0, 'nothing is downloaded without an explicit yes');
  console.log('  ✓ no download and no run without consent (only `true` counts)');
}
{
  const after = await handlers['matting:install'](true);
  assert.equal(after.ready, true); assert.deepEqual(fetched, ['https://test.invalid/rt.tgz', 'https://test.invalid/m.onnx']);
  assert.ok((await fs.stat(path.join(installer.pathOf('onnx-runtime-web'), 'ort', 'dist', 'ort.wasm.min.js'))).isFile());
  await assert.rejects(fs.stat(path.join(installer.pathOf('onnx-runtime-web'), 'ort', 'dist', 'ort.min.js.map')), 'unneeded files are not written');
  assert.equal((await fs.readFile(path.join(installer.pathOf('u2netp-matting'), 'u2netp.onnx'))).equals(model), true);
  const gone = path.join(installer.pathOf('onnx-runtime-web'), 'ort', 'dist', 'ort-wasm-simd-threaded.wasm');
  await fs.rm(gone); assert.equal((await handlers['matting:state']()).ready, false, 'an unpacked file the engine needs is missing: not ready');
  const n0 = fetched.length; assert.equal((await handlers['matting:install'](true)).ready, true); assert.ok(fetched.length > n0, 'a damaged install is downloaded again');
  console.log('  ✓ with consent both parts download, verify and unpack through the shared installer');
}
{
  const bad = createInstaller({ root: path.join(root, 'bad'), platformKey: 'linux-x64', fetch: async () => ({ status: 200, body: (async function* () { yield Buffer.alloc(model.length, 1); })() }), components: { ...comps, 'u2netp-matting': comps['u2netp-matting'], 'onnx-runtime-web': { ...comps['onnx-runtime-web'], files: [{ ...comps['onnx-runtime-web'].files[0], sha256: sha(rt), bytes: model.length }] } } });
  await assert.rejects(bad.install(['onnx-runtime-web']), /checksum/);
  assert.equal((await bad.status('onnx-runtime-web')).state, 'not-installed', 'the bad file is gone, so there is nothing to resume');
  console.log('  ✓ a download that does not match its SHA-256 is deleted and refused');
}
{
  const out = await handlers['matting:run'](new Float32Array(3 * SIZE * SIZE));
  assert.equal(out.length, SIZE * SIZE); assert.equal(forks.length, 1);
  const cfg = JSON.parse(forks[0].opts.env.FOLIO_MATTING);
  assert.equal(cfg.modelPath, path.join(installer.pathOf('u2netp-matting'), 'u2netp.onnx'));
  assert.ok(forks[0].opts.serviceName && forks[0].sent[0].input instanceof Float32Array, 'runs in its own process');
  await handlers['matting:run'](new Float32Array(3 * SIZE * SIZE)); assert.equal(forks.length, 1, 'the engine is reused');
  await assert.rejects(handlers['matting:run'](new Float32Array(10)), /not a picture/i);
  await new Promise((r) => setTimeout(r, 80)); assert.ok(forks[0].killed, 'an idle engine stops');
  console.log('  ✓ the engine runs outside the main process, is reused, validates its input and stops when idle');
}
{
  await handlers['matting:remove'](); assert.equal((await handlers['matting:state']()).ready, false);
  await fs.rm(root, { recursive: true, force: true });
}
{
  // picture maths on a 4x2 picture: left half red, right half blue
  const w = 4, h = 2, px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.set(x < 2 ? [255, 0, 0, 255] : [0, 0, 255, 255], (y * w + x) * 4);
  const inp = toInput(px, w, h);
  assert.equal(inp.length, 3 * SIZE * SIZE);
  assert.ok(inp[0] > 0 && inp[SIZE * SIZE] < 0, 'red channel is high on the left, green is low');
  assert.ok(inp[SIZE - 1] < inp[0], 'the right side has no red');
  const raw = new Float32Array(SIZE * SIZE); for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) raw[y * SIZE + x] = x < SIZE / 2 ? -3 : 7;
  assert.throws(() => toMask(new Float32Array(10)), /wrong size/); assert.throws(() => toMask(Float32Array.from({ length: SIZE * SIZE }, (_, i) => (i === 5 ? NaN : 0))), /unusable/);
  const mask = toMask(raw); assert.equal(mask[0], 0); assert.equal(mask[SIZE - 1], 255);
  assert.equal(toMask(new Float32Array(SIZE * SIZE))[0], 0, 'a flat answer does not divide by zero');
  const out = applyMask(px, w, h, mask);
  assert.equal(out[3], 0, 'left (background) turns transparent'); assert.equal(out[(w - 1) * 4 + 3], 255, 'right (subject) stays opaque');
  assert.deepEqual([...out.slice(0, 3)], [255, 0, 0], 'colours are untouched');
  assert.deepEqual(inputSize(1000, 800), [1000, 800]); assert.deepEqual(inputSize(4000, 3000), [2048, 1536]); assert.deepEqual(inputSize(8000, 1), [2048, 1]); assert.deepEqual(inputSize(9000, 1000), [2048, 227]); assert.ok(MAX_PIXELS === 16e6);
  for (const [bw, bh] of [[2049, 2049], [2048, 2048], [4000, 3000], [3999, 1001], [16000, 1000], [2500, 2500]]) { const [mw, mh] = inputSize(bw, bh); assert.ok(mw * mh <= 4e6 && Math.max(mw, mh) <= 2048 || (bw <= 2048 && bh <= 2048 && bw * bh <= 4e6), `${bw}x${bh} -> ${mw}x${mh}`); }
  console.log('  ✓ input, mask and alpha maths on a tiny fixture; big pictures shrink before the model input');
}
{
  // a picture over the pixel budget or the side limit is refused before any canvas exists, and its bitmap is released
  for (const [bw, bh] of [[5000, 4000], [20000, 10]]) {
    let closed = 0, canvases = 0;
    globalThis.fetch = async () => ({ blob: async () => ({}) });
    globalThis.createImageBitmap = async (_source) => ({ width: bw, height: bh, close: () => { closed++; } });
    globalThis.document = { createElement: () => { canvases++; throw new Error('no canvas expected'); } };
    const ctx = { getPath: () => 'n.md', dataUrl: async () => 'data:,', matting: { state: async () => ({ ready: true, parts: [], bytes: 0 }) }, confirm: async () => true, toast() {}, saveAsset: async () => { throw new Error('nothing to save'); } };
    await assert.rejects(removeBackground(ctx, 'a.png'), /too large/);
    assert.equal(closed, 1, 'the bitmap is closed'); assert.equal(canvases, 0, 'no canvas is created');
  }
  console.log('  ✓ oversized pictures are refused before a canvas is made, and the bitmap is closed');
}
