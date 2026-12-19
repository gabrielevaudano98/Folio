// Folio — autoshape: the library shape that best fits a rough, closed pen stroke (pure, no DOM).
// fitShape(points) → { kind, x, y, w, h } or null (an open stroke, a tiny one, or nothing fits well enough).
import { penPaths, simplifyTrace } from './board-core.js';

export const AUTOSHAPE_KINDS = ['rect', 'ellipse', 'diamond', 'triangle'];
const MAX_ERROR = 0.12; // mean distance to the outline, as a share of the stroke's diagonal
const MIN_SIDE = 12;

/** the outline of each candidate in the box, as a closed list of points (an ellipse as 48 points) */
function outline(kind, x, y, w, h) {
  const r = x + w, b = y + h, cx = x + w / 2, cy = y + h / 2;
  if (kind === 'rect') return [[x, y], [r, y], [r, b], [x, b]];
  if (kind === 'diamond') return [[cx, y], [r, cy], [cx, b], [x, cy]];
  if (kind === 'triangle') return [[cx, y], [r, b], [x, b]];
  return Array.from({ length: 48 }, (_, i) => [cx + (w / 2) * Math.cos((i * Math.PI) / 24), cy + (h / 2) * Math.sin((i * Math.PI) / 24)]);
}
const toSegment = (p, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};
/** n points spread evenly along a polyline, so a stroke simplified to few corners still weighs every side alike */
function resample(pts, n) {
  const len = [0]; for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = len[len.length - 1]; if (!total) return [];
  const out = []; let j = 1;
  for (let i = 0; i < n; i++) {
    const at = (total * i) / (n - 1); while (j < pts.length - 1 && len[j] < at) j++;
    const s = (len[j] - len[j - 1]) || 1, t = (at - len[j - 1]) / s;
    out.push([pts[j - 1][0] + (pts[j][0] - pts[j - 1][0]) * t, pts[j - 1][1] + (pts[j][1] - pts[j - 1][1]) * t]);
  }
  return out;
}

export function fitShape(points) {
  if (!Array.isArray(points) || points.length < 3) return null;
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y, diag = Math.hypot(w, h);
  if (w < MIN_SIDE || h < MIN_SIDE) return null;
  const first = points[0], last = points[points.length - 1];
  if (Math.hypot(first[0] - last[0], first[1] - last[1]) > 0.15 * diag) return null; // not closed
  const samples = resample([...points, first], 64);
  let best = null;
  for (const kind of AUTOSHAPE_KINDS) {
    const o = outline(kind, x, y, w, h);
    const err = samples.reduce((s, p) => s + Math.min(...o.map((a, i) => toSegment(p, a, o[(i + 1) % o.length]))), 0) / samples.length / diag;
    if (!best || err < best.err) best = { kind, err };
  }
  return best.err <= MAX_ERROR ? { kind: best.kind, x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) } : null;
}

/** the points of a pen drawing in board coordinates; a stroke of several subpaths (lifted pen) is not one outline, so null */
export const drawingPoints = (d) => { const p = penPaths(d.src); return p.length === 1 ? p[0].map(([px, py]) => [d.x + px, d.y + py]) : null; };

/**
 * An open stroke that looks like a straight line or an arrow (a shaft, then one or two short strokes back from its tip)
 * → { kind: 'line' | 'arrow', from, to } in the same coordinates, or null. A closed stroke is a shape for fitShape instead.
 */
export function fitArrow(points) {
  if (!Array.isArray(points) || points.length < 2) return null;
  const len = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  let total = 0; for (let i = 1; i < points.length; i++) total += len(points[i - 1], points[i]);
  if (total < 30) return null;
  const q = simplifyTrace(points, Math.max(3, total * 0.03)); // the corners of the stroke
  if (q.length === 2) return { kind: 'line', from: q[0], to: q[1] };
  if (q.length < 3 || q.length > 5) return null;
  const shaft = len(q[0], q[1]);
  if (shaft < total * 0.5 || shaft < 24) return null;
  const tip = q[1], ux = (tip[0] - q[0][0]) / shaft, uy = (tip[1] - q[0][1]) / shaft;
  for (let i = 2; i < q.length; i++) { // each later point is a wing end (or the tip again) near the tip, folded back along the shaft
    const w = q[i], d = len(tip, w); if (d < 1) continue;
    const back = ((w[0] - tip[0]) * -ux + (w[1] - tip[1]) * -uy) / d; // cosine of the angle to the reversed shaft
    if (d > shaft * 0.45 || back < 0.25) return null;
  }
  return { kind: 'arrow', from: q[0], to: tip };
}

/** a clean pen path (relative to `from`) for a line or an arrow with a two-stroke head: { x, y, src } */
export function arrowPath({ kind, from, to }) {
  const dx = to[0] - from[0], dy = to[1] - from[1], L = Math.hypot(dx, dy) || 1;
  let d = `M0,0 l${dx},${dy}`;
  if (kind === 'arrow') {
    const h = Math.max(8, Math.min(24, L * 0.2)), a = (28 * Math.PI) / 180, ux = -dx / L, uy = -dy / L, R = Math.round;
    const wing = (s) => [R(dx + h * (ux * Math.cos(a) - s * uy * Math.sin(a))), R(dy + h * (s * ux * Math.sin(a) + uy * Math.cos(a)))];
    const [a1, a2] = [wing(1), wing(-1)];
    d += ` M${a1[0]},${a1[1]} L${dx},${dy} L${a2[0]},${a2[1]}`;
  }
  return { x: from[0], y: from[1], src: d };
}
