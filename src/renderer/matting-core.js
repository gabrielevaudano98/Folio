// Folio — background removal, the pure part: turns a picture into the model's input and the model's answer into
// an alpha channel. The model (U2-Netp, 320 x 320) runs in its own process (src/main/matting.js); drawing and saving
// happen in the window. No DOM here, so Node tests run it on a tiny fixture.
export const SIZE = 320;
const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];

export const MAX_PIXELS = 16e6, MAX_SIDE = 16384; // a picture above either is refused before any canvas is made
/** the size the model's input is cut from: big pictures are shrunk first (on a canvas) so the averaging stays cheap */
export function inputSize(w, h) {
  const long = Math.max(w, h);
  if (w * h <= 4e6 && long <= 2048) return [w, h];
  const k = Math.min(1, 2048 / long, Math.sqrt(4e6 / (w * h)));
  return [Math.max(1, Math.floor(w * k)), Math.max(1, Math.floor(h * k))]; // floor, so rounding never pushes the area past 4 MP
}

/** RGBA pixels (any size) → Float32 CHW input [1,3,320,320]: area-average resize (box filter), ImageNet normalisation (as rembg does) */
export function toInput(rgba, w, h, size = SIZE) {
  const out = new Float32Array(3 * size * size);
  let max = 1; // rembg divides by the largest value of the picture
  for (let i = 0; i < rgba.length; i += 4) max = Math.max(max, rgba[i], rgba[i + 1], rgba[i + 2]);
  for (let y = 0; y < size; y++) {
    const y0 = Math.min(h - 1, Math.floor(y * h / size)), y1 = Math.max(y0 + 1, Math.min(h, Math.ceil((y + 1) * h / size)));
    for (let x = 0; x < size; x++) {
      const x0 = Math.min(w - 1, Math.floor(x * w / size)), x1 = Math.max(x0 + 1, Math.min(w, Math.ceil((x + 1) * w / size)));
      const n = (y1 - y0) * (x1 - x0);
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let sy = y0; sy < y1; sy++) for (let sx = x0; sx < x1; sx++) sum += rgba[(sy * w + sx) * 4 + c];
        out[c * size * size + y * size + x] = (sum / n / max - MEAN[c]) / STD[c];
      }
    }
  }
  return out;
}

/** the model's first output (size x size floats) → 0..255 bytes, stretched between its lowest and highest value */
export function toMask(values, size = SIZE) {
  const n = size * size; let lo = Infinity, hi = -Infinity;
  if (!values || values.length < n) throw new Error('The model gave an answer of the wrong size.');
  for (let i = 0; i < n; i++) { const v = values[i]; if (!Number.isFinite(v)) throw new Error('The model gave an unusable answer.'); if (v < lo) lo = v; if (v > hi) hi = v; }
  const span = hi - lo || 1, out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.round(((values[i] - lo) / span) * 255);
  return out;
}

/** writes the mask into the alpha of RGBA pixels of any size (bilinear), in place; returns the same array */
export function applyMask(rgba, w, h, mask, size = SIZE) {
  for (let y = 0; y < h; y++) {
    const fy = Math.max(0, Math.min(size - 1, (y + 0.5) * size / h - 0.5)), y0 = Math.floor(fy), y1 = Math.min(size - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.max(0, Math.min(size - 1, (x + 0.5) * size / w - 0.5)), x0 = Math.floor(fx), x1 = Math.min(size - 1, x0 + 1), tx = fx - x0;
      const a = mask[y0 * size + x0] * (1 - tx) + mask[y0 * size + x1] * tx, b = mask[y1 * size + x0] * (1 - tx) + mask[y1 * size + x1] * tx;
      const p = (y * w + x) * 4 + 3;
      rgba[p] = Math.round((a * (1 - ty) + b * ty) * rgba[p] / 255);
    }
  }
  return rgba;
}
