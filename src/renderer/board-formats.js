// Folio — D2, Graphviz DOT and JSON Canvas in and out of board-md. Each reader returns the same import shape as the
// Mermaid one ({ direction, nodes, edges, report }), so merging by id, the report of what could not be mapped and the new
// board text are shared. D2 and DOT carry meaning only (shapes arrive auto, the layout places them); JSON Canvas also
// carries places and sizes. Writers return { text, warnings }: one warning per thing the other format cannot hold.
import { CONTAINERS, containerMap, autoLayout } from './board-core.js';
import { parseBoardDoc, boardModel, writeBoardDoc } from './board-doc.js';
import { applyOps } from './board-ops.js';
import { mergeOpsFromMermaid } from './board-mermaid.js';
import { isOutline } from './board-data.js';

const ID_OK = /^[A-Za-z_][\w-]*$/;
/** a board id for a foreign name: kept when it is one, else made from it; never one already taken */
export function idMaker() {
  const used = new Set();
  return (raw) => {
    let base = String(raw).trim();
    if (!ID_OK.test(base)) base = base.replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '') || 'n';
    if (!/^[A-Za-z_]/.test(base)) base = 'n_' + base;
    let id = base, i = 2; while (used.has(id)) id = `${base}_${i++}`;
    used.add(id); return id;
  };
}
export const opFor = ({ line = 'solid', start = false, end = true }) => {
  if (start && end) return '<->';
  if (line === 'dashed') return end ? '-->' : '..';
  return end ? '->' : '--';
};

/** a new .board.md text from an import: { text, report } (places from the source are kept, the rest is laid out) */
export function boardFromImport(parsed, { title = '' } = {}) {
  const dir = parsed.direction || 'LR';
  const head = `---\nboard: { version: 1, direction: ${dir} }\n---\n\n# ${String(title || 'Imported diagram').replace(/[\r\n]+/g, ' ')}\n\n`;
  const doc = parseBoardDoc(head + '```board\n```\n');
  const model = boardModel(doc);
  const ops = mergeOpsFromMermaid(model, parsed);
  const r = applyOps(model, ops);
  return { text: writeBoardDoc(doc, r.model), report: parsed.report };
}

/* ---------- D2 ---------- */
const D2_DIRS = { right: 'LR', down: 'TB', left: 'RL', up: 'BT' };
const D2_OUT_DIRS = { LR: 'right', TB: 'down', RL: 'left', BT: 'up' };
const D2_SHAPES = {
  rectangle: 'rect',
  square: 'rect',
  page: 'document',
  document: 'document',
  parallelogram: 'parallelogram',
  cylinder: 'cylinder',
  queue: 'queue',
  package: 'package',
  step: 'step',
  callout: 'callout',
  person: 'actor',
  diamond: 'diamond',
  oval: 'ellipse',
  circle: 'circle',
  hexagon: 'hexagon',
  cloud: 'cloud',
  text: 'text',
  class: 'class',
  sql_table: 'table',
  stored_data: 'cylinder',
};
const D2_PROPS = ['shape', 'label', 'style', 'icon', 'tooltip', 'link', 'near', 'width', 'height', 'constraint', 'class', 'grid-rows', 'grid-columns'];
const D2_OUT = {
  rect: 'rectangle',
  rounded: 'rectangle',
  ellipse: 'oval',
  circle: 'circle',
  diamond: 'diamond',
  hexagon: 'hexagon',
  parallelogram: 'parallelogram',
  cloud: 'cloud',
  cylinder: 'cylinder',
  document: 'page',
  callout: 'callout',
  step: 'step',
  text: 'text',
  actor: 'person',
  package: 'package',
  class: 'class',
  table: 'sql_table',
  queue: 'queue',
};
const d2Unquote = (s) => { const t = String(s).trim(); return /^"([\s\S]*)"$/.test(t) || /^'([\s\S]*)'$/.test(t) ? t.slice(1, -1).replace(/\\"/g, '"').replace(/\\n/g, '\n') : t; };
/** split at a separator outside quotes and braces */
function splitTop(s, sep) {
  const out = []; let depth = 0, q = null, cur = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === q && s[i - 1] !== '\\') q = null; cur += ch; continue; }
    if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
    if (ch === '{') depth++; if (ch === '}') depth--;
    if (!depth && s.startsWith(sep, i)) { out.push(cur); cur = ''; i += sep.length - 1; continue; }
    cur += ch;
  }
  out.push(cur); return out;
}
const EDGE_RE = /(<->|<-|->|--)/;
/** split an edge chain `a -> b <- c` into refs and operators (outside quotes) */
function d2Chain(s) {
  const parts = []; let q = null, cur = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === q) q = null; cur += ch; continue; }
    if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
    const m = EDGE_RE.exec(s.slice(i, i + 3)); if (m && m.index === 0) { parts.push(cur.trim(), m[1]); cur = ''; i += m[1].length - 1; continue; }
    cur += ch;
  }
  parts.push(cur.trim()); return parts;
}

