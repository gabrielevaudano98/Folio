// Folio — draw.io (diagrams.net) and Excalidraw in and out of board-md. The readers return the import shape the other
// formats share ({ direction, nodes, edges, drawings?, report }), so merging by id and the report work the same; both
// formats carry places and sizes, so nothing needs a layout. Writers return { text, warnings }.
import { CONTAINERS, ER_MARKERS, penPoints, containerMap, autoLayout, penFromTrace } from './board-core.js';
import { idMaker, opFor, HEX } from './board-formats.js';

/* ---------- a small XML reader: indexOf scans only, so no input makes it backtrack ---------- */
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
/** the text of XML character data: entities and character references decoded */
export const xmlText = (s) => String(s).replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,6});/gi, (m, e) => {
  if (e[0] !== '#') return ENT[e] ?? m;
  const c = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : m;
});
/** text safe inside an XML attribute (a line break kept as &#10;) */
export const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '&#10;');
const SPACE = (c) => c === ' ' || c === '\n' || c === '\t' || c === '\r';
/** elements as { name, attrs, children, text }; comments, processing instructions and doctype are skipped */
export function parseXml(src) {
  const s = String(src), root = { name: '#root', attrs: {}, children: [], text: '' }, stack = [root];
  let i = 0;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt < 0) break;
    if (lt > i) stack.at(-1).text += xmlText(s.slice(i, lt));
    if (s.startsWith('<!--', lt)) { const e = s.indexOf('-->', lt + 4); i = e < 0 ? s.length : e + 3; continue; }
    if (s.startsWith('<![CDATA[', lt)) { const e = s.indexOf(']]>', lt + 9); stack.at(-1).text += s.slice(lt + 9, e < 0 ? s.length : e); i = e < 0 ? s.length : e + 3; continue; }
    if (s[lt + 1] === '?' || s[lt + 1] === '!') { const e = s.indexOf('>', lt); i = e < 0 ? s.length : e + 1; continue; }
    if (s[lt + 1] === '/') {
      const e = s.indexOf('>', lt), name = s.slice(lt + 2, e < 0 ? s.length : e).trim();
      for (let k = stack.length - 1; k > 0; k--) if (stack[k].name === name) { stack.length = k; break; } // a stray close is ignored
      i = e < 0 ? s.length : e + 1; continue;
    }
    let j = lt + 1;
    while (j < s.length && !SPACE(s[j]) && s[j] !== '/' && s[j] !== '>') j++;
    const el = { name: s.slice(lt + 1, j), attrs: {}, children: [], text: '' };
    stack.at(-1).children.push(el);
    for (;;) {
      while (j < s.length && SPACE(s[j])) j++;
      if (j >= s.length) break;
      if (s[j] === '>') { j++; stack.push(el); break; }
      if (s[j] === '/') { const e = s.indexOf('>', j); j = e < 0 ? s.length : e + 1; break; }
      let k = j;
      while (k < s.length && !SPACE(s[k]) && !'=/>'.includes(s[k])) k++;
      const an = s.slice(j, k); j = k;
      while (j < s.length && SPACE(s[j])) j++;
      if (s[j] !== '=') { if (an) el.attrs[an] = ''; else j++; continue; }
      j++;
      while (j < s.length && SPACE(s[j])) j++;
      const qc = s[j];
      if (qc === '"' || qc === "'") { const e = s.indexOf(qc, j + 1), end = e < 0 ? s.length : e; el.attrs[an] = xmlText(s.slice(j + 1, end)); j = end + 1; }
      else { let e = j; while (e < s.length && !SPACE(s[e]) && s[e] !== '>') e++; el.attrs[an] = xmlText(s.slice(j, e)); j = e; }
    }
    i = j;
  }
  return root;
}
/** the first element with this name, depth first */
export function findEl(el, name) {
  for (const c of el.children) { if (c.name === name) return c; const d = findEl(c, name); if (d) return d; }
  return null;
}

