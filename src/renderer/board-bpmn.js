// Folio — BPMN 2.0 XML (.bpmn) in and out of board-md, mapped onto the BPMN kinds. The reader returns the import shape the
// other formats share ({ direction, nodes, edges, report }); BPMN DI (BPMNShape bounds) gives places and sizes when present,
// otherwise the board lays the shapes out. The writer returns { text, warnings }: one process, a lane for each swimlane.
import { parseXml, xmlEsc, placed, uniqueEdgeIds } from './board-interop.js';
import { containerMap } from './board-core.js';
import { idMaker } from './board-formats.js';

const local = (n) => String(n).replace(/^.*:/, '');
/** the first element with this name whatever its namespace prefix, depth first */
const deep = (el, name) => { for (const c of el.children) { if (local(c.name) === name) return c; const d = deep(c, name); if (d) return d; } return null; };
const IN = {
  task: 'task', userTask: 'task', serviceTask: 'task', scriptTask: 'task', manualTask: 'task', sendTask: 'task', receiveTask: 'task',
  businessRuleTask: 'task', callActivity: 'task', subProcess: 'task', transaction: 'task', adHocSubProcess: 'task',
  startEvent: 'event-start', intermediateCatchEvent: 'event-intermediate', intermediateThrowEvent: 'event-intermediate', boundaryEvent: 'event-intermediate',
  endEvent: 'event-end', exclusiveGateway: 'gateway', eventBasedGateway: 'gateway', complexGateway: 'gateway', parallelGateway: 'gateway-parallel',
  inclusiveGateway: 'gateway-inclusive', dataObject: 'document', dataObjectReference: 'document', dataStoreReference: 'cylinder', textAnnotation: 'note',
};
const OUT = {
  task: 'task',
  'event-start': 'startEvent',
  'event-intermediate': 'intermediateThrowEvent',
  'event-end': 'endEvent',
  gateway: 'exclusiveGateway',
  'gateway-parallel': 'parallelGateway',
  'gateway-inclusive': 'inclusiveGateway',
  document: 'dataObject',
  cylinder: 'dataStoreReference',
  note: 'textAnnotation',
};
const NS = 'xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI"';

/** read BPMN 2.0 XML: flow objects, data objects and annotations as shapes, lanes and participants as swimlanes, sequence flows
 *  as -> , message flows as --> and associations as .. ; the first diagram's bounds give places and sizes */
