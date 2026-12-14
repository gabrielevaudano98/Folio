// Electron helper for test/slides-render.test.mjs: opens each .pptx in a hidden window with the reference renderer (@aiden0z/pptx-renderer, Apache-2.0, dev only)
// and prints one JSON line per deck: how many slides it drew and the words each slide shows.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs'); const path = require('node:path'); const { pathToFileURL } = require('node:url');
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1280, height: 800, webPreferences: { sandbox: true } });
  await win.loadFile(path.join(__dirname, 'render.html'));
  const lib = pathToFileURL(path.join(__dirname, '..', '..', 'node_modules', '@aiden0z', 'pptx-renderer', 'dist', 'aiden0z-pptx-renderer.browser.es.js')).href;
  for (const f of process.argv.slice(process.argv.indexOf('--') + 1)) {
    const b64 = fs.readFileSync(f).toString('base64');
    const out = await win.webContents.executeJavaScript(`(async () => {
      try {
        const { PptxViewer, RECOMMENDED_ZIP_LIMITS } = await import(${JSON.stringify(lib)});
        const bin = Uint8Array.from(atob(${JSON.stringify(b64)}), (c) => c.charCodeAt(0));
        const box = document.createElement('div'); box.style.cssText = 'width:1200px'; document.body.replaceChildren(box);
        const v = await PptxViewer.open(bin.buffer, box, { zipLimits: RECOMMENDED_ZIP_LIMITS });
        await new Promise((r) => setTimeout(r, 800));
        const slides = [...box.querySelectorAll('[data-slide-index],[data-slide]')];
        return { ok: true, count: v.slideCount ?? slides.length, texts: slides.map((s) => s.textContent.replace(/\\s+/g, ' ').trim()), whole: box.innerText.replace(/\\s+/g, ' ').trim(), shapes: box.querySelectorAll('svg,img,canvas,table').length, canvases: box.querySelectorAll('canvas').length + box.querySelectorAll('[_echarts_instance_]').length };
      } catch (e) { return { ok: false, error: String(e && e.stack || e) }; }
    })()`);
    console.log('render ' + JSON.stringify({ file: path.basename(f), ...out }));
  }
  app.quit();
});
