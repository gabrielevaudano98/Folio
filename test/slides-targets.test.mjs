// Which elements an animation moves (src/renderer/slides-targets.js), shared by the live show (slides-present.js) and the
// video export page (video-render.js): `animate: body` finds the filled template placeholder, `by=paragraph` splits
// numbered lists too, in the slide's body and in a shape's text.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';
import { targetsOf } from '../src/renderer/slides-targets.js';
import { targetsOf as liveTargetsOf } from '../src/renderer/slides-present.js';

const doc = new Window().document;
const sec = (html) => { const s = doc.createElement('section'); s.innerHTML = html; return s; };
const names = (els) => els.map((e) => e.tagName.toLowerCase() + ':' + e.textContent.trim());
console.log('\nslide build targets');

{ // template slide: the outer .sl-body is empty, the text is in the placeholder
  const s = sec('<div class="sl-body has-ph"></div><div class="sl-phs"><div class="sl-ph sl-ph-title"><h1>T</h1></div><div class="sl-ph sl-ph-body"><p>A</p><ol><li>one</li><li>two</li></ol></div></div>');
  const whole = targetsOf(s, {}, { target: 'body' });
  assert.equal(whole.length, 1); assert(whole[0].classList.contains('sl-ph-body'), 'the animation moves the filled placeholder, not the empty body');
  assert.deepEqual(names(targetsOf(s, {}, { target: 'body', by: 'paragraph' })), ['p:A', 'li:one', 'li:two']);
  console.log('  ok: animate: body on a template slide moves the populated placeholder; by=paragraph finds its paragraphs and numbered items');
}
{ // no template: .sl-body; an empty placeholder never wins over it
  const s = sec('<div class="sl-body"><p>X</p><ol><li>1</li></ol></div><div class="sl-phs"><div class="sl-ph sl-ph-body"></div></div>');
  assert(targetsOf(s, {}, { target: 'body' })[0].classList.contains('sl-body'));
  assert.deepEqual(names(targetsOf(s, {}, { target: 'body', by: 'paragraph' })), ['p:X', 'li:1']);
  assert.deepEqual(targetsOf(sec('<div class="sl-placed"></div>'), {}, { target: 'body' }), []);
  console.log('  ok: without a filled placeholder the slide body is used, and a slide without text has no body target');
}
{ // a Zoom preview inside the slide holds a whole slide of its own
  const s = sec('<div class="sl-body"><p>Outer</p><div class="sl-zoom-view"><div class="sl-body has-ph"></div><div class="sl-phs"><div class="sl-ph sl-ph-body"><p>Inner</p></div></div></div></div>');
  const t = targetsOf(s, {}, { target: 'body' });
  assert.equal(t.length, 1); assert.equal(t[0].textContent.trim().startsWith('Outer'), true, 'the outer slide text, not the preview\'s placeholder');
  console.log('  ok: a nested Zoom preview\'s placeholder is never the body target');
}
{ // shape text: ol items build one at a time, as ul items do
  const s = sec('<div class="sl-placed"><div data-obj="0"><div class="sl-obj-text"><p>P</p><ol><li>a</li><li>b</li></ol></div></div><div data-obj="1"><ol><li>c</li></ol></div></div>');
  const slide = { objects: [{ id: 'x' }, { id: 'y' }] };
  assert.deepEqual(names(targetsOf(s, slide, { target: 'x', by: 'paragraph' })), ['p:P', 'li:a', 'li:b']);
  assert.deepEqual(names(targetsOf(s, slide, { target: 'y', by: 'paragraph' })), ['li:c']);
  console.log('  ok: by=paragraph on shape text includes ordered-list items');
}
{ // the live show and the video export page share the one resolver
  assert.equal(liveTargetsOf, targetsOf);
  const video = fs.readFileSync(new URL('../src/renderer/video-render.js', import.meta.url), 'utf8');
  assert.match(video, /import \{[^}]*\btargetsOf\b[^}]*\} from '\.\/slides-targets\.js'/);
  assert.doesNotMatch(video, /sl-ph-body|\.sl-body/, 'the video page picks no targets of its own');
  console.log('  ok: slides-present.js and video-render.js both use slides-targets.js');
}
