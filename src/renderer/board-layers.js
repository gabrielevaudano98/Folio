// Folio — board layers. A shape is on the layer named by its `layer` data key; the view's `layer name hidden locked` lines
// (model.layers) say what a layer does: a hidden layer is not drawn or exported, a locked one cannot be moved, resized or
// removed (like `locked` on a shape). No other syntax: membership is plain data, so every tool that reads data sees it.
import { reanchor } from './board-sequence.js';

export const LAYER_NAME = /^(?!__proto__$)[\w-]+$/;

/** the state of a layer by name, own keys only (a shape on no layer, or one named like an object key, has none) */
export const layerState = (model, name) => (name && model?.layers && Object.hasOwn(model.layers, name) ? model.layers[name] : null);

/** the layer a shape is on, or null */
export const layerOf = (n) => { const v = n?.data?.layer; return typeof v === 'string' && v ? v : null; };

/** every layer of a board: those with a view line, then those only shapes name, in first-seen order */
export const layerNames = (model) => [...new Set([...Object.keys(model.layers || {}), ...(model.nodes || []).map(layerOf).filter(Boolean)])];

/** a shape is locked by its own `locked` or by its layer */
export const isLocked = (model, n) => !!(n?.locked || layerState(model, layerOf(n))?.locked);

/** the model without the shapes of hidden layers (and what is inside them, and their connectors); the same model when none is hidden */
export function withoutHiddenLayers(model) {
  const off = (n) => !!layerState(model, layerOf(n))?.hidden;
  if (!model.nodes.some(off)) return model;
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  const gone = (n) => { for (let p = n, k = 0; p && k < 64; p = byId.get(p.parent), k++) if (off(p)) return true; return false; };
  const keep = new Set(model.nodes.filter((n) => !gone(n)).map((n) => n.id));
  const edges = model.edges.filter((e) => keep.has(e.from) && keep.has(e.to));
  return { ...model, nodes: model.nodes.filter((n) => keep.has(n.id)), edges, directives: reanchor((model.directives || []).filter((d) => !d.id || keep.has(d.id)), model.edges, edges) };
}