/** read a D2 diagram (keys, labels, shapes, containers, connections and labels, direction) */
export function parseD2(text) {
  const report = [], nodes = new Map(), edges = []; let direction = null;
  const makeId = idMaker(), byPath = new Map();
  const node = (path, line) => {
    const key = path.join('.');
    if (byPath.has(key)) return nodes.get(byPath.get(key));
    if (path.length > 1) node(path.slice(0, -1), line); // a.b makes a too
    const raw = path.at(-1), id = makeId(d2Unquote(raw));
    const n = { id, shape: 'rect', label: d2Unquote(raw), parent: path.length > 1 ? byPath.get(path.slice(0, -1).join('.')) : null, implicit: true };
    byPath.set(key, id); nodes.set(id, n); return n;
  };
  const pathOf = (ref, scope) => [...scope, ...splitTop(ref.trim(), '.').map((p) => p.trim()).filter(Boolean)];
  const setProp = (n, prop, value, line, raw) => {
    const v = d2Unquote(value); delete n.implicit;
    if (prop === 'shape') { if (D2_SHAPES[v]) n.shape = D2_SHAPES[v]; else report.push({ line, text: raw, reason: `shape ${v} drawn as a rectangle` }); }
    else if (prop === 'label') n.label = v;
    else report.push({ line, text: raw, reason: `${prop} is not part of a board` });
  };
  // statements: one per line or ;, with { } opening and closing a scope; a block after `style` or a property is skipped
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const scope = []; const kinds = []; // kinds: 'node' (a container scope) or 'skip' (a style or property block)
  const stmts = [];
  lines.forEach((l, i) => {
    let s = '', q = null; for (const ch of l) { if (q) { if (ch === q) q = null; } else if (ch === '"' || ch === "'") q = ch; else if (ch === '#') break; s += ch; }
    for (const part of splitTop(s, ';')) if (part.trim()) stmts.push({ s: part.trim(), line: i + 1 });
  });
  let skip = 0;
  for (const { s, line } of stmts) {
    if (skip) { skip += (s.match(/\{/g) || []).length - (s.match(/\}/g) || []).length; continue; }
    if (s === '}') { if (kinds.pop() === 'node') scope.pop(); continue; }
    let body = s, block = false, inline = null;
    const braceAt = (() => { let q = null; for (let i = 0; i < s.length; i++) { const ch = s[i]; if (q) { if (ch === q) q = null; continue; } if (ch === '"' || ch === "'") q = ch; else if (ch === '{') return i; } return -1; })();
    if (braceAt >= 0) {
      const tail = s.slice(braceAt);
      if (/\}\s*$/.test(tail) && (tail.match(/\{/g) || []).length === (tail.match(/\}/g) || []).length) inline = tail.slice(1, -1);
      else block = true;
      body = s.slice(0, braceAt).trim();
    }
    const colon = splitTop(body, ':');
    const lhs = colon[0].trim(), rhs = colon.length > 1 ? colon.slice(1).join(':').trim() : '';
    if (/^(vars|classes|layers|scenarios|steps|imports)$/.test(lhs) || /^\.\.\.@/.test(lhs)) { report.push({ line, text: s, reason: `${lhs} is not part of a board` }); if (block) skip = 1; continue; }
    if (lhs === 'direction') { if (scope.length) report.push({ line, text: s, reason: 'a direction inside a container is not part of a board' }); else if (D2_DIRS[d2Unquote(rhs)]) direction = D2_DIRS[d2Unquote(rhs)]; if (block) skip = 1; continue; }
    if (/^\(.*\)\[\d+\]/.test(lhs)) { report.push({ line, text: s, reason: 'styling a connection by index is not part of a board' }); if (block) skip = 1; continue; }
    const chain = d2Chain(lhs);
    if (chain.length >= 3) {
      // a connection (or a chain of them); its label after the colon, its style in braces
      let dashed = false, label = d2Unquote(rhs);
      for (const p of splitTop(inline || '', ';').map((x) => x.trim()).filter(Boolean)) {
        const [k, ...v] = splitTop(p, ':'); const key = k.trim(), val = d2Unquote(v.join(':'));
        if (key === 'style.stroke-dash' && Number(val) > 0) dashed = true;
        else if (key === 'label') label = val;
        else report.push({ line, text: s, reason: `${key} on a connection is not part of a board` });
      }
      if (block) { report.push({ line, text: s, reason: 'a connection block is read for its label only' }); skip = 1; }
      for (let i = 0; i + 2 < chain.length; i += 2) {
        let a = node(pathOf(chain[i], scope), line), b = node(pathOf(chain[i + 2], scope), line), op = chain[i + 1];
        if (op === '<-') { [a, b] = [b, a]; op = '->'; }
        const k = op === '<->' ? { start: true, end: true } : op === '--' ? { end: false } : {};
        edges.push({ from: a.id, to: b.id, op: opFor({ line: dashed ? 'dashed' : 'solid', ...k }), label });
      }
      continue;
    }
    const path = pathOf(lhs, scope);
    // a property of the scope's shape (shape: circle) or of a shape by path (a.shape: circle, a.style.fill: red)
    const at = path.findIndex((p) => D2_PROPS.includes(p) || p.startsWith('style.'));
    if (at >= 0) {
      const last = path.slice(at).join('.');
      const owner = at > 0 ? node(path.slice(0, at), line) : null;
      if (last === 'style' || last.startsWith('style.')) report.push({ line, text: s, reason: 'styles are not imported' });
      else if (owner) setProp(owner, last, rhs, line, s);
      else report.push({ line, text: s, reason: `${last} at the top level is not part of a board` });
      if (block) skip = 1;
      continue;
    }
    const n = node(path, line); delete n.implicit;
    if (rhs) n.label = d2Unquote(rhs);
    for (const p of splitTop(inline || '', ';').map((x) => x.trim()).filter(Boolean)) { const [k, ...v] = splitTop(p, ':'); setProp(n, k.trim(), v.join(':'), line, s); }
    if (block) { scope.push(...splitTop(lhs, '.').map((x) => x.trim())); kinds.push('node'); }
  }
  // a shape that holds others is a group on the board
  for (const n of nodes.values()) if ([...nodes.values()].some((c) => c.parent === n.id) && !CONTAINERS.includes(n.shape)) n.shape = 'group';
  return { direction, nodes: [...nodes.values()], edges, report };
}

