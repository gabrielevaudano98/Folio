// Folio — Visio (.vsdx) in and out of board-md: shapes and connectors only (an OPC zip of XML parts). The reader returns the
// import shape the other formats share ({ direction, nodes, edges, report }); the writer returns { bytes, warnings }.
// Visio measures in inches with y up; the board in pixels (96 per inch) with y down. The board kind rides in a User cell.
import JSZip from 'jszip';
import { parseXml, xmlEsc, placed, uniqueEdgeIds } from './board-interop.js';
import { SHAPES } from './board-core.js';
import { LIMITS } from './board-ops.js';
import { idMaker, opFor } from './board-formats.js';

const PX = 96, MAX_BYTES = 20 * 1024 * 1024;
const VNS = 'xmlns="http://schemas.microsoft.com/office/visio/2012/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = 'http://schemas.microsoft.com/visio/2010/relationships';
const inch = (n) => Math.round((n / PX) * 10000) / 10000;
const cell = (n, v) => `<Cell N="${n}" V="${xmlEsc(v)}"/>`;
const kids = (el, name) => el.children.filter((c) => c.name === name);
const cellsOf = (el) => Object.fromEntries(kids(el, 'Cell').map((c) => [c.attrs.N, c.attrs.V]));

// the outlines drawn for shapes Visio has no master for: everything else is a rectangle that keeps its kind in the User cell
const GEOM = {
  diamond: (w, h) => [[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2], [w / 2, 0]],
  rect: (w, h) => [[0, 0], [w, 0], [w, h], [0, h], [0, 0]],
};
const rows = (pts) => pts.map(([x, y], i) => `<Row T="${i ? 'LineTo' : 'MoveTo'}" IX="${i + 1}">${cell('X', inch(x))}${cell('Y', inch(y))}</Row>`).join('');

