// Folio — sequence diagram structure on a board: fragments (loop, alt, opt, par, break, critical), explicit
// activations and autonumber. They are lines in the board block between the message lines, in Mermaid's words:
//
//   autonumber
//   u ->> api "login"
//   activate api
//   loop "every minute"
//     api ->> db "ping"
//   alt "found"
//     db -->> api "row"
//   else "missing"
//     db -->> api "none"
//   end
//   deactivate api
//
// Pure (no DOM). The model keeps the lines as `directives` [{ w, label, id, start, after, src }] in code order, where
// `after` is the key of the connector the line follows (null: before the first one). Everything else (message numbers,
// frames, bars) is derived from them, so a file with these lines round-trips byte for byte.

export const FRAGMENTS = ['loop', 'alt', 'opt', 'par', 'break', 'critical'];
/** the word that starts another operand of a fragment */
export const BRANCHES = { alt: 'else', par: 'and', critical: 'option' };
const BRANCH_WORDS = Object.values(BRANCHES);
const QUOTED = '(?:\\s+"((?:[^"\\\\]|\\\\.)*)")?';
const TAIL = '\\s*(?:\\/\\/.*)?$';
const OPEN_RE = new RegExp(`^\\s*(${FRAGMENTS.join('|')})${QUOTED}${TAIL}`);
const BRANCH_RE = new RegExp(`^\\s*(${BRANCH_WORDS.join('|')})${QUOTED}${TAIL}`);
const END_RE = new RegExp(`^\\s*end${TAIL}`);
const ACT_RE = new RegExp(`^\\s*(activate|deactivate)\\s+([A-Za-z_][\\w-]*)${TAIL}`);
const AUTO_RE = new RegExp(`^\\s*autonumber(?:\\s+(\\d{1,6}))?${TAIL}`);
const unq = (s) => (s ?? '').replace(/\\(["n\\])/g, (m, c) => (c === 'n' ? '\n' : c));
const qt = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`;

/** one code line → a directive { w, label, id, start }, or null when the line is none */
export function parseSeqLine(raw) {
  let m;
  if ((m = OPEN_RE.exec(raw)) || (m = BRANCH_RE.exec(raw))) return { w: m[1], label: m[2] == null ? null : unq(m[2]), id: null, start: null };
  if (END_RE.test(raw)) return { w: 'end', label: null, id: null, start: null };
  if ((m = ACT_RE.exec(raw))) return { w: m[1], label: null, id: m[2], start: null };
  if ((m = AUTO_RE.exec(raw))) return { w: 'autonumber', label: null, id: null, start: m[1] == null ? null : Number(m[1]) };
  return null;
}
/** a directive as its line */
export function seqText(d) {
  if (d.w === 'activate' || d.w === 'deactivate') return `${d.w} ${d.id}`;
  if (d.w === 'autonumber') return d.start != null ? `autonumber ${d.start}` : 'autonumber';
  return d.label != null && d.label !== '' ? `${d.w} ${qt(d.label)}` : d.w;
}

/** the connectors that are messages: both ends are lifelines, in code order */
export function messagesOf(model) {
  const life = new Set(model.nodes.filter((n) => n.shape === 'lifeline').map((n) => n.id));
  return model.edges.filter((e) => life.has(e.from) && life.has(e.to));
}
/** after which message (0: none yet) each connector key stands */
function slots(model) {
  const msgs = new Set(messagesOf(model)), at = new Map([[null, 0]]);
  let c = 0;
  for (const e of model.edges) { if (msgs.has(e)) c++; at.set(e.key, c); }
  return at;
}

/**
 * The structure the directives describe, in message numbers (1 is the first message in code order):
 * { autonumber: { start, from } | null, fragments: [{ kind, label, from, to, depth, branches: [{ word, label, at }] }],
 *   activations: [{ id, from, to }], problems: [text] }. A fragment holds messages from..to (to = from - 1 when empty);
 * a branch starts at message `at`; an activation is drawn from message `from` to message `to` (null: to the end).
 */
export function structureOf(model) {
  const at = slots(model), total = messagesOf(model).length;
  const out = { autonumber: null, fragments: [], activations: [], problems: [] };
  const stack = [], open = new Map();
  for (const d of model.directives || []) {
    const k = at.has(d.after) ? at.get(d.after) : total;
    if (d.w === 'autonumber') { if (!out.autonumber) out.autonumber = { start: d.start ?? 1, from: k + 1 }; else out.problems.push('a second autonumber is ignored'); }
    else if (FRAGMENTS.includes(d.w)) { const f = { kind: d.w, label: d.label ?? '', from: k + 1, to: null, depth: stack.length, branches: [] }; stack.push(f); out.fragments.push(f); }
    else if (BRANCH_WORDS.includes(d.w)) {
      const top = stack.at(-1);
      if (top && BRANCHES[top.kind] === d.w) top.branches.push({ word: d.w, label: d.label ?? '', at: k + 1 });
      else out.problems.push(top ? `${d.w} does not belong in a ${top.kind}` : `${d.w} is outside a fragment`);
    }
    else if (d.w === 'end') { const f = stack.pop(); if (f) f.to = k; else out.problems.push('end closes nothing'); }
    else if (d.w === 'activate') { const a = { id: d.id, from: Math.max(1, k), to: null }; (open.get(d.id) || open.set(d.id, []).get(d.id)).push(a); out.activations.push(a); }
    else if (d.w === 'deactivate') { const a = open.get(d.id)?.pop(); if (a) a.to = Math.max(a.from, k); else out.problems.push(`deactivate ${d.id} has no activate`); }
  }
  for (const f of stack) { f.to = total; f.unclosed = true; out.problems.push(`${f.kind} is not closed`); }
  return out;
}

/** the directives (without src) a structure stands for, in code order, anchored to the keys of `model`'s messages */
export function directivesFor(st, model) {
  const msgs = messagesOf(model), total = msgs.length;
  const buckets = Array.from({ length: total + 1 }, () => []);
  const put = (j, d) => buckets[Math.min(Math.max(j, 0), total)].push(d);
  if (st.autonumber) put(st.autonumber.from - 1, { w: 'autonumber', label: null, id: null, start: st.autonumber.start === 1 ? null : st.autonumber.start });
  for (const a of [...st.activations].sort((x, y) => x.from - y.from)) {
    put(a.from, { w: 'activate', label: null, id: a.id, start: null });
    if (a.to != null) put(a.to, { w: 'deactivate', label: null, id: a.id, start: null });
  }
  // fragments as a tree (outer first), emitted depth first so every slot reads in code order
  const list = st.fragments.map((f, i) => ({ f, i })).sort((a, b) => a.f.from - b.f.from || b.f.to - a.f.to || a.i - b.i);
  const kids = new Map([[null, []]]); const stack = [];
  for (const x of list) {
    // an empty fragment at a parent's last slot follows it, unless its depth says it was written inside it
    const inside = (t) => x.f.from >= t.f.from && x.f.to <= t.f.to && (x.f.to >= x.f.from || x.f.from - 1 < t.f.to || (x.f.from - 1 === t.f.to && (x.f.depth || 0) > (t.f.depth || 0)));
    while (stack.length && !inside(stack.at(-1))) stack.pop();
    (kids.get(stack.at(-1) || null) || kids.set(stack.at(-1), []).get(stack.at(-1))).push(x); kids.set(x, []); stack.push(x);
  }
  const walk = (x) => {
    put(x.f.from - 1, { w: x.f.kind, label: x.f.label || null, id: null, start: null });
    const bs = [...x.f.branches].sort((a, b) => a.at - b.at);
    for (const c of kids.get(x)) { while (bs.length && bs[0].at <= c.f.from) { const b = bs.shift(); put(b.at - 1, { w: b.word, label: b.label || null, id: null, start: null }); } walk(c); }
    for (const b of bs) put(b.at - 1, { w: b.word, label: b.label || null, id: null, start: null });
    if (!x.f.unclosed) put(x.f.to, { w: 'end', label: null, id: null, start: null }); // a fragment left open stays open
  };
  for (const x of kids.get(null)) walk(x);
  return buckets.flatMap((list2, j) => list2.map((d) => ({ ...d, after: j === 0 ? null : msgs[j - 1].key })));
}

/** the lines a list of directives would be in code order: the same line, or one moved, keeps the old `src` */
export function keepSources(next, old) {
  const pool = (old || []).map((d) => ({ d, used: false }));
  const out = next.map((d) => {
    const hit = pool.find((p) => !p.used && p.d.after === d.after && seqText(p.d) === seqText(d));
    if (hit) { hit.used = true; return { ...d, src: hit.d.src ?? null }; }
    return { ...d, src: undefined };
  });
  // a line of the same kind at the same place with another label is edited in place (its comment stays)
  out.forEach((d, i) => {
    if (d.src !== undefined) return;
    const hit = pool.find((p) => !p.used && p.d.after === d.after && p.d.w === d.w && p.d.id === d.id);
    if (hit) { hit.used = true; out[i] = { ...d, src: hit.d.src ?? null }; } else out[i] = { ...d, src: null };
  });
  // lines that were already there keep the order they had inside one slot (an activate before an end stays so), unless
  // that would change how the fragments nest
  const structural = (d) => FRAGMENTS.includes(d.w) || d.w === 'end' || BRANCH_WORDS.includes(d.w);
  for (let i = 0; i < out.length;) {
    let j = i; while (j < out.length && out[j].after === out[i].after) j++;
    const idx = []; for (let k = i; k < j; k++) if (out[k].src != null) idx.push(k);
    const kept = idx.map((k) => out[k]).sort((x, y) => x.src - y.src);
    const st = idx.map((k) => out[k]).filter(structural);
    if (st.every((d, n) => n === 0 || st[n - 1].src < d.src)) idx.forEach((k, n) => { out[k] = kept[n]; });
    i = j;
  }
  return out;
}
/** directives whose anchor connector is gone move to the nearest earlier connector that is still there */
export function reanchor(directives, before, edges) {
  if (!directives?.length) return directives || [];
  const keys = new Set(edges.map((e) => e.key)), order = before.map((e) => e.key);
  return directives.map((d) => {
    if (d.after == null || keys.has(d.after)) return d;
    let i = order.indexOf(d.after) - 1;
    while (i >= 0 && !keys.has(order[i])) i--;
    return { ...d, after: i >= 0 ? order[i] : null };
  });
}

/* ---------- drawing: frames, operand dividers, numbers, activation bars; positions come from applySequence ---------- */
export const FRAME = { top: 26, branch: 24, bottom: 10, pad: 14, tab: 20 };
