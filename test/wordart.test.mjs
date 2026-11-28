// Folio WordArt test (#93): styled words render with the author palette, the format bar styles the selected words of a
// box being edited ([word]{color=… size=… glow=…}), effects and columns apply to a whole box, and nothing else changes.
import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path';
import { workspace, runApp, open, pick, errors, log, step } from './harness.mjs';

const w = workspace('wordart', 47643);
process.on('exit', () => fs.rmSync(w.tmp, { recursive: true, force: true })); // however the run ends
const deck = `---
marp: true
---

# A [styled]{color=blue size=40} title

::: box #t x=80 y=300 w=600 h=120
Make this word red
:::

::: box #b x=760 y=300 w=400 h=200
One two three four five six seven eight nine ten.

Eleven twelve thirteen.
:::

---

::: box #m x=80 y=80 w=600 h=120
[Alpha]{color=red} and [Beta]{size=30}
:::

::: box #g x=80 y=300 w=600 h=200 gradient=red,green,blue outline=<b>x</b>
- A [kept]{color=red} word
:::
`;
fs.writeFileSync(path.join(w.ws, 'Words.slides.md'), deck);
// set a control's value and fire change; values are plain words or numbers, checked, so the injected script stays fixed
const SAFE = /^[\w .=#,[\]-]*$/;
const change = (sel, v) => { assert(SAFE.test(sel) && /^[\w-]*$/.test(v), `unsafe test value ${sel} ${v}`); return `const e=document.querySelector('${sel}');e.value='${v}';e.dispatchEvent(new Event('change',{bubbles:true}))`; };
const r = await runApp(w, [
  { size: [1500, 950], wait: 1200 }, open('Words.slides.md'),
  log("(()=>{const s=document.querySelector('.sl-frame h1 .sl-span');const cs=getComputedStyle(s);const probe=document.createElement('i');probe.style.color='var(--content-blue)';s.closest('.slide').append(probe);const want=getComputedStyle(probe).color;probe.remove();return [s.textContent, cs.color===want, cs.color!==getComputedStyle(s.parentElement).color, cs.fontSize]})()"),
  // edit box #t, select "word", colour it red, size 48, glow
  step("document.querySelector('.sl-frame .sl-obj[data-id=t]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))", 700),
  step("const p=document.querySelector('.is-editing .ProseMirror p');const t=p.firstChild;p.closest('.ProseMirror').focus();getSelection().setBaseAndExtent(t,10,t,14)", 400),
  log("[document.querySelector('[data-tx-span=color]').disabled, getSelection().toString()]"),
  step(change('[data-tx-span=color]', 'red'), 400),
  step(change('[data-at=size]', '48'), 400),
  step(change('[data-tx-span=fx]', 'glow'), 400),
  log("(()=>{const s=document.querySelector('.is-editing .sl-span');return s?[s.textContent,s.dataset.slSpan,getComputedStyle(s).fontSize,getComputedStyle(s).textShadow!=='none']:null})()"),
  step("document.querySelector('.is-editing .ProseMirror').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))", 1200),
  // a whole box: the outline preset from the format bar, then columns from the Format pane
  pick('b'), step(change('[data-tx-span=fx]', 'outline'), 900),
  log("getComputedStyle(document.querySelector('.sl-frame .sl-obj[data-id=b]')).webkitTextStrokeWidth"),
  step("document.querySelector('[data-sl-format]').click()", 600),
  step(change('.sl-format [data-fk=columns]', '2'), 900),
  log("(()=>{const c=document.querySelector('.sl-frame .sl-obj[data-id=b] .sl-cols');return c?[getComputedStyle(c).columnCount,c.children.length]:null})()"),
  step(change('.sl-format [data-fk=tfx-gr-1]', 'green'), 300), step(change('.sl-format [data-fk=tfx-gr-2]', 'purple'), 900),
  log("[document.querySelector('.sl-frame .sl-obj[data-id=b]').classList.contains('has-tgrad'), getComputedStyle(document.querySelector('.sl-frame .sl-obj[data-id=b] .sl-cols p')).backgroundClip]"),
  // slide 2: a style over two styled words keeps each one's own keys; the size field shows the selected word's size
  step("document.querySelectorAll('.sl-thumb')[1].click()", 900),
  log("(()=>{const k=document.querySelector('.sl-frame .sl-obj[data-id=g] .sl-span');const li=k.closest('li');return [getComputedStyle(k).webkitTextFillColor!=='rgba(0, 0, 0, 0)', getComputedStyle(li).backgroundClip]})()"),
  step("document.querySelector('.sl-frame .sl-obj[data-id=m]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))", 700),
  step("const s=[...document.querySelectorAll('.is-editing .sl-span')];getSelection().setBaseAndExtent(s[1].firstChild,1,s[1].firstChild,3)", 400),
  log("document.querySelector('[data-at=size]').value"),
  step("const s=[...document.querySelectorAll('.is-editing .sl-span')];getSelection().setBaseAndExtent(s[0].firstChild,0,s[1].firstChild,4)", 400),
  step(change('[data-tx-span=fx]', 'glow'), 500),
  step("document.querySelector('.is-editing .ProseMirror').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))", 1200),
  // the Format pane: a bad value in the file never reaches the page; the middle gradient stop stays
  pick('g'), log("(()=>{const p=document.querySelector('.sl-format');return [!!p.querySelector('b'), p.querySelector('[data-fk=tfx-ol-c]').value]})()"),
  step(change('.sl-format [data-fk=tfx-gr-a]', '45'), 900),
  errors,
]);
console.log('\nwordart'); if (process.env.DEBUG) console.log(JSON.stringify(r.js));
assert.deepEqual(r.js.at(-1), [], r.log.slice(-2500));
const [styled, picked, live, stroke, cols, grad, inGrad, spanSize, pane] = r.js;
assert.deepEqual(styled, ['styled', true, true, '40px']); console.log('  ✓ [word]{color=blue size=40} renders in the author palette (--content-blue) at its own size');
assert.deepEqual(picked, [false, 'word']); console.log('  ✓ selecting words in a box being edited turns on Word colour');
assert.deepEqual(live, ['word', 'color=red size=48 glow=yellow,10', '48px', true]); console.log('  ✓ Word colour, Size and Effect style the selected words, live');
const text = w.read('Words.slides.md');
assert.match(text, /\n::: box #t x=80 y=300 w=600 h=120\nMake this \[word\]\{color=red size=48 glow=yellow,10\} red\n:::\n/); console.log('  ✓ the words are written as [word]{color=red size=48 glow=yellow,10}');
assert.equal(stroke, '2px'); assert.deepEqual(cols, ['2', 2]); assert.deepEqual(grad, [true, 'text']);
assert.match(text, /\n::: box #b x=760 y=300 w=400 h=200 outline=gray,2 columns=2 gradient=green,purple\n/); console.log('  ✓ an effect, columns and a gradient fill apply to a whole box as attributes');
// the whole file after the edits: exactly these lines changed, nothing else
const expected = deck.replace('Make this word red', 'Make this [word]{color=red size=48 glow=yellow,10} red')
  .replace('::: box #b x=760 y=300 w=400 h=200\n', '::: box #b x=760 y=300 w=400 h=200 outline=gray,2 columns=2 gradient=green,purple\n')
  .replace('[Alpha]{color=red} and [Beta]{size=30}', '[Alpha]{color=red glow=yellow,10} [and]{glow=yellow,10} [Beta]{size=30 glow=yellow,10}')
  .replace('gradient=red,green,blue outline=<b>x</b>', 'gradient=red,green,blue,45 outline=<b>x</b>');
assert.equal(text, expected); console.log('  ✓ everything else in the file is unchanged');
assert.deepEqual(inGrad, [true, 'text']); console.log('  ✓ in a box with a gradient fill, list items take the gradient and a coloured word keeps its colour');
assert.equal(spanSize, '30'); console.log('  ✓ the Size field shows the selected word\'s own size');
assert.match(text, /\n\[Alpha\]\{color=red glow=yellow,10\} \[and\]\{glow=yellow,10\} \[Beta\]\{size=30 glow=yellow,10\}\n/); console.log('  ✓ an effect over two styled words keeps each word\'s own colour and size');
assert.deepEqual(pane, [false, '']); console.log('  ✓ a value in the file that is not a colour is not put into the Format pane');
assert.match(text, /^::: box #g x=80 y=300 w=600 h=200 gradient=red,green,blue,45 outline=<b>x<\/b>$/m); console.log('  ✓ changing the gradient angle keeps its middle stop');