const d2Str = (s) => (/^[\w-]+$/.test(s) ? s : JSON.stringify(String(s)));
const d2Label = (s) => JSON.stringify(String(s));
/** D2 text from a board model: shapes (in their containers), labels, shapes' kinds and connections */
export function boardToD2(model) {
  const warnings = [], lines = [];
  const dir = model.settings?.direction || 'LR';
  lines.push(`direction: ${D2_OUT_DIRS[dir] || 'right'}`, '');
  const home = containerMap(model.nodes), kids = new Map();
  for (const n of model.nodes) { const p = home.get(n.id); (kids.get(p) || kids.set(p, []).get(p)).push(n); }
  const pathOf = (id) => { const p = []; for (let c = id; c; c = home.get(c)) p.unshift(d2Str(c)); return p.join('.'); };
  const write = (n, ind) => {
    const box = CONTAINERS.includes(n.shape) || kids.has(n.id);
    const sh = box ? null : D2_OUT[n.shape];
    if (!box && !sh) warnings.push(`${n.id}: ${n.shape} drawn as a rectangle`);
    if (n.body?.length) warnings.push(`${n.id}: the members of a ${n.shape} are not exported`);
    const props = sh && sh !== 'rectangle' ? `shape: ${sh}` : '';
    const head = n.label === n.id ? `${d2Str(n.id)}${box || props ? ':' : ''}` : `${d2Str(n.id)}: ${d2Label(n.label)}`; // a label that is the key is left out
    if (box) {
      lines.push(`${ind}${head} {`);
      for (const c of kids.get(n.id) || []) write(c, ind + '  ');
      lines.push(`${ind}}`);
    } else lines.push(`${ind}${head}${props ? ` {${props}}` : ''}`);
  };
  for (const n of kids.get(null) || []) write(n, '');
  if (model.edges.length) lines.push('');
  for (const e of model.edges) {
    const k = { line: e.line, start: !!e.start, end: !!e.end };
    const op = k.start && k.end ? '<->' : k.end ? '->' : k.start ? '<-' : '--';
    if ((e.end && e.end !== 'arrow') || (e.start && e.start !== 'arrow')) warnings.push(`${e.from} ${e.op} ${e.to}: its heads are drawn as arrows`);
    const style = e.line === 'dashed' || e.line === 'dotted' ? ' {style.stroke-dash: 3}' : '';
    lines.push(`${pathOf(e.from)} ${op} ${pathOf(e.to)}${e.label ? `: ${d2Label(e.label)}` : style ? ':' : ''}${style}`);
  }
  if (model.nodes.some((n) => !n.auto || Object.keys(n.style || {}).length)) warnings.unshift('positions and styles (the view) are not part of D2; D2 lays the diagram out itself');
  return { text: lines.join('\n') + '\n', warnings };
}

