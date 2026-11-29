// Folio — board layout engines behind one interface: layout(graph, constraints) → positions. The graph is
// { nodes: [{ id, w, h }], edges: [{ from, to }] }; constraints are { dir, parentOf } (parentOf: id → container id, for
// engines that nest). The answer is a Map id → { cx, cy } (centres), plus { w, h } for a container an engine sized.
// dagre is the default; tree, radial, circle and grid are small deterministic engines of their own.
import dagre from '@dagrejs/dagre';

const GAP = 50, RANK = 80;

function dagreLayout(graph, { dir = 'LR', parentOf } = {}) {
  const compound = !!parentOf;
  const g = new dagre.graphlib.Graph({ compound });
  g.setGraph({ rankdir: dir, nodesep: GAP, ranksep: RANK, marginx: 40, marginy: 40 });
  g.setDefaultEdgeLabel(() => ({}));
  const ids = new Set(graph.nodes.map((n) => n.id));
  const inSet = (n) => (compound && parentOf.get(n.id) && ids.has(parentOf.get(n.id)) ? parentOf.get(n.id) : null);
  const parents = new Set(graph.nodes.map(inSet).filter(Boolean));
  for (const n of graph.nodes) g.setNode(n.id, parents.has(n.id) ? { paddingTop: 40 } : { width: n.w, height: n.h });
  for (const n of graph.nodes) if (inSet(n)) g.setParent(n.id, inSet(n));
  // dagre cannot route edges that touch a cluster; those are left out of the ranking
  for (const e of graph.edges) if (ids.has(e.from) && ids.has(e.to) && e.from !== e.to && !parents.has(e.from) && !parents.has(e.to)) g.setEdge(e.from, e.to);
  dagre.layout(g);
  const out = new Map();
  for (const n of graph.nodes) { const q = g.node(n.id); if (q) out.set(n.id, parents.has(n.id) ? { cx: q.x, cy: q.y, w: q.width, h: q.height } : { cx: q.x, cy: q.y }); }
  return out;
}

/** a spanning forest of the graph: each shape's first parent by connector order; roots are shapes nothing points to */
function forest(graph) {
  const ids = graph.nodes.map((n) => n.id), has = new Set(ids), kids = new Map(ids.map((id) => [id, []])), parent = new Map();
  for (const e of graph.edges) if (has.has(e.from) && has.has(e.to) && e.from !== e.to && !parent.has(e.to)) {
    // no cycles: skip an edge whose target is an ancestor of its source
    let a = e.from, cyc = false; while (a != null) { if (a === e.to) { cyc = true; break; } a = parent.get(a); }
    if (!cyc) { parent.set(e.to, e.from); kids.get(e.from).push(e.to); }
  }
  return { roots: ids.filter((id) => !parent.has(id)), kids };
}

/** tidy tree: each subtree gets a band as wide as its widest of (itself, its children side by side), so no two shapes
 * overlap; a parent sits centred over its children; dir LR/RL grows sideways */
function treeLayout(graph, { dir = 'TB' } = {}) {
  const by = new Map(graph.nodes.map((n) => [n.id, n])), { roots, kids } = forest(graph);
  const side = dir === 'LR' || dir === 'RL';
  const along = (n) => (side ? n.h : n.w), across = (n) => (side ? n.w : n.h);
  const depthSize = []; const pos = new Map(); const band = new Map(), kidsBand = new Map();
  const measure = (id) => {
    const ks = kids.get(id), inner = ks.reduce((s, k) => s + measure(k), 0) + (GAP / 2) * Math.max(0, ks.length - 1);
    kidsBand.set(id, inner); band.set(id, Math.max(along(by.get(id)), inner)); return band.get(id);
  };
  const walk = (id, d, start) => {
    const n = by.get(id), W = band.get(id), ks = kids.get(id); depthSize[d] = Math.max(depthSize[d] || 0, across(n));
    let s = start + (W - kidsBand.get(id)) / 2;
    for (const k of ks) { walk(k, d + 1, s); s += band.get(k) + GAP / 2; }
    const mid = ks.length ? (pos.get(ks[0]).a + pos.get(ks.at(-1)).a) / 2 : start + W / 2, half = along(n) / 2;
    pos.set(id, { a: Math.min(Math.max(mid, start + half), start + W - half), d }); // stays inside its own band
  };
  let cursor = 0;
  for (const r of roots) { measure(r); walk(r, 0, cursor); cursor += band.get(r) + GAP; }
  const depthAt = [0]; for (let d = 1; d < depthSize.length; d++) depthAt[d] = depthAt[d - 1] + depthSize[d - 1] / 2 + RANK + depthSize[d] / 2;
  const out = new Map(), flip = dir === 'RL' || dir === 'BT' ? -1 : 1;
  for (const [id, { a, d }] of pos) { const b = 40 + depthSize[0] / 2 + flip * depthAt[d] + (flip < 0 ? depthAt.at(-1) : 0); out.set(id, side ? { cx: b, cy: 40 + a } : { cx: 40 + a, cy: b }); }
  return out;
}

