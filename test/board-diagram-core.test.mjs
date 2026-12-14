// Folio — Mermaid and PlantUML boards (#424), no window needed: the file format (kind from the first block, text kept byte for byte), the
// PlantUML renderer's consent gate and process protocol (fake installer and process: nothing is downloaded), the MCP board
// tools' clear refusal, and the real window drawing a Mermaid board, offering the PlantUML download, and exporting PNG.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { diagramKind, diagramSource, withDiagramSource, newDiagramDoc, excalidrawScene, excalidrawText } from '../src/renderer/board-diagram-core.js';
import { COMPONENTS, validateCatalog } from '../src/main/features/catalog.js';
import { createPlantuml, renderWith, PLANTUML_ID } from '../src/main/plantuml.js';

let n = 0; const ok = (m) => { n++; console.log('ok', m); };

// 1 the file format
const visual = '# V\n\n```board\na: rect "A"\n```\n';
assert.equal(diagramKind(visual), null); assert.equal(diagramKind('# empty\n'), null);
for (const k of ['mermaid', 'plantuml']) {
  const doc = newDiagramDoc(k, 'Flow');
  assert.equal(diagramKind(doc), k); assert.ok(diagramSource(doc).length > 10);
  assert.equal(withDiagramSource(doc, diagramSource(doc)), doc, 'unchanged source: the file is byte for byte the same');
}
assert.equal(diagramKind('---\nboard: { version: 1 }\n---\n```mermaid\nflowchart LR\n```\n'), 'mermaid');
assert.equal(diagramKind('```board\n```\n```mermaid\nx\n```'), null, 'the first block decides');
const m = '# T\n\nintro\n\n```mermaid\nflowchart LR\n a --> b\n```\n\n## Notes\n- keep me\n';
const edited = withDiagramSource(m, 'flowchart TD\n  x --> y');
assert.equal(edited, '# T\n\nintro\n\n```mermaid\nflowchart TD\n  x --> y\n```\n\n## Notes\n- keep me\n');
assert.equal(diagramSource(edited), 'flowchart TD\n  x --> y');
assert.equal(withDiagramSource(m.replace(/\n/g, '\r\n'), 'a --> b'), m.replace(/\n/g, '\r\n').replace('flowchart LR\r\n a --> b', 'a --> b'), 'CRLF kept');
assert.equal(diagramSource('```plantuml\n@startuml\nA -> B\n@enduml'), '@startuml\nA -> B\n@enduml', 'a block with no closing fence runs to the end');
ok('kind comes from the first block; the source round-trips and the rest of the file is untouched');

