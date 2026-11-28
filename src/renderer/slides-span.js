// Folio — styled words inside slide text, and WordArt-style text effects (#93).
// A span is the page syntax `[text]{color=red bg=yellow}` with more keys a slide needs:
//   [Big]{size=72 color=blue}  [Bold claim]{outline=#111,2 glow=yellow,10 text-shadow=soft gradient=red,blue,90}
// The same effect keys work on a whole box or shape label: `::: box … outline=#111,2 gradient=red,purple columns=2 gap=32`.
// Colours are the author palette (gray, brown, orange, yellow, green, blue, purple, pink, red → --content-* tokens) or #hex.
// A bracket with an unknown key or a bad value is not a span: it stays ordinary text, so nothing is ever lost.

export const PALETTE = ['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'];
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const num = (v, lo, hi) => { if (!/^\d+(\.\d+)?$/.test(String(v))) return null; const n = parseFloat(v); return n >= lo && n <= hi ? n : null; };
export const SHADOWS = { soft: '0 2px 6px rgba(0,0,0,.28)', medium: '0 4px 12px rgba(0,0,0,.38)', hard: '3px 3px 0 rgba(0,0,0,.85)' };

/** a colour value → CSS (palette names are tokens), or null */
export function colorCss(v, bg = false) {
  const s = String(v ?? '').trim();
  if (PALETTE.includes(s)) return `var(--content-${s}${bg ? '-bg' : ''})`;
  return HEX.test(s) ? s : null;
}
const colorAnd = (v, lo, hi) => { const [c, n, ...rest] = String(v).split(','); if (rest.length || !colorCss(c)) return null; if (n == null) return { color: colorCss(c) }; const w = num(n, lo, hi); return w == null ? null : { color: colorCss(c), n: w }; };
/** gradient=a,b[,c…][,angle] → { stops, angle } */
export function parseGradient(v) {
  const parts = String(v ?? '').split(',').map((x) => x.trim()); if (parts.some((x) => !x)) return null; // red,,blue is a typo, not a gradient
  const angle = parts.length > 2 && /^-?\d+(\.\d+)?$/.test(parts.at(-1)) ? parseFloat(parts.pop()) : 90;
  const stops = parts.map((c) => colorCss(c));
  return stops.length >= 2 && stops.length <= 6 && stops.every(Boolean) ? { stops, angle } : null;
}

/* each key: is the value valid? */
const KEYS = {
  color: (v) => !!colorCss(v), bg: (v) => !!colorCss(v), size: (v) => num(v, 4, 400) != null,
  outline: (v) => !!colorAnd(v, 0.5, 20), glow: (v) => !!colorAnd(v, 1, 60), 'text-shadow': (v) => Object.hasOwn(SHADOWS, v), gradient: (v) => !!parseGradient(v),
};
export const SPAN_KEYS = Object.keys(KEYS);
export const EFFECT_KEYS = ['outline', 'glow', 'text-shadow', 'gradient'];

/** `color=red size=48 …` → an attribute object, or null when any key is unknown or any value is bad */
export function parseSpanAttrs(s) {
  const a = {}; const str = String(s ?? '').trim(); if (!str) return null;
  for (const part of str.split(/\s+/)) {
    const m = /^([a-z-]+)=(\S+)$/.exec(part); if (!m || !KEYS[m[1]] || m[1] in a || !KEYS[m[1]](m[2])) return null;
    a[m[1]] = m[2];
  }
  return a;
}
/** an attribute object → `color=red size=48` in the order the keys were given */
export const spanAttrsText = (a) => Object.entries(a || {}).filter(([k, v]) => KEYS[k] && v != null && v !== '').map(([k, v]) => `${k}=${v}`).join(' ');

/** the text effects (outline, glow, shadow, gradient) of a span or a box as CSS: { css: [...], grad: css-gradient|null } */
export function effectCss(a = {}) {
  const css = []; const shadows = [];
  const ol = a.outline && colorAnd(a.outline, 0.5, 20);
  if (ol) css.push(`-webkit-text-stroke:${ol.n ?? 2}px ${ol.color}`, 'paint-order:stroke fill');
  const gl = a.glow && colorAnd(a.glow, 1, 60);
  if (gl) { const r = gl.n ?? 10; shadows.push(`0 0 ${r}px ${gl.color}`, `0 0 ${r * 2}px ${gl.color}`); }
  if (Object.hasOwn(SHADOWS, a['text-shadow'] ?? '')) shadows.push(SHADOWS[a['text-shadow']]);
  if (shadows.length) css.push(`text-shadow:${shadows.join(', ')}`);
  const g = a.gradient && parseGradient(a.gradient);
  return { css, grad: g ? `linear-gradient(${g.angle}deg, ${g.stops.join(', ')})` : null };
}
/** a span's whole style: colour, highlight, size and effects */
export function spanCss(a = {}) {
  const css = [];
  // an explicit colour also resets the fill, so a word keeps its colour inside a box with a gradient fill
  if (colorCss(a.color)) css.push(`color:${colorCss(a.color)}`, '-webkit-text-fill-color:currentColor');
  if (colorCss(a.bg, true)) css.push(`background-color:${colorCss(a.bg, true)}`, 'border-radius:.12em', 'padding:0 .08em');
  if (num(a.size, 4, 400) != null) css.push(`font-size:${num(a.size, 4, 400)}px`);
  const fx = effectCss(a); css.push(...fx.css);
  if (fx.grad) css.push(`background-image:${fx.grad}`, '-webkit-background-clip:text', 'background-clip:text', 'color:transparent', '-webkit-text-fill-color:transparent');
  return css;
}
/** columns=N gap=px on a box → CSS for its column wrapper, or null */
export function columnsCss(a = {}) {
  const n = num(a.columns, 2, 6); if (n == null || n % 1) return null;
  const gap = num(a.gap, 0, 400);
  return `column-count:${n};column-gap:${gap ?? 32}px`;
}

/* ---------- markdown-it: the inline rule ---------- */
const SPAN = /^\[((?:\\.|[^[\]\\\n])+)\]\{([^{}\n]+)\}/;
/** the markdown-it plugin: `[text]{…}` → <span class="sl-span" style="…"> around the inline text */
export function spanPlugin(md) {
  md.inline.ruler.before('link', 'folio_span', (state, silent) => {
    if (state.src.charCodeAt(state.pos) !== 0x5b) return false;
    const m = SPAN.exec(state.src.slice(state.pos)); if (!m) return false;
    const a = parseSpanAttrs(m[2]); if (!a) return false;
    if (!silent) {
      const open = state.push('folio_span_open', 'span', 1);
      open.attrSet('class', 'sl-span'); open.attrSet('style', spanCss(a).join(';'));
      if (a.color && PALETTE.includes(a.color)) open.attrSet('data-color', a.color);
      if (a.bg && PALETTE.includes(a.bg)) open.attrSet('data-bg', a.bg);
      const max = state.posMax; state.pos += 1; state.posMax = state.pos + m[1].length;
      state.md.inline.tokenize(state); state.posMax = max;
      state.push('folio_span_close', 'span', -1);
      state.pos += 1 + 1 + m[2].length + 1; // "]{…}"
    } else state.pos += m[0].length;
    return true;
  });
}
/** does a body hold styled spans? */
export const hasSpans = (body) => { for (const m of String(body).matchAll(/\[((?:\\.|[^[\]\\\n])+)\]\{([^{}\n]+)\}/g)) if (parseSpanAttrs(m[2])) return true; return false; };
