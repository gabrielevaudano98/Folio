// Folio — "Compress picture" and artistic effects for slide pictures (#441). Compression saves a smaller COPY in the note's
// .asset/ folder and points the slide at it; the original file is never changed. Effects are the picture's non-destructive
// `adjust` attribute (CSS filters), so they export to PPTX through the same path as the sliders and can be reset.

/** Preset name → the `adjust` value it writes (keys are the ones adjustCss understands). */
export const ART_PRESETS = {
  none: null,
  noir: 'grayscale:1,contrast:1.3,brightness:0.95',
  sepia: 'sepia:0.9,contrast:1.05',
  vivid: 'saturate:1.6,contrast:1.15',
  faded: 'saturate:0.6,brightness:1.1,contrast:0.9',
  cool: 'hue-rotate:-15,saturate:1.1,brightness:1.05',
  dream: 'blur:1.5,brightness:1.1,saturate:1.2',
};

/** The size a w×h picture is reduced to so its longer side is at most `max` (never enlarged). */
export function fitSize(w, h, max = 1920) {
  const long = Math.max(w, h);
  if (!(long > 0) || long <= max) return [w, h];
  const k = max / long;
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}

/** Only still bitmaps are re-encoded: a GIF may be animated and an SVG is already vector, so a canvas copy would flatten them. Pictures that live on the web are never fetched from here. */
export const canCompress = (src) => { const s = String(src || ''); return (!/^[a-z][a-z0-9+.-]*:/i.test(s) || /^file:\/\//.test(s)) /* local pictures only (the loader reads relative paths and file:// addresses): no request to a deck-named server */ && /\.(png|jpe?g|webp|bmp)(\?.*)?$/i.test(s); };

/** The name a compressed copy is saved under. */
export const compressedName = (name, ext) => `${String(name || 'picture').replace(/\.\w+$/, '').replace(/-small$/, '')}-small.${ext}`;

const hasAlpha = (data) => { for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true; return false; };

/**
 * @returns {Promise<{path:string, before:number, after:number}|null>} the new picture's path relative to the note, or null when
 *          the copy would not be smaller (then nothing is saved)
 */
export async function compressImage(ctx, src, name = 'picture', { maxSide = 1920, quality = 0.82 } = {}) {
  if (!canCompress(src)) return null;
  const notePath = ctx.getPath?.(); const ws = ctx.workspace?.(); // the copy goes beside the note it came from, even if another note or folder is opened meanwhile
  const blob = await (await fetch(await ctx.dataUrl(src))).blob();
  if (blob.type === 'image/gif') return null; // createImageBitmap keeps only frame 1: an animated GIF would lose its animation
  const bmp = await createImageBitmap(blob);
  const [w, h] = fitSize(bmp.width, bmp.height, maxSide);
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0, w, h); bmp.close?.();
  const alpha = hasAlpha(g.getImageData(0, 0, w, h).data); // transparency needs PNG; anything else is far smaller as JPEG
  const type = alpha ? 'image/png' : 'image/jpeg';
  const out = await new Promise((res) => cv.toBlob(res, type, quality));
  if (!out || out.size >= blob.size) return null;
  const bytes = new Uint8Array(await out.arrayBuffer());
  const path = await ctx.saveAssetFor(notePath, compressedName(name, alpha ? 'png' : 'jpg'), bytes, ws);
  return { path, before: blob.size, after: out.size };
}
