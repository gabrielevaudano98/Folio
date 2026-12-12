// Folio — board presentation, derived and never stored. The steps of a walkthrough are the frames of the shown board:
// those with a numeric `step` data key first (lowest first), then the rest in reading order (top to bottom, left to right).
// Also the one view helper that moves the canvas to a shape that is off screen.

/** the frames of a model in presentation order: [{ id, label, x, y, w, h }]; collapsed, ghost and sizeless frames are skipped */
export function boardSteps(model, skip = new Set()) {
  const num = (n) => { const d = n.data?.step, v = typeof d === 'number' || (typeof d === 'string' && d.trim() !== '') ? Number(d) : NaN; return Number.isFinite(v) ? v : null; };
  return (model.nodes || [])
    .filter((n) => n.shape === 'frame' && !skip.has(n.id) && !n.ghost && !n.collapsed && n.w > 0 && n.h > 0 && n.x != null)
    .map((n, i) => ({ n, i, s: num(n) }))
    .sort((a, b) => (a.s == null) - (b.s == null) || (a.s ?? 0) - (b.s ?? 0) || a.n.y - b.n.y || a.n.x - b.n.x || a.i - b.i)
    .map(({ n }) => ({ id: n.id, label: n.label || n.id, x: n.x, y: n.y, w: n.w, h: n.h }));
}

/** the view that shows box `b` ({x,y,w,h}) in a canvas of `size` ({width,height}): the same view when the box is already
 *  fully on screen, else the same zoom with the box centred */
export function viewShowing(view, b, size) {
  const x0 = b.x * view.k + view.x, y0 = b.y * view.k + view.y, x1 = x0 + b.w * view.k, y1 = y0 + b.h * view.k;
  if (x0 >= 0 && y0 >= 0 && x1 <= size.width && y1 <= size.height) return view;
  return { k: view.k, x: size.width / 2 - (b.x + b.w / 2) * view.k, y: size.height / 2 - (b.y + b.h / 2) * view.k };
}
