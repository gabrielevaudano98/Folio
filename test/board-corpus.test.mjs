// Board conformance corpus (#110 published spec, docs/board-spec.md): every file in test/board-corpus/ and the board
// in test/fixture/ must parse and write back byte for byte, as a whole file, page by page and with CRLF line ends.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseBoardDoc, boardModel, writeBoardDoc, loadBoard } from '../src/renderer/board-doc.js';
import { applyOps } from '../src/renderer/board-ops.js';
import { revisionSvg, stepId } from '../src/renderer/board-replay.js';
import { splitPages, joinPages } from '../src/renderer/board-pages.js';

const dir = new URL("../test/board-corpus/", new URL("../", import.meta.url)); // dist/test/ when bundled, so ../ is the repo root
// what each fixture must read as: shapes, connectors, pages, errors (code lines), read-only
const WANT = {
  'minimal.board.md': { nodes: 3, edges: 2, pages: 1, errors: 0, readOnly: false },
  'architecture.board.md': { nodes: 4, edges: 4, pages: 1, errors: 0, readOnly: false },
  'checkout.board.md': { nodes: 5, edges: 5, pages: 1, errors: 0, readOnly: false },
  'looks.board.md': { nodes: 4, edges: 2, pages: 1, errors: 0, readOnly: false },
  'sequence.board.md': { nodes: 2, edges: 3, pages: 1, errors: 0, readOnly: false },
  'pages.board.md': { nodes: 1, edges: 0, pages: 2, errors: 0, readOnly: false },
  'newer-version.board.md': { nodes: 1, edges: 0, pages: 1, errors: 0, readOnly: true },
  'damaged.board.md': { nodes: null, edges: null, pages: 1, errors: null, readOnly: false },
};
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.board.md')).sort();
assert.deepEqual(files, Object.keys(WANT).sort(), 'every corpus file is listed in WANT');
const all = [...files.map((f) => [f, fs.readFileSync(new URL(f, dir), 'utf8')]), ['System.board.md', fs.readFileSync(new URL('../fixture/System.board.md', dir), 'utf8')]];