// 2 the PlantUML component and its consent gate
assert.deepEqual(validateCatalog(), []);
const c = COMPONENTS[PLANTUML_ID]; assert.match(c.files[0].url, /^https:\/\/github\.com\/plantuml\/plantuml\/releases\/download\//); assert.equal(c.license, 'MIT');
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-plantuml-'));
const installed = new Set(); let installs = 0;
const installer = { pathOf: () => root, statuses: async () => ({ [PLANTUML_ID]: { state: installed.has('x') ? 'ready' : 'missing', done: 0 } }), install: async () => { installs++; installed.add('x'); await fs.writeFile(path.join(root, 'plantuml.jar'), 'jar'); }, uninstall: async () => { installed.clear(); }, cancel() {} };
const handlers = {}; const calls = [];
createPlantuml({ installer, h: (k, f) => { handlers[k] = f; }, java: async () => true, render: async (jar, src) => { calls.push([jar, src]); return '<svg xmlns="http://www.w3.org/2000/svg"/>'; } });
const st = await handlers['plantuml:state'](); assert.equal(st.ready, false); assert.equal(st.java, true); assert.equal(st.sha256, c.files[0].sha256);
await assert.rejects(handlers['plantuml:render']('@startuml\n@enduml'), /Download/);
for (const bad of [undefined, false, 'yes', 1]) await assert.rejects(handlers['plantuml:install'](bad), /Confirm/);
assert.equal(installs, 0, 'nothing downloads without a yes');
assert.equal((await handlers['plantuml:install'](true)).ready, true); assert.equal(installs, 1);
assert.match(await handlers['plantuml:render']('@startuml\nA -> B\n@enduml'), /<svg/); assert.equal(calls[0][0], path.join(root, 'plantuml.jar'));
await assert.rejects(handlers['plantuml:render']('   '), /nothing to draw/); await assert.rejects(handlers['plantuml:render']('x'.repeat(200001)), /too large/);
createPlantuml({ installer, h: (k, f) => { handlers['n' + k] = f; }, java: async () => false, render: async () => '' });
await assert.rejects(handlers['nplantuml:render']('@startuml\n@enduml'), /Java was not found/);
ok('PlantUML downloads only after a yes, needs Java, refuses empty or huge sources');

// 3 the renderer process: sandbox profile, SVG out, errors and time-outs
function fake(run) { const c = new EventEmitter(); c.stdin = new PassThrough(); c.stdout = new PassThrough(); c.stderr = new PassThrough(); c.kill = () => { c.killed = true; }; let seen = ''; c.stdin.on('data', (d) => { seen += d; }); c.stdin.on('end', () => run(c, seen)); return c; }
let opts;
const good = await renderWith('/j.jar', '@startuml\nA->B\n@enduml', { spawnFn: (cmd, args, o) => { opts = { cmd, args, o }; return fake((c, src) => { c.stdout.end(`<svg>${src.length}</svg>`); setImmediate(() => c.emit('close', 0)); }); } });
assert.match(good, /^<svg>/); assert.equal(opts.cmd, 'java'); assert.ok(opts.args.includes('-pipe') && opts.args.includes('-tsvg')); assert.equal(opts.o.env.PLANTUML_SECURITY_PROFILE, 'SANDBOX');
await assert.rejects(renderWith('/j.jar', 'x', { spawnFn: () => fake((c) => { c.stdout.end('Syntax Error'); setImmediate(() => c.emit('close', 1)); }) }), /could not draw/);
let hung; await assert.rejects(renderWith('/j.jar', 'x', { ms: 30, spawnFn: () => (hung = fake(() => {})) }), /too long/); assert.equal(hung.killed, true, 'a stuck renderer is killed');
await assert.rejects(renderWith('/j.jar', 'x', { spawnFn: () => { const c = fake(() => {}); setImmediate(() => c.emit('error', Object.assign(new Error('x'), { code: 'ENOENT' }))); return c; } }), /Java was not found/);
ok('the renderer runs in the SANDBOX profile and returns SVG, or a plain error');

// the MCP board tools say plainly that a text diagram is not a visual board
{
  const { runBoardSheetTool } = await import('../src/main/mcp-board-sheet.js');
  const files = new Map([['m.board.md', newDiagramDoc('mermaid', 'M')], ['p.board.md', newDiagramDoc('plantuml', 'P')]]);
  const notes = { read: async (p) => files.get(p), write: async () => { throw new Error('must not write'); }, root: () => '/nonexistent' };
  for (const [f, name] of [['m.board.md', 'Mermaid'], ['p.board.md', 'PlantUML']]) await assert.rejects(runBoardSheetTool(notes, 'get_board', { path: f }, () => {}), new RegExp(`${name} board`));
  for (const tool of ['create_board', 'create_flow']) await assert.rejects(runBoardSheetTool(notes, tool, tool === 'create_board' ? { path: 'm.board.md', template: Object.keys((await import('../src/renderer/board-templates.js')).BOARD_TEMPLATES)[0], replace: true } : { path: 'm.board.md', steps: ['a', 'b'], replace: true }, () => {}), /Mermaid board/, `${tool} must not replace a text diagram`);
  ok('the MCP board tools refuse a Mermaid or PlantUML board with a clear message');
}

{ // Excalidraw boards (#465): the scene is JSON in the block, one element per line, the rest of the file kept byte for byte
  const doc = newDiagramDoc('excalidraw', 'Sketch');
  assert.equal(diagramKind(doc), 'excalidraw'); assert.match(doc, /^# Sketch/); assert.deepEqual(excalidrawScene(doc).elements, []); assert.equal(excalidrawScene(doc).valid, true);
  const rect = { id: 'r1', type: 'rectangle', x: 10, y: 20, width: 100, height: 50, version: 1 };
  const gone = { id: 'r2', type: 'ellipse', x: 0, y: 0, width: 5, height: 5, isDeleted: true };
  const src = excalidrawText({ elements: [rect, gone], appState: { viewBackgroundColor: '#fff' }, files: {} });
  assert.equal(src.split('\n').filter((l) => l.startsWith('  {')).length, 1, 'one element per line, deleted ones left out');
  const next = withDiagramSource(doc, src, 'excalidraw');
  assert.equal(withDiagramSource(next, excalidrawText(excalidrawScene(next)), 'excalidraw'), next, 'the scene round-trips byte for byte');
  assert.deepEqual(excalidrawScene(next).elements, [rect]);
  const around = `before text\n\n\`\`\`excalidraw\n${src}\n\`\`\`\n\nafter text\n`;
  const changed = withDiagramSource(around, excalidrawText({ elements: [rect, { ...rect, id: 'r3' }], appState: {}, files: {} }), 'excalidraw');
  assert.ok(changed.startsWith('before text\n\n```excalidraw\n') && changed.endsWith('\n```\n\nafter text\n'), 'the text around the block is untouched');
  assert.equal(excalidrawScene('# x\n\n```excalidraw\nnot json\n```\n').valid, false, 'a broken block is told apart from an empty one');
  assert.equal(excalidrawScene('# x\n\n```excalidraw\n{"elements":{"r1":{}}}\n```\n').valid, false, 'elements must be a list');
  assert.equal(excalidrawScene('# x\n').valid, true, 'no block at all is an empty drawing');
  assert.equal(diagramKind('```board\na: rect "A"\n```'), null);
  ok('the Excalidraw block round-trips and keeps the rest of the file');
}

console.log(`\n${n} board diagram checks passed`);
