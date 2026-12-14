// Folio — format painter and animation painter for slide objects (#438). Pure helpers: what to copy from one object to
// others. The slide wires them to two Home buttons: arm with one object selected, then select the target(s).

/** Look-and-feel attributes a painted object takes. Geometry, identity, text, links and sources are never copied. */
export const FORMAT_KEYS = ['fill', 'color', 'radius', 'border', 'stroke', 'dash', 'shadow', 'opacity', 'flip', 'adjust', 'mask',
  'outline', 'glow', 'text-shadow', 'gradient', 'font', 'size', 'bold', 'italic', 'align', 'valign', 'line', 'columns', 'gap', 'fit', 'weight', 'head', 'tail', 'width'];

/** The patch that gives `to` the format of `from`: a key `from` lacks is cleared on `to`, so the result looks the same. */
export function formatPatch(from, keys = FORMAT_KEYS) {
  const patch = {};
  for (const k of keys) patch[k] = from?.[k] !== undefined && from[k] !== '' ? from[k] : null;
  return patch;
}

/** The animations of `id` in a slide's list, without their target (so they can be pasted on any object, on any slide). */
export const animationsOf = (list, id) => (list || []).filter((a) => a.target === id).map(({ target, ...rest }) => rest);

/** The slide's animation list after `ids` take `anims`: their own animations are replaced, everyone else's are kept in order. */
export function paintAnimations(list, ids, anims) {
  const hit = new Set(ids);
  const keep = (list || []).filter((a) => !hit.has(a.target));
  return keep.concat(ids.flatMap((id) => anims.map((a) => ({ ...a, target: id }))));
}
