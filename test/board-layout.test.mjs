// Board layout (#109): ELK's interactive mode as a spike (what it holds and what it does not), pinned shapes as fixed
// anchors, relative placement, org chart, routing-only, laying out one container, and compound-graph fixtures compared
// across dagre and ELK.
import assert from 'node:assert/strict';
import { loadBoard, writeBoardDoc } from '../src/renderer/board-doc.js';
import { applyOps } from '../src/renderer/board-ops.js';
import { ENGINES, loadEngine } from '../src/renderer/board-layout.js';

const edit = (src, ops) => { const { doc, model } = loadBoard(src); return writeBoardDoc(doc, applyOps(model, ops).model); };
const nodes = (src) => Object.fromEntries(loadBoard(src).model.nodes.map((n) => [n.id, n]));
const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const overlaps = (ns) => ns.flatMap((a, i) => ns.slice(i + 1).filter((b) => hit(a, b)).map((b) => `${a.id}/${b.id}`));
const inside = (n, c) => n.x >= c.x && n.y >= c.y && n.x + n.w <= c.x + c.w && n.y + n.h <= c.y + c.h;
await loadEngine('elk');

// --- spike: what ELK's interactive layering holds. It reads the shapes' places as hints for layer and order, and
// answers in its own coordinates; it never promises to keep them. So Folio keeps pinned shapes itself.
{
  const { default: ELK } = await import('elkjs/lib/elk.bundled.js');
  const elk = new ELK();
  const I = { 'elk.interactiveLayout': 'true', 'elk.layered.layering.strategy': 'INTERACTIVE', 'elk.layered.crossingMinimization.strategy': 'INTERACTIVE' };
  const graph = (opts, pos) => ({ id: 'r', layoutOptions: { 'elk.algorithm': 'layered', 'elk.direction': 'RIGHT', ...opts }, children: ['a', 'b', 'c', 'd'].map((id) => ({ id, width: 100, height: 40, ...(pos[id] || {}) })), edges: [{ id: 'e1', sources: ['a'], targets: ['b'] }, { id: 'e2', sources: ['a'], targets: ['d'] }] });
  const hints = { a: { x: 400, y: 100 }, b: { x: 800, y: 400 }, d: { x: 800, y: 0 } };
  const out = Object.fromEntries((await elk.layout(graph(I, hints))).children.map((c) => [c.id, c]));
  assert.ok(out.d.y < out.b.y, 'interactive ordering keeps the vertical order the hints give (d above b)');
  assert.notEqual(out.a.x, 400, 'ELK does not keep the coordinates it was given');
  const flipped = Object.fromEntries((await elk.layout(graph(I, { ...hints, b: { x: 800, y: 0 }, d: { x: 800, y: 400 } }))).children.map((c) => [c.id, c]));
  assert.ok(flipped.b.y < flipped.d.y, 'and the order follows the hints');
  console.log('  ✓ spike: ELK interactive keeps order and layers from the hints, not the coordinates');
}

