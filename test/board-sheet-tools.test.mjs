// Structured MCP tools for boards and sheets (#19): one shape or one cell changes, everything else stays byte for byte.
import assert from 'node:assert/strict';
import * as esbuild from 'esbuild';
const out = 'dist/test/board-sheet-tools.mjs';
await esbuild.build({ entryPoints: ['src/main/mcp-board-sheet.js'], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error', loader: { '.md': 'text' }, banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" } });
const { runBoardSheetTool, BOARD_SHEET_TOOLS } = await import('../' + out);
const files = new Map();
const notes = { read: async (p) => { if (!files.has(p)) throw new Error('missing'); return files.get(p); }, write: async (p, t) => { files.set(p, t); return p; }, root: () => '/nonexistent-folio-root', allFiles: async () => [...files.keys()] };
const wrote = (p, verb) => `${verb} ${p}`;
const run = (name, a) => runBoardSheetTool(notes, name, a, wrote);
let n = 0; const ok = (m) => { n++; console.log('  ✓ ' + m); };
console.log('\nboard and sheet tools');

files.set('b.board.md', '# Arch\n\n```board\n// services\napi: component "Orders API" @400,100\ndb: cylinder "Orders DB" @640,100 {fill: #eee}\n\napi -> db "SQL"\n```\n\nNotes below.\n');
await run('add_shape', { path: 'b.board.md', id: 'cache', shape: 'rect', label: 'Cache', x: 400, y: 300 });
await run('connect', { path: 'b.board.md', from: 'api', to: 'cache', op: '-->', label: 'reads' });
let t = files.get('b.board.md');
assert(t.startsWith('# Arch\n\n```board\n// services\napi: component "Orders API" @400,100\ndb: cylinder "Orders DB" @640,100 {fill: #eee}'), t);
assert(t.includes('cache: rect "Cache" @400,300') && t.includes('api --> cache "reads"') && t.endsWith('```\n\nNotes below.\n'), t);
ok('add_shape and connect add lines; comments, other shapes and the text around the board stay');
const g = await run('get_board', { path: 'b.board.md' });
assert.deepEqual(g.shapes.map((s) => s.id), ['api', 'db', 'cache']); assert.equal(g.connectors.length, 2);
assert.deepEqual([g.legend.shapes.map((s) => s.label), g.legend.connectors.map((c) => c.label)], [['component', 'cylinder', 'rect'], ['SQL', 'reads']], 'get_board carries the derived legend');
await run('update_shape', { path: 'b.board.md', id: 'db', label: 'Orders store', style: { fill: null, stroke: '#333' }, x: 700 });
assert(files.get('b.board.md').includes('db: cylinder "Orders store" @700,100 {stroke: #333}'), files.get('b.board.md'));
ok('update_shape changes label, position and style keys');
await run('add_shape', { path: 'b.board.md', id: 'queue1', shape: 'queue' });
assert((await run('get_board', { path: 'b.board.md' })).shapes.find((s) => s.id === 'queue1').x != null);
ok('a shape added without a position is placed by auto layout');
await assert.rejects(run('connect', { path: 'b.board.md', from: 'api', to: 'nope', op: '->' }), /No shape "nope"/);
await assert.rejects(run('add_shape', { path: 'b.board.md', id: 'api', shape: 'rect' }), /already exists/);
await run('remove_shape', { path: 'b.board.md', id: 'cache' });
t = files.get('b.board.md'); assert(!t.includes('cache'), t); assert(t.includes('api -> db "SQL"'));
await run('disconnect', { path: 'b.board.md', from: 'api', to: 'db' });
assert(!files.get('b.board.md').includes('api -> db'));
ok('remove_shape drops its connectors; disconnect removes one; unknown ids are refused');

files.set('s.sheet.md', '# Budget\n\n## Costs\n\n| Item | Cost |\n| ---- | ---- |\n| Rent | 800  |\n\n## Notes\n\n| A | B |\n| - | - |\n| x | y |\n\nEnd.\n');
await run('set_cells', { path: 's.sheet.md', sheet: 'Costs', cells: { B3: 120, A3: 'Food', B4: '=SUM(B2:B3)', A5: 'x|y' } });
t = files.get('s.sheet.md');
assert(t.includes('| Food') && t.includes('=SUM(B2:B3)') && t.includes('x\\|y'), t);
assert(t.includes('## Notes\n\n| A | B |\n| - | - |\n| x | y |\n\nEnd.\n'), t);
ok('set_cells writes values and formulas, grows the grid, and leaves other sheets byte for byte');
await assert.rejects(run('set_cells', { path: 's.sheet.md', cells: { '7B': 1 } }), /cell address/);
await assert.rejects(run('set_cells', { path: 's.sheet.md', sheet: 'Nope', cells: { A1: 1 } }), /No sheet named/);
await run('add_sheet', { path: 's.sheet.md', name: 'Totals', rows: [['What', 'Sum'], ['All', '=Costs!B4']] });
assert(files.get('s.sheet.md').includes('## Totals') && files.get('s.sheet.md').includes('=Costs!B4'));
await run('add_sheet', { path: 'new.sheet.md', name: 'First' });
assert(files.get('new.sheet.md').includes('## First'));
await assert.rejects(run('add_sheet', { path: 's.sheet.md', name: 'costs' }), /already exists/);
ok('add_sheet appends or creates; duplicate names and bad addresses are refused');
await assert.rejects(run('set_cells', { path: 'x.md', cells: { A1: 1 } }), /\.sheet\.md/);
const readers = ['get_board_reference', 'get_board', 'describe_board', 'find_shapes', 'list_shape_kinds', 'get_board_issues', 'render_board', 'export_board', 'diff_board_versions', 'get_frames', 'get_board_rules', 'check_board_consistency'];
assert.deepEqual(BOARD_SHEET_TOOLS.filter((t) => !t.write).map((t) => t.name).sort(), [...readers].sort());
assert(BOARD_SHEET_TOOLS.filter((t) => t.write).every((t) => t.annotations.readOnlyHint === false));
ok('the tools refuse other file types and every write tool is marked as writing');
// CRLF files keep their endings; a board with unreadable lines is not rewritten
files.set('c.board.md', '# A\r\n\r\n```board\r\napi: rect "A" @0,0\r\ndb: rect "B" @200,0\r\n```\r\n\r\nEnd\r\n');
await run('connect', { path: 'c.board.md', from: 'api', to: 'db' });
assert.equal(files.get('c.board.md'), '# A\r\n\r\n```board\r\napi: rect "A" @0,0\r\ndb: rect "B" @200,0\r\n\r\napi -> db\r\n```\r\n\r\nEnd\r\n');
files.set('c.sheet.md', '## S\r\n\r\n| A | B |\r\n| - | - |\r\n| 1 | 2 |\r\n\r\nEnd\r\n');
await run('set_cells', { path: 'c.sheet.md', cells: { A2: 9 } });
assert(!/[^\r]\n/.test(files.get('c.sheet.md')) && files.get('c.sheet.md').includes('| 9') && files.get('c.sheet.md').endsWith('End\r\n'), JSON.stringify(files.get('c.sheet.md')));
files.set('bad.board.md', '```board\na: rect "A"\nthis is not a line\n```\n');
const kept = await run('add_shape', { path: 'bad.board.md', id: 'b' });
assert.equal(files.get('bad.board.md'), '```board\na: rect "A"\nb: rect\nthis is not a line\n```\n');
assert.match(kept.kept, /1 unreadable line/);
ok('CRLF files keep their line endings; an unreadable line is kept byte for byte and reported');
await assert.rejects(run('set_cells', { path: 's.sheet.md', cells: { A0: 1 } }), /cell address/);
await assert.rejects(run('add_sheet', { path: 's.sheet.md', name: 'a\nb' }), /one line/);
await assert.rejects(run('add_shape', { path: 'b.board.md', id: 'half', x: 5 }), /together/);
await assert.rejects(run('update_shape', { path: 'b.board.md', id: 'api', style: { fill: 'red}' } }), /not allowed/);
ok('bad addresses, multi-line sheet names, a lone x, and style text that would break a line are refused');
await assert.rejects(run('set_cells', { path: 's.sheet.md', cells: { XFD1048576: 1 } }), /cell address/);
await assert.rejects(run('add_shape', { path: 'b.board.md', id: 'bk', label: 'a\\' }), /backslash/);
await assert.rejects(run('add_shape', { path: 'b.board.md', id: 'bd', shape: 'class', body: ['x', ' ]'] }), /body line/);
await assert.rejects(run('add_sheet', { path: 's.sheet.md', name: '   ' }), /needs a name/);
await assert.rejects(run('add_sheet', { path: 's.sheet.md', name: ' Costs ' }), /already exists/);
await assert.rejects(run('add_sheet', { path: 's.sheet.md', name: 'Wide', rows: [new Array(300).fill('x')] }), /limited to/);
await assert.rejects(run('update_shape', { path: 'b.board.md', id: 'api', body: new Array(201).fill('x') }), /200 lines/);
await assert.rejects(run('update_shape', { path: 'b.board.md', id: 'api', label: 'a\rb' }), /carriage return/);
ok('huge addresses, backslash labels and a body line that would close the block are refused');

// apply_board_ops: one batch, all or nothing, guarded by base_revision
files.set('o.board.md', '# Ops\n\n```board\na: rect "A"\nb: rect "B"\n\na -> b\n```\n');
const before = files.get('o.board.md');
await assert.rejects(run('apply_board_ops', { path: 'o.board.md', ops: [{ op: 'add', id: 'c', label: 'C' }, { op: 'connect', from: 'a', to: 'c' }, { op: 'connect', from: 'a', to: 'bb' }] }), /op 3 \(connect\): No shape "bb"; did you mean b\?/);
assert.equal(files.get('o.board.md'), before);
ok('apply_board_ops is all or nothing: a third op that fails writes nothing and names the op and the nearest id');
let res = await run('apply_board_ops', { path: 'o.board.md', ops: [{ op: 'add', id: 'c', kind: 'diamond', label: 'C?' }, { op: 'connect', from: 'b', to: 'c', label: 'then' }] });
assert.deepEqual(res.created, ['c']);
assert.equal(files.get('o.board.md'), '# Ops\n\n```board\na: rect "A"\nb: rect "B"\nc: diamond "C?"\n\na -> b\nb -> c "then"\n```\n');
ok('a batch connects a shape it has just created; new lines go after their kind, nothing else moves; auto shapes get no position');
const rev = res.revision;
const dry = await run('apply_board_ops', { path: 'o.board.md', ops: [{ op: 'update', id: 'a', label: 'Start' }], dry_run: true, base_revision: rev });
assert.equal(dry.dry_run, true); assert.match(dry.diff, /-a: rect "A"\n\+a: rect "Start"/); assert.ok(files.get('o.board.md').includes('a: rect "A"'));
ok('dry_run returns the diff and writes nothing');
files.set('o.board.md', files.get('o.board.md').replace('"B"', '"Bee"')); // someone else edits the file
await assert.rejects(run('apply_board_ops', { path: 'o.board.md', ops: [{ op: 'update', id: 'a', label: 'Start' }], base_revision: rev }), /Conflict: o\.board\.md changed since revision/);
assert.ok(files.get('o.board.md').includes('a: rect "A"'));
const fresh = await run('get_board', { path: 'o.board.md', detail: 'concise' });
res = await run('apply_board_ops', { path: 'o.board.md', ops: [{ op: 'move', id: 'a', x: 40, y: 40 }], base_revision: fresh.revision });
assert.notEqual(res.revision, fresh.revision); assert.deepEqual(res.changes, { moved: ['a'] });
assert.equal(files.get("o.board.md"), "# Ops\n\n```board\na: rect \"A\"\nb: rect \"Bee\"\nc: diamond \"C?\"\n\na -> b\nb -> c \"then\"\n```\n\n<!-- board-view\na @40,40\n-->\n");
ok('a stale base_revision is refused with what changed; a move on a code-only board writes a view section, not the code');
{
  // a file changed between the read and the write is not overwritten
  files.set('cas.board.md', '```board\na: rect "A"\n```\n');
  const read0 = notes.read; let reads = 0;
  notes.read = async (p) => { const t = await read0(p); if (p === 'cas.board.md' && ++reads === 2) files.set(p, t.replace('"A"', '"Theirs"')); return files.get(p); };
  await assert.rejects(run('update_shape', { path: 'cas.board.md', id: 'a', label: 'Mine' }), /changed while this change was being made/);
  notes.read = read0;
  assert.equal(files.get('cas.board.md'), '```board\na: rect "Theirs"\n```\n');
  // two writes at once with the same revision: one lands, the other is refused, no change is lost silently
  const base = (await run('get_board', { path: 'cas.board.md', detail: 'concise' })).revision;
  const both = await Promise.allSettled([
    run('apply_board_ops', { path: 'cas.board.md', base_revision: base, ops: [{ op: 'add', id: 'x', kind: 'rect' }] }),
    run('apply_board_ops', { path: 'cas.board.md', base_revision: base, ops: [{ op: 'add', id: 'y', kind: 'rect' }] })]);
  assert.deepEqual(both.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
  assert.equal(['x:', 'y:'].filter((k) => files.get('cas.board.md').includes(k)).length, 1);
  ok('a file changed while a change is computed, or by a concurrent call on the same revision, is never overwritten');
  // a newer format version is read-only for create_flow too
  files.set('ro.board.md', '---\nboard: { version: 2 }\n---\n```board\na: rect\n```\n');
  await assert.rejects(run('create_flow', { path: 'ro.board.md', replace: true, steps: [{ label: 'Go' }] }), /read-only/);
  assert.equal(files.get('ro.board.md'), '---\nboard: { version: 2 }\n---\n```board\na: rect\n```\n');
  await assert.rejects(run('create_flow', { path: 'k.board.md', steps: [{ label: 'Go', kind: 'decisoin' }] }), /decisoin.*decision/s);
  await assert.rejects(run('create_flow', { path: 'k.board.md', steps: [{ label: 'Go' }], lanes: ['Ops', 'ops '] }), /Two lanes/);
  assert.ok(!files.has('k.board.md'));
  await run('create_flow', { path: 'k.board.md', title: 'Line one\n```\nx: rect', steps: [{ label: 'Go' }] });
  const kt = files.get('k.board.md');
  assert.ok(kt.includes('\n# Line one ``` x: rect\n'), kt); assert.equal(kt.split('```board').length, 2, kt); assert.equal((await run('get_board', { path: 'k.board.md' })).shapes.length, 1);
  ok('create_flow refuses read-only boards, unknown step kinds (naming the nearest) and duplicate lanes; a title stays one line');
  // around/depth, render text with ids, an implicit shape promoted by add_shape
  files.set('g.board.md', '```board\na -> b\nb -> c\nc -> d\nx: rect\n```\n');
  const g1 = await run('get_board', { path: 'g.board.md', around: 'b', depth: 1 });
  assert.deepEqual(g1.shapes.map((s) => s.id).sort(), ['a', 'b', 'c']);
  const g2 = await run('get_board', { path: 'g.board.md', around: 'b', depth: 2 });
  assert.deepEqual(g2.shapes.map((s) => s.id).sort(), ['a', 'b', 'c', 'd']);
  const rt = await run('render_board', { path: 'g.board.md', format: 'text', ids: ['a', 'b'] });
  assert.deepEqual(rt.shapes.map((s) => s.id), ['a', 'b']); assert.deepEqual(rt.connectors, ['a -> b']);
  await run('add_shape', { path: 'g.board.md', id: 'b', shape: 'diamond', label: 'Bee' });
  assert.ok(files.get('g.board.md').includes('b: diamond "Bee"'), files.get('g.board.md'));
  assert.equal((await run('get_board', { path: 'g.board.md' })).shapes.find((s) => s.id === 'b').shape, 'diamond');
  ok('around takes one ring per depth; a text render with ids keeps only their connectors; add_shape on an implicit shape writes its line');
  // #11: waypoints and a reconnected end through update_connector
  files.set('w.board.md', '```board\na: rect\nb: rect\nc: rect\na -> b "go"\n```\n\n<!-- board-view\na @0,0\nb @300,0\nc @300,200\n-->\n');
  await run('update_connector', { path: 'w.board.md', from: 'a', to: 'b', via: [[150, -80]] });
  assert.equal(files.get('w.board.md'), '```board\na: rect\nb: rect\nc: rect\na -> b "go" =e1\n```\n\n<!-- board-view\na @0,0\nb @300,0\nc @300,200\ne1 via 150,-80\n-->\n');
  await run('update_connector', { path: 'w.board.md', id: 'e1', new_to: 'c', via: null });
  assert.equal((await run('get_board', { path: 'w.board.md' })).connectors[0].to, 'c');
  assert.ok(!files.get('w.board.md').includes('via'), files.get('w.board.md'));
  ok('update_connector sets and clears waypoints and reconnects an end');
  // #13: drawings through apply_board_ops, listed by get_board
  await run('apply_board_ops', { path: 'w.board.md', ops: [{ op: 'draw', kind: 'pen', id: 'sk', x: 10, y: 10, src: 'M0,0 l5,5', style: { stroke: '#333' } }] });
  assert.ok(files.get('w.board.md').includes('pen sk @10,10 "M0,0 l5,5" {stroke: #333}\n-->'), files.get('w.board.md'));
  assert.deepEqual((await run('get_board', { path: 'w.board.md' })).drawings.map((d) => d.id), ['sk']);
  await assert.rejects(run('apply_board_ops', { path: 'w.board.md', ops: [{ op: 'draw', kind: 'image', w: 10, h: 10, src: 'https://x.org/a.png' }] }), /inside the folder/);
  const er = await run('apply_board_ops', { path: 'w.board.md', ops: [{ op: 'erase', id: 'sk' }] });
  assert.deepEqual(er.changes, { erased: ['sk'] });
  ok('apply_board_ops draws and erases view-only pen strokes and images; get_board lists them');
}
// a big board: the outline is much smaller than the full read
{
  const lines = ['```board'];
  for (let i = 0; i < 200; i++) lines.push(`n${i}: rect "Step ${i}" #t${i % 5} {owner: team${i % 7}}`);
  for (let i = 1; i < 200; i++) lines.push(`n${i - 1} -> n${i}`);
  lines.push('```', '', '<!-- board-view', ...Array.from({ length: 200 }, (_, i) => `n${i} @${(i % 20) * 200},${Math.floor(i / 20) * 120} 160x60 {fill: #f2f2f2}`), '-->', '');
  files.set('big.board.md', lines.join('\n'));
  const full = JSON.stringify(await run('get_board', { path: 'big.board.md' })), outline = await run('describe_board', { path: 'big.board.md' });
  assert.ok(full.length >= 5 * outline.length, `${full.length} vs ${outline.length}`);
  assert.match(outline, /^200 shapes, 199 connectors/);
  ok(`describe_board is ${Math.round(full.length / outline.length)}x smaller than get_board on 200 shapes`);
}
// issues: exactly the overlaps seeded
files.set('ov.board.md', '```board\na: rect "A"\nb: rect "B"\nc: rect "C"\nd: rect "D"\ne: rect "E"\nf: rect "F"\n\na -> b "x"\nc -> d "x"\ne -> f "x"\n```\n\n<!-- board-view\na @0,0 100x60\nb @50,20 100x60\nc @400,0 100x60\nd @420,30 100x60\ne @800,0 100x60\nf @810,10 100x60\n-->\n');
const iss = await run('get_board_issues', { path: 'ov.board.md' });
assert.deepEqual(iss.issues.filter((i) => i.code === 'overlap').map((i) => i.ids), [['a', 'b'], ['c', 'd'], ['e', 'f']]);
ok('get_board_issues reports exactly the three overlaps seeded');
// create_flow: 12 steps over 3 lanes, laid out without overlaps
{
  const steps = Array.from({ length: 12 }, (_, i) => ({ id: `s${i}`, label: `Step ${i}`, kind: i === 0 ? 'start' : i === 11 ? 'end' : i === 5 ? 'decision' : 'process', lane: ['Sales', 'Ops', 'Finance'][i % 3] }));
  const transitions = steps.slice(1).map((s, i) => ({ from: `s${i}`, to: s.id })).concat([{ from: 's5', to: 's2', label: 'no' }]);
  await run('create_flow', { path: 'flow.board.md', title: 'Order flow', steps, lanes: ['Sales', 'Ops', 'Finance'], transitions });
  const fi = await run('get_board_issues', { path: 'flow.board.md' });
  assert.deepEqual(fi.issues.filter((i) => ['overlap', 'outside-container', 'syntax'].includes(i.code)), []);
  const fb = await run('get_board', { path: 'flow.board.md' });
  assert.equal(fb.shapes.filter((s) => s.shape === 'swimlane').length, 3); const laneId = Object.fromEntries(fb.shapes.filter((s) => s.shape === 'swimlane').map((s) => [s.label, s.id]));
  for (const s of steps) assert.equal(fb.shapes.find((x) => x.id === s.id).in, laneId[s.lane], `${s.id} is in lane ${s.lane}`);
  ok('create_flow lays out 12 steps in 3 swimlanes with no overlaps and every step inside its lane');
}
{
  // align, distribute, tidy, layout; frames
  files.set('al.board.md', '# Al\n\n```board\na: rect "A"\nb: rect "B"\nc: rect "C"\nl: rect "Locked" {locked: true}\nz: rect "Unplaced"\n```\n\n<!-- board-view\na @40,40 120x60\nb @300,77 120x60\nc @700,123 120x60\nl @40,400 120x60 locked\n-->\n');
  const shapes = async () => Object.fromEntries((await run('get_board', { path: 'al.board.md' })).shapes.map((s) => [s.id, s]));
  await run('align_shapes', { path: 'al.board.md', ids: ['a', 'b', 'c'], to: 'top' });
  let s = await shapes(); assert.deepEqual([s.a.y, s.b.y, s.c.y], [40, 40, 40]);
  await run('distribute_shapes', { path: 'al.board.md', ids: ['c', 'a', 'b'] });
  s = await shapes(); assert.deepEqual([s.a.x, s.b.x, s.c.x], [40, 370, 700], 'even gaps inside the span');
  await run('distribute_shapes', { path: 'al.board.md', ids: ['a', 'b', 'c'], axis: 'horizontal', gap: 25 });
  s = await shapes(); assert.deepEqual([s.a.x, s.b.x, s.c.x], [40, 185, 330], 'the gap kept exactly');
  await assert.rejects(run('apply_board_ops', { path: 'al.board.md', ops: [{ op: 'distribute', ids: ['a', 'b'], gap: -5 }] }), /0 or more/);
  await run('apply_board_ops', { path: 'al.board.md', ops: [{ op: 'resize', id: 'b', w: 130 }, { op: 'align', ids: ['a', 'b'], to: 'center' }] });
  s = await shapes(); assert.equal(s.a.x + s.a.w / 2, s.b.x + s.b.w / 2, 'one shared centre');
  await run('apply_board_ops', { path: 'al.board.md', ops: [{ op: 'resize', id: 'b', w: 120 }, { op: 'move', id: 'a', x: 40, y: 40 }, { op: 'move', id: 'b', x: 180, y: 40 }] });
  await assert.rejects(run('align_shapes', { path: 'al.board.md', ids: ['a', 'l'], to: 'left' }), /locked/i);
  await assert.rejects(run('align_shapes', { path: 'al.board.md', ids: ['a', 'z'], to: 'left' }), /no position yet/);
  await run('apply_board_ops', { path: 'al.board.md', ops: [{ op: 'move', id: 'b', x: 183, y: 47 }, { op: 'move', id: 'c', x: 324, y: 35 }] });
  await run('tidy_board', { path: 'al.board.md' });
  s = await shapes(); assert.deepEqual([s.b.x, s.b.y, s.c.x, s.c.y], [180, 40, 320, 40], 'snapped to the grid, nearly-aligned rows lined up');
  assert.equal(s.l.y, 400, 'a locked shape stays');
  await run('set_frames', { path: 'al.board.md', frames: [{ id: 'f1', label: 'Step 1', ids: ['a', 'b'] }, { id: 'f2', ids: ['c'] }] });
  const fr = (await run('get_frames', { path: 'al.board.md' })).frames;
  assert.deepEqual(fr.map((f) => [f.id, f.label, f.ids]), [['f1', 'Step 1', ['a', 'b']], ['f2', 'f2', ['c']]]);
  s = await shapes(); assert.deepEqual([s.a.x, s.a.y, s.b.x, s.b.y, s.c.x, s.c.y], [40, 40, 180, 40, 320, 40], 'shapes keep their places');
  await assert.rejects(run('set_frames', { path: 'al.board.md', frames: [{ id: 'f1', ids: ['a'] }, { id: 'f1', ids: ['b'] }] }), /listed twice/);
  await assert.rejects(run('set_frames', { path: 'al.board.md', frames: [{ id: 'f1', ids: ['f2'] }, { id: 'f2', ids: ['c'] }] }), /separate set_frames call/);
  await run('apply_board_ops', { path: 'al.board.md', ops: [{ op: 'move', id: 'z', x: 6000, y: 40 }] });
  await assert.rejects(run('set_frames', { path: 'al.board.md', frames: [{ id: 'f3', ids: ['a', 'z'] }] }), /too far apart/);
  await run('set_frames', { path: 'al.board.md', frames: [{ id: 'f2', ids: ['c', 'b'] }] });
  const f2 = (await run('get_frames', { path: 'al.board.md' })).frames.find((f) => f.id === 'f2').box; assert.ok(f2[0] <= 160 && f2[0] + f2[2] >= 440, `an existing frame grows to hold a new member: ${f2}`);
  const f1 = fr[0].box; assert.ok(f1[0] <= 40 && f1[1] <= 40 && f1[0] + f1[2] >= 300 && f1[1] + f1[3] >= 100, `the new frame holds its shapes: ${f1}`);
  await assert.rejects(run('set_frames', { path: 'al.board.md', frames: [{ id: 'f1', ids: ['a'] }, { id: 'f2', ids: ['a'] }] }), /named in frames f1 and f2/);
  // a nested frame that grows makes the frame around it grow too
  files.set('nest.board.md', '# N\n\n```board\nouter: frame "Outer"\ninner: frame "Inner" in outer\na: rect "A"\n```\n\n<!-- board-view\nouter @0,0 400x300\ninner @50,50 200x150\na @1000,100 120x60\n-->\n');
  await run('set_frames', { path: 'nest.board.md', frames: [{ id: 'inner', ids: ['a'] }] });
  const nf = Object.fromEntries((await run('get_frames', { path: 'nest.board.md' })).frames.map((f) => [f.id, f.box]));
  assert.ok(nf.inner[0] + nf.inner[2] >= 1140 && nf.outer[0] <= nf.inner[0] && nf.outer[1] <= nf.inner[1] && nf.outer[0] + nf.outer[2] >= nf.inner[0] + nf.inner[2] + 20 && nf.outer[1] + nf.outer[3] >= nf.inner[1] + nf.inner[3], JSON.stringify(nf));
  // an unplaced container in between does not stop the frames above it from growing
  files.set('nest2.board.md', '# N\n\n```board\ntop: frame "Top"\nmid: group "Mid" in top\ninner: frame "Inner" in mid\na: rect "A"\n```\n\n<!-- board-view\ntop @0,0 400x300\ninner @50,50 200x150\na @1000,100 120x60\n-->\n');
  await run('set_frames', { path: 'nest2.board.md', frames: [{ id: 'inner', ids: ['a'] }] });
  const top = (await run('get_board', { path: 'nest2.board.md' })).shapes.find((x) => x.id === 'top');
  assert.ok(top.x + top.w >= 1180, `the top frame grew past the unplaced group: ${JSON.stringify(top)}`);
  // check_board_consistency: links from labels and prose to what is not there
  files.set('Spec.md', '# Spec\n\n## Retries\n'); files.set('links.board.md', '# L\n\n[[Spec#Retries]] [[Spec#Nope]]\n\n```board\na: rect "See [[Gone]]"\nb: rect "B"\na -> b "per [[Spec#Code]]"\n```\n'); files.set('Spec.md', '# Spec\n\n## Retries\n\n```\n# Code\n```\n');
  const cc = await run('check_board_consistency', { path: 'links.board.md' });
  assert.deepEqual(cc.issues.map((x) => x.code).sort(), ['broken-link', 'missing-heading', 'missing-heading'], 'a connector label is checked, and a # line in fenced code is no heading: ' + JSON.stringify(cc));
  await run('layout_board', { path: 'al.board.md', engine: 'grid' });
  s = await shapes(); assert.ok(Object.values(s).every((x) => !x.auto && x.x != null && x.y != null), 'everything placed and pinned'); assert.deepEqual([s.l.x, s.l.y], [40, 400], 'a locked shape stays');
  // ELK is loaded by the tool itself on first use, and recorded with its version
  await run('layout_board', { path: 'al.board.md', engine: 'elk', dir: 'TB' });
  s = await shapes(); assert.ok(Object.values(s).every((x) => !x.auto && x.x != null && x.y != null), 'ELK placed everything'); assert.deepEqual([s.l.x, s.l.y], [40, 400], 'a locked shape stays under ELK');
  assert.match(files.get('al.board.md'), /\nlayout elk 0\.12\.2 TB\n/);
  ok('align_shapes, distribute_shapes, tidy_board and layout_board (ELK too) place shapes; set_frames and get_frames group them into frames');
  // layout_board: preview writes nothing and lists the moves; pin and unpin alone; container scope; engines org and route
  files.set('lp.board.md', '# L\n\n```board\ng: group "G"\nx: rect in g\ny: rect in g\nz: rect\nx -> y\nz -> x\n```\n\n<!-- board-view\ng @100,100 500x300\nx @120,140\ny @120,300\nz @700,100\n-->\n');
  const lpBefore = files.get('lp.board.md');
  const pv = await run('layout_board', { path: 'lp.board.md', engine: 'tree', dir: 'TB', preview: true });
  assert.equal(pv.dry_run, true); assert.ok(pv.moves.length && pv.moves.every((m) => m.id && m.to), JSON.stringify(pv.moves)); assert.equal(files.get('lp.board.md'), lpBefore, 'a preview writes nothing');
  await run('layout_board', { path: 'lp.board.md', container: 'g', dir: 'LR' });
  const lp = Object.fromEntries((await run('get_board', { path: 'lp.board.md' })).shapes.map((x) => [x.id, x]));
  assert.ok(lp.x.x < lp.y.x && lp.z.x === 700 && lp.g.w === 500, 'only the container is laid out: ' + JSON.stringify(lp));
  files.set('lq.board.md', '# L\n\n```board\na: rect\nb: rect\na -> b\n```\n');
  await run('layout_board', { path: 'lq.board.md', pin: ['b'] });
  assert.match(files.get('lq.board.md'), /\nb @\d+,\d+/); assert.doesNotMatch(files.get('lq.board.md'), /\na @/); assert.doesNotMatch(files.get('lq.board.md'), /\nlayout /, 'pin alone lays nothing out');
  await assert.rejects(run('layout_board', { path: 'lq.board.md', pin: [] }), /at least one id/);
  await assert.rejects(run('layout_board', { path: 'lq.board.md', container: '' }), /container is the id/);
  await run('layout_board', { path: 'lq.board.md', unpin: ['b'] }); assert.doesNotMatch(files.get('lq.board.md'), /\nb @/);
  await run('apply_board_ops', { path: 'lq.board.md', ops: [{ op: 'pin', id: 'a' }, { op: 'add', id: 'c', kind: 'rect', below: 'a' }] });
  assert.match(files.get('lq.board.md'), /\nc @\d+,\d+/);
  files.set('lr.board.md', '# L\n\n```board\na: rect\nb: rect\na -> b =l\n```\n\n<!-- board-view\na @40,40\nb @300,40\nl via 100,300 200,300\n-->\n');
  await run('layout_board', { path: 'lr.board.md', engine: 'route' });
  assert.doesNotMatch(files.get('lr.board.md'), /via/); assert.match(files.get('lr.board.md'), /a @40,40/); assert.match(files.get('lr.board.md'), /b @300,40/);
  await run('layout_board', { path: 'lq.board.md', engine: 'org' }); assert.match(files.get('lq.board.md'), /\nlayout org 1 TB\n/);
  ok('layout_board previews, lays out one container, pins and unpins, and runs the org chart');
}
// Mermaid in and out through MCP
const imp = await run('import_diagram', { path: 'm.board.md', source: 'flowchart LR\n  a[Ask] --> b{Ok?}\n  b -->|yes| c[Ship]\n  click a "https://x"\n', mode: 'new' });
assert.ok(imp.report.some((r) => /^click/.test(r.text) && /not imported/.test(r.reason)), JSON.stringify(imp.report));
assert.equal((await run('get_board', { path: 'm.board.md' })).shapes.length, 3);
const mer = (await run('export_board', { path: 'm.board.md', format: 'mermaid' })).text;
for (const part of ['  a["Ask"]\n', '  b{"Ok?"}\n', '  c["Ship"]\n', '  a --> b\n', '  b -->|"yes"| c\n']) assert.ok(mer.includes(part), `${part} in ${mer}`);
ok('import_diagram turns a Mermaid flowchart into a board; export_board gives Mermaid back');
{
  // named views: render and export one; Structurizr DSL
  files.set('c4.board.md', '---\nboard:\n  version: 1\n  views:\n    shop: in:shop\n    people: tag:person, -id:web\n---\n\n# Shop\n\n```board\nuser: actor "Customer" #person\nshop: group "Shop"\nweb: rect "Web app" in shop\ndb: cylinder "Database" in shop {technology: Postgres}\npay: rect "Payments" #external\nuser -> web "browses"\nweb -> db "reads"\nweb -> pay "charges"\n```\n');
  const svg = await run('render_board', { path: 'c4.board.md', view: 'shop' });
  assert.ok(/Web app/.test(svg) && /Database/.test(svg) && !/Payments/.test(svg) && !/Customer/.test(svg), 'a view draws its shapes only');
  await assert.rejects(run('render_board', { path: 'c4.board.md', view: 'nope' }), /its views: shop, people/);
  const dsl = (await run('export_board', { path: 'c4.board.md', format: 'structurizr' })).text;
  for (const part of ['user = person "Customer"', 'shop = softwareSystem "Shop"', 'db = container "Database" "" "Postgres"', 'tags "External"', 'web -> db "reads"', 'container shop "shop"']) assert.ok(dsl.includes(part), `${part} in\n${dsl}`);
  const ex = await run('export_board', { path: 'c4.board.md', format: 'svg', view: 'shop' });
  assert.ok(/Web app/.test(ex.svg) && !/Payments/.test(ex.svg) && !/Customer/.test(ex.svg), 'an exported view holds its shapes only');
  assert.ok(!/folio-board|Payments/.test(ex.svg), 'and no source that would give the hidden shapes back');
  await assert.rejects(run('render_board', { path: 'c4.board.md', view: 'toString' }), /No view/, 'an inherited name is not a view');
  ok('render_board and export_board take a named view; export_board writes Structurizr DSL (C4) with the board’s views');
}
// D2, DOT and JSON Canvas through MCP: detected when format is left out, merged by id, exported back
{
  const d2 = await run('import_diagram', { path: 'd.board.md', source: 'a: Ask\nb: Ok? {shape: diamond}\na -> b: go\nb.style.fill: red\n', mode: 'new' });
  assert.ok(d2.report.some((r) => /styles/.test(r.reason)), JSON.stringify(d2.report));
  assert.equal((await run('export_board', { path: 'd.board.md', format: 'd2' })).text.includes('a -> b: "go"'), true);
  await run('import_diagram', { path: 'd.board.md', source: 'digraph { b -> c; c [label="Ship", shape=cylinder]; }', mode: 'merge' });
  const db = await run('get_board', { path: 'd.board.md' });
  assert.deepEqual(db.shapes.map((s) => [s.id, s.shape]).sort(), [['a', 'rect'], ['b', 'diamond'], ['c', 'cylinder']]);
  assert.match((await run('export_board', { path: 'd.board.md', format: 'dot' })).text, /"b" -> "c"/);
  const cv = JSON.stringify({ nodes: [{ id: 'x', type: 'text', x: 10, y: 20, width: 180, height: 60, text: 'X' }, { id: 'y', type: 'file', x: 300, y: 20, width: 180, height: 60, file: 'A.md' }], edges: [{ id: 'e', fromNode: 'x', toNode: 'y', fromSide: 'right', toSide: 'left' }] });
  await run('import_diagram', { path: 'canvas.board.md', source: cv, mode: 'new' });
  const back = JSON.parse((await run('export_board', { path: 'canvas.board.md', format: 'canvas' })).text);
  assert.deepEqual(back.nodes.map((n) => [n.id, n.type, n.x, n.y, n.width, n.height]), [['x', 'text', 10, 20, 180, 60], ['y', 'file', 300, 20, 180, 60]]);
  assert.deepEqual(back.edges, [{ id: 'e', fromNode: 'x', toNode: 'y', fromSide: 'right', toSide: 'left' }]);
  // CSV: re-imported by its id column without duplicates; SQL DDL detected and written back
  const csv = 'id,name,parent,team\nceo,Ada,,Board\ncto,Bob,ceo,Tech\n';
  await run('import_diagram', { path: 'org.board.md', source: csv, format: 'csv', mode: 'new' });
  await run('import_diagram', { path: 'org.board.md', source: csv.replace('Tech', 'Ops') + 'dev,Cy,cto,Ops\n', format: 'csv', mode: 'merge' });
  const org = await run('get_board', { path: 'org.board.md' });
  assert.deepEqual(org.shapes.map((s) => s.id).sort(), ['ceo', 'cto', 'dev']);
  assert.deepEqual((await run('export_board', { path: 'org.board.md', format: 'csv' })).text.split('\n').sort(), ['', 'ceo,Ada,rect,,,,Board', 'cto,Bob,rect,,ceo,,Ops', 'dev,Cy,rect,,cto,,Ops', 'id,label,kind,in,parent,tags,team']);
  await run('import_diagram', { path: 'er.board.md', source: 'CREATE TABLE a (id int PRIMARY KEY);\nCREATE TABLE b (id int, a_id int REFERENCES a(id));\n', mode: 'new' });
  assert.match((await run('export_board', { path: 'er.board.md', format: 'sql' })).text, /CREATE TABLE b \([\s\S]*FOREIGN KEY \(a_id\) REFERENCES a \(id\)/);
  // an outline: detected without a format, laid out as a mind map, exported back unchanged
  const outline = '- Goal\n  - Step one\n    - Detail\n  - Step two\n';
  await run('import_diagram', { path: 'mind.board.md', source: outline, mode: 'new' });
  assert.match(files.get('mind.board.md'), /\nlayout mindmap 1 LR\n/);
  assert.equal((await run('export_board', { path: 'mind.board.md', format: 'outline' })).text, outline);
  // draw.io and Excalidraw: detected, imported with places kept, exported (also as a .drawio.svg) and read back
  const dx = (await run('export_board', { path: 'canvas.board.md', format: 'drawio' })).text;
  await run('import_diagram', { path: 'dx.board.md', source: dx, mode: 'new' });
  assert.deepEqual((await run('get_board', { path: 'dx.board.md' })).shapes.map((s) => [s.id, s.shape]), [['x', 'rect'], ['y', 'document']]);
  const ds = await run('export_board', { path: 'canvas.board.md', format: 'drawio_svg' });
  assert.ok(ds.svg.includes('<svg content="&lt;mxfile host=&quot;Folio&quot;&gt;') && ds.svg.includes('<folio:board'), 'a .drawio.svg is both a Folio picture and a draw.io file');
  // BPMN 2.0 XML: exported, detected without a format, and read back
  const bp = (await run('export_board', { path: 'canvas.board.md', format: 'bpmn' })).text;
  assert.match(bp, /<definitions [^>]*BPMN\/20100524\/MODEL/);
  await run('import_diagram', { path: 'bp.board.md', source: bp, mode: 'new' });
  assert.deepEqual((await run('get_board', { path: 'bp.board.md' })).shapes.map((s) => s.id).sort(), ['x', 'y']);
  // Terraform state: detected without a format; resources tagged by type, dependencies as connectors
  const tf = JSON.stringify({ version: 4, terraform_version: '1.9.0', serial: 3, resources: [{ mode: 'managed', type: 'aws_vpc', name: 'main', instances: [{ attributes: {} }] }, { mode: 'managed', type: 'aws_subnet', name: 'a', instances: [{ dependencies: ['aws_vpc.main'] }] }] });
  const tfr = await run('import_diagram', { path: 'tf.board.md', source: tf, mode: 'new' });
  assert.deepEqual(tfr.report, []);
  const tfb = await run('get_board', { path: 'tf.board.md' });
  assert.deepEqual(tfb.shapes.map((s) => s.id).sort(), ['aws_subnet_a', 'aws_vpc_main']);
  assert.equal(tfb.connectors.length, 1);
  // redacted export: labels, data and notes masked; no board source in an svg; the file is untouched
  await run('apply_board_ops', { path: 'sec.board.md', ops: [{ op: 'add', id: 'a', kind: 'rect', label: 'Payroll DB', data: { owner: 'carol' } }, { op: 'add', id: 'b', kind: 'rect', label: 'HR portal' }, { op: 'connect', from: 'a', to: 'b', label: 'salaries' }] });
  await run('add_note', { path: 'sec.board.md', on: ['a'], text: 'Fire carol', kind: 'task', owner: 'ada' });
  const before = (await run('get_board', { path: 'sec.board.md' })).revision;
  assert.doesNotMatch(JSON.stringify(await run('export_board', { path: 'sec.board.md', format: 'excalidraw', redact: ['notes'] })), /Fire carol/);
  const red = (await run('export_board', { path: 'sec.board.md', format: 'mermaid', redact: ['labels', 'data'] })).text;
  assert.doesNotMatch(red, /Payroll|HR portal|salaries/); assert.match(red, /rect 1/);
  const redSvg = (await run('export_board', { path: 'sec.board.md', format: 'svg', redact: ['labels', 'data'] })).svg;
  assert.doesNotMatch(redSvg, /Payroll|carol|salaries|<folio:board/);
  assert.match((await run('export_board', { path: 'sec.board.md', format: 'csv' })).text, /Payroll DB[\s\S]*carol/);
  assert.equal((await run('get_board', { path: 'sec.board.md' })).revision, before);
  ok('export_board redact masks labels and data and drops the embedded source');
  // redactModel directly: notes cleared, input untouched; a hidden layer stays out of every writer
  const { redactModel } = await import('../' + (await (async () => { const o = 'dist/test/board-redact.mjs'; await esbuild.build({ entryPoints: ['src/renderer/board-redact.js'], bundle: true, platform: 'node', format: 'esm', outfile: o, logLevel: 'error' }); return o; })()));
  const src = { nodes: [{ id: 'q', shape: 'rect', label: 'Q', data: {}, tags: [] }], edges: [], notes: [{ text: 'secret' }], layers: {} };
  assert.deepEqual(redactModel(src, ['notes']).notes, []); assert.equal(src.notes.length, 1);
  await run('apply_board_ops', { path: 'lay.board.md', ops: [{ op: 'add', id: 'p', kind: 'rect', label: 'Public' }, { op: 'add', id: 'h', kind: 'rect', label: 'Hidden thing', data: { layer: 'draft' } }, { op: 'layer', name: 'draft', hidden: true }] });
  for (const format of ['csv', 'drawio']) assert.doesNotMatch((await run('export_board', { path: 'lay.board.md', format, redact: ['notes'] })).text, /Hidden thing|draft/);
  assert.doesNotMatch((await run('export_board', { path: 'lay.board.md', format: 'drawio_svg', redact: ['notes'] })).svg, /Hidden(%20| )thing|Hidden&#x20;thing/);
  ok('redacted export leaves out hidden-layer shapes');
  const ex = (await run('export_board', { path: 'canvas.board.md', format: 'excalidraw' })).text;
  assert.equal(JSON.parse(ex).type, 'excalidraw');
  await run('import_diagram', { path: 'ex.board.md', source: ex, mode: 'new' });
  assert.deepEqual((await run('render_board', { path: 'ex.board.md', format: 'text' })).shapes.map((s) => [s.id, s.box]), [['x', [10, 20, 180, 60]], ['y', [300, 20, 180, 60]]]);
  // update_shape new_id renames a shape: its connectors follow
  await run('update_shape', { path: 'd.board.md', id: 'c', new_id: 'ship' });
  const rn = await run('get_board', { path: 'd.board.md' });
  assert.ok(rn.shapes.some((s) => s.id === 'ship') && !rn.shapes.some((s) => s.id === 'c'));
  assert.match(files.get('d.board.md'), /\bb -> ship\b/);
  await assert.rejects(run('update_shape', { path: 'd.board.md', id: 'ship', new_id: 'a' }), /cannot be used/);
  // keyed D2 lines alone are not detected on paste, but a tool call without format still reads them as D2
  await run('import_diagram', { path: 'keys.board.md', source: 'a: Start\nb: End {shape: oval}\n', mode: 'new' });
  assert.deepEqual((await run('get_board', { path: 'keys.board.md' })).shapes.map((s) => [s.id, s.label, s.shape]), [['a', 'Start', 'rect'], ['b', 'End', 'ellipse']]);
  ok('import_diagram reads D2, DOT (merged by id) and JSON Canvas without a format; export_board writes d2, dot and canvas');
}
// a 20-shape architecture with containers in one batch: no issues, and the diff only adds lines
{
  files.set('arch.board.md', '# Architecture\n\n```board\n```\n');
  const ops = [];
  for (const g of ['edge', 'app', 'data', 'ops']) ops.push({ op: 'add', id: g, kind: 'group', label: g.toUpperCase() });
  for (let i = 0; i < 16; i++) ops.push({ op: 'add', id: `s${i}`, kind: ['browser', 'component', 'cylinder', 'server'][i % 4], label: `Service ${i}`, in: ['edge', 'app', 'data', 'ops'][i % 4] });
  for (let i = 1; i < 16; i++) ops.push({ op: 'connect', from: `s${i - 1}`, to: `s${i}`, label: 'calls' });
  const dry = await run('apply_board_ops', { path: 'arch.board.md', ops, dry_run: true });
  assert.ok(dry.diff.split('\n').filter((l) => /^-[^-]/.test(l)).length === 0, dry.diff);
  await run('apply_board_ops', { path: 'arch.board.md', ops });
  const ai = await run('get_board_issues', { path: 'arch.board.md' });
  assert.deepEqual(ai.issues.filter((i) => i.severity !== 'info'), []);
  ok('a 20-shape architecture with containers built in one batch has no issues, and its diff only adds lines');
}
// #109 notes, status and the diff between versions, through the MCP tools
{
  const P = 'review.board.md';
  const v1 = '# Pay\n\n```board\ncart: rect "Cart"\npay: rect "Pay"\nok: rect "Done"\ncart -> pay\n```\n\n<!-- board-view\ncart @0,0\npay @200,0\nok @400,0\n-->\n';
  files.set(P, v1);
  await run('add_note', { path: P, on: ['pay'], text: 'Retry on failure?', kind: 'question' });
  await run('add_note', { path: P, on: ['ok'], text: 'Write the receipt', kind: 'task', owner: 'ada' });
  await run('set_status', { path: P, ids: ['pay'], status: 'In review' });
  await run('set_status', { path: P, status: 'Draft' });
  let t = files.get(P);
  assert.ok(t.startsWith('---\nboard: { status: Draft }\n---\n# Pay\n'), t);
  assert.ok(t.includes('pay: rect "Pay" {status: In review}') && t.endsWith('-->\n\n## Notes\n\n- [pay] Retry on failure? (question)\n- [ok] Write the receipt @ada (task)\n'), t);
  const g = await run('get_board', { path: P });
  assert.deepEqual(g.notes.map((x) => [x.on, x.kind, x.owner]), [[['pay'], 'question', null], [['ok'], 'task', 'ada']]); assert.equal(g.settings.status, 'Draft');
  await run('resolve_note', { path: P, note: 1 });
  assert.ok(files.get(P).includes('- [pay] Retry on failure? (done)\n- [ok]'), files.get(P));
  await assert.rejects(run('resolve_note', { path: P, note: 5 }), /note is a number from 1 to 2/);
  await assert.rejects(run('add_note', { path: P, on: ['nope'], text: 'x' }), /No shape or connector "nope"/);
  ok('add_note, resolve_note and set_status write ## Notes lines, the data status and the board status in the front matter');
  // the acceptance check: one move, one label change and one new connector are exactly three changes
  const base = files.get(P), rev = (await run('get_board', { path: P })).revision;
  await run('apply_board_ops', { path: P, ops: [{ op: 'move', id: 'ok', x: 420, y: 60 }, { op: 'update', id: 'cart', label: 'Basket' }, { op: 'connect', from: 'pay', to: 'ok' }] });
  const d = await run('diff_board_versions', { path: P, from: rev });
  assert.deepEqual(d.changes.map((c) => c.type), ['relabelled', 'moved', 'connected'], JSON.stringify(d));
  assert.equal(d.summary, '3 changes: Renamed cart from “Cart” to “Basket”; moved ok; connected pay -> ok.');
  // versions come from the host: a saved version, git:HEAD
  const asked = [];
  const viaHost = await runBoardSheetTool(notes, 'diff_board_versions', { path: P, from: 'git:HEAD', to: 'current' }, wrote, { textAt: async (p, ref) => { asked.push(ref); return ref === 'current' ? files.get(p) : base; } });
  assert.deepEqual(asked, ['git:HEAD', 'current']); assert.equal(viaHost.count, 3);
  assert.equal((await run('diff_board_versions', { path: P, from: 'current' })).summary, 'No changes.');
  ok('diff_board_versions: one move, one label change and one new connector are exactly three changes; versions from a revision, the host or git');
}
// pages: the MCP board tools take an optional page (## Page: Name); the others stay byte for byte
{
  const P = 'pg.board.md', first = '# Pg\n\n```board\na: rect "A" @0,0\n```\n\n', second = '## Page: Second\n\n```board\nb: rect "B" @0,0\nc: rect "C" @200,0\n```\n';
  files.set(P, first + second);
  const g1 = await run('get_board', { path: P }), g2 = await run('get_board', { path: P, page: 'second' });
  assert.deepEqual([g1.shapes.map((x) => x.id), g1.pages, g1.page], [['a'], ['Page 1', 'Second'], 'Page 1'], 'no page: the first page, and the pages are listed');
  assert.deepEqual([g2.shapes.map((x) => x.id), g2.page], [['b', 'c'], 'Second']);
  assert.deepEqual((await run('get_board', { path: P, page: 'Page 1' })).shapes.map((x) => x.id), ['a']);
  await assert.rejects(run('get_board', { path: P, page: 'Nope' }), /no page called “Nope”.*“Page 1”, “Second”/);
  assert.match((await run('render_board', { path: P, page: 'Second' })), /<svg/); assert.equal((await run('render_board', { path: P, page: 'Second', format: 'text' })).shapes.length, 2);
  const ex = await run('export_board', { path: P, page: 'Second', format: 'mermaid' }); assert.match(ex.text, /B/); assert.doesNotMatch(ex.text, /A"/);
  const dry = await run('apply_board_ops', { path: P, page: 'Second', dry_run: true, ops: [{ op: 'add', id: 'd', label: 'D', x: 5, y: 5 }] });
  assert.equal(files.get(P), first + second, 'a dry run writes nothing'); assert.match(dry.diff, /\+d: rect "D"/);
  await run('apply_board_ops', { path: P, page: 'Second', base_revision: g2.revision, ops: [{ op: 'add', id: 'd', label: 'D', x: 5, y: 5 }] });
  assert.equal(files.get(P), first + second.replace('c: rect "C" @200,0\n', 'c: rect "C" @200,0\nd: rect "D" @5,5\n'), 'only page 2 changed, byte for byte');
  await assert.rejects(run('apply_board_ops', { path: P, page: 'Second', base_revision: g2.revision, ops: [{ op: 'remove', id: 'd' }] }), /Conflict.*Changed since/, 'a stale revision names the changes on that page');
  await assert.rejects(run('apply_board_ops', { path: P, page: 'Second', ops: [{ op: 'remove', id: 'a' }] }), /No shape "a"/, 'ids are per page');
  await run('apply_board_ops', { path: P, ops: [{ op: 'add', id: 'e', label: 'E', x: 9, y: 9 }] });
  assert.equal(files.get(P), first.replace('a: rect "A" @0,0\n', 'a: rect "A" @0,0\ne: rect "E" @9,9\n') + second.replace('c: rect "C" @200,0\n', 'c: rect "C" @200,0\nd: rect "D" @5,5\n'), 'no page: the first page, the rest kept');
  await assert.rejects(run('apply_board_ops', { path: P, page: 'Second', ops: [{ op: 'set_status', status: 'Approved' }] }), /belong to the first page/, 'a board-wide setting is not written in the middle of the file');
  const sv = await run('export_board', { path: P, page: 'Second', format: 'svg' }); assert.ok(!/## Page:/.test(sv.svg) && sv.svg.includes('b: rect'), 'the embedded source has no page heading');
  await assert.rejects(run('apply_board_ops', { path: P, page: 'Third', ops: [{ op: 'add', id: 'z' }] }), /no page called/); assert.ok(!files.get(P).includes('z:'));
  files.set('new.board.md', '# N\n\n```board\n```\n'); await assert.rejects(run('apply_board_ops', { path: 'new.board.md', page: 'Second', ops: [{ op: 'add', id: 'z' }] }), /no page called/);
  files.set('newer.board.md', '---\nboard:\n  version: 99\n---\n\n```board\n```\n\n' + second);
  await assert.rejects(run('apply_board_ops', { path: 'newer.board.md', page: 'Second', ops: [{ op: 'add', id: 'z' }] }), /newer version/, 'a newer first page makes every page read-only');
  ok('MCP board tools take a page: reads, dry run, write (only that page changes), stale revision, unknown page, read-only first page');
}
{
  // set_rules, set_layer, get_board_rules (#109)
  const R = 'rules.board.md';
  const src = '# R\n\n```board\na: rect "A" #critical {status: blocked}\nb: rect "B"\na -> b\n```\n<!-- board-view\na @0,0 100x60\nb @200,0 100x60\n#critical {fill: #fdd}\n-->\n';
  files.set(R, src);
  await run('set_rules', { path: R, rules: [{ tag: 'critical', style: { fill: '#fdd' } }, { when: { key: 'status', op: '=', value: 'blocked' }, style: { stroke: '#d33' } }] });
  assert.equal(files.get(R), src.replace('#critical {fill: #fdd}\n', '#critical {fill: #fdd}\nwhen status = blocked {stroke: #d33}\n'), 'a new rule is one new line; the old rule line and the code are untouched');
  const br = await run('get_board_rules', { path: R }); assert.deepEqual(br.rules.map((r) => r.match), ['#critical', 'when']);
  await run('set_rules', { path: R, rules: [{ tag: 'critical', style: { fill: '#fdd' } }] });
  assert.equal(files.get(R), src, 'removing a rule restores the file byte for byte');
  await run('set_rules', { path: R, rules: [] }); assert.ok(!files.get(R).includes('#critical {fill'), 'an empty list clears them'); assert.ok(files.get(R).includes('a: rect "A" #critical {status: blocked}'));
  await assert.rejects(run('set_rules', { path: R, rules: [{ tag: 'x', style: { fill: 'a;b' } }] }), /may not hold/);
  await assert.rejects(run('set_rules', { path: R, rules: [{ tag: 'x', when: { key: 'k', op: '=', value: 'v' }, style: { fill: 'red' } }] }), /either tag or when/);
  await assert.rejects(run('set_rules', { path: R, rules: [{ tag: 'x', style: {} }] }), /at least one style key/);
  const dry = await run('apply_board_ops', { path: R, ops: [{ op: 'rules', rules: [{ tag: 'q', style: { fill: '#eee' } }] }], dry_run: true }); assert.ok(dry.changes.rules, 'the change summary names the rules');
  files.set('inl.board.md', '# I\n\n```board\na: rect "A" @0,0 #t\n```\n');
  await run('set_rules', { path: 'inl.board.md', rules: [{ tag: 't', style: { fill: '#eee' } }] });
  assert.ok(/#t \{fill: #eee\}/.test(files.get('inl.board.md')) && (await run('get_board_rules', { path: 'inl.board.md' })).rules.length === 1, 'an inline board moves its look to a view section for a rule');
  { // review fixes: order, numeric values, comment injection, locked replace and layer removal
    const O = 'order.board.md';
    files.set(O, '# O\n\n```board\na: rect "A" #x #y\n```\n<!-- board-view\n#x {width: 2} // note\n#y {fill: #eee}\n-->\n');
    await run('set_rules', { path: O, rules: [{ tag: 'x', style: { width: 2 } }, { tag: 'y', style: { fill: '#eee' } }] });
    assert.ok(files.get(O).includes('#x {width: 2} // note'), 'an unchanged numeric rule keeps its comment');
    await run('set_rules', { path: O, rules: [{ tag: 'y', style: { fill: '#eee' } }, { tag: 'x', style: { width: 2 } }] });
    assert.match(files.get(O), /#y \{fill: #eee\}\n#x \{width: 2\} \/\/ note/, 'the order of the list is the order in the file (later wins)');
    await assert.rejects(run('set_rules', { path: O, rules: [{ tag: 'x', style: { fill: 'a-->b' } }] }), /may not hold/);
    files.set('lk.board.md', '# L\n\n```board\na: rect "A"\n```\n<!-- board-view\na @0,0 locked\n-->\n');
    await assert.rejects(run('create_board', { path: 'lk.board.md', template: 'flowchart', replace: true }), /locked shape/);
    await run('create_board', { path: 'lk.board.md', template: 'flowchart', replace: true, force: true });
    files.set('ll.board.md', '# L\n\n```board\na: rect "A" @0,0 {layer: d}\n```\n<!-- board-view\nlayer d locked\n-->\n');
    await assert.rejects(run('set_layer', { path: 'll.board.md', name: 'd', remove: true }), /locked/);
    await run('set_layer', { path: 'll.board.md', name: 'd', remove: true, force: true });
  }
  { const O = 'order.board.md';
    files.set('lf.board.md', '# L\n\n```board\na: rect "A"\n```\n<!-- board-view\nlayer d locked\n-->\n');
    await assert.rejects(run('set_layer', { path: 'lf.board.md', name: 'd', ids: ['a'] }), /locked/);
    files.set('dr.board.md', '# D\n\n```board\n```\n<!-- board-view\npen p @0,0 "M0,0 l4,2" locked\n-->\n');
    await assert.rejects(run('create_board', { path: 'dr.board.md', template: 'flowchart', replace: true }), /locked/);
    await run('set_rules', { path: O, rules: [{ tag: 'x', style: { bold: true } }, { tag: 'y', style: { bold: false, fill: 'red' } }] });
    assert.ok(files.get(O).includes('#y {bold: false; fill: red}'), 'an explicit false is written');
    await assert.rejects(run('set_rules', { path: O, rules: [{ tag: 'x', when: undefined, style: { fill: 'red' } }, { when: { key: 'k', op: '=', value: 'a\\b' }, style: { fill: 'red' } }] }), /backslashes/);
  }
  ok('set_rules, create_board and set_layer review fixes');
  ok('set_rules writes one line per rule, removing one restores the bytes, bad input is refused');
  await run('set_layer', { path: R, name: 'drafts', ids: ['a'], hidden: true });
  let gr = await run('get_board_rules', { path: R }); assert.deepEqual(gr.layers, [{ name: 'drafts', hidden: true, locked: false, shapes: ['a'] }]);
  await run('set_layer', { path: R, name: 'drafts', hidden: false, locked: true });
  await assert.rejects(run('update_shape', { path: R, id: 'a', x: 5 }), /locked/);
  await run('update_shape', { path: R, id: 'a', x: 5, force: true });
  await run('set_layer', { path: R, name: 'drafts', remove: true, force: true });
  gr = await run('get_board_rules', { path: R }); assert.deepEqual(gr.layers, []);
  ok('set_layer hides, locks (a locked layer refuses a move) and removes a layer with its shapes');
  // create_board
  for (const tpl of ['flowchart', 'c4-context', 'org-chart', 'mind-map', 'sequence']) {
    await run('create_board', { path: `t-${tpl}.board.md`, template: tpl });
    const g = await run('get_board', { path: `t-${tpl}.board.md` }); assert.ok(g.shapes.length >= 3 && g.connectors.length >= 3, tpl);
    assert.deepEqual((await run('get_board_issues', { path: `t-${tpl}.board.md`, layout: false })).issues.filter((i) => i.severity === 'error'), [], tpl);
  }
  await assert.rejects(run('create_board', { path: 't-flowchart.board.md', template: 'flowchart' }), /exists/);
  await run('create_board', { path: 't-flowchart.board.md', template: 'flowchart', title: 'Mine', replace: true }); assert.ok(files.get('t-flowchart.board.md').includes('# Mine'));
  await assert.rejects(run('create_board', { path: 'x.board.md', template: 'flowchat' }), /did you mean flowchart/);
  ok('create_board writes the five templates, refuses an existing board and an unknown template');
  // find_shapes across the folder
  const many = Array.from({ length: 7 }, (_, i) => `n${i}: rect "Billing ${i}"`).join('\n');
  files.set('f1.board.md', `# F1\n\n\`\`\`board\n${many}\n\`\`\`\n`); files.set('f2.board.md', '# F2\n\n```board\nx: rect "Billing x" #zed\n```\n\n## Page: Two\n\n```board\ny: rect "Billing y"\n```\n');
  const nf = { ...notes, notePaths: async () => ({ paths: [...files.keys()], capped: false }) };
  const runF = (name, a) => runBoardSheetTool(nf, name, a, wrote);
  const all = await runF('find_shapes', { scope: 'folder', text: 'billing', limit: 5 });
  assert.equal(all.total, 9); assert.equal(all.shapes.length, 5); assert.equal(all.next_offset, 5); assert.equal(all.shapes[0].path, 'f1.board.md');
  const rest = await runF('find_shapes', { scope: 'folder', text: 'billing', limit: 5, offset: 5 }); assert.equal(rest.shapes.length, 4); assert.ok(!rest.next_offset);
  assert.ok(rest.shapes.some((s) => s.path === 'f2.board.md' && s.page === 'Two' && s.id === 'y'));
  assert.deepEqual((await runF('find_shapes', { scope: 'folder', tag: 'zed' })).shapes.map((s) => s.id), ['x']);
  await assert.rejects(runF('find_shapes', { text: 'a' }), /Give the path/);
  ok('find_shapes scope folder searches every board and page, paginated, each hit with its path');
}
console.log(`\n${n} board and sheet tool checks passed`);