export function parseBpmn(source) {
  const defs = deep(parseXml(source), 'definitions');
  if (!defs) throw new Error('This is not BPMN: there is no definitions element.');
  const report = [], makeId = idMaker(), idOf = new Map(), refOf = new Map(), nodes = [], edges = [], pending = [];
  const kids = (el) => el.children.map((c) => ({ ...c, name: local(c.name) }));
  const nameOf = (el) => String(el.attrs.name || '').trim();
  const add = (el, shape, label, parent) => { const id = makeId(el.attrs.id || shape); idOf.set(el.attrs.id, id); refOf.set(id, el.attrs.id); nodes.push({ id, shape, label, parent: parent || null }); return id; };
  const refOfNew = (el) => idOf.get(el.attrs.id);
  const walk = (proc, parent) => {
    for (const c of kids(proc)) {
      if (IN[c.name]) { add(c, IN[c.name], c.name === 'textAnnotation' ? String(deep(c, 'text')?.text ?? '').trim() : nameOf(c), parent); if (c.name === 'subProcess') walk(c, refOfNew(c)); }
      else if (c.name === 'sequenceFlow') pending.push({ el: c, kind: 'seq' });
      else if (c.name === 'association') pending.push({ el: c, kind: 'assoc' });
    }
  };
  const procs = new Map(kids(defs).filter((c) => c.name === 'process').map((p) => [p.attrs.id, p]));
  const parts = kids(defs).filter((c) => c.name === 'collaboration').flatMap((c) => kids(c));
  const owner = new Map(); // process id -> participant shape
  for (const p of parts.filter((k) => k.name === 'participant')) { const id = add(p, 'swimlane', nameOf(p), null); if (p.attrs.processRef) owner.set(p.attrs.processRef, id); }
  for (const [pid, proc] of procs) {
    const home = owner.get(pid) || null;
    // lanes first, so a node can take its lane as parent; a nested lane sits in its lane
    const laneOf = new Map();
    const laneWalk = (set, up) => { for (const l of kids(set).filter((k) => k.name === 'lane')) {
      const id = add(l, 'swimlane', nameOf(l), up);
      for (const r of kids(l).filter((k) => k.name === 'flowNodeRef')) laneOf.set(r.text.trim(), id);
      for (const s of kids(l).filter((k) => k.name === 'childLaneSet')) laneWalk(s, id);
    } };
    for (const s of kids(proc).filter((k) => k.name === 'laneSet')) laneWalk(s, home);
    const before = nodes.length;
    walk(proc, home);
    for (const n of nodes.slice(before)) { const lane = laneOf.get(refOf.get(n.id)); if (lane) n.parent = lane; }
  }
  for (const m of parts.filter((k) => k.name === 'messageFlow')) pending.push({ el: m, kind: 'msg' });
  for (const { el, kind } of pending) {
    const from = idOf.get(el.attrs.sourceRef), to = idOf.get(el.attrs.targetRef);
    if (!from || !to) { report.push({ line: 0, text: el.attrs.id || kind, reason: 'a flow with a loose end is not imported' }); continue; }
    const e = { from, to, op: kind === 'seq' ? '->' : kind === 'msg' ? '-->' : '..', label: nameOf(el) };
    if (kind === 'assoc') { e.start = null; e.end = null; }
    if (/^[A-Za-z_][\w-]*$/.test(el.attrs.id || '') && !idOf.has(el.attrs.id)) e.id = el.attrs.id;
    edges.push(e);
  }
  // BPMN DI: absolute bounds for each shape of the first diagram
  const bounds = new Map();
  const plane = deep(defs, 'BPMNPlane');
  for (const s of plane ? kids(plane) : []) {
    const b = s.name === 'BPMNShape' && kids(s).find((k) => k.name === 'Bounds');
    if (b && idOf.has(s.attrs.bpmnElement)) bounds.set(idOf.get(s.attrs.bpmnElement), b.attrs);
  }
  for (const n of nodes) {
    const b = bounds.get(n.id); if (!b) continue;
    const v = (k) => Math.round(Number(b[k]) || 0);
    Object.assign(n, { x: v('x'), y: v('y'), w: Math.max(8, v('width')), h: Math.max(8, v('height')) });
  }
  if (!nodes.length) report.push({ line: 0, text: '', reason: 'no flow objects were found' });
  return { direction: 'LR', nodes, edges, report };
}

/** which point of a box a line to (tx, ty) leaves by: the border on the line from the centre */
function edgePoint(n, tx, ty) {
  const cx = n.x + n.w / 2, cy = n.y + n.h / 2, dx = tx - cx, dy = ty - cy;
  if (!dx && !dy) return [cx, cy];
  const k = Math.min(dx ? (n.w / 2) / Math.abs(dx) : Infinity, dy ? (n.h / 2) / Math.abs(dy) : Infinity);
  return [Math.round(cx + dx * k), Math.round(cy + dy * k)];
}