/** a .vsdx (bytes) from a board model, captured before the first await: one page, a Visio shape per shape and a connector per connector */
export function boardToVsdx(model) {
  const warnings = [], m = placed(model), ids = uniqueEdgeIds(m, 'c');
  const sid = new Map(m.nodes.map((n, i) => [n.id, i + 1]));
  const W = Math.max(0, ...m.nodes.map((n) => n.x + n.w)) + 40, H = Math.max(0, ...m.nodes.map((n) => n.y + n.h)) + 40;
  const flip = (y) => inch(H - y);
  const shapes = m.nodes.map((n) => {
    const text = [n.label, ...(n.body || [])].filter(Boolean).join('\n');
    const geo = (GEOM[n.shape] || GEOM.rect)(n.w, n.h);
    return `<Shape ID="${sid.get(n.id)}" NameU="${xmlEsc(n.id)}" Name="${xmlEsc(n.id)}" Type="Shape">${cell('PinX', inch(n.x + n.w / 2))}${cell('PinY', flip(n.y + n.h / 2))}${cell('Width', inch(n.w))}${cell('Height', inch(n.h))}${cell('LocPinX', inch(n.w / 2))}${cell('LocPinY', inch(n.h / 2))}`
      + `<Section N="User"><Row N="folio">${cell('Value', `"${n.shape}"`)}</Row></Section><Section N="Geometry" IX="0">${rows(geo)}</Section>${text ? `<Text>${xmlEsc(text)}</Text>` : ''}</Shape>`;
  });
  const connects = [], byId = new Map(m.nodes.map((n) => [n.id, n]));
  const lines = m.edges.map((e, i) => {
    const a = byId.get(e.from), b = byId.get(e.to), id = m.nodes.length + 1 + i;
    const [ax, ay, bx, by] = [a.x + a.w / 2, a.y + a.h / 2, b.x + b.w / 2, b.y + b.h / 2];
    const w = Math.abs(bx - ax), h = Math.abs(by - ay), x0 = Math.min(ax, bx), yTop = Math.min(ay, by);
    // Visio y is up: the begin point is at the top when the board's begin y is the smaller one
    const sx = ax <= bx ? 0 : w, sy = ay <= by ? h : 0;
    connects.push(`<Connect FromSheet="${id}" FromCell="BeginX" FromPart="9" ToSheet="${sid.get(e.from)}" ToCell="PinX" ToPart="3"/><Connect FromSheet="${id}" FromCell="EndX" FromPart="12" ToSheet="${sid.get(e.to)}" ToCell="PinX" ToPart="3"/>`);
    const dashed = e.line === 'dashed' || e.line === 'dotted' || e.op.includes('.');
    const text = e.label || '';
    return `<Shape ID="${id}" NameU="${xmlEsc(ids[i])}" Name="${xmlEsc(ids[i])}" Type="Shape">${cell('PinX', inch(x0))}${cell('PinY', flip(yTop + h))}${cell('Width', inch(w))}${cell('Height', inch(h))}${cell('LocPinX', 0)}${cell('LocPinY', 0)}`
      + `${cell('BeginX', inch(ax))}${cell('BeginY', flip(ay))}${cell('EndX', inch(bx))}${cell('EndY', flip(by))}${e.end ? cell('EndArrow', 4) : ''}${e.start ? cell('BeginArrow', 4) : ''}${dashed ? cell('LinePattern', 2) : ''}`
      + `<Section N="Geometry" IX="0">${rows([[sx, sy], [w - sx, h - sy]])}</Section>${text ? `<Text>${xmlEsc(text)}</Text>` : ''}</Shape>`;
  });
  if (model.drawings?.length) warnings.push(`${model.drawings.length} drawing${model.drawings.length === 1 ? '' : 's'} (pen strokes and pictures) are not exported`);
  const zip = new JSZip(), xml = (s) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${s}`;
  const ct = 'application/vnd.ms-visio.';
  zip.file(
    '[Content_Types].xml',
    xml(
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/visio/document.xml" ContentType="${ct}drawing.main+xml"/><Override PartName="/visio/pages/pages.xml" ContentType="${ct}pages+xml"/><Override PartName="/visio/pages/page1.xml" ContentType="${ct}page+xml"/></Types>`,
    ),
  );
  const rel = (id, type, target) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`;
  const rels = (...r) => xml(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${r.join('')}</Relationships>`);
  zip.file('_rels/.rels', rels(rel('rId1', `${REL}/document`, 'visio/document.xml')));
  zip.file('visio/document.xml', xml(`<VisioDocument ${VNS} xml:space="preserve"/>`));
  zip.file('visio/_rels/document.xml.rels', rels(rel('rId1', `${REL}/pages`, 'pages/pages.xml')));
  const name = xmlEsc(model.title || 'Page-1');
  zip.file('visio/pages/pages.xml', xml(`<Pages ${VNS}><Page ID="0" Name="${name}" NameU="${name}"><PageSheet>${cell('PageWidth', inch(W))}${cell('PageHeight', inch(H))}</PageSheet><Rel r:id="rId1"/></Page></Pages>`));
  zip.file('visio/pages/_rels/pages.xml.rels', rels(rel('rId1', `${REL}/page`, 'page1.xml')));
  zip.file('visio/pages/page1.xml', xml(`<PageContents ${VNS}><Shapes>${[...shapes, ...lines].join('')}</Shapes>${connects.length ? `<Connects>${connects.join('')}</Connects>` : ''}</PageContents>`));
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }).then((bytes) => ({ bytes, warnings }));
}

/** read a .vsdx (bytes): the first page's shapes (a User folio cell restores the kind, else a rectangle) and the connectors
 *  glued to two shapes (Connect elements); groups, masters without own geometry and loose connectors are listed in the report */