/* ---------- draw.io ---------- */
/** a draw.io style: the bare names (ellipse, rhombus, text…) in _names, then key=value pairs */
function drawioStyle(s) {
  const out = { _names: [] };
  for (const part of String(s || '').split(';')) {
    const p = part.trim(); if (!p) continue;
    const eq = p.indexOf('=');
    if (eq < 0) out._names.push(p); else out[p.slice(0, eq)] = p.slice(eq + 1);
  }
  return out;
}
const DRAWIO_IN = {
  rectangle: 'rect', card: 'rect', ellipse: 'ellipse', rhombus: 'diamond', triangle: 'triangle', hexagon: 'hexagon', parallelogram: 'parallelogram',
  trapezoid: 'trapezoid', cylinder: 'cylinder', cylinder3: 'cylinder', datastore: 'cylinder', document: 'document', note: 'note', callout: 'callout',
  step: 'step', cube: 'cube', cross: 'cross', process: 'predefined', manualInput: 'manual', delay: 'delay', umlActor: 'actor', cloud: 'cloud',
  table: 'table', star: 'star', offPageConnector: 'offpage', umlLifeline: 'lifeline', component: 'component', module: 'component', folder: 'package',
  'mxgraph.flowchart.terminator': 'terminator', 'mxgraph.flowchart.decision': 'diamond', 'mxgraph.flowchart.document': 'document',
  'mxgraph.flowchart.database': 'cylinder', 'mxgraph.flowchart.process': 'rect', 'mxgraph.basic.star': 'star', swimlane: 'swimlane', text: 'text',
};
const DRAWIO_OUT = {
  rect: '',
  rounded: 'rounded=1',
  ellipse: 'ellipse',
  circle: 'ellipse;aspect=fixed',
  diamond: 'rhombus',
  triangle: 'triangle',
  hexagon: 'shape=hexagon;perimeter=hexagonPerimeter2',
  parallelogram: 'shape=parallelogram;perimeter=parallelogramPerimeter',
  trapezoid: 'shape=trapezoid;perimeter=trapezoidPerimeter',
  star: 'shape=mxgraph.basic.star',
  cloud: 'ellipse;shape=cloud',
  cylinder: 'shape=cylinder3',
  document: 'shape=document',
  note: 'shape=note',
  callout: 'shape=callout',
  step: 'shape=step;perimeter=stepPerimeter',
  cube: 'shape=cube',
  cross: 'shape=cross',
  text: 'text',
  terminator: 'shape=mxgraph.flowchart.terminator',
  predefined: 'shape=process',
  manual: 'shape=manualInput',
  delay: 'shape=delay',
  offpage: 'shape=offPageConnector',
  actor: 'shape=umlActor;verticalLabelPosition=bottom;verticalAlign=top',
  lifeline: 'shape=umlLifeline',
  component: 'shape=component',
  table: 'shape=table',
  swimlane: 'swimlane;startSize=24',
  group: 'container=1;verticalAlign=top;dashed=1',
  frame: 'container=1;verticalAlign=top',
  package: 'shape=folder;container=1;verticalAlign=top',
  task: 'rounded=1;arcSize=14',
  'event-start': 'ellipse;aspect=fixed;verticalLabelPosition=bottom;verticalAlign=top',
  'event-intermediate': 'ellipse;shape=doubleEllipse;aspect=fixed;verticalLabelPosition=bottom;verticalAlign=top',
  'event-end': 'ellipse;aspect=fixed;strokeWidth=3;verticalLabelPosition=bottom;verticalAlign=top',
  gateway: 'rhombus;verticalLabelPosition=bottom;verticalAlign=top',
  'gateway-parallel': 'rhombus;verticalLabelPosition=bottom;verticalAlign=top',
  'gateway-inclusive': 'rhombus;verticalLabelPosition=bottom;verticalAlign=top',
};
const KINDS = new Set([...Object.keys(DRAWIO_OUT), 'class', 'interface', 'usecase', 'state', 'initial', 'final', 'activity', 'fork', 'server', 'queue', 'browser', 'mobile', 'connector']);
/** an HTML label (html=1) as plain text: line breaks kept, tags dropped */
// One scan: everything from a < to the next > is markup and goes, whatever it holds, so no tag can be rebuilt from
// pieces (<scr<script>ipt> leaves "ipt>"); an unclosed < ends the text. No < survives the scan; entities are decoded
// after it, and the label is plain text from then on (escaped wherever it is drawn).
export function htmlText(s) {
  const src = String(s); let out = '', i = 0;
  while (i < src.length) {
    const lt = src.indexOf('<', i);
    if (lt < 0) { out += src.slice(i); break; }
    out += src.slice(i, lt);
    const gt = src.indexOf('>', lt);
    if (gt < 0) break;
    const tag = src.slice(lt + 1, gt).trim().toLowerCase();
    if (/^(br|\/div|\/p|\/li)\b/.test(tag)) out += '\n';
    i = gt + 1;
  }
  return xmlText(out).replace(/\n{2,}/g, '\n').trim();
}
const frac = (v) => (v != null && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 1 ? String(Math.round(Number(v) * 1000) / 1000) : null);
// a side's middle is that side; any other point of the box stays a point (`0.25,1`)
const nn = (v) => (v == null || String(v).trim() === '' ? NaN : Number(v)); // draw.io writes 0, 0.0 or 0.50 alike
const SIDE_OF = (x, y) =>
  frac(x) != null &&
  frac(y) != null &&
  !(nn(x) === 0 && nn(y) === 0.5) &&
  !(nn(x) === 1 && nn(y) === 0.5) &&
  !(nn(x) === 0.5 && nn(y) === 0) &&
  !(nn(x) === 0.5 && nn(y) === 1)
    ? `${frac(x)},${frac(y)}`
    : nn(x) === 0
      ? 'left'
      : nn(x) === 1
        ? 'right'
        : nn(y) === 0
          ? 'top'
          : nn(y) === 1
            ? 'bottom'
            : null;
