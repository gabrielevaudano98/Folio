// Folio — the lines on a chat artifact card (#426): pure text in, a few plain lines out.
import assert from 'node:assert/strict';
import { kindOf, preview } from '../src/main/chat/artifact.js';

console.log('\nchat artifact cards');
let n = 0; const ok = (m) => { n++; console.log('  ✓ ' + m); };

assert.deepEqual(['a.md', 'a.slides.md', 'a.board.md', 'a.sheet.md', 'a.png', 'a.pdf', 'a.zip'].map(kindOf), ['note', 'slides', 'board', 'sheet', 'image', 'pdf', 'file']);
ok('the kind comes from the name');

const note = preview('Plan.md', '---\ntitle: x\n---\n<!-- hidden -->\n# Plan v2\n\nStart **here**, now.\n- [a link](http://x.test) one\n\n```js\ncode\n```\nlast');
assert.equal(note.title, 'Plan v2'); assert.deepEqual(note.lines, ['Start here, now.', 'a link one', 'code', 'last']);
ok('a page: its heading and first lines, markup and comments left out');

const deck = preview('D.slides.md', '---\ntheme: x\n---\n# One\n\ntext\n\n---\n\n## Two\n\n---\n\n# Three\n');
assert.equal(deck.count, 3); assert.deepEqual(deck.lines, ['1. One', '2. Two', '3. Three']);
ok('a deck: its slide count and titles');

const sheet = preview('T.sheet.md', '| Name | Qty |\n|------|-----|\n| Apple | 3 |\n| Pear | 5 |\n');
assert.equal(sheet.count, 3); assert.deepEqual(sheet.lines, ['Name · Qty', 'Apple · 3', 'Pear · 5']);
ok('a table: its first rows');

const diagram = preview('B.board.md', '# B\n\n```mermaid\nflowchart LR\n  A --> B\n```\n');
assert.deepEqual(diagram.lines, ['flowchart LR', 'A --> B']);
ok('a diagram board: the first lines of its source');

assert.deepEqual(preview('x.png', 'whatever'), { kind: 'image', title: '', lines: [], count: 0 });
assert.equal(preview('long.md', 'x'.repeat(500)).lines[0].length, 110);
ok('a picture has no lines, a long line is cut');

const odd = preview('Q.md', '# 2024 Q3 review\n\n***\n2024 numbers\n---\nreal');
assert.equal(odd.title, '2024 Q3 review'); assert.deepEqual(odd.lines, ['2024 numbers', 'real']);
const fenced = preview('F.slides.md', '# A\n\n```\n---\n```\n\n***\n\n# B\n');
assert.equal(fenced.count, 2);
assert.deepEqual(preview('E.sheet.md', '| a \\| b | c |\n|--|--|\n').lines, ['a | b · c']);
assert.deepEqual(preview('H.md', '# H\n\n<!--\nsecret\n-->\nshown').lines, ['shown']);
assert.deepEqual(preview('I.md', 'Visible <!--\nsecret\n--> more\n%%hidden%% tail').lines, ['Visible more', 'tail']);
assert.equal(preview('T.slides.md', '# A\n```\n~~~\n---\n~~~\n```\n---\n# B').count, 2);
assert.deepEqual(preview('J.md', '# H\n<!-- hidden --!>\nshown\nProgress: 20%%\nNext steps').lines, ['shown', 'Progress: 20%%', 'Next steps']);
ok('numbers stay, rules are not lines, fences hold their dashes, escaped pipes stay in the cell');
assert.deepEqual(preview('K.md', 'Seen\n<!-- cut by the read limit\nsecret').lines, ['Seen']);
const t0 = Date.now(); preview('L.md', '<!---->'.repeat(8571) + 'end'); assert.ok(Date.now() - t0 < 200, 'many comments stay linear');
ok('a comment cut by the read limit is dropped, many comments stay fast');

console.log(`\n${n} chat artifact checks passed`);
