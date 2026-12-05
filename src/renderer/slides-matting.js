// Folio — "Remove background" for a slide picture (#95). Asks before the first download (names, licences, sizes, addresses and
// SHA-256 of both parts), then sends the picture to the engine process as model input, draws the mask into a copy and saves it
// as a new picture in the note's .asset/ folder. The original file is never changed.
import { t as tr } from './i18n.js';
import { toInput, toMask, applyMask, inputSize, MAX_PIXELS, MAX_SIDE } from './matting-core.js';

const MB = (n) => `${Math.max(1, Math.round(n / 2 ** 20))} MB`;
// the saved picture keeps its own size; only the model's input is reduced

/** @returns {Promise<string|null>} the new picture's path relative to the note, or null when the person declined */
export async function removeBackground(ctx, src, name = 'picture') {
  const m = ctx.matting, notePath = ctx.getPath?.();
  const stale = () => ctx.getPath?.() !== notePath; // dataUrl and saveAsset work on the open note: stop if another one was opened meanwhile
  let st = await m.state();
  if (!st.ready) {
    const lines = st.parts.map((p) => `${p.name}: ${MB(p.bytes)}, ${p.license}\n${p.url}\nSHA-256 ${p.sha256}`).join('\n\n');
    const ok = await ctx.confirm?.({ title: tr('slides.matting-title', { size: MB(st.bytes) }), body: tr('slides.matting-body', { details: lines }), action: tr('slides.matting-download') });
    if (!ok) return null;
    ctx.toast(tr('slides.matting-downloading'));
    st = await m.install(true);
    if (!st.ready) throw new Error(tr('slides.matting-not-ready'));
  }
  if (stale()) return null;
  const blob = await (await fetch(await ctx.dataUrl(src))).blob();
  const bmp = await createImageBitmap(blob);
  if (bmp.width * bmp.height > MAX_PIXELS || Math.max(bmp.width, bmp.height) > MAX_SIDE) { bmp.close?.(); throw new Error(tr('slides.matting-too-big')); } // before any canvas is made
  const w = bmp.width, h = bmp.height;
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0, w, h); bmp.close?.();
  const img = g.getImageData(0, 0, w, h);
  const [mw, mh] = inputSize(w, h); let small = img;
  if (mw !== w || mh !== h) { const sc = document.createElement('canvas'); sc.width = mw; sc.height = mh; const sg = sc.getContext('2d', { willReadFrequently: true }); sg.drawImage(cv, 0, 0, mw, mh); small = sg.getImageData(0, 0, mw, mh); }
  const out = await m.run(toInput(small.data, mw, mh));
  if (stale()) return null;
  applyMask(img.data, w, h, toMask(out));
  g.putImageData(img, 0, 0);
  const png = await new Promise((res) => cv.toBlob(res, 'image/png'));
  if (!png) throw new Error(tr('slides.matting-failed'));
  const bytes = new Uint8Array(await png.arrayBuffer());
  if (stale()) return null;
  return ctx.saveAsset(`${name.replace(/\.\w+$/, '')}-nobg.png`, bytes);
}
