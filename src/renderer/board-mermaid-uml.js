// Folio — Mermaid class, ER, state and sequence diagrams into board code. Each parser returns what parseMermaid returns
// for a flowchart ({ direction, title, description, nodes, edges, report }), so the board imports, merges and reports
// them the same way. Class members and ER attributes become member lines (body) of class and table shapes; what a
// board cannot draw (cardinalities, crow's feet, notes, sequence fragments) is reported one line each, or kept as text.

const mid = (raw) => { const m = /^[A-Za-z_][\w-]*$/.test(raw) ? raw : 'n_' + String(raw).replace(/[^\w-]/g, '_'); return m === 'end' ? 'end_' : m; };
const unq = (s) => String(s ?? '').trim().replace(/^"([\s\S]*)"$/, '$1').replace(/<br\s*\/?>/gi, ' ').replace(/\\/g, '/');
const lines = (text) => String(text).split(/\r?\n/).map((l, i) => ({ s: l.replace(/%%.*$/, '').trim(), line: i + 1 })).filter((x) => x.s);
const DIRS = { LR: 'LR', RL: 'RL', TB: 'TB', TD: 'TB', BT: 'BT' };

/** which of these diagrams a Mermaid source is, from its first statement (null: none of them) */
export function umlKind(text) {
  const first = lines(text)[0]?.s || '';
  const m = /^(classDiagram(?:-v2)?|erDiagram|stateDiagram(?:-v2)?|sequenceDiagram)\s*;?$/i.exec(first); // alone on its line (not D2's `classDiagram: x`), any case as detection accepts
  return m ? { classdiagram: 'classDiagram', erdiagram: 'erDiagram', statediagram: 'stateDiagram', sequencediagram: 'sequenceDiagram' }[m[1].toLowerCase().replace(/-v2$/, '')] : null;
}

/** parse a class, ER, state or sequence diagram (null when the text is none of them) */
export function parseUml(text) {
  const kind = umlKind(text);
  if (!kind) return null;
  const st = { kind, direction: kind === 'sequenceDiagram' ? 'LR' : 'TB', title: '', description: '', nodes: new Map(), edges: [], report: [] };
  // board ids from source names, collision-free: `a.b` and `n_a_b` both normalise to n_a_b, and must stay two shapes
  const ids = new Map(), used = new Set();
  st.id = (raw) => { if (ids.has(raw)) return ids.get(raw); let id = mid(raw), k = 1; while (used.has(id)) id = `${mid(raw)}_${++k}`; ids.set(raw, id); used.add(id); return id; };
  const all = lines(text).slice(1);
  ({ classDiagram: classes, erDiagram: er, stateDiagram: states, sequenceDiagram: sequence })[kind](all, st);
  return { direction: st.direction, title: st.title, description: st.description, nodes: [...st.nodes.values()], edges: st.edges, report: st.report };
}

// statements every diagram shares: accessibility title and description, direction, styling (reported)
function common(x, st, i, all) {
  let m;
  if ((st.kind === 'sequenceDiagram' && (m = x.s.match(/^title\s+(.*)$/))) || (m = x.s.match(/^accTitle\s*:\s*(.*)$/))) { st.title = m[1].trim(); return i; }
  if ((m = x.s.match(/^accDescr\s*:\s*(.*)$/))) { st.description = m[1].trim(); return i; }
  if (/^accDescr\s*\{/.test(x.s)) { const parts = [x.s.replace(/^accDescr\s*\{/, '')]; while (!parts.at(-1).includes('}') && i + 1 < all.length) parts.push(all[++i].s); st.description = parts.join(' ').replace(/\}.*$/, '').trim(); return i; }
  if ((m = x.s.match(/^direction\s+(LR|RL|TB|TD|BT)\s*$/i))) { st.direction = DIRS[m[1].toUpperCase()]; return i; }
  // a styling keyword followed by an arrow or a colon is a name (a state called `link`), not styling
  if (/^(classDef|cssClass|style|linkStyle|click|callback|link)\s+(?![-<.=|*o}]{2}|:)/.test(x.s) || /^class\s+\S+\s*:::/.test(x.s)) { st.report.push({ line: x.line, text: x.s, reason: `${x.s.split(/\s/)[0]} is styling or interaction; not imported` }); return i; }
  return -1;
}
const node = (st, id, shape, label, line, extra = {}) => {
  const n = st.nodes.get(id);
  if (n) { if (!extra.implicit) { delete n.implicit; if (label != null) n.label = label; if (shape) n.shape = shape; } if (extra.parent && !n.parent) n.parent = extra.parent; return n; }
  const { implicit, ...rest } = extra;
  const fresh = { id, shape: shape || 'rect', label: label ?? id, parent: null, line, ...rest, ...(implicit ? { implicit: true } : {}) };
  st.nodes.set(id, fresh); return fresh;
};