/** radial: the tree's roots in the middle, each depth on a ring, children in their parent's arc */
function radialLayout(graph) {
  const by = new Map(graph.nodes.map((n) => [n.id, n])), { roots, kids } = forest(graph);
  const big = Math.max(60, ...graph.nodes.map((n) => Math.hypot(n.w, n.h)));
  const leaves = new Map(); const count = (id) => { const ks = kids.get(id); const v = ks.length ? ks.reduce((s, k) => s + count(k), 0) : 1; leaves.set(id, v); return v; };
  const total = roots.reduce((s, r) => s + count(r), 0) || 1;
  // first the angle each shape gets, then each ring's radius: far enough out that the narrowest arc on it holds a shape
  const arcs = []; // { id, d, a, span }
  const split = (id, d, a0, a1) => {
    arcs.push({ id, d, a: (a0 + a1) / 2, span: a1 - a0 });
    let s = a0; for (const k of kids.get(id)) { const span = (a1 - a0) * leaves.get(k) / leaves.get(id); split(k, d + 1, s, s + span); s += span; }
  };
  let s = -Math.PI / 2; for (const r of roots) { const span = 2 * Math.PI * leaves.get(r) / total; split(r, 0, s, s + span); s += span; }
  const R = big + RANK, need = big + GAP / 2, ring = [];
  for (const { d, span } of arcs) ring[d] = Math.max(ring[d] || 0, d === 0 && roots.length < 2 ? 0 : need / Math.min(span, Math.PI));
  for (let d = 0; d < ring.length; d++) ring[d] = d === 0 ? (roots.length > 1 ? Math.max(ring[0], R * 0.6) : 0) : Math.max(ring[d], ring[d - 1] + R, d * R);
  const out = new Map(arcs.map(({ id, d, a }) => [id, { cx: Math.cos(a) * ring[d], cy: Math.sin(a) * ring[d] }]));
  return shift(out, by);
}

/** circle: every shape on one ring, in model order */
function circleLayout(graph) {
  const by = new Map(graph.nodes.map((n) => [n.id, n])), N = graph.nodes.length;
  const big = Math.max(60, ...graph.nodes.map((n) => Math.hypot(n.w, n.h)));
  // neighbours one chord apart (2r·sin(π/N)), at least a shape's diagonal plus a gap
  const r = N < 2 ? 0 : Math.max(120, (big + GAP) / (2 * Math.sin(Math.PI / N)));
  return shift(new Map(graph.nodes.map((n, i) => [n.id, { cx: Math.cos(-Math.PI / 2 + (2 * Math.PI * i) / N) * r, cy: Math.sin(-Math.PI / 2 + (2 * Math.PI * i) / N) * r }])), by);
}

/** grid: rows of about √n shapes, in model order */
function gridLayout(graph) {
  const cols = Math.max(1, Math.ceil(Math.sqrt(graph.nodes.length)));
  const cw = Math.max(60, ...graph.nodes.map((n) => n.w)) + GAP, ch = Math.max(40, ...graph.nodes.map((n) => n.h)) + GAP;
  return new Map(graph.nodes.map((n, i) => [n.id, { cx: 40 + cw / 2 + (i % cols) * cw, cy: 40 + ch / 2 + Math.floor(i / cols) * ch }]));
}

// move a layout so its top-left corner is at 40,40
function shift(out, by) {
  let x0 = Infinity, y0 = Infinity;
  for (const [id, p] of out) { const n = by.get(id); x0 = Math.min(x0, p.cx - n.w / 2); y0 = Math.min(y0, p.cy - n.h / 2); }
  for (const p of out.values()) { p.cx += 40 - x0; p.cy += 40 - y0; }
  return out;
}

/** the engines, by the name a `layout` op and the view's `layout` line use */
export const ENGINES = {
  dagre: { version: dagre.version || null, nests: true, layout: dagreLayout },
  tree: { version: '1', nests: false, layout: treeLayout },
  radial: { version: '1', nests: false, layout: radialLayout },
  circle: { version: '1', nests: false, layout: circleLayout },
  grid: { version: '1', nests: false, layout: gridLayout },
};
