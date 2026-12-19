// Folio — board-md: a whiteboard you can read. One ```board block of plain lines, AI-friendly, draw.io-grade shapes.
//
//   id: shape "Label" @x,y WxH {fill: #eee; stroke: dashed}
//   Order: class "Order" @600,80 [
//     + id: UUID
//     --
//     + pay(): void
//   ]
//   a -> b "label" {route: curved}
//
// Connectors:  ->  -->  --  ..  <->  -|>  ..|>  *--  o--  ..>   (UML: inheritance, realization, composition, aggregation, dependency)
import { ENGINES } from './board-layout.js';
import { iconOf, iconGlyph } from './board-icons.js';
import { structureOf, FRAME } from './board-sequence.js';
import { esc } from '../shared/escape.js';

export const LIBRARY = [
  ['General', [
    ['rect', 'Rectangle'], ['rounded', 'Rounded rectangle'], ['ellipse', 'Ellipse'], ['circle', 'Circle'], ['diamond', 'Diamond'],
    ['triangle', 'Triangle'], ['hexagon', 'Hexagon'], ['parallelogram', 'Parallelogram'], ['trapezoid', 'Trapezoid'], ['star', 'Star'],
    ['cloud', 'Cloud'], ['cylinder', 'Cylinder'], ['document', 'Document'], ['note', 'Sticky note'], ['callout', 'Callout'],
    ['step', 'Step'], ['cube', 'Cube'], ['cross', 'Cross'], ['text', 'Text'],
  ]],
  ['Flowchart', [
    ['terminator', 'Start or end'], ['rect', 'Process'], ['diamond', 'Decision'], ['parallelogram', 'Input or output'],
    ['predefined', 'Predefined process'], ['document', 'Document'], ['manual', 'Manual input'], ['delay', 'Delay'],
    ['cylinder', 'Stored data'], ['connector', 'Connector'], ['offpage', 'Off-page'],
  ]],
  ['UML', [
    ['class', 'Class'], ['interface', 'Interface'], ['actor', 'Actor'], ['usecase', 'Use case'], ['package', 'Package'],
    ['component', 'Component'], ['lifeline', 'Lifeline'], ['state', 'State'], ['initial', 'Initial state'], ['final', 'Final state'],
    ['activity', 'Activity'], ['fork', 'Fork or join'], ['note', 'Note'], ['frame', 'Frame'], ['cube', 'Node'],
  ]],
  // BPMN 2.0: flow objects as their own kinds; a sequence flow is ->, a message flow ..>, an association ..
  ['BPMN', [
    // a third item is the name's i18n key (the surface shows it translated; the English name is the fallback)
    ['task', 'Task', 'board.bpmn-task'], ['event-start', 'Start event', 'board.bpmn-event-start'], ['event-intermediate', 'Intermediate event', 'board.bpmn-event-intermediate'],
    ['event-end', 'End event', 'board.bpmn-event-end'], ['gateway', 'Exclusive gateway', 'board.bpmn-gateway'], ['gateway-parallel', 'Parallel gateway', 'board.bpmn-gateway-parallel'],
    ['gateway-inclusive', 'Inclusive gateway', 'board.bpmn-gateway-inclusive'], ['document', 'Data object', 'board.bpmn-data-object'], ['cylinder', 'Data store', 'board.bpmn-data-store'],
    ['note', 'Annotation', 'board.bpmn-annotation'], ['swimlane', 'Swimlane'],
  ]],
  ['Entity relation', [['table', 'Entity'], ['diamond', 'Relationship'], ['ellipse', 'Attribute']]],
  ['Architecture', [
    ['server', 'Server'], ['cylinder', 'Database'], ['queue', 'Queue'], ['cloud', 'Cloud'], ['browser', 'Browser'],
    ['mobile', 'Phone'], ['actor', 'User'], ['component', 'Service'], ['cube', 'Container'],
  ]],
  ['Containers', [['group', 'Group'], ['swimlane', 'Swimlane'], ['frame', 'Frame']]],
];
/** a custom shape: kind `custom` with the data key `svg` naming a picture in the folder (not in the library; written by hand, by an assistant or by an op) */
export const CUSTOM_SHAPE = 'custom';
/** an icon: kind `icon` with the data key `icon` naming a glyph of an icon pack (board-icons.js); any other shape may carry the key too and draws a small glyph in its corner */
export const ICON_SHAPE = 'icon';
export const SHAPES = [...new Set([...LIBRARY.flatMap(([, l]) => l.map(([s]) => s)), CUSTOM_SHAPE, ICON_SHAPE])];
/** a picture inside the folder, by a relative path (no address, no leading `/`, no `..`, no `%25`, `%5c` or `%2f` escape so nothing decodes twice); drawings and custom shapes share it */
export const IMAGE_SRC_RE = /^(?![\s\x00-\x1f])(?![\s\S]*[\x00-\x1f])(?![a-z][\w+.-]*:)(?!\/)(?![\s\S]*%(?:25|5c|2f))(?!(?:[\s\S]*\/)?(?:\.|%2e){2}(?:\/|$))[^"\\<>]+\.(?:png|jpe?g|gif|webp|svg|avif)$/i;
/** the SVG a custom shape draws, or null when its data names none that is allowed */
export const customSvgSrc = (n) => { const v = n.shape === CUSTOM_SHAPE ? n.data?.svg : null; return typeof v === 'string' && IMAGE_SRC_RE.test(v) && /\.svg$/i.test(v) ? v : null; };
const SIZE = {
  rect: [120, 60], rounded: [120, 60], ellipse: [120, 70], circle: [64, 64], diamond: [120, 80], triangle: [90, 80], hexagon: [120, 70],
  parallelogram: [130, 60], trapezoid: [130, 60], star: [80, 80], cloud: [150, 90], cylinder: [90, 100], document: [120, 80], note: [150, 110],
  callout: [150, 90], step: [120, 50], cube: [120, 90], cross: [70, 70], text: [120, 40], terminator: [130, 50], predefined: [140, 60],
  custom: [100, 100], icon: [48, 48], manual: [130, 60], delay: [110, 60], connector: [40, 40], offpage: [70, 70], class: [190, 0], interface: [190, 0], actor: [40, 80],
  usecase: [150, 70], package: [180, 120], component: [150, 70], lifeline: [130, 320], state: [130, 56], initial: [26, 26], final: [30, 30],
  activity: [140, 56], fork: [140, 8], frame: [300, 200], table: [210, 0], server: [70, 96], queue: [140, 54], browser: [180, 120],
  mobile: [74, 130], group: [340, 230], swimlane: [520, 200], task: [120, 70], 'event-start': [40, 40], 'event-intermediate': [40, 40],
  'event-end': [40, 40], gateway: [56, 56], 'gateway-parallel': [56, 56], 'gateway-inclusive': [56, 56],
};
export const CONTAINERS = ['group', 'swimlane', 'frame', 'package'];
/** kinds whose label is drawn below the shape, on what is behind it: labelBox, the export bounds and the lint all use this */
export const LABEL_BELOW = new Set(['icon', 'actor', 'server', 'mobile', 'initial', 'final', 'fork', 'event-start', 'event-intermediate', 'event-end', 'gateway', 'gateway-parallel', 'gateway-inclusive']);
export const ARROWS = {
  '->': { line: 'solid', end: 'arrow' }, '-->': { line: 'dashed', end: 'arrow' }, '--': { line: 'solid' }, '..': { line: 'dashed' },
  '<->': { line: 'solid', start: 'arrow', end: 'arrow' }, '-|>': { line: 'solid', end: 'triangle' }, '..|>': { line: 'dashed', end: 'triangle' },
  '*--': { line: 'solid', start: 'diamond' }, 'o--': { line: 'solid', start: 'diamondOpen' }, '..>': { line: 'dashed', end: 'open' },
  // sequence messages, a call and a return: drawn like -> and --> (any connector between two lifelines is a message)
  '->>': { line: 'solid', end: 'arrow' }, '-->>': { line: 'dashed', end: 'arrow' },
};
/** every connector end: the arrowheads, then the ER crow's-foot ends (a bar is one, a circle zero, a fork many) */
export const ER_MARKERS = ['one', 'onlyOne', 'zeroOne', 'many', 'oneMany', 'zeroMany'];
export const MARKERS = ['arrow', 'open', 'triangle', 'diamond', 'diamondOpen', 'circle', ...ER_MARKERS];
export const MESSAGE_OPS = ['->>', '-->>'];
const ARROW_RE = /^([\w.-]+?)(?:\.(top|right|bottom|left))?\s*(<->|\.\.\|>|-\|>|\*--|o--|-->>|->>|-->|\.\.>|->|--|\.\.)\s*([\w.-]+?)(?:\.(top|right|bottom|left))?(?:\s+"((?:[^"\\]|\\.)*)")?(?:\s*\{([^}]*)\})?\s*$/;
const NODE_RE = /^([A-Za-z_][\w-]*)\s*:\s*([a-z-]+)?\s*(?:"((?:[^"\\]|\\.)*)")?\s*(?:@\s*(-?[\d.]+)\s*,\s*(-?[\d.]+))?\s*(?:(\d+)\s*[x×]\s*(\d+))?\s*(?:\{([^}]*)\})?\s*(\[)?\s*$/;