/* ---------- Graphviz DOT ---------- */
const DOT_SHAPES = {
  box: 'rect',
  rect: 'rect',
  rectangle: 'rect',
  square: 'rect',
  ellipse: 'ellipse',
  oval: 'ellipse',
  circle: 'circle',
  doublecircle: 'circle',
  diamond: 'diamond',
  cylinder: 'cylinder',
  note: 'note',
  folder: 'package',
  tab: 'package',
  hexagon: 'hexagon',
  parallelogram: 'parallelogram',
  trapezium: 'trapezoid',
  plaintext: 'text',
  plain: 'text',
  none: 'text',
  component: 'component',
  star: 'star',
  triangle: 'triangle',
  point: 'initial',
  Mrecord: 'rounded',
  record: 'rect',
};
const DOT_OUT = {
  rect: 'box',
  rounded: 'box',
  ellipse: 'ellipse',
  circle: 'circle',
  diamond: 'diamond',
  cylinder: 'cylinder',
  note: 'note',
  package: 'folder',
  hexagon: 'hexagon',
  parallelogram: 'parallelogram',
  trapezoid: 'trapezium',
  text: 'plaintext',
  component: 'component',
  star: 'star',
  triangle: 'triangle',
  initial: 'point',
};
const DOT_DIRS = { LR: 'LR', RL: 'RL', TB: 'TB', BT: 'BT' };
function dotTokens(text) {
  const out = []; const s = String(text); let i = 0, line = 1;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '\n') { line++; i++; continue; }
    if (/\s/.test(ch)) { i++; continue; }
    if (s.startsWith('//', i) || (ch === '#' && (i === 0 || s[i - 1] === '\n'))) { while (i < s.length && s[i] !== '\n') i++; continue; }
    if (s.startsWith('/*', i)) { const e = s.indexOf('*/', i + 2); const end = e < 0 ? s.length : e + 2; line += (s.slice(i, end).match(/\n/g) || []).length; i = end; continue; }
    if (s.startsWith('->', i) || s.startsWith('--', i)) { out.push({ t: 'op', v: s.slice(i, i + 2), line }); i += 2; continue; }
    if ('{}[];,=:'.includes(ch)) { out.push({ t: ch, line }); i++; continue; }
    if (ch === '"') {
      let j = i + 1,
        v = '';
      while (j < s.length && s[j] !== '"') {
        if (s[j] === '\\' && j + 1 < s.length) {
          v += s[j + 1] === 'n' || s[j + 1] === 'l' || s[j + 1] === 'r' ? '\n' : s[j + 1];
          j += 2;
          continue;
        }
        if (s[j] === '\n') line++;
        v += s[j++];
      }
      out.push({ t: 'id', v, line, q: true });
      i = j + 1;
      continue;
    }
    if (ch === '<') { let d = 0, j = i; do { if (s[j] === '<') d++; if (s[j] === '>') d--; j++; } while (j < s.length && d > 0); out.push({ t: 'id', v: s.slice(i + 1, j - 1).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(), line, html: true }); i = j; continue; }
    const m = /^(-?(\.\d+|\d+(\.\d*)?)|[A-Za-z_\u0080-￿][\w\u0080-￿]*)/.exec(s.slice(i));
    if (m) { out.push({ t: 'id', v: m[0], line }); i += m[0].length; continue; }
    out.push({ t: 'junk', v: ch, line }); i++;
  }
  return out;
}

