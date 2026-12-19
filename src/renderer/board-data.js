// Folio — boards from data and back: CSV/TSV (one row per shape, an identity column so a re-import updates and never
// duplicates, a parent column for org charts and trees) and SQL DDL (CREATE TABLE → ER tables and foreign keys, and
// back). Imports return what every importer returns ({ direction, nodes, edges, report }), merged by id like Mermaid.
import { SHAPES } from './board-core.js';
import { NODE_STYLE_KEYS } from './board-doc.js';

const mid = (raw) => { const s = String(raw ?? '').trim(); const m = /^[A-Za-z_][\w-]*$/.test(s) ? s : 'n_' + s.replace(/[^\w-]/g, '_'); return m === 'end' ? 'end_' : m; };

/* ---------- CSV / TSV ---------- */
/** the separator a header line uses: the comma, tab or ; it has most of outside quotes (a comma when none) */
function csvSeparator(src) {
  const n = { ',': 0, '\t': 0, ';': 0 }; let q = false;
  for (const ch of src) { if (ch === '"') q = !q; else if (!q && (ch === '\n' || ch === '\r')) break; else if (!q && ch in n) n[ch]++; }
  return [',', '\t', ';'].reduce((a, b) => (n[b] > n[a] ? b : a));
}
/**
 * RFC 4180 rows: quotes protect separators, line breaks and doubled quotes; the separator is a comma, tab or ;. A
 * quoted cell keeps its text exactly; an unquoted one loses the spaces around it.
 */
export function parseCsvRows(text) {
  const src = String(text).replace(/^﻿/, '');
  const sep = csvSeparator(src);
  const rows = []; let row = [], cell = '', q = false, quoted = false;
  const end = () => { row.push(quoted ? cell : cell.trim()); cell = ''; quoted = false; };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) { if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"' && !quoted && cell.trim() === '') { q = true; quoted = true; cell = ''; }
    else if (ch === sep) end();
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && src[i + 1] === '\n') i++; end(); rows.push(row); row = []; }
    // spaces after a closing quote are not part of the cell
    else if (!(quoted && /\s/.test(ch))) cell += ch;
  }
  if (cell !== '' || quoted || row.length) { end(); rows.push(row); }
  return { rows: rows.filter((r) => r.some((c) => c.trim() !== '')), sep };
}