export const defaultSize = (shape) => SIZE[shape] || [120, 60];
const unq = (s) => (s ?? '').replace(/\\(["n\\])/g, (m, c) => (c === 'n' ? '\n' : c)); // one pass, so \\n stays a backslash and an n
// a backslash is doubled only where the reader would take it for an escape (before \, " or n, or at the end), so `C:\folder` stays as written
const q = (s) => `"${String(s).replace(/\\(?=["n\\]|$)|"|\n/g, (c) => (c === '\n' ? '\\n' : '\\' + c))}"`;
function parseStyle(s) {
  const out = {};
  if (!s) return out;
  for (const part of s.split(';')) {
    const [k, ...v] = part.split(':');
    if (!k.trim()) continue;
    out[k.trim()] = v.length ? v.join(':').trim() : true;
  }
  return out;
}
function styleStr(st) {
  const e = Object.entries(st || {}).filter(([, v]) => v !== undefined && v !== null && v !== '' && v !== false);
  return e.length ? ` {${e.map(([k, v]) => (v === true ? k : `${k}: ${v}`)).join('; ')}}` : '';
}

/* ---------- document ---------- */
export function splitBoardDoc(text) {
  const m = text.match(/(^|\n)```board[^\n]*\n([\s\S]*?)\n```[ \t]*(\n|$)/);
  if (!m) return { before: text.replace(/\n*$/, '\n\n'), code: '', after: '' };
  const start = m.index + m[1].length;
  return { before: text.slice(0, start), code: m[2], after: text.slice(m.index + m[0].length - m[3].length) };
}
export function joinBoardDoc(parts, code) { return `${parts.before}\`\`\`board\n${code.replace(/\n+$/, '')}\n\`\`\`${parts.after || '\n'}`; }

export function parseBoard(code) {
  const nodes = [], edges = [], comments = [], errors = [];
  const lines = code.split('\n');
  let pre = [];
  const take = () => { const p = pre; pre = []; return p; };
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i], line = raw.trim();
    if (!line) { if (nodes.length + edges.length + pre.length) pre.push(''); continue; }
    if (line.startsWith('//') || line.startsWith('%%')) { pre.push(raw); continue; }
    let m = line.match(ARROW_RE);
    if (m && !/^[\w-]+\s*:/.test(line)) {
      const kind = ARROWS[m[3]];
      edges.push({ pre: take(), from: m[1], fromPort: m[2] || null, to: m[4], toPort: m[5] || null, op: m[3], label: unq(m[6] || ''), style: parseStyle(m[7]), ...kind, srcLine: i + 1 });
      continue;
    }
    m = line.match(NODE_RE);
    if (m) {
      const shape = SHAPES.includes(m[2]) ? m[2] : m[2] ? (errors.push({ line: i + 1, msg: `Unknown shape "${m[2]}", drawn as a rectangle` }), 'rect') : 'rect';
      const [dw, dh] = defaultSize(shape);
      const n = { pre: take(), id: m[1], shape, label: unq(m[3] ?? m[1]), x: m[4] != null ? Number(m[4]) : null, y: m[5] != null ? Number(m[5]) : null, w: m[6] ? Number(m[6]) : dw, h: m[7] ? Number(m[7]) : dh, style: parseStyle(m[8]), body: [], line: i + 1, sized: !!m[6] };
      if (m[9]) { while (++i < lines.length && lines[i].trim() !== ']') n.body.push(lines[i].replace(/^\s{2}/, '')); }
      nodes.push(n);
      continue;
    }
    errors.push({ line: i + 1, msg: `Could not read: ${line.slice(0, 60)}` });
  }
  // nodes referenced only by edges become rectangles
  const ids = new Set(nodes.map((n) => n.id));
  for (const e of edges) for (const id of [e.from, e.to]) if (!ids.has(id)) { ids.add(id); nodes.push({ id, shape: 'rect', label: id, x: null, y: null, w: 120, h: 60, style: {}, body: [], implicit: true }); }
  for (const n of nodes) fitAuto(n);
  while (pre.length && pre.at(-1) === '') pre.pop();
  comments.push(...pre);
  return { nodes, edges, comments, errors };
}

export function fitAuto(n) {
  if (['class', 'interface', 'table'].includes(n.shape) && !n.sized) n.h = 34 + Math.max(1, n.body.filter((l) => l.trim() !== '--').length) * 22 + n.body.filter((l) => l.trim() === '--').length * 8 + 8;
  if (n.shape === 'note' && n.body.length && !n.sized) n.h = Math.max(n.h, 40 + n.body.length * 22);
}

export function serializeBoard(model) {
  const out = [];
  const fmt = (v) => Math.round(v);
  const lead = (p, i) => { if (p?.length) out.push(...(i === 0 ? p.filter((l, j) => l !== '' || j > 0) : p)); };
  for (const n of model.nodes) {
    if (n.implicit && n.x == null) continue;
    const [dw, dh] = defaultSize(n.shape);
    const auto = ['class', 'interface', 'table'].includes(n.shape) && !n.sized;
    const size = !auto && (n.w !== dw || n.h !== dh) ? ` ${fmt(n.w)}x${fmt(n.h)}` : '';
    const pos = n.x != null ? ` @${fmt(n.x)},${fmt(n.y)}` : '';
    const label = n.label !== n.id || n.shape !== 'rect' ? ` ${q(n.label)}` : '';
    lead(n.pre, out.length);
    out.push(`${n.id}: ${n.shape}${label}${pos}${size}${styleStr(n.style)}${n.body.length ? ' [' : ''}`);
    if (n.body.length) { for (const l of n.body) out.push('  ' + l); out.push(']'); }
  }
  if (model.edges.length && !model.edges[0].pre?.length) out.push('');
  for (const e of model.edges) {
    lead(e.pre, out.length);
    const op = Object.entries(ARROWS).find(([, k]) => k.line === e.line && (k.start || null) === (e.start || null) && (k.end || null) === (e.end || null))?.[0];
    const st = { ...e.style };
    if (!op) { st.line = e.line; st.start = e.start || 'none'; st.end = e.end || 'none'; }
    out.push(`${e.from}${e.fromPort && !isFractionPort(e.fromPort) ? '.' + e.fromPort : ''} ${op || '--'} ${e.to}${e.toPort && !isFractionPort(e.toPort) ? '.' + e.toPort : ''}${e.label ? ' ' + q(e.label) : ''}${styleStr(st)}`);
  }
  if (model.comments.length) out.push(...model.comments);
  return out.join('\n');
}
export function applyEdgeStyle(e) {
  // explicit style keys override the connector token
  if (e.style.line) e.line = e.style.line;
  if (e.style.start) e.start = e.style.start === 'none' ? null : e.style.start;
  if (e.style.end) e.end = e.style.end === 'none' ? null : e.style.end;
  delete e.style.line; delete e.style.start; delete e.style.end;
  return e;
}

/* ---------- layout ---------- */
export const LAYOUT_ENGINE = { engine: 'dagre', version: ENGINES.dagre.version };
const isFree = (n) => n.auto || n.x == null || n.y == null;
/**
 * The container each shape is drawn in: its `in`, unless that names no shape or the chain of containers comes back to
 * the shape (a file can say `a in b` and `b in a`); then none. Every walk up the containers goes through this.
 */
export function containerMap(nodes) {
  const byId = new Map(nodes.map((n) => [n.id, n])), out = new Map();
  for (const n of nodes) {
    let ok = !!(n.parent && byId.has(n.parent));
    for (let q = n, seen = new Set(); ok && q.parent && byId.has(q.parent); q = byId.get(q.parent)) { if (seen.has(q.id)) { ok = false; break; } seen.add(q.id); }
    out.set(n.id, ok ? n.parent : null);
  }
  return out;
}
/**
 * Place shapes. By default only auto shapes (no stored position) are placed, to the right of the placed ones, and stay
 * auto (they are drawn there, never written): adding a shape moves no other. all: true lays out everything and pins the
 * result. Shapes `in` a container are laid out inside it (dagre), at any depth. A placed container whose size is not
 * stored grows to hold what is laid out in it; one with a stored size keeps it (get_board_issues reports what falls
 * outside). An engine that nests (dagre, elk) does all of this itself; another (board-layout.js) then places the
 * top-level blocks.
 */
export function autoLayout(model, { dir = 'LR', all = false, engine = 'dagre', keep = null, dirOf = null } = {}) {
  // keep: ids that do not move or resize (locked shapes); what is in a kept container is laid out inside it
  const need = (all ? model.nodes : model.nodes.filter(isFree)).filter((n) => !keep?.has(n.id));
  if (!need.length) return false;
  const free = new Set(need.map((n) => n.id));
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  const parentOf = containerMap(model.nodes);
  const below = (n) => { if (!n.label || (['initial', 'final', 'fork'].includes(n.shape) && n.label === n.id)) return 0; return labelDrop(n) - n.h; }; // how far the label reaches under the shape
  const set = (n, x, y) => { n.x = Math.round(x / 10) * 10; n.y = Math.round(y / 10) * 10; if (all) n.auto = false; };
  // fixed: shapes that stay where they are but take part (an engine that anchors uses their places as hints, and the
  // free shapes are then shifted so the fixed ones sit where they already are)
  const lay = (list, ox, oy, fixed = null) => {
    const eng = ENGINES[engine]?.nests ? ENGINES[engine] : ENGINES.dagre;
    const anchors = fixed ? new Map(fixed.map((n) => [n.id, { cx: n.x + n.w / 2, cy: n.y + (n.h + (LABEL_BELOW.has(n.shape) && !CONTAINERS.includes(n.shape) ? below(n) : 0)) / 2 }])) : null;
    // #516: a label drawn under its shape is part of the shape for the layout, so a group around it holds the label too
    const withLabel = (n) => (LABEL_BELOW.has(n.shape) && !CONTAINERS.includes(n.shape) ? { ...n, h: n.h + below(n) } : n);
    const pos = eng.layout({ nodes: (fixed ? [...list, ...fixed] : list).map(withLabel), edges: model.edges }, { dir, parentOf, dirOf, anchors });
    if (fixed) {
      const med = (v) => { v.sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : 0; };
      const both = fixed.filter((n) => pos.has(n.id));
      ox += med(both.map((n) => anchors.get(n.id).cx - pos.get(n.id).cx)); oy += med(both.map((n) => anchors.get(n.id).cy - pos.get(n.id).cy));
    }
    for (const n of list) {
      const q = pos.get(n.id);
      if (!q) continue;
      if (q.w != null) { if (!n.sized) { n.w = Math.round(q.w); n.h = Math.round(q.h); } set(n, q.cx - q.w / 2 + ox, q.cy - q.h / 2 + oy); }
      else set(n, q.cx - n.w / 2 + ox, q.cy - (n.h + (LABEL_BELOW.has(n.shape) && !CONTAINERS.includes(n.shape) ? below(n) : 0)) / 2 + oy);
    }
  };
  // the free shapes under a placed container (through free containers too) are laid out inside it
  const placedHome = (n) => { for (let p = parentOf.get(n.id); p; p = parentOf.get(p)) { const c = byId.get(p); if (!free.has(p)) return CONTAINERS.includes(c.shape) ? c : null; } return null; };
  const inside = new Map();
  for (const n of need) { const home = placedHome(n); if (home) (inside.get(home.id) || inside.set(home.id, []).get(home.id)).push(n); }
  for (const [pid, kids] of inside) {
    const p = byId.get(pid);
    lay(kids, p.x - 20, p.y);
    for (const n of kids) free.delete(n.id);
    if (!p.sized) { // grow to hold them
      p.w = Math.max(p.w, ...kids.map((n) => n.x + n.w + 20 - p.x));
      p.h = Math.max(p.h, ...kids.map((n) => n.y + n.h + (LABEL_BELOW.has(n.shape) ? below(n) : 0) + 20 - p.y));
    }
  }
  // free lifelines stand in a row, in the order they first take part in a connector, beside the placed ones
  const lifeFree = need.filter((n) => n.shape === 'lifeline' && free.has(n.id) && !parentOf.get(n.id));
  let lifeRight = 0;
  if (lifeFree.length) {
    const order = [...new Set(model.edges.flatMap((e) => [e.from, e.to]))];
    const rank = (n) => { const i = order.indexOf(n.id); return i < 0 ? order.length + model.nodes.indexOf(n) : i; };
    const placedL = model.nodes.filter((n) => n.shape === 'lifeline' && !free.has(n.id) && n.x != null);
    const others = model.nodes.filter((n) => !free.has(n.id) && n.x != null && n.shape !== 'lifeline');
    let x = placedL.length ? Math.max(...placedL.map((n) => n.x + n.w)) + 50 : others.length ? Math.max(...others.map((n) => n.x + n.w)) + 80 : 40;
    const y = placedL.length ? Math.min(...placedL.map((n) => n.y)) : 40;
    for (const n of lifeFree.sort((a, b) => rank(a) - rank(b))) { set(n, x, y); x += n.w + 50; free.delete(n.id); }
    lifeRight = x + 30;
  }
  // an empty container is laid out with its connectors by an engine that routes edges to containers (elk); dagre cannot
  const rest = need.filter((n) => free.has(n.id) && (!CONTAINERS.includes(n.shape) || engine === 'elk' || model.nodes.some((c) => parentOf.get(c.id) === n.id && free.has(c.id))));
  const lone = need.filter((n) => free.has(n.id) && !rest.includes(n));
  let ox = 0;
  if (!all) { const placed = model.nodes.filter((n) => !free.has(n.id) && n.x != null && !need.includes(n)); if (placed.length) ox = Math.max(...placed.map((n) => n.x + n.w)) + 80; }
  ox = Math.max(ox, lifeRight); // never on top of the lifeline row just placed
  // an engine that anchors (ELK, interactive layering) places the free shapes among the placed ones, so a new shape lands
  // next to what it is connected to; the placed ones never move, and a free shape that lands on one is pushed clear of it
  const fixedTop = !all && ENGINES[engine]?.anchored && rest.length
    ? model.nodes.filter((n) => !free.has(n.id) && !need.includes(n) && n.x != null && !n.auto && !parentOf.get(n.id) && n.shape !== 'lifeline') : [];
  if (fixedTop.length) { lay(rest, 0, 0, fixedTop); clearOf(rest, model, free, parentOf, dir, keep); }
  else lay(rest, ox, 0);
  // empty containers (and anything the engine did not place) go in a row below
  let lx = ox + 40; const ly = Math.max(40, ...rest.map((n) => (n.y ?? 0) + n.h + 60));
  for (const n of lone) { set(n, lx, ly); lx += n.w + 40; }
  // another engine places the top-level shapes it was given (a container with what is in it moves as one block); the
  // connectors between blocks count, those inside one do not
  const eng = ENGINES[engine];
  if (eng && !eng.nests) {
    const top = need.filter((n) => !parentOf.get(n.id) && n.x != null && n.shape !== 'lifeline');
    if (top.length > 1) {
      const topOf = (id) => { let t = id; for (let p = parentOf.get(t); p; p = parentOf.get(p)) t = p; return t; };
      const ids = new Set(top.map((n) => n.id));
      const edges = model.edges.map((e) => ({ from: topOf(e.from), to: topOf(e.to) })).filter((e) => e.from !== e.to && ids.has(e.from) && ids.has(e.to));
      const pos = eng.layout({ nodes: top, edges }, { dir });
      // to the right of everything this pass does not move: shapes kept where they are, lifelines just stood in a row
      const placedRight = Math.max(0, ...model.nodes.filter((n) => !ids.has(topOf(n.id)) && n.x != null).map((n) => n.x + n.w + 80));
      for (const n of top) {
        const q = pos.get(n.id); if (!q) continue;
        const ox0 = n.x, oy0 = n.y; set(n, q.cx - n.w / 2 + placedRight, q.cy - n.h / 2);
        const dx = n.x - ox0, dy = n.y - oy0;
        if (dx || dy) for (const c of model.nodes) if (c !== n && !keep?.has(c.id) && topOf(c.id) === n.id && c.x != null) { c.x += dx; c.y += dy; }
      }
    }
  }
  return true;
}


/** push the free top-level shapes just laid out (with what is in them) clear of every shape that stays, along the flow */
function clearOf(rest, model, free, parentOf, dir, keep) {
  const topOf = (id) => { let t = id; for (let p = parentOf.get(t); p; p = parentOf.get(p)) t = p; return t; };
  const mine = new Set(rest.map((n) => n.id));
  const staying = model.nodes.filter((n) => !mine.has(n.id) && n.x != null && n.y != null && !(free.has(n.id) && mine.has(topOf(n.id))));
  const hit = (a, b) => a.x < b.x + b.w + 10 && b.x < a.x + a.w + 10 && a.y < b.y + b.h + 10 && b.y < a.y + a.h + 10;
  const vertical = dir === 'LR' || dir === 'RL'; // the flow runs sideways, so a clash is cleared downwards
  const placed = [];
  for (const n of rest.filter((q) => !parentOf.get(q.id) || !mine.has(parentOf.get(q.id)))) {
    if (n.x == null) continue;
    const group = model.nodes.filter((q) => q === n || (mine.has(q.id) && topOf(q.id) === n.id));
    for (;;) { // each step moves past the shape it hit, so this ends
      const box = { x: Math.min(...group.map((q) => q.x)), y: Math.min(...group.map((q) => q.y)), w: 0, h: 0 };
      box.w = Math.max(...group.map((q) => q.x + q.w)) - box.x; box.h = Math.max(...group.map((q) => q.y + q.h)) - box.y;
      const other = [...staying, ...placed].find((o) => hit(box, o));
      if (!other) break;
      const d = vertical ? other.y + other.h + 40 - box.y : other.x + other.w + 40 - box.x;
      for (const q of group) { if (vertical) q.y = Math.round((q.y + d) / 10) * 10; else q.x = Math.round((q.x + d) / 10) * 10; }
    }
    placed.push(...group);
  }
}

/* ---------- geometry ---------- */
export function ports(n) {
  const cx = n.x + n.w / 2, cy = n.y + n.h / 2;
  // a BPMN event is a circle in the middle of its box: its ports are on the circle, whatever the box's proportions
  if (n.shape?.startsWith('event-')) { const r = Math.min(n.w, n.h) / 2; return { top: [cx, cy - r], right: [cx + r, cy], bottom: [cx, cy + r], left: [cx - r, cy] }; }
  return { top: [cx, n.y], right: [n.x + n.w, cy], bottom: [cx, n.y + n.h], left: [n.x, cy] };
}
/** a port is a side or a point of the shape's box as fractions `fx,fy` (0 to 1: `0.25,1` is a quarter along the bottom edge) */
const FRACTION = /^(0(?:\.\d{1,3})?|1(?:\.0{1,3})?),(0(?:\.\d{1,3})?|1(?:\.0{1,3})?)$/;
export const isFractionPort = (p) => typeof p === 'string' && FRACTION.test(p);
export const portOk = (p) => ['top', 'right', 'bottom', 'left'].includes(p) || isFractionPort(p);
/** where a port is on a shape */
export function portAt(n, p) {
  if (!isFractionPort(p)) return ports(n)[p];
  const [fx, fy] = p.split(',').map(Number);
  return [Math.round((n.x + fx * n.w) * 100) / 100, Math.round((n.y + fy * n.h) * 100) / 100];
}
/** the side a port leaves by: itself, or the nearest side of the box for a fraction port */
export function sideOf(n, p) {
  if (!isFractionPort(p)) return p;
  const [fx, fy] = p.split(',').map(Number), d = { left: fx * n.w, right: (1 - fx) * n.w, top: fy * n.h, bottom: (1 - fy) * n.h };
  return ['top', 'right', 'bottom', 'left'].reduce((best, k) => (d[k] < d[best] ? k : best), 'left');
}
function pickPorts(a, b, e) {
  const pa = ports(a), pb = ports(b);
  if (e.fromPort && e.toPort) return [e.fromPort, e.toPort];
  const dx = (b.x + b.w / 2) - (a.x + a.w / 2), dy = (b.y + b.h / 2) - (a.y + a.h / 2);
  let fp, tp;
  if (Math.abs(dx) * (a.h + b.h) > Math.abs(dy) * (a.w + b.w)) { fp = dx > 0 ? 'right' : 'left'; tp = dx > 0 ? 'left' : 'right'; }
  else { fp = dy > 0 ? 'bottom' : 'top'; tp = dy > 0 ? 'top' : 'bottom'; }
  return [e.fromPort || fp, e.toPort || tp, pa, pb];
}
const DIR = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };
/* ---------- collapsed containers ---------- */
/** how many connectors end at each shape id */
export function connectionCounts(edges) { const c = new Map(); for (const e of edges) for (const id of [e.from, e.to]) c.set(id, (c.get(id) || 0) + 1); return c; }
export const COLLAPSED = { w: 180, h: 44 };
/**
 * Apply collapsed containers to a drawn copy of a model, in place: shapes inside a collapsed container (at any depth)
 * are left out, the container is drawn COLLAPSED high (and at most that wide) with `hiddenCount`, and connectors to a
 * hidden shape end at the container that hides it; one inside a single collapsed container is not drawn, and waypoints
 * of a rerouted connector are dropped. Returns the hidden ids, or null when nothing is collapsed. The file is untouched,
 * so expanding gives back every position.
 */
