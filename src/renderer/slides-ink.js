// Ink on a slide (#442): a pen stroke becomes a free path, and "ink to shape" turns a rough line, triangle, rectangle or oval into the clean object. Pure, so it is tested without a screen.
import { simplify, pathBlock } from './slides-objects.js';

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const length = (pts) => pts.reduce((n, p, i) => (i ? n + dist(pts[i - 1], p) : 0), 0);
/** distance from p to the line through a and b */
const offLine = (p, a, b) => { const L = dist(a, b); return L < 1e-6 ? dist(p, a) : Math.abs((b[1] - a[1]) * p[0] - (b[0] - a[0]) * p[1] + b[0] * a[1] - b[1] * a[0]) / L; };

/** what a stroke most looks like: { kind: 'line', x1, y1, x2, y2 } | { kind: 'shape', type, x, y, w, h } | { kind: 'path', pts, closed } | null (a dot) */
export function recognizeStroke(raw) {
  if (!Array.isArray(raw) || raw.length < 2) return null;
  const xs = raw.map((p) => p[0]), ys = raw.map((p) => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y, big = Math.max(w, h);
  const L = length(raw); if (big < 6 || L < 8) return null;
  const a = raw[0], b = raw.at(-1), closed = dist(a, b) < 0.12 * L;
  if (!closed) {
    if (Math.max(...raw.map((p) => offLine(p, a, b))) < 0.07 * dist(a, b)) return { kind: 'line', x1: a[0], y1: a[1], x2: b[0], y2: b[1] };
    return { kind: 'path', pts: simplify(raw, 2.5), closed: false };
  }
  const box = { x, y, w: Math.max(w, 1), h: Math.max(h, 1) };
  // an oval: every point sits at about the same normalised radius from the centre
  const cx = x + box.w / 2, cy = y + box.h / 2;
  const rs = raw.map((p) => Math.hypot((p[0] - cx) / (box.w / 2), (p[1] - cy) / (box.h / 2)));
  const mean = rs.reduce((s, v) => s + v, 0) / rs.length; const sd = Math.sqrt(rs.reduce((s, v) => s + (v - mean) ** 2, 0) / rs.length);
  if (w > 0.15 * big && h > 0.15 * big && Math.abs(mean - 1) < 0.12 && sd < 0.1) return { kind: 'shape', type: 'ellipse', ...box };
  // corners: simplify with a tolerance relative to the size, drop the closing duplicate
  const poly = simplify([...raw, raw[0]], 0.08 * big).slice(0, -1);
  if (poly.length === 3) { // the shape draws a triangle pointing up: one corner near the top edge, two near the bottom; anything else stays a path
    const top = poly.filter((p) => p[1] < y + 0.34 * box.h).length, bottom = poly.filter((p) => p[1] > y + 0.66 * box.h).length;
    if (top === 1 && bottom === 2) return { kind: 'shape', type: 'triangle', ...box };
    return { kind: 'path', pts: poly, closed: true, smooth: false }; // an upside-down triangle keeps its straight edges
  }
  if (poly.length === 4) {
    const near = (v, t) => Math.abs(v - t) < 0.2 * big;
    const squareish = poly.every((p) => (near(p[0], x) || near(p[0], x + box.w)) && (near(p[1], y) || near(p[1], y + box.h)));
    if (squareish) return { kind: 'shape', type: 'rect', ...box };
  }
  const pts = simplify(raw, 2.5); if (pts.length > 2 && dist(pts[0], pts.at(-1)) < 0.12 * L) pts.pop(); // drop only the point that closes the loop
  return { kind: 'path', pts, closed: true };
}

const num = (v) => Math.round(v);
/** deck text for a stroke: `shape` true recognises it, otherwise it stays a hand-drawn path; null when it is only a dot */
export function inkBlock(id, raw, { shape = false, color = '#111111', width = 4 } = {}) {
  const hex = /^#[0-9a-f]{3,8}$/i.test(color) ? color : '#111111'; const bw = Math.max(1, Math.min(40, Math.round(width) || 4));
  const found = shape ? recognizeStroke(raw) : (raw.length > 1 ? { kind: 'path', pts: simplify(raw, 1.5), closed: false } : null);
  if (!found) return null;
  if (found.kind === 'line') return `::: line #${id} x=${num(found.x1)} y=${num(found.y1)} w=${num(found.x2 - found.x1)} h=${num(found.y2 - found.y1)} stroke=${hex} width=${bw} :::`;
  if (found.kind === 'shape') return `::: shape #${id} type=${found.type} x=${num(found.x)} y=${num(found.y)} w=${num(found.w)} h=${num(found.h)} fill=none stroke=${hex} border=${bw} :::`;
  if (found.pts.length < 2) return null;
  return pathBlock(id, found.pts, `${found.smooth === false ? '' : ' smooth=true'} stroke=${hex} border=${bw}${found.closed ? ' closed=true fill=none' : ''}`);
}
