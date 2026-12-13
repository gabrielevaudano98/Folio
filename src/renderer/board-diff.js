// Folio — what changed between two versions of a board: shapes by id, connectors by id (or by ends, operator and order
// when they have none), notes by their text and anchors, and the board's status. One move, one label change and one new
// connector are exactly three changes. The result feeds the canvas overlay, diff_board_versions and a short summary.

const J = (v) => JSON.stringify(v ?? null);
const SHAPE_FIELDS = ['shape', 'parent', 'tags', 'body', 'style', 'locked', 'collapsed'];
const EDGE_FIELDS = ['op', 'label', 'style', 'fromPort', 'toPort', 'data', 'via', 'labelAt'];

const dataNoStatus = (n) => { const { status, ...rest } = n.data || {}; return rest; };
const placed = (n) => !n.auto && n.x != null && n.y != null;

/** connectors matched by id, else by ends and operator in order (a connector with no id has no other stable name) */
function pairEdges(before, after) {
  const sig = (e) => (e.id ? `=${e.id}` : `${e.from} ${e.op} ${e.to}`);
  const pool = new Map();
  for (const e of after) { const k = sig(e); if (!pool.has(k)) pool.set(k, []); pool.get(k).push(e); }
  const pairs = [], used = new Set();
  for (const b of before) { const a = pool.get(sig(b))?.shift(); if (a) { used.add(a); pairs.push([b, a]); } else pairs.push([b, null]); }
  for (const a of after) if (!used.has(a)) pairs.push([null, a]);
  return pairs;
}

/**
 * @returns {{ changes: Array<{ type, id?, edge?, fields?, from?, to?, text? }>, summary: string }}
 * types: added, removed, moved, resized, relabelled, changed, status (shapes); connected, disconnected, connector
 * (a connector's label, operator, ports, style, data or waypoints); note-added, note-removed, note-changed; board-status
 */
export function diffBoards(before, after) {
  const changes = [];
  const bN = new Map(before.nodes.map((n) => [n.id, n])), aN = new Map(after.nodes.map((n) => [n.id, n]));
  for (const [id, a] of aN) {
    const b = bN.get(id);
    if (!b) { changes.push({ type: 'added', id, label: a.label }); continue; }
    if (placed(a) && placed(b) && (a.x !== b.x || a.y !== b.y)) changes.push({ type: 'moved', id, from: [b.x, b.y], to: [a.x, a.y], size: [b.w, b.h] });
    if ((a.sized || b.sized) && (a.w !== b.w || a.h !== b.h)) changes.push({ type: 'resized', id, from: [b.w, b.h], to: [a.w, a.h] });
    if (a.label !== b.label) changes.push({ type: 'relabelled', id, from: b.label, to: a.label });
    if ((a.data?.status ?? null) !== (b.data?.status ?? null)) changes.push({ type: 'status', id, from: b.data?.status ?? null, to: a.data?.status ?? null });
    const fields = SHAPE_FIELDS.filter((f) => J(a[f]) !== J(b[f]));
    if (J(dataNoStatus(a)) !== J(dataNoStatus(b))) fields.push('data');
    if (fields.length) changes.push({ type: 'changed', id, fields });
  }
  // the box where a removed shape was drawn (an auto shape has one when the caller laid the old board out)
  for (const [id, b] of bN) if (!aN.has(id)) changes.push({ type: 'removed', id, label: b.label, box: b.x != null && b.y != null ? [b.x, b.y, b.w, b.h] : null });
  const name = (e) => `${e.from} ${e.op} ${e.to}`;
  for (const [b, a] of pairEdges(before.edges, after.edges)) {
    if (!b) changes.push({ type: 'connected', edge: name(a), key: a.key, id: a.id || null });
    else if (!a) changes.push({ type: 'disconnected', edge: name(b), id: b.id || null, ends: [b.from, b.to] });
    else {
      const fields = EDGE_FIELDS.filter((f) => J(a[f]) !== J(b[f]));
      if (a.from !== b.from || a.to !== b.to) fields.unshift('ends');
      if (fields.length) changes.push({ type: 'connector', edge: name(a), key: a.key, id: a.id || null, fields, ...(fields.includes('label') ? { from: b.label || '', to: a.label || '' } : {}) });
    }
  }
  const nk = (n) => J([n.on, n.text, n.kind]), tk = (n) => J([n.on, n.text]);
  const bNotes = before.notes || [], aNotes = after.notes || [];
  const left = [...bNotes];
  for (const a of aNotes) {
    const same = left.findIndex((b) => nk(b) === nk(a));
    if (same >= 0) { left.splice(same, 1); continue; }
    const kindOnly = left.findIndex((b) => tk(b) === tk(a));
    if (kindOnly >= 0) { const b = left.splice(kindOnly, 1)[0]; changes.push({ type: 'note-changed', text: a.text, on: a.on, from: b.kind, to: a.kind }); }
    else changes.push({ type: 'note-added', text: a.text, on: a.on, kind: a.kind });
  }
  for (const b of left) changes.push({ type: 'note-removed', text: b.text, on: b.on, kind: b.kind });
  const bs = before.settings?.status ?? null, as = after.settings?.status ?? null;
  if (bs !== as) changes.push({ type: 'board-status', from: bs, to: as });
  return { changes, summary: summarizeDiff(changes) };
}

/** one sentence per kind of change, for people and assistants ("what changed since…") */
export function summarizeDiff(changes) {
  if (!changes.length) return 'No changes.';
  const q = (s) => `“${String(s ?? '').replace(/\n/g, ' ')}”`;
  const parts = changes.map((c) => {
    switch (c.type) {
      case 'added': return `added ${c.id}`;
      case 'removed': return `removed ${c.id}`;
      case 'moved': return `moved ${c.id}`;
      case 'resized': return `resized ${c.id}`;
      case 'relabelled': return `renamed ${c.id} from ${q(c.from)} to ${q(c.to)}`;
      case 'status': return `${c.id} is ${c.to || 'without a status'}${c.from ? ` (was ${c.from})` : ''}`;
      case 'changed': return `changed the ${c.fields.join(', ')} of ${c.id}`;
      case 'connected': return `connected ${c.edge}`;
      case 'disconnected': return `disconnected ${c.edge}`;
      case 'connector': return `changed the ${c.fields.join(', ')} of ${c.edge}`;
      case 'note-added': return `added a ${c.kind === 'note' ? 'note' : c.kind} ${q(c.text)}`;
      case 'note-removed': return `removed the note ${q(c.text)}`;
      case 'note-changed': return `marked ${q(c.text)} ${c.to}`;
      case 'board-status': return `the board is ${c.to || 'without a status'}${c.from ? ` (was ${c.from})` : ''}`;
      default: return c.type;
    }
  });
  const s = parts.join('; ');
  return `${changes.length} change${changes.length === 1 ? '' : 's'}: ${s.charAt(0).toUpperCase()}${s.slice(1)}.`;
}
