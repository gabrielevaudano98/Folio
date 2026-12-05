// Animated GIF writer with no dependencies (slides → Export → Animated GIF). Each frame is a full picture with its own
// 256-colour palette (the most used colours, 5 bits per channel), its own delay, and the file loops forever.

class Bytes {
  constructor() { this.parts = []; this.cur = new Uint8Array(65536); this.n = 0; }
  byte(b) { if (this.n === this.cur.length) { this.parts.push(this.cur); this.cur = new Uint8Array(65536); this.n = 0; } this.cur[this.n++] = b; }
  word(w) { this.byte(w & 255); this.byte((w >> 8) & 255); }
  text(s) { for (const c of s) this.byte(c.charCodeAt(0)); }
  all(a) { for (const b of a) this.byte(b); }
  done() { return Buffer.concat([...this.parts, this.cur.subarray(0, this.n)]); }
}

/** a palette of up to 256 colours and one palette index per pixel; px is RGBA (or BGRA with bgra) */
export function quantize(px, bgra = false) {
  const R = bgra ? 2 : 0, B = bgra ? 0 : 2, n = px.length >> 2;
  const count = new Uint32Array(32768), sr = new Float64Array(32768), sg = new Float64Array(32768), sb = new Float64Array(32768), keys = new Uint16Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const r = px[p + R], g = px[p + 1], b = px[p + B]; const k = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    keys[i] = k; count[k]++; sr[k] += r; sg[k] += g; sb[k] += b;
  }
  const used = []; for (let k = 0; k < 32768; k++) if (count[k]) used.push(k);
  used.sort((a, b) => count[b] - count[a]);
  const top = used.slice(0, 256); const palette = new Uint8Array(768);
  top.forEach((k, i) => { palette[i * 3] = Math.round(sr[k] / count[k]); palette[i * 3 + 1] = Math.round(sg[k] / count[k]); palette[i * 3 + 2] = Math.round(sb[k] / count[k]); });
  const map = new Int16Array(32768).fill(-1); top.forEach((k, i) => { map[k] = i; });
  const index = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const k = keys[i]; let c = map[k];
    if (c < 0) { // a rare colour: the nearest one in the palette, worked out once per bucket
      const r = sr[k] / count[k], g = sg[k] / count[k], b = sb[k] / count[k]; let best = Infinity;
      for (let j = 0; j < top.length; j++) { const d = (palette[j * 3] - r) ** 2 + (palette[j * 3 + 1] - g) ** 2 + (palette[j * 3 + 2] - b) ** 2; if (d < best) { best = d; c = j; } }
      map[k] = c;
    }
    index[i] = c;
  }
  return { palette, index };
}

/** GIF LZW with 8-bit codes, written as data sub-blocks */
function lzw(index, out) {
  const MIN = 8, CLEAR = 256, EOI = 257;
  let size = MIN + 1, next = EOI + 1, cur = 0, nb = 0; const dict = new Map();
  const block = new Uint8Array(255); let bn = 0;
  const flushByte = (b) => { block[bn++] = b; if (bn === 255) { out.byte(255); out.all(block); bn = 0; } };
  const put = (code) => { cur |= code << nb; nb += size; while (nb >= 8) { flushByte(cur & 255); cur >>>= 8; nb -= 8; } };
  const grow = () => { if (next >= 1 << size && size < 12) size++; };
  out.byte(MIN); put(CLEAR);
  let prefix = index[0];
  for (let i = 1; i < index.length; i++) {
    const k = index[i], key = prefix * 256 + k, c = dict.get(key);
    if (c !== undefined) { prefix = c; continue; }
    put(prefix); grow();
    if (next < 4096) dict.set(key, next++);
    else { put(CLEAR); dict.clear(); next = EOI + 1; size = MIN + 1; }
    prefix = k;
  }
  put(prefix); grow(); put(EOI);
  if (nb > 0) flushByte(cur & 255);
  if (bn) { out.byte(bn); out.all(block.subarray(0, bn)); }
  out.byte(0);
}

/**
 * frames: [{ pixels (RGBA, or BGRA with bgra), delay (seconds, 0.02 to 655) }], all width × height, as an array or an async iterable.
 * Returns the GIF as a Buffer. onFrame (awaited after each frame) lets the caller keep the process responsive.
 */
export async function encodeGif({ width, height, frames, bgra = false, onFrame = null }) {
  const out = new Bytes();
  out.text('GIF89a'); out.word(width); out.word(height); out.byte(0); out.byte(0); out.byte(0);
  out.byte(0x21); out.byte(0xff); out.byte(11); out.text('NETSCAPE2.0'); out.byte(3); out.byte(1); out.word(0); out.byte(0); // loop forever
  for await (const f of frames) { // an array, or an async iterable that captures frames one at a time
    const { palette, index } = quantize(f.pixels, bgra);
    const cs = Math.max(2, Math.min(65535, Math.round((f.delay ?? 3) * 100)));
    out.byte(0x21); out.byte(0xf9); out.byte(4); out.byte(0x04); out.word(cs); out.byte(0); out.byte(0); // keep the frame, delay in 1/100 s
    out.byte(0x2c); out.word(0); out.word(0); out.word(width); out.word(height); out.byte(0x87); // local 256-colour palette
    out.all(palette); lzw(index, out);
    if (onFrame) await onFrame();
  }
  out.byte(0x3b);
  return out.done();
}
