// Folio — WCAG colour contrast, shared by the slide and board accessibility checks.

const NAMED = { white: '#ffffff', black: '#000000' };
/** a plain colour (#rgb, #rrggbb, white, black) as [r, g, b] in 0..1, or null for anything else */
export function rgb(c) {
  c = NAMED[String(c).toLowerCase()] || c;
  const m = String(c || '').match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i); if (!m) return null;
  const h = m[1].length === 3 ? m[1].split('').map((x) => x + x).join('') : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
}
const lum = ([r, g, b]) => { const f = (v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
/** colour `a` drawn at opacity `o` (0..1) over colour `b`, as #rrggbb; null when either is not a plain colour */
export function over(a, b, o) {
  const x = rgb(a), y = rgb(b); if (!x || !y) return null;
  const k = Math.min(1, Math.max(0, Number.isFinite(o) ? o : 1));
  return '#' + x.map((v, i) => Math.round((v * k + y[i] * (1 - k)) * 255).toString(16).padStart(2, '0')).join('');
}
/** WCAG contrast ratio of two colours, or null when either is not a plain colour */
export function contrast(a, b) { const x = rgb(a), y = rgb(b); if (!x || !y) return null; const [l1, l2] = [lum(x), lum(y)].sort((p, q) => q - p); return (l1 + 0.05) / (l2 + 0.05); }
