// Folio — rulers and guides on the board canvas. Pure (no DOM): the ticks a ruler shows at a zoom, and how far a
// moving box shifts to sit on a guide. Guides themselves are kept in the file (`guides x 240 y 120` in the view).

const STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000];

/**
 * The ticks of a ruler `length` pixels long, for one axis of the view ({x, y, k}: a board point p is drawn at
 * p * k + x). Major ticks are at least `gap` pixels apart and carry their board coordinate; there are four minor ticks
 * between two major ones when there is room. Returns [{ px, value, major }].
 */
export function rulerTicks(view, axis, length, gap = 60) {
  const k = view.k, off = axis === 'x' ? view.x : view.y;
  const step = STEPS.find((s) => s * k >= gap) || STEPS.at(-1);
  const minor = step * k >= 40 ? step / 5 : step;
  const from = Math.floor(-off / k / minor) * minor, to = (length - off) / k;
  const out = [];
  for (let v = from, i = 0; v <= to && i < 2000; v += minor, i++) {
    const value = Math.round(v * 1000) / 1000 || 0, px = value * k + off; // never -0
    if (px >= 0) out.push({ px, value, major: Math.abs(value / step - Math.round(value / step)) < 1e-9 });
  }
  return out;
}

/**
 * The shift that puts a box's left edge, centre or right edge (top, middle, bottom) on the nearest guide within `tol`
 * board units, per axis; 0 on an axis with no guide that close. Returns { dx, dy, x, y }: the shifts and the guides used.
 */
export function snapToGuides(box, guides, tol) {
  const best = (vals, edges) => {
    let hit = null;
    for (const g of vals || []) for (const e of edges) { const d = g - e; if (Math.abs(d) <= tol && (!hit || Math.abs(d) < Math.abs(hit.d))) hit = { d, g }; }
    return hit;
  };
  const hx = best(guides?.x, [box.x, box.x + box.w / 2, box.x + box.w]), hy = best(guides?.y, [box.y, box.y + box.h / 2, box.y + box.h]);
  return { dx: hx ? hx.d : 0, dy: hy ? hy.d : 0, x: hx ? hx.g : null, y: hy ? hy.g : null };
}

/** a guides list as text, the view line without its keyword: `x 240 480 y 120` ('' for none) */
export const guidesText = (g) => [g?.x?.length ? 'x ' + g.x.join(' ') : '', g?.y?.length ? 'y ' + g.y.join(' ') : ''].filter(Boolean).join(' ');

export const MAX_GUIDES = 50; // a side holds at most this many (the file format's limit)

/** whether `v` can join a side's guides: already there, or room left under the limit */
export const guideFits = (list, v) => (list || []).includes(v) || (list || []).length < MAX_GUIDES;

/** the guides typed in the Guides dialog (`x 240 480 y 120`; '' clears): { x, y }, or null when the words are not that */
export function parseGuidesText(text) {
  const out = { x: [], y: [] }; let axis = null;
  for (const w of String(text ?? '').trim().split(/[\s,]+/).filter(Boolean)) {
    if (w === 'x' || w === 'y') { if (axis && !out[axis].length) return null; axis = w; } // an axis needs at least one number
    else if (axis && /^-?\d+$/.test(w)) out[axis].push(Number(w));
    else return null;
  }
  if ((axis && !out[axis].length) || out.x.length > MAX_GUIDES || out.y.length > MAX_GUIDES) return null;
  return out;
}

/** the guide at `v` moved by `d` (or removed when `d` is null): the side's new list, sorted, once each */
export const moveGuide = (list, v, d) => [...new Set((list || []).filter((x) => x !== v).concat(d == null ? [] : [v + d]))].sort((a, b) => a - b);