// --- pinned shapes are fixed anchors: 10 pinned + 30 auto, laid out with ELK in "auto" scope, move none of the pinned
{
  let code = '```board\n', view = '<!-- board-view\n';
  for (let i = 0; i < 10; i++) { code += `p${i}: rect\n`; view += `p${i} @${i * 150},${(i % 3) * 120}\n`; }
  for (let i = 0; i < 30; i++) code += `a${i}: rect\n`;
  for (let i = 0; i < 29; i++) code += `a${i} -> a${i + 1}\n`;
  for (let i = 0; i < 10; i++) code += `p${i} -> a${i * 3}\n`;
  const src = code + '```\n\n' + view + '-->\n';
  for (const engine of ['elk', 'dagre']) {
    const out = edit(src, [{ op: 'layout', engine, scope: 'auto' }]);
    const N = nodes(out), before = nodes(src);
    for (let i = 0; i < 10; i++) assert.deepEqual([N[`p${i}`].x, N[`p${i}`].y], [before[`p${i}`].x, before[`p${i}`].y], `${engine}: p${i} stays`);
    const all = Object.values(N);
    assert.ok(all.every((n) => n.x != null && !n.auto), `${engine}: everything has a place`);
    assert.deepEqual(overlaps(all), [], `${engine}: nothing overlaps`);
    assert.doesNotMatch(out, /\nlayout /, `${engine}: laying out only the auto shapes records no engine line`);
  }
  // with ELK a new shape connected to a pinned one lands beside it, not to the right of the whole board
  const near = edit('```board\nx: rect\ny: rect\nz: rect\nx -> y\n```\n\n<!-- board-view\nx @40,40\ny @400,40\n-->\n', [{ op: 'add', id: 'w', kind: 'rect' }, { op: 'connect', from: 'x', to: 'w' }, { op: 'layout', engine: 'elk', scope: 'auto' }]);
  const Nn = nodes(near);
  assert.deepEqual([Nn.x.x, Nn.y.x], [40, 400]);
  assert.ok(Nn.w.x <= Nn.y.x, 'the new shape is placed next to what it is connected to: ' + JSON.stringify([Nn.w.x, Nn.w.y]));
  assert.deepEqual(overlaps(Object.values(Nn)), []);
  // adding one shape places only it and rewrites no other view line
  const added = edit(src, [{ op: 'add', id: 'z', kind: 'rect' }]);
  assert.ok(added.endsWith('\n\n' + view + '-->\n'), 'the view section is byte for byte the same');
  console.log('  ✓ pinned shapes are fixed anchors under dagre and ELK; a new shape lands next to its neighbours');
}

// --- pin, unpin, relative placement
{
  const src = '```board\napi: rect\ndb: rect\napi -> db\n```\n';
  const pinned = edit(src, [{ op: 'pin', id: 'db' }]);
  const P = nodes(pinned);
  assert.ok(!P.db.auto && P.db.x != null && P.api.auto, 'only db is pinned');
  assert.match(pinned, /\ndb @\d+,\d+/);
  assert.equal(edit(pinned, [{ op: 'pin', id: 'db' }]), pinned, 'pinning a pinned shape changes nothing');
  const un = edit(pinned, [{ op: 'unpin', id: 'db' }]); assert.ok(nodes(un).db.auto && nodes(un).db.x == null && !/\ndb @/.test(un), 'unpin makes it auto again and drops its line');
  const rel = edit('```board\napi: rect\n```\n\n<!-- board-view\napi @100,100\n-->\n', [{ op: 'add', id: 'cache', kind: 'rect', below: 'api' }, { op: 'add', id: 'q', kind: 'rect', right_of: 'api', gap: 30 }]);
  const R = nodes(rel);
  assert.equal(R.cache.x + R.cache.w / 2, R.api.x + R.api.w / 2, 'below: centred under it');
  assert.equal(R.cache.y, R.api.y + R.api.h + 50, 'below: 50 apart');
  assert.equal(R.q.x, R.api.x + R.api.w + 30, 'right_of with gap 30');
  assert.doesNotMatch(rel.split('<!-- board-view')[0], /below|right_of|@/, 'relative placement writes places, no new syntax');
  const mv = nodes(edit(rel, [{ op: 'move', id: 'q', above: 'api' }]));
  assert.equal(mv.q.y + mv.q.h + 50, mv.api.y, 'move above');
  assert.throws(() => applyOps(loadBoard(src).model, [{ op: 'add', id: 'k', below: 'api', above: 'db' }]), /one of/);
  assert.throws(() => applyOps(loadBoard(src).model, [{ op: 'add', id: 'k', x: 1, y: 2, below: 'api' }]), /not both/);
  assert.throws(() => applyOps(loadBoard(src).model, [{ op: 'add', id: 'k', below: 'api' }]), /pin it first/);
  console.log('  ✓ pin and unpin round-trip; add and move place a shape below, above, left_of or right_of another');
}

