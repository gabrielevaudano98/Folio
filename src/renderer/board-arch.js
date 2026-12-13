// Folio — architecture rules kept in a board's front matter and checked by get_board_issues:
//   board:
//     architecture:
//       ui-not-db: forbid tag:ui -> kind:cylinder
//       api-has-db: require id:api -> tag:store
// A selector is one view-filter term (tag:x, kind:x, in:container, id:x or a bare id). `forbid A -> B`: no connector from a
// shape matching A to one matching B (either direction of arrow ends is read as from -> to; a shape inside a container
// counts as inside it). `require A -> B`: every shape matching A has at least one connector to a shape matching B.
import { parseViewFilter } from './board-views.js';

const RULE = /^(forbid|require)\s+(\S+)\s*->\s*(\S+)$/;
/** the rules of a board's settings: [{ name, kind, from, to }] and the ones Folio cannot read: [{ name, text }] */
export function architectureRules(settings) {
  const raw = settings?.architecture && typeof settings.architecture === 'object' ? settings.architecture : {};
  const rules = [], bad = [];
  for (const [name, text] of Object.entries(raw)) {
    const m = RULE.exec(String(text).trim());
    const f = m && parseViewFilter(m[2]), t = m && parseViewFilter(m[3]);
    if (!m || f.bad.length || t.bad.length || f.exclude.length || t.exclude.length || f.include.length !== 1 || t.include.length !== 1) { bad.push({ name, text: String(text) }); continue; }
    rules.push({ name, kind: m[1], from: f.include[0], to: t.include[0], text: String(text).trim() });
  }
  return { rules, bad };
}

/** issues for [{ code: 'architecture', severity, message, ids }] in the shape boardIssues uses */
export function architectureIssues(settings, model) {
  const { rules, bad } = architectureRules(settings), out = [];
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  const inside = (n, c) => { for (let p = n, k = 0; p && k < 64; p = byId.get(p.parent), k++) if (p.id === c) return true; return false; };
  const hit = (n, [type, v]) => (type === 'tag' ? (n.tags || []).includes(v) : type === 'in' ? inside(n, v) : type === 'kind' ? n.shape === v : n.id === v);
  for (const b of bad) out.push({ code: 'architecture-rule', severity: 'warning', message: `Architecture rule “${b.name}” cannot be read: “${b.text}”. Write it as forbid A -> B or require A -> B, with tag:x, kind:x, in:x or an id`, ids: [] });
  for (const r of rules) {
    if (r.kind === 'forbid') {
      for (const e of model.edges) {
        const a = byId.get(e.from), b = byId.get(e.to);
        if (a && b && hit(a, r.from) && hit(b, r.to)) out.push({ code: 'architecture', severity: 'error', message: `Rule “${r.name}” (${r.text}) is broken: ${e.from} ${e.op} ${e.to}`, ids: [e.from, e.to] });
      }
    } else {
      for (const a of model.nodes) {
        if (!hit(a, r.from)) continue;
        const ok = model.edges.some((e) => (e.from === a.id && byId.get(e.to) && hit(byId.get(e.to), r.to)));
        if (!ok) out.push({ code: 'architecture', severity: 'error', message: `Rule “${r.name}” (${r.text}) is broken: ${a.id} has no connector to ${r.to[0]}:${r.to[1]}`, ids: [a.id] });
      }
    }
  }
  return out;
}
