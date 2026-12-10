// Folio — screen and window capture for Insert → Screen recording and Insert → Screenshot (slides).
// The app page never lists sources and never takes a picture of one: only the main process calls list() (for the picker window,
// capture-picker.js), and arm() / still() only for what the person chose there. The pick arms ONE grant for that one source, for a few seconds. The display-media handler in main.js asks `take()`: it answers with the armed
// source once and forgets it, and every other request (no pick, a second request, a late one, another window of the app) is refused,
// exactly as before. The meeting recorder's loopback path in main.js is separate and untouched.
import { t } from '../renderer/i18n.js';

export const ARM_MS = 15000;        // how long a pick stays valid for the request that follows it
export const LISTED_MS = 5 * 60000; // how long the ids of a list shown to the person may be picked
const MAX_STILL = { width: 7680, height: 4320 };

/** @param {{ desktopCapturer: any, screen?: any, systemPreferences?: any, getWin: () => any, platform?: string, now?: () => number, fake?: boolean, nativeImage?: any }} d */
export function createCapture({ desktopCapturer, screen, systemPreferences, getWin, platform = process.platform, now = Date.now, fake = false, nativeImage }) {
  let listed = new Map(); let listedAt = 0; let displayOf = new Map();  // id → { kind, name }, from the last list the picker was given
  let armed = null;                          // { id, until }

  const fakeSources = () => [
    { id: 'screen:fake:0', name: 'Fake screen', kind: 'screen' },
    { id: 'window:fake:1', name: 'Fake window', kind: 'window' },
    { id: 'window:fake:own', name: 'Folio', kind: 'window', own: true },
  ];
  /** a flat PNG for the fake sources (tests): no screen needed */
  function fakePng(w, h, seed) {
    const buf = Buffer.alloc(w * h * 4); for (let i = 0; i < w * h; i++) { buf[i * 4] = 40 + seed * 60; buf[i * 4 + 1] = 120; buf[i * 4 + 2] = 200 - seed * 50; buf[i * 4 + 3] = 255; }
    return nativeImage.createFromBitmap(buf, { width: w, height: h }).toPNG();
  }
  const ownId = () => { try { return getWin()?.getMediaSourceId?.() || null; } catch { return null; } };

  /** the macOS screen-recording permission: 'granted' elsewhere; otherwise what the system says ('denied', 'not-determined', 'restricted') */
  function permission() {
    if (fake || platform !== 'darwin') return 'granted';
    try { return systemPreferences?.getMediaAccessStatus?.('screen') || 'unknown'; } catch { return 'unknown'; }
  }

  /** screens and windows with a small picture each; `hideOwn` leaves Folio's own window out; `exclude` lists source ids that must not be offered (the picker window) */
  async function list({ hideOwn = false, exclude = [] } = {}) {
    const perm = permission();
    let out;
    if (fake) {
      out = fakeSources().map((s) => ({ ...s, thumb: 'data:image/png;base64,' + fakePng(96, 60, s.kind === 'screen' ? 0 : 1).toString('base64') }));
    } else {
      const src = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 200 }, fetchWindowIcons: false });
      const own = ownId();
      displayOf = new Map(src.filter((s) => s.display_id).map((s) => [s.id, String(s.display_id)])); // the display a screen source shows (the middle of its id is not guaranteed to match)
      out = src.map((s) => ({ id: s.id, name: String(s.name || '').slice(0, 120), kind: s.id.startsWith('screen:') ? 'screen' : 'window', own: !!own && s.id === own, thumb: s.thumbnail && !s.thumbnail.isEmpty() ? s.thumbnail.toDataURL() : '' }));
    }
    if (hideOwn) out = out.filter((s) => !s.own);
    const skip = new Set(exclude.filter((x) => typeof x === 'string' && x)); if (skip.size) out = out.filter((s) => !skip.has(s.id)); // the picker's own window is never a source: it closes when a choice is made
    listed = new Map(out.map((s) => [s.id, { kind: s.kind, name: s.name }])); listedAt = now();
    return { permission: perm, sources: out };
  }
  const known = (id) => typeof id === 'string' && listed.has(id) && now() - listedAt < LISTED_MS;
  /** a source of the list the picker was last given (still fresh), or null */
  const find = (id) => (known(id) ? { id, ...listed.get(id) } : null);

  /** the person picked `id` in the picker: the next display-media request (one) may have exactly that source */
  function arm(id) {
    if (!known(id)) throw new Error(t('capture.pick-again'));
    if (fake) return { fake }; // tests: the recorder draws a canvas instead of asking for the screen, so nothing is armed
    armed = { id, until: now() + ARM_MS };
    return { fake };
  }
  const live = () => armed && armed.until > now();
  /** true while a pick is waiting for its request (the permission handlers use this; it does not use the pick up) */
  const isArmed = (frame) => !!live() && frame === getWin()?.webContents?.mainFrame;
  /** the display-media handler: the picked source once, or null (refuse) */
  function take(frame) {
    if (!isArmed(frame)) { if (armed && !live()) armed = null; return null; }
    const id = armed.id; armed = null; return id;
  }
  const disarm = () => { armed = null; };

  /** one full-size picture of a listed source, as PNG bytes (screens at the display's own size; windows as large as the system gives) */
  async function still(id) {
    if (!known(id)) throw new Error(t('capture.pick-again'));
    if (fake) return fakePng(640, 400, id.startsWith('screen:') ? 0 : 1);
    let size = { ...MAX_STILL };
    if (id.startsWith('screen:') && screen) {
      const did = displayOf.get(id) || id.split(':')[1]; /* display_id from the list, else screen:<display id>:<index> */ const d = screen.getAllDisplays().find((x) => String(x.id) === did) || screen.getPrimaryDisplay();
      size = { width: Math.min(MAX_STILL.width, Math.round(d.size.width * d.scaleFactor)), height: Math.min(MAX_STILL.height, Math.round(d.size.height * d.scaleFactor)) };
    } else if (screen) {
      const w = Math.max(...screen.getAllDisplays().map((d) => d.size.width * d.scaleFactor)), h = Math.max(...screen.getAllDisplays().map((d) => d.size.height * d.scaleFactor));
      size = { width: Math.min(MAX_STILL.width, Math.round(w)), height: Math.min(MAX_STILL.height, Math.round(h)) };
    }
    const src = (await desktopCapturer.getSources({ types: [id.startsWith('screen:') ? 'screen' : 'window'], thumbnailSize: size, fetchWindowIcons: false })).find((s) => s.id === id);
    if (!src || !src.thumbnail || src.thumbnail.isEmpty()) throw new Error(t('capture.still-failed'));
    return src.thumbnail.toPNG();
  }
  return { list, find, arm, take, isArmed, disarm, still, permission, fake };
}
