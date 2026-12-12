// Folio — redacted export. A copy of a board model with chosen text masked, for sharing a diagram's shape without its
// content. Pure: the board file and the model passed in are never changed.
// `what` is a list of: 'labels' (shape labels, bodies and connector labels become "kind n" / "[redacted]"),
// 'data' (data keys and tags of shapes and connectors), 'notes' (the notes under the board). Ids are kept: an
// export needs them to keep its connectors, so name them neutrally when they spell out the content.

export const REDACT = ['labels', 'data', 'notes'];

/** the model with the chosen parts masked (a deep enough copy; the input is untouched) */
export function redactModel(model, what = []) {
  const on = new Set(what);
  if (!on.size) return model;
  const count = {};
  const nodes = model.nodes.map((n) => {
    const c = { ...n };
    if (on.has('labels')) {
      if (c.label) { count[c.shape] = (count[c.shape] || 0) + 1; c.label = `${c.shape} ${count[c.shape]}`; }
      c.body = [];
    }
    if (on.has('data')) { c.data = {}; c.tags = []; }
    return c;
  });
  const edges = model.edges.map((e) => {
    const c = { ...e };
    if (on.has('labels') && c.label) c.label = '[redacted]';
    if (on.has('data')) { c.data = {}; c.tags = []; }
    return c;
  });
  return {
    ...model, nodes, edges,
    ...(on.has('labels') ? { title: '', description: '' } : {}),
    ...(on.has('notes') ? { notes: [] } : {}),
  };
}
