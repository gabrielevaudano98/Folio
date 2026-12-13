// Folio — redacted export. A copy of a board model with chosen text masked, for sharing a diagram's shape without its
// content. Pure: the board file and the model passed in are never changed.
// `what` is a list of: 'labels' (shape labels, bodies and connector labels become "kind n" / "[redacted]"),
// sequence fragment labels, 'data' (data keys and tags of shapes and connectors, except a shape's layer), 'notes' (the notes under the board). Ids are kept: an
// export needs them to keep its connectors, so name them neutrally when they spell out the content.

import { layerOf, withoutHiddenLayers } from './board-layers.js';

export const REDACT = ['labels', 'data', 'notes'];

/** the model with the chosen parts masked (a deep enough copy; the input is untouched) */
export function redactModel(src, what = []) {
  const on = new Set(what);
  if (!on.size) return src;
  const model = withoutHiddenLayers(src); // hidden layers never reach a writer (CSV rows, draw.io cells), as in the preview
  const count = {};
  const nodes = model.nodes.map((n) => {
    const c = { ...n };
    if (on.has('labels')) {
      if (c.label) { count[c.shape] = (count[c.shape] || 0) + 1; c.label = `${c.shape} ${count[c.shape]}`; }
      c.body = [];
      if (c.data?.tooltip != null) { c.data = { ...c.data }; delete c.data.tooltip; } // the hover text and what %key% placeholders show are text too
    }
    if (on.has('data')) { const l = layerOf(c); c.data = l ? { layer: l } : {}; c.tags = []; } // the layer stays: a hidden layer must stay out of the export
    return c;
  });
  const edges = model.edges.map((e) => {
    const c = { ...e };
    if (on.has('labels') && c.label) c.label = '[redacted]';
    if (on.has('labels') && c.data && ('startLabel' in c.data || 'endLabel' in c.data || 'tooltip' in c.data)) { c.data = { ...c.data }; delete c.data.startLabel; delete c.data.endLabel; delete c.data.tooltip; }
    if (on.has('data')) { c.data = {}; c.tags = []; }
    return c;
  });
  return {
    ...model, nodes, edges,
    ...(on.has('labels') ? { title: '', description: '', directives: (model.directives || []).map((d) => ({ ...d, label: d.label ? '[redacted]' : d.label, src: undefined })) } : {}),
    ...(on.has('notes') ? { notes: [] } : {}),
  };
}