/** read a Graphviz graph (nodes, labels, shapes, edges and chains, clusters as containers, rankdir) */
export function parseDot(text) {
  const T = dotTokens(text), report = [], nodes = new Map(), edges = []; let direction = null, i = 0;
  const makeId = idMaker(), idOf = new Map();
  const peek = (k = 0) => T[i + k], eat = (t) => (T[i]?.t === t ? T[i++] : null);
  let directed = true;
  while (T[i] && T[i].t === 'id' && /^(strict)$/i.test(T[i].v)) i++;
  if (T[i]?.t === 'id' && /^(di)?graph$/i.test(T[i].v)) { directed = /^digraph$/i.test(T[i].v); i++; if (T[i]?.t === 'id') i++; }
  else report.push({ line: 1, text: T[0]?.v || '', reason: 'this does not start with graph or digraph' });
  const attrs = () => { const a = {}; while (eat('[')) { while (T[i] && T[i].t !== ']') { const k = eat('id'); if (eat('=')) { const v = eat('id'); if (k && v) a[k.v] = v.v; } eat(',') || eat(';'); if (!k) i++; } eat(']'); } return a; };
  const nodeOf = (name, parent, defaults, line, idBase = name) => {
    if (idOf.has(name)) return nodes.get(idOf.get(name));
    const id = makeId(idBase); idOf.set(name, id);
    const n = { id, shape: DOT_SHAPES[defaults.shape] || (defaults.shape ? 'rect' : 'ellipse'), label: name, parent };
    nodes.set(id, n); return n;
  };
  const apply = (n, a, line) => {
    if (a.label != null && a.label !== '\\N') n.label = a.label.replace(/\\N/g, n.label);
    if (a.shape) { if (DOT_SHAPES[a.shape]) n.shape = DOT_SHAPES[a.shape]; else { n.shape = 'rect'; report.push({ line, text: `shape=${a.shape}`, reason: `shape ${a.shape} drawn as a rectangle` }); } }
    for (const k of Object.keys(a)) if (!['label', 'shape'].includes(k)) report.push({ line, text: `${k}=${a[k]}`, reason: `${k} is not part of a board` });
  };
  const stmts = (parent, nodeDefaults, edgeDefaults) => {
    while (T[i] && T[i].t !== '}') {
      const t = T[i], line = t.line;
      if (eat(';') || eat(',')) continue;
      if (t.t === 'id' && /^(graph|node|edge)$/i.test(t.v) && peek(1)?.t === '[') {
        i++; const a = attrs();
        if (/^node$/i.test(t.v)) Object.assign(nodeDefaults, a);
        else if (/^edge$/i.test(t.v)) Object.assign(edgeDefaults, a);
        else { if (a.rankdir && !parent) direction = DOT_DIRS[a.rankdir.toUpperCase()] || direction; if (a.label && parent) nodes.get(parent).label = a.label; }
        continue;
      }
      if (t.t === 'id' && /^subgraph$/i.test(t.v) || t.t === '{') {
        if (t.t === 'id') i++;
        const name = T[i]?.t === 'id' ? T[i++].v : null;
        if (!eat('{')) continue;
        const cluster = name && /^cluster/i.test(name);
        let p = parent;
        if (cluster) { const bare = name.replace(/^cluster_?/i, '') || name; const c = nodeOf(name, parent, {}, line, bare); c.shape = 'group'; c.label = bare; p = c.id; }
        stmts(p, { ...nodeDefaults }, { ...edgeDefaults });
        eat('}');
        continue;
      }
      if (t.t === 'id' && peek(1)?.t === '=') { i += 2; const v = eat('id'); if (/^rankdir$/i.test(t.v) && v && !parent) direction = DOT_DIRS[v.v.toUpperCase()] || direction; else if (/^label$/i.test(t.v) && v && parent) nodes.get(parent).label = v.v; continue; }
      if (t.t === 'id') {
        // a node, or an edge chain a -> b -> c
        const chain = [t.v]; i++;
        if (eat(':')) { eat('id'); if (eat(':')) eat('id'); report.push({ line, text: t.v, reason: 'ports are not imported' }); }
        while (peek()?.t === 'op') { i++; const nx = eat('id'); if (!nx) break; chain.push(nx.v); if (eat(':')) { eat('id'); if (eat(':')) eat('id'); } }
        const a = attrs();
        if (chain.length === 1) { const known = idOf.has(t.v), n = nodeOf(t.v, parent, nodeDefaults, line); delete n.implicit; apply(n, { ...(known ? {} : nodeDefaults), ...a }, line); continue; }
        const ea = { ...edgeDefaults, ...a };
        for (const name of chain) { if (!idOf.has(name)) { const n = nodeOf(name, parent, nodeDefaults, line); apply(n, { ...nodeDefaults }, line); n.implicit = true; } }
        const dashed = /dashed|dotted/.test(ea.style || '');
        const dir = ea.dir || (directed ? 'forward' : 'none');
        const tri = /empty|onormal/.test(ea.arrowhead || '');
        for (let k = 0; k + 1 < chain.length; k++) {
          // ltail/lhead (with compound=true) clip the edge at a cluster: on a board it joins that container
          let from = (k === 0 && idOf.get(ea.ltail)) || idOf.get(chain[k]), to = (k + 2 === chain.length && idOf.get(ea.lhead)) || idOf.get(chain[k + 1]);
          if (dir === 'back') [from, to] = [to, from];
          const op = tri ? (dashed ? '..|>' : '-|>') : opFor({ line: dashed ? 'dashed' : 'solid', start: dir === 'both', end: dir !== 'none' });
          edges.push({ from, to, op, label: ea.label || '' });
        }
        for (const k of Object.keys(ea)) if (!['label', 'style', 'dir', 'arrowhead', ...(idOf.has(ea[k]) ? ['ltail', 'lhead'] : [])].includes(k)) report.push({ line, text: `${k}=${ea[k]}`, reason: `${k} on an edge is not part of a board` });
        continue;
      }
      report.push({ line, text: t.v || t.t, reason: 'not understood' }); i++;
    }
  };
  if (eat('{')) stmts(null, {}, {});
  return { direction, nodes: [...nodes.values()], edges, report };
}

