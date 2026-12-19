// Folio — which elements of a rendered slide an animation moves. Small and DOM-only on purpose: the live show
// (slides-present.js), the slides engine (slides-core.js) and the video export's own page all use it, and the last one
// must not load the whole Markdown engine.
import { FRAGMENTS } from './slides-motion.js';

/** ids of the objects (and 'body', the slide text) whose first animation is an entrance: their incremental items appear with them, not one per click */
export function enteringIds(anims = []) { const first = new Map(); for (const a of anims || []) if (!first.has(a.target)) first.set(a.target, a); return new Set([...first].filter(([, a]) => a.kind === 'entrance').map(([t]) => t)); }

/** the elements an animation moves on a rendered slide */
// items inside an object that enters by animation appear with it (enteringIds), not one per click
export const fragmentsIn = (sec, slide) => {
  const enters = enteringIds(slide?.animations);
  return [...sec.querySelectorAll('[data-fragment]')].filter(
    (el) =>
      !el.closest('.sl-master, .sl-zoom-view') &&
      !enters.has(el.closest('.sl-obj[data-id]')?.dataset.id) &&
      !(enters.has('body') && el.closest('.sl-body, .sl-phs')),
  );
};
/** the element that holds the slide text: the filled template placeholder when there is one (the outer .sl-body is then empty), else .sl-body */
const filled = (el) => !!el && (el.children.length > 0 || !!el.textContent.trim());
export function bodyOf(sec) {
  const own = (sel) => [...sec.querySelectorAll(sel)].filter((el) => !el.closest('.sl-master, .sl-zoom-view')); // never a nested slide's (a Zoom preview) or the master's
  const phs = own('.sl-phs .sl-ph-body');
  return phs.find(filled) || own('.sl-body')[0] || phs[0] || null;
}
export function targetsOf(sec, slide, a) {
  if (a.target === FRAGMENTS) return fragmentsIn(sec, slide);
  if (a.target === 'body') {
    const body = bodyOf(sec); if (!body) return [];
    if (a.by !== 'paragraph') return [body];
    return [...body.querySelectorAll(':scope > p, :scope > ul > li, :scope > ol > li, :scope > blockquote, :scope > h2, :scope > h3, :scope > pre, :scope > table, :scope > div')];
  }
  const n = (slide.objects || []).findIndex((o) => o.id === a.target);
  const el = n >= 0 ? sec.querySelector(`.sl-placed > [data-obj="${n}"]`) : null;
  if (!el) return [];
  if (a.by !== 'paragraph') return [el];
  const parts = [...el.querySelectorAll(':scope > p, :scope > ul > li, :scope > ol > li, :scope > .sl-obj-text > p, :scope > .sl-obj-text > ul > li, :scope > .sl-obj-text > ol > li')];
  return parts.length ? parts : [el];
}
