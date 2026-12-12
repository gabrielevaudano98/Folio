// Board conformance corpus (#110 published spec, docs/board-spec.md): every file in test/board-corpus/ and the board
// in test/fixture/ must parse and write back byte for byte, as a whole file, page by page and with CRLF line ends.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseBoardDoc, boardModel, writeBoardDoc, loadBoard } from '../src/renderer/board-doc.js';
import { splitPages, joinPages } from '../src/renderer/board-pages.js';

const dir = new URL("../test/board-corpus/", new URL("../", import.meta.url)); // dist/test/ when bundled, so ../ is the repo root
// what each fixture must read as: shapes, connectors, pages, errors (code lines), read-only
const WANT = {
  'minimal.board.md': { nodes: 3, edges: 2, pages: 1, errors: 0, readOnly: false },
  'checkout.board.md': { nodes: 5, edges: 5, pages: 1, errors: 0, readOnly: false },
  'sequence.board.md': { nodes: 2, edges: 3, pages: 1, errors: 0, readOnly: false },
  'pages.board.md': { nodes: 1, edges: 0, pages: 2, errors: 0, readOnly: false },
  'newer-version.board.md': { nodes: 1, edges: 0, pages: 1, errors: 0, readOnly: true },
  'damaged.board.md': { nodes: null, edges: null, pages: 1, errors: null, readOnly: false },
};
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.board.md')).sort();
assert.deepEqual(files, Object.keys(WANT).sort(), 'every corpus file is listed in WANT');
const all = [...files.map((f) => [f, fs.readFileSync(new URL(f, dir), 'utf8')]), ['System.board.md', fs.readFileSync(new URL('../fixture/System.board.md', dir), 'utf8')]];

for (const [name, text] of all) {
  // a read-only board (newer version) refuses every write, so its bytes stay as they are
  const roundTrip = (t) => { const doc = parseBoardDoc(t); if (doc.readOnly) { assert.throws(() => writeBoardDoc(doc, boardModel(doc)), /read-only/); return t; } return writeBoardDoc(doc, boardModel(doc)); };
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
assert.ok(parseBoardDoc(fs.readFileSync(new URL('damaged.board.md', dir), 'utf8')).errors.length >= 3, 'damaged.board.md reports its broken lines');
console.log('  ✓ a damaged board reports its errors and keeps every byte');