export function applyCollapse(model) {
  if (!model.nodes.some((n) => n.collapsed && CONTAINERS.includes(n.shape))) return null;
  const parentOf = containerMap(model.nodes), by = new Map(model.nodes.map((n) => [n.id, n]));
  const shownAs = (id) => { let s = id; for (let p = parentOf.get(id); p; p = parentOf.get(p)) if (by.get(p).collapsed && CONTAINERS.includes(by.get(p).shape)) s = p; return s; };
  const hidden = new Set(model.nodes.filter((n) => shownAs(n.id) !== n.id).map((n) => n.id));
  model.connections = connectionCounts(model.edges); // conditional rules count the connectors the file has, not the rerouted ones
  for (const n of model.nodes) if (n.collapsed && CONTAINERS.includes(n.shape) && !hidden.has(n.id)) {
    n.hiddenCount = model.nodes.filter((c) => hidden.has(c.id) && shownAs(c.id) === n.id).length;
    n.w = Math.min(n.w, COLLAPSED.w); n.h = COLLAPSED.h;
  }
  model.nodes = model.nodes.filter((n) => !hidden.has(n.id));
  model.edges = model.edges.filter((e) => (e.from === e.to ? !hidden.has(e.from) : shownAs(e.from) !== shownAs(e.to)))
    .map((e) => (hidden.has(e.from) || hidden.has(e.to) ? { ...e, from: shownAs(e.from), to: shownAs(e.to), fromPort: hidden.has(e.from) ? null : e.fromPort, toPort: hidden.has(e.to) ? null : e.toPort, via: null } : e));
  return hidden;
}

