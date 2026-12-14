// Ink (#442): a pen stroke becomes a free path; "ink to shape" turns rough lines, triangles, rectangles and ovals into clean objects. The text it writes parses back into the same object.
import assert from 'node:assert/strict';
import { recognizeStroke, inkBlock } from '../src/renderer/slides-ink.js';
import { parseDeck } from '../src/renderer/slides-core.js';
const ok = (m) => console.log('  ✓ ' + m);
const jitter = (i) => ((i * 7) % 5) - 2;
const walk = (pts, n = 10) => { const out = []; for (let k = 0; k < pts.length - 1; k++) for (let t = 0; t < 1; t += 1 / n) out.push([pts[k][0] + (pts[k + 1][0] - pts[k][0]) * t + jitter(out.length), pts[k][1] + (pts[k + 1][1] - pts[k][1]) * t + jitter(out.length + 3)]); return out; };
console.log('ink');
{
  const line = walk([[10, 20], [300, 140]]);
  assert.equal(recognizeStroke(line).kind, 'line');
  const tri = walk([[200, 50], [300, 200], [100, 200], [205, 54]]); assert.deepEqual([recognizeStroke(tri).kind, recognizeStroke(tri).type], ['shape', 'triangle']);
  const rect = walk([[100, 100], [300, 100], [300, 220], [100, 220], [103, 104]]); assert.equal(recognizeStroke(rect).type, 'rect');
  const oval = [...Array(48)].map((_, i) => [200 + 100 * Math.cos(i / 46 * Math.PI * 2) + jitter(i), 150 + 60 * Math.sin(i / 46 * Math.PI * 2) + jitter(i + 1)]); assert.equal(recognizeStroke(oval).type, 'ellipse');
  const wave = [...Array(30)].map((_, i) => [i * 10, 50 * Math.sin(i / 3)]); assert.equal(recognizeStroke(wave).kind, 'path');
  const caret = walk([[100, 200], [150, 100], [200, 200]]); assert.deepEqual([recognizeStroke(caret).kind, recognizeStroke(caret).closed], ['path', false], 'a narrow open V stays open');
  assert.equal(recognizeStroke([[5, 5], [6, 6]]), null, 'a dot is nothing');
  ok('a rough line, triangle, rectangle and oval are recognised; a wavy stroke stays a path; a dot is dropped');
}
{
  const rect = walk([[100, 100], [300, 100], [300, 220], [100, 220], [103, 104]]);
  const wave = [...Array(30)].map((_, i) => [40 + i * 10, 200 + 50 * Math.sin(i / 3)]);
  const text = ['---\nmarp: true\n---\n\n# Ink\n', inkBlock('shape-1', rect, { shape: true, color: '#c00', width: 6 }), inkBlock('path-1', wave, { color: '#112233' }), inkBlock('line-1', walk([[10, 20], [300, 140]]), { shape: true })].join('\n');
  const deck = parseDeck(text); const o = deck.slides[0].objects;
  assert.deepEqual(o.map((x) => x.kind), ['shape', 'path', 'line']);
  assert.equal(o[0].attrs.type, 'rect'); assert.equal(o[0].attrs.stroke, '#c00'); assert.equal(o[0].attrs.border, '6'); assert.equal(o[0].attrs.fill, 'none');
  assert.equal(o[1].attrs.stroke, '#112233'); assert.ok(o[1].attrs.points.split(' ').length >= 3);
  ok('ink blocks parse back as a stroked shape, a pen path and a line');
}
{
  assert.match(inkBlock('p', [[0, 0], [50, 40], [90, 10]], { color: 'red;x' }), /stroke=#111111/, 'a colour that is not a hex value falls back to the default');
  assert.equal(inkBlock('p', [[1, 1]]), null);
  ok('a bad colour never reaches the file; a single point writes nothing');
}
{ // a triangle pointing down cannot be a shape (the shape always points up): it stays a path
  const down = (() => { const a = [[100, 100], [300, 100], [200, 250], [103, 104]]; const out = []; for (let k = 0; k < 3; k++) for (let t = 0; t < 1; t += 0.1) out.push([a[k][0] + (a[k + 1][0] - a[k][0]) * t, a[k][1] + (a[k + 1][1] - a[k][1]) * t]); out.push([103, 104]); return out; })();
  assert.equal(recognizeStroke(down).kind, 'path');
  ok('a downward triangle stays a path');
}
