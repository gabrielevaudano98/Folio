// Folio — boards from data and back: CSV/TSV (one row per shape, an identity column so a re-import updates and never
// duplicates, a parent column for org charts and trees) and SQL DDL (CREATE TABLE → ER tables and foreign keys, and
// back). Imports return what every importer returns ({ direction, nodes, edges, report }), merged by id like Mermaid.
import { SHAPES, CONTAINERS } from './board-core.js';

const mid = (raw) => { const s = String(raw ?? '').trim(); const m = /^[A-Za-z_][\w-]*$/.test(s) ? s : 'n_' + s.replace(/[^\w-]/g, '_'); return m === 'end' ? 'end_' : m; };

/* ---------- CSV / TSV ---------- */
/** RFC 4180 rows: quotes protect separators, line breaks and doubled quotes; the separator is a comma, tab or ; */
export function parseCsvRows(text) {
  const src = String(text).replace(/^﻿/, '');
  const first = src.split(/\r?\n/, 1)[0] || '';
  const sep = [',', '\t', ';'].map((c) => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) { if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"' && cell === '') q = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && src[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return { rows: rows.filter((r) => r.some((c) => c.trim() !== '')), sep };
}

const COLS = { id: ['id', 'key', 'identifier'], label: ['label', 'name', 'title'], kind: ['kind', 'shape', 'type'], parent: ['parent', 'manager', 'reports to', 'reports_to', 'parent id', 'parent_id'], in: ['in', 'group', 'container', 'lane'], tags: ['tags', 'tag'] };

/**
 * A board from CSV or TSV: one row per shape. Columns by header (any case): id (else the first column) is the
 * identity, label/name/title, kind/shape/type, parent (a connector parent → row, laid out as a tree), in/group (a
 * container), tags (separated by spaces or ;); every other column is data.
 */
export function parseCsv(text) {
  const report = [], nodes = [], edges = [];
  const { rows } = parseCsvRows(text);
  if (rows.length < 2) return { direction: 'TB', nodes, edges, report: [{ line: 1, text: '', reason: 'a header row and at least one row are needed' }] };
  const head = rows[0].map((h) => h.trim());
  const col = (k) => head.findIndex((h) => COLS[k].includes(h.toLowerCase()));
  const c = { id: col('id'), label: col('label'), kind: col('kind'), parent: col('parent'), in: col('in'), tags: col('tags') };
  if (c.id < 0) { c.id = 0; report.push({ line: 1, text: head[0], reason: `no id column; “${head[0]}” is the identity` }); }
  const used = new Set(Object.values(c).filter((i) => i >= 0));
  const dataKeys = head.filter((h, i) => !used.has(i) && h).map((h) => h.replace(/[^\w-]/g, '_'));
  const seen = new Map(), groups = new Set();
  rows.slice(1).forEach((r, k) => {
    const line = k + 2, raw = (r[c.id] ?? '').trim();
    if (!raw) { report.push({ line, text: r.join(','), reason: 'no id; row skipped' }); return; }
    const id = mid(raw);
    if (seen.has(id)) { report.push({ line, text: raw, reason: `the id is also on line ${seen.get(id)}; row skipped` }); return; }
    seen.set(id, line);
    if (id !== raw) report.push({ line, text: raw, reason: `id written as ${id} (board ids start with a letter or _)` });
    let kind = c.kind >= 0 ? (r[c.kind] || '').trim().toLowerCase() : '';
    if (kind && !SHAPES.includes(kind)) { report.push({ line, text: kind, reason: 'not a shape kind; drawn as a rectangle' }); kind = ''; }
    const data = {};
    head.forEach((h, i) => { if (!used.has(i) && h && (r[i] ?? '').trim() !== '') data[h.replace(/[^\w-]/g, '_')] = r[i].trim(); });
    const inC = c.in >= 0 ? (r[c.in] || '').trim() : '';
    const n = { id, shape: kind || 'rect', label: c.label >= 0 && (r[c.label] || '').trim() ? r[c.label].trim() : raw, parent: inC ? mid(inC) : null, line, data, dataKeys, tags: c.tags >= 0 ? (r[c.tags] || '').split(/[\s;]+/).map((t) => t.replace(/^#/, '')).filter((t) => /^[\w-]+$/.test(t)) : [] };
    if (inC) groups.add(inC);
    nodes.push(n);
    const p = c.parent >= 0 ? (r[c.parent] || '').trim() : '';
    if (p) edges.push({ from: mid(p), to: id, op: '->', label: '', line });
  });
  // containers named in the in column and not rows of their own
  for (const g of groups) if (!seen.has(mid(g))) nodes.unshift({ id: mid(g), shape: 'group', label: g, parent: null, line: 1 });
  for (const e of edges) if (!seen.has(e.from)) report.push({ line: e.line, text: e.from, reason: 'the parent is not a row; drawn as a shape of its own' });
  for (const e of edges) if (!seen.has(e.from) && !nodes.some((n) => n.id === e.from)) nodes.push({ id: e.from, shape: 'rect', label: e.from, parent: null, line: e.line, implicit: true });
  return { direction: 'TB', engine: c.parent >= 0 ? 'tree' : undefined, nodes, edges, report };
}

const csvCell = (v) => { const s = String(v ?? ''); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
/** CSV from a board: id, label, kind, in, tags and one column per data key; a tree of plain arrows gives a parent column */
export function boardToCsv(model) {
  const warnings = [];
  const incoming = new Map(); for (const e of model.edges) (incoming.get(e.to) || incoming.set(e.to, []).get(e.to)).push(e);
  const tree = model.edges.length > 0 && model.edges.every((e) => e.op === '->' && !e.label) && [...incoming.values()].every((l) => l.length === 1);
  if (model.edges.length && !tree) warnings.push('connectors are not carried over (only a tree of plain arrows becomes a parent column)');
  const keys = [...new Set(model.nodes.flatMap((n) => Object.keys(n.data || {})))].filter((k) => !['id', 'label', 'kind', 'in', 'tags', 'parent'].includes(k.toLowerCase()));
  const head = ['id', 'label', 'kind', 'in', ...(tree ? ['parent'] : []), 'tags', ...keys];
  const rows = model.nodes.map((n) => [n.id, n.label, n.shape, n.parent || '', ...(tree ? [incoming.get(n.id)?.[0].from || ''] : []), (n.tags || []).join(' '), ...keys.map((k) => n.data?.[k] ?? '')]);
  if (model.nodes.some((n) => n.x != null && !n.auto)) warnings.push('positions and styles are not carried over');
  if (model.nodes.some((n) => n.body?.length)) warnings.push('member lines are not carried over');
  return { text: [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n', warnings };
}

/* ---------- SQL DDL ---------- */
const unquote = (s) => String(s).trim().replace(/^[`"[]|[`"\]]$/g, '');
const tableName = (s) => unquote(String(s).trim().split('.').pop());
/** split on commas outside parentheses and quotes */
const splitTop = (s) => { const out = []; let d = 0, q = null, cur = ''; for (const ch of s) { if (q) { if (ch === q) q = null; cur += ch; continue; } if (ch === "'" || ch === '"' || ch === '`') q = ch; if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && !d) { out.push(cur); cur = ''; } else cur += ch; } if (cur.trim()) out.push(cur); return out.map((x) => x.trim()); };
const cols = (s) => s.split(',').map(unquote);

/**
 * ER tables from SQL DDL: CREATE TABLE (columns, PRIMARY KEY, FOREIGN KEY … REFERENCES, inline REFERENCES, UNIQUE) and
 * ALTER TABLE … ADD [CONSTRAINT x] FOREIGN KEY. A table is a `table` shape whose member lines are `name: type PK FK`;
 * a foreign key is a connector from the table to the one it references, labelled with its columns.
 */
export function parseSql(text) {
  const report = [], tables = new Map(), edges = [];
  const src = String(text).replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/--[^\n]*/g, '');
  const lineAt = (i) => src.slice(0, i).split('\n').length;
  const fk = (from, fromCols, to, toCols, line) => { edges.push({ from: mid(from), to: mid(to), op: '->', label: `${fromCols.join(', ')} → ${toCols.length ? toCols.join(', ') : 'key'}`, line, fk: { cols: fromCols, refCols: toCols } }); };
  const re = /\bcreate\s+(?:or\s+replace\s+)?(?:temporary\s+|temp\s+)?table\s+(?:if\s+not\s+exists\s+)?([`"[\]\w.]+)\s*\(/gi;
  let m;
  while ((m = re.exec(src))) {
    // the body runs to the parenthesis that closes the one opened
    let d = 1, i = re.lastIndex; for (; i < src.length && d; i++) { if (src[i] === '(') d++; else if (src[i] === ')') d--; }
    const name = tableName(m[1]), line = lineAt(m.index), body = src.slice(re.lastIndex, i - 1);
    const t = { id: mid(name), name, cols: [], pk: new Set(), fks: new Set(), uq: new Set(), line };
    if (tables.has(t.id)) report.push({ line, text: name, reason: 'this table is created twice; the later one is used' });
    tables.set(t.id, t);
    for (const part of splitTop(body)) {
      let mm;
      if ((mm = /^(?:constraint\s+\S+\s+)?primary\s+key\s*\(([^)]*)\)/i.exec(part))) { cols(mm[1]).forEach((c) => t.pk.add(c)); continue; }
      if ((mm = /^(?:constraint\s+\S+\s+)?foreign\s+key\s*\(([^)]*)\)\s*references\s+([`"[\]\w.]+)\s*(?:\(([^)]*)\))?/i.exec(part))) { const fc = cols(mm[1]); fc.forEach((c) => t.fks.add(c)); fk(name, fc, tableName(mm[2]), mm[3] ? cols(mm[3]) : [], line); continue; }
      if ((mm = /^(?:constraint\s+\S+\s+)?unique\s*(?:key\s*)?(?:\w+\s*)?\(([^)]*)\)/i.exec(part))) { const uc = cols(mm[1]); if (uc.length === 1) t.uq.add(uc[0]); continue; }
      if (/^(constraint|check|index|key|exclude)\b/i.test(part)) { report.push({ line, text: part.slice(0, 60), reason: 'a constraint other than a key is not drawn' }); continue; }
      if ((mm = /^([`"[\]\w]+)\s+(.+)$/s.exec(part))) {
        const cname = unquote(mm[1]); let rest = mm[2].replace(/\s+/g, ' ').trim();
        const type = (/^([\w]+(?:\s+(?:varying|precision|without time zone|with time zone))?(?:\s*\([^)]*\))?(?:\[\])?)/i.exec(rest) || [rest.split(' ')[0]])[0].replace(/\s+/g, ' ');
        rest = rest.slice(type.length);
        if (/\bprimary\s+key\b/i.test(rest)) t.pk.add(cname);
        if (/\bunique\b/i.test(rest)) t.uq.add(cname);
        const r = /\breferences\s+([`"[\]\w.]+)\s*(?:\(([^)]*)\))?/i.exec(rest);
        if (r) { t.fks.add(cname); fk(name, [cname], tableName(r[1]), r[2] ? cols(r[2]) : [], line); }
        t.cols.push({ name: cname, type });
        continue;
      }
      report.push({ line, text: part.slice(0, 60), reason: 'not understood' });
    }
  }
  const alter = /\balter\s+table\s+(?:only\s+)?([`"[\]\w.]+)\s+add\s+(?:constraint\s+\S+\s+)?foreign\s+key\s*\(([^)]*)\)\s*references\s+([`"[\]\w.]+)\s*(?:\(([^)]*)\))?/gi;
  while ((m = alter.exec(src))) { const t = tables.get(mid(tableName(m[1]))); const fc = cols(m[2]); if (t) fc.forEach((c) => t.fks.add(c)); fk(tableName(m[1]), fc, tableName(m[3]), m[4] ? cols(m[4]) : [], lineAt(m.index)); }
  const nodes = [...tables.values()].map((t) => ({ id: t.id, shape: 'table', label: t.name, parent: null, line: t.line, body: t.cols.map((c) => `${c.name}: ${c.type}${[t.pk.has(c.name) ? 'PK' : '', t.fks.has(c.name) ? 'FK' : '', t.uq.has(c.name) && !t.pk.has(c.name) ? 'UK' : ''].filter(Boolean).map((f) => ' ' + f).join('')}`) }));
  for (const e of edges) if (!tables.has(e.to)) { report.push({ line: e.line, text: e.to, reason: 'references a table this DDL does not create; drawn as an empty table' }); if (!nodes.some((n) => n.id === e.to)) nodes.push({ id: e.to, shape: 'table', label: e.to, parent: null, line: e.line, body: [], implicit: true }); }
  if (!tables.size) report.push({ line: 1, text: '', reason: 'no CREATE TABLE found' });
  return { direction: 'LR', nodes, edges: edges.map(({ fk: _f, ...e }) => e), report };
}

// reserved words a table or column is often named after: quoted like any other name that is not a plain identifier
const SQL_RESERVED = new Set('all and as asc by case check column constraint create default desc distinct drop else end for foreign from grant group having in index insert into is join key like limit not null offset on or order primary references select table then to union unique update user using values when where with'.split(' '));
const sqlId = (s) => (/^[A-Za-z_][\w]*$/.test(s) && !SQL_RESERVED.has(s.toLowerCase()) ? s : `"${String(s).replace(/"/g, '""')}"`);
/**
 * SQL DDL from a board's tables: each `table` (or `class`) shape a CREATE TABLE from its member lines (`name: type
 * PK`, or `name type PK`); a connector between two tables labelled with a column of the first is a foreign key to
 * the second's primary key. Other connectors are written as comments.
 */
export function boardToSql(model) {
  const warnings = [], out = [];
  const tables = model.nodes.filter((n) => n.shape === 'table');
  const info = new Map();
  for (const t of tables) {
    const colsOf = [];
    for (const raw of t.body || []) {
      const l = raw.trim(); if (!l || l === '--') continue;
      const m = /^([\w"]+)\s*:?\s+([^\s].*?)?\s*((?:\b(?:PK|FK|UK)\b[\s,]*)*)$/i.exec(l);
      if (!m) { warnings.push(`${t.id}: “${l}” is not a column (name: type)`); continue; }
      const flags = (m[3] || '').toUpperCase().split(/[\s,]+/).filter(Boolean);
      colsOf.push({ name: m[1].replace(/"/g, ''), type: (m[2] || 'text').trim() || 'text', pk: flags.includes('PK'), uk: flags.includes('UK') });
    }
    if (!colsOf.length) warnings.push(`${t.id} has no columns; written with an id column`);
    info.set(t.id, { t, cols: colsOf.length ? colsOf : [{ name: 'id', type: 'integer', pk: true }] });
  }
  const fks = new Map();
  for (const e of model.edges) {
    const a = info.get(e.from), b = info.get(e.to);
    if (!a || !b) continue;
    const want = String(e.label || '').split(/\s*(?:→|->)\s*/)[0].split(/\s*,\s*/).filter(Boolean);
    const fc = want.filter((c) => a.cols.some((x) => x.name === c));
    const pk = b.cols.filter((c) => c.pk).map((c) => c.name);
    if (fc.length && pk.length === fc.length) (fks.get(e.from) || fks.set(e.from, []).get(e.from)).push({ cols: fc, to: b.t.label || b.t.id, refCols: pk });
    else (fks.get(e.from) || fks.set(e.from, []).get(e.from)).push({ comment: `-- ${a.t.label || a.t.id} relates to ${b.t.label || b.t.id}${e.label ? ` (${e.label})` : ''}` });
  }
  for (const { t, cols: cs } of info.values()) {
    const pk = cs.filter((c) => c.pk).map((c) => sqlId(c.name));
    const lines = cs.map((c) => `  ${sqlId(c.name)} ${c.type}${c.uk ? ' UNIQUE' : ''}`);
    if (pk.length) lines.push(`  PRIMARY KEY (${pk.join(', ')})`);
    const mine = fks.get(t.id) || [];
    for (const f of mine.filter((x) => x.cols)) lines.push(`  FOREIGN KEY (${f.cols.map(sqlId).join(', ')}) REFERENCES ${sqlId(f.to)} (${f.refCols.map(sqlId).join(', ')})`);
    out.push(`CREATE TABLE ${sqlId(t.label || t.id)} (\n${lines.join(',\n')}\n);`, ...mine.filter((x) => x.comment).map((x) => x.comment));
  }
  if (!tables.length) warnings.push('the board has no table shapes');
  if (model.nodes.some((n) => n.shape !== 'table' && !CONTAINERS.includes(n.shape))) warnings.push('shapes other than tables are not carried over');
  return { text: out.join('\n\n') + (out.length ? '\n' : ''), warnings };
}
