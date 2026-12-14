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
assert.throws(() => visualFromDiagramFile('```plantuml\nA -> B\n```\n'), /Only a Mermaid/, 'PlantUML is not handled here');
assert.throws(() => visualFromDiagramFile('```mermaid\npie\n  "a": 1\n```\n'), /Nothing to convert/, 'a diagram with no shapes says so');
assert.equal(diagramKind(file), 'mermaid', 'the source text is not touched by converting');
console.log('board convert: ok');