/* ---------- drawings: images and pen strokes (view only) ---------- */
/** the points of a pen path (M/L/C/S absolute, m/l/c/s relative; a curve counts by its end point), relative to the stroke's own @x,y */
export function penPoints(path) { return penPaths(path).flat(); }
const PEN_ARGS = { C: 3, S: 2 }; // coordinate pairs a curve segment takes: the last is its end point
const CURVE_STEPS = 8; // a cubic Bézier is read as this many points (its geometry: box, eraser, autoshape, exports)
/** the same points, one list per subpath (an M starts a new one); coordinates may be separated by a comma or spaces; a cubic curve is sampled */
export function penPaths(path) {
  // a scanner with sticky matches (no search, no nested quantifiers), so a hostile string is read in linear time
  const src = String(path), paths = [], NUM = /-?(?:\d+(?:\.\d*)?|\.\d+)/y, SEP = /\s*(?:,\s*)?/y;
  let cur = null, cmd = 'M', cx = 0, cy = 0, i = 0, ctl = []; // ctl: the control points of the curve segment in hand (absolute)
  let last2 = null; // the second control point of the previous segment when it was a curve, which `s` reflects
  while (i < src.length) {
    const ch = src[i];
    if (/[MmLlCcSs]/.test(ch)) { cmd = ch; ctl = []; i++; continue; }
    NUM.lastIndex = i; const mx = NUM.exec(src);
    if (!mx) { i++; continue; }
    SEP.lastIndex = i + mx[0].length; const ms = SEP.exec(src), j = SEP.lastIndex;
    NUM.lastIndex = j; const my = ms && NUM.exec(src);
    if (!my) { i += mx[0].length; continue; }
    i = j + my[0].length;
    const x = Number(mx[0]), y = Number(my[0]), up = cmd.toUpperCase(), n = PEN_ARGS[up], rel = cmd !== up;
    if (n) { // a relative curve measures all its pairs from where the segment starts
      ctl.push(rel ? [cx + x, cy + y] : [x, y]);
      if (ctl.length < n) continue;
      const prev = last2; // an `s` right after a curve reflects its second control point, else the current point
      const [c1, c2, e] = up === 'C' ? ctl : [prev ? [2 * cx - prev[0], 2 * cy - prev[1]] : [cx, cy], ctl[0], ctl[1]];
      if (!cur) { cur = []; paths.push(cur); }
      for (let t = 1; t < CURVE_STEPS; t++) { const u = t / CURVE_STEPS, v = 1 - u; cur.push([v * v * v * cx + 3 * v * v * u * c1[0] + 3 * v * u * u * c2[0] + u * u * u * e[0], v * v * v * cy + 3 * v * v * u * c1[1] + 3 * v * u * u * c2[1] + u * u * u * e[1]]); }
      cur.push([e[0], e[1]]); cx = e[0]; cy = e[1]; ctl = []; last2 = c2;
      continue;
    }
    last2 = null;
    if (cmd === up) { cx = x; cy = y; } else { cx += x; cy += y; }
    if (up === 'M' || !cur) { cur = []; paths.push(cur); }
    cur.push([cx, cy]);
    if (cmd === 'M') cmd = 'L'; else if (cmd === 'm') cmd = 'l';
  }
  return paths;
}
/** the box a drawing covers, in board coordinates */
export function drawingBox(d) {
  if (d.kind === 'image') return { x: d.x, y: d.y, w: d.w, h: d.h };
  const p = penPoints(d.src); if (!p.length) return { x: d.x, y: d.y, w: 0, h: 0 };
  const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]), sw = Number(d.style?.width) || 2;
  return { x: d.x + Math.min(...xs) - sw, y: d.y + Math.min(...ys) - sw, w: Math.max(...xs) - Math.min(...xs) + 2 * sw, h: Math.max(...ys) - Math.min(...ys) + 2 * sw };
}
/** Ramer–Douglas–Peucker: the points of a trace that keep it within `tolerance` of the original, as whole numbers */
export function simplifyTrace(points, tolerance) {
  const keep = new Array(points.length).fill(false); keep[0] = keep[points.length - 1] = true;
  const rdp = (a, b) => {
    let best = -1,
      bd = tolerance;
    const [x1, y1] = points[a],
      [x2, y2] = points[b],
      L = Math.hypot(x2 - x1, y2 - y1);
    for (let i = a + 1; i < b; i++) {
      const u = L < 1e-9 ? 0 : Math.max(0, Math.min(1, ((points[i][0] - x1) * (x2 - x1) + (points[i][1] - y1) * (y2 - y1)) / (L * L))),
        d = L < 1e-9 ? Math.hypot(points[i][0] - x1, points[i][1] - y1) : Math.hypot(points[i][0] - (x1 + (x2 - x1) * u), points[i][1] - (y1 + (y2 - y1) * u));
      if (d > bd) {
        bd = d;
        best = i;
      }
    } // the distance is to the segment (a reversal past an end counts), or to the start point for a loop that closes on it
    if (best >= 0) {
      keep[best] = true;
      rdp(a, best);
      rdp(best, b);
    }
  };
  if (points.length > 2) rdp(0, points.length - 1);
  return points.filter((_, i) => keep[i]).map(([x, y]) => [Math.round(x), Math.round(y)]);
}
/** a freehand trace (board coordinates) → a pen drawing's @x,y and compact path: fewer points, whole numbers, relative steps */
export function penFromTrace(points, tolerance = 1.5) {
  if (!points.length) return null;
  const pts = simplifyTrace(points, tolerance);
  const [ox, oy] = pts[0];
  let d = 'M0,0', px = ox, py = oy; const steps = [];
  for (const [x, y] of pts.slice(1)) { if (x === px && y === py) continue; steps.push(`${x - px},${y - py}`); px = x; py = y; }
  if (!steps.length) steps.push('0,0');
  d += ' l' + steps.join(' ');
  return { x: ox, y: oy, src: d };
}
/**
 * The same trace as a smooth curve (the pen of the canvas): simplified with Ramer–Douglas–Peucker, then a Catmull-Rom
 * spline through the kept points written as cubic Béziers: `c` for the first segment, `s` for the others (Catmull-Rom's
 * first control point is exactly the reflection of the previous second one), so a later segment costs two pairs.
 */
export function penCurveFromTrace(points, tolerance = 0.6) {
  if (!points.length) return null;
  const r = penCurveOf(points, tolerance);
  if (r.src.length <= PEN_MAX) return r;
  for (let t = Math.max(tolerance, 0.3) * 2; t < 64; t *= 2) { const c = penCurveOf(points, t); if (c.src.length <= PEN_MAX) return c; } // a very long stroke: coarser, so it still fits the file
  let pts = points, line = penFromTrace(pts, 8);
  while (line.src.length > PEN_MAX && pts.length > 2) { pts = pts.filter((_, i) => i % 2 === 0 || i === pts.length - 1); line = penFromTrace(pts, 8); } // last resort: fewer samples until it fits
  return line;
}
const PEN_MAX = 19000; // the ops refuse a pen path over 20000 characters
function penCurveOf(points, tolerance) {
  const pts = simplifyTrace(points, tolerance).filter((p, i, a) => !i || p[0] !== a[i - 1][0] || p[1] !== a[i - 1][1]);
  const [ox, oy] = pts[0];
  if (pts.length < 3) return { x: ox, y: oy, src: 'M0,0 l' + (pts.length > 1 ? `${pts[1][0] - ox},${pts[1][1] - oy}` : '0,0') };
  const at = (i) => pts[Math.min(pts.length - 1, Math.max(0, i))], R = Math.round;
  let d = 'M0,0';
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = at(i - 1), p1 = pts[i], p2 = pts[i + 1], p3 = at(i + 2);
    const c2 = `${R(p2[0] - (p3[0] - p1[0]) / 6 - p1[0])},${R(p2[1] - (p3[1] - p1[1]) / 6 - p1[1])}`, e = `${p2[0] - p1[0]},${p2[1] - p1[1]}`;
    d += i === 0 ? ` c${R((p2[0] - p0[0]) / 6)},${R((p2[1] - p0[1]) / 6)} ${c2} ${e}` : `${i === 1 ? ' s' : ' '}${c2} ${e}`;
  }
  return { x: ox, y: oy, src: d.replace(/ -/g, '-') }; // a minus sign already separates two numbers
}

/* ---------- sequence diagrams: connectors between lifelines are messages, in code order, top to bottom ---------- */
const RETURNS = new Set(['-->>', '-->', '..>']);
export const SEQ = { head: 44, first: 36, step: 40, self: 20, bar: 10 };
/**
 * Lay out the messages of a (drawn) model in place: each connector between two lifelines gets `seq` {y, dx1, dx2},
 * lifelines grow to hold the messages, and the activation bars are returned as [{ id, x, y, h }]. A call (any message to another lifeline
 * that is not a return) activates the receiver; a return (`-->>`, `-->`, `..>`) ends the sender's latest activation.
 */