const PORT_XY = { left: [0, 0.5], right: [1, 0.5], top: [0.5, 0], bottom: [0.5, 1] };
/** board end name → draw.io [arrow, fill] (no fill: either), one table both ways; a name not here is written as classic */
const HEADS = Object.assign(Object.create(null), {
  arrow: ['classic'],
  open: ['open'],
  triangle: ['block', '0'],
  diamond: ['diamondThin', '1'],
  diamondOpen: ['diamondThin', '0'],
  circle: ['oval', '1'],
  one: ['ERone'],
  onlyOne: ['ERmandOne'],
  zeroOne: ['ERzeroToOne'],
  many: ['ERmany'],
  oneMany: ['ERoneToMany'],
  zeroMany: ['ERzeroToMany'],
});
const headOutDrawio = (h, side) => { const d = HEADS[h] || (h ? HEADS.arrow : null); return d ? `${side}Arrow=${d[0]}${d[1] ? `;${side}Fill=${d[1]}` : ''}` : `${side}Arrow=none`; };
/** a draw.io arrow (and its fill, filled when unset) as the board end name; anything unknown is an arrow */
const headInDrawio = (a, fill = '1') => Object.keys(HEADS).find((k) => HEADS[k][0] === a && (!HEADS[k][1] || HEADS[k][1] === fill)) || 'arrow';
const isEr = (a) => ER_MARKERS.includes(headInDrawio(a));

