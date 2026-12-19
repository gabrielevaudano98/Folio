// #503: a connector label wider than the gap between two shapes must be drawn above the shapes, not under them
import assert from 'node:assert/strict';
import { loadBoard } from '../src/renderer/board-doc.js';
import { renderBoardSvg } from '../src/renderer/board-render.js';

const code = '```board\na: rect "A" @0,0\nb: rect "B" @150,0\na -> b "HTTPS and more"\n```\n';
const svg = renderBoardSvg(loadBoard(code).model, {});
const at = (s) => svg.lastIndexOf(s);
assert.ok(at('HTTPS and more') > at('>B</tspan>'), 'the label comes after the last shape in the markup');
assert.equal(svg.split('class="b-elabel-bg"').length - 1, 1, 'one label box');
console.log('  ✓ connector labels are drawn above the shapes (export)');