export function applySequence(model) {
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  const isLife = (id) => byId.get(id)?.shape === 'lifeline' && byId.get(id).x != null;
  const msgs = model.edges.filter((e) => isLife(e.from) && isLife(e.to));
  model.seq = null;
  if (!msgs.length) return [];
  const lives = [...new Set(msgs.flatMap((e) => [e.from, e.to]))].map((id) => byId.get(id));
  const top = Math.max(...lives.map((n) => n.y));
  const st = structureOf(model), N = msgs.length;
  const explicit = (model.directives || []).some((d) => d.w === 'activate' || d.w === 'deactivate');
  // room for the frames: a header above the first message of a fragment, a divider above an operand, a foot below the last
  const opens = new Map(), closes = new Map(), branchAt = new Map();
  st.fragments.forEach((f) => { (opens.get(f.from) || opens.set(f.from, []).get(f.from)).push(f); (closes.get(f.to) || closes.set(f.to, []).get(f.to)).unshift(f); for (const b of f.branches) (branchAt.get(b.at) || branchAt.set(b.at, []).get(b.at)).push(b); });
  const cnt = (m, n) => (m.get(n) || []).length;
  const ys = [0];
  let y = top + SEQ.head + SEQ.first;
  for (let n = 1; n <= N; n++) {
    const e = msgs[n - 1];
    y += cnt(opens, n) * FRAME.top + cnt(branchAt, n) * FRAME.branch + (closes.get(n - 1) || []).filter((f) => f.to < f.from).length * (SEQ.step + FRAME.bottom);
    ys[n] = y;
    y += SEQ.step + (e.from === e.to ? SEQ.self : 0) + cnt(closes, n) * FRAME.bottom;
  }
  ys[N + 1] = y + cnt(branchAt, N + 1) * FRAME.branch + cnt(opens, N + 1) * FRAME.top; // a branch or an empty fragment after the last message
  y = ys[N + 1] + ((closes.get(N) || []).some((f) => f.to < f.from) ? SEQ.step : 0);
  const open = new Map(), bars = [];
  const lastY = ys[N] + (msgs[N - 1].from === msgs[N - 1].to ? SEQ.self : 0);
  const end = Math.max(y - SEQ.step + 16, lastY + 16);
  if (explicit) {
    for (const a of st.activations) if (isLife(a.id)) bars.push({ id: a.id, y0: ys[a.from], y1: Math.max(ys[a.from] + 16, a.to != null ? ys[a.to] : end) });
  } else {
    msgs.forEach((e, i) => {
      if (RETURNS.has(e.op)) { const s = open.get(e.from); if (s?.length) bars.push({ id: e.from, y0: s.pop(), y1: ys[i + 1] }); }
      else if (e.from !== e.to) (open.get(e.to) || open.set(e.to, []).get(e.to)).push(ys[i + 1]); // a message to itself draws a loop, no new bar
    });
    for (const [id, s] of open) for (const y0 of s) bars.push({ id, y0, y1: Math.max(y0 + 16, end) });
  }
  const active = (id, at) => bars.some((b) => b.id === id && at >= b.y0 && at <= b.y1);
  const marks = [];
  msgs.forEach((e, i) => {
    const a = byId.get(e.from), b = byId.get(e.to), sign = b.x + b.w / 2 >= a.x + a.w / 2 ? 1 : -1, my = ys[i + 1];
    e.seq = { y: my, dx1: active(e.from, my) ? sign * SEQ.bar / 2 : 0, dx2: active(e.to, my + (e.from === e.to ? SEQ.self : 0)) ? -sign * SEQ.bar / 2 : 0 };
    if (st.autonumber && i + 1 >= st.autonumber.from) { const n = st.autonumber.start + i + 1 - st.autonumber.from; e.seq.n = n; marks.push({ x: a.x + a.w / 2 + sign * 14, y: my - 10, n }); }
  });
  // frames: from the first to the last message inside, across the lifelines they use; nested ones sit inside
  const frames = [];
  for (const f of st.fragments) {
    const inner = msgs.slice(f.from - 1, f.to), used = (inner.length ? inner : msgs).flatMap((e) => [byId.get(e.from), byId.get(e.to)]);
    const cx = used.map((n) => n.x + n.w / 2), self = inner.some((e) => e.from === e.to) ? SEQ.self * 2 : 0;
    const k = (opens.get(f.from) || []).indexOf(f), n0 = cnt(opens, f.from);
    const k2 = (closes.get(f.to) || []).indexOf(f);
    const empty = f.to < f.from;
    const y0 = ys[f.from] - (n0 - k) * FRAME.top + 6, lastB = f.branches.length ? ys[Math.max(...f.branches.map((b) => b.at))] : 0;
    const y1 = empty ? y0 + SEQ.step : Math.max(ys[f.to] + SEQ.step / 2 - 6 + (k2 < 0 ? 0 : k2) * FRAME.bottom, lastB + SEQ.step / 2);
    const inset = f.depth * 6;
    frames.push({
      kind: f.kind,
      label: f.label,
      x: Math.min(...cx) - FRAME.pad * 2 + inset,
      y: y0,
      w: Math.max(...cx) - Math.min(...cx) + FRAME.pad * 4 + self - inset * 2,
      h: Math.max(20, y1 - y0),
      branches: f.branches.map((b) => ({ word: b.word, label: b.label, y: ys[b.at] - FRAME.branch + 6 })),
    });
  }
  model.seq = { frames, marks };
  for (const n of lives) n.h = Math.max(n.h, end + 24 - n.y);
  return bars.map((b) => { const n = byId.get(b.id); return { id: b.id, x: n.x + n.w / 2 - SEQ.bar / 2, y: b.y0, w: SEQ.bar, h: b.y1 - b.y0 }; });
}
/** the frames and message numbers applySequence worked out, as SVG: `under` goes behind the connectors, `over` on top */
export function seqSvg(model) {
  const s = model.seq; if (!s) return { under: '', over: '', boxes: [] };
  const r = (v) => Math.round(v * 10) / 10;
  const under = s.frames.map((f) => {
    const head = f.kind, tw = head.length * 7 + 14;
    return `<g class="b-seq-frame"><rect class="b-line" fill="none" x="${r(f.x)}" y="${r(f.y)}" width="${r(f.w)}" height="${r(f.h)}"/>`
      + `<path class="b-shape" d="M${r(f.x)},${r(f.y)} h${tw} v${FRAME.tab - 6} l-6,6 h${-(tw - 6)} z"/>`
      + `<text class="b-text" x="${r(f.x + 6)}" y="${r(f.y + 13)}" font-size="11" font-weight="600">${esc(head)}</text>`
      + (f.label ? `<text class="b-text b-muted" x="${r(f.x + tw + 8)}" y="${r(f.y + 14)}" font-size="11">[${esc(f.label)}]</text>` : '')
      + f.branches.map((b) => `<path class="b-line b-dash" d="M${r(f.x)},${r(b.y)} h${r(f.w)}"/>${b.label ? `<text class="b-text b-muted" x="${r(f.x + 8)}" y="${r(b.y + 14)}" font-size="11">[${esc(b.label)}]</text>` : ''}`).join('')
      + '</g>';
  }).join('');
  const over = s.marks.map((m) => `<g class="b-seq-n"><circle class="b-shape" cx="${r(m.x)}" cy="${r(m.y)}" r="8"/><text class="b-text" x="${r(m.x)}" y="${r(m.y + 3.5)}" text-anchor="middle" font-size="10">${m.n}</text></g>`).join('');
  // what the text of a long label needs, so an export or embed does not cut it
  const boxes = s.frames.map((f) => ({ x: f.x, y: f.y, w: Math.max(f.w, f.kind.length * 7 + 22 + (f.label ? f.label.length * 6.5 + 12 : 0), ...f.branches.map((b) => b.label.length * 6.5 + 22)), h: f.h + 16 }));
  return { under, over, boxes };
}
/* ---------- obstacle-aware orthogonal routing: a sparse grid from the shapes' sides, A* with a cost per bend ---------- */
const inside = (p, q) => p.x >= q.x && p.y >= q.y && p.x + p.w <= q.x + q.w && p.y + p.h <= q.y + q.h;
/** the shapes a connector from a to b must not cross: not its ends, nor a shape an end sits in (or that sits in one) */
export function blockers(a, b, obstacles) {
  return obstacles.filter((o) => o.id !== a.id && o.id !== b.id && o !== a && o !== b && !inside(a, o) && !inside(b, o) && !inside(o, a) && !inside(o, b));
}
// does the axis-aligned segment p→q pass through the inside of box o (grown by m)?
function segHits(p, q, o, m) {
  const x0 = o.x - m, y0 = o.y - m, x1 = o.x + o.w + m, y1 = o.y + o.h + m;
  if (p[1] === q[1]) return p[1] > y0 && p[1] < y1 && Math.max(p[0], q[0]) > x0 && Math.min(p[0], q[0]) < x1;
  if (p[0] === q[0]) return p[0] > x0 && p[0] < x1 && Math.max(p[1], q[1]) > y0 && Math.min(p[1], q[1]) < y1;
  return false;
}
export function pathHits(pts, boxes, m = 0) {
  for (let i = 1; i < pts.length; i++) for (const o of boxes) if (segHits(pts[i - 1], pts[i], o, m)) return true;
  return false;
}
const STEP = [[1, 0], [0, 1], [-1, 0], [0, -1]], BEND = 40, MARGIN = 12;
/**
 * A path from s to t (the lead-out points beside the ports) that keeps MARGIN away from every box, with as few bends as
 * the length allows; p1 and p2 are the port points. Returns the whole point list, or null when there is no way through.
 */
