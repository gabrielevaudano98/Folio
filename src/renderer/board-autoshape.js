// Folio — autoshape: the library shape that best fits a rough, closed pen stroke (pure, no DOM).
// fitShape(points) → { kind, x, y, w, h } or null (an open stroke, a tiny one, or nothing fits well enough).
import { penPaths } from './board-core.js';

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