// --- org chart and routing-only
{
  const src = '```board\nceo: rect\ncto: rect\ncfo: rect\ne1: rect\ne2: rect\ne3: rect\nceo -> cto\nceo -> cfo\ncto -> e1\ncto -> e2\ncto -> e3\n```\n';
  const out = edit(src, [{ op: 'layout', engine: 'org' }]); assert.match(out, /\nlayout org 1 TB\n/);
  const O = nodes(out);
  assert.ok(O.ceo.y < O.cto.y && O.cto.y === O.cfo.y, 'reports one level under the boss');
  assert.ok(Math.abs((O.ceo.x + O.ceo.w / 2) - ((O.cto.x + O.cfo.x + O.cfo.w) / 2)) <= 70, 'the boss is over its reports');
  assert.ok(O.e1.y < O.e2.y && O.e2.y < O.e3.y && O.e1.x === O.e2.x && O.e1.x > O.cto.x, 'reports with none of their own hang in a column under the boss');
  assert.deepEqual(overlaps(Object.values(O)), []);
  assert.equal(edit(out, []), out, 'round-trips');
  const withVia = '```board\na: rect\nb: rect\na -> b\n```\n\n<!-- board-view\na @40,40\nb @300,40\n#c0 via 100,300 200,300\n-->\n';
  const e = edit('```board\na: rect\nb: rect\na -> b =l\n```\n\n<!-- board-view\na @40,40\nb @300,40\nl via 100,300 200,300\n-->\n', [{ op: 'layout', engine: 'route' }]);
  assert.doesNotMatch(e, /via/, 'routing-only forgets the bend points');
  assert.match(e, /a @40,40/); assert.match(e, /b @300,40/); assert.doesNotMatch(e, /\nlayout /, 'and moves and records nothing else');
  void withVia;
  console.log('  ✓ org chart and routing-only layouts');
}

// --- lay out one container: its children move inside it, nothing else does
{
  const src = '```board\ng: group "G"\nx: rect in g\ny: rect in g\nz: rect in g\nz2: rect\nx -> y\ny -> z\n```\n\n<!-- board-view\ng @100,100 600x400\nx @120,140\ny @120,300\nz @500,140\nz2 @900,900\n-->\n';
  const out = edit(src, [{ op: 'layout', container: 'g', engine: 'dagre', dir: 'LR' }]);
  const N = nodes(out), B = nodes(src);
  assert.deepEqual([N.g.x, N.g.y, N.g.w, N.g.h], [100, 100, 600, 400], 'a container with a size keeps it');
  assert.deepEqual([N.z2.x, N.z2.y], [B.z2.x, B.z2.y], 'a shape outside does not move');
  assert.ok(N.x.x < N.y.x && N.y.x < N.z.x, 'LR order inside it');
  for (const id of ['x', 'y', 'z']) assert.ok(inside(N[id], N.g), id + ' stays inside');
  const tb = nodes(edit(src, [{ op: 'layout', container: 'g', dir: 'TB' }]));
  assert.ok(tb.x.y < tb.y.y && tb.y.y < tb.z.y, 'TB order inside it');
  assert.throws(() => edit(src, [{ op: 'layout', container: 'z2' }]), /not a container/);
  assert.throws(() => edit(src, [{ op: 'layout', container: 'nope' }]), /No shape/);
  console.log('  ✓ a container lays out its own children');
}

