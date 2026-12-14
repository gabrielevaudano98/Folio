// Compare decks (#443): slides are matched one by one against another deck or a history version.
import assert from 'node:assert/strict';
import { compareDecks, lineChanges } from '../src/renderer/slides-compare.js';
const ok = (m) => console.log('  ✓ ' + m);
const deck = (...s) => '---\nmarp: true\n---\n\n' + s.join('\n\n---\n\n') + '\n';
const A = deck('# Intro\n\nHello', '# Plan\n\n- one\n- two', '# Budget\n\nTotals 100', '# End\n\nThanks');
console.log('compare');
{
  const r = compareDecks(A, A);
  assert.ok(r.identical); assert.equal(r.same, 4); ok('the same deck is identical');
}
{
  const B = deck('# Intro\n\nHello', '# Plan\n\n- one\n- two\n- three', '# Budget\n\nTotals 100', '# End\n\nThanks');
  const r = compareDecks(A, B); const c = r.rows.find((x) => x.status === 'changed');
  assert.equal(r.changed, 1); assert.equal(r.same, 3); assert.deepEqual(c.added, ['- three']); assert.deepEqual(c.removed, []); assert.equal(c.bTitle, 'Plan');
  ok('an edited slide is changed, with the lines that came and went');
}
{
  const B = deck('# Intro\n\nHello', '# Plan\n\n- one\n- two', '# New idea\n\nSomething else entirely', '# Budget\n\nTotals 100');
  const r = compareDecks(A, B);
  assert.deepEqual(r.rows.map((x) => x.status), ['same', 'same', 'added', 'same', 'removed']);
  assert.equal(r.added, 1); assert.equal(r.removed, 1); assert.equal(r.rows[4].aTitle, 'End');
  ok('a new slide is added, a missing one is removed, the order of the open deck leads');
}
{
  const B = deck('# Intro\n\nHello', '# Budget\n\nTotals 100', '# Plan\n\n- one\n- two', '# End\n\nThanks');
  const r = compareDecks(A, B);
  assert.equal(r.moved, 1); assert.equal(r.removed, 0); assert.equal(r.added, 0);
  ok('a slide that only changed place is moved, not added and removed');
}
{
  assert.deepEqual(lineChanges('a\nb\nb', 'b\nc'), { removed: ['a', 'b'], added: ['c'] });
  const r = compareDecks(deck('# A\n\nx'), deck('# A\n\nx', '# B\n\ny'));
  assert.deepEqual(r.rows.map((x) => x.status), ['same', 'added']);
  assert.equal(compareDecks('', deck('# A')).added, 1);
  ok('line changes count repeats; an empty other deck makes everything new');
}
{ // an edit after the last unchanged slide is one changed slide, not a missing one and a new one
  const r = compareDecks(deck('# Intro\n\nHi', '# Plan\n\n- one'), deck('# Intro\n\nHi', '# Plan\n\n- one\n- two'));
  assert.deepEqual(r.rows.map((x) => x.status), ['same', 'changed']); assert.deepEqual(r.rows[1].added, ['- two']);
  // reordered lines show up as removed and added
  const q = compareDecks(deck('# Plan\n\n- alpha\n- beta'), deck('# Plan\n\n- beta\n- alpha'));
  assert.equal(q.rows[0].status, 'changed'); assert.ok(q.rows[0].added.length && q.rows[0].removed.length);
  // a master directive is part of the slide
  assert.equal(compareDecks(deck('# A\n\nx'), deck('<!-- master -->\n# A\n\nx')).identical, false);
  ok('edits after the last anchor pair up; reordered lines are changes; master directives count');
}