for (const [name, text] of all) {
  // a read-only board (newer version) refuses every write; the check there is the refusal plus the parsed text being the input
  const roundTrip = (t) => { const doc = parseBoardDoc(t); if (doc.readOnly) { assert.throws(() => writeBoardDoc(doc, boardModel(doc)), /read-only/); assert.equal(doc.text, t, `${name}: read-only text is kept as read`); return t; } return writeBoardDoc(doc, boardModel(doc)); };
  assert.equal(roundTrip(text), text, `${name}: whole file`);
  const pages = splitPages(text);
  assert.equal(joinPages(pages), text, `${name}: pages join back`);
  for (const p of pages) assert.equal(roundTrip(p.text), p.text, `${name}: page ${p.name ?? 1}`);
  const crlf = text.replace(/\r?\n/g, '\r\n');
  assert.equal(roundTrip(crlf), crlf, `${name}: CRLF`);
  const want = WANT[name];
  if (want) {
    const { model } = loadBoard(pages[0].text);
    assert.equal(pages.length, want.pages, `${name}: pages`);
    assert.equal(model.readOnly, want.readOnly, `${name}: read-only`);
    for (const [k, v] of [['nodes', model.nodes.length], ['edges', model.edges.length], ['errors', model.errors.length]]) if (want[k] != null) assert.equal(v, want[k], `${name}: ${k}`);
  }
  console.log(`  ✓ ${name}: parses and round-trips byte for byte`);
}
const damaged = parseBoardDoc(fs.readFileSync(new URL('damaged.board.md', dir), 'utf8'));
assert.deepEqual(damaged.errors.map((e) => e.line), [5, 6, 7], 'damaged.board.md reports its broken lines by line number');
assert.ok(damaged.errors.every((e) => e.fix), 'every error carries a fix');
assert.deepEqual(damaged.warnings.filter((w) => w.kind === 'view').map((w) => w.line), [11], 'the truncated view is a warning with a line number');
{
  const { boardIssues } = await import('../src/renderer/board-lint.js');
  const { doc, model } = loadBoard(fs.readFileSync(new URL('architecture.board.md', dir), 'utf8'));
  assert.deepEqual(model.forbids, [{ from: '#ui', to: '#data' }, { from: '#service', to: 'layer data' }], 'forbid lines are read');
  assert.deepEqual(boardIssues(doc, model, { layout: false }).filter((i) => i.code === 'architecture-rule').map((i) => [i.severity, i.ids.join()]), [['error', 'web,db'], ['error', 'api,cache']], 'a connector against a rule is an error');
  assert.equal(doc.warnings.length, 0, 'forbid is a known view line');
}
console.log('  ✓ a damaged board reports its errors and keeps every byte');
// rule 5: any edit that writes closes a truncated view; a notes-only and a status-only edit too
{
  const text = fs.readFileSync(new URL('damaged.board.md', dir), 'utf8');
  const d0 = parseBoardDoc(text);
  assert.equal(d0.viewTruncated, true, 'damaged.board.md has a truncated view');
  assert.equal(writeBoardDoc(d0, boardModel(d0)), text, 'untouched, the truncated file is written back byte for byte');
  const m = boardModel(d0);
  for (const [what, model] of [['a note', { ...m, notes: [{ on: ['a'], text: 'check this', kind: 'open' }] }], ['a status', { ...m, settings: { ...m.settings, status: 'Draft' } }]]) {
    const out = writeBoardDoc(d0, model), d1 = parseBoardDoc(out);
    assert.equal(d1.viewTruncated, false, `${what}-only edit closes the view`);
    assert.equal(d1.warnings.filter((w) => w.kind === 'view').length, 0, `${what}-only edit leaves no view warning`);
    if (what === 'a note') {
      const close = out.indexOf('\n-->'), notes = out.indexOf('## Notes');
      assert.ok(close > 0 && notes > close, 'the ## Notes heading comes after the closing -->');
      assert.deepEqual(d1.notes.map((n) => [n.on, n.text, n.kind]), [[['a'], 'check this', 'open']], 'the note reads back');
    }
    assert.equal(writeBoardDoc(d1, boardModel(d1)), out, `${what}: the closed result round-trips`);
  }
  // a truncated file without a final newline keeps ending without one after a move
  const bare = text.replace(/\n$/, ''), db = parseBoardDoc(bare), mb = boardModel(db);
  const moved = writeBoardDoc(db, applyOps(mb, [{ op: 'move', id: 'a', x: 50, y: 40 }]).model);
  assert.match(moved, /a @50,40\n-->$/, 'a move closes the view and keeps the missing final newline');
  console.log('  ✓ a notes-only or status-only edit closes a truncated view');
}
// rule 2: moving one shape changes one line
const checkout = fs.readFileSync(new URL('checkout.board.md', dir), 'utf8');
const cdoc = parseBoardDoc(checkout);
const edited = writeBoardDoc(cdoc, applyOps(boardModel(cdoc), [{ op: 'move', id: 'start', x: 777, y: 333 }]).model);
const A = checkout.split('\n'), B = edited.split('\n');
assert.equal(A.length, B.length, 'a move adds or removes no line');
assert.deepEqual(A.map((l, i) => (l !== B[i] ? i : -1)).filter((i) => i >= 0), [A.indexOf('start @40,60')], 'a move changes exactly the view line of the moved shape');
assert.equal(B[A.indexOf('start @40,60')], 'start @777,333', 'the moved shape is at its new place');
assert.ok(edited.includes('777,333'), 'the moved shape is at its new place');
console.log('  ✓ an edit changes only its own line');

// history replay (#109): a stored revision is drawn read-only from its text; pages, hidden layers and junk are handled
{
  const r = revisionSvg(checkout); assert.match(r.svg, /^<svg/); assert.equal(r.pages, 1);
  const two = revisionSvg(fs.readFileSync(new URL('pages.board.md', dir), 'utf8')); assert.equal(two.pages, 2); assert.ok(two.svg, 'the first page is drawn');
  assert.equal(revisionSvg('# nothing here\n').svg, '', 'text without a board falls back to the source');
  assert.equal(revisionSvg('').svg, '');
  const hid = '# H\n\n```board\na: rect "Shown"\nb: rect "Secret" {layer: ghost}\n```\n\n<!-- board-view\nlayer ghost hidden\n-->\n';
  const h = revisionSvg(hid).svg; assert.ok(h.includes('Shown') && !h.includes('Secret'), 'a hidden layer is not replayed');
  assert.equal(parseBoardDoc(checkout).readOnly, false); assert.equal(checkout, fs.readFileSync(new URL('checkout.board.md', dir), 'utf8'), 'replay reads text, never writes');
  const evil = '# E\n\n```board\na: rect "A"\nb: rect "B"\na -> b {end: x)"><path d="M0 0}\n```\n'; assert.ok(!revisionSvg(evil).svg.includes('"><path d="M0 0'), 'a marker name cannot leave its attribute');
  const ids = ['current', 'v3', 'v2', 'v1']; // newest first
  assert.equal(stepId(ids, 'v2', -1), 'v1', 'older'); assert.equal(stepId(ids, 'v2', 1), 'v3', 'newer');
  assert.equal(stepId(ids, 'v1', -1), 'v1', 'stays at the oldest'); assert.equal(stepId(ids, 'current', 1), 'current', 'stays at the newest'); assert.equal(stepId(ids, 'gone', 1), 'current');
  console.log('  ✓ history replay draws a stored revision read-only and steps between revisions');
}