/* ---------- class diagrams ---------- */
// relation token → [board arrow, does the board edge run right to left (b to a)]
const CLASS_REL = {
  '<|--': ['-|>', true], '--|>': ['-|>', false], '<|..': ['..|>', true], '..|>': ['..|>', false],
  '*--': ['*--', false], '--*': ['*--', true], 'o--': ['o--', false], '--o': ['o--', true],
  '-->': ['->', false], '<--': ['->', true], '..>': ['..>', false], '<..': ['..>', true],
  '--': ['--', false], '..': ['..', false], '<-->': ['<->', false],
};
const REL_RE = /^([\w.]+(?:-[\w.]+)*)(?:~[^~]*~)?\s*(?:"([^"]*)"\s*)?(<\|--|--\|>|<\|\.\.|\.\.\|>|\*--|--\*|o--|--o|<-->|-->|<--|\.\.>|<\.\.|--|\.\.)\s*(?:"([^"]*)"\s*)?([\w.]+(?:-[\w.]+)*)(?:~[^~]*~)?\s*(?::\s*(.*))?$/;
function classes(all, st) {
  const members = (n, raw, line) => {
    let s = raw.trim();
    if (/^<<\s*interface\s*>>$/i.test(s)) { n.shape = 'interface'; return; }
    if (/^<<.*>>$/.test(s)) { st.report.push({ line, text: s, reason: 'a stereotype other than <<interface>> is not kept' }); return; }
    s = s.replace(/~([^~]*)~/g, '<$1>').replace(/[$*]$/, '');
    n.body = n.body || [];
    // attributes above methods, as the board draws a class: a separator before the first method
    const sep = n.body.indexOf('--');
    if (s.includes('(')) { if (n.body.length && sep < 0) n.body.push('--'); n.body.push(s); }
    else if (sep >= 0) n.body.splice(sep, 0, s);
    else if (n.body.length) n.body.unshift(s, '--'); // only methods so far: the attribute goes above them
    else n.body.push(s);
  };
  const ns = [];
  const decl = (name, line) => {
    const m = /^([\w.-]+)(?:~([^~]*)~)?(?:\s*\[\s*"?([^"\]]*)"?\s*\])?/.exec(name);
    const id = st.id(m[1]); const label = m[3] || (m[2] ? `${m[1]}<${m[2]}>` : m[1]);
    const n = node(st, id, 'class', label, line, { parent: ns.at(-1) || null });
    if (ns.at(-1) && !n.parent) n.parent = ns.at(-1);
    return n;
  };
  for (let i = 0; i < all.length; i++) {
    const x = all[i]; let m;
    const j = common(x, st, i, all); if (j >= 0) { i = j; continue; }
    if ((m = x.s.match(/^namespace\s+([\w.-]+)\s*\{?$/))) { const g = node(st, st.id(m[1]), 'package', m[1], x.line, { parent: ns.at(-1) || null }); ns.push(g.id); continue; }
    if ((m = x.s.match(/^class\s+(.+?)\s*\{(.*)\}\s*$/))) { const n = decl(m[1], x.line); for (const t of m[2].split(';')) if (t.trim()) members(n, t, x.line); continue; } // class A { +int x }
    if ((m = x.s.match(/^class\s+(.+?)\s*(\{)?$/))) {
      const n = decl(m[1], x.line);
      if (m[2]) { while (i + 1 < all.length && all[i + 1].s !== '}') { i++; members(n, all[i].s, all[i].line); } i++; }
      continue;
    }
    if ((m = x.s.match(/^<<\s*(\w+)\s*>>\s+([\w.-]+)$/))) { const n = decl(m[2], x.line); members(n, `<<${m[1]}>>`, x.line); continue; }
    if ((m = REL_RE.exec(x.s))) {
      const [, a, ca, rel, cb, b, label] = m; const [op, back] = CLASS_REL[rel];
      for (const id of [a, b]) node(st, st.id(id), 'class', id, x.line, { implicit: true, parent: ns.at(-1) || null });
      const text = [ca, (label || '').trim(), cb].filter(Boolean).join(' · ');
      if (ca || cb) st.report.push({ line: x.line, text: x.s, reason: 'cardinalities are kept in the connector label' });
      const [from, to] = back ? [st.id(b), st.id(a)] : [st.id(a), st.id(b)];
      st.edges.push({ from, to, op, label: text, line: x.line });
      continue;
    }
    if ((m = x.s.match(/^([\w.-]+)\s*:\s*(.+)$/))) { members(node(st, st.id(m[1]), 'class', null, x.line), m[2], x.line); continue; }
    if (x.s === '}') { if (ns.length) ns.pop(); continue; }
    if (/^note\b/.test(x.s)) { st.report.push({ line: x.line, text: x.s, reason: 'notes are not imported' }); continue; }
    st.report.push({ line: x.line, text: x.s, reason: 'not understood' });
  }
  // a class only named in a relation stays implicit: merged into a board, it changes no shape that is already there
  for (const n of st.nodes.values()) n.body = n.body || [];
}

/* ---------- entity–relationship diagrams ---------- */
const CARD = { '||': '1', '|o': '0..1', 'o|': '0..1', '}|': '1..n', '|{': '1..n', '}o': '0..n', 'o{': '0..n' };
function er(all, st) {
  let crow = false;
  const ent = (raw, line, implicit) => { const m = /^([\w-]+)(?:\s*\[\s*"?([^"\]]*)"?\s*\])?$/.exec(raw.trim()); return node(st, st.id(m[1]), 'table', m[2] || m[1], line, implicit ? { implicit: true } : {}); };
  for (let i = 0; i < all.length; i++) {
    const x = all[i]; let m;
    const j = common(x, st, i, all); if (j >= 0) { i = j; continue; }
    if ((m = x.s.match(/^([\w-]+(?:\s*\[[^\]]*\])?)\s*\{\s*$/))) {
      const n = ent(m[1], x.line, false); n.body = n.body || [];
      while (i + 1 < all.length && all[i + 1].s !== '}') {
        const a = /^(\S+)\s+(\S+)(?:\s+((?:PK|FK|UK)(?:\s*,\s*(?:PK|FK|UK))*))?(?:\s+"([^"]*)")?/.exec(all[++i].s);
        if (a) n.body.push(`${a[2]}: ${a[1]}${a[3] ? ' ' + a[3].replace(/\s+/g, '') : ''}`);
        else st.report.push({ line: all[i].line, text: all[i].s, reason: 'not understood' });
      }
      i++; continue;
    }
    if ((m = x.s.match(/^(\w+(?:-\w+)*)\s*(\|\||\|o|o\||\}\||\}o)(--|\.\.)(\|\||\|o|o\||\|\{|o\{)\s*(\w+(?:-\w+)*)\s*(?::\s*(.*))?$/))) {
      const [, a, ca, line, cb, b, label] = m;
      ent(a, x.line, true); ent(b, x.line, true);
      st.edges.push({ from: st.id(a), to: st.id(b), op: line === '..' ? '..' : '--', label: `${unq(label || '')} (${CARD[ca]} to ${CARD[cb]})`.trim(), line: x.line });
      if (!crow) { crow = true; st.report.push({ line: x.line, text: `${ca}${line}${cb}`, reason: 'crow’s-foot ends are written in the connector label (e.g. 1 to 0..n)' }); }
      continue;
    }
    if ((m = x.s.match(/^([\w-]+(?:\s*\[[^\]]*\])?)$/))) { ent(m[1], x.line, false); continue; }
    st.report.push({ line: x.line, text: x.s, reason: 'not understood' });
  }
  for (const n of st.nodes.values()) n.body = n.body || [];
}

