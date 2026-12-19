// Folio — board layout engines behind one interface: layout(graph, constraints) → positions. The graph is
// { nodes: [{ id, w, h }], edges: [{ from, to }] }; constraints are { dir, parentOf } (parentOf: id → container id, for
// engines that nest). The answer is a Map id → { cx, cy } (centres), plus { w, h } for a container an engine sized.
// dagre is the default; tree, radial, mindmap, circle and grid are small deterministic engines of their own; elk (ELK's layered
// algorithm) is loaded on first use.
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

/** mind map: each root in the middle of its map, its branches split between the right and the left side (by how many
 * leaves they hold, in connector order), each side a tidy tree growing outwards; several roots stack downwards */
function mindmapLayout(graph) {
  const by = new Map(graph.nodes.map((n) => [n.id, n])), { roots, kids } = forest(graph);
  const leaves = new Map(); const count = (id) => { const v = kids.get(id).reduce((s, k) => s + count(k), 0) || 1; leaves.set(id, v); return v; };
  const sub = (id, into) => { into.add(id); for (const k of kids.get(id)) sub(k, into); return into; };
  const out = new Map(); let top = 0;
  for (const r of roots) {
    count(r);
    const ks = kids.get(r), half = leaves.get(r) / 2; let acc = 0, cut = 0;
    while (cut < ks.length && (cut === 0 || acc + leaves.get(ks[cut]) / 2 <= half)) acc += leaves.get(ks[cut++]);
    const side = (list, dir) => {
      const ids = new Set([r]); for (const k of list) sub(k, ids);
      // only the tree's own connectors, so the side is laid out as this branch set alone
      const edges = []; for (const id of ids) for (const k of kids.get(id)) if (ids.has(k)) edges.push({ from: id, to: k });
      return treeLayout({ nodes: [...ids].map((id) => by.get(id)), edges }, { dir });
    };
    const R = side(ks.slice(0, cut), 'LR'), L = side(ks.slice(cut), 'RL');
    const dx = R.get(r).cx - L.get(r).cx, dy = R.get(r).cy - L.get(r).cy;
    const map = new Map(R); for (const [id, p] of L) if (id !== r) map.set(id, { cx: p.cx + dx, cy: p.cy + dy });
    let y0 = Infinity, y1 = -Infinity;
    for (const [id, p] of map) { y0 = Math.min(y0, p.cy - by.get(id).h / 2); y1 = Math.max(y1, p.cy + by.get(id).h / 2); }
    for (const [id, p] of map) out.set(id, { cx: p.cx, cy: p.cy - y0 + top });
    top += y1 - y0 + RANK;
  }
  return shift(out, by);
}

/** org chart: a boss over a row of reports; reports that have none of their own hang in a column under the boss,
 * indented, so a wide team does not stretch the chart sideways. Roots stand side by side. */
