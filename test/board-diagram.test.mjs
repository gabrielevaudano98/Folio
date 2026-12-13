// Folio — Mermaid and PlantUML boards (#424): the file format (kind from the first block, text kept byte for byte), the
// PlantUML renderer's consent gate and process protocol (fake installer and process: nothing is downloaded), the MCP board
// tools' clear refusal, and the real window drawing a Mermaid board, offering the PlantUML download, and exporting PNG.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { diagramKind, diagramSource, withDiagramSource, newDiagramDoc } from '../src/renderer/board-diagram-core.js';
import { COMPONENTS, validateCatalog } from '../src/main/features/catalog.js';
import { createPlantuml, renderWith, PLANTUML_ID } from '../src/main/plantuml.js';
import { workspace, runApp, open, errors } from './harness.mjs';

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
await assert.rejects(renderWith('/j.jar', 'x', { ms: 30, spawnFn: () => fake(() => {}) }), /too long/);
await assert.rejects(renderWith('/j.jar', 'x', { spawnFn: () => { const c = fake(() => {}); setImmediate(() => c.emit('error', Object.assign(new Error('x'), { code: 'ENOENT' }))); return c; } }), /Java was not found/);
ok('the renderer runs in the SANDBOX profile and returns SVG, or a plain error');

// the MCP board tools say plainly that a text diagram is not a visual board
{
  const { runBoardSheetTool } = await import('../src/main/mcp-board-sheet.js');
  const files = new Map([['m.board.md', newDiagramDoc('mermaid', 'M')], ['p.board.md', newDiagramDoc('plantuml', 'P')]]);
  const notes = { read: async (p) => files.get(p), write: async () => { throw new Error('must not write'); }, root: () => '/nonexistent' };
  for (const [f, name] of [['m.board.md', 'Mermaid'], ['p.board.md', 'PlantUML']]) await assert.rejects(runBoardSheetTool(notes, 'get_board', { path: f }, () => {}), new RegExp(`${name} board`));
  ok('the MCP board tools refuse a Mermaid or PlantUML board with a clear message');
}

// 4 the real window
const w = workspace('board-diagram', 47396);
fsSync.mkdirSync(path.join(w.ws, 'diagrams'), { recursive: true });
fsSync.writeFileSync(path.join(w.ws, 'diagrams/Flow.board.md'), newDiagramDoc('mermaid', 'Flow'));
fsSync.writeFileSync(path.join(w.ws, 'diagrams/Seq.board.md'), newDiagramDoc('plantuml', 'Seq'));
fsSync.writeFileSync(path.join(w.ws, 'diagrams/Vis.board.md'), visual);
const probe = (expr, wait = 300) => ({ js: `(()=>{try{const v=(()=>{${expr}})();return v===undefined?null:v}catch(e){return 'ERR '+e.message}})()`, log: true, wait });
const view = "document.querySelector('.diagram-view')";
const steps = [{ wait: 2500 },
  { js: "document.querySelector('[data-file=\"diagrams\"], .tree-folder')?.click();1", wait: 300 },
  open('diagrams/Flow.board.md'), { wait: 2500 },
  probe(`return [!!${view}?.querySelector('img'), document.querySelector('.diagram-code')?.value.startsWith('flowchart')]`),
  // typing in the text redraws and saves into the file
  { js: "(()=>{const t=document.querySelector('.diagram-code');t.value='flowchart TD\\n  p --> q';t.dispatchEvent(new Event('input',{bubbles:true}));return 1})()", wait: 1500 },
  probe(`return !!${view}?.querySelector('img')`),
  { js: "document.querySelector('[data-act=png]').click();1", wait: 1500 },
  { js: "document.querySelector('[data-act=svg]').click();1", wait: 1000 },
  open('diagrams/Seq.board.md'), { wait: 1500 },
  probe(`return [${view}?.querySelector('.diagram-consent button')?.textContent || null, !!document.querySelector('.diagram-code')?.value.includes('@startuml')]`),
  open('diagrams/Vis.board.md'), { wait: 2000 },
  probe(`return [!!document.querySelector('.surface-board .bd-main'), (document.querySelector('.diagram-surface')?.hidden ?? true), document.querySelector('.surface-board .bd-main')?.offsetParent !== null]`),
  errors,
];
const r = await runApp(w, steps);
const [drawn, redrawn, consent, vis, errs] = [r.js[0], r.js[1], r.js[2], r.js[3], r.js.at(-1)];
assert.deepEqual(drawn, [true, true], r.log.slice(-600)); ok('a Mermaid board is drawn from its text');
assert.equal(redrawn, true); assert.match(w.read('diagrams/Flow.board.md'), /```mermaid\nflowchart TD\n {2}p --> q\n```/); assert.match(w.read('diagrams/Flow.board.md'), /^# Flow/); ok('editing the text redraws and saves only the block');
assert.ok(fsSync.existsSync(path.join(w.out, 'Flow.png')) && fsSync.statSync(path.join(w.out, 'Flow.png')).size > 200, 'png exported'); assert.match(fsSync.readFileSync(path.join(w.out, 'Flow.svg'), 'utf8'), /<svg/); ok('SVG and PNG export');
assert.ok(consent[0] && /Download/i.test(consent[0]) && consent[1], JSON.stringify(consent)); ok('a PlantUML board offers the download first and keeps its text editable');
assert.deepEqual(vis, [true, true, true], JSON.stringify(vis)); ok('a visual board still opens on the canvas');
assert.deepEqual(errs, []); ok('no errors in the window');
console.log(`\n${n} board diagram checks passed`);