// a JSON string's escapes for quote, backslash and newline are DOT's own
const dotStr = (s) => JSON.stringify(String(s));
/** DOT text from a board model: a digraph with clusters for containers */
export function boardToDot(model) {
  const warnings = [], lines = [];
  lines.push(`digraph ${dotStr(model.title || 'board')} {`, `  rankdir=${model.settings?.direction || 'LR'};`);
  const home = containerMap(model.nodes), kids = new Map();
  for (const n of model.nodes) { const p = home.get(n.id); (kids.get(p) || kids.set(p, []).get(p)).push(n); }
  const write = (n, ind) => {
    if (CONTAINERS.includes(n.shape) || kids.has(n.id)) {
      lines.push(`${ind}subgraph ${dotStr('cluster_' + n.id)} {`, `${ind}  label=${dotStr(n.label)};`);
      for (const c of kids.get(n.id) || []) write(c, ind + '  ');
      lines.push(`${ind}}`);
      return;
    }
    const sh = DOT_OUT[n.shape];
    if (!sh) warnings.push(`${n.id}: ${n.shape} drawn as a box`);
    if (n.body?.length) warnings.push(`${n.id}: the members of a ${n.shape} are not exported`);
    lines.push(`${ind}${dotStr(n.id)} [label=${dotStr(n.label)}, shape=${sh || 'box'}${n.shape === 'rounded' ? ', style=rounded' : ''}];`);
  };
  for (const n of kids.get(null) || []) write(n, '  ');
  // Graphviz edges join nodes: a connector to a container is drawn to a node inside it, clipped at the cluster (lhead/ltail)
  const isBox = (id) => kids.has(id) || CONTAINERS.includes(model.nodes.find((n) => n.id === id)?.shape);
  const inner = (id) => { for (const c of kids.get(id) || []) { const x = isBox(c.id) ? inner(c.id) : c.id; if (x) return x; } return null; };
  let compound = false;
  for (const e of model.edges) {
    const a = [];
    let from = e.from, to = e.to;
    if (isBox(from)) { from = inner(e.from); a.push(`ltail=${dotStr('cluster_' + e.from)}`); }
    if (isBox(to)) { to = inner(e.to); a.push(`lhead=${dotStr('cluster_' + e.to)}`); }
    if (!from || !to) { warnings.push(`${e.from} ${e.op} ${e.to}: a connector to an empty container is not exported`); continue; }
    if (a.length) compound = true;
    if (e.label) a.push(`label=${dotStr(e.label)}`);
    if (e.line === 'dashed') a.push('style=dashed'); else if (e.line === 'dotted') a.push('style=dotted');
    if (e.start && e.end) a.push('dir=both'); else if (!e.end && e.start) a.push('dir=back'); else if (!e.end) a.push('dir=none');
    if (e.end === 'triangle') a.push('arrowhead=empty'); else if (e.end && e.end !== 'arrow') warnings.push(`${e.from} ${e.op} ${e.to}: its end is drawn as an arrow`);
    if (e.start && e.start !== 'arrow') warnings.push(`${e.from} ${e.op} ${e.to}: its start is drawn as an arrow`);
    lines.push(`  ${dotStr(from)} -> ${dotStr(to)}${a.length ? ` [${a.join(', ')}]` : ''};`);
  }
  if (compound) lines.splice(1, 0, '  compound=true;');
  lines.push('}');
  if (model.nodes.some((n) => !n.auto || Object.keys(n.style || {}).length)) warnings.unshift('positions and styles (the view) are not exported; Graphviz lays the graph out itself');
  return { text: lines.join('\n') + '\n', warnings };
}

