// Folio — Slides → Export → Video (MP4, WebM). The main process only starts a hidden window, hands it the deck, takes a
// snapshot of that window when asked and writes the finished file. Drawing the frames and encoding them happen in the
// window's own process (src/renderer/video-render.js), so the app and this process stay responsive.
// The window loads one local page, has a minimal preload (video-preload.cjs), no network and a session of its own.
// IPC is accepted only from that page's main frame, on the `video:*` channels, and only while an export runs.
// The page streams the file to a hidden temporary file next to the target (positioned chunks, bounded in size); the
// caller renames it onto the target when the export succeeds. A canceled, failed or crashed export deletes it.
import fs from 'node:fs/promises';
import path from 'node:path';

const IDLE_MS = 120000; // no snapshot, progress or answer for this long: the window is stuck
const MAX_CHUNK = 64 * 1024 * 1024; // one positioned write; the page sends about 8 MiB at a time
const MAX_FILE = 2 ** 40;

/** A snapshot of the render window as BGRA bytes of exactly width × height. capturePage can answer with an empty image when
 *  the window has not produced a frame yet (an offscreen window under load): that is retried a few times, not encoded as
 *  a black or short frame, and a snapshot that stays empty is a plain error the person can read. */
export async function captureStage(wc, width, height, { tries = 8, wait = 100, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let failure = null;
  for (let n = 0; n < tries; n++) {
    let img;
    // Electron 45.6.1 and later: the first snapshot of an offscreen window can reject with "UnknownVizError" while its surface is not live yet; a wait and a repaint fix it
    try { img = await wc.capturePage({ x: 0, y: 0, width, height }); failure = null; } catch (e) { failure = e; }
    const s = img ? img.getSize() : { width: 0, height: 0 };
    if (img && !img.isEmpty() && s.width >= width && s.height >= height) { // never smaller: a short snapshot is retried, not stretched
      if (s.width !== width || s.height !== height) img = img.resize({ width, height, quality: 'good' }); // a high-density screen captures more pixels than asked
      const bytes = img.toBitmap();
      if (bytes.length === width * height * 4) return { width, height, data: new Uint8Array(bytes) };
    }
    if (n < tries - 1) { await sleep(wait * (n + 1)); try { wc.invalidate?.(); } catch { /* the window is gone: the next try says so */ } }
  }
  if (failure) throw failure;
  throw new Error('The video window gave no picture of the slide. Nothing was saved. Try again.');
}

export function createVideoExport({ BrowserWindow, ipcMain, preloadPath, htmlPath }) {
  let cur = null; // { win, payload, resolve, reject, timer, onProgress, fh, tmp, size }
  let opening = null; // { canceled } while run() opens its temporary file, so a Cancel then is not lost

  const mine = (e) => !!cur && !cur.win.isDestroyed() && e.sender === cur.win.webContents && e.senderFrame === cur.win.webContents.mainFrame;
  const reply = (fn) => async (e, ...a) => { if (!mine(e)) return { ok: false, error: 'Not allowed from here.' }; try { touch(); return { ok: true, value: await fn(...a) }; } catch (err) { return { ok: false, error: String(err?.message || err) }; } };
  const touch = () => { if (!cur) return; clearTimeout(cur.timer); cur.timer = setTimeout(() => finish(new Error('The video window stopped answering. Nothing was saved.')), IDLE_MS); };

  async function finish(err, value) {
    const c = cur; if (!c) return; cur = null; clearTimeout(c.timer);
    try { if (!c.win.isDestroyed()) c.win.destroy(); } catch { /* already gone */ }
    let io = null; // a disk error while flushing or closing means the file may be incomplete: never publish it
    try { await c.fh.sync(); } catch (e) { io ||= e; }
    try { await c.fh.close(); } catch (e) { io ||= e; }
    if (!err && io) err = new Error(`The video could not be written to disk (${io.code || io.message}). Nothing was saved.`);
    if (err || !c.size) { await fs.rm(c.tmp, { force: true }).catch(() => {}); c.reject(err || new Error('The video came out empty.')); } else c.resolve(c.tmp);
  }

  ipcMain.handle('video:job', reply(() => cur.payload));
  ipcMain.handle('video:capture', reply(() => captureStage(cur.win.webContents, cur.payload.size.width, cur.payload.size.height)));
  ipcMain.handle('video:write', reply(async (position, data) => {
    if (!(data instanceof Uint8Array) || !data.length || data.length > MAX_CHUNK) throw new Error('The video window sent a piece of the file that is not allowed.');
    if (!Number.isSafeInteger(position) || position < 0 || position + data.length > MAX_FILE) throw new Error('The video window wrote outside the file.');
    const { bytesWritten } = await cur.fh.write(data, 0, data.length, position);
    if (bytesWritten !== data.length) throw new Error('The video could not be written to disk.');
    cur.size = Math.max(cur.size, position + data.length); return true;
  }));
  ipcMain.handle('video:done', reply(() => { setImmediate(() => finish(null)); return true; }));
  ipcMain.handle('video:fail', reply((message) => { setImmediate(() => finish(new Error(String(message || 'The video could not be made.')))); return true; }));
  ipcMain.on('video:progress', (e, n, total) => { if (mine(e)) { touch(); try { cur.onProgress?.(Math.max(0, +n || 0), Math.max(1, +total || 1)); } catch { /* the listener's window went away; the caller cancels */ } } });

  return {
    busy: () => !!cur || !!opening,
    /** draws and encodes into a hidden temporary file next to `target`; resolves with that file's path (the caller moves it into place).
     *  payload: { html, width, height, size: {width,height}, fps, format, bitrate, slides, narration } */
    async run(payload, { onProgress, target } = {}) {
      if (cur || opening) throw new Error('A video is already being made. Wait for it, or cancel it.');
      const me = opening = { canceled: false };
      let fh, tmp;
      for (let n = 0; ; n++) { // exclusive: never into a file that is already there
        tmp = path.join(path.dirname(target), `.${path.basename(target)}${n ? `.${n}` : ''}.folio-part`);
        try { fh = await fs.open(tmp, 'wx'); break; } catch (e) { if (e.code !== 'EEXIST' || n > 99) { opening = null; throw e; } }
      }
      opening = null;
      if (me.canceled) { await fh.close().catch(() => {}); await fs.rm(tmp, { force: true }).catch(() => {}); throw Object.assign(new Error('Video export canceled.'), { code: 'CANCELED' }); }
      if (cur) { await fh.close().catch(() => {}); await fs.rm(tmp, { force: true }).catch(() => {}); throw new Error('A video is already being made. Wait for it, or cancel it.'); }
      return new Promise((resolve, reject) => {
        const { width, height } = payload.size;
        const win = new BrowserWindow({
          show: false, width, height, useContentSize: true,
          webPreferences: { preload: preloadPath, contextIsolation: true, sandbox: true, nodeIntegration: false, offscreen: true, backgroundThrottling: false, spellcheck: false, partition: 'folio-video' },
        });
        cur = { win, payload, resolve, reject, timer: null, onProgress, fh, tmp, size: 0 };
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
    cancel() { if (opening) opening.canceled = true; finish(Object.assign(new Error('Video export canceled.'), { code: 'CANCELED' })); },
  };
}
