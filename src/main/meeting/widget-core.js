// Folio — the floating meeting controller's pure rules: where it goes on screen and when it shows. No Electron, tested in Node.

export const SIZE = { width: 340, height: 56 };
export const PANEL_HEIGHT = { min: SIZE.height, max: 460 };
const MARGIN = 16;

const inside = (p, a) => p.x >= a.x && p.y >= a.y && p.x < a.x + a.width && p.y < a.y + a.height;

/**
 * Where the controller opens. `saved`: the last place the person left it ({x, y}) or nothing. `areas`: the work areas of
 * every display ({x, y, width, height}, primary first). A saved place is kept when its centre is still on a display (the
 * controller is then pulled fully inside that display); otherwise, or the first time, bottom right of the primary display.
 */
export function placeWidget(saved, size, areas) {
  const list = (areas || []).filter((a) => a && a.width > 0 && a.height > 0);
  if (!list.length) return { x: 0, y: 0, ...size };
  const fit = (x, y, a) => ({
    x: Math.round(Math.min(Math.max(x, a.x), a.x + Math.max(0, a.width - size.width))),
    y: Math.round(Math.min(Math.max(y, a.y), a.y + Math.max(0, a.height - size.height))),
    ...size,
  });
  if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
    const centre = { x: saved.x + size.width / 2, y: saved.y + size.height / 2 };
    const a = list.find((d) => inside(centre, d));
    if (a) return fit(saved.x, saved.y, a);
  }
  const a = list[0];
  return fit(a.x + a.width - size.width - MARGIN, a.y + a.height - size.height - MARGIN, a);
}

/**
 * The window around the bar when its panel is open. `bar`: where the bar is ({x, y, width, height}). The panel opens below
 * the bar; when that would leave the display it opens above instead (`up`), so the bar itself never moves.
 */
export function growWidget(bar, height, area) {
  const h = Math.round(Math.min(PANEL_HEIGHT.max, Math.max(PANEL_HEIGHT.min, Number(height) || PANEL_HEIGHT.min)));
  const up = !!area && bar.y + h > area.y + area.height && bar.y + bar.height - h >= area.y;
  return { bounds: { x: bar.x, y: up ? bar.y + bar.height - h : bar.y, width: bar.width, height: h }, up };
}

/** the bar's place from the window's, after the person dragged an open panel */
export const barOf = (bounds, up, barHeight = SIZE.height) => ({ x: bounds.x, y: up ? bounds.y + bounds.height - barHeight : bounds.y });

/**
 * Whether the controller should be on screen: a recording session exists (until its note is saved), the person has not
 * turned it off, and the Folio window is not in front (minimised, hidden to the tray, or another app is focused).
 */
export function wantWidget({ phase, enabled, appFocused, appVisible, appMinimized }) {
  if (enabled === false) return false;
  if (!['starting', 'recording', 'transcribing', 'notes'].includes(phase)) return false;
  return !appVisible || !!appMinimized || !appFocused;
}
