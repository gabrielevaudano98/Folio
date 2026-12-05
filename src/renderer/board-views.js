// Folio — named views over one board's code, and Structurizr DSL export (C4). A view is a filter in the front matter
// (`board:` → `views:` → `name: filter`); it shows the shapes that match, with the containers that hold them and the
// connectors between them, at the main view's places. Structurizr export reads the board as a C4 model: people,
// software systems, containers and components, by tag or by nesting depth.
import { CONTAINERS } from './board-core.js';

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

/** the shapes, containers and connectors a view shows: a copy of the model, the rest left out */
export function viewModel(model, filter) {
  const f = typeof filter === 'string' ? parseViewFilter(filter) : filter;
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  const inside = (n, c) => { for (let p = n, k = 0; p && k < 64; p = byId.get(p.parent), k++) if (p.id === c) return true; return false; };
  const hit = (n, [type, v]) => (type === 'tag' ? (n.tags || []).includes(v) : type === 'in' ? inside(n, v) : type === 'kind' ? n.shape === v : n.id === v);
  const keep = new Set(model.nodes.filter((n) => (!f.include.length || f.include.some((t) => hit(n, t))) && !f.exclude.some((t) => hit(n, t))).map((n) => n.id));
  // the containers that hold a kept shape stay, so it is drawn where it belongs
  for (const id of [...keep]) for (let p = byId.get(byId.get(id).parent), k = 0; p && k < 64; p = byId.get(p.parent), k++) keep.add(p.id);
  return { ...model, nodes: model.nodes.filter((n) => keep.has(n.id)), edges: model.edges.filter((e) => keep.has(e.from) && keep.has(e.to)), drawings: [] };
}

/** the views of a board: [{ name, filter, bad }] from its settings */
export const boardViews = (settings) => Object.entries(settings?.views && typeof settings.views === 'object' ? settings.views : {}).map(([name, filter]) => ({ name, filter: String(filter), bad: parseViewFilter(filter).bad }));

/* ---------- Structurizr DSL (C4) ---------- */
const LEVELS = ['softwareSystem', 'container', 'component'];
const TAG_LEVEL = { person: 'person', system: 'softwareSystem', softwaresystem: 'softwareSystem', container: 'container', component: 'component' };
const q = (s) => `"${String(s ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\s*\n\s*/g, ' ')}"`;
const sid = (id) => String(id).replace(/[^\w-]/g, '_');

/**
 * A Structurizr DSL workspace from a board: { text, warnings }. An element's C4 type comes from a tag (person, system,
 * container, component) or its kind (an actor is a person), otherwise from depth: top level a software system, inside
 * one a container, inside that a component. Member lines are the description, data `technology` the technology, the
 * tag `external` the External tag. Each board view becomes a view: `in:` one system a container view, `in:` one
 * container a component view, anything else a landscape of the shapes it shows.
 */
export function boardToStructurizr(model, { title = '', views = {} } = {}) {
  const warnings = [];
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  const kids = new Map(); for (const n of model.nodes) { const k = n.parent && byId.has(n.parent) ? n.parent : ''; (kids.get(k) || kids.set(k, []).get(k)).push(n); }
  const type = new Map();
  const walk = (n, depth) => {
    const tagged = (n.tags || []).map((t) => TAG_LEVEL[t.toLowerCase()]).find(Boolean);
    let t = tagged || (['actor', 'person'].includes(n.shape) ? 'person' : LEVELS[Math.min(depth, 2)]);
    if (depth > 2 && !tagged) warnings.push(`${n.id} is nested deeper than a component; written as a component`);
    type.set(n.id, t);
    for (const c of kids.get(n.id) || []) walk(c, t === 'person' ? 0 : LEVELS.indexOf(t) + 1);
  };
  for (const n of kids.get('') || []) walk(n, 0);
  const lines = [`workspace ${q(title || 'Board')} {`, '  model {'];
  const el = (n, pad) => {
    const t = type.get(n.id), desc = (n.body || []).filter((l) => l.trim() !== '--').join(' ').trim(), tech = n.data?.technology;
    const args = [q(n.label || n.id), q(desc)]; if (t !== 'person' && t !== 'softwareSystem' && tech) args.push(q(tech));
    const tags = (n.tags || []).filter((x) => !TAG_LEVEL[x.toLowerCase()]).map((x) => (x.toLowerCase() === 'external' ? 'External' : x));
    const inner = (t === 'person' ? [] : (kids.get(n.id) || [])).filter((c) => type.get(c.id) !== 'person');
    for (const c of kids.get(n.id) || []) if (type.get(c.id) === 'person' && t !== 'person') { warnings.push(`${c.id}: a person inside ${n.id} is written at the top level`); }
    const body = [...(tags.length ? [`${pad}  tags ${tags.map(q).join(' ')}`] : []), ...inner.flatMap((c) => el(c, pad + '  '))];
    return body.length ? [`${pad}${sid(n.id)} = ${t} ${args.join(' ').replace(/ ""$/, '')} {`, ...body, `${pad}}`] : [`${pad}${sid(n.id)} = ${t} ${args.join(' ').replace(/ ""$/, '')}`];
  };
  const people = model.nodes.filter((n) => type.get(n.id) === 'person');
  for (const n of [...people, ...(kids.get('') || []).filter((n) => type.get(n.id) !== 'person')]) lines.push(...el(n, '    '));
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
  if (model.nodes.some((n) => n.x != null && !n.auto)) warnings.push('positions and styles are not carried over (Structurizr lays views out itself)');
  if (model.nodes.some((n) => CONTAINERS.includes(n.shape) && !(kids.get(n.id) || []).length)) warnings.push('an empty group is written as an element');
  return { text: lines.join('\n') + '\n', warnings };
}
