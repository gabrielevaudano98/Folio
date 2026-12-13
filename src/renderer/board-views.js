// Folio — named views over one board's code, and Structurizr DSL export (C4). A view is a filter in the front matter
// (`board:` → `views:` → `name: filter`); it shows the shapes that match, with the containers that hold them and the
// connectors between them, at the main view's places. Structurizr export reads the board as a C4 model: people,
// software systems, containers and components, by tag or by nesting depth.
import { CONTAINERS } from './board-core.js';
import { reanchor } from './board-sequence.js';

/**
 * Parse a view filter: terms separated by commas, a shape is in the view when it matches any term and no `-term`.
 * Terms: `tag:x`, `in:container` (everything inside it, at any depth, and the container), `kind:x`, `id:x`, or a
 * bare id. Returns { include: [[type, value]], exclude: [[type, value]], bad: [term] }.
 */
export function parseViewFilter(text) {
  const include = [], exclude = [], bad = [];
  for (const raw of String(text ?? '').split(',')) {
    let t = raw.trim(); if (!t) continue;
    const neg = t.startsWith('-'); if (neg) t = t.slice(1).trim();
    const m = /^(tag|in|kind|id)\s*:\s*([\w.:-]+)$/.exec(t) || (/^[\w.-]+$/.test(t) ? [t, 'id', t] : null);
    if (!m) { bad.push(raw.trim()); continue; }
    (neg ? exclude : include).push([m[1], m[2]]);
  }
  return { include, exclude, bad };
}

/** does a shape match one filter term [type, value] (tag, in, kind, id)? `byId` maps ids to shapes, for `in` */
export function matchTerm(byId, n, [type, v]) {
  if (type === 'tag') return (n.tags || []).includes(v);
  if (type === 'kind') return n.shape === v;
  if (type === 'id') return n.id === v;
  for (let p = n, k = 0; p && k < 64; p = byId.get(p.parent), k++) if (p.id === v) return true;
  return false;
}

/** the shapes, containers and connectors a view shows: a copy of the model, the rest left out */
export function viewModel(model, filter) {
  const f = typeof filter === 'string' ? parseViewFilter(filter) : filter;
  // a filter with a term it cannot read shows nothing, rather than (with no include terms left) the whole board
  if (f.bad?.length) return { ...model, nodes: [], edges: [], drawings: [] };
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  const hit = (n, t) => matchTerm(byId, n, t);
  const keep = new Set(model.nodes.filter((n) => (!f.include.length || f.include.some((t) => hit(n, t))) && !f.exclude.some((t) => hit(n, t))).map((n) => n.id));
  // the containers that hold a kept shape stay, so it is drawn where it belongs
  for (const id of [...keep]) for (let p = byId.get(byId.get(id).parent), k = 0; p && k < 64; p = byId.get(p.parent), k++) keep.add(p.id);
  const edges = model.edges.filter((e) => keep.has(e.from) && keep.has(e.to));
  return { ...model, nodes: model.nodes.filter((n) => keep.has(n.id)), edges, drawings: [], directives: reanchor((model.directives || []).filter((d) => !d.id || keep.has(d.id)), model.edges, edges) };
}

/** the views of a board: [{ name, filter, bad }] from its settings */
export const boardViews = (settings) => Object.entries(settings?.views && typeof settings.views === 'object' ? settings.views : {}).filter(([, f]) => typeof f === 'string').map(([name, filter]) => ({ name, filter: String(filter), bad: parseViewFilter(filter).bad }));

/* ---------- Structurizr DSL (C4) ---------- */
const TAG_LEVEL = { person: 'person', system: 'softwareSystem', softwaresystem: 'softwareSystem', container: 'container', component: 'component' };
const q = (s) => `"${String(s ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\s*\n\s*/g, ' ')}"`;

/**
 * A Structurizr DSL workspace from a board: { text, warnings }. An element's C4 type comes from a tag (person, system,
 * container, component) or its kind (an actor is a person), otherwise from depth: top level a software system, inside
 * one a container, inside that a component. Member lines are the description, data `technology` the technology, the
 * tag `external` the External tag. Each board view becomes a view: `in:` one system a container view, `in:` one
 * container a component view, anything else a landscape of the shapes it shows.
 */