const COLS = { id: ['id', 'key', 'identifier'], label: ['label', 'name', 'title'], kind: ['kind', 'shape', 'type'], parent: ['parent', 'manager', 'reports to', 'reports_to', 'parent id', 'parent_id'], in: ['in', 'group', 'container', 'lane'], tags: ['tags', 'tag'] };
// header names (as data keys) that would be read back as one of the columns above
const STRUCTURAL = new Set(Object.values(COLS).flat().map((h) => h.replace(/[^\w-]/g, '_')));
// a spreadsheet runs a cell that starts with = + - @ (or a tab or return) as a formula: the export writes a ' before
// it, and the import takes that ' off again
const FORMULA = /^[=+\-@\t\r]/;
/** names made unique (case-insensitively) by a _2, _3 … suffix; each renamed one is passed to `said` */
const uniqueKeys = (keys, said) => {
  const taken = new Set();
  return keys.map((k) => { let w = k, n = 1; while (taken.has(w.toLowerCase())) w = `${k}_${++n}`; taken.add(w.toLowerCase()); if (w !== k) said(k, w); return w; });
};
const unformula = (v) => (/^'[=+\-@\t\r]/.test(v) ? v.slice(1) : v);

/**
 * A board from CSV or TSV: one row per shape. Columns by header (any case): id (else the first column) is the
 * identity, label/name/title, kind/shape/type, parent (a connector parent → row, laid out as a tree), in/group (a
 * container), tags (separated by spaces or ;); every other column is data.
 */
export function parseCsv(text) {
  const report = [], nodes = [], edges = [];
  const rows = parseCsvRows(text).rows.map((r) => r.map(unformula));
  if (rows.length < 2) return { direction: 'TB', nodes, edges, report: [{ line: 1, text: '', reason: 'a header row and at least one row are needed' }] };
  const head = rows[0].map((h) => h.trim());
  const col = (k) => head.findIndex((h) => COLS[k].includes(h.toLowerCase()));
  const c = { id: col('id'), label: col('label'), kind: col('kind'), parent: col('parent'), in: col('in'), tags: col('tags') };
  if (c.id < 0) { c.id = 0; report.push({ line: 1, text: head[0], reason: `no id column; “${head[0]}” is the identity` }); }
  const used = new Set(Object.values(c).filter((i) => i >= 0));
  // data columns: each header made a data key (letters, digits, _ and -, not starting with a digit), at most 50
  // a header named like a style key (fill, color, …) would be read back as style, and one named like a column Folio
  // knows (a second `name`) as that column: both are written data_<name>, and reported
  const dkey = (h) => {
    const k0 = h.replace(/[^\w-]/g, '_'), k = /^[A-Za-z_]/.test(k0) ? k0 : '_' + k0;
    if (!NODE_STYLE_KEYS.has(k) && !STRUCTURAL.has(k.toLowerCase())) return k;
    report.push({ line: 1, text: h, reason: `a data column named like a ${NODE_STYLE_KEYS.has(k) ? 'style key' : 'column Folio reads'}; written as data_${k}` });
    return 'data_' + k;
  };
  let dcols = head.map((h, i) => [i, h]).filter(([i, h]) => !used.has(i) && h);
  if (dcols.length > 50) { report.push({ line: 1, text: dcols.slice(50).map(([, h]) => h).join(', ').slice(0, 80), reason: 'a shape holds at most 50 data keys; these columns are left out' }); dcols = dcols.slice(0, 50); }
  const dataKeys = uniqueKeys(dcols.map(([, h]) => dkey(h)), (k, w) => report.push({ line: 1, text: k, reason: `another column has the same data name; written as ${w}` }));
  // a value a data field cannot hold as written ({ } ; or a line break) is written with ( ) , and spaces, and reported
  const dval = (v, line, k) => {
    if (!/[{};\r\n]/.test(v)) return v;
    const w = v.replace(/\r?\n|\r/g, ' ').replace(/;/g, ',').replace(/\{/g, '(').replace(/\}/g, ')');
    report.push({ line, text: k, reason: `the value has { } ; or a line break; written as “${w.slice(0, 40)}”` });
    return w;
  };
  // labels keep line breaks; a backslash or carriage return cannot be in one, and they are at most 2000 characters
  const dlabel = (v, line) => {
    let w = v.replace(/\r\n?/g, '\n');
    if (w.includes('\\')) { w = w.replace(/\\/g, '/'); report.push({ line, text: v.slice(0, 40), reason: 'a label cannot hold a backslash; written as /' }); }
    if (w.length > 2000) { w = w.slice(0, 2000); report.push({ line, text: v.slice(0, 40), reason: 'a label is at most 2000 characters; cut' }); }
    return w;
  };
  // a column the file does not have leaves what the board has (a merge does not touch it); present but empty clears it
  const absent = [['kind', 'shape'], ['label', 'label'], ['in', 'parent'], ['tags', 'tags']].filter(([k]) => c[k] < 0).map(([, f]) => f);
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
    dcols.forEach(([i], j) => { const v = r[i] ?? ''; if (v.trim() !== '') data[dataKeys[j]] = dval(v, line, dataKeys[j]); });
    const inC = c.in >= 0 ? (r[c.in] || '').trim() : '';
    const lab = c.label >= 0 ? r[c.label] || '' : '';
    const n = {
      id,
      shape: kind || 'rect',
      label: lab.trim() ? dlabel(lab, line) : raw,
      parent: inC ? mid(inC) : null,
      line,
      data,
      dataKeys,
      tags:
        c.tags >= 0
          ? (r[c.tags] || '')
              .split(/[\s;]+/)
              .map((t) => t.replace(/^#/, ''))
              .filter((t) => /^[\w-]+$/.test(t))
          : [],
      ...(absent.length ? { absent } : {}),
    };
    if (inC) groups.add(inC);
    const p = c.parent >= 0 ? (r[c.parent] || '').trim() : '';
    // with a parent column, the row's parent arrow is the one it names (or none): a merge replaces an older one
    if (c.parent >= 0) n.treeParent = p ? mid(p) : null;
    nodes.push(n);
    // soft: a connector the board already has between these two shapes (labelled, styled) is left as it is
    if (p) edges.push({ from: mid(p), to: id, op: '->', label: '', line, soft: true });
  });
  // containers named in the in column and not rows of their own
  for (const g of groups) if (!seen.has(mid(g))) nodes.unshift({ id: mid(g), shape: 'group', label: g, parent: null, line: 1 });
  for (const e of edges) if (!seen.has(e.from)) report.push({ line: e.line, text: e.from, reason: 'the parent is not a row; drawn as a shape of its own' });
  for (const e of edges) if (!seen.has(e.from) && !nodes.some((n) => n.id === e.from)) nodes.push({ id: e.from, shape: 'rect', label: e.from, parent: null, line: e.line, implicit: true });
  return { direction: 'TB', engine: c.parent >= 0 ? 'tree' : undefined, nodes, edges, report };
}

const csvCell = (v) => { let s = String(v ?? ''); if (FORMULA.test(s)) s = "'" + s; return /[",\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
/** CSV from a board: id, label, kind, in, tags and one column per data key; a tree of plain arrows gives a parent column */
export function boardToCsv(model) {
  const warnings = [];
  const incoming = new Map(); for (const e of model.edges) (incoming.get(e.to) || incoming.set(e.to, []).get(e.to)).push(e);
  const oneParent = model.edges.length > 0 && model.edges.every((e) => e.op === '->' && !e.label) && [...incoming.values()].every((l) => l.length === 1);
  // following parents up from any shape must end at a root, or the arrows are a loop and not a tree
  const loop = oneParent && model.nodes.some((n) => { const seen = new Set(); for (let id = n.id; id != null; id = incoming.get(id)?.[0].from) { if (seen.has(id)) return true; seen.add(id); } return false; });
  const tree = oneParent && !loop;
  if (loop) warnings.push('the arrows go round in a loop, so they are not a parent column; connectors are not carried over');
  else if (model.edges.length && !tree) warnings.push('connectors are not carried over (only a tree of plain arrows becomes a parent column)');
  const keys = [...new Set(model.nodes.flatMap((n) => Object.keys(n.data || {})))];
  // a data key named like a column Folio reads (name, type, parent, …) would come back as that column: data_<key>
  const clash = keys.filter((k) => STRUCTURAL.has(k.toLowerCase()));
  if (clash.length) warnings.push(`data ${clash.join(', ')} written as ${clash.map((k) => 'data_' + k).join(', ')} (named like columns Folio reads)`);
  const fixed = ['id', 'label', 'kind', 'in', ...(tree ? ['parent'] : []), 'tags'];
  // two keys that come out as one header (type and data_type) are told apart by a suffix
  const head = uniqueKeys([...fixed, ...keys.map((k) => (STRUCTURAL.has(k.toLowerCase()) ? 'data_' + k : k))], (k, w) => warnings.push(`data ${k} written as ${w} (another column has that name)`));
  const rows = model.nodes.map((n) => [n.id, n.label, n.shape, n.parent || '', ...(tree ? [incoming.get(n.id)?.[0].from || ''] : []), (n.tags || []).join(' '), ...keys.map((k) => n.data?.[k] ?? '')]);
  if (model.nodes.some((n) => n.x != null && !n.auto)) warnings.push('positions and styles are not carried over');
  if (model.nodes.some((n) => n.body?.length)) warnings.push('member lines are not carried over');
  return { text: [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n', warnings };
}

/* ---------- SQL DDL ---------- */
// an SQL name: "quoted" (with "" for a quote), `quoted`, [quoted] or plain; ID allows a schema in front
const QN = '(?:"(?:[^"]|"")*"|`[^`]*`|\\[[^\\]]*\\]|[\\w$]+)';
const ID = `${QN}(?:\\s*\\.\\s*${QN})*`;
const unquote = (s) => { const t = String(s).trim(); return /^".*"$/s.test(t) ? t.slice(1, -1).replace(/""/g, '"') : /^(`.*`|\[.*\])$/s.test(t) ? t.slice(1, -1) : t; };
const tableName = (s) => { const parts = String(s).trim().match(new RegExp(QN, 'g')) || ['']; return unquote(parts[parts.length - 1]); };
// a column name in a member line: quoted when it is not a plain name, so boardToSql reads it back
const memberName = (s) => (/^[\w$]+$/.test(s) ? s : `"${s.replace(/"/g, '""')}"`);
/** split on commas outside parentheses and quotes */
const splitTop = (s) => {
  const out = [];
  let d = 0,
    q = null,
    cur = '';
  for (const ch of s) {
    if (q) {
      if (ch === q) q = null;
      cur += ch;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') q = ch;
    if (ch === '(') d++;
    if (ch === ')') d--;
    if (ch === ',' && !d) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out.map((x) => x.trim());
};
const cols = (s) => splitTop(s).map(unquote);
/** -- and block comments blanked out (line breaks kept, so line numbers hold), never inside 'strings' or "names" */
function stripSqlComments(t) {
  let out = '', q = null;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { out += ch; if (ch === q) q = null; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { q = ch; out += ch; continue; }
    if (ch === '-' && t[i + 1] === '-') { const n = t.indexOf('\n', i); i = (n < 0 ? t.length : n) - 1; continue; }
    if (ch === '/' && t[i + 1] === '*') { const n = t.indexOf('*/', i + 2), e = n < 0 ? t.length : n + 2; out += t.slice(i, e).replace(/[^\n]/g, ' '); i = e - 1; continue; }
    out += ch;
  }
  return out;
}
const FK_RE = new RegExp(`^(?:constraint\\s+${QN}\\s+)?foreign\\s+key\\s*\\(([^)]*)\\)\\s*references\\s+(${ID})\\s*(?:\\(([^)]*)\\))?`, 'i');
const REF_RE = new RegExp(`\\breferences\\s+(${ID})\\s*(?:\\(([^)]*)\\))?`, 'i');
const COL_RE = new RegExp(`^(${QN})\\s+(.+)$`, 's');

/**
 * ER tables from SQL DDL: CREATE TABLE (columns, PRIMARY KEY, FOREIGN KEY … REFERENCES, inline REFERENCES, UNIQUE) and
 * ALTER TABLE … ADD [CONSTRAINT x] FOREIGN KEY. A table is a `table` shape whose member lines are `name: type PK FK`;
 * a foreign key is a connector from the table to the one it references, labelled with its columns.
 */
export function parseSql(text) {
  const report = [], tables = new Map(), edges = [];
  const src = stripSqlComments(String(text));
  const lineAt = (i) => src.slice(0, i).split('\n').length;
  const fk = (from, fromCols, to, toCols, line) => { edges.push({ from: mid(from), to: mid(to), op: '->', label: `${fromCols.join(', ')} → ${toCols.length ? toCols.join(', ') : 'key'}`, line, names: [from, to] }); };
  const re = new RegExp(`\\bcreate\\s+(?:or\\s+replace\\s+)?(?:temporary\\s+|temp\\s+)?table\\s+(?:if\\s+not\\s+exists\\s+)?(${ID})\\s*\\(`, 'gi');
  let m;
  while ((m = re.exec(src))) {
    // the body runs to the parenthesis that closes the one opened ('strings' and "quoted names" do not count)
    let d = 1, i = re.lastIndex, q = null;
    for (; i < src.length && d; i++) { const ch = src[i]; if (q) { if (ch === q) q = null; } else if (ch === "'" || ch === '"' || ch === '`') q = ch; else if (ch === '(') d++; else if (ch === ')') d--; }
    const name = tableName(m[1]), line = lineAt(m.index), body = src.slice(re.lastIndex, i - 1);
    // a board names a table by its name alone: tables of the same name in two schemas become one
    if ((m[1].match(new RegExp(QN, 'g')) || []).length > 1) report.push({ line, text: m[1].trim(), reason: `schema dropped; the table is ${name}` });
    const t = { id: mid(name), name, cols: [], pk: new Set(), fks: new Set(), uq: new Set(), line };
    if (tables.has(t.id)) report.push({ line, text: name, reason: 'this table is created twice; the later one is used' });
    tables.set(t.id, t);
    for (const part of splitTop(body)) {
      let mm;
      if ((mm = /^(?:constraint\s+\S+\s+)?primary\s+key\s*\(([^)]*)\)/i.exec(part))) { cols(mm[1]).forEach((c) => t.pk.add(c)); continue; }
      if ((mm = FK_RE.exec(part))) { const fc = cols(mm[1]); fc.forEach((c) => t.fks.add(c)); fk(name, fc, tableName(mm[2]), mm[3] ? cols(mm[3]) : [], line); continue; }
      if ((mm = /^(?:constraint\s+\S+\s+)?unique\s*(?:key\s*)?(?:\w+\s*)?\(([^)]*)\)/i.exec(part))) {
        const uc = cols(mm[1]);
        if (uc.length === 1) t.uq.add(uc[0]); else report.push({ line, text: part.slice(0, 60), reason: `a UNIQUE key over several columns (${uc.join(', ')}) is not drawn` });
        continue;
      }
      if (/^(constraint|check|index|key|exclude)\b/i.test(part)) { report.push({ line, text: part.slice(0, 60), reason: 'a constraint other than a key is not drawn' }); continue; }
      if ((mm = COL_RE.exec(part))) {
        const cname = unquote(mm[1]); let rest = mm[2].replace(/\s+/g, ' ').trim();
        const type = (/^([\w]+(?:\s+(?:varying|precision|without time zone|with time zone))?(?:\s*\([^)]*\))?(?:\[\])?)/i.exec(rest) || [rest.split(' ')[0]])[0].replace(/\s+/g, ' ');
        rest = rest.slice(type.length);
        if (/\bprimary\s+key\b/i.test(rest)) t.pk.add(cname);
        if (/\bunique\b/i.test(rest)) t.uq.add(cname);
        const r = REF_RE.exec(rest);
        if (r) { t.fks.add(cname); fk(name, [cname], tableName(r[1]), r[2] ? cols(r[2]) : [], line); }
        t.cols.push({ name: cname, type });
        continue;
      }
      report.push({ line, text: part.slice(0, 60), reason: 'not understood' });
    }
  }
  const alter = new RegExp(`\\balter\\s+table\\s+(?:if\\s+exists\\s+)?(?:only\\s+)?(${ID})\\s+add\\s+(?:constraint\\s+${QN}\\s+)?foreign\\s+key\\s*\\(([^)]*)\\)\\s*references\\s+(${ID})\\s*(?:\\(([^)]*)\\))?`, 'gi');
  while ((m = alter.exec(src))) { const t = tables.get(mid(tableName(m[1]))); const fc = cols(m[2]); if (t) fc.forEach((c) => t.fks.add(c)); fk(tableName(m[1]), fc, tableName(m[3]), m[4] ? cols(m[4]) : [], lineAt(m.index)); }
  const nodes = [...tables.values()].map((t) => ({
    id: t.id,
    shape: 'table',
    label: t.name,
    parent: null,
    line: t.line,
    body: t.cols.map(
      (c) =>
        `${memberName(c.name)}: ${c.type}${[t.pk.has(c.name) ? 'PK' : '', t.fks.has(c.name) ? 'FK' : '', t.uq.has(c.name) && !t.pk.has(c.name) ? 'UK' : '']
          .filter(Boolean)
          .map((f) => ' ' + f)
          .join('')}`,
    ),
  }));
  // a table a foreign key names at either end (an ALTER TABLE can name both) that this DDL does not create: empty
  for (const e of edges) {
    [[e.from, e.names[0]], [e.to, e.names[1]]].forEach(([id, label]) => {
      if (tables.has(id) || nodes.some((n) => n.id === id)) return;
      report.push({ line: e.line, text: label, reason: 'a foreign key names a table this DDL does not create; drawn as an empty table' });
      nodes.push({ id, shape: 'table', label, parent: null, line: e.line, body: [], implicit: true });
    });
  }
  if (!tables.size && !edges.length) report.push({ line: 1, text: '', reason: 'no CREATE TABLE found' });
  return { direction: 'LR', nodes, edges: edges.map(({ names: _n, ...e }) => e), report };
}

// reserved words a table or column is often named after: quoted like any other name that is not a plain identifier
const SQL_RESERVED = new Set(
  'all and as asc between by case check column constraint create default desc distinct drop else end for foreign from grant group having in index insert into is join key like limit not null offset on or order primary references select table then to union unique update user using values when where with'.split(
    ' ',
  ),
);
const SAFE_TYPE = /^[A-Za-z_][\w .]*(?:\(\s*\d+(?:\s*,\s*\d+)*\s*\))?(?:\[\])?$/;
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
      const m = /^("(?:[^"]|"")*"|[\w$]+)\s*:?\s+([^\s].*?)?\s*((?:\b(?:PK|FK|UK)\b[\s,]*)*)$/i.exec(l);
      if (!m) { warnings.push(`${t.id}: “${l}” is not a column (name: type)`); continue; }
      const flags = (m[3] || '').toUpperCase().split(/[\s,]+/).filter(Boolean);
      // a type is written as SQL only when it is a plain type (name, words, a size): anything else is text
      let type = (m[2] || 'text').trim() || 'text';
      if (!SAFE_TYPE.test(type)) { warnings.push(`${t.id}: type “${type.slice(0, 40)}” of ${unquote(m[1])} is not a plain SQL type; written as text`); type = 'text'; }
      colsOf.push({ name: unquote(m[1]), type, pk: flags.includes('PK'), uk: flags.includes('UK') });
    }
    if (!colsOf.length) warnings.push(`${t.id} has no columns; written with an id column`);
    info.set(t.id, { t, cols: colsOf.length ? colsOf : [{ name: 'id', type: 'integer', pk: true }] });
  }
  const fks = new Map();
  for (const e of model.edges) {
    const a = info.get(e.from), b = info.get(e.to);
    if (!a || !b) continue;
    // `cols → refcols` names both ends; without columns of the second table (or `→ key`), its primary key
    const [lhs, rhs = ''] = String(e.label || '').split(/\s*(?:→|->)\s*/);
    const list = (s) => s.split(/\s*,\s*/).filter(Boolean);
    const fc = list(lhs).filter((c) => a.cols.some((x) => x.name === c));
    const named = list(rhs).filter((c) => b.cols.some((x) => x.name === c));
    const ref = named.length && named.length === list(rhs).length ? named : b.cols.filter((c) => c.pk).map((c) => c.name);
    if (fc.length && fc.length === list(lhs).length && ref.length === fc.length) (fks.get(e.from) || fks.set(e.from, []).get(e.from)).push({ cols: fc, to: b.t.label || b.t.id, refCols: ref });
    else (fks.get(e.from) || fks.set(e.from, []).get(e.from)).push({ comment: `-- ${a.t.label || a.t.id} relates to ${b.t.label || b.t.id}${e.label ? ` (${e.label})` : ''}`.replace(/[\r\n\u2028\u2029]+/g, ' ') });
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
  if (model.nodes.some((n) => n.shape !== 'table')) warnings.push('shapes other than tables (containers too) are not carried over');
  return { text: out.join('\n\n') + (out.length ? '\n' : ''), warnings };
}

/* ---------- outline (mind map) ---------- */
// one shape per line, the indentation gives the parent: a Markdown list (- * + or 1.), plain indented lines, or a
// Mermaid mindmap (its `mindmap` line, and the (( )) ( ) [ ] {{ }} )) (( wrappers around a label, an id before them)
const OUTLINE_WRAP = /^([A-Za-z_][\w-]*)?(\(\(|\)\)|\{\{|\(|\)|\[)(.+?)(\)\)|\(\(|\}\}|\)|\(|\])$/;
const OUTLINE_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+\S/;
const MM_COMMENT = /^\s*%%/;
const indentOf = (l) => l.match(/^[ \t]*/)[0].replace(/\t/g, '    ').length;
/** an indented Markdown list (two items at least, one of them under another) or a Mermaid mindmap */
export function isOutline(text) {
  const all = String(text || '').split(/\r?\n|\r/).filter((l) => l.trim());
  // %% comments are skipped only in a Mermaid mindmap: in a list, a %% line keeps it from being an outline
  const mm = all.filter((l) => !MM_COMMENT.test(l));
  if (/^\s*mindmap\s*$/i.test(mm[0] || '')) return mm.length > 1;
  const lines = all;
  return lines.length > 1 && lines.every((l) => OUTLINE_ITEM.test(l)) && lines.some((l) => indentOf(l) > indentOf(lines[0]));
}
/** an outline: shapes with their labels (ids from the labels, so a re-import updates them), an arrow from each parent */
export function parseOutline(text) {
  const report = [], nodes = [], edges = [], stack = [], used = new Set();
  // a repeated label gets _2, _3 …: the next number per base is kept, so many repeats never search from the start
  const nextOf = new Map();
  const idOf = (raw) => {
    const base = mid(String(raw).trim().replace(/\s+/g, '_'));
    let n = nextOf.get(base) || 1, id = n === 1 ? base : `${base}_${n}`;
    while (used.has(id)) id = `${base}_${++n}`;
    nextOf.set(base, n + 1); used.add(id); return id;
  };
  const lines = String(text).replace(/^﻿/, '').split(/\r?\n|\r/);
  // Mermaid: %% comment lines (before its `mindmap` line too) are not items
  const first = lines.findIndex((l) => l.trim() && !MM_COMMENT.test(l));
  const skip = first >= 0 && /^\s*mindmap\s*$/i.test(lines[first]) ? first : -1, mermaid = skip >= 0;
  lines.forEach((raw, k) => {
    const line = k + 1;
    if (k <= skip || !raw.trim() || (mermaid && MM_COMMENT.test(raw))) return;
    const indent = indentOf(raw);
    let t = raw.trim().replace(/^(?:[-*+]|\d+[.)])\s+/, '');
    // Mermaid's own syntax (classes, icons, wrappers) is read only in a mindmap: in a list, `f(x)` or `API :::x` is a label
    if (mermaid) {
      t = t.replace(/\s*:::[\w\s-]+$/, '');
      if (/^::icon\(/.test(t)) { report.push({ line, text: t.slice(0, 40), reason: 'icons are not carried over' }); return; }
    }
    const w = mermaid && OUTLINE_WRAP.exec(t); let given = null;
    if (w) { given = w[1] || null; t = w[3].trim(); }
    if (!t) return;
    if (t.includes('\\')) { t = t.replace(/\\/g, '/'); report.push({ line, text: t.slice(0, 40), reason: 'a label cannot hold a backslash; written as /' }); }
    if (t.length > 2000) { t = t.slice(0, 2000); report.push({ line, text: t.slice(0, 40), reason: 'a label is at most 2000 characters; cut' }); }
    while (stack.length && stack.at(-1).indent >= indent) stack.pop();
    const parent = stack.at(-1)?.id ?? null, id = idOf(given || t);
    // the outline names no kinds, containers or tags: a merge leaves those as the board has them
    // a root names no parent arrow, so a merge leaves the arrows into it as they are
    nodes.push({ id, shape: 'rounded', label: t, parent: null, line, tags: [], ...(parent ? { treeParent: parent } : {}), absent: ['shape', 'parent', 'tags'] });
    if (parent) edges.push({ from: parent, to: id, op: '->', label: '', line, soft: true });
    stack.push({ indent, id });
  });
  if (!nodes.length) report.push({ line: 1, text: '', reason: 'no items to import' });
  return { direction: 'LR', engine: 'mindmap', nodes, edges, report };
}
/** a Markdown outline from a board: each shape under its first parent by a plain arrow (->), roots in board order */
export function boardToOutline(model) {
  const warnings = [], ids = model.nodes.map((n) => n.id), has = new Set(ids), parent = new Map(), kids = new Map(ids.map((id) => [id, []]));
  let extra = 0, other = 0;
  for (const e of model.edges) {
    if (!(e.line === 'solid' && !e.start && e.end === 'arrow')) { other++; continue; } // only -> gives the tree
    if (!has.has(e.from) || !has.has(e.to) || e.from === e.to || parent.has(e.to)) { extra++; continue; }
    let a = e.from, cyc = false; while (a != null) { if (a === e.to) { cyc = true; break; } a = parent.get(a); }
    if (cyc) { extra++; continue; }
    parent.set(e.to, e.from); kids.get(e.from).push(e.to);
  }
  const byId = new Map(model.nodes.map((n) => [n.id, n])), out = []; let joined = false;
  const walk = (id, d) => {
    let l = String(byId.get(id).label ?? '').trim();
    if (/\n/.test(l)) { joined = true; l = l.replace(/\s*\n\s*/g, ' '); }
    out.push(`${'  '.repeat(d)}- ${l || id}`);
    for (const k of kids.get(id)) walk(k, d + 1);
  };
  for (const id of ids) if (!parent.has(id)) walk(id, 0);
  if (extra) warnings.push(`${extra} connector${extra > 1 ? 's' : ''} outside the tree ${extra > 1 ? 'are' : 'is'} not carried over`);
  if (other) warnings.push(`${other} connector${other > 1 ? 's' : ''} other than a plain arrow (->) ${other > 1 ? 'are' : 'is'} not carried over`);
  if (model.edges.some((e) => e.label)) warnings.push('connector labels are not carried over');
  if (joined) warnings.push('labels with line breaks are written on one line');
  return { text: out.join('\n') + (out.length ? '\n' : ''), warnings };
}
