// Animated GIF writer (slides → Export → Animated GIF): decoded back here, every pixel and delay comes out as written.
import assert from 'node:assert/strict';
import { encodeGif } from '../src/main/gif.js';

/** a small GIF reader: frames with their delays and decoded RGB pixels */
function decode(buf) {
  let p = 0; const u8 = () => buf[p++], u16 = () => { const v = buf[p] | (buf[p + 1] << 8); p += 2; return v; };
  assert.equal(buf.subarray(0, 6).toString('latin1'), 'GIF89a'); p = 6;
  const W = u16(), H = u16(); const flags = u8(); p += 2; assert.equal(flags & 0x80, 0);
  const frames = []; let delay = 0, loop = null;
  for (;;) {
    const t = u8();
    if (t === 0x3b) break;
    if (t === 0x21) {
      const label = u8(); const blocks = []; for (let n = u8(); n; n = u8()) { blocks.push(buf.subarray(p, p + n)); p += n; }
      if (label === 0xf9) delay = blocks[0][1] | (blocks[0][2] << 8);
      if (label === 0xff && blocks[0].toString('latin1') === 'NETSCAPE2.0') loop = blocks[1][1] | (blocks[1][2] << 8);
      continue;
    }
    assert.equal(t, 0x2c); const x = u16(), y = u16(), w = u16(), h = u16(), f = u8(); assert.deepEqual([x, y, w, h, f], [0, 0, W, H, 0x87]);
    const pal = buf.subarray(p, p + 768); p += 768;
    const min = u8(); const data = []; for (let n = u8(); n; n = u8()) { for (let i = 0; i < n; i++) data.push(buf[p + i]); p += n; }
    // LZW
    const CLEAR = 1 << min, EOI = CLEAR + 1; let size = min + 1, dict = [], prev = null, bit = 0; const out = [];
    const reset = () => { dict = []; for (let i = 0; i < CLEAR; i++) dict[i] = [i]; dict[CLEAR] = []; dict[EOI] = []; size = min + 1; prev = null; };
    reset();
    for (;;) {
      let code = 0; for (let i = 0; i < size; i++, bit++) code |= ((data[bit >> 3] >> (bit & 7)) & 1) << i;
      if (code === CLEAR) { reset(); continue; }
      if (code === EOI) break;
      let entry;
      if (code < dict.length) { entry = dict[code]; if (prev) dict.push([...prev, entry[0]]); }
      else { entry = [...prev, prev[0]]; dict.push(entry); }
      out.push(...entry); prev = entry;
      if (dict.length === 1 << size && size < 12) size++;
    }
    assert.equal(out.length, W * H);
    frames.push({ delay, rgb: out.map((i) => [pal[i * 3], pal[i * 3 + 1], pal[i * 3 + 2]]) });
  }
  return { W, H, loop, frames };
}

console.log('\nanimated GIF');
const W = 211, H = 97;
const colours = Array.from({ length: 200 }, (_, i) => [(i % 8) * 32, (Math.floor(i / 8) % 5) * 48, Math.floor(i / 40) * 40]);
assert.equal(new Set(colours.map(String)).size, 200);
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const noisy = colours.length && Array.from({ length: W * H }, () => colours[Math.floor(rnd() * colours.length)]);
const flat = Array.from({ length: W * H }, (_, i) => (i % W < W / 2 ? [16, 32, 200] : [248, 248, 248]));
const rgba = (px, bgra) => Buffer.from(px.flatMap(([r, g, b]) => (bgra ? [b, g, r, 255] : [r, g, b, 255])));
let yields = 0;
const gif = await encodeGif({ width: W, height: H, frames: [{ pixels: rgba(noisy), delay: 2.5 }, { pixels: rgba(flat), delay: 0 }], onFrame: () => { yields++; } });
const d = decode(gif);
assert.deepEqual([d.W, d.H, d.loop, d.frames.length, yields], [W, H, 0, 2, 2]);
assert.deepEqual(d.frames.map((f) => f.delay), [250, 2]);
assert.deepEqual(d.frames[0].rgb, noisy); assert.deepEqual(d.frames[1].rgb, flat);
console.log('  ✓ frames decode to the exact pixels (200 colours of noise, past the 4096-code dictionary reset), delays in 1/100 s, loops forever');
async function* lazy() { yield { pixels: rgba(flat) }; yield { pixels: rgba(noisy), delay: 2 }; }
const lz = decode(await encodeGif({ width: W, height: H, frames: lazy() }));
assert.deepEqual([lz.frames.length, lz.frames[0].delay, lz.frames[1].rgb], [2, 300, noisy]); // no delay: 3 s
console.log('  ✓ frames can come one at a time from an async iterable (captured and encoded one by one)');
const bg = decode(await encodeGif({ width: W, height: H, bgra: true, frames: [{ pixels: rgba(flat, true), delay: 1 }] }));
assert.deepEqual(bg.frames[0].rgb, flat);
const many = Array.from({ length: W * H }, (_, i) => [i % 256, (i >> 8) % 256, (i * 7) % 256]);
const q = decode(await encodeGif({ width: W, height: H, frames: [{ pixels: rgba(many), delay: 1 }] })).frames[0].rgb;
const err = q.reduce((s, c, i) => s + c.reduce((t, v, j) => t + Math.abs(v - many[i][j]), 0), 0) / (q.length * 3);
assert(err < 40, `more than 256 colours map to near palette colours (mean error ${err.toFixed(1)})`);
console.log('  ✓ BGRA pixels (Electron bitmaps) read the same; a picture with more than 256 colours maps to its nearest colours');
