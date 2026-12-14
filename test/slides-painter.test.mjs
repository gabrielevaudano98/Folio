// Folio — format painter and animation painter (#438): what is copied, what is cleared, and that animations land on the right objects.
import assert from 'node:assert/strict';
import { formatPatch, animationsOf, paintAnimations, FORMAT_KEYS } from '../src/renderer/slides-painter.js';
import { parseAnim, animText, setAnimations } from '../src/renderer/slides-motion.js';
import { scanObjects, setMany } from '../src/renderer/slides-objects.js';

const from = { fill: '#f2f2f2', radius: '12', shadow: 'soft', x: '10', y: '20', w: '300', h: '200', src: 'a.png', id: 'a' };
const p = formatPatch(from);
assert.equal(p.fill, '#f2f2f2'); assert.equal(p.radius, '12'); assert.equal(p.shadow, 'soft');
for (const k of ['x', 'y', 'w', 'h', 'src', 'id', 'rotate', 'z', 'group', 'lock', 'link']) assert.ok(!(k in p), `${k} is never painted`);
assert.equal(p.border, null, 'a look the source lacks is cleared on the target');
console.log('  ✓ the format painter copies the look, clears what the source lacks, and never touches position, size or content');

const doc = '::: box #a x=10 y=10 w=100 h=100 fill=#f2f2f2 radius=12 shadow=soft\nA\n:::\n\n::: box #b x=200 y=10 w=100 h=100 fill=#111 border=3\nB\n:::\n';
const objs = scanObjects(doc); const painted = setMany(doc, [[1, formatPatch(objs[0].attrs)]]);
const b = scanObjects(painted)[1].attrs;
assert.deepEqual([b.fill, b.radius, b.shadow, b.border, b.x, b.w], ['#f2f2f2', '12', 'soft', undefined, '200', '100'], JSON.stringify(b));
console.log('  ✓ painting one box with another is written to the slides file');

const list = ['#a fade-in', '#a pulse click 1s', '#b fly-in-up', 'body appear by=paragraph'].map(parseAnim);
const got = animationsOf(list, 'a'); assert.equal(got.length, 2); assert.ok(got.every((a) => !('target' in a)));
const out = paintAnimations(list, ['b', 'c'], got);
assert.deepEqual(out.map((a) => a.target), ['a', 'a', 'body', 'b', 'b', 'c', 'c'], 'b loses its own and takes a\'s; others keep their place');
assert.equal(animText(out[3]), '#b fade-in'); assert.equal(animText(out[4]), '#b pulse 1s');
const chunk = setAnimations('# Slide\n', out);
assert.ok(chunk.includes('animate: #c pulse 1s'), chunk);
assert.deepEqual(paintAnimations(list, ['b'], []).map((a) => a.target), ['a', 'a', 'body'], 'copying "no animation" removes the target\'s');
console.log('  ✓ the animation painter replaces the target\'s animations with copies of the source\'s and keeps the rest');

assert.ok(FORMAT_KEYS.length === new Set(FORMAT_KEYS).size, 'no key twice');

// a comment that mixes directives keeps the others when its animations are replaced
{
  const { setAnimations } = await import('../src/renderer/slides-motion.js');
  const out = setAnimations('# A\n\n<!--\ntransition: fade\nanimate: #b fly-in-up\n-->\n', []);
  assert.ok(out.includes('transition: fade') && !out.includes('animate'), 'the transition stays, the replaced animation goes');
}
console.log('  ✓ replacing animations keeps the other directives of a mixed comment');
{
  const { setAnimations } = await import('../src/renderer/slides-motion.js');
  const note = '# A\n\n<!--\nanimate: this is my speaker note\nremember to smile\n-->\n';
  assert.equal(setAnimations(note, []).trim(), note.trim(), 'a speaker note that starts with animate: is not an animation');
  const blank = '# A\n\n<!--\nanimate: x\n\nmaster\n-->\n'; assert.equal(setAnimations(blank, []).trim(), blank.trim(), 'a comment with a blank line is a note to the reader');
  assert.ok(!setAnimations('# A\n\n<!-- _animate: #b fly-in-up -->\n', []).includes('animate'), '_animate: lines are replaced too');
  const keep = setAnimations('# A\n\n<!--\ntransition:   fade\nanimate: #b fly-in-up\n-->\n', []);
  assert.ok(keep.includes('transition:   fade'), 'the other directive keeps its own spacing');
}
console.log('  ✓ notes and untouched directives are kept as written');
{
  const fsx = await import('node:fs');
  const list = (f) => fsx.readFileSync(new URL('../src/renderer/' + f, import.meta.url), 'utf8').match(/const DIRECTIVES = (\[.*?\]);/)[1];
  assert.equal(list('slides-motion.js'), list('slides-core.js'), 'the motion writer knows the same directives as the reader');
}
console.log('  ✓ the motion writer and the reader share one directive list');