export function routeAround(p1, s, t, p2, fp, tp, boxes) {
  const pad = 200, wx0 = Math.min(s[0], t[0]) - pad, wx1 = Math.max(s[0], t[0]) + pad, wy0 = Math.min(s[1], t[1]) - pad, wy1 = Math.max(s[1], t[1]) + pad;
  const near = boxes.filter((o) => o.x < wx1 && o.x + o.w > wx0 && o.y < wy1 && o.y + o.h > wy0);
  const xs = [...new Set([s[0], t[0], wx0, wx1, ...near.flatMap((o) => [o.x - MARGIN, o.x + o.w + MARGIN])])].sort((u, v) => u - v);
  const ys = [...new Set([s[1], t[1], wy0, wy1, ...near.flatMap((o) => [o.y - MARGIN, o.y + o.h + MARGIN])])].sort((u, v) => u - v);
  const W = xs.length, H = ys.length, at = (i, j) => [xs[i], ys[j]];
  const free = (i, j) => !near.some((o) => xs[i] > o.x - MARGIN && xs[i] < o.x + o.w + MARGIN && ys[j] > o.y - MARGIN && ys[j] < o.y + o.h + MARGIN);
  const si = xs.indexOf(s[0]), sj = ys.indexOf(s[1]), ti = xs.indexOf(t[0]), tj = ys.indexOf(t[1]);
  const dirOf = { right: 0, bottom: 1, left: 2, top: 3 }, sd = dirOf[fp], td = (dirOf[tp] + 2) % 4; // arrive moving into the port
  const key = (i, j, d) => (j * W + i) * 4 + d;
  const g = new Map(), from = new Map(), heap = [];
  const push = (f, k) => { heap.push([f, k]); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
  const pop = () => {
    const top = heap[0],
      last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let c = 0;
      for (;;) {
        const l = 2 * c + 1,
          r = l + 1;
        let m = c;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === c) break;
        [heap[m], heap[c]] = [heap[c], heap[m]];
        c = m;
      }
    }
    return top;
  };
  const h = (i, j) => Math.abs(xs[i] - t[0]) + Math.abs(ys[j] - t[1]);
  const k0 = key(si, sj, sd); g.set(k0, 0); push(h(si, sj), k0);
  let goal = null, budget = 20000;
  while (heap.length && budget--) {
    const [, k] = pop(); const d = k % 4, cell = (k - d) / 4, i = cell % W, j = (cell - i) / W, gk = g.get(k);
    if (i === ti && j === tj) { goal = k; if (d === td) break; continue; }
    for (let nd = 0; nd < 4; nd++) {
      if (nd === (d + 2) % 4) continue; // no turning back
      const ni = i + STEP[nd][0], nj = j + STEP[nd][1];
      if (ni < 0 || nj < 0 || ni >= W || nj >= H || !free(ni, nj)) continue;
      if (near.some((o) => segHits(at(i, j), at(ni, nj), o, MARGIN - 1))) continue;
      const nk = key(ni, nj, nd), cost = gk + Math.abs(xs[ni] - xs[i]) + Math.abs(ys[nj] - ys[j]) + (nd !== d ? BEND : 0) + (ni === ti && nj === tj && nd !== td ? BEND : 0);
      if (cost < (g.get(nk) ?? Infinity)) { g.set(nk, cost); from.set(nk, k); push(cost + h(ni, nj), nk); }
    }
  }
  if (goal == null) return null;
  const cells = []; for (let k = goal; k != null; k = from.get(k)) { const d = k % 4, c = (k - d) / 4; cells.unshift(at(c % W, (c - (c % W)) / W)); }
  const out = [p1, ...cells, p2].filter((p, i, a) => i === 0 || p[0] !== a[i - 1][0] || p[1] !== a[i - 1][1]);
  return out.filter((p, i, a) => i === 0 || i === a.length - 1 || !((a[i - 1][0] === p[0] && p[0] === a[i + 1][0]) || (a[i - 1][1] === p[1] && p[1] === a[i + 1][1])));
}
/** the points a connector is edited by: where it leaves a, its waypoints, where it enters b */
export function edgeAnchors(a, b, e) {
  if (e.via?.length) {
    const pt = (p) => ({ x: p[0], y: p[1], w: 0, h: 0 });
    const [fp] = pickPorts(a, pt(e.via[0]), { fromPort: e.fromPort }), [, tp] = pickPorts(pt(e.via.at(-1)), b, { toPort: e.toPort });
    return [portAt(a, fp), ...e.via.map((p) => [p[0], p[1]]), portAt(b, tp)];
  }
  const [fp, tp] = pickPorts(a, b, e);
  return [portAt(a, fp), portAt(b, tp)];
}
/** the waypoint index a new point at p goes to: the segment of `pts` (anchors) nearest p */
export function waypointIndex(pts, p) {
  let best = 0, bd = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[i + 1], dx = x2 - x1, dy = y2 - y1, l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((p[0] - x1) * dx + (p[1] - y1) * dy) / l)) : 0;
    const d = Math.hypot(p[0] - (x1 + t * dx), p[1] - (y1 + t * dy));
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}
/** the length of a polyline, and the point `t` (0 to 1) of the way along it with the direction there */
export function pointAlong(line, t) {
  const lens = line.slice(1).map((p, i) => Math.hypot(p[0] - line[i][0], p[1] - line[i][1])), total = lens.reduce((x, y) => x + y, 0);
  let want = Math.max(0, Math.min(1, t)) * total;
  for (let i = 0; i < lens.length; i++) {
    if (want <= lens[i] || i === lens.length - 1) {
      const k = lens[i] ? Math.min(1, want / lens[i]) : 0, [x1, y1] = line[i], [x2, y2] = line[i + 1];
      return { x: Math.round((x1 + (x2 - x1) * k) * 100) / 100, y: Math.round((y1 + (y2 - y1) * k) * 100) / 100, dx: lens[i] ? (x2 - x1) / lens[i] : 1, dy: lens[i] ? (y2 - y1) / lens[i] : 0 };
    }
    want -= lens[i];
  }
  return { x: line[0][0], y: line[0][1], dx: 1, dy: 0 };
}
/** the fraction (0 to 1, to 3 places) of a polyline's length where the point nearest p lies: where a dragged label lands */
export function nearestAlong(line, p) {
  const lens = line.slice(1).map((q, i) => Math.hypot(q[0] - line[i][0], q[1] - line[i][1])), total = lens.reduce((x, y) => x + y, 0) || 1;
  let best = 0, bd = Infinity, run = 0;
  for (let i = 0; i < lens.length; i++) {
    const [x1, y1] = line[i], [x2, y2] = line[i + 1], dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
    const k = l2 ? Math.max(0, Math.min(1, ((p[0] - x1) * dx + (p[1] - y1) * dy) / l2)) : 0, d = Math.hypot(p[0] - (x1 + k * dx), p[1] - (y1 + k * dy));
    if (d < bd) { bd = d; best = (run + k * lens[i]) / total; }
    run += lens[i];
  }
  return Math.round(best * 1000) / 1000;
}
const HOP = 6;
/** where a polyline crosses earlier ones at a right angle, away from corners: segment index → hop centres, in travel order (line jumps) */
function hopsOver(line, prior) {
  const out = new Map(), axis = (p, q) => (p[1] === q[1] && p[0] !== q[0] ? 'h' : p[0] === q[0] && p[1] !== q[1] ? 'v' : null);
  const edge = HOP + 10;
  for (let i = 0; i < line.length - 1; i++) {
    const p = line[i], q = line[i + 1], ax = axis(p, q); if (!ax) continue;
    const len = Math.abs(ax === 'h' ? q[0] - p[0] : q[1] - p[1]), hits = [];
    for (const other of prior) for (let j = 0; j < other.length - 1; j++) {
      const u = other[j], v = other[j + 1], bx = axis(u, v); if (!bx || bx === ax) continue;
      const [hx, hy] = ax === 'h' ? [u[0], p[1]] : [p[0], u[1]]; // where the two lines would meet
      const along = ax === 'h' ? Math.abs(hx - p[0]) : Math.abs(hy - p[1]), sameDir = ax === 'h' ? (hx - p[0]) * (q[0] - p[0]) >= 0 : (hy - p[1]) * (q[1] - p[1]) >= 0;
      const inOther = ax === 'h' ? hy > Math.min(u[1], v[1]) && hy < Math.max(u[1], v[1]) : hx > Math.min(u[0], v[0]) && hx < Math.max(u[0], v[0]);
      if (sameDir && inOther && along > edge && along < len - edge) hits.push([hx, hy, along]);
    }
    hits.sort((m, n) => m[2] - n[2]);
    const kept = hits.filter((h, k) => !k || h[2] - hits[k - 1][2] > 2 * HOP + 2); // two crossings too close for two hops give one
    if (kept.length) out.set(i, kept.map((h) => [h[0], h[1]]));
  }
  return out;
}
/** a polyline as a path: corners rounded when `round`, and a hop (a small half circle) over each crossing in `hops` */
function polyD(clean, hops, round) {
  let d = `M${clean[0]}`;
  const seg = (k, ex, ey) => {
    const hs = hops?.get(k); if (!hs) return ` L${ex},${ey}`;
    const [px, py] = clean[k], [qx, qy] = clean[k + 1], l = Math.hypot(qx - px, qy - py) || 1, ux = (qx - px) / l, uy = (qy - py) / l, sweep = ux > 0 || uy > 0 ? 1 : 0;
    return hs.map(([hx, hy]) => ` L${hx - ux * HOP},${hy - uy * HOP} A${HOP},${HOP} 0 0 ${sweep} ${hx + ux * HOP},${hy + uy * HOP}`).join('') + ` L${ex},${ey}`;
  };
  for (let i = 1; i < clean.length - 1; i++) {
    const [px, py] = clean[i - 1], [cx, cy] = clean[i], [nx, ny] = clean[i + 1];
    if (!round) { d += seg(i - 1, cx, cy); continue; }
    const r = 8, d1 = Math.min(r, Math.hypot(cx - px, cy - py) / 2), d2 = Math.min(r, Math.hypot(nx - cx, ny - cy) / 2);
    const u1 = [(cx - px) / (Math.hypot(cx - px, cy - py) || 1), (cy - py) / (Math.hypot(cx - px, cy - py) || 1)];
    const u2 = [(nx - cx) / (Math.hypot(nx - cx, ny - cy) || 1), (ny - cy) / (Math.hypot(nx - cx, ny - cy) || 1)];
    d += seg(i - 1, cx - u1[0] * d1, cy - u1[1] * d1) + ` Q${cx},${cy} ${cx + u2[0] * d2},${cy + u2[1] * d2}`;
  }
  return d + seg(clean.length - 2, clean[clean.length - 1][0], clean[clean.length - 1][1]);
}
/**
 * The path of a connector: `d`, the label spot `mid`, and `line`, the polyline it follows (`exact` when `d` is that polyline,
 * so the others can hop over it). `prior` holds the polylines of the connectors drawn before this one: with style `jumps`
 * this connector hops over each one it crosses at a right angle. A `labelAt` (0 to 1) moves `mid` along `line`.
 */