/* ---------- JSON Canvas (jsoncanvas.org, version 1.0) ---------- */
const CANVAS_COLORS = { 1: '#e03131', 2: '#e8590c', 3: '#f08c00', 4: '#2f9e44', 5: '#0c8599', 6: '#7048e8' };
const SIDES = ['top', 'right', 'bottom', 'left'];
export const HEX = /^#[0-9a-f]{3}([0-9a-f]{3})?$/i;
/** read a JSON Canvas: text, file and link cards become shapes, groups containers (by geometry), edges connectors */
export function parseCanvas(source) {
  const report = []; let c;
  try { c = typeof source === 'string' ? JSON.parse(source) : source; } catch (e) { throw new Error(`This is not JSON Canvas: ${e.message}`); }
  if (!c || !Array.isArray(c.nodes)) throw new Error('This is not JSON Canvas: there is no nodes list.');
  const makeId = idMaker(), idOf = new Map(), nodes = [];
  const num = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0);
  for (const n of c.nodes) {
    if (!n || typeof n !== 'object' || n.id == null) { report.push({ line: 0, text: JSON.stringify(n).slice(0, 60), reason: 'a node without an id' }); continue; }
    const id = makeId(n.id); idOf.set(String(n.id), id);
    const out = { id, shape: 'rect', label: '', parent: null, x: num(n.x), y: num(n.y), w: Math.max(8, num(n.width)), h: Math.max(8, num(n.height)) };
    if (n.type === 'group') { out.shape = 'group'; out.label = String(n.label ?? ''); if (n.background) report.push({ line: 0, text: String(n.id), reason: 'a group background is not imported' }); }
    else if (n.type === 'file') { out.shape = 'document'; out.label = String(n.file ?? '') + (n.subpath ? String(n.subpath) : ''); out.data = { file: String(n.file ?? '') }; }
    else if (n.type === 'link') { out.shape = 'browser'; out.label = String(n.url ?? ''); out.data = { link: String(n.url ?? '') }; }
    else { if (n.type !== 'text') report.push({ line: 0, text: String(n.id), reason: `a ${n.type} node drawn as text` }); out.label = String(n.text ?? ''); }
    if (out.label.length > 2000) { out.label = out.label.slice(0, 2000); report.push({ line: 0, text: String(n.id), reason: 'a long card text was cut to 2000 characters' }); }
    const col = n.color != null ? (CANVAS_COLORS[n.color] || (HEX.test(String(n.color)) ? String(n.color) : null)) : null;
    if (col) out.style = { stroke: col };
    nodes.push(out);
  }
  // a card inside a group's rectangle is in it (the smallest group that holds it)
  const groups = nodes.filter((n) => n.shape === 'group');
  for (const n of nodes) {
    const holds = groups.filter((g) => g !== n && n.x >= g.x && n.y >= g.y && n.x + n.w <= g.x + g.w && n.y + n.h <= g.y + g.h && !(g.w * g.h < n.w * n.h));
    holds.sort((a, b) => a.w * a.h - b.w * b.h);
    if (holds[0]) n.parent = holds[0].id;
  }
  const edges = [];
  for (const e of Array.isArray(c.edges) ? c.edges : []) {
    const from = idOf.get(String(e.fromNode)), to = idOf.get(String(e.toNode));
    if (!from || !to) { report.push({ line: 0, text: String(e.id), reason: 'an edge to a node that is not there' }); continue; }
    const start = e.fromEnd === 'arrow', end = e.toEnd !== 'none';
    let out = { from, to, op: opFor({ start, end }), label: String(e.label ?? ''), ...(ID_OK.test(String(e.id)) ? { id: String(e.id) } : {}) };
    if (SIDES.includes(e.fromSide)) out.fromPort = e.fromSide;
    if (SIDES.includes(e.toSide)) out.toPort = e.toSide;
    if (start && !end) out = { ...out, from: to, to: from, op: '->', fromPort: out.toPort, toPort: out.fromPort };
    const col = e.color != null ? (CANVAS_COLORS[e.color] || (HEX.test(String(e.color)) ? String(e.color) : null)) : null;
    if (col) out.style = { stroke: col };
    edges.push(out);
  }
  // parents first, so a container exists before what is in it; positions are kept, so nothing needs a layout
  nodes.sort((a, b) => (a.parent ? 1 : 0) - (b.parent ? 1 : 0));
  return { direction: null, nodes, edges, report };
}

