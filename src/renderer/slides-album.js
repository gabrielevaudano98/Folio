// Folio — Insert → Photo album and Action buttons (#440). Both write ordinary deck text, nothing new in the file format:
//   an album is one slide per picture (or a grid of 2 or 4), each picture a placed image with its file name as the alt text and a caption;
//   an action button is a `::: shape` with a `link=` (next, prev, first, last, back, end), which Folio already follows when presenting
//   and exports as a PowerPoint hyperlink.
export const BUTTONS = [
  { kind: 'back', link: 'prev', glyph: '◀', key: 'slides.btn-back' },
  { kind: 'forward', link: 'next', glyph: '▶', key: 'slides.btn-forward' },
  { kind: 'first', link: 'first', glyph: '⏮', key: 'slides.btn-first' },
  { kind: 'last', link: 'last', glyph: '⏭', key: 'slides.btn-last' },
  { kind: 'return', link: 'back', glyph: '↩', key: 'slides.btn-return' },
  { kind: 'end', link: 'end', glyph: '■', key: 'slides.btn-end' },
];

/** the text of a placed action button */
export function buttonBlock({ kind, id, x, y, w = 120, h = 64 }) {
  const b = BUTTONS.find((k) => k.kind === kind); if (!b) return '';
  return `::: shape #${id} type=rounded x=${x} y=${y} w=${w} h=${h} link=${b.link} fill=#e8e8e8 color=#121212 size=28 align=center valign=middle\n${b.glyph}\n:::`;
}

const nameOf = (src) => String(src).split('/').pop().replace(/^[a-z0-9]+-/, '').replace(/\.\w+$/, '').replace(/[[\]]/g, '');
/** the slides of a photo album: sources → slide chunks. perSlide is 1, 2 or 4 */
export function albumSlides(srcs, { perSlide = 1, W = 1280, H = 720, title = '' } = {}) {
  const n = [1, 2, 4].includes(perSlide) ? perSlide : 1; const out = [];
  const cols = n === 1 ? 1 : 2, rows = n === 4 ? 2 : 1, top = 150, pad = 48, gap = 24, cap = 40;
  const cw = Math.floor((W - 2 * pad - gap * (cols - 1)) / cols), ch = Math.floor((H - top - pad - gap * (rows - 1)) / rows);
  for (let i = 0; i < srcs.length; i += n) {
    const group = srcs.slice(i, i + n); const parts = [`# ${title || nameOf(group[0])}`];
    group.forEach((src, k) => {
      const x = pad + (k % cols) * (cw + gap), y = top + Math.floor(k / cols) * (ch + gap);
      parts.push(`![${/^bg(?:\s|$)/i.test(nameOf(src)) ? 'Picture ' + nameOf(src) : nameOf(src)}](${src}){x=${x} y=${y} w=${cw} h=${ch - cap} fit=contain}`);
      if (n > 1 || title) parts.push(`::: box x=${x} y=${y + ch - cap} w=${cw} h=${cap} size=20 align=center\n${nameOf(src)}\n:::`);
    });
    out.push(`\n${parts.join('\n\n')}\n`);
  }
  return out;
}