export function edgePath(a, b, e, obstacles, prior) {
  const r = edgePathBase(a, b, e, obstacles, prior);
  if (e.labelAt != null && r.line) { const q = pointAlong(r.line, e.labelAt); r.mid = [q.x, q.y]; }
  return r;
}
function edgePathBase(a, b, e, obstacles, prior) {
  if (e.seq) { // a message: a horizontal line between the lifelines, or a small loop back to the same one
    const { y, dx1, dx2 } = e.seq, x1 = a.x + a.w / 2 + dx1, x2 = b.x + b.w / 2;
    if (a === b || a.id === b.id) { const x = x1 + (dx1 ? 0 : SEQ.bar / 2), r = x + 36; return { d: `M${x},${y} H${r} V${y + SEQ.self} H${x2 + SEQ.bar / 2}`, mid: [(x + r) / 2, y - 12], line: [[x, y], [r, y], [r, y + SEQ.self], [x2 + SEQ.bar / 2, y + SEQ.self]] }; }
    return { d: `M${x1},${y} H${x2 + dx2}`, mid: [(x1 + x2) / 2, y - 12], line: [[x1, y], [x2 + dx2, y]] };
  }
  const [fp0, tp0] = pickPorts(a, b, e);
  const [x1, y1] = portAt(a, fp0), [x2, y2] = portAt(b, tp0), fp = sideOf(a, fp0), tp = sideOf(b, tp0);
  const route = e.style.route || 'orthogonal';
  const jumpy = !!e.style.jumps && prior?.length;
  if (e.via?.length) {
    // waypoints: straight segments through each point, leaving and entering on the sides facing the first and last point
    const pt = (p) => ({ x: p[0], y: p[1], w: 0, h: 0 });
    const [fp2] = pickPorts(a, pt(e.via[0]), { fromPort: e.fromPort }), [, tp2] = pickPorts(pt(e.via.at(-1)), b, { toPort: e.toPort });
    const pts = [portAt(a, fp2), ...e.via, portAt(b, tp2)];
    const k = Math.floor((pts.length - 1) / 2);
    const hops = jumpy ? hopsOver(pts, prior) : null;
    return { d: hops?.size ? polyD(pts, hops, false) : 'M' + pts.map((p) => p.join(',')).join(' L'), mid: [(pts[k][0] + pts[k + 1][0]) / 2, (pts[k][1] + pts[k + 1][1]) / 2], line: pts, exact: true };
  }
  if (a === b) {
    const x = a.x + a.w,
      y = a.y + a.h / 2;
    return {
      d: `M${x},${y - 12} C${x + 60},${y - 60} ${x + 60},${y + 60} ${x},${y + 12}`,
      mid: [x + 45, y],
      line: Array.from({ length: 17 }, (_, i) => {
        const t = i / 16,
          u = 1 - t,
          c = [
            [x, y - 12],
            [x + 60, y - 60],
            [x + 60, y + 60],
            [x, y + 12],
          ];
        return [0, 1].map((k) => Math.round((u * u * u * c[0][k] + 3 * u * u * t * c[1][k] + 3 * u * t * t * c[2][k] + t * t * t * c[3][k]) * 100) / 100);
      }),
    };
  }
  if (route === 'straight') { const line = [[x1, y1], [x2, y2]], hops = jumpy ? hopsOver(line, prior) : null; return { d: hops?.size ? polyD(line, hops, false) : `M${x1},${y1} L${x2},${y2}`, mid: [(x1 + x2) / 2, (y1 + y2) / 2], line, exact: true }; }
  if (route === 'curved') {
    const k = Math.max(40, Math.hypot(x2 - x1, y2 - y1) / 3);
    const c1 = [x1 + DIR[fp][0] * k, y1 + DIR[fp][1] * k], c2 = [x2 + DIR[tp][0] * k, y2 + DIR[tp][1] * k];
    const line = Array.from({ length: 17 }, (_, i) => {
      const t = i / 16,
        u = 1 - t;
      return [
        Math.round((u * u * u * x1 + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * x2) * 100) / 100,
        Math.round((u * u * u * y1 + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * y2) * 100) / 100,
      ];
    });
    return { d: `M${x1},${y1} C${c1} ${c2} ${x2},${y2}`, mid: [(x1 + 3 * c1[0] + 3 * c2[0] + x2) / 8, (y1 + 3 * c1[1] + 3 * c2[1] + y2) / 8], line };
  }
  // orthogonal with a little lead-out from each port
  const L = 20;
  const s = [x1 + DIR[fp][0] * L, y1 + DIR[fp][1] * L], t = [x2 + DIR[tp][0] * L, y2 + DIR[tp][1] * L];
  const pts = [[x1, y1], s];
  const horiz = fp === 'left' || fp === 'right';
  if (horiz && (tp === 'left' || tp === 'right')) { const mx = (s[0] + t[0]) / 2; pts.push([mx, s[1]], [mx, t[1]]); }
  else if (!horiz && (tp === 'top' || tp === 'bottom')) { const my = (s[1] + t[1]) / 2; pts.push([s[0], my], [t[0], my]); }
  else if (horiz) pts.push([t[0], s[1]]); else pts.push([s[0], t[1]]);
  pts.push(t, [x2, y2]);
  let clean = pts.filter((p, i) => i === 0 || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]);
  // shapes in the way: route around them (the simple path is kept when it is clear)
  if (obstacles?.length) {
    const avoid = blockers(a, b, obstacles);
    if (avoid.length && pathHits(clean, avoid, 2)) { const r = routeAround(clean[0], s, t, clean.at(-1), fp, tp, avoid); if (r) clean = r; }
  }
  const d = polyD(clean, jumpy ? hopsOver(clean, prior) : null, true);
  // label at the middle of the longest segment
  let best = 0, mid = [(x1 + x2) / 2, (y1 + y2) / 2];
  for (let i = 1; i < clean.length; i++) { const l = Math.hypot(clean[i][0] - clean[i - 1][0], clean[i][1] - clean[i - 1][1]); if (l > best) { best = l; mid = [(clean[i][0] + clean[i - 1][0]) / 2, (clean[i][1] + clean[i - 1][1]) / 2]; } }
  return { d, mid, pts: clean, line: clean, exact: true };
}