export async function parseVsdx(bytes) {
  if (bytes.length > MAX_BYTES) throw new Error('This Visio file is too large to import.');
  let zip; try { zip = await JSZip.loadAsync(bytes); } catch { throw new Error('This is not a Visio file: it is not a zip.'); }
  const part = async (p) => {
    const f = zip.file(p);
    if (!f) return null;
    if ((f._data?.uncompressedSize ?? 0) > MAX_BYTES) throw new Error('This Visio file is too large to import.');
    const s = await f.async('string');
    if (s.length > MAX_BYTES) throw new Error('This Visio file is too large to import.');
    return s;
  };
  const pagesXml = await part('visio/pages/pages.xml');
  if (!pagesXml) throw new Error('This is not Visio: there is no visio/pages part.');
  const page = parseXml(pagesXml).children[0]?.children.find((c) => c.name === 'Page');
  const rid = page && kids(page, 'Rel')[0]?.attrs['r:id'];
  const relsXml = await part('visio/pages/_rels/pages.xml.rels');
  const target = relsXml && parseXml(relsXml).children[0]?.children.find((r) => r.attrs.Id === rid)?.attrs.Target;
  const src = await part(target && !/^(\/|\.\.|[a-z]+:)/i.test(target) ? `visio/pages/${target}` : 'visio/pages/page1.xml');
  if (!src) throw new Error('This is not Visio: the first page is missing.');
  const contents = parseXml(src).children[0];
  const sheet = page && kids(page, 'PageSheet')[0];
  const pageH = Number(sheet && cellsOf(sheet).PageHeight) || 0;
  const report = [], makeId = idMaker(), idOf = new Map(), nodes = [], edges = [];
  const top = kids(kids(contents, 'Shapes')[0] || { children: [] }, 'Shape');
  const num = (v) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : null);
  // a label the board ops accept: no backslash or carriage return, at most LIMITS.label characters
  const textOf = (s) => (kids(s, 'Text')[0]?.text || '').replace(/\r\n?/g, '\n').replace(/\\/g, '/').trim().slice(0, LIMITS.label);
  const lines = [];
  for (const s of top) {
    const c = cellsOf(s), name = s.attrs.NameU || s.attrs.Name || `shape${s.attrs.ID}`;
    if (c.BeginX != null && c.EndX != null) { lines.push({ s, c, name }); continue; }
    if (s.attrs.Type === 'Group') report.push({ line: 0, text: name, reason: 'the shapes inside a group are not imported' });
    const [pinX, pinY, w, h] = [num(c.PinX), num(c.PinY), num(c.Width), num(c.Height)];
    if ([pinX, pinY, w, h].includes(null)) { report.push({ line: 0, text: name, reason: 'a shape without its own geometry is not imported' }); continue; }
    const lx = num(c.LocPinX) ?? w / 2, ly = num(c.LocPinY) ?? h / 2;
    const kind = kids(kids(s, 'Section').find((k) => k.attrs.N === 'User') || { children: [] }, 'Row').find((r) => r.attrs.N === 'folio');
    const k = String(cellsOf(kind || { children: [] }).Value || '').replace(/^"|"$/g, '');
    const id = makeId(name); idOf.set(s.attrs.ID, id);
    nodes.push({ id, shape: SHAPES.includes(k) ? k : 'rect', label: textOf(s), parent: null, x: Math.round((pinX - lx) * PX), y: Math.round(((pageH ? pageH - pinY - (h - ly) : -pinY - (h - ly)) ) * PX), w: Math.max(8, Math.round(w * PX)), h: Math.max(8, Math.round(h * PX)) });
  }
  if (!pageH && nodes.length) { const lo = Math.min(...nodes.map((n) => n.y)); for (const n of nodes) n.y -= lo; } // no page height: the top shape sets the top
  const glue = new Map(); // connector sheet -> { begin, end }
  for (const k of kids(kids(contents, 'Connects')[0] || { children: [] }, 'Connect')) {
    const g = glue.get(k.attrs.FromSheet) || {}; g[/^Begin/.test(k.attrs.FromCell) ? 'begin' : 'end'] = idOf.get(k.attrs.ToSheet); glue.set(k.attrs.FromSheet, g);
  }
  for (const { s, c, name } of lines) {
    const g = glue.get(s.attrs.ID) || {};
    if (!g.begin || !g.end) { report.push({ line: 0, text: textOf(s) || name, reason: 'a connector with a loose end is not imported' }); continue; }
    const dashed = c.LinePattern != null && !['0', '1'].includes(String(c.LinePattern));
    const start = !!num(c.BeginArrow), end = !!num(c.EndArrow);
    const op = opFor({ line: dashed ? 'dashed' : 'solid', start: start && end, end });
    const e = { from: g.begin, to: g.end, op, label: textOf(s) };
    if (start && !end) { e.from = g.end; e.to = g.begin; e.op = opFor({ line: dashed ? 'dashed' : 'solid', end: true }); }
    else if (!start && !end) { e.start = null; e.end = null; }
    if (/^[A-Za-z_][\w-]*$/.test(name) && !nodes.some((n) => n.id === name) && !edges.some((x) => x.id === name)) e.id = name;
    edges.push(e);
  }
  if (!nodes.length) report.push({ line: 0, text: '', reason: 'no shapes were found' });
  return { direction: 'LR', nodes, edges, report };
}