// --- compound fixtures across engines
const FIXTURES = {
  nested: '```board\nouter: group "Outer"\ninner: group "Inner" in outer\na: rect in inner\nb: rect in inner\nc: rect in outer\nd: rect\na -> b\nb -> c\nc -> d\n```\n',
  crossing: '```board\nleft: group "Left"\nright: group "Right"\nl1: rect in left\nl2: rect in left\nr1: rect in right\nr2: rect in right\nl1 -> l2\nr1 -> r2\nl2 -> r1\nl1 -> r2\nr2 -> l1\n```\n',
  siblings: '```board\ng1: group "One"\ng2: group "Two"\na: rect in g1\nb: rect in g1\nc: rect in g2\nd: rect in g2\ne: rect\na -> b\nc -> d\ne -> a\ne -> c\nb -> d\n```\n',
};
for (const [name, src] of Object.entries(FIXTURES)) {
  const results = {};
  for (const engine of ['dagre', 'elk']) {
    const N = nodes(edit(src, [{ op: 'layout', engine, dir: 'LR' }])), list = Object.values(N);
    const kids = (id) => list.filter((n) => n.parent === id);
    for (const c of list.filter((n) => n.shape === 'group')) for (const k of kids(c.id)) assert.ok(inside(k, c), `${name}/${engine}: ${k.id} is inside ${c.id}`);
    // siblings under one parent never overlap (a container may hold a deeper one)
    for (const p of [null, ...list.filter((n) => n.shape === 'group').map((n) => n.id)]) assert.deepEqual(overlaps(list.filter((n) => (n.parent || null) === p)), [], `${name}/${engine}: siblings of ${p} apart`);
    assert.ok(list.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y) && !n.auto), `${name}/${engine}: all placed`);
    assert.equal(JSON.stringify(nodes(edit(src, [{ op: 'layout', engine, dir: 'LR' }]))), JSON.stringify(N), `${name}/${engine}: deterministic`);
    results[engine] = N;
  }
  // both engines agree on what a reader sees: the flow reads left to right
  for (const engine of ['dagre', 'elk']) {
    const N = results[engine];
    if (name === 'nested') assert.ok(N.a.x < N.b.x && N.b.x < N.c.x && N.c.x < N.d.x, `nested/${engine}: a b c d run left to right: ` + JSON.stringify(Object.values(N).map((n) => [n.id, n.x])));
  }
  const area = (N) => { const l = Object.values(N); return (Math.max(...l.map((n) => n.x + n.w)) - Math.min(...l.map((n) => n.x))) * (Math.max(...l.map((n) => n.y + n.h)) - Math.min(...l.map((n) => n.y))); };
  const ratio = area(results.elk) / area(results.dagre);
  assert.ok(ratio > 0.25 && ratio < 4, `${name}: the two engines draw boards of a similar size (ELK/dagre area ${ratio.toFixed(2)})`);
  console.log(`  ✓ compound fixture "${name}": dagre and ELK keep children inside, siblings apart, deterministic`);
}
// per-container direction (ELK): the inner container runs top to bottom inside a left-to-right board
{
  const N = nodes(edit(FIXTURES.nested, [{ op: 'layout', engine: 'elk', dir: 'LR', dirs: { inner: 'TB' } }]));
  assert.ok(N.a.y < N.b.y && Math.abs(N.a.x - N.b.x) < 5, 'inside "inner" the flow runs top to bottom: ' + JSON.stringify([N.a, N.b].map((n) => [n.x, n.y])));
  assert.ok(inside(N.a, N.inner) && inside(N.inner, N.outer));
  assert.throws(() => edit(FIXTURES.nested, [{ op: 'layout', engine: 'elk', dirs: { inner: 'UP' } }]), /dirs maps/);
  console.log('  ✓ ELK runs one container in its own direction');
}
{ // #516: the label under a server is inside its group
  const { model } = loadBoard('```board\nbackend: group "Backend"\nw: server "Worker" in backend\nq: queue "Jobs" in backend\nw -> q\n```\n');
  const { model: laid } = applyOps(model, [{ op: 'layout' }]);
  const g = laid.nodes.find((n) => n.id === 'backend'), w = laid.nodes.find((n) => n.id === 'w');
  assert(w.y + w.h + 44 <= g.y + g.h, `group bottom ${g.y + g.h} must clear the label of the server (${w.y + w.h + 44})`);
  console.log('  ✓ a group holds the label drawn under its server shape');
}
{ // #516: a long label wraps to several lines under its shape: the group still holds every line
  const { model } = loadBoard('```board\nbackend: group "Backend"\nw: server "Background worker that drains the orders queue and retries failed jobs" in backend\nq: queue "Jobs" in backend\nw -> q\n```\n');
  const { model: laid } = applyOps(model, [{ op: 'layout' }]);
  const g = laid.nodes.find((n) => n.id === 'backend'), w = laid.nodes.find((n) => n.id === 'w');
  assert(w.y + w.h + 4 + 4 * 17 <= g.y + g.h, `group bottom ${g.y + g.h} must clear the wrapped label (${w.y + w.h + 72})`);
  console.log('  ✓ a group holds a label that wraps to several lines');
}
assert.deepEqual(Object.keys(ENGINES), ['dagre', 'elk', 'tree', 'org', 'radial', 'mindmap', 'circle', 'grid', 'route']);
console.log('board layout tests passed');
