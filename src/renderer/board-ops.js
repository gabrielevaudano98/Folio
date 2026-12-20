// Folio — operations on a board model, addressed by id. The canvas, the code view, MCP (apply_board_ops) and undo all
// speak this one language: applyOps(model, ops) → { model, inverse, created }. A batch is all or nothing: the first
// failing op throws a BoardOpError naming the op, and the model passed in is never touched.
import { ENGINES } from './board-layout.js';
import { SHAPES, ARROWS, MARKERS, CONTAINERS, defaultSize, fitAuto, autoLayout, containerMap } from './board-core.js';
import { LAYER_NAME, layerOf, isLocked, layerState } from './board-layers.js';
import { FRAGMENTS, BRANCHES, structureOf, messagesOf, directivesFor, keepSources, reanchor, seqText } from './board-sequence.js';
import { fitShape, drawingPoints, AUTOSHAPE_KINDS } from './board-autoshape.js';
import { ID_RE, PORTS, portOk, labelAtOk, NODE_STYLE_KEYS, EDGE_STYLE_KEYS, nearest, PEN_PATH_RE, IMAGE_SRC_RE, STATUSES, NOTE_KINDS, statusOf, MAX_VOTES, normGuides } from './board-doc.js';

const RULE_LIMIT = 50, WHEN_OPS = ['=', '!=', '>', '>=', '<', '<='];
/** one style rule as the view keeps it; a tag rule names the tag, a `when` rule a data key (or `connections`) compared with a value; the style is plain `key: value` pairs */
function cleanRule(r, i, fail) {
  if (!r || typeof r !== 'object') fail(`rule ${i + 1}: give {tag, style} or {when: {key, op, value}, style}`);
  const style = {};
  for (const [k, v] of Object.entries(r.style || {})) {
    if (v === null || v === undefined || v === '') continue;
    if (!/^[A-Za-z][\w-]*$/.test(k)) fail(`rule ${i + 1}: "${k}" is not a style key`);
    if (!['string', 'number', 'boolean'].includes(typeof v) || /[;{}\r\n]|\/\/|--!?>/.test(String(v))) fail(`rule ${i + 1}: the value of ${k} may not hold ; { } // or a line break`);
    style[k] = v === false ? 'false' : v; // an explicit false is a value (it overrides an earlier rule), not an absent key
  }
  if (!Object.keys(style).length) fail(`rule ${i + 1}: a rule needs at least one style key`);
  if (r.when) {
    const w = r.when;
    if (!w || typeof w.key !== 'string' || !/^[A-Za-z_][\w-]*$/.test(w.key)) fail(`rule ${i + 1}: when.key is a data key (letters, digits, - and _) or connections`);
    if (!WHEN_OPS.includes(w.op)) fail(`rule ${i + 1}: when.op is one of ${WHEN_OPS.join(' ')}`);
    const val = String(w.value ?? '');
    if (!val || /["{}\\\r\n]|--!?>/.test(val)) fail(`rule ${i + 1}: when.value is text without quotes, braces, backslashes or line breaks`);
    return { match: 'when', when: { key: w.key, op: w.op, value: val }, style };
  }
  const tag = String(r.tag ?? '').replace(/^#/, '');
  if (!/^[\w-]+$/.test(tag)) fail(`rule ${i + 1}: tag is a tag name (letters, digits, - and _)`);
  return { match: '#' + tag, style };
}
export const OP_NAMES = [
  'add',
  'update',
  'remove',
  'connect',
  'update_connector',
  'disconnect',
  'move',
  'align',
  'distribute',
  'tidy',
  'resize',
  'set_parent',
  'lock',
  'set_data',
  'front',
  'back',
  'pin',
  'unpin',
  'layout',
  'collapse',
  'draw',
  'update_drawing',
  'erase',
  'autoshape',
  'add_note',
  'resolve_note',
  'remove_note',
  'set_status',
  'guides',
  'sequence',
  'layer',
  'rules',
  'restore',
];
export const LIMITS = { coord: 100000, minW: 8, maxW: 5000, label: 2000, bodyLines: 200, bodyLine: 500, data: 50 };
/** a connector's ends other than its type's own (connect, update_connector): a marker name, or none/null for no end */
const setEnds = (e, op, fail) => { for (const k of ['start', 'end']) if (op[k] !== undefined) { if (op[k] !== null && op[k] !== 'none' && !MARKERS.includes(op[k])) fail(`${k} is one of ${MARKERS.join(', ')} or none`); e[k] = op[k] === 'none' ? null : op[k]; } };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const BAD_ATTR = /[{};\r\n]/;
let NEW_KEYS = 0; // keys of connectors made in this session (keys are never written; ids are)

export class BoardOpError extends Error {
  constructor(message, { index, op, suggestions } = {}) { super(message); this.index = index; this.op = op; this.suggestions = suggestions || []; }
}

/** an id from a label or kind: "Orders API" → orders-api, unique in the model */
/** the next free readable id of a pen stroke: stroke-1, stroke-2, … */
function strokeId(model) {
  const taken = new Set([...model.nodes.map((n) => n.id), ...model.edges.map((e) => e.id).filter(Boolean), ...(model.drawings || []).map((d) => d.id)]);
  let i = 1; while (taken.has(`stroke-${i}`)) i++;
  return `stroke-${i}`;
}
export function makeId(model, base) {
  let b = String(base || 'shape').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'shape';
  if (!/^[A-Za-z_]/.test(b)) b = 'n-' + b;
  const taken = new Set([...model.nodes.map((n) => n.id), ...model.edges.map((e) => e.id).filter(Boolean), ...(model.drawings || []).map((d) => d.id)]);
  if (!taken.has(b)) return b;
  let i = 2; while (taken.has(`${b}-${i}`)) i++;
  return `${b}-${i}`;
}

/**
 * Apply a batch of operations. Returns a new model (the input is not changed), the inverse batch (one `restore` op that
 * puts every touched element back), the ids created, and the elements touched.
 * opts.force lets moves, resizes and removals touch locked shapes.
 */
export function applyOps(model, ops, opts = {}) {
  if (!Array.isArray(ops)) throw new BoardOpError('ops must be a list');
  const m = clone({ ...model, errors: undefined, warnings: undefined });
  m.errors = model.errors; m.warnings = model.warnings;
  m.zTouched = [...(model.zTouched || [])];
  const snapN = new Map(), snapE = new Map(); // first-touch snapshots: id/key → { before, index }
  // the state at first touch (unchanged until then), at its place in the board as it was before the batch
  const touchN = (id) => { if (!snapN.has(id)) { const i = m.nodes.findIndex((n) => n.id === id); snapN.set(id, { before: i < 0 ? null : clone(m.nodes[i]), index: model.nodes.findIndex((n) => n.id === id) }); } };
  const touchE = (key) => { if (!snapE.has(key)) { const i = m.edges.findIndex((e) => e.key === key); snapE.set(key, { before: i < 0 ? null : clone(m.edges[i]), index: model.edges.findIndex((e) => e.key === key) }); } };
  const layoutBefore = clone(model.layout || null), zBefore = [...(model.zTouched || [])];
  let guidesBefore; // the guides, for the inverse, once a batch changes them
  m.drawings = m.drawings || [];
  let drawBefore; const touchD = () => { if (drawBefore === undefined) drawBefore = clone(model.drawings || []); };
  m.notes = m.notes || []; m.settings = m.settings || {};
  let notesBefore, statusBefore; // notes under the board and the board's status, for the inverse
  const touchNotes = () => { if (notesBefore === undefined) notesBefore = clone(model.notes || []); };
  const touchStatus = () => { if (statusBefore === undefined) statusBefore = model.settings?.status ?? null; };
  let layersBefore; const touchLayers = () => { if (layersBefore === undefined) layersBefore = clone(model.layers || {}); };
  let rulesBefore; const touchRules = () => { if (rulesBefore === undefined) rulesBefore = clone(model.rules || []); };
  let seqBefore; const touchSeq = () => { if (seqBefore === undefined) seqBefore = clone(model.directives || []); };
  m.directives = m.directives || [];
  const created = [];
  ops.forEach((op, index) => {
    const edgesBefore = m.edges.slice();
    const fail = (msg, suggestions) => { throw new BoardOpError(`op ${index + 1} (${op?.op}): ${msg}`, { index, op, suggestions }); };
    if (!op || typeof op !== 'object' || !OP_NAMES.includes(op.op)) fail(`unknown op; use one of ${OP_NAMES.filter((o) => o !== 'restore').join(', ')}`, nearest(op?.op || '', OP_NAMES));
    const nodeOf = (id, what = 'shape') => {
      const n = m.nodes.find((x) => x.id === id);
      if (!n) { const s = nearest(id, m.nodes.map((x) => x.id)); fail(`No ${what} "${id}"${s.length ? `; did you mean ${s.join(', ')}?` : ''}`, s); }
      return n;
    };
    const ids = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);
    const edgeOf = (o) => {
      let list;
      if (o.id) list = m.edges.filter((e) => e.id === o.id || e.key === o.id);
      else if (o.from && o.to) list = m.edges.filter((e) => e.from === o.from && e.to === o.to);
      else fail('name the connector by id, or by from and to');
      if (!list.length) {
        const s = o.id ? nearest(o.id, m.edges.map((e) => e.id).filter(Boolean)) : m.edges.filter((e) => e.from === o.from || e.to === o.to).map((e) => `${e.from} -> ${e.to}`).slice(0, 3);
        fail(o.id ? `No connector "${o.id}"${s.length ? `; did you mean ${s.join(', ')}?` : ''}` : `No connector from ${o.from} to ${o.to}${s.length ? `; there is ${s.join(', ')}` : ''}`, s);
      }
      if (o.index != null) { const e = list[o.index]; if (!e) fail(`there are ${list.length} connectors from ${o.from} to ${o.to}; index is 0 to ${list.length - 1}`); return [e]; }
      return list;
    };
    const kindOf = (k) => { if (k == null) return null; if (!SHAPES.includes(k)) { const s = nearest(k, SHAPES); fail(`Unknown kind "${k}"${s.length ? `; did you mean ${s.join(', ')}?` : ''} (list_shape_kinds lists them)`, s); } return k; };
    const label = (s) => { if (s == null) return s; s = String(s); if (/\\|\r/.test(s)) fail('a label cannot contain a backslash or a carriage return'); if (s.length > LIMITS.label) fail(`a label is at most ${LIMITS.label} characters`); return s; };
    const body = (lines) => {
      if (lines == null) return lines;
      if (!Array.isArray(lines) || lines.length > LIMITS.bodyLines) fail(`a body is a list of at most ${LIMITS.bodyLines} lines`);
      for (const l of lines)
        if (typeof l !== 'string' || l.trim() === ']' || /[\r\n]/.test(l) || l.length > LIMITS.bodyLine)
          fail(`a body line is text without line breaks, at most ${LIMITS.bodyLine} characters, and not "]"`);
      return lines;
    };
    const attrs = (patch, base = {}, what = 'style') => {
      const out = { ...base };
      for (const [k, v] of Object.entries(patch || {})) {
        if (what === 'data' && k === 'layer' && v != null && v !== '' && v !== false && !(typeof v === 'string' && LAYER_NAME.test(v))) fail('a layer name may use letters, digits, - and _');
        if (what === 'data' && k === 'votes' && v != null && v !== '' && v !== false && !((typeof v === 'number' || typeof v === 'string') && /^\d{1,4}$/.test(String(v)) && Number(v) <= MAX_VOTES)) fail(`votes is a whole number from 0 to ${MAX_VOTES}`);
        if (what === 'data' && k === 'votes' && v !== null && v !== false && v !== '' && Number(v) === 0) { delete out[k]; continue; } // 0 votes is no key
        if (!/^[A-Za-z_][\w-]*$/.test(k) || (typeof v === 'string' && BAD_ATTR.test(v))) fail(`${what} "${k}" has a character that is not allowed ({ } ; or a line break)`);
        if (v === null || v === false || v === '') delete out[k]; else out[k] = typeof v === 'number' ? String(v) : v;
      }
      if (Object.keys(out).length > LIMITS.data) fail(`at most ${LIMITS.data} ${what} keys`);
      return out;
    };
    const coord = (v) => (v == null ? v : (typeof v !== 'number' || !Number.isFinite(v) ? fail('x and y are numbers') : clamp(Math.round(v), -LIMITS.coord, LIMITS.coord)));
    const size = (v) => (v == null ? v : (typeof v !== 'number' || !Number.isFinite(v) ? fail('w and h are numbers') : clamp(Math.round(v), LIMITS.minW, LIMITS.maxW)));
    const tagList = (t) => { if (t == null) return t; const l = (Array.isArray(t) ? t : [t]).map((x) => String(x).replace(/^#/, '')); for (const x of l) if (!/^[\w-]+$/.test(x)) fail(`tag "${x}" may use letters, digits, - and _`); return [...new Set(l)]; };
    const lockedGuard = (n, what) => { if (isLocked(m, n) && !opts.force) fail(`${n.id} is locked; unlock it first, or pass force: true to ${what} it anyway`); };
    const port = (p) => { if (p == null) return null; if (!portOk(p)) fail(`a port is one of ${PORTS.join(', ')}, or a point of the shape as fractions "0.25,1" (0 to 1, x then y)`); return p; };
    const parentOk = (id, parent) => {
      if (parent == null) return null;
      const p = nodeOf(parent, 'container');
      // walk up from the new container; a cycle already in the file (b in c, c in b) ends the walk instead of looping
      for (let q = p, seen = new Set(); q && !seen.has(q.id); seen.add(q.id), q = q.parent ? m.nodes.find((x) => x.id === q.parent) : null) if (q.id === id) fail(`${id} cannot be inside itself`);
      return p.id;
    };
    const style = (n, patch) => {
      const keys = n.from ? EDGE_STYLE_KEYS : NODE_STYLE_KEYS;
      // styles are written in the board-view comment, which -- would close (--> or --!>) in a Markdown viewer
      for (const [k, v] of Object.entries(patch || {})) if (typeof v === 'string' && v.includes('--')) fail(`style "${k}" cannot contain --`);
      for (const k of Object.keys(patch || {})) if (!keys.has(k)) fail(`"${k}" is not a style key; style keys: ${[...keys].join(', ')}${n.from ? '' : '. Other keys go in data'}`);
      return attrs(patch, n.style, 'style');
    };
    switch (op.op) {
      case 'add': {
        const shape = kindOf(op.kind ?? op.shape) || 'rect';
        if (op.id != null && !ID_RE.test(op.id)) fail('an id starts with a letter or _ and has letters, digits, - and _');
        const exists = op.id != null && m.nodes.find((n) => n.id === op.id);
        if (exists && !exists.implicit) fail(`A shape "${op.id}" already exists; use update`);
        if (op.id != null && m.edges.some((e) => e.id === op.id)) fail(`the id "${op.id}" names a connector; pick another id`);
        if (op.id != null && (m.drawings || []).some((d) => d.id === op.id)) fail(`the id "${op.id}" names a drawing; pick another id`);
        if ((op.x == null) !== (op.y == null)) fail('give x and y together, or neither to let auto layout place the shape');
        const rel = relativeKey(op, fail);
        if (rel && op.id != null && op[rel] === op.id) fail('a shape cannot be placed against itself');
        if (rel && op.x != null) fail(`give x and y, or ${rel}, not both`);
        const id = op.id ?? makeId(m, op.label || shape);
        touchN(id);
        const [dw, dh] = defaultSize(shape);
        const n = { id, kind: shape, shape, label: label(op.label) ?? id, parent: parentOk(id, op.in ?? op.parent), tags: tagList(op.tags) || [], data: attrs(op.data, {}, 'data'), body: body(op.body) || [],
          x: coord(op.x) ?? null, y: coord(op.y) ?? null, w: size(op.w) ?? dw, h: size(op.h) ?? dh, sized: op.w != null || op.h != null, auto: op.x == null, style: {}, locked: !!op.locked, codeStyle: {}, codePos: null, codeSize: null, src: { code: null, view: null } };
        n.style = style(n, op.style);
        fitAuto(n);
        if (rel) { const at = placeNear(m, op, rel, n, nodeOf(op[rel]), fail); n.x = at[0]; n.y = at[1]; n.auto = false; }
        if (exists) m.nodes[m.nodes.indexOf(exists)] = { ...n, implicit: false, src: exists.src }; // a name only connectors used becomes a shape of its own (written)
        else m.nodes.push(n);
        created.push(id);
        break;
      }
      case 'update': {
        const n = nodeOf(op.id); touchN(n.id);
        if (op.kind ?? op.shape) { const k = kindOf(op.kind ?? op.shape); if (k !== n.shape) { n.shape = k; if (!n.sized) { [n.w, n.h] = defaultSize(k); fitAuto(n); } } }
        if (op.label !== undefined) n.label = label(op.label) ?? n.id;
        if (op.in !== undefined || op.parent !== undefined) n.parent = parentOk(n.id, op.in !== undefined ? op.in : op.parent);
        if (op.tags !== undefined) n.tags = tagList(op.tags) || [];
        if (op.add_tags) n.tags = [...new Set([...(n.tags || []), ...tagList(op.add_tags)])];
        if (op.remove_tags) { const r = new Set(tagList(op.remove_tags)); n.tags = n.tags.filter((t) => !r.has(t)); }
        if (op.data !== undefined) n.data = attrs(op.data, n.data, 'data');
        if (op.body !== undefined) { n.body = body(op.body) || []; fitAuto(n); }
        if (op.style !== undefined) n.style = style(n, op.style);
        if (op.x != null || op.y != null || op.w != null || op.h != null) lockedGuard(n, 'move');
        if ((op.x == null) !== (op.y == null) && n.auto) fail(`${n.id} has no position yet; give x and y together`);
        if (op.x != null) { n.x = coord(op.x); n.auto = false; }
        if (op.y != null) { n.y = coord(op.y); n.auto = false; }
        if (op.w != null) { n.w = size(op.w); n.sized = true; }
        if (op.h != null) { n.h = size(op.h); n.sized = true; }
        if (op.new_id !== undefined && op.new_id !== n.id) {
          // a renamed shape takes its connectors, the shapes inside it, the notes anchored to it and its z-order along;
          // the new id is snapshotted as absent, so undo removes it and puts the old shape back
          const from = n.id, to = op.new_id;
          if (!ID_RE.test(String(to)) || m.nodes.some((x) => x.id === to) || m.edges.some((e) => e.id === to) || (m.drawings || []).some((d) => d.id === to)) fail(`the id "${to}" cannot be used`);
          touchN(to);
          for (const e of m.edges) if (e.from === from || e.to === from) { touchE(e.key); if (e.from === from) e.from = to; if (e.to === from) e.to = to; }
          for (const c of m.nodes) if (c.parent === from) { touchN(c.id); c.parent = to; }
          if (m.notes.some((k) => (k.on || []).includes(from))) { touchNotes(); for (const k of m.notes) if (k.on) k.on = k.on.map((x) => (x === from ? to : x)); }
          if ((m.zTouched || []).includes(from)) m.zTouched = m.zTouched.map((x) => (x === from ? to : x));
          n.id = to;
        }
        if (op.locked !== undefined) n.locked = !!op.locked;
        n.implicit = false;
        break;
      }
      case 'remove': {
        if (!ids(op.id ?? op.ids).length) fail('name the shape to remove: id, or ids for several');
        for (const id of ids(op.id ?? op.ids)) {
          const n = nodeOf(id); lockedGuard(n, 'remove');
          touchN(id);
          for (const e of m.edges.filter((e) => e.from === id || e.to === id)) touchE(e.key);
          for (const c of m.nodes.filter((c) => c.parent === id)) { touchN(c.id); c.parent = null; }
          m.nodes = m.nodes.filter((x) => x.id !== id); m.edges = m.edges.filter((e) => e.from !== id && e.to !== id);
        }
        break;
      }
      case 'connect': {
        const from = nodeOf(op.from).id, to = nodeOf(op.to).id;
        const kop = op.op_type ?? op.arrow ?? '->';
        if (!ARROWS[kop]) fail(`Unknown connector "${kop}"; use one of ${Object.keys(ARROWS).join(' ')}`, nearest(kop, Object.keys(ARROWS)));
        if (op.id != null) { if (!ID_RE.test(op.id)) fail('a connector id starts with a letter or _'); if (m.nodes.some((n) => n.id === op.id) || m.edges.some((e) => e.id === op.id) || (m.drawings || []).some((d) => d.id === op.id)) fail(`the id "${op.id}" is taken`); }
        const key = op.id || `#new${++NEW_KEYS}`;
        touchE(key);
        const e = {
          key,
          id: op.id || null,
          from,
          fromPort: port(op.fromPort),
          to,
          toPort: port(op.toPort),
          op: kop,
          label: label(op.label) || '',
          tags: tagList(op.tags) || [],
          data: attrs(op.data, {}, 'data'),
          ...ARROWS[kop],
          start: ARROWS[kop].start || null,
          end: ARROWS[kop].end || null,
          style: {},
          codeStyle: {},
          via: null,
          src: { code: null, view: null },
        };
        e.style = style(e, op.style);
        // ends other than the type's own (a Mermaid --o is a line ending in a circle)
        setEnds(e, op, fail);
        m.edges.push(e);
        if (op.id) created.push(op.id);
        break;
      }
      case 'update_connector': {
        for (const e of edgeOf(op)) {
          touchE(e.key);
          if (op.label !== undefined) e.label = label(op.label) || '';
          const kop = op.op_type ?? op.arrow;
          if (kop != null) { if (!ARROWS[kop]) fail(`Unknown connector "${kop}"`, nearest(kop, Object.keys(ARROWS))); e.op = kop; e.line = ARROWS[kop].line; e.start = ARROWS[kop].start || null; e.end = ARROWS[kop].end || null; }
          for (const end of ['from', 'to']) if (op['new_' + end] != null) {
            // reconnect an end to another shape (from and to name the connector); the port is chosen again unless given
            const id = op['new_' + end];
            if (!m.nodes.some((n) => n.id === id)) fail(`No shape "${id}"`, nearest(String(id), m.nodes.map((n) => n.id)));
            if (e[end] !== id) { e[end] = id; if (op[end + 'Port'] === undefined) e[end + 'Port'] = null; }
          }
          if (op.fromPort !== undefined) e.fromPort = port(op.fromPort);
          if (op.toPort !== undefined) e.toPort = port(op.toPort);
          if (op.style !== undefined) e.style = style(e, op.style);
          if (op.data !== undefined) e.data = attrs(op.data, e.data, 'data');
          if (op.tags !== undefined) e.tags = tagList(op.tags) || [];
          if (op.via !== undefined) e.via = op.via == null ? null : op.via.map((p) => [coord(p[0]), coord(p[1])]);
          if (op.labelAt !== undefined) { if (op.labelAt != null && !labelAtOk(op.labelAt)) fail('labelAt is a number from 0 to 1 (how far along the connector the label sits), or null for the middle'); e.labelAt = op.labelAt == null ? null : Math.round(op.labelAt * 1000) / 1000; }
          if (op.reverse) { [e.from, e.to] = [e.to, e.from]; [e.fromPort, e.toPort] = [e.toPort, e.fromPort]; [e.start, e.end] = [e.end, e.start]; }
          setEnds(e, op, fail);
          if (op.new_id !== undefined) {
            if (
              op.new_id &&
              (!ID_RE.test(op.new_id) ||
                m.nodes.some((n) => n.id === op.new_id) ||
                m.edges.some((x) => x !== e && x.id === op.new_id) ||
                (m.drawings || []).some((d) => d.id === op.new_id))
            )
              fail(`the id "${op.new_id}" cannot be used`);
            e.id = op.new_id || null;
          }
        }
        break;
      }
      case 'disconnect': {
        const list = edgeOf(op);
        for (const e of list) touchE(e.key);
        const gone = new Set(list);
        m.edges = m.edges.filter((e) => !gone.has(e));
        break;
      }
      case 'move': {
        const list = ids(op.id ?? op.ids).map((id) => nodeOf(id));
        const rel = relativeKey(op, fail);
        if (rel) {
          if (list.length !== 1) fail(`${rel} moves one shape`);
          if (op.x != null || op.y != null || op.dx != null || op.dy != null) fail(`give ${rel} or x, y, dx, dy, not both`);
          const n = list[0]; lockedGuard(n, 'move'); touchN(n.id);
          if (n.id === op[rel]) fail('a shape cannot be placed against itself');
          const at = placeNear(m, op, rel, n, nodeOf(op[rel]), fail); n.x = at[0]; n.y = at[1]; pin(n);
        } else if (op.x != null || op.y != null) {
          if (list.length !== 1) fail('x and y move one shape; use dx and dy for several');
          const n = list[0]; lockedGuard(n, 'move'); touchN(n.id);
          if ((op.x == null || op.y == null) && n.auto) fail(`${n.id} has no position yet; give x and y together`);
          if (op.x != null) n.x = coord(op.x); if (op.y != null) n.y = coord(op.y);
          pin(n);
        } else {
          const dx = coord(op.dx ?? 0), dy = coord(op.dy ?? 0);
          if (!list.length) fail('name the shape to move: id, or ids for several');
          for (const n of list) {
            lockedGuard(n, 'move');
            // an auto shape has no stored place to move from (where it is drawn depends on the rest of the board)
            if (n.auto || n.x == null || n.y == null) fail(`${n.id} has no position yet; give x and y, or run layout first`);
            touchN(n.id); n.x = coord(n.x + dx); n.y = coord(n.y + dy); pin(n);
          }
        }
        break;
      }
      case 'align': case 'distribute': {
        // line shapes up by an edge or centre, or spread them evenly; locked shapes are refused, unplaced ones too
        const list = [...new Set(ids(op.id ?? op.ids))].map((id) => nodeOf(id));
        if (list.length < 2) fail(`${op.op} needs two or more shapes in ids`);
        for (const n of list) { lockedGuard(n, 'move'); if (n.auto || n.x == null || n.y == null) fail(`${n.id} has no position yet; run layout first`); }
        for (const n of list) touchN(n.id);
        const x0 = Math.min(...list.map((n) => n.x)), x1 = Math.max(...list.map((n) => n.x + n.w)), y0 = Math.min(...list.map((n) => n.y)), y1 = Math.max(...list.map((n) => n.y + n.h));
        if (op.op === 'align') {
          const to = op.to;
          if (!['left', 'center', 'right', 'top', 'middle', 'bottom'].includes(to)) fail('to is left, center, right, top, middle or bottom');
          for (const n of list) {
            if (to === 'left') n.x = x0; if (to === 'right') n.x = x1 - n.w; if (to === 'center') n.x = Math.round((x0 + x1) / 2 - n.w / 2); // one shared centre, not snapped one by one
            if (to === 'top') n.y = y0; if (to === 'bottom') n.y = y1 - n.h; if (to === 'middle') n.y = Math.round((y0 + y1) / 2 - n.h / 2);
          }
        } else {
          const axis = op.axis ?? 'horizontal';
          if (!['horizontal', 'vertical'].includes(axis)) fail('axis is horizontal or vertical');
          const key = axis === 'horizontal' ? 'x' : 'y', sz = axis === 'horizontal' ? 'w' : 'h';
          const sorted = [...list].sort((a, b) => a[key] - b[key] || (a.id < b.id ? -1 : 1));
          // an even gap inside the span the shapes take, or the gap asked for, from the first shape on
          const span = (sorted.at(-1)[key] + sorted.at(-1)[sz]) - sorted[0][key];
          if (op.gap != null && !(Number(op.gap) >= 0)) fail('gap is a number of pixels, 0 or more');
          const gap = op.gap != null ? coord(op.gap) : (span - sorted.reduce((s, n) => s + n[sz], 0)) / (sorted.length - 1);
          let pos = sorted[0][key];
          for (const n of sorted) { n[key] = Math.round(pos); pos += n[sz] + gap; } // the gap kept exactly (tidy snaps to the grid)
        }
        for (const n of list) pin(n);
        break;
      }
      case 'tidy': {
        // snap placed shapes to the grid, and line up the ones that nearly line up (centres within 12 px)
        const list = (op.id ?? op.ids ? ids(op.id ?? op.ids).map((id) => nodeOf(id)) : m.nodes).filter((n) => !isLocked(m, n) && !n.auto && n.x != null && n.y != null && !CONTAINERS.includes(n.shape));
        for (const n of list) touchN(n.id);
        for (const [c, pos] of [[(n) => n.x + n.w / 2, (n, v) => { n.x = gridSnap(v - n.w / 2); }], [(n) => n.y + n.h / 2, (n, v) => { n.y = gridSnap(v - n.h / 2); }]]) {
          const sorted = [...list].sort((a, b) => c(a) - c(b));
          for (let i = 0; i < sorted.length;) {
            let j = i + 1; while (j < sorted.length && c(sorted[j]) - c(sorted[j - 1]) <= 12) j++;
            const group = sorted.slice(i, j), mid = group.reduce((s, n) => s + c(n), 0) / group.length;
            for (const n of group) pos(n, group.length > 1 ? mid : c(n));
            i = j;
          }
        }
        for (const n of list) pin(n);
        break;
      }
      case 'resize': {
        const n = nodeOf(op.id); lockedGuard(n, 'resize'); touchN(n.id);
        if (op.w != null) n.w = size(op.w); if (op.h != null) n.h = size(op.h);
        n.sized = true;
        break;
      }
      case 'set_parent': { const n = nodeOf(op.id); touchN(n.id); n.parent = parentOk(n.id, op.parent ?? op.in ?? null); break; }
      case 'lock': for (const id of ids(op.id ?? op.ids)) { const n = nodeOf(id); touchN(n.id); n.locked = op.locked !== false; } break;
      case 'collapse': {
        // a collapsed container is drawn small with a count; what is in it keeps its place, so expanding gives it back
        const list = ids(op.id ?? op.ids); if (!list.length) fail('name the container with id or ids');
        for (const id of list) { const n = nodeOf(id); if (!CONTAINERS.includes(n.shape)) fail(`${id} is a ${n.shape}, not a container`); touchN(n.id); n.collapsed = op.collapsed !== false; }
        break;
      }
      case 'set_data': if (!ids(op.id ?? op.ids).length) fail('name the shape: id, or ids'); for (const id of ids(op.id ?? op.ids)) { const n = nodeOf(id); touchN(n.id); n.data = op.replace ? attrs(op.data, {}, 'data') : attrs(op.data, n.data, 'data'); } break;
      case 'front': case 'back': {
        const pick = new Set(ids(op.id ?? op.ids).map((id) => nodeOf(id).id));
        for (const id of pick) touchN(id);
        // every shape whose relative order changes is touched, so undo can put the order back
        const moving = m.nodes.filter((n) => pick.has(n.id)), rest = m.nodes.filter((n) => !pick.has(n.id));
        for (const n of m.nodes) touchN(n.id);
        m.nodes = op.op === 'front' ? [...rest, ...moving] : [...moving, ...rest];
        m.zTouched = [...new Set([...m.zTouched, ...pick])];
        break;
      }
      // pin: keep a shape where it is drawn now (an auto shape gets its drawn place written; one already pinned stays)
      case 'pin': {
        const list = ids(op.id ?? op.ids); if (!list.length) fail('name the shape to pin: id, or ids');
        let at = null;
        for (const id of list) {
          const n = nodeOf(id); lockedGuard(n, 'pin');
          if (!(n.auto || n.x == null || n.y == null)) continue;
          touchN(n.id); at ||= drawnBoxes(m);
          const b = at.get(n.id); if (!b) fail(`${n.id} has no drawn place to pin`);
          n.x = b.x; n.y = b.y; if (CONTAINERS.includes(n.shape) && !n.sized) { n.w = b.w; n.h = b.h; } pin(n);
        }
        break;
      }
      case 'unpin': for (const id of ids(op.id ?? op.ids)) { const n = nodeOf(id); lockedGuard(n, 'move'); touchN(n.id); n.auto = true; n.x = null; n.y = null; } break;
      // the guides across the board: `x` and `y` replace that side's list (a side left out stays)
      case 'guides': {
        for (const a of ['x', 'y']) if (op[a] != null && (!Array.isArray(op[a]) || op[a].some((v) => typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > LIMITS.coord))) fail(`guides ${a} is a list of numbers within ±${LIMITS.coord}`);
        if (guidesBefore === undefined) guidesBefore = clone(model.guides || null);
        m.guides = normGuides({ x: op.x ?? m.guides?.x ?? [], y: op.y ?? m.guides?.y ?? [] });
        break;
      }
      // a layer's state, by name: hidden and locked are set as given; neither set removes its line; `remove: true` also takes its shapes off it
      case 'layer': {
        if (typeof op.name !== 'string' || !LAYER_NAME.test(op.name)) fail('name is the layer, letters, digits, - and _');
        for (const k of ['hidden', 'locked']) if (op[k] != null && typeof op[k] !== 'boolean') fail(`${k} is true or false`);
        touchLayers(); m.layers = m.layers || {};
        const cur = layerState(m, op.name) || { hidden: false, locked: false }, next = { hidden: op.hidden ?? cur.hidden, locked: op.locked ?? cur.locked };
        if (op.remove && cur.locked && !opts.force) fail(`layer ${op.name} is locked; unlock it first, or pass force: true to remove it`);
        if (op.remove) { delete m.layers[op.name]; for (const n of m.nodes) if (layerOf(n) === op.name) { touchN(n.id); const d = { ...n.data }; delete d.layer; n.data = d; } }
        else if (op.hidden == null && op.locked == null) m.layers[op.name] = cur;
        else if (!next.hidden && !next.locked) delete m.layers[op.name];
        else m.layers[op.name] = next;
        break;
      }
      // the style rules of the view, the whole list at once: [{tag: "critical", style}] or [{when: {key, op, value}, style}]; later rules win; [] clears
      case 'rules': {
        if (!Array.isArray(op.rules) || op.rules.length > RULE_LIMIT) fail(`rules is a list of at most ${RULE_LIMIT} rules`);
        const next = op.rules.map((r, i) => cleanRule(r, i, fail));
        touchRules(); m.rules = next;
        break;
      }
      case 'layout': {
        const dir = op.dir || m.settings?.direction || 'LR';
        if (!['LR', 'RL', 'TB', 'BT'].includes(dir)) fail('dir is LR, RL, TB or BT');
        const engine = op.engine || 'dagre';
        if (!ENGINES[engine]) fail(`Unknown layout "${engine}"; use ${Object.keys(ENGINES).join(', ')}`, nearest(String(engine), Object.keys(ENGINES)));
        if (ENGINES[engine].ready && !ENGINES[engine].ready()) fail(`The ${engine} layout is not loaded yet; try again`);
        const scope = op.scope ?? (op.container != null ? 'container' : 'all');
        if (!['all', 'auto', 'container'].includes(scope)) fail('scope is all, auto or container');
        if (op.dirs != null && (typeof op.dirs !== 'object' || Array.isArray(op.dirs) || Object.values(op.dirs).some((d) => !['LR', 'RL', 'TB', 'BT'].includes(d)))) fail('dirs maps a container id to LR, RL, TB or BT');
        const dirOf = op.dirs ? new Map(Object.entries(op.dirs).map(([id, d]) => [nodeOf(id).id, d])) : null;
        if (ENGINES[engine].routeOnly && scope === 'container') fail('route re-routes the whole board; leave container out');
        if (ENGINES[engine].routeOnly) { // routing only: no shape moves; the connectors forget their bend points and take the router's route
          for (const e of m.edges) {
            const a = m.nodes.find((n) => n.id === e.from), b = m.nodes.find((n) => n.id === e.to);
            if (!e.via?.length || (a && isLocked(m, a) && !opts.force) || (b && isLocked(m, b) && !opts.force)) continue;
            touchE(e.key); e.via = null;
          }
          break;
        }
        const pinnedLocked = m.nodes.filter((n) => isLocked(m, n) && !opts.force);
        const lockedKeep = (list) => new Map(list.map((n) => [n.id, [n.x, n.y, n.auto, n.w, n.h]]));
        if (scope === 'container') {
          // lay out what is in one container, inside it: the container keeps its place (and its size when it has one)
          const c = nodeOf(op.container ?? op.id); if (!CONTAINERS.includes(c.shape)) fail(`${c.id} is a ${c.shape}, not a container`);
          touchN(c.id); const cLocked = isLocked(m, c) && !opts.force; // a locked container keeps its box; what is in it is still laid out
          const hadSize = !!c.sized;
          const parentOf = containerMap(m.nodes), under = (n) => { for (let p = parentOf.get(n.id); p; p = parentOf.get(p)) if (p === c.id) return true; return false; };
          const kids = m.nodes.filter(under);
          if (!kids.length) fail(`${c.id} holds no shapes`);
          if (c.x == null || c.y == null || c.auto) { const b = drawnBoxes(m).get(c.id); c.x = b.x; c.y = b.y; if (!c.sized) { c.w = b.w; c.h = b.h; } }
          const ids = new Set(kids.map((n) => n.id));
          const sub = { nodes: kids.map((n) => ({ ...clone(n), parent: n.parent === c.id ? null : n.parent })), edges: m.edges.filter((e) => ids.has(e.from) && ids.has(e.to)), settings: m.settings };
          const keepIds = new Set(kids.filter((n) => isLocked(m, n) && !opts.force).map((n) => n.id));
          for (const n of sub.nodes) if (n.x == null || n.y == null) n.auto = true;
          autoLayout(sub, { dir: (engine === 'elk' && dirOf?.get(c.id)) || dir, all: true, engine, keep: keepIds, dirOf });
          const placed = sub.nodes.filter((n) => !keepIds.has(n.id));
          if (placed.length) {
            const x0 = Math.min(...placed.map((n) => n.x)), y0 = Math.min(...placed.map((n) => n.y));
            const dx = gridSnap(c.x + 20 - x0), dy = gridSnap(c.y + 40 - y0);
            for (const q of placed) { const n = nodeOf(q.id); touchN(n.id); n.x = q.x + dx; n.y = q.y + dy; if (CONTAINERS.includes(n.shape) && !n.sized) { n.w = q.w; n.h = q.h; } pin(n); }
            if (!hadSize && !cLocked) { c.w = Math.max(...kids.map((n) => n.x + n.w + 20 - c.x)); c.h = Math.max(...kids.map((n) => n.y + n.h + 20 - c.y)); }
            pin(c);
          }
          break;
        }
        const all = scope !== 'auto';
        for (const n of m.nodes) touchN(n.id);
        const keep = lockedKeep(pinnedLocked);
        const wasAuto = new Set(m.nodes.filter((n) => n.auto || n.x == null).map((n) => n.id));
        autoLayout(m, { dir, all, engine, keep: new Set(keep.keys()), dirOf }); // a locked shape neither moves nor resizes, and what is in a locked container is laid out inside it
        for (const [id, [x, y, auto, w, h]] of keep) { const n = m.nodes.find((q) => q.id === id); n.x = x; n.y = y; n.auto = auto; n.w = w; n.h = h; }
        if (!all) for (const n of m.nodes) if (wasAuto.has(n.id) && !keep.has(n.id)) pin(n);
        if (all) { for (const n of m.nodes) if (!keep.has(n.id)) { n.auto = false; if (CONTAINERS.includes(n.shape)) n.sized = true; } m.layout = { engine, version: ENGINES[engine].version, dir: ENGINES[engine].fixedDir || dir }; }
        break;
      }
      case 'draw': case 'update_drawing': case 'erase': {
        // drawings (images and pen strokes) live in the view only; they are not shapes and nothing connects to them
        touchD();
        const list = m.drawings;
        const drawingOf = (id) => list.find((d) => d.id === id) || fail(`No drawing "${id}"`, nearest(String(id), list.map((d) => d.id)));
        const dstyle = (s, cur = {}) => {
          const out = { ...cur };
          for (const [k, v] of Object.entries(s || {})) {
            if (!['stroke', 'width', 'opacity'].includes(k)) fail(`a drawing's style takes stroke, width and opacity, not ${k}`);
            if (v == null || v === '') delete out[k]; else if (BAD_ATTR.test(String(v)) || String(v).includes('--')) fail(`the value of ${k} cannot hold { } ; -- or a line break`); else out[k] = v;
          }
          return out;
        };
        const size = (v, what) => (typeof v !== 'number' || !Number.isFinite(v) ? fail(`${what} is a number`) : clamp(Math.round(v), LIMITS.minW, LIMITS.maxW));
        const checkSrc = (kind, src) => {
          if (kind === 'image' && !IMAGE_SRC_RE.test(String(src || ''))) fail('an image is a picture inside the folder, by relative path (png, jpg, gif, webp, svg or avif)');
          if (kind === 'pen' && (!PEN_PATH_RE.test(String(src || '')) || String(src).length > 20000)) fail('a pen stroke is a path of M, L/l and C/c/S/s segments (numbers only), at most 20000 characters');
          return String(src);
        };
        if (op.op === 'draw') {
          if (!['image', 'pen'].includes(op.kind)) fail('kind is image or pen');
          if (op.id != null && (!ID_RE.test(op.id) || m.nodes.some((n) => n.id === op.id) || m.edges.some((e) => e.id === op.id) || list.some((d) => d.id === op.id))) fail(`the id "${op.id}" cannot be used`);
          const id = op.id || (op.kind === 'pen' ? strokeId(m) : makeId(m, op.kind));
          const d = { kind: op.kind, id, x: coord(op.x ?? 0), y: coord(op.y ?? 0), w: null, h: null, src: checkSrc(op.kind, op.src), style: dstyle(op.style), locked: !!op.locked };
          if (op.kind === 'image') { d.w = size(op.w, 'w'); d.h = size(op.h, 'h'); }
          list.push(d); created.push(id);
        } else if (op.op === 'update_drawing') {
          const d = drawingOf(op.id);
          if (d.locked && !opts.force && ['x', 'y', 'dx', 'dy', 'w', 'h', 'src'].some((k) => op[k] !== undefined)) fail(`${d.id} is locked; unlock it first`);
          if (op.x !== undefined) d.x = coord(op.x);
          if (op.y !== undefined) d.y = coord(op.y);
          if (d.kind === 'image' && op.w !== undefined) d.w = size(op.w, 'w');
          if (d.kind === 'image' && op.h !== undefined) d.h = size(op.h, 'h');
          if (op.dx !== undefined || op.dy !== undefined) { d.x = coord(d.x + (op.dx || 0)); d.y = coord(d.y + (op.dy || 0)); }
          if (op.src !== undefined) d.src = checkSrc(d.kind, op.src);
          if (op.style !== undefined) d.style = dstyle(op.style, d.style);
          if (op.locked !== undefined) d.locked = !!op.locked;
        } else {
          const gone = ids(op.id ?? op.ids);
          if (!gone.length) fail('name the drawing to erase with id or ids');
          for (const id of gone) { const d = drawingOf(id); if (d.locked && !opts.force) fail(`${d.id} is locked; unlock it first`); }
          m.drawings = list.filter((d) => !gone.includes(d.id));
        }
        break;
      }
      case 'autoshape': {
        // a closed pen stroke becomes the library shape that fits it best (the stroke goes, one undo step); kind picks the shape yourself
        touchD();
        const d = (m.drawings || []).find((x) => x.id === op.id && x.kind === 'pen') || fail(`No pen stroke "${op.id}"`, nearest(String(op.id), m.drawings.filter((x) => x.kind === 'pen').map((x) => x.id)));
        if (d.locked && !opts.force) fail(`${d.id} is locked; unlock it first`);
        const pts = drawingPoints(d), fit = pts && fitShape(pts);
        if (!fit) fail(`${d.id} is not a closed shape that looks like ${AUTOSHAPE_KINDS.join(', ')}; draw it closed, or add the shape yourself`);
        if (fit.w > LIMITS.maxW || fit.h > LIMITS.maxW || [fit.x, fit.y].some((v) => Math.abs(v) > LIMITS.coord)) fail(`${d.id} is bigger than a shape can be (at most ${LIMITS.maxW} wide or high)`);
        const shape = kindOf(op.kind) || fit.kind, id = op.as ?? makeId(m, shape);
        if (!ID_RE.test(id) || m.nodes.some((n) => n.id === id) || m.edges.some((e) => e.id === id) || (id !== d.id && m.drawings.some((x) => x.id === id))) fail(`the id "${id}" cannot be used`);
        touchN(id);
        const n = { id, kind: shape, shape, label: id, parent: null, tags: [], data: {}, body: [], x: coord(fit.x), y: coord(fit.y), w: size(fit.w), h: size(fit.h), sized: true, auto: false, style: {}, locked: false, codeStyle: {}, codePos: null, codeSize: null, src: { code: null, view: null } };
        n.style = attrs({ stroke: d.style?.stroke, width: d.style?.width, opacity: d.style?.opacity }, {}, 'style'); // each only when the stroke has it (null drops a key)
        m.drawings = m.drawings.filter((x) => x !== d); m.nodes.push(n); created.push(id);
        break;
      }
      case 'add_note': case 'resolve_note': case 'remove_note': {
        // notes under the board (## Notes): comments, questions, tasks and decisions, anchored to shape or connector ids
        touchNotes();
        const anchors = new Set([...m.nodes.map((n) => n.id), ...m.edges.map((e) => e.id).filter(Boolean)]);
        const noteAt = () => {
          const i = Number(op.note);
          if (!Number.isInteger(i) || i < 1 || i > m.notes.length) fail(`note is a number from 1 to ${m.notes.length} (the order under ## Notes)`);
          return m.notes[i - 1];
        };
        if (op.op === 'add_note') {
          const text = String(op.text ?? '').trim();
          if (!text || /[\r\n]/.test(text) || text.length > LIMITS.label) fail(`text is one line of at most ${LIMITS.label} characters`);
          if (/^\[/.test(text) || /\((open|decision|done|task|question)\)$/i.test(text)) fail('text cannot start with [ or end with a (kind); pass on and kind instead');
          const kind = op.kind || 'note';
          if (!NOTE_KINDS.includes(kind)) fail(`kind is ${NOTE_KINDS.join(', ')}`);
          const on = ids(op.on);
          for (const id of on) if (!anchors.has(id)) { const s = nearest(String(id), [...anchors]); fail(`No shape or connector "${id}"${s.length ? `; did you mean ${s.join(', ')}?` : ''}`, s); }
          if (op.owner != null && !/^[\w.-]+$/.test(String(op.owner))) fail('owner is a name without spaces, as in @ada');
          const full = op.owner && !text.includes('@' + op.owner) ? `${text} @${op.owner}` : text;
          m.notes.push({ on, text: full, kind, owner: op.owner || full.match(/(?:^|\s)@([\w.-]+)/)?.[1] || null });
        } else if (op.op === 'resolve_note') { const n = noteAt(); n.kind = op.resolved === false ? (op.kind && NOTE_KINDS.includes(op.kind) && op.kind !== 'done' ? op.kind : 'open') : 'done'; }
        else { const n = noteAt(); m.notes = m.notes.filter((x) => x !== n); }
        break;
      }
      case 'set_status': {
        // a shape's status is its data `status`; without id, the board's (front matter)
        const s = op.status == null || op.status === '' ? null : statusOf(op.status);
        if (op.status != null && op.status !== '' && !s) fail(`status is ${STATUSES.join(', ')}, or null to clear it`);
        if (op.id == null) { touchStatus(); if (s) m.settings.status = s; else delete m.settings.status; break; }
        for (const id of ids(op.id)) { const n = nodeOf(id); touchN(n.id); n.data = { ...(n.data || {}) }; if (s) n.data.status = s; else delete n.data.status; }
        break;
      }
      case 'sequence': {
        // fragments, activations and autonumber of a sequence diagram, in message numbers (1 is the first message in code order)
        m.directives = reanchor(m.directives, model.edges, m.edges); // connectors removed earlier in this batch
        const msgs = messagesOf(m), N = msgs.length, st = structureOf(m);
        const num = (v, what, lo = 1, hi = N) => { if (!Number.isInteger(v) || v < lo || v > hi) fail(`${what} is a message number from ${lo} to ${hi}${N ? '' : ' (the board has no messages: connectors between two lifelines)'}`); return v; };
        const line = (v, what) => { if (v == null || v === '') return ''; v = String(v); if (/[\r\\]/.test(v) || v.length > LIMITS.label) fail(`${what} is text of at most ${LIMITS.label} characters, with no backslash`); return v; };
        if (op.autonumber === undefined && op.fragments === undefined && op.activations === undefined) fail('give autonumber, fragments or activations');
        if (op.autonumber !== undefined) {
          if (op.autonumber === false || op.autonumber === null) st.autonumber = null;
          else { const start = op.autonumber === true ? 1 : Number(op.autonumber); if (!Number.isInteger(start) || start < 0 || start > 100000) fail('autonumber is true, false, or the number to start at'); st.autonumber = { start, from: num(op.from ?? 1, 'from') }; }
        }
        if (op.fragments !== undefined) {
          if (!Array.isArray(op.fragments) || op.fragments.length > 100) fail('fragments is a list of at most 100');
          st.fragments = op.fragments.map((f, i) => {
            if (!f || !FRAGMENTS.includes(f.kind)) fail(`fragment ${i + 1}: kind is one of ${FRAGMENTS.join(', ')}`, nearest(String(f?.kind || ''), FRAGMENTS));
            const from = num(f.from, `fragment ${i + 1}: from`, 1, N + 1), to = num(f.to ?? from, `fragment ${i + 1}: to`, from - 1, N);
            if (f.branches != null && !Array.isArray(f.branches)) fail(`fragment ${i + 1}: branches is a list of { label, at }`);
            const bs = (f.branches || []).map((b) => {
              if (!b || typeof b !== 'object') fail(`fragment ${i + 1}: a branch is { label, at }`);
              if (!BRANCHES[f.kind]) fail(`fragment ${i + 1}: a ${f.kind} has one part (alt, par and critical have branches)`);
              const at = num(b.at, `fragment ${i + 1}: a branch's at`, 1, N + 1);
              if (at < from || at > to + 1) fail(`fragment ${i + 1}: a branch starts inside the fragment, or right after its last message`);
              return { word: BRANCHES[f.kind], label: line(b.label, 'a branch label'), at };
            });
            return { kind: f.kind, label: line(f.label, 'a fragment label'), from, to, depth: Number.isInteger(f.depth) && f.depth > 0 && f.depth <= 100 ? f.depth : 0, branches: bs };
          });
          for (const a of st.fragments) for (const b of st.fragments) if (a !== b && a.from < b.from && b.from <= a.to && b.to > a.to) fail('fragments may nest but not overlap');
          for (const f of st.fragments) if (f.to < f.from && f.branches.length) fail('an empty fragment has no branches');
          for (const f of st.fragments) for (const b of f.branches) for (const c of st.fragments) if (c !== f && c.from >= f.from && c.to <= f.to && c.from < b.at && b.at <= c.to) fail('a branch cannot start inside a fragment nested in it');
        }
        if (op.activations !== undefined) {
          if (!Array.isArray(op.activations) || op.activations.length > 200) fail('activations is a list of at most 200');
          const spans = [];
          st.activations = op.activations.map((a, i) => {
            const n = m.nodes.find((x) => x.id === a?.id);
            if (!n || n.shape !== 'lifeline') fail(`activation ${i + 1}: id is a lifeline`, nearest(String(a?.id || ''), m.nodes.filter((x) => x.shape === 'lifeline').map((x) => x.id)));
            const from = num(a.from, `activation ${i + 1}: from`), to = a.to == null ? null : num(a.to, `activation ${i + 1}: to`, from);
            for (const o of spans)
              if (
                o.id === a.id &&
                ((o.from < from && from < (o.to ?? Infinity) && (to ?? Infinity) > (o.to ?? Infinity)) ||
                  (from < o.from && o.from < (to ?? Infinity) && (o.to ?? Infinity) > (to ?? Infinity)))
              )
                fail(`activation ${i + 1}: two activations of ${a.id} may nest but not overlap`);
            spans.push({ id: a.id, from, to });
            return { id: a.id, from, to };
          });
        }
        touchSeq();
        m.directives = keepSources(directivesFor(st, m), m.directives);
        break;
      }
      case 'restore': {
        if ('directives' in op) { touchSeq(); m.directives = clone(op.directives); }
        if ('drawings' in op) m.drawings = clone(op.drawings);
        if ('notes' in op) m.notes = clone(op.notes);
        if ('status' in op) { if (op.status == null) delete m.settings.status; else m.settings.status = op.status; }
        // the inverse of a batch: put the snapshots back, in index order
        for (const s of op.nodes || []) touchN(s.id);
        for (const s of op.edges || []) touchE(s.key);
        m.nodes = m.nodes.filter((n) => !(op.nodes || []).some((s) => s.id === n.id));
        for (const s of [...(op.nodes || [])].filter((s) => s.before).sort((a, b) => a.index - b.index)) m.nodes.splice(Math.min(s.index, m.nodes.length), 0, clone(s.before));
        m.edges = m.edges.filter((e) => !(op.edges || []).some((s) => s.key === e.key));
        for (const s of [...(op.edges || [])].filter((s) => s.before).sort((a, b) => a.index - b.index)) m.edges.splice(Math.min(s.index, m.edges.length), 0, clone(s.before));
        if ('layout' in op) m.layout = clone(op.layout);
        if ('layers' in op) { touchLayers(); m.layers = clone(op.layers); }
        if ('rules' in op) { touchRules(); m.rules = clone(op.rules); }
        if ('guides' in op) { if (guidesBefore === undefined) guidesBefore = clone(model.guides || null); m.guides = clone(op.guides); }
        if (op.zTouched) m.zTouched = [...op.zTouched];
        break;
      }
    }
    // lines anchored to a connector this op removed move to the one before it, as the order was just before the removal
    if (m.directives.length && m.edges.length < edgesBefore.length) { const re = reanchor(m.directives, edgesBefore, m.edges); if (JSON.stringify(re) !== JSON.stringify(m.directives)) { touchSeq(); m.directives = re; } }
  });
  { const re = reanchor(m.directives, model.edges, m.edges); if (JSON.stringify(re) !== JSON.stringify(m.directives)) { touchSeq(); m.directives = re; } }
  const inverse = [
    {
      op: 'restore',
      nodes: [...snapN].map(([id, s]) => ({ id, ...s })),
      edges: [...snapE].map(([key, s]) => ({ key, ...s })),
      layout: layoutBefore,
      zTouched: zBefore,
      ...(drawBefore !== undefined ? { drawings: drawBefore } : {}),
      ...(notesBefore !== undefined ? { notes: notesBefore } : {}),
      ...(statusBefore !== undefined ? { status: statusBefore } : {}),
      ...(seqBefore !== undefined ? { directives: seqBefore } : {}),
      ...(guidesBefore !== undefined ? { guides: guidesBefore } : {}),
      ...(layersBefore !== undefined ? { layers: layersBefore } : {}),
      ...(rulesBefore !== undefined ? { rules: rulesBefore } : {}),
    },
  ];
  return {
    model: m,
    inverse,
    created,
    touched: {
      nodes: [...snapN.keys()],
      edges: [...snapE.keys()],
      drawings: drawBefore !== undefined,
      notes: notesBefore !== undefined,
      status: statusBefore !== undefined,
      sequence: seqBefore !== undefined,
      guides: guidesBefore !== undefined,
      layers: layersBefore !== undefined,
      rules: rulesBefore !== undefined,
    },
  };
}
/** where every shape is drawn now: stored places as they are, auto shapes where auto layout puts them */
function drawnBoxes(m) {
  const c = clone({ nodes: m.nodes, edges: m.edges, settings: m.settings });
  if (c.nodes.some((n) => n.x == null || n.y == null)) autoLayout(c, { dir: m.settings?.direction || 'LR' });
  return new Map(c.nodes.map((n) => [n.id, { x: n.x, y: n.y, w: n.w, h: n.h }]));
}
const REL = { below: 'below', above: 'above', left_of: 'left_of', right_of: 'right_of' };
/** the one relative-placement key an op carries (below, above, left_of, right_of), if any */
function relativeKey(op, fail = (m) => { throw new BoardOpError(m); }) {
  const keys = Object.keys(REL).filter((k) => op[k] != null);
  if (keys.length > 1) fail(`give one of ${Object.keys(REL).join(', ')}, not ${keys.join(' and ')}`);
  return keys[0] || null;
}
/** a place for n next to the shape it is named against (below api): centred on it, gap apart (50 unless `gap`), snapped to the grid */
function placeNear(m, op, rel, n, ref, fail) {
  const gap = op.gap == null ? 50 : op.gap;
  if (typeof gap !== 'number' || !Number.isFinite(gap) || gap < 0 || gap > 5000) fail('gap is a number from 0 to 5000');
  if (ref.auto || ref.x == null) fail(`${ref.id} has no stored position, so a place against it would move with it; pin it first (op pin)`);
  const b = drawnBoxes(m).get(ref.id);
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const x = rel === 'below' || rel === 'above' ? cx - n.w / 2 : rel === 'right_of' ? b.x + b.w + gap : b.x - gap - n.w;
  const y = rel === 'left_of' || rel === 'right_of' ? cy - n.h / 2 : rel === 'below' ? b.y + b.h + gap : b.y - gap - n.h;
  const lim = (v) => Math.max(-LIMITS.coord, Math.min(LIMITS.coord, gridSnap(v)));
  return [lim(x), lim(y)];
}
// a shape that moves is no longer auto; a container that was sized by the layout keeps that size
const gridSnap = (v) => Math.round(v / 10) * 10; // the canvas grid
function pin(n) { n.auto = false; if (CONTAINERS.includes(n.shape) && !n.sized) n.sized = true; }

/** a short account of what a batch changed, for MCP answers and the review UI */
export function summarize(before, after) {
  const bN = new Map(before.nodes.map((n) => [n.id, n])), aN = new Map(after.nodes.map((n) => [n.id, n]));
  const bE = new Map(before.edges.map((e) => [e.key, e])), aE = new Map(after.edges.map((e) => [e.key, e]));
  const J = (v) => JSON.stringify(v ?? null);
  const s = { added: [], removed: [], changed: [], moved: [], connected: [], disconnected: [], reconnected: [] };
  for (const [id, n] of aN) {
    const b = bN.get(id);
    if (!b) s.added.push(id);
    else {
      if (['shape', 'label', 'parent', 'tags', 'data', 'body', 'style', 'locked', 'collapsed'].some((f) => J(n[f]) !== J(b[f]))) s.changed.push(id);
      if (!n.auto && (n.x !== b.x || n.y !== b.y || n.w !== b.w || n.h !== b.h || b.auto)) s.moved.push(id);
    }
  }
  for (const id of bN.keys()) if (!aN.has(id)) s.removed.push(id);
  const name = (e) => `${e.from} ${e.op} ${e.to}${e.id ? ` (=${e.id})` : ''}`;
  for (const [k, e] of aE) { const b = bE.get(k); if (!b) s.connected.push(name(e)); else if (['from', 'to', 'op', 'label', 'style', 'fromPort', 'toPort', 'data', 'via', 'labelAt', 'id'].some((f) => J(e[f]) !== J(b[f]))) s.reconnected.push(name(e)); }
  for (const [k, e] of bE) if (!aE.has(k)) s.disconnected.push(name(e));
  const bD = new Map((before.drawings || []).map((d) => [d.id, d])), aD = new Map((after.drawings || []).map((d) => [d.id, d]));
  s.drawn = [...aD.keys()].filter((id) => !bD.has(id)); s.erased = [...bD.keys()].filter((id) => !aD.has(id));
  s.redrawn = [...aD].filter(([id, d]) => bD.has(id) && J(d) !== J(bD.get(id))).map(([id]) => id);
  const nk = (n) => J([n.on, n.text, n.kind]), bNt = new Set((before.notes || []).map(nk)), aNt = new Set((after.notes || []).map(nk));
  s.notesAdded = (after.notes || []).filter((n) => !bNt.has(nk(n))).map((n) => n.text);
  s.notesRemoved = (before.notes || []).filter((n) => !aNt.has(nk(n))).map((n) => n.text);
  if ((before.settings?.status ?? null) !== (after.settings?.status ?? null)) s.boardStatus = [after.settings?.status ?? 'none'];
  if (J((before.directives || []).map((d) => [seqText(d), d.after])) !== J((after.directives || []).map((d) => [seqText(d), d.after]))) s.sequence = ['sequence structure changed'];
  if (J(before.guides) !== J(after.guides)) s.guides = [`x ${(after.guides?.x || []).join(' ') || '-'}; y ${(after.guides?.y || []).join(' ') || '-'}`];
  if (J(before.layers || {}) !== J(after.layers || {}))
    s.layers = Object.keys({ ...before.layers, ...after.layers })
      .filter((k) => J(before.layers?.[k]) !== J(after.layers?.[k]))
      .map(
        (k) =>
          `${k}: ${after.layers?.[k] ? [after.layers[k].hidden && 'hidden', after.layers[k].locked && 'locked'].filter(Boolean).join(', ') || 'shown' : 'removed'}`,
      );
  if (J(before.rules || []) !== J(after.rules || [])) s.rules = [`${(after.rules || []).length} style rule${(after.rules || []).length === 1 ? '' : 's'} (was ${(before.rules || []).length})`];
  return Object.fromEntries(Object.entries(s).filter(([, v]) => v.length));
}

/**
 * The `restore` op that turns `after` back into `before` (both board models): what undo applies when the text it saved
 * has changed since. Shapes are matched by id; connectors by id, ends and type (a connector without an id has no stable
 * key across re-reads), and one that has to come back gets a fresh key.
 */
let RESTORE_KEYS = 0;
export function restoreOp(before, after) {
  const J = (v) => JSON.stringify(v ?? null);
  const plain = (x) => ({ ...x, src: 0 });
  const nodes = [];
  const bN = new Map(before.nodes.map((n, i) => [n.id, [n, i]])), aN = new Map(after.nodes.map((n) => [n.id, n]));
  for (const [id, [n, index]] of bN) { const a = aN.get(id); if (!a || J(plain(n)) !== J(plain(a))) nodes.push({ id, before: clone(n), index }); }
  for (const id of aN.keys()) if (!bN.has(id)) nodes.push({ id, before: null, index: -1 });
  const sig = (e) => `${e.id || ''} ${e.from} ${e.op} ${e.to}`;
  const pool = new Map();
  for (const e of after.edges) { const k = sig(e); if (!pool.has(k)) pool.set(k, []); pool.get(k).push(e); }
  const edges = [], used = new Set();
  before.edges.forEach((e, index) => {
    const a = pool.get(sig(e))?.shift();
    if (a) { used.add(a.key); if (J({ ...plain(e), key: 0 }) !== J({ ...plain(a), key: 0 })) edges.push({ key: a.key, before: { ...clone(e), key: a.key }, index }); }
    else { const key = `#undo${++RESTORE_KEYS}`; edges.push({ key, before: { ...clone(e), key }, index }); }
  });
  for (const e of after.edges) if (!used.has(e.key)) edges.push({ key: e.key, before: null, index: -1 });
  const drawings = J(before.drawings || []) !== J(after.drawings || []) ? { drawings: clone(before.drawings || []) } : {};
  const noteSig = (ns) => J((ns || []).map((n) => [n.on, n.text, n.kind]));
  const notes = noteSig(before.notes) !== noteSig(after.notes) ? { notes: clone(before.notes || []) } : {};
  const status = (before.settings?.status ?? null) !== (after.settings?.status ?? null) ? { status: before.settings?.status ?? null } : {};
  const guides = J(before.guides || null) !== J(after.guides || null) ? { guides: clone(before.guides || null) } : {};
  const layers = J(before.layers || {}) !== J(after.layers || {}) ? { layers: clone(before.layers || {}) } : {};
  const rules = J(before.rules || []) !== J(after.rules || []) ? { rules: clone(before.rules || []) } : {};
  const dsig = (l) => J((l || []).map((d) => [seqText(d), d.after]));
  const directives = dsig(before.directives) !== dsig(after.directives) ? { directives: clone(before.directives || []) } : {};
  return { op: 'restore', nodes, edges, layout: clone(before.layout || null), zTouched: [...(before.zTouched || [])], ...drawings, ...notes, ...status, ...guides, ...layers, ...rules, ...directives };
}

const linesOf = (t) => t.match(/[^\n]*\n|[^\n]+$/g) || [];
/** the lines that differ between two texts, as one hunk: { at, del, ins } (each line keeps its own line ending) */
export function textHunk(a, b) {
  const A = linesOf(a), B = linesOf(b);
  let s = 0; while (s < A.length && s < B.length && A[s] === B[s]) s++;
  let e = 0; while (e < A.length - s && e < B.length - s && A[A.length - 1 - e] === B[B.length - 1 - e]) e++;
  return { at: s, del: A.slice(s, A.length - e), ins: B.slice(s, B.length - e) };
}
/** take a hunk back out of the text it produced: the exact text before it, or null when those lines have changed since */
export function revertHunk(text, h) {
  const L = linesOf(text);
  if (L.length < h.at + h.ins.length || h.ins.some((l, i) => L[h.at + i] !== l)) return null;
  L.splice(h.at, h.ins.length, ...h.del);
  return L.join('');
}