/* ---------- shape outlines (SVG markup inside a group translated to x,y) ---------- */
export function shapeSvg(n, cls = 'b-shape') {
  const ic = n.shape !== ICON_SHAPE && iconOf(n);
  return shapeBody(n, cls) + (ic ? iconGlyph(ic, 6, 6, 16) : '');
}
function shapeBody(n, cls) {
  const { w, h } = n; const s = n.style;
  const a = `class="${cls}"${s.fill ? ` style="fill:${s.fill}"` : ''}`;
  const r = (x, y, ww, hh, rx = 0) => `<rect ${a} x="${x}" y="${y}" width="${ww}" height="${hh}" rx="${rx}"/>`;
  const p = (d) => `<path ${a} d="${d}"/>`;
  const line = (d) => `<path class="b-line" d="${d}"/>`;
  switch (n.shape) {
    case ICON_SHAPE: {
      // the glyph fills the box (square, centred); an unknown or missing name draws a dashed frame; an invisible rect keeps the whole box clickable
      const ic = iconOf(n),
        hit = `<rect class="b-shape" style="fill:transparent;stroke:none" width="${w}" height="${h}"/>`,
        k = Math.min(w, h);
      return ic ? hit + iconGlyph(ic, (w - k) / 2, (h - k) / 2, k) : `${hit}<rect class="b-image-wait" width="${w}" height="${h}"/>`;
    }
    case CUSTOM_SHAPE: {
      // the picture fills the box; until it loads (or with no valid svg) a dashed frame stands in; an invisible rect keeps the whole box clickable
      const src = customSvgSrc(n);
      const hit = `<rect class="b-shape" style="fill:transparent;stroke:none" width="${w}" height="${h}"/>`;
      return src && n.href !== ''
        ? `${hit}<image class="b-image" href="${String(n.href ?? src)
            .replace(/&/g, '&amp;')
            .replace(/"/g, '&quot;')
            .replace(/</g, '&lt;')}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid meet"/>`
        : `${hit}<rect class="b-image-wait" width="${w}" height="${h}"/>`;
    }
    case 'rect':
    case 'predefined':
    case 'class':
    case 'interface':
    case 'table':
    case 'lifeline': {
      if (n.shape === 'predefined') return r(0, 0, w, h) + line(`M12,0 V${h} M${w - 12},0 V${h}`);
      if (n.shape === 'lifeline') return r(0, 0, w, 44, 4) + `<path class="b-line b-dash" d="M${w / 2},44 V${h}"/>`;
      return r(0, 0, w, h, s.rounded ? 10 : 0);
    }
    case 'rounded':
    case 'state':
    case 'activity':
      return r(0, 0, w, h, Math.min(h / 2, n.shape === 'rounded' ? 12 : 18));
    case 'terminator':
      return r(0, 0, w, h, h / 2);
    case 'ellipse':
    case 'usecase':
      return `<ellipse ${a} cx="${w / 2}" cy="${h / 2}" rx="${w / 2}" ry="${h / 2}"/>`;
    case 'circle':
    case 'connector':
      return `<ellipse ${a} cx="${w / 2}" cy="${h / 2}" rx="${w / 2}" ry="${h / 2}"/>`;
    case 'initial':
      return `<circle class="b-fill-ink" cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) / 2}"/>`;
    case 'final':
      return `<circle ${a} cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) / 2}"/><circle class="b-fill-ink" cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) / 2 - 6}"/>`;
    case 'diamond':
      return p(`M${w / 2},0 L${w},${h / 2} L${w / 2},${h} L0,${h / 2}Z`);
    case 'task':
      return r(0, 0, w, h, 10);
    case 'event-start':
    case 'event-intermediate':
    case 'event-end': {
      const cx = w / 2,
        cy = h / 2,
        rr = Math.min(w, h) / 2;
      // an end event has a thick edge, an intermediate one a double edge
      if (n.shape === 'event-end')
        return `<circle class="${cls}" style="${s.fill ? `fill:${s.fill};` : ''}stroke-width:3.5" cx="${cx}" cy="${cy}" r="${rr - 1.5}"/>`;
      return (
        `<circle ${a} cx="${cx}" cy="${cy}" r="${rr}"/>` +
        (n.shape === 'event-intermediate' ? `<circle class="b-line" cx="${cx}" cy="${cy}" r="${Math.max(1, rr - 4)}"/>` : '')
      );
    }
    case 'gateway':
    case 'gateway-parallel':
    case 'gateway-inclusive': {
      const d = p(`M${w / 2},0 L${w},${h / 2} L${w / 2},${h} L0,${h / 2}Z`),
        cx = w / 2,
        cy = h / 2,
        k = Math.min(w, h) * 0.2;
      if (n.shape === 'gateway-inclusive') return d + `<circle class="b-line" style="stroke-width:2.5" cx="${cx}" cy="${cy}" r="${k}"/>`;
      // the marker: X for exclusive, + for parallel
      return (
        d +
        `<path class="b-line" style="stroke-width:3" d="${n.shape === 'gateway' ? `M${cx - k},${cy - k} L${cx + k},${cy + k} M${cx + k},${cy - k} L${cx - k},${cy + k}` : `M${cx},${cy - k * 1.3} V${cy + k * 1.3} M${cx - k * 1.3},${cy} H${cx + k * 1.3}`}"/>`
      );
    }
    case 'triangle':
      return p(`M${w / 2},0 L${w},${h} L0,${h}Z`);
    case 'hexagon':
      return p(`M${w * 0.22},0 H${w * 0.78} L${w},${h / 2} L${w * 0.78},${h} H${w * 0.22} L0,${h / 2}Z`);
    case 'parallelogram':
      return p(`M${w * 0.18},0 H${w} L${w * 0.82},${h} H0Z`);
    case 'trapezoid':
      return p(`M${w * 0.18},0 H${w * 0.82} L${w},${h} H0Z`);
    case 'manual':
      return p(`M0,${h * 0.28} L${w},0 V${h} H0Z`);
    case 'delay':
      return p(`M0,0 H${w - h / 2} A${h / 2},${h / 2} 0 0 1 ${w - h / 2},${h} H0Z`);
    case 'offpage':
      return p(`M0,0 H${w} V${h * 0.6} L${w / 2},${h} L0,${h * 0.6}Z`);
    case 'step':
      return p(`M0,0 H${w - h / 2} L${w},${h / 2} L${w - h / 2},${h} H0 L${h / 2},${h / 2}Z`);
    case 'cross': {
      const t = Math.min(w, h) / 3;
      return p(
        `M${(w - t) / 2},0 h${t} v${(h - t) / 2} h${(w - t) / 2} v${t} h-${(w - t) / 2} v${(h - t) / 2} h-${t} v-${(h - t) / 2} h-${(w - t) / 2} v-${t} h${(w - t) / 2}Z`,
      );
    }
    case 'star': {
      let d = '';
      for (let i = 0; i < 10; i++) {
        const ang = -Math.PI / 2 + (i * Math.PI) / 5,
          rr = i % 2 ? 0.4 : 1;
        d += `${i ? 'L' : 'M'}${w / 2 + ((Math.cos(ang) * w) / 2) * rr},${h / 2 + ((Math.sin(ang) * h) / 2) * rr} `;
      }
      return p(d + 'Z');
    }
    case 'cloud':
      return p(
        `M${w * 0.25},${h * 0.8} C${w * 0.02},${h * 0.8} ${w * 0.02},${h * 0.42} ${w * 0.24},${h * 0.42} C${w * 0.24},${h * 0.12} ${w * 0.6},${h * 0.05} ${w * 0.66},${h * 0.32} C${w * 0.95},${h * 0.22} ${w * 1.02},${h * 0.62} ${w * 0.8},${h * 0.8}Z`,
      );
    case 'cylinder': {
      const e = Math.min(14, h * 0.15);
      return p(`M0,${e} A${w / 2},${e} 0 0 1 ${w},${e} V${h - e} A${w / 2},${e} 0 0 1 0,${h - e}Z`) + line(`M0,${e} A${w / 2},${e} 0 0 0 ${w},${e}`);
    }
    case 'document':
      return p(`M0,0 H${w} V${h * 0.84} C${w * 0.75},${h * 0.66} ${w * 0.25},${h * 1.04} 0,${h * 0.86}Z`);
    case 'note':
      return p(`M0,0 H${w - 18} L${w},18 V${h} H0Z`) + line(`M${w - 18},0 V18 H${w}`);
    case 'callout':
      return p(`M0,0 H${w} V${h * 0.72} H${w * 0.42} L${w * 0.24},${h} L${w * 0.26},${h * 0.72} H0Z`);
    case 'cube': {
      const d = 14;
      return p(`M0,${d} L${d},0 H${w} V${h - d} L${w - d},${h} H0Z`) + line(`M0,${d} H${w - d} V${h} M${w - d},${d} L${w},0`);
    }
    case 'text':
      return `<rect class="b-hit" x="0" y="0" width="${w}" height="${h}"/>`;
    case 'actor': {
      const hr = Math.min(w, h) * 0.22;
      return (
        `<rect class="b-hit" x="0" y="0" width="${w}" height="${h}"/><circle ${a} cx="${w / 2}" cy="${hr + 1}" r="${hr}"/>` +
        line(`M${w / 2},${hr * 2 + 1} V${h * 0.62} M0,${h * 0.38} H${w} M${w / 2},${h * 0.62} L${w * 0.1},${h} M${w / 2},${h * 0.62} L${w * 0.9},${h}`)
      );
    }
    case 'package':
      return p(`M0,18 V${h} H${w} V18Z`) + `<path ${a} d="M0,0 H${Math.min(80, w * 0.45)} V18 H0Z"/>`;
    case 'component':
      return r(0, 0, w, h) + r(-8, h * 0.25, 16, 10) + r(-8, h * 0.6, 16, 10);
    case 'fork':
      return `<rect class="b-fill-ink" x="0" y="0" width="${w}" height="${h}" rx="2"/>`;
    case 'frame':
      return r(0, 0, w, h) + p(`M0,0 H${Math.min(110, w * 0.5)} V16 L${Math.min(110, w * 0.5) - 10},26 H0Z`);
    case 'server':
      return (
        r(0, 0, w, h, 6) +
        line(`M0,${h / 3} H${w} M0,${(h * 2) / 3} H${w}`) +
        `<circle class="b-fill-ink" cx="${w - 12}" cy="${h / 6}" r="2.5"/><circle class="b-fill-ink" cx="${w - 12}" cy="${h / 2}" r="2.5"/><circle class="b-fill-ink" cx="${w - 12}" cy="${(h * 5) / 6}" r="2.5"/>`
      );
    case 'queue': {
      const e = Math.min(12, w * 0.12);
      return (
        p(`M${e},0 H${w - e} A${e},${h / 2} 0 0 1 ${w - e},${h} H${e} A${e},${h / 2} 0 0 1 ${e},0Z`) + line(`M${w - e},0 A${e},${h / 2} 0 0 0 ${w - e},${h}`)
      );
    }
    case 'browser':
      return (
        r(0, 0, w, h, 6) +
        line(`M0,22 H${w}`) +
        `<circle class="b-fill-ink" cx="12" cy="11" r="3"/><circle class="b-fill-ink" cx="22" cy="11" r="3"/><circle class="b-fill-ink" cx="32" cy="11" r="3"/>`
      );
    case 'mobile':
      return r(0, 0, w, h, 12) + line(`M${w * 0.38},${h - 10} H${w * 0.62}`);
    case 'group':
      return `<rect class="b-container" x="0" y="0" width="${w}" height="${h}" rx="10"${s.fill ? ` style="fill:${s.fill}"` : ''}/>`;
    case 'swimlane':
      return (
        `<rect class="b-container" x="0" y="0" width="${w}" height="${h}"${s.fill ? ` style="fill:${s.fill}"` : ''}/>` +
        `<rect ${a} x="0" y="0" width="34" height="${h}"/>`
      );
    default:
      return r(0, 0, w, h);
  }
}
// average advance of common characters at 1px font size (system sans): good enough to wrap labels the same everywhere
const NARROW = new Set('iljtfI.,:;\'!|()[] '), WIDE = new Set('mwMW@%&');
export function charWidth(text, size = 13, bold = false) {
  let w = 0;
  for (const ch of String(text)) w += NARROW.has(ch) ? 0.3 : WIDE.has(ch) ? 0.85 : /[A-Z0-9]/.test(ch) ? 0.64 : /[^\x00-\x7f]/.test(ch) ? 0.9 : 0.53;
  return w * size * (bold ? 1.06 : 1);
}
export function wrapText(text, width, size = 13, bold = false, measure = charWidth) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      const t = line ? line + ' ' + word : word;
      if (measure(t, size, bold) > width && line) { out.push(line); line = word; } else line = t;
    }
    out.push(line);
  }
  return out;
}

/** how far a label drawn under its shape reaches below the top of the label box: its wrapped lines at their size (#516), at least the box */
export function labelDrop(n) {
  const b = labelBox(n), sz = String(n.style?.size ?? ''), fs = /^\d{1,4}(\.\d{1,3})?$/.test(sz) && Number(sz) > 0 ? Number(sz) : 13; // as the renderer reads a size (cleanStyle)
  const lines = wrapText(String(n.label || ''), Math.max(20, b.w), fs, !!n.style?.bold).length;
  return b.y + Math.max(b.h, Math.ceil(lines * fs * 1.3) + 4);
}
/** where the label goes, relative to the shape */
export function labelBox(n) {
  const { w, h } = n;
  switch (n.shape) {
    case 'actor': return { x: -40, y: h + 4, w: w + 80, h: 40, valign: 'top' };
    case 'cylinder': return { x: 6, y: 18, w: w - 12, h: h - 24 };
    case 'queue': return { x: 14, y: 2, w: w - 34, h: h - 4 };
    case 'lifeline': return { x: 4, y: 0, w: w - 8, h: 44 };
    case 'package': return { x: 8, y: 22, w: w - 16, h: 30, valign: 'top', bold: true };
    case 'frame': return { x: 8, y: 0, w: Math.min(110, w * 0.5) - 14, h: 18, size: 12, bold: true, align: 'left' };
    case 'group': return { x: 12, y: 8, w: w - 24, h: 24, valign: 'top', align: 'left', bold: true };
    case 'swimlane': return { x: 0, y: 0, w: 34, h, vertical: true, bold: true };
    case 'note': return { x: 10, y: 10, w: w - 28, h: h - 20, valign: n.body.length ? 'top' : 'middle', align: n.body.length ? 'left' : 'center' };
    case 'diamond': return { x: w * 0.18, y: h * 0.18, w: w * 0.64, h: h * 0.64 };
    case 'browser': return { x: 8, y: 26, w: w - 16, h: h - 30 };
    case 'callout': return { x: 6, y: 4, w: w - 12, h: h * 0.68 };
    case 'server': case 'mobile': return { x: -40, y: h + 4, w: w + 80, h: 40, valign: 'top' };
    case 'component': return { x: 14, y: 0, w: w - 20, h };
    // the other kinds whose label is below them: one line under the shape
    default: return LABEL_BELOW.has(n.shape) ? { x: -50, y: h + 4, w: w + 100, h: 22, valign: 'top' } : { x: 6, y: 4, w: w - 12, h: h - 8 };
  }
}
