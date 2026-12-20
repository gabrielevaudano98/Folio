// Folio — board checks and compact views for assistants: lint (structure, layout, review basics), a short outline of
// the graph without any styling, and shape search.
import { CONTAINERS, LABEL_BELOW, autoLayout, containerMap, labelBox } from './board-core.js';
import { charWidth, wrapText, effectiveStyle, cleanStyle, THEMES } from './board-render.js';
import { contrast, over } from './contrast.js';
import { layerOf } from './board-layers.js';
import { quote, attrsText } from './board-doc.js';

const box = (n) => ({ x: n.x, y: n.y, w: n.w, h: n.h });
const inter = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (c, p) => c.x >= p.x && c.y >= p.y && c.x + c.w <= p.x + p.w && c.y + c.h <= p.y + p.h;
const center = (n) => [n.x + n.w / 2, n.y + n.h / 2];
function cross(p1, p2, p3, p4) {
  const d = (a, b, c) => (c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0]);
  const d1 = d(p3, p4, p1), d2 = d(p3, p4, p2), d3 = d(p1, p2, p3), d4 = d(p1, p2, p4);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}
const NO_EDGES_EXPECTED = new Set(['text', 'note', 'callout', 'frame', 'group', 'swimlane', 'package']);

/**
 * Every issue on a board: [{ code, severity: error|warning|info, message, ids, line? }].
 * opts.layout (default true) adds the layout checks; they use the drawn positions (auto shapes placed first).
 */
