// AI Writer in the code view: what the adapter captures (the paragraph by Markdown's own boundaries, a selection to the end of
// a line, no code), and where the answer goes. CodeMirror's state runs without a window, so the view here is a thin stand-in.
import assert from 'node:assert/strict';
import { EditorState } from '@codemirror/state';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { codeWriter, aiWriterField } from '../src/renderer/write-ai-code.js';
import { LIMITS } from '../src/renderer/write-ai.js';

console.log('\nAI Writer (code view)');
function setup(text, sel) {
  const view = {
    state: EditorState.create({ doc: text, selection: sel, extensions: [markdown({ base: markdownLanguage }), aiWriterField] }),
    dispatch(spec) { this.state = this.state.update(spec).state; }, focus() {}, coordsAtPos: () => null,
  };
  return { view, w: codeWriter(view) };
}
const cap = (text, sel, action = 'rewrite') => setup(text, sel).w.capture(action);
const cursor = (text, needle) => ({ anchor: text.indexOf(needle) + 1 });

{ // a paragraph is its own block: not the heading above it, not the list items around it
  const doc = '# Heading\nParagraph one\ncontinues here.\n\n- First item\n- Second item\n- Third item\n\n> A quote\n> over two lines\n\nTail.\n';
  assert.equal(cap(doc, cursor(doc, 'Paragraph one')).text, 'Paragraph one\ncontinues here.', 'a heading is not part of the paragraph below it; a multi-line paragraph stays whole');
  assert.equal(cap(doc, cursor(doc, 'continues')).text, 'Paragraph one\ncontinues here.');
  assert.equal(cap(doc, cursor(doc, 'Second item')).text, 'Second item', 'one list item, not its neighbours');
  assert.equal(cap(doc, cursor(doc, 'First item')).text, 'First item');
  assert.equal(cap(doc, cursor(doc, 'Heading')).text, '# Heading', 'a heading on its own');
  assert.equal(cap(doc, cursor(doc, 'Tail')).text, 'Tail.');
  assert.match(cap(doc, cursor(doc, 'A quote')).text, /^A quote\n> over two lines$/);
  const { view, w } = setup(doc, cursor(doc, 'Second item')); w.capture('rewrite'); w.mount({}); assert.ok(w.check());
  assert.ok(w.apply('2nd')); assert.equal(view.state.doc.toString(), doc.replace('Second item', '2nd'), 'only that item is replaced');
  console.log('  ok the text is the paragraph, list item or heading at the cursor, by Markdown block boundaries');
}
{ // fences: only a real fence line counts; backticks in the info string make it prose
  const prose = 'Intro line\n```not `a` fence\nstill the same paragraph\n';
  const c = cap(prose, cursor(prose, 'Intro')); assert.ok(c && /still the same paragraph/.test(c.text), 'a line that only starts with backticks is not a fence');
  const code = 'Before\n\n```js\nlet a = 1;\n\nlet b = 2;\n```\n\nAfter\n';
  assert.equal(cap(code, cursor(code, 'let a')), null, 'code is not rewritten');
  assert.equal(cap(code, { anchor: code.indexOf('Before'), head: code.indexOf('After') + 3 }), null, 'a selection across a fence is refused');
  assert.equal(cap(code, cursor(code, 'After')).text, 'After');
  const indented = '- item\n\n  ```\n  code\n  ```\n';
  assert.equal(cap(indented, { anchor: 0, head: indented.length - 1 }), null, 'a fence indented inside a list is a fence too');
  console.log('  ok fences are read as Markdown reads them, and code is left alone');
}
{ // a long run of blank lines without a fence is refused by size before any pattern runs over it, and is quick
  const big = 'a' + '\n'.repeat(LIMITS.text + 4000) + 'b';
  const t0 = Date.now(); const c = cap(big, { anchor: 0, head: big.length }); const ms = Date.now() - t0;
  assert.deepEqual(c, { tooLong: true }); assert.ok(ms < 200, `refused in ${ms} ms`);
  const blanks = 'x' + '\n'.repeat(11000) + 'y'; const t1 = Date.now(); const cb = cap(blanks, { anchor: 0, head: blanks.length }); assert.ok(Date.now() - t1 < 200, 'many blank lines under the limit are matched on one line at a time'); assert.ok(cb && !cb.tooLong, 'a blank-heavy selection under the limit is accepted');
  console.log('  ok an oversized or blank-heavy selection does not stall');
}
{ // a selection that ends at the start of the next line stops at the end of the line before it
  const doc = 'First line.\nSecond line.\nThird line.\n';
  const { view, w } = setup(doc, { anchor: 0, head: doc.indexOf('Third') });
  const c = w.capture('rewrite'); assert.equal(c.text, 'First line.\nSecond line.');
  assert.equal(c.after.startsWith('\nThird'), true, 'the text after starts at the line end, not after the next line start');
  w.mount({}); assert.ok(w.apply('Done.')); assert.equal(view.state.doc.toString(), 'Done.\nThird line.\n', 'the line break after the selection stays');
  const s2 = setup(doc, { anchor: 0, head: doc.indexOf('Third') }); s2.w.capture('continue'); s2.w.mount({}); assert.ok(s2.w.apply('More.', { insert: true }));
  assert.equal(s2.view.state.doc.toString(), 'First line.\nSecond line.\n\nMore.\nThird line.\n', 'a continuation goes after the second line, not into the third');
  assert.equal(cap('\n\n', { anchor: 0, head: 1 }), null, 'a selection of only a line break is nothing to work on');
  const st = setup(doc, { anchor: 0, head: doc.indexOf('Third') }); st.w.capture('rewrite'); st.w.mount({ nodeType: 1 });
  assert.equal(st.view.state.field(aiWriterField).lineEnd, doc.indexOf('\nThird'), 'the panel sits under the second line');
  console.log('  ok a selection ending at the start of a line is anchored on the line before');
}
{ // a selection that spans prose and an indented code block is refused; a Setext heading is a block of its own
  const d1 = 'Prose before.\n\n    indented code\n\nProse after.\n';
  assert.equal(cap(d1, { anchor: 0, head: d1.length - 1 }), null, 'indented code between the ends');
  const d2 = 'Title line\n==========\nBody paragraph.\n';
  assert.equal(cap(d2, cursor(d2, 'Title')).text, 'Title line\n==========', 'the underline belongs to the heading, the body paragraph does not');
  assert.equal(cap(d2, cursor(d2, 'Body')).text, 'Body paragraph.');
  console.log('  ok indented code inside a selection and Setext headings');
}
console.log('AI Writer (code view): all passed');
