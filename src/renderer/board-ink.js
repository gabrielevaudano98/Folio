// Folio — board ink tools (pure, no DOM): lasso hit test, area eraser, scaling a stroke. The canvas (board.js) draws the
// tools; every change goes through the board ops (`draw`, `erase`, `update_drawing`), so nothing new is written in the file.
import { penPaths, penCurveFromTrace, penFromTrace } from './board-core.js';

/** the points of a pen stroke in board coordinates, one list per subpath (curves are sampled) */
export const strokePaths = (d) => penPaths(d.src).map((sub) => sub.map(([x, y]) => [d.x + x, d.y + y]));

/** is the point inside the polygon (even-odd)? */
export function inPolygon([x, y], poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** the ids of the unlocked pen strokes with at least half of their points inside the lasso (a polygon of board points) */
export function lassoIds(drawings, poly) {
  if (poly.length < 3) return [];
  return drawings.filter((d) => d.kind === 'pen' && !d.locked).filter((d) => {
    const pts = strokePaths(d).flat(); if (!pts.length) return false;
    return pts.filter((p) => inPolygon(p, poly)).length * 2 >= pts.length;
  }).map((d) => d.id);
}

const toSegment = (p, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};
/** points every `step` along a polyline at most, so a long straight segment can be cut anywhere */
function densify(pts, step) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    if (i) { const a = pts[i - 1], b = pts[i], n = Math.min(5000, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)); // at most 5000 points a segment: a huge coordinate cannot flood memory
     for (let k = 1; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]); }
    out.push(pts[i]);
  }
  return out;
}

/**
 * The area eraser on one stroke: what is left of it after the eraser (a trail of board points, `radius` wide) passed over
 * it. Returns null when the trail misses it, else the pieces (each { x, y, src }, an empty list when nothing is left).
 */
export function eraseArea(d, trail, radius) {
  const reach = radius + (Number(d.style?.width) || 2) / 2, segs = trail.length > 1 ? trail.slice(1).map((p, i) => [trail[i], p]) : [[trail[0], trail[0]]];
  const subs = strokePaths(d), all = subs.flat();
  if (!all.length) return null;
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]), tx = trail.map((p) => p[0]), ty = trail.map((p) => p[1]);
  if (Math.min(...xs) - reach > Math.max(...tx) || Math.max(...xs) + reach < Math.min(...tx) || Math.min(...ys) - reach > Math.max(...ty) || Math.max(...ys) + reach < Math.min(...ty)) return null;
  let hit = false; const pieces = [];
  for (const sub of subs) {
    let run = [], cut = false;
    const flush = () => { if (run.length > 1 && run.some((p) => Math.hypot(p[0] - run[0][0], p[1] - run[0][1]) >= 3)) pieces.push(run); run = []; };
    const dense = densify(sub, 2);
    for (const p of dense) { if (segs.some(([a, b]) => toSegment(p, a, b) <= reach)) { hit = cut = true; flush(); } else run.push(p); }
    if (!cut) { if (sub.length) { const raw = penFromTrace(sub, 0); pieces.push(raw.src.length <= 19000 ? raw : sub); } run = []; } else flush(); // a part the eraser never touched stays whole, however short
  }
  if (!hit) return null;
  return pieces.map((run) => (Array.isArray(run) ? penCurveFromTrace(run, 0.6) : run)).filter(Boolean); // an untouched part is written back at its own corners
}

/** a path scaled by k (every number in it, so relative and absolute steps alike), to one decimal */
export function scaleSrc(src, k) {
  const s = String(src);
  return s.replace(/-?(?:\d+\.?\d*|\.\d+)/g, (n, at) => String(Math.round(Number(n) * k * 10) / 10) + (/[.\d]/.test(s[at + n.length] || '') ? ' ' : '')); // `80.8.8` is two numbers: keep them apart
}
