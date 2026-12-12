// Folio — board frames to PowerPoint: one slide per frame of the walkthrough (boardSteps), each an image of that frame.
// The image is the board's own export drawing (hidden layers, collapsed containers and the Sketch look as exported), so the
// slide shows what the export shows; shapes are not rebuilt as PowerPoint objects (an image is the robust slice).
import PptxGenJS from 'pptxgenjs';

const SLIDE = { w: 13.333, h: 7.5 }; // inches, 16:9
const r3 = (n) => Math.round(n * 1000) / 1000;

/** where an image of `w`x`h` goes on a slide: as large as fits, centred (inches) */
export function fitOnSlide(w, h, slide = SLIDE) {
  const k = Math.min(slide.w / w, slide.h / h), iw = w * k, ih = h * k;
  return { x: r3((slide.w - iw) / 2), y: r3((slide.h - ih) / 2), w: r3(iw), h: r3(ih) };
}

/** a .pptx (bytes) from `steps` (boardSteps: id, label, x, y, w, h); `render(step)` gives that frame's PNG bytes */
export async function framesToPptx(steps, render, { title = '' } = {}) {
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: 'FOLIO', width: SLIDE.w, height: SLIDE.h });
  pptx.layout = 'FOLIO';
  if (title) pptx.title = title;
  for (const st of steps) {
    const png = await render(st);
    if (!png) continue;
    const slide = pptx.addSlide();
    slide.addImage({ data: 'image/png;base64,' + btoa(Array.from(png, (b) => String.fromCharCode(b)).join('')), ...fitOnSlide(st.w, st.h), altText: st.label });
    slide.addNotes(st.label);
  }
  return pptx.write({ outputType: 'uint8array' });
}
