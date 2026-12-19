// Folio — Terraform state (terraform.tfstate, JSON) into a board import: each resource is a shape tagged with its type, each
// dependency a connector from the dependent resource to the one it needs. Same import shape as the other readers
// ({ direction, nodes, edges, report }). HCL (.tf) is not read: the state already holds the resolved references.
import { idMaker, isTfstate } from './board-formats.js';

/** a value the board's data cannot hold ({ } ; line breaks) written with a space instead */
const safe = (v) => String(v).replace(/[{};\r\n]/g, ' ');
/** a dependency names its module without instance keys: `module.net["a"]` is `module.net` there */
const unkeyed = (a) => a.replace(/\[[^\]]*\]/g, '');
const address = (r) => [r.module, r.mode === 'data' ? 'data' : null, r.type, r.name].filter(Boolean).join('.');

export function parseTfstate(source) {
  let j; try { j = JSON.parse(String(source)); } catch { throw new Error('This is not Terraform state: it is not valid JSON.'); }
  if (!isTfstate(j)) throw new Error('This is not Terraform state: there is no resources list.');
  const report = [], makeId = idMaker(), idOf = new Map(), byBare = new Map(), nodes = [], edges = [], seen = new Set();
  for (const r of j.resources) {
    if (!r || typeof r.type !== 'string' || typeof r.name !== 'string') { report.push({ line: 0, text: '', reason: 'a resource without a type and a name is not imported' }); continue; }
    const addr = address(r), id = makeId(addr), count = Array.isArray(r.instances) ? r.instances.length : 0;
    idOf.set(addr, id); (byBare.get(unkeyed(addr)) || byBare.set(unkeyed(addr), []).get(unkeyed(addr))).push(id);
    const data = { type: r.type };
    if (r.mode === 'data') data.mode = 'data';
    if (r.module) data.module = safe(r.module);
    if (typeof r.provider === 'string') data.provider = safe(/\/([^/"'\]]+)["']?\]/.exec(r.provider)?.[1] || r.provider);
    if (count > 1) data.instances = String(count);
    nodes.push({
      id,
      shape: r.mode === 'data' ? 'rounded' : 'rect',
      label: `${r.type}.${r.name}`,
      parent: null,
      tags: [r.type.replace(/[^\w-]+/g, '_')],
      data,
      dataKeys: ['type', 'mode', 'module', 'provider', 'instances'],
      deps: [...new Set((r.instances || []).flatMap((i) => (Array.isArray(i?.dependencies) ? i.dependencies : [])))],
    });
  }
  for (const n of nodes) {
    for (const d of n.deps) {
      const tos = byBare.get(unkeyed(d));
      if (!tos) { report.push({ line: 0, text: d, reason: `a dependency of ${n.label} that is not a resource in this state (a module or output) is not drawn` }); continue; }
      for (const to of tos) {
        const k = `${n.id} ${to}`;
        if (to !== n.id && !seen.has(k)) { seen.add(k); edges.push({ from: n.id, to, op: '->', label: '' }); }
      }
    }
    delete n.deps;
  }
  if (!nodes.length) report.push({ line: 0, text: '', reason: 'no resources were found' });
  return { direction: 'LR', nodes, edges, report };
}
