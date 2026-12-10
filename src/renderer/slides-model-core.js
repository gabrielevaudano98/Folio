// Folio — 3D model objects on a slide (`::: model`), the pure part: the camera written in `orbit=`, no three.js here.
//   ::: model #id src=.asset/1a2b3c4d-robot.glb poster=.asset/5e6f7a8b-robot.png orbit=30,15,1 autorotate=true x= y= w= h= :::
// `orbit=az,el,dist`: az is degrees around the model (0 looks at its front, positive turns to the right), el is degrees
// above the horizon (-89 to 89), dist is a multiple of the distance that frames the whole model (1 = framed, 0.5 = twice as close).

export const DEFAULT_ORBIT = { az: 30, el: 15, dist: 1 };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round = (v, n = 1) => Math.round(v * 10 ** n) / 10 ** n;

/** `"30,15,1"` → { az, el, dist }; anything else (missing, short, not numbers) is the default view */
export function parseOrbit(s) {
  const p = String(s ?? '').split(',').map((x) => x.trim()); if (p.length !== 3 || p.some((x) => x === '')) return { ...DEFAULT_ORBIT };
  const [az, el, dist] = p.map(Number); if (![az, el, dist].every(Number.isFinite)) return { ...DEFAULT_ORBIT };
  return { az: ((((az + 180) % 360) + 360) % 360) - 180, el: clamp(el, -89, 89), dist: clamp(dist, 0.05, 20) };
}
/** { az, el, dist } → `"30,15,1"` (one decimal for the angles, two for the distance) */
export function formatOrbit(o) { const v = { ...DEFAULT_ORBIT, ...o }; return `${round(v.az)},${round(v.el)},${round(v.dist, 2)}`; }
export const sameOrbit = (a, b) => formatOrbit(a) === formatOrbit(b);
/** the camera's offset from the centre of the model, in units of the framing distance: y is up, the front of the model faces +z */
export function orbitOffset({ az, el, dist }) {
  const a = (az * Math.PI) / 180, e = (el * Math.PI) / 180;
  return { x: Math.sin(a) * Math.cos(e) * dist, y: Math.sin(e) * dist, z: Math.cos(a) * Math.cos(e) * dist };
}
/** the inverse: an offset from the centre → { az, el, dist } (dist in the same units as the offset) */
export function offsetOrbit({ x, y, z }) {
  const d = Math.hypot(x, y, z) || 1;
  return { az: (Math.atan2(x, z) * 180) / Math.PI, el: (Math.asin(clamp(y / d, -1, 1)) * 180) / Math.PI, dist: d };
}
export const isModelFile = (src) => /\.(glb|gltf)$/i.test(String(src || '').split(/[?#]/)[0]);
export const isTrue = (v) => ['true', '1', 'yes'].includes(String(v ?? '').toLowerCase());
/** the name shown on the placeholder and as the default description: the file name without the hash prefix and extension */
const safeDecode = (s) => { try { return decodeURI(s); } catch { return s; } }; // a stray % in a file name must not stop the slide from drawing
export const modelName = (src) => safeDecode(String(src || '').split('/').pop() || '').replace(/^[0-9a-f]{8}-(?=.)/, '').replace(/\.(glb|gltf)$/i, '') || 'model';