/** base64 of raw-deflated, URI-encoded XML (how draw.io compresses a page) back to the XML */
// a compressed page is read up to this many bytes: a few kilobytes of deflate can expand to gigabytes
export const DRAWIO_MAX_PAGE = 20 * 1024 * 1024;
async function inflateDiagram(b64, max) {
  const bin = Uint8Array.from(atob(String(b64).replace(/\s+/g, '')), (c) => c.charCodeAt(0));
  const reader = new Blob([bin]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) { await reader.cancel(); throw new Error(`the page expands to more than ${Math.round(max / 1048576)} MB`); }
    parts.push(value);
  }
  const raw = new TextDecoder().decode(await new Blob(parts).arrayBuffer());
  try { return decodeURIComponent(raw); } catch { return raw; }
}
/** read a .drawio file, an mxGraphModel or a .drawio.svg (plain or compressed pages); the first page is imported */
export async function readDrawio(source, { maxPage = DRAWIO_MAX_PAGE } = {}) {
  let root = parseXml(source);
  const svg = root.children.find((c) => c.name === 'svg');
  if (svg) { if (!svg.attrs.content) throw new Error('This SVG carries no draw.io diagram.'); root = parseXml(svg.attrs.content); }
  const report = [];
  const file = findEl(root, 'mxfile');
  let gm = null;
  if (file) {
    const pages = file.children.filter((c) => c.name === 'diagram');
    if (!pages.length) throw new Error('This draw.io file has no page.');
    if (pages.length > 1) report.push({ line: 0, text: pages.slice(1).map((p) => p.attrs.name || p.attrs.id).join(', '), reason: `${pages.length - 1} more page${pages.length > 2 ? 's are' : ' is'} not imported (one board per page)` });
    gm = findEl(pages[0], 'mxGraphModel');
    if (!gm && pages[0].text.trim()) {
      let xml; try { xml = await inflateDiagram(pages[0].text, maxPage); } catch (e) { throw new Error(`This draw.io page cannot be read: ${e.message}`); }
      gm = findEl(parseXml(xml), 'mxGraphModel');
    }
  } else gm = findEl(root, 'mxGraphModel');
  if (!gm) throw new Error('This is not a draw.io diagram: there is no mxGraphModel.');
  return parseDrawioModel(gm, report);
}
function parseDrawioModel(gm, report) {
  const rootEl = findEl(gm, 'root') || gm;
  const cells = [];
  for (const c of rootEl.children) {
    if (c.name === 'mxCell') cells.push({ ...c.attrs, geo: findEl(c, 'mxGeometry'), extra: {} });
    else if (c.name === 'object' || c.name === 'UserObject') {
      const inner = findEl(c, 'mxCell'); if (!inner) continue;
      const { id, label, placeholders, ...extra } = c.attrs;
      cells.push({ ...inner.attrs, id, value: label ?? '', geo: findEl(inner, 'mxGeometry'), extra });
    }
  }
  const byId = new Map(cells.map((c) => [c.id, c]));
  // the root cell and the layers under it are not shapes
  const top = new Set(cells.filter((c) => !c.parent || !byId.has(c.parent) || !byId.get(c.parent).parent).map((c) => c.id));
  const layers = cells.filter((c) => c.parent && top.has(c.id));
  if (layers.length > 1) report.push({ line: 0, text: layers.map((l) => l.value || l.id).join(', '), reason: 'layers are flattened into one board' });
  const labelOf = (c) => (drawioStyle(c.style).html === '1' ? htmlText(c.value ?? '') : String(c.value ?? '').trim());
  const makeId = idMaker(), idOf = new Map(), nodes = [], edges = [];
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const abs = (c) => { let x = num(c.geo?.attrs.x), y = num(c.geo?.attrs.y), p = c.parent; while (p && !top.has(p) && byId.has(p)) { const pc = byId.get(p); x += num(pc.geo?.attrs.x); y += num(pc.geo?.attrs.y); p = pc.parent; } return [x, y]; };
  const isEdge = (c) => c?.edge === '1';
  for (const c of cells) {
    if (c.vertex !== '1' || top.has(c.id) || isEdge(byId.get(c.parent))) continue;
    const st = drawioStyle(c.style);
    let shape = KINDS.has(st.folio) ? st.folio : null;
    if (!shape) {
      const key = st.shape || st._names.find((n) => DRAWIO_IN[n]) || st._names[0] || '';
      if (st._names.includes('text') && !st.shape) shape = 'text';
      else if (st._names.includes('ellipse') && !st.shape) shape = st.aspect === 'fixed' ? 'circle' : 'ellipse';
      else if (key === 'image' || st._names.includes('image')) { shape = 'rect'; report.push({ line: 0, text: c.id, reason: 'an image is drawn as an empty rectangle' }); }
      else if (DRAWIO_IN[key]) shape = DRAWIO_IN[key];
      else if (key && key !== 'group' && !st.container) { shape = 'rect'; report.push({ line: 0, text: key, reason: `shape ${key} drawn as a rectangle` }); }
      else shape = key === 'group' || st.container === '1' ? 'group' : st.rounded === '1' ? 'rounded' : 'rect';
    }
    const id = makeId(c.id); idOf.set(c.id, id);
    const [x, y] = abs(c);
    const out = { id, shape, label: labelOf(c), parent: null, x: Math.round(x), y: Math.round(y), w: Math.max(8, Math.round(num(c.geo?.attrs.width) || 120)), h: Math.max(8, Math.round(num(c.geo?.attrs.height) || 60)) };
    const style = {};
    if (HEX.test(st.strokeColor || '')) style.stroke = st.strokeColor;
    if (HEX.test(st.fillColor || '')) style.fill = st.fillColor;
    if (Object.keys(style).length) out.style = style;
    if (/^https?:\/\//.test(c.extra.link || '')) out.data = { link: c.extra.link };
    for (const k of Object.keys(c.extra)) if (k !== 'link') report.push({ line: 0, text: `${c.id} ${k}`, reason: 'custom properties are not imported' });
    if (st.rotation && Number(st.rotation)) report.push({ line: 0, text: c.id, reason: 'rotation is not imported' });
    nodes.push(out);
  }
  // containment: a vertex inside another; a plain shape that holds others is a group on the board
  const depth = new Map();
  for (const c of cells) {
    const id = idOf.get(c.id); if (!id || !idOf.has(c.parent)) continue;
    nodes.find((n) => n.id === id).parent = idOf.get(c.parent);
  }
  for (const n of nodes) if (nodes.some((k) => k.parent === n.id) && !CONTAINERS.includes(n.shape)) n.shape = 'group';
  const d = (n) => { if (depth.has(n.id)) return depth.get(n.id); depth.set(n.id, 0); const v = n.parent ? d(nodes.find((k) => k.id === n.parent)) + 1 : 0; depth.set(n.id, v); return v; };
  nodes.sort((a, b) => d(a) - d(b));
  for (const c of cells) {
    if (!isEdge(c)) continue;
    const from = idOf.get(c.source), to = idOf.get(c.target);
    if (!from || !to) { report.push({ line: 0, text: c.value ? labelOf(c) : c.id, reason: 'a connector with a loose end is not imported' }); continue; }
    const st = drawioStyle(c.style);
    const dashed = st.dashed === '1';
    const endA = st.endArrow ?? 'classic', startA = st.startArrow ?? 'none';
    let op, er = null;
    // a crow's-foot end on either side: a plain line with both ends as drawn
    if (isEr(endA) || isEr(startA)) { op = dashed ? '..' : '--'; er = {}; for (const [k, h] of [['start', startA], ['end', endA]]) er[k] = h === 'none' ? null : headInDrawio(h, st[k + 'Fill']); }
    // a diamond start is aggregation or composition; a board connector of that kind has no end head, so one is reported
    else if (/^diamond/.test(startA)) { op = st.startFill === '0' ? 'o--' : '*--'; if (endA !== 'none') report.push({ line: 0, text: c.id, reason: 'the end arrow of an aggregation or composition is not imported' }); }
    else if (/^block/.test(endA) && st.endFill === '0' && startA === 'none') op = dashed ? '..|>' : '-|>';
    else op = opFor({ line: dashed ? 'dashed' : 'solid', start: startA !== 'none' && endA !== 'none', end: endA !== 'none' });
    let a = from, b = to, fp = SIDE_OF(st.exitX, st.exitY), tp = SIDE_OF(st.entryX, st.entryY);
    const sw = !er && startA !== 'none' && endA === 'none' && !/^diamond/.test(startA); // a start-only arrow is read as the reversed connector
    if (sw) { [a, b, fp, tp] = [to, from, tp, fp]; op = opFor({ line: dashed ? 'dashed' : 'solid' }); }
    const labels = [labelOf(c), ...cells.filter((k) => k.parent === c.id && k.vertex === '1').map(labelOf)].filter(Boolean);
    const out = { from: a, to: b, op, label: labels.join(' ') };
    if (er) Object.assign(out, er);
    // every other connector names both heads as drawn, so a head changed in draw.io (a custom end swapped back to a classic arrow) replaces the board's on a re-import
    else if (!/^diamond/.test(startA)) { const head = (h, side) => (h === 'none' ? null : headInDrawio(h, st[side + 'Fill'])); out.start = sw ? null : head(startA, 'start'); out.end = head(sw ? startA : endA, sw ? 'start' : 'end'); }
    if (/^[A-Za-z_][\w-]*$/.test(c.id) && !idOf.has(c.id)) out.id = c.id;
    if (fp) out.fromPort = fp;
    if (tp) out.toPort = tp;
    const style = {};
    if (HEX.test(st.strokeColor || '')) style.stroke = st.strokeColor;
    if (/orthogonal|elbow/i.test(st.edgeStyle || '')) style.route = 'orthogonal'; else if (st.curved === '1') style.route = 'curved';
    if (Object.keys(style).length) out.style = style;
    edges.push(out);
  }
  return { direction: null, nodes, edges, report };
}

/** auto shapes laid out, then each shape at its drawn place: the model a writer with geometry works from */
export function placed(model) {
  const m = { ...model, nodes: model.nodes.map((n) => ({ ...n })), edges: model.edges };
  if (m.nodes.some((n) => n.x == null)) autoLayout(m, { dir: model.settings?.direction || 'LR' });
  return m;
}
export const uniqueEdgeIds = (m, prefix) => {
  const used = new Set(m.nodes.map((n) => n.id));
  return m.edges.map((e, i) => { let id = e.id || `${prefix}${i + 1}`; if (used.has(id)) { let k = 1; while (used.has(`${id}_${k}`)) k++; id = `${id}_${k}`; } used.add(id); return id; });
};

/** a .drawio file from a board model: one page, every shape at its drawn place, folio=<kind> keeps kinds draw.io lacks */
export function boardToDrawio(model) {
  const warnings = [], m = placed(model), home = containerMap(m.nodes), byId = new Map(m.nodes.map((n) => [n.id, n]));
  const isBox = (n) => CONTAINERS.includes(n.shape) || [...home.values()].includes(n.id);
  const depth = (n) => { let k = 0, p = home.get(n.id); while (p) { k++; p = home.get(p); } return k; };
  const cells = ['<mxCell id="0"/>', '<mxCell id="1" parent="0"/>'];
  for (const n of [...m.nodes].sort((a, b) => depth(a) - depth(b))) {
    const kind = isBox(n) && !CONTAINERS.includes(n.shape) ? 'group' : n.shape;
    if (DRAWIO_OUT[kind] == null) warnings.push(`${n.id}: ${n.shape} drawn as a rectangle`);
    const parts = [DRAWIO_OUT[kind] || '', 'whiteSpace=wrap', `folio=${kind}`];
    if (HEX.test(String(n.style?.stroke || ''))) parts.push(`strokeColor=${n.style.stroke}`);
    if (HEX.test(String(n.style?.fill || ''))) parts.push(`fillColor=${n.style.fill}`);
    const p = home.get(n.id), pn = p && byId.get(p);
    const geo = `<mxGeometry x="${Math.round(n.x - (pn ? pn.x : 0))}" y="${Math.round(n.y - (pn ? pn.y : 0))}" width="${Math.round(n.w)}" height="${Math.round(n.h)}" as="geometry"/>`;
    const label = [n.label, ...(n.body || [])].join('\n');
    const attrs = `style="${xmlEsc(parts.filter(Boolean).join(';') + ';')}" vertex="1" parent="${xmlEsc(p || '1')}"`;
    const link = /^https?:\/\//.test(String(n.data?.link || '')) ? String(n.data.link) : null;
    cells.push(link ? `<UserObject id="${xmlEsc(n.id)}" label="${xmlEsc(label)}" link="${xmlEsc(link)}"><mxCell ${attrs}>${geo}</mxCell></UserObject>` : `<mxCell id="${xmlEsc(n.id)}" value="${xmlEsc(label)}" ${attrs}>${geo}</mxCell>`);
  }
  const ids = uniqueEdgeIds(m, 'e');
  m.edges.forEach((e, i) => {
    const s = [];
    if (e.style?.route === 'orthogonal') s.push('edgeStyle=orthogonalEdgeStyle'); else if (e.style?.route === 'curved') s.push('curved=1');
    s.push(headOutDrawio(e.end, 'end'));
    if (e.start) s.push(headOutDrawio(e.start, 'start'));
    if (e.line === 'dashed' || e.line === 'dotted') s.push('dashed=1');
    if (e.fromPort) { const q = PORT_XY[e.fromPort] || e.fromPort.split(',').map(Number); s.push(`exitX=${q[0]};exitY=${q[1]}`); }
    if (e.toPort) { const q = PORT_XY[e.toPort] || e.toPort.split(',').map(Number); s.push(`entryX=${q[0]};entryY=${q[1]}`); }
    if (HEX.test(String(e.style?.stroke || ''))) s.push(`strokeColor=${e.style.stroke}`);
    cells.push(`<mxCell id="${xmlEsc(ids[i])}" value="${xmlEsc(e.label || '')}" style="${xmlEsc(s.join(';') + ';')}" edge="1" parent="1" source="${xmlEsc(e.from)}" target="${xmlEsc(e.to)}"><mxGeometry relative="1" as="geometry"/></mxCell>`);
  });
  if (model.drawings?.length) warnings.push(`${model.drawings.length} drawing${model.drawings.length === 1 ? '' : 's'} (pen strokes and pictures) are not exported`);
  const title = xmlEsc(model.title || 'Board');
  const text = `<mxfile host="Folio">\n  <diagram id="folio" name="${title}">\n    <mxGraphModel grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="0" math="0" shadow="0">\n      <root>\n${cells.map((c) => `        ${c}`).join('\n')}\n      </root>\n    </mxGraphModel>\n  </diagram>\n</mxfile>\n`;
  return { text, warnings };
}
/** a .drawio.svg: Folio's picture of the board with the draw.io file in its content attribute (draw.io opens it to edit) */
export function drawioSvg(svg, drawioText) {
  const at = String(svg).indexOf('<svg');
  if (at < 0) throw new Error('not an SVG');
  return `${svg.slice(0, at)}<svg content="${xmlEsc(drawioText)}"${svg.slice(at + 4)}`;
}

/* ---------- Excalidraw ---------- */
const EX_DEFAULT_STROKE = new Set(['#1e1e1e', '#000000', '#000']);
const EX_BOX = { rectangle: 'rect', ellipse: 'ellipse', diamond: 'diamond', frame: 'frame', magicframe: 'frame', embeddable: 'browser', iframe: 'browser', image: 'rect' };
/** read an Excalidraw scene: shapes and text, bound arrows as connectors, frames as containers, freehand as pen strokes */
export function parseExcalidraw(source) {
  let s; try { s = typeof source === 'string' ? JSON.parse(source) : source; } catch (e) { throw new Error(`This is not an Excalidraw scene: ${e.message}`); }
  if (!s || !Array.isArray(s.elements)) throw new Error('This is not an Excalidraw scene: there is no elements list.');
  const els = s.elements.filter((e) => e && typeof e === 'object' && !e.isDeleted && e.id != null);
  const byId = new Map(els.map((e) => [String(e.id), e]));
  const report = [], nodes = [], edges = [], drawings = [], makeId = idMaker(), idOf = new Map();
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const boundText = (id) => els.find((t) => t.type === 'text' && String(t.containerId) === String(id));
  const textOf = (t) => String(t?.originalText ?? t?.text ?? '');
  const colours = (e) => { const st = {}; if (HEX.test(String(e.strokeColor || '')) && !EX_DEFAULT_STROKE.has(String(e.strokeColor).toLowerCase())) st.stroke = e.strokeColor; if (HEX.test(String(e.backgroundColor || ''))) st.fill = e.backgroundColor; return Object.keys(st).length ? st : null; };
  for (const e of els) {
    const box = EX_BOX[e.type];
    if (!box && !(e.type === 'text' && !(e.containerId && byId.has(String(e.containerId))))) continue;
    const id = makeId(e.id); idOf.set(String(e.id), id);
    let x = num(e.x), y = num(e.y), w = num(e.width), h = num(e.height);
    if (w < 0) { x += w; w = -w; } if (h < 0) { y += h; h = -h; }
    const shape = e.type === 'text' ? 'text' : e.type === 'rectangle' && e.roundness ? 'rounded' : box;
    const label = e.type === 'text' ? textOf(e) : box === 'frame' ? String(e.name ?? 'Frame') : textOf(boundText(e.id));
    const out = { id, shape, label: label.slice(0, 2000), parent: null, x: Math.round(x), y: Math.round(y), w: Math.max(8, Math.round(w)), h: Math.max(8, Math.round(h)) };
    const st = e.type === 'text' ? null : colours(e); if (st) out.style = st;
    if (/^https?:\/\//.test(String(e.link || ''))) out.data = { link: String(e.link) };
    if (e.type === 'image') report.push({ line: 0, text: String(e.id), reason: 'an image is drawn as an empty rectangle (its file is not imported)' });
    if (num(e.angle)) report.push({ line: 0, text: String(e.id), reason: 'rotation is not imported' });
    nodes.push(out);
  }
  for (const n of nodes) { const e = els.find((k) => idOf.get(String(k.id)) === n.id); if (e?.frameId && idOf.has(String(e.frameId))) n.parent = idOf.get(String(e.frameId)); }
  nodes.sort((a, b) => (a.parent ? 1 : 0) - (b.parent ? 1 : 0));
  if (els.some((e) => Array.isArray(e.groupIds) && e.groupIds.length)) report.push({ line: 0, text: 'groupIds', reason: 'Excalidraw groups have no box; their shapes are imported on their own' });
  for (const e of els) {
    if (e.type !== 'arrow' && e.type !== 'line' && e.type !== 'freedraw') continue;
    const from = idOf.get(String(e.startBinding?.elementId)), to = idOf.get(String(e.endBinding?.elementId));
    if (e.type === 'arrow' && from && to) {
      const dashed = e.strokeStyle === 'dashed' || e.strokeStyle === 'dotted';
      if (e.strokeStyle === 'dotted') report.push({ line: 0, text: String(e.id), reason: 'a dotted arrow is drawn dashed (a board connector is solid or dashed)' });
      const sh = e.startArrowhead || null, eh = e.endArrowhead || null;
      let a = from, b = to, op;
      // a diamond start is aggregation or composition, which has no end head on a board (reported when there is one)
      if (/^diamond/.test(sh || '')) { op = sh === 'diamond_outline' ? 'o--' : '*--'; if (eh) report.push({ line: 0, text: String(e.id), reason: 'the end arrow of an aggregation or composition is not imported' }); }
      else if (sh && eh) op = '<->';
      else if (eh === 'triangle_outline') op = dashed ? '..|>' : '-|>';
      else if (sh && !eh) { [a, b] = [to, from]; op = opFor({ line: dashed ? 'dashed' : 'solid' }); }
      else op = opFor({ line: dashed ? 'dashed' : 'solid', end: !!eh });
      const out = { from: a, to: b, op, label: textOf(boundText(e.id)) };
      if (/^[A-Za-z_][\w-]*$/.test(String(e.id)) && !idOf.has(String(e.id))) out.id = String(e.id);
      const st = colours(e) || {}; delete st.fill;
      if (e.elbowed) st.route = 'orthogonal'; else if (e.roundness) st.route = 'curved';
      if (Object.keys(st).length) out.style = st;
      edges.push(out);
      continue;
    }
    // a line, a freehand stroke or an arrow not bound at both ends: a pen stroke
    const pts = (Array.isArray(e.points) ? e.points : []).filter((p) => Array.isArray(p)).map(([px, py]) => [num(e.x) + num(px), num(e.y) + num(py)]);
    if (pts.length < 2) continue;
    const pen = penFromTrace(pts, 0.75);
    if (pen.src.length > 20000) { report.push({ line: 0, text: String(e.id), reason: 'a stroke too long for a pen drawing is not imported' }); continue; }
    if (e.type === 'arrow') report.push({ line: 0, text: String(e.id), reason: 'an arrow not bound to two shapes is drawn as a pen stroke' });
    const st = colours(e) || {}; delete st.fill;
    if (num(e.strokeWidth) > 0) st.width = String(num(e.strokeWidth));
    drawings.push({ id: makeId(e.id), kind: 'pen', x: pen.x, y: pen.y, src: pen.src, ...(Object.keys(st).length ? { style: st } : {}) });
  }
  for (const e of els) if (!EX_BOX[e.type] && !['text', 'arrow', 'line', 'freedraw'].includes(e.type)) report.push({ line: 0, text: String(e.id), reason: `a ${e.type} element is not imported` });
  return { direction: null, nodes, edges, drawings, report };
}

/** the points of a pen path (the one reader the canvas uses: M, m, L and l, coordinates apart by a comma, space, sign or dot) */
export { penPoints };
const hash = (s) => { let h = 2166136261; for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return (h >>> 0) % 2147483646 + 1; };
/** an Excalidraw scene from a board model: shapes with their labels bound, connectors bound to both ends, frames, pen strokes */
export function boardToExcalidraw(model) {
  const warnings = [], m = placed(model), home = containerMap(m.nodes), byId = new Map(m.nodes.map((n) => [n.id, n]));
  const isBox = (n) => CONTAINERS.includes(n.shape) || [...home.values()].includes(n.id);
  const frameOf = (id) => { let p = home.get(id), f = null; while (p) { f = p; p = home.get(p); } return f; };
  const el = (id, type, x, y, w, h, extra = {}) => ({
    id,
    type,
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(w),
    height: Math.round(h),
    angle: 0,
    strokeColor: '#1e1e1e',
    backgroundColor: 'transparent',
    fillStyle: 'solid',
    strokeWidth: 2,
    strokeStyle: 'solid',
    roughness: 1,
    opacity: 100,
    groupIds: [],
    frameId: null,
    roundness: null,
    seed: hash(id),
    version: 1,
    versionNonce: hash(id + ':v'),
    isDeleted: false,
    boundElements: null,
    updated: 1,
    link: null,
    locked: false,
    ...extra,
  });
  const text = (id, s, cx, cy, containerId, frameId) => {
    const lines = String(s).split('\n'), w = Math.max(10, ...lines.map((l) => l.length * 11)), h = lines.length * 25;
    return el(id, 'text', cx - w / 2, cy - h / 2, w, h, { text: s, originalText: s, fontSize: 20, fontFamily: 5, textAlign: 'center', verticalAlign: 'middle', containerId, autoResize: true, lineHeight: 1.25, frameId });
  };
  const elements = [], bound = new Map();
  const bind = (id, b) => { (bound.get(id) || bound.set(id, []).get(id)).push(b); };
  const ids = uniqueEdgeIds(m, 'a');
  // a label's own element id: unique against every id in the scene (shapes, arrows, pen strokes and other labels)
  const usedIds = new Set([...m.nodes.map((n) => n.id), ...ids, ...(model.drawings || []).map((d) => d.id)]);
  const labelId = (owner) => { let id = `${owner}_label`, k = 2; while (usedIds.has(id)) id = `${owner}_label_${k++}`; usedIds.add(id); return id; };
  const order = [...m.nodes].sort((a, b) => (isBox(b) ? 1 : 0) - (isBox(a) ? 1 : 0));
  for (const n of order) {
    const frameId = frameOf(n.id), colour = { ...(HEX.test(String(n.style?.stroke || '')) ? { strokeColor: n.style.stroke } : {}), ...(HEX.test(String(n.style?.fill || '')) ? { backgroundColor: n.style.fill } : {}) };
    const label = [n.label, ...(n.body || [])].join('\n');
    const link = /^https?:\/\//.test(String(n.data?.link || '')) ? String(n.data.link) : null;
    if (isBox(n) && !home.get(n.id)) { elements.push(el(n.id, 'frame', n.x, n.y, n.w, n.h, { name: n.label, link })); continue; }
    if (isBox(n)) warnings.push(`${n.id}: a container inside another is drawn as a rectangle (Excalidraw frames do not nest)`);
    if (n.shape === 'text') { elements.push({ ...text(n.id, label, 0, 0, null, frameId), x: Math.round(n.x), y: Math.round(n.y), width: Math.round(n.w), height: Math.round(n.h), autoResize: false, link }); continue; }
    const type = ['ellipse', 'circle'].includes(n.shape) ? 'ellipse' : n.shape === 'diamond' ? 'diamond' : 'rectangle';
    if (!['rect', 'rounded', 'ellipse', 'circle', 'diamond'].includes(n.shape) && !isBox(n)) warnings.push(`${n.id}: ${n.shape} drawn as a rectangle`);
    elements.push(el(n.id, type, n.x, n.y, n.w, n.h, { ...colour, frameId, link, roundness: n.shape === 'rounded' ? { type: 3 } : null }));
    if (label) { const tid = labelId(n.id); elements.push(text(tid, label, n.x + n.w / 2, n.y + n.h / 2, n.id, frameId)); bind(n.id, { type: 'text', id: tid }); }
  }
  // an arrow runs between the two shapes' borders, on the line joining their centres
  const clip = (n, tx, ty) => {
    const cx = n.x + n.w / 2, cy = n.y + n.h / 2, dx = tx - cx, dy = ty - cy;
    if (!dx && !dy) return [cx, cy];
    const t = Math.min(dx ? (n.w / 2) / Math.abs(dx) : Infinity, dy ? (n.h / 2) / Math.abs(dy) : Infinity);
    return [cx + dx * t, cy + dy * t];
  };
  const headOut = (h) => (h === 'triangle' ? 'triangle_outline' : h === 'diamond' ? 'diamond' : h === 'diamondOpen' ? 'diamond_outline' : h ? 'arrow' : null);
  const seenPairs = new Set();
  m.edges.forEach((e, i) => {
    const a = byId.get(e.from), b = byId.get(e.to); if (!a || !b) return;
    if (a === b) { warnings.push(`${ids[i]}: a connector from a shape to itself is not exported`); return; }
    const pair = [e.from, e.to].sort().join('\0'); if (seenPairs.has(pair)) warnings.push(`${ids[i]}: runs along another connector between the same shapes, so they overlap`); seenPairs.add(pair);
    const [sx, sy] = clip(a, b.x + b.w / 2, b.y + b.h / 2), [ex, ey] = clip(b, a.x + a.w / 2, a.y + a.h / 2);
    const id = ids[i], colour = HEX.test(String(e.style?.stroke || '')) ? { strokeColor: e.style.stroke } : {};
    if (ER_MARKERS.includes(e.start) || ER_MARKERS.includes(e.end)) warnings.push(`${id}: crow’s-foot ends are exported as plain arrows`);
    elements.push(
      el(id, 'arrow', sx, sy, Math.abs(ex - sx), Math.abs(ey - sy), {
        ...colour,
        strokeStyle: e.line === 'dotted' ? 'dotted' : e.line === 'dashed' ? 'dashed' : 'solid',
        points: [
          [0, 0],
          [Math.round(ex - sx), Math.round(ey - sy)],
        ],
        lastCommittedPoint: null,
        startBinding: { elementId: e.from, focus: 0, gap: 4 },
        endBinding: { elementId: e.to, focus: 0, gap: 4 },
        startArrowhead: headOut(e.start),
        endArrowhead: headOut(e.end),
        roundness: e.style?.route === 'curved' ? { type: 2 } : null,
      }),
    );
    bind(e.from, { type: 'arrow', id }); bind(e.to, { type: 'arrow', id });
    if (e.label) { const tid = labelId(id); elements.push(text(tid, e.label, (sx + ex) / 2, (sy + ey) / 2, id, null)); bind(id, { type: 'text', id: tid }); }
  });
  for (const d of model.drawings || []) {
    if (d.kind !== 'pen') { warnings.push(`${d.id}: a picture is not exported`); continue; }
    const pts = penPoints(d.src); if (pts.length < 2) continue;
    const [ox, oy] = pts[0], xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const colour = HEX.test(String(d.style?.stroke || '')) ? { strokeColor: d.style.stroke } : {};
    elements.push(
      el(d.id, 'freedraw', d.x + ox, d.y + oy, Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), {
        ...colour,
        ...(Number(d.style?.width) > 0 ? { strokeWidth: Number(d.style.width) } : {}),
        points: pts.map(([x, y]) => [x - ox, y - oy]),
        pressures: [],
        simulatePressure: true,
        lastCommittedPoint: null,
      }),
    );
  }
  for (const x of elements) if (bound.has(x.id)) x.boundElements = bound.get(x.id);
  return { text: JSON.stringify({ type: 'excalidraw', version: 2, source: 'Folio', elements, appState: { gridSize: null, viewBackgroundColor: '#ffffff' }, files: {} }, null, 2) + '\n', warnings };
}