/* ---------- state diagrams ---------- */
function states(all, st) {
  const scope = [];
  const sid = (raw, line, end) => {
    if (raw === '[*]') {
      const p = scope.at(-1) || null, id = `_${end ? 'final' : 'start'}${p ? '_' + p : ''}`; // [*]: one start and one end per scope
      node(st, id, end ? 'final' : 'initial', '', line, { parent: p }); return id;
    }
    const id = st.id(raw); node(st, id, 'state', raw, line, { implicit: true, parent: scope.at(-1) || null }); return id;
  };
  for (let i = 0; i < all.length; i++) {
    const x = all[i]; let m;
    const j = common(x, st, i, all); if (j >= 0) { i = j; continue; }
    if ((m = x.s.match(/^state\s+"([^"]*)"\s+as\s+([\w-]+)\s*(\{)?$/)) || (m = x.s.match(/^state\s+([\w-]+)()\s*(\{)?$/))) {
      const id = st.id(m[2] || m[1]), label = m[2] ? m[1] : m[1];
      node(st, id, m[3] ? 'group' : 'state', label, x.line, { parent: scope.at(-1) || null });
      if (m[3]) scope.push(id);
      continue;
    }
    if ((m = x.s.match(/^state\s+([\w-]+)\s*<<\s*(fork|join|choice)\s*>>$/))) { node(st, st.id(m[1]), m[2] === 'choice' ? 'diamond' : 'fork', '', x.line, { parent: scope.at(-1) || null }); continue; }
    if (x.s === '}') { scope.pop(); continue; }
    if (x.s === '--' || x.s === '||') { st.report.push({ line: x.line, text: x.s, reason: 'concurrent regions are drawn as one' }); continue; }
    if (/^note\b/.test(x.s)) {
      st.report.push({ line: x.line, text: x.s, reason: 'notes are not imported' });
      if (!/:/.test(x.s)) { while (i + 1 < all.length && all[i + 1].s !== 'end note') i++; i++; } // a note block runs to end note
      continue;
    }
    if ((m = x.s.match(/^(\[\*\]|\w+(?:-\w+)*)\s*-->\s*(\[\*\]|\w+(?:-\w+)*)\s*(?::\s*(.*))?$/))) {
      const a = sid(m[1], x.line, false), b = sid(m[2], x.line, true);
      st.edges.push({ from: a, to: b, op: '->', label: unq(m[3] || ''), line: x.line }); continue;
    }
    if ((m = x.s.match(/^([\w-]+)\s*:\s*(.+)$/))) { node(st, st.id(m[1]), 'state', unq(m[2]), x.line, { parent: scope.at(-1) || null }); continue; }
    if ((m = x.s.match(/^([\w-]+)$/))) { node(st, st.id(m[1]), 'state', null, x.line, { parent: scope.at(-1) || null }); continue; }
    st.report.push({ line: x.line, text: x.s, reason: 'not understood' });
  }
}

