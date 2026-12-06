// Folio — the board's legend, derived and never stored: one entry per look the board uses (a shape kind with its fill,
// stroke and line; a connector with its line, ends and stroke), named by what its members share: a tag they all carry
// (a rule by tag usually gives the look), else the connector label they all have, else the kind or the arrow.
import { CONTAINERS } from './board-core.js';
import { effectiveStyle } from './board-render.js';

const lineOf = (s) => (s.line === 'dotted' ? 'dotted' : s.line === 'dashed' || s.dashed ? 'dashed' : 'solid');
/** the one tag every element of a group carries (the first in the first element's order), or null */
function sharedTag(list) {
  for (const t of list[0].tags || []) if (list.every((x) => (x.tags || []).includes(t))) return t;
  return null;
}
function groups(items, keyOf) {
  const out = new Map();
  for (const el of items) { const k = keyOf(el); (out.get(k) || out.set(k, []).get(k)).push(el); }
  return [...out.values()];
}
/**
 * { shapes: [{ label, shape, fill, stroke, line, count, ids }], connectors: [{ label, op, stroke, line, start, end,
 * count }] }. Text and containers are left out. A board with fewer than two looks has no legend (both lists empty).
 */
export function boardLegend(model) {
  const nodes = model.nodes.filter((n) => n.shape !== 'text' && !CONTAINERS.includes(n.shape));
  const nlook = (n) => { const s = effectiveStyle(model, n); return { shape: n.shape, fill: s.fill || null, stroke: s.stroke || null, line: lineOf(s) }; };
  const shapes = groups(nodes, (n) => JSON.stringify(nlook(n))).map((g) => {
    const tag = sharedTag(g);
    return { label: tag ? `#${tag}` : g[0].shape, ...nlook(g[0]), count: g.length, ids: g.map((n) => n.id) };
  });
  // a line set by style (its own or a rule by tag) wins over the operator's
  const elook = (e) => { const s = effectiveStyle(model, e); return { stroke: s.stroke || null, line: s.line || s.dashed ? lineOf(s) : e.line || 'solid', start: e.start || null, end: e.end || null }; };
  const connectors = groups(model.edges, (e) => JSON.stringify(elook(e))).map((g) => {
    const tag = sharedTag(g), lab = g[0].label && g.every((e) => e.label === g[0].label) ? g[0].label : null;
    return { label: tag ? `#${tag}` : lab || g[0].op || '->', op: g[0].op || null, ...elook(g[0]), count: g.length };
  });
  return shapes.length + connectors.length < 2 ? { shapes: [], connectors: [] } : { shapes, connectors };
}
