// Folio — the board minimap: the whole board drawn small in a corner, with the part the canvas shows as a frame.
// Pure geometry (no DOM), so it can be tested: where each shape and the visible frame go in the map, and where a
// click or drag in the map moves the view.

/** the board's extent in board units: every placed shape and drawing, and the part on screen, so the frame never leaves the map */
export function boardExtent(boxes, view, canvas) {
  const vis = { x: -view.x / view.k, y: -view.y / view.k, w: canvas.w / view.k, h: canvas.h / view.k };
  const all = [...boxes.filter((b) => b && Number.isFinite(b.x) && Number.isFinite(b.y)), vis];
  const minX = Math.min(...all.map((b) => b.x)), minY = Math.min(...all.map((b) => b.y));
  const maxX = Math.max(...all.map((b) => b.x + (b.w || 0))), maxY = Math.max(...all.map((b) => b.y + (b.h || 0)));
  return { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY), vis };
}

/**
 * The map: `boxes` (shapes and drawings, in board units, with `container` for containers), the view ({x, y, k}: a
 * board point p is drawn at p * k + x), the canvas size and the map size, in pixels. Returns the scale and offset of
 * the map, each box in map pixels, and the visible frame.
 */
export function minimapGeometry(boxes, view, canvas, map, pad = 4) {
  const ext = boardExtent(boxes, view, canvas);
  const s = Math.min((map.w - 2 * pad) / ext.w, (map.h - 2 * pad) / ext.h);
  // centred in the map
  const ox = pad + ((map.w - 2 * pad) - ext.w * s) / 2 - ext.x * s, oy = pad + ((map.h - 2 * pad) - ext.h * s) / 2 - ext.y * s;
  // a box smaller than a pixel is drawn one pixel wide, grown evenly around its centre, so a click on it still centres it
  const at = (b) => {
    const w = (b.w || 0) * s, h = (b.h || 0) * s, W = Math.max(1, w), H = Math.max(1, h);
    return { x: b.x * s + ox - (W - w) / 2, y: b.y * s + oy - (H - h) / 2, w: W, h: H };
  };
  return {
    s, ox, oy,
    rects: boxes.filter((b) => b && Number.isFinite(b.x) && Number.isFinite(b.y)).map((b) => ({ ...at(b), container: !!b.container })),
    frame: at(ext.vis),
    // the whole board is on screen: the map adds nothing
    fits: boxes.every((b) => !b || !Number.isFinite(b.x) || (b.x >= ext.vis.x && b.y >= ext.vis.y && b.x + (b.w || 0) <= ext.vis.x + ext.vis.w && b.y + (b.h || 0) <= ext.vis.y + ext.vis.h)),
  };
}

/** the view that centres the canvas on the board point under map pixel (mx, my), at the same zoom */
export function viewAtMinimap(geo, mx, my, view, canvas) {
  const bx = (mx - geo.ox) / geo.s, by = (my - geo.oy) / geo.s;
  return { k: view.k, x: canvas.w / 2 - bx * view.k, y: canvas.h / 2 - by * view.k };
}