export function boardIssues(doc, model, opts = {}) {
  const out = [];
  const add = (code, severity, message, ids = [], line) => out.push({ code, severity, message, ids, ...(line ? { line } : {}) });
  for (const e of doc.errors) add(e.soft && /Unknown kind/.test(e.msg) ? 'unknown-kind' : 'syntax', e.soft ? 'warning' : 'error', `Line ${e.line}${e.col ? `, column ${e.col}` : ''}: ${e.msg}${e.fix ? `. ${e.fix}` : ''}`, [], e.line);
  for (const w of doc.warnings) add(w.kind === 'orphan' ? 'orphan-view-line' : w.kind === 'version' ? 'newer-version' : w.kind === 'parent' ? 'missing-container' : 'warning', w.kind === 'version' ? 'error' : 'warning', `Line ${w.line}: ${w.msg}`, w.id ? [w.id] : [], w.line);
  const ids = new Map(model.nodes.map((n) => [n.id, n]));
  const homes = containerMap(model.nodes);
  for (const n of model.nodes) if (n.parent && ids.has(n.parent) && !homes.get(n.id)) add('parent-cycle', 'warning', `${n.id} is in ${n.parent}, which is (through its own containers) in ${n.id}; it is drawn outside them`, [n.id, n.parent]);
  for (const n of model.nodes) if (n.implicit) add('undeclared-shape', 'info', `${n.id} is only named by connectors; it is drawn as a rectangle labelled with its id`, [n.id]);
  // a note anchored to a shape or connector id that is not on the board
  const anchors = new Set([...ids.keys(), ...model.edges.map((e) => e.id).filter(Boolean)]);
  for (const nt of model.notes || []) for (const a of nt.on) if (!anchors.has(a)) add('note-missing-shape', 'warning', `A note points at ${a}, which is not on the board: “${nt.text.slice(0, 60)}”`, [a], nt.line);
  const seen = new Map();
  for (const e of model.edges) {
    const k = `${e.from} ${e.op} ${e.to}`;
    const message = ids.get(e.from)?.shape === 'lifeline' && ids.get(e.to)?.shape === 'lifeline'; // the same message may be sent again
    if (seen.has(k) && !message) add('duplicate-connector', 'warning', `Two connectors ${k}${e.label || seen.get(k).label ? '' : ' with the same label'}`, [e.from, e.to]);
    else seen.set(k, e);
    if (e.from === e.to) add('self-loop', 'info', `${e.from} connects to itself`, [e.from]);
  }
  const deg = new Map(model.nodes.map((n) => [n.id, { in: 0, out: 0 }]));
  for (const e of model.edges) { deg.get(e.from) && deg.get(e.from).out++; deg.get(e.to) && deg.get(e.to).in++; }
  for (const n of model.nodes) {
    const d = deg.get(n.id);
    if (!d.in && !d.out && !NO_EDGES_EXPECTED.has(n.shape) && !model.nodes.some((c) => c.parent === n.id) && model.edges.length) add('orphan-shape', 'info', `${n.id} has no connectors`, [n.id]);
    if (n.shape === 'diamond' && d.out < 2 && model.edges.length) add('decision-exits', 'warning', `Decision ${n.id} has ${d.out} way${d.out === 1 ? '' : 's'} out; a decision needs at least two`, [n.id]);
    if (n.parent && ids.has(n.parent) && !CONTAINERS.includes(ids.get(n.parent).shape)) add('parent-not-container', 'info', `${n.id} is in ${n.parent}, which is a ${ids.get(n.parent).shape}, not a container`, [n.id, n.parent]);
  }
  // architecture rules: `forbid #ui -> #db` / `forbid layer app -> layer data` in the view; a connector means its `from` depends on its `to`
  // (`<->`, `--` and `..` both ways). Checked on the shapes as the file has them: collapsed containers and hidden layers still count.
  for (const r of model.forbids || []) {
    const has = (n, side) => (side[0] === '#' ? (n.tags || []).includes(side.slice(1)) : layerOf(n) === side.slice(6));
    const both = new Set(['<->', '--', '..']);
    for (const e of model.edges) {
      const a = ids.get(e.from), b = ids.get(e.to);
      if (!a || !b) continue;
      const hit = (x, y) => has(x, r.from) && has(y, r.to);
      if (hit(a, b) || (both.has(e.op) && hit(b, a))) add('architecture-rule', 'error', `Rule “forbid ${r.from} -> ${r.to}” broken: ${e.from} ${e.op} ${e.to}`, [e.from, e.to]);
    }
  }
  if (!doc.title) add('missing-title', 'info', 'The board has no title: add a # heading above the block (or title: in the board settings)');
  const unlabeled = model.edges.filter((e) => !e.label);
  if (unlabeled.length && model.edges.length)
    add(
      'unlabeled-connector',
      'info',
      `${unlabeled.length} connector${unlabeled.length === 1 ? ' has' : 's have'} no label: ${unlabeled
        .slice(0, 8)
        .map((e) => `${e.from} ${e.op} ${e.to}`)
        .join(', ')}${unlabeled.length > 8 ? ', …' : ''}`,
      [...new Set(unlabeled.flatMap((e) => [e.from, e.to]))],
    );
  // advisory: whatever a board holds, the contrast lint never stops the other checks, folio check or an edit
  try { for (const i of contrastIssues(model)) add(...i); } catch { /* left out */ }
  if (opts.layout !== false) {
    const m = { ...model, nodes: model.nodes.map((n) => ({ ...n })) };
    autoLayout(m);
    const by = new Map(m.nodes.map((n) => [n.id, n]));
    const home = containerMap(m.nodes); // a cycle of `in` (a in b, b in a) counts as no container, so these walks end
    const anc = (n, p) => { for (let q = n; q; q = home.get(q.id) ? by.get(home.get(q.id)) : null) if (q.id === p.id) return true; return false; };
    const plain = m.nodes.filter((n) => !CONTAINERS.includes(n.shape));
    for (let i = 0; i < plain.length; i++) for (let j = i + 1; j < plain.length; j++) {
      const a = plain[i], b = plain[j];
      if (inter(box(a), box(b)) && !anc(a, b) && !anc(b, a)) add('overlap', 'warning', `${a.id} and ${b.id} overlap`, [a.id, b.id]);
    }
    for (const n of m.nodes) {
      const p = n.parent && by.get(n.parent);
      if (p && CONTAINERS.includes(p.shape) && !inside(box(n), box(p))) add('outside-container', 'warning', `${n.id} is in ${p.id} but drawn outside it`, [n.id, p.id]);
      if (!n.label || (LABEL_BELOW.has(n.shape) || ['class', 'interface', 'table', 'text', 'swimlane', 'group', 'frame', 'package'].includes(n.shape))) continue;
      const fs = Number(n.style?.size) || 13, lines = wrapText(n.label, Math.max(20, n.w - 12), fs, !!n.style?.bold);
      const longest = Math.max(...lines.map((l) => charWidth(l, fs, !!n.style?.bold)));
      if (lines.length * fs * 1.3 > n.h - 4 || longest > n.w - 4) add('label-overflow', 'info', `The label of ${n.id} does not fit its shape (${n.w}x${n.h})`, [n.id]);
    }
    const segs = m.edges.filter((e) => by.has(e.from) && by.has(e.to) && e.from !== e.to).map((e) => [e, center(by.get(e.from)), center(by.get(e.to))]);
    let crossings = 0; const crossIds = new Set();
    for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
      const [e1, a1, b1] = segs[i], [e2, a2, b2] = segs[j];
      if ([e1.from, e1.to].some((x) => x === e2.from || x === e2.to)) continue;
      if (cross(a1, b1, a2, b2)) { crossings++; crossIds.add(e1.from).add(e1.to).add(e2.from).add(e2.to); }
    }
    if (crossings) add('crossings', 'info', `${crossings} connector crossing${crossings === 1 ? '' : 's'} (counted on straight lines between centres)`, [...crossIds]);
    // a flow with a start: shapes no path reaches
    const starts = m.nodes.filter((n) => (n.shape === 'initial' || (n.shape === 'terminator' && !model.edges.some((e) => e.to === n.id))));
    if (starts.length && model.edges.length) {
      const reach = new Set(starts.map((n) => n.id)), q = [...reach];
      while (q.length) { const id = q.shift(); for (const e of model.edges) { const nxt = e.from === id ? e.to : ['<->', '--', '..'].includes(e.op) && e.to === id ? e.from : null; /* a plain line has no direction */ if (nxt && !reach.has(nxt)) { reach.add(nxt); q.push(nxt); } } }
      const un = m.nodes.filter((n) => !reach.has(n.id) && !NO_EDGES_EXPECTED.has(n.shape) && !CONTAINERS.includes(n.shape));
      if (un.length) add('unreachable', 'warning', `No path from the start reaches ${un.map((n) => n.id).join(', ')}`, un.map((n) => n.id));
    }
  }
  const rank = { error: 0, warning: 1, info: 2 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

// where the canvas draws a shape's label (see nodeInner and labelBox): below the shape, on what is around it
// shapes whose graphic is drawn in the ink (stroke) colour alone, with no fill of their own to stand out by
const INK_ONLY = new Set(['actor', 'initial', 'fork']);
/** the style the canvas draws with; a malformed rule or style never stops the lint */
function styleOf(model, el) {
  try { return effectiveStyle(model, el); } catch { try { return cleanStyle(el.style); } catch { return {}; } }
}
/**
 * Accessibility: a label below 4.5:1 against what it is drawn on (3:1 when large: 24px, or bold from 18.66px, at the
 * size the canvas draws it), and a shape or connector that does not reach 3:1 against what is around it (WCAG 1.4.3
 * and 1.4.11). Colours the board leaves to the theme are measured in the light and the dark theme; a check whose
 * colours all come from the theme is the theme's own and is skipped. Only plain colours (#rgb, #rrggbb, white,
 * black) are measured; shape opacity is blended in. Returns add() arguments.
 */
export function contrastIssues(model) {
  const found = [], by = new Map(model.nodes.map((n) => [n.id, n]));
  const fmt = (r) => `${(Math.floor(r * 10) / 10).toFixed(1)}:1`;
  const plain = (c) => c != null && contrast(c, '#000') != null;
  for (const [theme, t] of Object.entries(THEMES)) {
    // what a shape sits on: the nearest container with a plain fill of its own, else the board
    const ground = (n) => {
      const seen = new Set();
      for (let p = by.get(n.parent); p && !seen.has(p.id); p = by.get(p.parent)) { seen.add(p.id); const f = styleOf(model, p).fill; if (plain(f)) return f; }
      return t.bg;
    };
    for (const n of model.nodes) {
      const s = styleOf(model, n), bg = ground(n);
      const o = s.opacity != null ? Number(s.opacity) : 1, seen = (c) => (o < 1 ? over(c, bg, o) : c);
      // text: on what the canvas draws under it
      const shown = n.label && !(['initial', 'final', 'fork'].includes(n.shape) && n.label === n.id);
      let under = null, skip = false;
      if (LABEL_BELOW.has(n.shape) || n.shape === 'text') under = bg;
      else if (n.shape === 'group') { if (s.fill == null) under = bg; else if (plain(s.fill)) under = s.fill; else skip = true; }
      else under = s.fill || t.fill; // frame, package and swimlane headers, lifeline heads and every other shape: its own fill
      if (shown && !skip) {
        const lb = labelBox({ ...n, w: n.w || 0, h: n.h || 0, body: n.body || [] });
        const size = lb.size || Number(s.size) || (n.shape === 'text' ? 15 : 13), bold = !!s.bold || !!lb.bold || ['class', 'interface', 'table'].includes(n.shape) || (n.shape === 'note' && !!n.body?.length);
        const need = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
        const ink = seen(s.color || t.ink), back = LABEL_BELOW.has(n.shape) || n.shape === 'text' || under === bg ? under : seen(under), r = contrast(ink, back);
        if (r != null && r < need) found.push({ code: 'low-contrast-text', ids: [n.id], theme, msg: `The label of ${n.id} has a contrast of ${fmt(r)} (${ink} on ${back}), below ${need}:1` });
      }
      // a shape stands out by its outline or its fill: one of them needs 3:1 against what is around it
      if (n.shape === 'text' || !(s.stroke || s.fill || bg !== t.bg || o < 1)) continue;
      const container = CONTAINERS.includes(n.shape) && n.shape !== 'frame' && n.shape !== 'package';
      // a container filled with a colour that cannot be measured, outlined by the theme: nothing to measure
      if (container && s.fill && !plain(s.fill) && !s.stroke) continue;
      const edge = seen(s.stroke || (container ? t.cstroke : t.ink));
      const fill = INK_ONLY.has(n.shape) ? null : container ? (plain(s.fill) ? seen(s.fill) : null) : seen(s.fill || t.fill);
      const rs = contrast(edge, bg), rf = fill ? contrast(fill, bg) : 0;
      if (rs != null && rf != null && rs < 3 && rf < 3) found.push({ code: 'low-contrast-border', ids: [n.id], theme, msg: `${n.id} stands out from what is around it by ${fmt(Math.max(rs, rf))} (outline ${edge}${fill ? `, fill ${fill}` : ''} on ${bg}), below 3:1` });
    }
    for (const e of model.edges) {
      const stroke = styleOf(model, e).stroke; if (!stroke) continue;
      const r = contrast(stroke, t.bg);
      if (r != null && r < 3) found.push({ code: 'low-contrast-connector', ids: [e.from, e.to], theme, msg: `The connector ${e.from} ${e.op} ${e.to} has a contrast of ${fmt(r)} (${stroke} on ${t.bg}), below 3:1` });
    }
  }
  // a finding in every theme (the board set both colours) is reported once; one theme only says which
  const groups = new Map();
  for (const f of found) { const k = `${f.code}\n${f.msg}`; (groups.get(k) || groups.set(k, []).get(k)).push(f); }
  const all = Object.keys(THEMES).length;
  return [...groups.values()].flatMap((g) => new Set(g.map((f) => f.theme)).size === all ? [[g[0].code, 'warning', g[0].msg, g[0].ids]] : g.map((f) => [f.code, 'warning', `${f.msg} in the ${f.theme} theme`, f.ids]));
}

/** a compact outline: ids, kinds, labels, containment, tags, data and connectors; no positions, no styles */
export function describeBoard(model) {
  const kids = new Map();
  const home = containerMap(model.nodes);
  for (const n of model.nodes) { const p = home.get(n.id); (kids.get(p) || kids.set(p, []).get(p)).push(n); }
  const lines = [];
  if (model.title) lines.push(`# ${model.title}`);
  lines.push(`${model.nodes.length} shapes, ${model.edges.length} connectors${model.settings?.direction ? `, direction ${model.settings.direction}` : ''}`);
  const walk = (n, ind) => {
    const data = attrsText(n.data);
    lines.push(`${ind}${n.id}: ${n.shape}${n.label !== n.id ? ' ' + quote(n.label) : ''}${(n.tags || []).map((t) => ' #' + t).join('')}${data ? ' ' + data : ''}${n.locked ? ' (locked)' : ''}${n.body?.length ? ` [${n.body.length} lines]` : ''}`);
    for (const c of kids.get(n.id) || []) walk(c, ind + '  ');
  };
  for (const n of kids.get(null) || []) walk(n, '');
  for (const e of model.edges) lines.push(`${e.from} ${e.op} ${e.to}${e.label ? ' ' + quote(e.label) : ''}${e.id ? ' =' + e.id : ''}`);
  return lines.join('\n');
}

/** shapes matching every given filter: text (in id, label, body, data values), kind, tag, data ({key: value} or key), in */
export function findShapes(model, q = {}) {
  const t = q.text?.toLowerCase();
  const kids = (id) => { const out = new Set(); const walk = (p) => { for (const n of model.nodes) if (n.parent === p && !out.has(n.id)) { out.add(n.id); walk(n.id); } }; walk(id); return out; };
  const within = q.in ? kids(q.in) : null;
  return model.nodes.filter((n) => {
    if (t && ![n.id, n.label, ...(n.body || []), ...Object.values(n.data || {}).map(String)].some((s) => String(s).toLowerCase().includes(t))) return false;
    if (q.kind && n.shape !== q.kind) return false;
    if (q.tag && !(n.tags || []).includes(String(q.tag).replace(/^#/, ''))) return false;
    if (q.data) {
      if (typeof q.data === 'string') { if (!(q.data in (n.data || {}))) return false; }
      else for (const [k, v] of Object.entries(q.data)) if (String(n.data?.[k] ?? '') !== String(v)) return false;
    }
    if (within && !within.has(n.id)) return false;
    return true;
  });
}