/** JSON Canvas text from a board model: every shape at its drawn place and size (auto shapes laid out first) */
export function boardToCanvas(model) {
  const warnings = [];
  const m = { ...model, nodes: model.nodes.map((n) => ({ ...n })), edges: model.edges };
  if (model.drawings?.length) warnings.push(`${model.drawings.length} freehand drawing${model.drawings.length === 1 ? '' : 's'} (JSON Canvas has none)`);
  if (m.nodes.some((n) => n.x == null)) autoLayout(m, { dir: model.settings?.direction || 'LR' });
  const home = containerMap(m.nodes);
  // groups first: JSON Canvas draws in list order, so a group sits behind what is in it
  const order = [...m.nodes].sort((a, b) => (CONTAINERS.includes(b.shape) ? 1 : 0) - (CONTAINERS.includes(a.shape) ? 1 : 0));
  const nodes = order.map((n) => {
    const base = { id: n.id, x: Math.round(n.x), y: Math.round(n.y), width: Math.round(n.w), height: Math.round(n.h) };
    const col = HEX.test(String(n.style?.stroke || '')) ? { color: n.style.stroke } : {};
    if (CONTAINERS.includes(n.shape) || [...home.values()].includes(n.id)) return { ...base, type: 'group', label: n.label, ...col };
    if (n.data?.file) return { ...base, type: 'file', file: String(n.data.file), ...col };
    if (n.data?.link && /^https?:\/\//.test(String(n.data.link))) return { ...base, type: 'link', url: String(n.data.link), ...col };
    if (!['rect', 'rounded', 'note', 'text'].includes(n.shape)) warnings.push(`${n.id}: ${n.shape} drawn as a card`);
    return { ...base, type: 'text', text: [n.label, ...(n.body || [])].join('\n'), ...col };
  });
  const edges = m.edges.map((e, i) => {
    const out = { id: e.id || `e${i + 1}`, fromNode: e.from, toNode: e.to };
    if (SIDES.includes(e.fromPort)) out.fromSide = e.fromPort; // a fraction port has no side in JSON Canvas
    if (SIDES.includes(e.toPort)) out.toSide = e.toPort;
    if ((e.fromPort && !SIDES.includes(e.fromPort)) || (e.toPort && !SIDES.includes(e.toPort))) warnings.push(`${e.from} ${e.op} ${e.to}: a port at a point of the shape is drawn from the side the line picks`);
    if (e.start) out.fromEnd = 'arrow';
    if (!e.end) out.toEnd = 'none';
    if (e.label) out.label = e.label;
    if (HEX.test(String(e.style?.stroke || ''))) out.color = e.style.stroke;
    if (e.line !== 'solid' || (e.end && e.end !== 'arrow') || (e.start && e.start !== 'arrow')) warnings.push(`${e.from} ${e.op} ${e.to}: drawn as a plain ${e.start && e.end ? 'two-headed ' : ''}arrow`);
    return out;
  });
  const used = new Set(m.nodes.map((n) => n.id)); for (const ed of edges) { if (used.has(ed.id)) { let k = 1; while (used.has(`${ed.id}_${k}`)) k++; ed.id = `${ed.id}_${k}`; } used.add(ed.id); }
  return { text: JSON.stringify({ nodes, edges }, null, '\t') + '\n', warnings };
}

/** The index after leading whitespace and DOT comments (//, /* *\/, #): a linear scan, so no input makes it backtrack */
export function skipDotComments(t) {
  let i = 0;
  for (;;) {
    while (i < t.length && /\s/.test(t[i])) i++;
    if (t.startsWith('//', i) || t[i] === '#') { const e = t.indexOf('\n', i); if (e < 0) return t.length; i = e + 1; }
    else if (t.startsWith('/*', i)) { const e = t.indexOf('*/', i + 2); if (e < 0) return t.length; i = e + 2; }
    else return i;
  }
}

/** where SQL text starts after spaces, -- line comments and block comments (a linear scan, no backtracking) */
function skipSqlComments(t) {
  let i = 0;
  for (;;) {
    while (i < t.length && /\s/.test(t[i])) i++;
    if (t.startsWith('--', i)) { const n = t.indexOf('\n', i); if (n < 0) return t.length; i = n + 1; }
    else if (t.startsWith('/*', i)) { const n = t.indexOf('*/', i + 2); if (n < 0) return t.length; i = n + 2; }
    else return i;
  }
}
/** is this JSON text a Terraform state file? (the `terraform_version` field, or a `resources` list beside a `serial`) */
export function isTfstate(j) {
  return !!j && typeof j === 'object' && !Array.isArray(j) && Array.isArray(j.resources) && (typeof j.terraform_version === 'string' || typeof j.serial === 'number');
}

/** which format a pasted or given text is in: excalidraw, canvas, tfstate, drawio, bpmn, svg, mermaid, dot, sql, outline, d2 (or null for plain prose) */
export function detectDiagram(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  if (t.startsWith('{')) { try { const j = JSON.parse(t); if (j?.type === 'excalidraw' || Array.isArray(j?.elements)) return 'excalidraw'; if (Array.isArray(j?.nodes)) return 'canvas'; if (isTfstate(j)) return 'tfstate'; } catch { /* not JSON */ } }
  if (t.startsWith('<')) {
    // an SVG Folio wrote carries its board (exact); a .drawio.svg from elsewhere carries a draw.io file in content=
    const svg = /<svg[\s>]/.test(t.slice(0, 4096));
    if (svg && t.includes('<folio:board')) return 'svg';
    if (!svg && /<([\w-]+:)?definitions[\s>][^>]*omg\.org\/spec\/BPMN/.test(t.slice(0, 4096))) return 'bpmn';
    if (svg ? /\scontent="&lt;(mxfile|mxGraphModel)\b/.test(t) : /<(mxfile|mxGraphModel)\b/.test(t.slice(0, 4096))) return 'drawio';
    if (svg || /^<\?xml/.test(t)) return 'svg';
  }
  if (/^\s*(%%[^\n]*\n\s*)*((flowchart|graph)(\s+(LR|RL|TB|TD|BT))?\s*(;|\n|$)|((classDiagram|stateDiagram)(-v2)?|erDiagram|sequenceDiagram)\s*(;|\n|$))/i.test(t)) return 'mermaid';
  if (/^(strict\s+)?(di)?graph\b[^{\n]*\{/i.test(t.slice(skipDotComments(t)))) return 'dot';
  // SQL DDL: a CREATE TABLE statement, after any comments
  if (/^create\s+(or\s+replace\s+)?(temp(orary)?\s+)?table\s/i.test(t.slice(skipSqlComments(t)))) return 'sql';
  // an outline: a Mermaid mindmap, or an indented Markdown list (one item under another at least)
  if (isOutline(text)) return 'outline';
  // D2: a connection between names, or a key with a block, on a line of its own
  if (/^\s*[^\s#{}:][^\n:{}]*\s(<->|->|<-|--)\s[^\n]+$/m.test(t) || /^\s*direction:\s*(right|down|left|up)\s*$/m.test(t)) return 'd2';
  return null;
}