/** BPMN 2.0 XML from a board model: one process; a swimlane is a lane holding the shapes inside it; ids stay the shapes' ids */
export function boardToBpmn(model) {
  const warnings = [], m = placed(model), home = containerMap(m.nodes), byId = new Map(m.nodes.map((n) => [n.id, n]));
  const used = new Set(m.nodes.map((n) => n.id)), fresh = (base) => { let id = base, i = 2; while (used.has(id)) id = `${base}_${i++}`; used.add(id); return id; };
  const ids = uniqueEdgeIds(m, 'flow');
  for (const id of ids) used.add(id);
  const proc = fresh('Process'), collab = fresh('Collaboration'), plane = fresh('Plane');
  const lanes = m.nodes.filter((n) => n.shape === 'swimlane'), flow = m.nodes.filter((n) => n.shape !== 'swimlane');
  const isFlowNode = (n) => n && !['swimlane', 'document', 'cylinder', 'note'].includes(n.shape); // data objects, stores and annotations take associations, not sequence flows
  const items = [];
  const laneXml = (l, pad) => {
    const refs = flow.filter((n) => isFlowNode(n) && home.get(n.id) === l.id).map((n) => `${pad}  <flowNodeRef>${xmlEsc(n.id)}</flowNodeRef>`);
    const subs = lanes.filter((k) => home.get(k.id) === l.id);
    return `${pad}<lane id="${xmlEsc(l.id)}" name="${xmlEsc(l.label || '')}">${refs.length || subs.length ? `\n${refs.join('\n')}${subs.length ? `\n${pad}  <childLaneSet id="${xmlEsc(fresh(`${l.id}_lanes`))}">\n${subs.map((s) => laneXml(s, pad + '    ')).join('\n')}\n${pad}  </childLaneSet>` : ''}\n${pad}` : ''}</lane>`;
  };
  const top = lanes.filter((l) => byId.get(home.get(l.id))?.shape !== 'swimlane');
  if (top.length) items.push(`    <laneSet id="${xmlEsc(fresh('LaneSet'))}">\n${top.map((l) => laneXml(l, '      ')).join('\n')}\n    </laneSet>`);
  for (const n of flow) {
    const tag = OUT[n.shape] || 'task';
    if (!OUT[n.shape]) warnings.push(`${n.id}: ${n.shape} drawn as a task`);
    const name = [n.label, ...(n.body || [])].join('\n');
    items.push(tag === 'textAnnotation' ? `    <textAnnotation id="${xmlEsc(n.id)}"><text>${xmlEsc(name)}</text></textAnnotation>` : `    <${tag} id="${xmlEsc(n.id)}"${name ? ` name="${xmlEsc(name)}"` : ''}/>`);
  }
  const msgs = [];
  m.edges.forEach((e, i) => {
    const dashed = e.line === 'dashed' || e.line === 'dotted', hasEnd = !!e.end, nm = e.label ? ` name="${xmlEsc(e.label)}"` : '';
    const ends = `sourceRef="${xmlEsc(e.from)}" targetRef="${xmlEsc(e.to)}"`;
    const plain = isFlowNode(byId.get(e.from)) && isFlowNode(byId.get(e.to));
    if (!dashed && plain) items.push(`    <sequenceFlow id="${xmlEsc(ids[i])}"${nm} ${ends}/>`);
    else if (hasEnd && plain) msgs.push(`    <messageFlow id="${xmlEsc(ids[i])}"${nm} ${ends}/>`);
    else items.push(`    <association id="${xmlEsc(ids[i])}" ${ends}/>`);
    if (e.start && !dashed) warnings.push(`${ids[i]}: a start arrow is not exported`);
  });
  const shapes = m.nodes.map((n) => `      <bpmndi:BPMNShape id="${xmlEsc(fresh(`${n.id}_di`))}" bpmnElement="${xmlEsc(n.id)}"><dc:Bounds x="${Math.round(n.x)}" y="${Math.round(n.y)}" width="${Math.round(n.w)}" height="${Math.round(n.h)}"/></bpmndi:BPMNShape>`);
  const pts = (e) => {
    const a = byId.get(e.from), b = byId.get(e.to);
    return [edgePoint(a, b.x + b.w / 2, b.y + b.h / 2), edgePoint(b, a.x + a.w / 2, a.y + a.h / 2)].map(([x, y]) => `<di:waypoint x="${x}" y="${y}"/>`).join('');
  };
  const eids = [...ids];
  const edgeDi = m.edges.map((e, i) => `      <bpmndi:BPMNEdge id="${xmlEsc(fresh(`${eids[i]}_di`))}" bpmnElement="${xmlEsc(eids[i])}">${pts(e)}</bpmndi:BPMNEdge>`);
  if (model.drawings?.length) warnings.push(`${model.drawings.length} drawing${model.drawings.length === 1 ? '' : 's'} (pen strokes and pictures) are not exported`);
  const collabXml = msgs.length ? `  <collaboration id="${xmlEsc(collab)}">\n    <participant id="${xmlEsc(fresh('Participant'))}" name="${xmlEsc(model.title || 'Board')}" processRef="${xmlEsc(proc)}"/>\n${msgs.join('\n')}\n  </collaboration>\n` : '';
  const text = `<?xml version="1.0" encoding="UTF-8"?>\n<definitions ${NS} id="${xmlEsc(fresh('Definitions'))}" targetNamespace="http://folio.app/bpmn">\n${collabXml}  <process id="${xmlEsc(proc)}" isExecutable="false">\n${items.join('\n')}\n  </process>\n  <bpmndi:BPMNDiagram id="${xmlEsc(fresh('Diagram'))}">\n    <bpmndi:BPMNPlane id="${xmlEsc(plane)}" bpmnElement="${xmlEsc(msgs.length ? collab : proc)}">\n${[...shapes, ...edgeDi].join('\n')}\n    </bpmndi:BPMNPlane>\n  </bpmndi:BPMNDiagram>\n</definitions>\n`;
  return { text, warnings };
}
