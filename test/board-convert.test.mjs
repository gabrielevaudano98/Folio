// Mermaid board file → visual board file (#465): one way, losses reported, the file otherwise untouched.
import assert from 'node:assert/strict';
import { visualFromDiagramFile } from '../src/renderer/board-mermaid.js';
import { diagramKind } from '../src/renderer/board-diagram-core.js';
import { parseBoardDoc, boardModel } from '../src/renderer/board-doc.js';

const file = '# Order flow\n\n```mermaid\nflowchart LR\n  A[Cart] --> B{Paid?}\n  B -->|yes| C[Ship]\n  B -->|no| A\n```\n';
const out = visualFromDiagramFile(file);
assert.equal(diagramKind(out.text), null, 'the result is a visual board, not a text diagram');
const m = boardModel(parseBoardDoc(out.text));
assert.ok(JSON.stringify(m).includes('Cart') && JSON.stringify(m).includes('Ship'), 'the shapes arrive');
assert.match(out.text, /^# Order flow$/m, 'the heading names the board');
assert.throws(() => visualFromDiagramFile('```board\n```\n'), (e) => e.code === 'not-text-diagram', 'a visual board is not converted');
const pu = visualFromDiagramFile('# Seq\n\n```plantuml\n@startuml\nAlice -> Bob: Hello\nBob --> Alice: Hi\n@enduml\n```\n');
assert.equal(diagramKind(pu.text), null, 'a PlantUML board becomes a visual board');
assert.ok(JSON.stringify(boardModel(parseBoardDoc(pu.text))).includes('Hello'), 'its messages arrive');
assert.throws(() => visualFromDiagramFile('```mermaid\npie\n  "a": 1\n```\n'), /Nothing to convert/, 'a diagram with no shapes says so');
assert.equal(out.dropsText, false, 'a file with only a heading and the diagram loses no text');
const rich = visualFromDiagramFile('# T\n\nSome prose.\n\n```mermaid\nflowchart TD\n  A --> B\n  click A callback\n```\n');
assert.equal(rich.dropsText, true, 'prose around the block is reported so the caller can warn');
assert.ok(rich.report.length >= 1, 'a construct the board cannot draw is reported');
const fm = visualFromDiagramFile('```mermaid\n---\ntitle: X\n---\nflowchart TD\n  A --> B\n```\n');
assert.equal(fm.report.length, 0, 'front matter inside the diagram is not an error');
console.log('board convert: ok');
assert.equal(visualFromDiagramFile('---\ntags: [x]\n---\n# T\n\n```mermaid\nflowchart TD\n  A --> B\n```\n').dropsText, true, 'front matter of the file is reported too');
assert.equal(visualFromDiagramFile('```mermaid\nflowchart TD\n  A --> B\n````\n\nProse after a longer closing fence.\n').dropsText, true, 'text after a longer closing fence is reported');
assert.throws(() => visualFromDiagramFile('```mermaid\npie\n```\n'), (e) => e.code === 'empty');

// the same readings, drawn as an Excalidraw scene (#465 phase 4)
import { excalidrawScene } from '../src/renderer/board-diagram-core.js';
for (const f of [file, '# Cls\n\n```plantuml\n@startuml\nclass A\nclass B\nA --> B\n@enduml\n```\n']) {
  const ex = visualFromDiagramFile(f, { to: 'excalidraw' });
  assert.equal(diagramKind(ex.text), 'excalidraw', 'the result is an Excalidraw board');
  const sc = excalidrawScene(ex.text);
  assert.ok(sc.valid && sc.elements.length >= 2, 'the scene holds the shapes');
  assert.equal(ex.text.match(/^#[ \t]+(.+)$/m)?.[1], f.match(/^#[ \t]+(.+)$/m)?.[1], 'the heading is kept');
}
assert.ok(excalidrawScene(visualFromDiagramFile(file, { to: 'excalidraw' }).text).elements.some((e) => e.type === 'arrow'), 'connectors arrive as arrows');
assert.throws(() => visualFromDiagramFile('```board\n```\n', { to: 'excalidraw' }), (e) => e.code === 'not-text-diagram', 'a visual board is not converted');
assert.throws(() => visualFromDiagramFile('# Seq\n\n```plantuml\n@startuml\nAlice -> Bob: Hello\n@enduml\n```\n', { to: 'excalidraw' }), (e) => e.code === 'sequence-excalidraw', 'a sequence diagram is not drawn as Excalidraw (messages would overlap)');
console.log('board convert (excalidraw): ok');
const loop = visualFromDiagramFile('# L\n\n```mermaid\nflowchart LR\n  A -->|yes| B\n  A -->|no| B\n  A -->|retry| A\n```\n', { to: 'excalidraw' });
assert.ok(loop.report.some((r) => /itself/.test(r.reason)) && loop.report.some((r) => /overlap/.test(r.reason)), 'self and parallel connectors are reported, not lost silently');
console.log('board convert (connectors): ok');
