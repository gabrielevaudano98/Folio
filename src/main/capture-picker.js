// Folio — the capture picker, owned by the main process (Insert → Screen recording, Screenshot in slides).
// The app page never sees the list of screens and windows and cannot take a picture of one. It can only ask main to "open the
// picker for a screenshot / a recording". Main opens a small window that is modal to the app window, with its own preload, loading one
// local page (strict CSP, no navigation, no new windows). Main fetches the sources and their thumbnails (capture.js) and sends them to
// that window only. The choice is recorded here, in main; the app page gets the result (a saved picture, or a one-shot recording grant).
// IPC: `cappick:*` channels, accepted only from the picker's own page (its main frame), never from the app page.
import { t } from '../renderer/i18n.js';

/** the strings the picker page shows, translated here so the page does not load the whole catalogue */
export const PICKER_STRINGS = ['capture.title-record', 'capture.title-shot', 'capture.choose', 'capture.hide-folio', 'capture.microphone', 'capture.refresh',
  'capture.screens', 'capture.windows', 'capture.untitled', 'capture.none', 'capture.mac-permission', 'capture.record', 'capture.take', 'app.cancel'];

/** @param {{ BrowserWindow: any, ipcMain: any, nativeTheme: any, getWin: () => any, capture: any, settings: any, preloadPath: string, htmlPath: string, platform?: string }} d */
export function createPicker({ BrowserWindow, ipcMain, nativeTheme, getWin, capture, settings, preloadPath, htmlPath, platform = process.platform }) {
  let w = null, session = null; // session: { mode, resolve, done }
  const theme = () => ({ dark: nativeTheme.shouldUseDarkColors, language: settings.language || 'en', mode: session?.mode || 'shot', strings: Object.fromEntries(PICKER_STRINGS.map((k) => [k, t(k)])) });

  /** open the picker for 'shot' or 'record'; resolves { id, name, mic } for what the person chose, or null (cancelled, closed, no app window) */
  function open({ mode }) {
    if (mode !== 'shot' && mode !== 'record') return Promise.reject(new Error('Unknown capture mode.'));
    const app = getWin();
    if (!app || app.isDestroyed?.()) return Promise.resolve(null);
    if (w && !w.isDestroyed()) { w.focus(); return Promise.resolve(null); } // one picker at a time
    return new Promise((resolve) => {
      session = { mode, resolve, done: false, off: null };
      const mine = session;
      w = new BrowserWindow({
        parent: app, modal: true, width: 920, height: 680, minWidth: 560, minHeight: 420, show: false, title: t(mode === 'record' ? 'capture.title-record' : 'capture.title-shot'),
        minimizable: false, maximizable: false, fullscreenable: false, autoHideMenuBar: true,
        backgroundColor: nativeTheme.shouldUseDarkColors ? '#1c1d21' : '#f4f4f6',
        webPreferences: { preload: preloadPath, contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, webSecurity: true },
      });
      const win = w;
      win.setMenuBarVisibility?.(false);
      win.loadFile(htmlPath);
      // the page never leaves its file and opens nothing
      win.webContents.on('will-navigate', (e) => e.preventDefault());
      win.webContents.on('will-redirect', (e) => e.preventDefault());
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      win.webContents.on('render-process-gone', () => finish(mine, null));
      win.once('ready-to-show', () => { if (!win.isDestroyed()) win.show(); });
      win.on('closed', () => { if (w === win) w = null; finish(mine, null); });
      const onApp = () => finish(mine, null);
      app.once?.('closed', onApp); mine.off = () => app.removeListener?.('closed', onApp); // removed again when the picker is done: no listener is left on the app window
    });
  }
  function finish(s, value) {
    if (!s || s.done) return;
    s.done = true; try { s.off?.(); } catch { /* the app window is gone */ }
    if (session === s) session = null;
    const win = w; w = null;
    if (win && !win.isDestroyed()) { try { win.destroy(); } catch { /* already gone */ } }
    s.resolve(value);
  }

  /* ---------- IPC from the picker's page only ---------- */
  const mine = (e) => !!w && !w.isDestroyed() && !!session && !session.done && e.sender === w.webContents && e.senderFrame === w.webContents.mainFrame;
  const handle = (name, fn) => ipcMain.handle(`cappick:${name}`, async (e, ...a) => {
    if (!mine(e)) return { ok: false, error: 'Not allowed from here.' };
    try { return { ok: true, value: await fn(...a) }; } catch (er) { return { ok: false, error: er.message }; }
  });
  handle('init', () => theme());
  handle('list', (hideOwn) => capture.list({ hideOwn: !!hideOwn, exclude: [w && !w.isDestroyed() ? w.getMediaSourceId?.() : null] })); // the picker never lists itself, also when refreshed
  handle('choose', (o) => {
    const id = o && typeof o.id === 'string' ? o.id : '';
    const src = capture.find(id); // only a source that this picker was shown a moment ago
    if (!src) throw new Error(t('capture.pick-again'));
    const s = session;
    setTimeout(() => finish(s, { id: src.id, name: src.name, mic: s.mode === 'record' && !!o.mic }), 0);
    return true;
  });
  handle('cancel', () => { const s = session; setTimeout(() => finish(s, null), 0); return true; });
  nativeTheme.on?.('updated', () => { if (w && !w.isDestroyed() && session) w.webContents.send('cappick:theme', theme()); });

  return {
    open,
    /** the picker window's web contents while it is open (tests only: the dev test runner drives the page like a person would) */
    contents: () => (w && !w.isDestroyed() ? w.webContents : null),
    isOpen: () => !!w && !w.isDestroyed(),
    platform,
  };
}