export function boardToStructurizr(model, { title = '', views = {} } = {}) {
  const warnings = [];
  // Structurizr identifiers are [A-Za-z0-9_] and start with a letter or _; distinct board ids stay distinct (a-b, a_b)
  const ids = new Map(), used = new Set();
  const sid = (id) => { if (ids.has(id)) return ids.get(id); let base = String(id).replace(/\W/g, '_'); if (!/^[A-Za-z_]/.test(base)) base = '_' + base; let s = base, k = 1; while (used.has(s)) s = `${base}_${++k}`; ids.set(id, s); used.add(s); return s; };
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  const kids = new Map(); for (const n of model.nodes) { const k = n.parent && byId.has(n.parent) ? n.parent : ''; (kids.get(k) || kids.set(k, []).get(k)).push(n); }
  const type = new Map();
  // the type a shape gets is the one its place allows: a tag asks, the parent decides (Structurizr nests
  // softwareSystem > container > component, and a person holds nothing)
  const parentOf = new Map(), top = [];
  const walk = (n, parentType) => {
    const tagged = (n.tags || []).map((t) => TAG_LEVEL[t.toLowerCase()]).find(Boolean);
    const want = tagged || (['actor', 'person'].includes(n.shape) ? 'person' : null);
    const fits = parentType === 'softwareSystem' ? 'container' : parentType === 'container' ? 'component' : null;
    let t;
    if (!parentType) { t = want === 'person' ? 'person' : 'softwareSystem'; if (want && want !== t) warnings.push(`${n.id} is tagged ${want} but has no ${want === 'container' ? 'software system' : 'container'} around it; written as a software system`); }
    else if (!fits) { t = want === 'person' ? 'person' : 'softwareSystem'; warnings.push(`${n.id} sits inside a ${parentType}, which cannot hold it; written at the top level`); }
    else { t = want === 'person' ? 'person' : fits; if (want && want !== t) warnings.push(`${n.id} is tagged ${want} inside a ${parentType}; written as a ${t}`); }
    if (t === 'person' && parentType) warnings.push(`${n.id}: a person is written at the top level`);
    type.set(n.id, t);
    if (t === 'person' || t === 'softwareSystem' && parentType) top.push(n); else if (parentType) parentOf.set(n.id, n.parent); else top.push(n);
    for (const c of kids.get(n.id) || []) walk(c, t === 'person' ? 'person' : t);
  };
  for (const n of kids.get('') || []) walk(n, null);
  const inner = (n) => (kids.get(n.id) || []).filter((c) => parentOf.get(c.id) === n.id);
  const lines = [`workspace ${q(title || 'Board')} {`, '  model {'];
  const el = (n, pad) => {
    const t = type.get(n.id), desc = (n.body || []).filter((l) => l.trim() !== '--').join(' ').trim(), tech = n.data?.technology;
    const args = [q(n.label || n.id), q(desc)]; if (t !== 'person' && t !== 'softwareSystem' && tech) args.push(q(tech));
    const tags = (n.tags || []).filter((x) => !TAG_LEVEL[x.toLowerCase()]).map((x) => (x.toLowerCase() === 'external' ? 'External' : x));
    const body = [...(tags.length ? [`${pad}  tags ${tags.map(q).join(' ')}`] : []), ...inner(n).flatMap((c) => el(c, pad + '  '))];
    return body.length ? [`${pad}${sid(n.id)} = ${t} ${args.join(' ').replace(/ ""$/, '')} {`, ...body, `${pad}}`] : [`${pad}${sid(n.id)} = ${t} ${args.join(' ').replace(/ ""$/, '')}`];
  };
  for (const n of [...top.filter((n) => type.get(n.id) === 'person'), ...top.filter((n) => type.get(n.id) !== 'person')]) lines.push(...el(n, '    '));
  for (const e of model.edges) {
    if (!type.has(e.from) || !type.has(e.to)) continue;
    const tech = e.data?.technology;
    lines.push(`    ${sid(e.from)} -> ${sid(e.to)}${e.label || tech ? ' ' + q(e.label || '') : ''}${tech ? ' ' + q(tech) : ''}`);
  }
  lines.push('  }', '  views {', '    systemLandscape "All" {', '      include *', '      autoLayout', '    }');
  let k = 0;
  for (const [name, filter] of Object.entries(views && typeof views === 'object' ? views : {})) {
    const f = parseViewFilter(filter), key = q(sid(name) || `view${++k}`);
    const one = f.include.length === 1 && !f.exclude.length && f.include[0][0] === 'in' ? f.include[0][1] : null;
    if (one && type.get(one) === 'softwareSystem') lines.push(`    container ${sid(one)} ${key} {`, '      include *', '      autoLayout', '    }');
    else if (one && type.get(one) === 'container') lines.push(`    component ${sid(one)} ${key} {`, '      include *', '      autoLayout', '    }');
    else {
      const shown = viewModel(model, f).nodes.filter((n) => type.get(n.id) === 'person' || type.get(n.id) === 'softwareSystem').map((n) => sid(n.id));
      if (!shown.length) { warnings.push(`view ${name} shows no person or software system; left out`); continue; }
      lines.push(`    systemLandscape ${key} {`, `      include ${shown.join(' ')}`, '      autoLayout', '    }');
    }
  }
  lines.push('    styles {', '      element "Person" {', '        shape person', '      }', '      element "External" {', '        background #999999', '      }', '    }', '  }', '}');
  if (model.nodes.some((n) => (n.x != null && !n.auto) || Object.keys(n.style || {}).length) || model.edges.some((e) => Object.keys(e.style || {}).length || e.via?.length)) warnings.push('positions and styles are not carried over (Structurizr lays views out itself)');
  if (model.nodes.some((n) => CONTAINERS.includes(n.shape) && !(kids.get(n.id) || []).length)) warnings.push('an empty group is written as an element');
  return { text: lines.join('\n') + '\n', warnings };
}