function orgLayout(graph) {
  const by = new Map(graph.nodes.map((n) => [n.id, n])), { roots, kids } = forest(graph), HANG = 24;
  const hangs = (id) => kids.get(id).length > 1 && kids.get(id).every((k) => !kids.get(k).length);
  const size = new Map();
  const measure = (id) => {
    const n = by.get(id), ks = kids.get(id);
    if (!ks.length) { size.set(id, { w: n.w, h: n.h }); return size.get(id); }
    if (hangs(id)) { const col = ks.reduce((s, k) => s + by.get(k).h + GAP / 2, 0); size.set(id, { w: Math.max(n.w, HANG + Math.max(...ks.map((k) => by.get(k).w))), h: n.h + GAP / 2 + col }); return size.get(id); }
    const sub = ks.map(measure);
    size.set(id, { w: Math.max(n.w, sub.reduce((s, q) => s + q.w, 0) + GAP * (ks.length - 1)), h: n.h + RANK + Math.max(...sub.map((q) => q.h)) });
    return size.get(id);
  };
  const out = new Map();
  const place = (id, x0, y0) => {
    const n = by.get(id), ks = kids.get(id), W = size.get(id).w;
    if (hangs(id)) {
      out.set(id, { cx: x0 + n.w / 2, cy: y0 + n.h / 2 });
      let y = y0 + n.h + GAP / 2; for (const k of ks) { const q = by.get(k); out.set(k, { cx: x0 + HANG + q.w / 2, cy: y + q.h / 2 }); y += q.h + GAP / 2; }
      return;
    }
    out.set(id, { cx: x0 + W / 2, cy: y0 + n.h / 2 });
    let x = x0 + (W - (ks.reduce((s, k) => s + size.get(k).w, 0) + GAP * (ks.length - 1))) / 2;
    for (const k of ks) { place(k, x, y0 + n.h + RANK); x += size.get(k).w + GAP; }
  };
  let x = 40; for (const r of roots) { measure(r); place(r, x, 40); x += size.get(r).w + GAP; }
  return shift(out, by);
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

/* ELK (elkjs, used under its GPL-3.0-or-later option; ADR 0014). Its 1.6 MB stay out of startup: loadEngine('elk')
 * imports the same file Mermaid uses (one chunk for both). elkjs answers through a worker, in process here; the layout
 * runs synchronously through that worker's dispatcher, so the ops stay synchronous once it is loaded. */
export const ELK_VERSION = '0.12.2';
let elkRun = null, elkLoading = null;
export function loadEngine(name) {
  if (name !== 'elk' || elkRun) return Promise.resolve();
  return (elkLoading ||= import('elkjs/lib/elk.bundled.js').then(async (m) => {
    const ELK = m.default?.default || m.default || m;
    const elk = new ELK();
    await elk.knownLayoutAlgorithms(); // the algorithms are registered
    const fw = elk.worker?.worker;
    if (!fw?.dispatcher) throw new Error('This elkjs build has no in-process worker');
    let answer = null; fw.onmessage = (e) => { answer = e.data; };
    elkRun = (graph) => {
      answer = null; fw.dispatcher.saveDispatch({ data: { id: 1, cmd: 'layout', graph } });
      if (!answer || answer.error) throw new Error(`ELK could not lay out the board: ${answer?.error?.message || answer?.error || 'no answer'}`);
      return answer.data;
    };
  }).catch((e) => { elkLoading = null; throw e; }));
}
/** loads every engine the ops name that is not bundled with the ops (today only ELK) */
export function loadEnginesFor(ops) { return Promise.all([...new Set((ops || []).filter((o) => o?.op === 'layout' && o.engine).map((o) => o.engine))].map(loadEngine)); }

const INTERACTIVE = { 'elk.interactiveLayout': 'true', 'elk.layered.layering.strategy': 'INTERACTIVE', 'elk.layered.crossingMinimization.strategy': 'INTERACTIVE' };
const ELK_DIR = { LR: 'RIGHT', RL: 'LEFT', TB: 'DOWN', BT: 'UP' };
/** ELK's layered algorithm, containers included (each laid out with what is in it, connectors across them counted) */
function elkLayout(graph, { dir = 'LR', parentOf, anchors, dirOf } = {}) {
  if (!elkRun) throw new Error('ELK is not loaded yet');
  const ids = new Set(graph.nodes.map((n) => n.id));
  const up = (id) => (parentOf && ids.has(parentOf.get(id)) ? parentOf.get(id) : null);
  const kids = new Map(), at = new Map();
  // anchors: shapes that stay where they are (id → centre). Their places go in as hints for ELK's interactive layering
  // and ordering, which keeps the free shapes in the same order and layers; ELK itself does not keep the coordinates
  // (spike, test/board-layout.test.mjs), so the caller shifts the answer onto the anchors and never moves them
  for (const n of graph.nodes) at.set(n.id, { id: n.id, width: n.w, height: n.h, ...(anchors?.has(n.id) && !up(n.id) ? { x: anchors.get(n.id).cx - n.w / 2, y: anchors.get(n.id).cy - n.h / 2 } : {}) });
  for (const n of graph.nodes) { const p = up(n.id); if (p) (kids.get(p) || kids.set(p, []).get(p)).push(at.get(n.id)); }
  const own = dirOf && dirOf.size && [...dirOf.keys()].some((id) => kids.has(id));
  for (const [p, list] of kids) Object.assign(at.get(p), { children: list, layoutOptions: { 'elk.padding': '[top=40,left=20,bottom=20,right=20]', ...(own && dirOf.has(p) ? { 'elk.direction': ELK_DIR[dirOf.get(p)] || 'RIGHT' } : {}) } });
  const ancestor = (a, b) => { for (let q = up(b); q; q = up(q)) if (q === a) return true; return false; };
  const edges = graph.edges.filter((e) => ids.has(e.from) && ids.has(e.to) && e.from !== e.to && !ancestor(e.from, e.to) && !ancestor(e.to, e.from))
    .map((e, i) => ({ id: `#e${i}`, sources: [e.from], targets: [e.to] }));
  const root = {
    id: '#root',
    children: graph.nodes.filter((n) => !up(n.id)).map((n) => at.get(n.id)),
    edges,
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': ELK_DIR[dir] || 'RIGHT',
      'elk.hierarchyHandling': own ? 'SEPARATE_CHILDREN' : 'INCLUDE_CHILDREN',
      ...(anchors?.size ? INTERACTIVE : {}),
      'elk.spacing.nodeNode': String(GAP),
      'elk.layered.spacing.nodeNodeBetweenLayers': String(RANK),
      'elk.padding': '[top=40,left=40,bottom=40,right=40]',
    },
  };
  const out = new Map();
  const walk = (list, ox, oy) => {
    for (const q of list || []) {
      const x = ox + q.x, y = oy + q.y, cx = x + q.width / 2, cy = y + q.height / 2;
      out.set(q.id, kids.has(q.id) ? { cx, cy, w: q.width, h: q.height } : { cx, cy });
      walk(q.children, x, y);
    }
  };
  walk(elkRun(root).children, 0, 0);
  return out;
}

/** the engines, by the name a `layout` op and the view's `layout` line use; `ready` is false until a lazy one is loaded */
export const ENGINES = {
  dagre: { version: dagre.version || null, nests: true, layout: dagreLayout },
  elk: { version: ELK_VERSION, nests: true, anchored: true, layout: elkLayout, ready: () => !!elkRun },
  tree: { version: '1', nests: false, layout: treeLayout },
  org: { version: '1', nests: false, fixedDir: 'TB', layout: orgLayout },
  radial: { version: '1', nests: false, layout: radialLayout },
  mindmap: { version: '1', nests: false, layout: mindmapLayout },
  circle: { version: '1', nests: false, layout: circleLayout },
  grid: { version: '1', nests: false, layout: gridLayout },
  route: { version: '1', nests: false, routeOnly: true, layout: () => new Map() },
};
