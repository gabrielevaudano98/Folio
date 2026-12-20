// Folio — Mermaid flowcharts in and out of board-md. Import reads `flowchart`/`graph` text into board code (shapes arrive
// auto, the layout places them) and reports, one line each, every construct it could not map. Export writes the code
// only; positions and styles (the view) are dropped, and the caller says so.
import { CONTAINERS, ARROWS, containerMap } from './board-core.js';
import { parseBoardDoc, boardModel, writeBoardDoc } from './board-doc.js';
import { parseUml, umlKind } from './board-mermaid-uml.js';
import { diagramKind, diagramSource, withDiagramSource, excalidrawText, excalidrawScene } from './board-diagram-core.js';
import { boardToExcalidraw } from './board-interop.js';
import { plantumlToMermaid } from './board-plantuml.js';
import { directivesFor, messagesOf, FRAGMENTS, BRANCHES } from './board-sequence.js';

const DIRS = { LR: 'LR', RL: 'RL', TB: 'TB', TD: 'TB', BT: 'BT' };
// opening bracket → [closing, kind, lossy note]
const SHAPES_IN = [
  ['(((', ')))', 'circle', 'double circle drawn as a circle'],
  ['([', '])', 'terminator'], ['[[', ']]', 'predefined'], ['[(', ')]', 'cylinder'], ['((', '))', 'circle'],
  ['{{', '}}', 'hexagon'], ['[/', '/]', 'parallelogram'], ['[\\', '\\]', 'parallelogram', 'alternate parallelogram drawn as a parallelogram'],
  ['[/', '\\]', 'trapezoid'], ['[\\', '/]', 'trapezoid', 'inverted trapezoid drawn as a trapezoid'],
  ['[', ']', 'rect'], ['(', ')', 'rounded'], ['{', '}', 'diamond'], ['>', ']', 'step', 'asymmetric shape drawn as a step'],
];
const SHAPES_OUT = {
  rect: ['[', ']'],
  rounded: ['(', ')'],
  terminator: ['([', '])'],
  predefined: ['[[', ']]'],
  cylinder: ['[(', ')]'],
  circle: ['((', '))'],
  connector: ['((', '))'],
  hexagon: ['{{', '}}'],
  parallelogram: ['[/', '/]'],
  trapezoid: ['[/', '\\]'],
  diamond: ['{', '}'],
  step: ['>', ']'],
  state: ['(', ')'],
  activity: ['(', ')'],
  usecase: ['([', '])'],
  ellipse: ['([', '])'],
};
const unlabel = (s) => s.trim().replace(/^"([\s\S]*)"$/, '$1').replace(/<br\s*\/?>/gi, '\n').replace(/#quot;/g, '"').replace(/\\/g, '/');
const mid = (raw) => { const m = /^[A-Za-z_][\w-]*$/.test(raw) ? raw : 'n_' + raw.replace(/[^\w-]/g, '_'); return m === 'end' ? 'end_' : m; };

/** split a Mermaid source into statements with their line numbers (newlines and ; separate, %% starts a comment) */
function statements(text) {
  const out = [];
  text.split(/\r?\n/).forEach((line, i) => {
    let s = line.replace(/%%.*$/, '');
    // ; separates statements outside brackets and quotes
    let depth = 0, q = false, cur = '';
    for (const ch of s) {
      if (ch === '"') q = !q;
      if (!q && '[({'.includes(ch)) depth++;
      if (!q && '])}'.includes(ch)) depth = Math.max(0, depth - 1);
      if (ch === ';' && !q && !depth) { if (cur.trim()) out.push({ s: cur.trim(), line: i + 1 }); cur = ''; } else cur += ch;
    }
    if (cur.trim()) out.push({ s: cur.trim(), line: i + 1 });
  });
  return out;
}

/** does this text look like a Mermaid diagram Folio imports (a flowchart, class, ER, state or sequence diagram)? */
export const isMermaidFlowchart = (text) => /^\s*(%%[^\n]*\n\s*)*(flowchart|graph)(\s+(LR|RL|TB|TD|BT))?\s*(;|\n|$)/i.test(String(text)) || !!umlKind(text);

/**
 * Parse a Mermaid flowchart. Returns { direction, title, description, nodes: [{id, shape, label, parent}],
 * edges: [{from, to, op, label, end?}], report: [{line, text, reason}] }.
 */
export function parseMermaid(text) {
  // class, ER, state and sequence diagrams have parsers of their own, with the same result
  const uml = parseUml(text); if (uml) return uml;
  const report = [], nodes = new Map(), edges = [], stack = [];
  let direction = 'TB', title = '', description = '', started = false;
  const add = (id, shape, label, line) => {
    const n = nodes.get(id);
    if (n) {
      if (shape) { n.shape = shape; n.label = label; delete n.implicit; }
      // as in Mermaid, a node named inside a subgraph belongs to it even when it was first named outside any
      const top = stack.at(-1)?.id; if (top && !n.parent && top !== id) n.parent = top;
      return n;
    }
    const fresh = { id, shape: shape || 'rect', label: label ?? id, parent: stack.at(-1)?.id || null, line, ...(shape ? {} : { implicit: true }) };
    nodes.set(id, fresh); return fresh;
  };
  const sts = statements(text);
  for (let i = 0; i < sts.length; i++) {
    const { s, line } = sts[i];
    let m;
    if (!started) {
      if ((m = s.match(/^(flowchart|graph)(?:\s+(LR|RL|TB|TD|BT))?\s*$/i))) { started = true; direction = DIRS[(m[2] || 'TB').toUpperCase()]; continue; }
      report.push({ line, text: s, reason: 'only flowcharts, class, ER, state and sequence diagrams can be imported' });
      if (/^(gantt|pie|journey|mindmap|timeline|gitGraph)/.test(s)) return { direction, title, description, nodes: [], edges: [], report };
      continue;
    }
    if ((m = s.match(/^accTitle\s*:\s*(.*)$/))) { title = m[1].trim(); continue; }
    if ((m = s.match(/^accDescr\s*:\s*(.*)$/))) { description = m[1].trim(); continue; }
    if (/^accDescr\s*\{/.test(s)) { const parts = [s.replace(/^accDescr\s*\{/, '')]; while (!parts.at(-1).includes('}') && i + 1 < sts.length) parts.push(sts[++i].s); description = parts.join(' ').replace(/\}.*$/, '').trim(); continue; }
    if ((m = s.match(/^subgraph\s+(.+)$/))) {
      const sm = m[1].match(/^([^\s[]+)\s*\[\s*(.*?)\s*\]\s*$/) || m[1].match(/^"(.*)"$/);
      let id, label;
      if (sm && sm.length === 3) { id = mid(sm[1]); label = unlabel(sm[2]); }
      else if (sm) { label = sm[1]; id = mid(label.replace(/\s+/g, '_')); }
      else if (/^[\w-]+$/.test(m[1].trim())) { id = mid(m[1].trim()); label = m[1].trim(); }
      else { label = m[1].trim(); id = mid(label.replace(/\s+/g, '_')); }
      const g = add(id, 'group', label, line); g.shape = 'group'; g.label = label;
      stack.push(g); continue;
    }
    if (/^end$/.test(s)) { if (!stack.length) report.push({ line, text: s, reason: '“end” without a subgraph' }); stack.pop(); continue; }
    if ((m = s.match(/^direction\s+(\w+)/))) { if (stack.length) report.push({ line, text: s, reason: 'a direction inside a subgraph is not kept (the board has one direction)' }); else direction = DIRS[m[1].toUpperCase()] || direction; continue; }
    if (/^(classDef|class|style|linkStyle|click|callback)\b/.test(s)) { report.push({ line, text: s, reason: `${s.split(/\s/)[0]} is styling or interaction; not imported` }); continue; }
    // a chain of node groups and links
    // a statement counts only as a whole: one that does not parse leaves no node behind and changes none
    const snap = new Map([...nodes].map(([k, v]) => [k, { ...v }])), reported = report.length, edgeCount = edges.length;
    if (!chain(s, line)) { nodes.clear(); for (const [k, v] of snap) nodes.set(k, v); report.length = reported; edges.length = edgeCount; report.push({ line, text: s, reason: 'not understood' }); }
    // a node named on its own inside a subgraph belongs to it, even if it was first drawn outside (as in Mermaid)
    else if (stack.length && /^[A-Za-z0-9_][\w-]*(\s*&\s*[A-Za-z0-9_][\w-]*)*$/.test(s)) for (const id of s.split(/\s*&\s*/)) { const n = nodes.get(id); if (n && !n.parent && n.id !== stack.at(-1).id) n.parent = stack.at(-1).id; }
  }
  if (stack.length) report.push({ line: sts.at(-1)?.line || 1, text: 'subgraph', reason: 'a subgraph was not closed with end' });
  return { direction, title, description, nodes: [...nodes.values()], edges, report };

  function chain(s, line) {
    // board labels cannot hold a backslash: it is written as /, and the report says so
    const lab = (raw) => { if (raw.includes('\\')) report.push({ line, text: raw.trim(), reason: 'a backslash in a label is written as /' }); return unlabel(raw); };
    let p = 0; const groups = [], links = [];
    const ws = () => { while (p < s.length && /\s/.test(s[p])) p++; };
    const node = () => {
      ws();
      const im = /^([A-Za-z0-9_](?:\w|-(?![-.>]))*)/.exec(s.slice(p));
      if (!im) return null;
      const raw = im[1]; p += raw.length;
      let shape = null, label = null;
      if (s.slice(p).startsWith('@{')) { const close = s.indexOf('}', p); report.push({ line, text: s.slice(p, close + 1), reason: 'the @{ shape: … } syntax is not imported; drawn as a rectangle' }); p = close < 0 ? s.length : close + 1; }
      for (const [open, cl, kind, note] of SHAPES_IN) {
        if (!s.startsWith(open, p)) continue;
        // the text up to the matching close (quotes protect brackets)
        let q = p + open.length, inq = false;
        for (; q < s.length; q++) { if (s[q] === '"') inq = !inq; if (!inq && s.startsWith(cl, q)) break; }
        if (q >= s.length) continue;
        // [/x\] versus [/x/]: pick the shape whose close sits at the first possible end
        label = lab(s.slice(p + open.length, q)); shape = kind; p = q + cl.length;
        if (note) report.push({ line, text: `${raw}${open}…${cl}`, reason: note });
        break;
      }
      if (s.startsWith(':::', p)) { const cm = /^:::([\w-]*)/.exec(s.slice(p)); report.push({ line, text: cm[0], reason: 'class names are not imported' }); p += cm[0].length; }
      const id = mid(raw);
      if (id !== raw && !nodes.has(id)) report.push({ line, text: raw, reason: `id renamed to ${id} (board ids start with a letter or _)` });
      return add(id, shape, label, line);
    };
    const group = () => { const g = []; for (;;) { const n = node(); if (!n) return g.length ? g : null; g.push(n); ws(); if (s[p] === '&') { p++; continue; } return g; } };
    const link = () => {
      ws(); const rest = s.slice(p); let m;
      // a -- text --> b, a == text ==> b, a -. text .-> b
      if ((m = /^(<?)(--|==|-\.)\s+(.+?)\s+(-{2,}|={2,}|\.-+)([>ox]?)/.exec(rest)) && !/^[-=.]/.test(m[3])) { p += m[0].length; return { kind: m[2] === '-.' ? 'dotted' : m[2] === '==' ? 'thick' : 'solid', start: m[1], end: m[5], label: lab(m[3]), raw: m[0] }; }
      if ((m = /^(<?)(-{2,}|={2,}|-\.+-|~{3,})([>ox]?)(?:\|([^|]*)\|)?/.exec(rest))) {
        p += m[0].length;
        return {
          kind: m[2].startsWith('~') ? 'invisible' : m[2].includes('.') ? 'dotted' : m[2].startsWith('=') ? 'thick' : 'solid',
          start: m[1],
          end: m[3],
          label: m[4] != null ? lab(m[4]) : '',
          raw: m[0],
        };
      }
      return null;
    };
    const g0 = group(); if (!g0) return false;
    groups.push(g0);
    for (;;) { const l = link(); if (!l) break; const g = group(); if (!g) return false; links.push(l); groups.push(g); }
    ws(); if (p < s.length) return false;
    links.forEach((l, k) => {
      for (const a of groups[k]) for (const b of groups[k + 1]) {
        const e = { from: a.id, to: b.id, label: l.label, line };
        const both = l.start === '<' && l.end === '>';
        if (l.kind === 'invisible') { report.push({ line, text: l.raw, reason: 'an invisible link is drawn as a dashed line' }); e.op = '..'; }
        else if (both) e.op = '<->';
        else if (l.kind === 'dotted') e.op = l.end === '>' ? '-->' : '..';
        else e.op = l.end === '>' ? '->' : '--';
        if (l.kind === 'thick') report.push({ line, text: l.raw, reason: 'a thick link is drawn with a normal line' });
        if (l.end === 'o') e.end = 'circle';
        if (l.end === 'x') report.push({ line, text: l.raw, reason: 'a cross end is drawn without an arrowhead' });
        if (l.start === '<' && !both) report.push({ line, text: l.raw, reason: 'a start arrowhead without an end one is drawn as both ends' });
        if (l.start === '<' && !both) e.op = '<->';
        edges.push(e);
      }
    });
    return true;
  }
}

/** a board model (code only, every shape auto) from a parsed Mermaid flowchart */
export function mermaidToModel(parsed) {
  const nodes = parsed.nodes.map((n) => ({ id: n.id, kind: n.shape, shape: n.shape, label: n.label, parent: n.parent, tags: [], data: {}, body: n.body || [], x: null, y: null, w: 0, h: 0, sized: false, auto: true, style: {}, locked: false, codeStyle: {}, src: { code: null, view: null } }));
  let k = 0;
  const edges = parsed.edges.map((e) => {
    const kind = ARROWS[e.op];
    return {
      key: `#mm${++k}`,
      id: null,
      from: e.from,
      fromPort: null,
      to: e.to,
      toPort: null,
      op: e.op,
      label: e.label || '',
      tags: [],
      data: {},
      line: kind.line,
      start: e.start || kind.start || null,
      end: e.end || kind.end || null,
      style: {},
      codeStyle: {},
      via: null,
      src: { code: null, view: null },
    };
  });
  const model = { nodes, edges };
  return parsed.seq ? { ...model, directives: directivesFor(parsed.seq, model).map((d) => ({ ...d, src: null })) } : model;
}

/** a new .board.md text from Mermaid source: { text, report } */
export function boardFromMermaid(source, { title = '' } = {}) {
  const parsed = parseMermaid(source);
  const fm = `---\nboard: { version: 1, direction: ${parsed.direction} }\n---\n\n`;
  const head = `${fm}# ${title || parsed.title || 'Imported diagram'}\n\n${parsed.description ? parsed.description + '\n\n' : ''}`;
  const doc = parseBoardDoc(head + '```board\n```\n');
  const model = { ...boardModel(doc), ...mermaidToModel(parsed), mode: 'split' };
  return { text: writeBoardDoc(doc, model), report: parsed.report, parsed };
}

/**
 * Operations that make an existing board's code match an imported Mermaid diagram, merging by id: shapes with the same
 * id keep their position and style (and, when the import only names them in a connection, their kind, label and
 * container too), new ones arrive auto. With replace: true, code elements missing from the import go.
 */
export function mergeOpsFromMermaid(model, parsed, { replace = false } = {}) {
  const ops = [];
  const have = new Map(model.nodes.map((n) => [n.id, n]));
  // parents first, so `in` can point at them
  const order = [...parsed.nodes].sort((a, b) => (a.parent ? 1 : 0) - (b.parent ? 1 : 0));
  for (const n of order) {
    const h = have.get(n.id);
    if (!h)
      ops.push({
        op: 'add',
        id: n.id,
        kind: n.shape,
        label: n.label,
        ...(n.parent ? { in: n.parent } : {}),
        ...(n.x != null && n.y != null ? { x: n.x, y: n.y, ...(n.w ? { w: n.w, h: n.h } : {}) } : {}),
        ...(n.style ? { style: n.style } : {}),
        ...(n.data ? { data: n.data } : {}),
        ...(n.tags ? { tags: n.tags } : {}),
        ...(n.body ? { body: n.body } : {}),
      });
    // a shape the import only names in a connection (`b` in a --> b) says nothing about its kind, label or container
    else if (n.implicit) continue;
    // member lines too, when the import has them (a class or ER diagram, a board)
    else {
      const body = n.body && JSON.stringify(n.body) !== JSON.stringify(h.body || []);
      // data the import carries (a CSV row's columns): changed keys are set; a column it owns (dataKeys) left empty is
      // cleared, and data it knows nothing about (a status set on the board) stays
      const own = (o, k) => (o && Object.hasOwn(o, k) ? o[k] : null);
      const dk = n.data
        ? [...new Set([...Object.keys(n.data), ...Object.keys(h.data || {})])].filter(
            (k) => own(n.data, k) !== own(h.data, k) && (Object.hasOwn(n.data, k) || n.dataKeys?.includes(k)),
          )
        : [];
      const data = dk.length ? Object.fromEntries(dk.map((k) => [k, own(n.data, k)])) : null;
      // fields an import says it does not have (a CSV with no kind, label, in or tags column) keep the board's
      const has = (f) => !n.absent?.includes(f);
      const tags = has('tags') && n.tags && JSON.stringify(n.tags) !== JSON.stringify(h.tags || []);
      const shape = has('shape') && h.shape !== n.shape,
        label = has('label') && h.label !== n.label,
        parent = has('parent') && (h.parent || null) !== (n.parent || null);
      if (body || data || tags || shape || label || parent)
        ops.push({
          op: 'update',
          id: n.id,
          ...(shape ? { kind: n.shape } : {}),
          ...(label ? { label: n.label } : {}),
          ...(parent ? { in: n.parent } : {}),
          ...(body ? { body: n.body } : {}),
          ...(data ? { data } : {}),
          ...(tags ? { tags: n.tags } : {}),
        });
    }
  }
  const sig = (e) => `${e.from} ${e.to}`;
  const pool = new Map(); for (const e of model.edges) (pool.get(sig(e)) || pool.set(sig(e), []).get(sig(e))).push(e);
  for (const e of parsed.edges) {
    // a connector with an =id (from a board, e.g. an SVG exported by Folio) is matched by it; others by their ends
    let ex = null;
    const take = (x) => { const l = pool.get(sig(x)); const i = l ? l.indexOf(x) : -1; if (i >= 0) l.splice(i, 1); return x; };
    if (e.id) { const hit = model.edges.find((x) => x.id === e.id); if (hit) ex = take(hit); }
    else { const hit = pool.get(sig(e))?.find((x) => !x.id || !parsed.edges.some((p) => p.id === x.id)); if (hit) ex = take(hit); }
    if (!ex)
      ops.push({
        op: 'connect',
        from: e.from,
        to: e.to,
        arrow: e.op,
        ...(e.id ? { id: e.id } : {}),
        ...(e.label ? { label: e.label } : {}),
        ...(e.start ? { start: e.start } : {}),
        ...(e.end ? { end: e.end } : {}),
        ...(e.fromPort ? { fromPort: e.fromPort } : {}),
        ...(e.toPort ? { toPort: e.toPort } : {}),
        ...(e.style ? { style: e.style } : {}),
        ...(e.tags ? { tags: e.tags } : {}),
        ...(e.data ? { data: e.data } : {}),
      });
    // matched by =id, the import may also have moved its ends
    else if (!e.soft) {
      // ends the import names (an ER cardinality, a Mermaid --o) are compared too; an arrow change resets them to its own
      const ends = {};
      for (const k of ['start', 'end'])
        if (e[k] !== undefined && (ex.op !== e.op ? ARROWS[e.op][k] || null : ex[k] || null) !== (e[k] || null)) ends[k] = e[k] || 'none';
      if (ex.op !== e.op || (ex.label || '') !== (e.label || '') || ex.from !== e.from || ex.to !== e.to || Object.keys(ends).length)
        ops.push({
          op: 'update_connector',
          id: ex.id || ex.key,
          ...(ex.op !== e.op ? { arrow: e.op } : {}),
          ...((ex.label || '') !== (e.label || '') ? { label: e.label || '' } : {}),
          ...(ex.from !== e.from ? { new_from: e.from } : {}),
          ...(ex.to !== e.to ? { new_to: e.to } : {}),
          ...ends,
        });
    }
  }
  // a shape whose import names its one parent (a CSV parent column, empty for none): when the board has exactly one
  // plain arrow into it and that arrow comes from another shape, it is the old parent's and goes. With several, which
  // one was the parent is not known, so all stay
  for (const n of parsed.nodes) {
    if (!Object.hasOwn(n, 'treeParent')) continue;
    const plain = model.edges.filter((e) => e.to === n.id && e.op === '->' && !e.label);
    if (plain.length !== 1 || plain[0].from === n.treeParent) continue;
    const list = pool.get(sig(plain[0])), i = list ? list.indexOf(plain[0]) : -1;
    if (i >= 0) { ops.push({ op: 'disconnect', id: plain[0].id || plain[0].key }); list.splice(i, 1); }
  }
  // drawings (Excalidraw freehand, a board's pen strokes and pictures): added once, by id; an id a shape or connector
  // already uses is left to the board
  const taken = new Set([...model.nodes.map((n) => n.id), ...model.edges.map((e) => e.id).filter(Boolean)]);
  for (const d of parsed.drawings || []) {
    if ((model.drawings || []).some((x) => x.id === d.id)) continue;
    ops.push({ op: 'draw', kind: d.kind, ...(taken.has(d.id) ? {} : { id: d.id }), x: d.x, y: d.y, src: d.src, ...(d.kind === 'image' ? { w: d.w, h: d.h } : {}), ...(d.style ? { style: d.style } : {}) });
  }
  // sequence structure (fragments, activations, autonumber): its message numbers are the import's, so it goes in only
  // when the board had no messages of its own to be merged with
  if (parsed.seq && parsed.edges.length && !messagesOf(model).length && (parsed.seq.fragments.length || parsed.seq.activations.length || parsed.seq.autonumber)) {
    const q = parsed.seq;
    ops.push({
      op: 'sequence',
      ...(q.autonumber ? { autonumber: q.autonumber.start, from: q.autonumber.from } : {}),
      fragments: q.fragments.map((f) => ({
        kind: f.kind,
        label: f.label,
        from: f.from,
        to: f.to ?? f.from - 1,
        depth: f.depth,
        branches: f.branches.map((b) => ({ label: b.label, at: b.at })),
      })),
      activations: q.activations.map((a) => ({ id: a.id, from: a.from, to: a.to })),
    });
  }
  if (replace) {
    for (const list of pool.values()) for (const e of list) ops.push({ op: 'disconnect', id: e.id || e.key });
    const keep = new Set(parsed.nodes.map((n) => n.id));
    const gone = model.nodes.filter((n) => !keep.has(n.id) && !n.implicit).map((n) => n.id);
    if (gone.length) ops.push({ op: 'remove', ids: gone });
  }
  // a board that was empty takes the flowchart's direction: its shapes are laid out that way (and pinned) in the same
  // batch, since the board's own direction is a front-matter setting the canvas does not rewrite. On a board that has
  // shapes, new ones are placed by the board's own direction.
  if (!model.nodes.length && ops.length && parsed.direction && parsed.nodes.every((n) => n.x == null)) ops.push({ op: 'layout', dir: parsed.direction, ...(parsed.engine ? { engine: parsed.engine } : {}) });
  return ops;
}

/**
 * a board (another file, a dropped SVG or PNG) as import input for mergeOpsFromMermaid. Everything a board holds comes
 * along: places, sizes, styles, tags, data and member lines of shapes; ports, styles, tags and data of connectors; pen
 * strokes and pictures.
 */
export function importFromBoard(m) {
  const some = (o) => (Array.isArray(o) ? o.length : Object.keys(o || {}).length) > 0;
  return {
    direction: m.settings?.direction || null,
    report: [],
    nodes: m.nodes
      .filter((n) => !n.implicit)
      .map((n) => ({
        id: n.id,
        shape: n.shape,
        label: n.label,
        parent: n.parent,
        ...(n.auto || n.x == null ? {} : { x: n.x, y: n.y, ...(n.sized ? { w: n.w, h: n.h } : {}) }),
        ...(some(n.style) ? { style: n.style } : {}),
        ...(some(n.tags) ? { tags: n.tags } : {}),
        ...(some(n.data) ? { data: n.data } : {}),
        ...(some(n.body) ? { body: n.body } : {}),
      })),
    edges: m.edges.map((e) => ({
      id: e.id,
      from: e.from,
      to: e.to,
      op: e.op,
      label: e.label,
      ...(e.fromPort ? { fromPort: e.fromPort } : {}),
      ...(e.toPort ? { toPort: e.toPort } : {}),
      ...(some(e.style) ? { style: e.style } : {}),
      ...(some(e.tags) ? { tags: e.tags } : {}),
      ...(some(e.data) ? { data: e.data } : {}),
    })),
    drawings: (m.drawings || []).map((d) => ({
      id: d.id,
      kind: d.kind,
      x: d.x,
      y: d.y,
      src: d.src,
      ...(d.kind === 'image' ? { w: d.w, h: d.h } : {}),
      ...(some(d.style) ? { style: d.style } : {}),
    })),
  };
}

/* ---------- export ---------- */
const OPS_OUT = {
  '->': ['-->'],
  '-->': ['-.->'],
  '->>': ['-->', 'message drawn as an arrow'],
  '-->>': ['-.->', 'return drawn as a dotted arrow'],
  '--': ['---'],
  '..': ['-.-'],
  '<->': ['<-->'],
  '-|>': ['-->', 'inheritance drawn as a plain arrow'],
  '..|>': ['-.->', 'realization drawn as a dotted arrow'],
  '*--': ['---', 'composition drawn as a plain line'],
  'o--': ['---', 'aggregation drawn as a plain line'],
  '..>': ['-.->'],
};
const outLabel = (s) => `"${String(s).replace(/"/g, '#quot;').replace(/\n/g, '<br>')}"`;
const outId = (id) => { const s = id.replace(/-/g, '_'); return s === 'end' ? 'end_' : s; };
/** Mermaid flowchart text from a board model: { text, warnings } (the view is never part of it) */
export function boardToMermaid(model, { direction } = {}) {
  const warnings = [];
  if (model.nodes.length && (model.edges.length || model.directives?.length) && model.nodes.every((n) => n.shape === 'lifeline') && messagesOf(model).length === model.edges.length) return sequenceToMermaid(model);
  const dir = direction || model.settings?.direction || 'LR';
  const lines = [`flowchart ${dir === 'TB' ? 'TB' : dir}`];
  if (model.title) lines.push(`  accTitle: ${model.title.replace(/\n/g, ' ')}`);
  if (model.description) lines.push(`  accDescr: ${model.description.replace(/\n/g, ' ')}`);
  const ids = new Map(); const taken = new Set();
  // ids that are already valid Mermaid ids keep their name; the others get one no other shape has (a-b and a_b never meet)
  for (const n of model.nodes) if (outId(n.id) === n.id) { taken.add(n.id); ids.set(n.id, n.id); }
  for (const n of model.nodes) { if (ids.has(n.id)) continue; let o = outId(n.id); while (taken.has(o)) o += '_'; taken.add(o); ids.set(n.id, o); warnings.push(`id ${n.id} written as ${o}`); }
  const home = containerMap(model.nodes), kids = new Map(); for (const n of model.nodes) { const p = home.get(n.id); (kids.get(p) || kids.set(p, []).get(p)).push(n); }
  const write = (n, ind) => {
    if (CONTAINERS.includes(n.shape) || kids.has(n.id)) {
      lines.push(`${ind}subgraph ${ids.get(n.id)} [${outLabel(n.label)}]`);
      for (const c of kids.get(n.id) || []) write(c, ind + '  ');
      lines.push(`${ind}end`);
      return;
    }
    const sh = SHAPES_OUT[n.shape];
    if (!sh) warnings.push(`${n.id}: ${n.shape} drawn as a rectangle`);
    else if (n.shape === 'ellipse') warnings.push(`${n.id}: ellipse drawn as a stadium (Mermaid has no ellipse; it comes back as a terminator)`);
    const [o, c] = sh || ['[', ']'];
    lines.push(`${ind}${ids.get(n.id)}${o}${outLabel(n.label)}${c}`);
    if (n.body?.length) warnings.push(`${n.id}: the members of a ${n.shape} are not exported`);
  };
  for (const n of kids.get(null) || []) write(n, '  ');
  for (const e of model.edges) {
    let [arrow, note] = OPS_OUT[e.op] || ['---', `${e.op} drawn as a line`];
    const k = ARROWS[e.op] || {};
    if (e.line !== k.line || (e.start || null) !== (k.start || null) || (e.end || null) !== (k.end || null)) { arrow = e.line === 'solid' ? (e.end ? '-->' : '---') : (e.end ? '-.->' : '-.-'); if (e.end === 'circle') arrow = arrow.replace(/>$/, 'o'); note = note || 'custom line ends simplified'; }
    if (note) warnings.push(`${e.from} ${e.op} ${e.to}: ${note}`);
    lines.push(`  ${ids.get(e.from) || outId(e.from)} ${arrow}${e.label ? `|${outLabel(e.label)}|` : ''} ${ids.get(e.to) || outId(e.to)}`);
  }
  if (model.nodes.some((n) => !n.auto || Object.keys(n.style || {}).length) || model.edges.some((e) => Object.keys(e.style || {}).length) || (model.rules || []).length) warnings.unshift('positions and styles (the view) are not part of Mermaid and were dropped');
  return { text: lines.join('\n') + '\n', warnings };
}

/** a board of lifelines and messages as a Mermaid sequence diagram, with its fragments, activations and autonumber */
function sequenceToMermaid(model) {
  const warnings = [], lines = ['sequenceDiagram'];
  const one = (t) => String(t ?? '').replace(/[#;%]/g, (c) => (c === '#' ? '#35;' : c === ';' ? '#59;' : '#37;')).replace(/\n/g, '<br/>');
  if (model.title) lines.push(`  title ${one(model.title)}`);
  if (model.description) lines.push(`  accDescr: ${one(model.description)}`);
  const ids = new Map(model.nodes.map((n) => [n.id, /^\w+(?:-\w+)*$/.test(n.id) ? n.id : n.id.replace(/[^\w-]+/g, '_')]));
  for (const n of model.nodes) lines.push(`  participant ${ids.get(n.id)}${n.label && n.label !== n.id ? ` as ${one(n.label)}` : ''}`);
  const by = new Map(); for (const d of model.directives || []) (by.get(d.after) || by.set(d.after, []).get(d.after)).push(d);
  let depth = 0;
  const dirLines = (key) => { for (const d of by.get(key) || []) {
    const open = FRAGMENTS.includes(d.w), end = d.w === 'end', branch = Object.values(BRANCHES).includes(d.w);
    if (end) depth = Math.max(0, depth - 1);
    const ind = '  '.repeat(1 + depth - (branch ? 1 : 0));
    lines.push(`${ind}${d.w === 'autonumber' ? (d.start != null ? `autonumber ${d.start}` : 'autonumber') : d.id ? `${d.w} ${d.id}` : `${d.w}${d.label ? ' ' + one(d.label) : ''}`}`);
    if (open) depth++;
  } };
  dirLines(null);
  for (const e of model.edges) {
    const ret = ['-->>', '-->', '..>'].includes(e.op), arrow = ret ? '-->>' : '->>';
    if (!['->>', '-->>'].includes(e.op)) warnings.push(`${e.from} ${e.op} ${e.to}: written as ${arrow}`);
    lines.push(`${'  '.repeat(1 + depth)}${ids.get(e.from)}${arrow}${ids.get(e.to)}:${e.label ? ' ' + one(e.label) : ''}`);
    dirLines(e.key);
  }
  if (model.nodes.some((n) => !n.auto || Object.keys(n.style || {}).length) || model.edges.some((e) => Object.keys(e.style || {}).length) || (model.rules || []).length) warnings.unshift('positions and styles (the view) are not part of Mermaid and were dropped');
  return { text: lines.join('\n') + '\n', warnings };
}

/**
 * A Mermaid board file as a visual board file (#465): the diagram is read like an import, so every construct the board
 * cannot draw comes back in report, one line each. One way only: a visual board never becomes text again. The heading of
 * the file names the new board; prose around the old block is not carried over (the caller keeps the file or asks first).
 */
export function visualFromDiagramFile(text, { to = 'board' } = {}) {
  text = String(text ?? '');
  const kind = diagramKind(text);
  if (kind !== 'mermaid' && kind !== 'plantuml') throw Object.assign(new Error('Only a Mermaid or PlantUML diagram can be turned into a visual board here.'), { code: 'not-text-diagram' });
  const FM = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/;
  const body = text.replace(FM, '');
  const title = /^#[ \t]+(.+?)[ \t]*$/m.exec(body)?.[1] || '';
  let src = diagramSource(text, kind).replace(FM, ''), pre = [];
  if (kind === 'plantuml') { const t = plantumlToMermaid(src); src = t.text; pre = t.report; } // PlantUML goes through Mermaid, as far as the subset reaches
  if (!src.trim()) throw Object.assign(new Error(`Nothing to convert: ${pre[0]?.reason || 'the diagram is empty'}.`), { code: 'empty' });
  const { text: out, report, parsed } = boardFromMermaid(src, { title });
  if (!parsed.nodes.length) throw Object.assign(new Error(report[0]?.reason ? `Nothing to convert: ${report[0].reason}.` : 'Nothing to convert: the diagram has no shapes.'), { code: 'empty' });
  // what else the file holds (prose, a second block) is not carried over: the caller warns before it replaces the file
  const rest = withDiagramSource(text, '', kind).replace(new RegExp(`^(\`{3,}|~{3,})[ \\t]*${kind}\\b[^\\r\\n]*\\r?\\n(\`{3,}|~{3,})[ \\t]*(\\r?\\n|$)`, 'm'), '').replace(/^#[ \t]+.+$/m, '').trim(); // the same block boundaries as the conversion
  if (to === 'excalidraw' && parsed.seq) throw Object.assign(new Error('A sequence diagram cannot be drawn as an Excalidraw drawing: its messages have no layout there. Convert it to a visual board instead.'), { code: 'sequence-excalidraw' });
  if (to === 'excalidraw') { // the same reading, drawn as an Excalidraw scene (the board model is only the go-between)
    const bm = boardModel(parseBoardDoc(out)), ex = boardToExcalidraw(bm), seq = bm.directives?.length ? [{ reason: 'sequence fragments, activations and autonumbering are not drawn' }] : [];
    const head = /^#[ \t]+.+$/m.exec(out)?.[0] || '# Imported diagram';
    const doc = `${head}\n\n\`\`\`excalidraw\n${excalidrawText(JSON.parse(ex.text))}\n\`\`\`\n`;
    // the result must open as an Excalidraw drawing with something in it (a heading that opens a comment would hide the block)
    if (diagramKind(doc) !== 'excalidraw' || !excalidrawScene(doc).elements.length) throw Object.assign(new Error('Nothing to convert: the diagram has no shapes Folio can draw.'), { code: 'empty' });
    return { text: doc, report: [...pre, ...report, ...seq, ...(parsed.description ? [{ reason: 'the diagram description is not carried over' }] : []), ...ex.warnings.map((w) => ({ reason: w }))], dropsText: rest.length > 0 };
  }
  return { text: out, report: [...pre, ...report], dropsText: rest.length > 0 };
}
