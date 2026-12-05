// Folio — Slides → Export → Video (MP4, WebM). The main process only starts a hidden window, hands it the deck, takes a
// snapshot of that window when asked and writes the finished file. Drawing the frames and encoding them happen in the
// window's own process (src/renderer/video-render.js), so the app and this process stay responsive.
// The window loads one local page, has a minimal preload (video-preload.cjs), no network and a session of its own.
// IPC is accepted only from that page's main frame, on the `video:*` channels, and only while an export runs.

const IDLE_MS = 120000; // no snapshot, progress or answer for this long: the window is stuck

export function createVideoExport({ BrowserWindow, ipcMain, preloadPath, htmlPath }) {
  let cur = null; // { win, payload, resolve, reject, timer, onProgress }

  const mine = (e) => !!cur && !cur.win.isDestroyed() && e.sender === cur.win.webContents && e.senderFrame === cur.win.webContents.mainFrame;
  const reply = (fn) => async (e, ...a) => { if (!mine(e)) return { ok: false, error: 'Not allowed from here.' }; try { touch(); return { ok: true, value: await fn(...a) }; } catch (err) { return { ok: false, error: String(err?.message || err) }; } };
  const touch = () => { if (!cur) return; clearTimeout(cur.timer); cur.timer = setTimeout(() => finish(new Error('The video window stopped answering. Nothing was saved.')), IDLE_MS); };

  function finish(err, value) {
    const c = cur; if (!c) return; cur = null; clearTimeout(c.timer);
    try { if (!c.win.isDestroyed()) c.win.destroy(); } catch {}
    if (err) c.reject(err); else c.resolve(value);
  }

  ipcMain.handle('video:job', reply(() => cur.payload));
  ipcMain.handle('video:capture', reply(async () => {
    const { width, height } = cur.payload.size;
    let img = await cur.win.webContents.capturePage({ x: 0, y: 0, width, height });
    const s = img.getSize();
    if (s.width !== width || s.height !== height) img = img.resize({ width, height, quality: 'good' }); // a high-density screen captures more pixels than asked
    return { width, height, data: new Uint8Array(img.toBitmap()) };
  }));
  ipcMain.handle('video:done', reply((bytes) => { if (!(bytes instanceof Uint8Array) || !bytes.length) throw new Error('The video came out empty.'); setImmediate(() => finish(null, bytes)); return true; }));
  ipcMain.handle('video:fail', reply((message) => { setImmediate(() => finish(new Error(String(message || 'The video could not be made.')))); return true; }));
  ipcMain.on('video:progress', (e, n, total) => { if (mine(e)) { touch(); cur.onProgress?.(Math.max(0, +n || 0), Math.max(1, +total || 1)); } });

  return {
    busy: () => !!cur,
    /** draws and encodes; resolves with the file's bytes. payload: { html, width, height, size: {width,height}, fps, format, bitrate, slides, narration } */
    run(payload, { onProgress } = {}) {
      if (cur) return Promise.reject(new Error('A video is already being made. Wait for it, or cancel it.'));
      return new Promise((resolve, reject) => {
        const { width, height } = payload.size;
        const win = new BrowserWindow({
          show: false, width, height, useContentSize: true,
          webPreferences: { preload: preloadPath, contextIsolation: true, sandbox: true, nodeIntegration: false, offscreen: true, backgroundThrottling: false, spellcheck: false, partition: 'folio-video' },
        });
        cur = { win, payload, resolve, reject, timer: null, onProgress };
        touch();
        const wc = win.webContents;
        wc.session.setPermissionRequestHandler((_w, _p, cb) => cb(false));
        wc.setWindowOpenHandler(() => ({ action: 'deny' }));
        wc.on('will-navigate', (e) => e.preventDefault());
        wc.on('will-redirect', (e) => e.preventDefault());
        wc.on('render-process-gone', (_e, d) => finish(new Error(`The video window closed unexpectedly (${d.reason}). Nothing was saved.`)));
        win.loadFile(htmlPath).then(() => win.setContentSize(width, height), (e) => finish(e));
      });
    },
    cancel() { finish(Object.assign(new Error('Video export canceled.'), { code: 'CANCELED' })); },
  };
}