/* ---------- sequence diagrams: participants are lifelines, messages connectors in code order ---------- */
const MSG_RE = /^(\w+(?:-\w+)*)\s*(-->>|->>|-->|->|--x|-x|--\)|-\))\s*([+-]?)\s*(\w+(?:-\w+)*)\s*:\s*(.*)$/;
function sequence(all, st) {
  const part = (raw, label, line, implicit) => node(st, st.id(raw), 'lifeline', label ?? raw, line, implicit ? { implicit: true } : {});
  for (let i = 0; i < all.length; i++) {
    const x = all[i]; let m;
    const j = common(x, st, i, all); if (j >= 0) { i = j; continue; }
    if ((m = x.s.match(/^(?:create\s+)?(participant|actor)\s+([\w-]+)(?:\s+as\s+(.+))?$/))) {
      part(m[2], m[3] ? unq(m[3]) : m[2], x.line, false);
      if (m[1] === 'actor') st.report.push({ line: x.line, text: x.s, reason: 'an actor is drawn as a lifeline' });
      continue;
    }
    if ((m = MSG_RE.exec(x.s))) {
      const [, a, arrow, , b, label] = m;
      part(a, null, x.line, true); part(b, null, x.line, true);
      if (/x|\)/.test(arrow)) st.report.push({ line: x.line, text: arrow, reason: 'a cross or async end is drawn as an arrowhead' });
      else if (!arrow.endsWith('>>')) st.report.push({ line: x.line, text: arrow, reason: 'a message without an arrowhead is drawn with one' });
      st.edges.push({ from: st.id(a), to: st.id(b), op: arrow.startsWith('--') ? '-->>' : '->>', label: unq(label), line: x.line });
      continue;
    }
    if ((m = x.s.match(/^(loop|alt|else|opt|par|and|critical|option|break|rect|box)\b/))) { if (m[1] !== 'else' && m[1] !== 'and' && m[1] !== 'option') st.report.push({ line: x.line, text: x.s, reason: `the ${m[1]} block is not drawn; its messages are` }); continue; }
    if (x.s === 'end' || /^(activate|deactivate|autonumber|destroy)\b/.test(x.s)) { if (x.s !== 'end') st.report.push({ line: x.line, text: x.s, reason: `${x.s.split(/\s/)[0]} is not drawn` }); continue; }
    if (/^note\b/i.test(x.s)) { st.report.push({ line: x.line, text: x.s, reason: 'notes are not imported' }); continue; }
    st.report.push({ line: x.line, text: x.s, reason: 'not understood' });
  }
}
