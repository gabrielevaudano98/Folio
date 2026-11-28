// Folio WordArt test (#93): styled words render with the author palette, the format bar styles the selected words of a
// box being edited ([word]{color=… size=… glow=…}), effects and columns apply to a whole box, and nothing else changes.
import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path';
import { workspace, runApp, open, pick, errors, log, step } from './harness.mjs';

const w = workspace('wordart', 47643);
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
  errors,
]);
console.log('\nwordart'); if (process.env.DEBUG) console.log(JSON.stringify(r.js));
assert.deepEqual(r.js.at(-1), [], r.log.slice(-2500));
const [styled, picked, live, stroke, cols, grad] = r.js;
assert.deepEqual(styled, ['styled', true, true, '40px']); console.log('  ✓ [word]{color=blue size=40} renders in the author palette (--content-blue) at its own size');
assert.deepEqual(picked, [false, 'word']); console.log('  ✓ selecting words in a box being edited turns on Word colour');
assert.deepEqual(live, ['word', 'color=red size=48 glow=yellow,10', '48px', true]); console.log('  ✓ Word colour, Size and Effect style the selected words, live');
const text = w.read('Words.slides.md');
assert.match(text, /\n::: box #t x=80 y=300 w=600 h=120\nMake this \[word\]\{color=red size=48 glow=yellow,10\} red\n:::\n/); console.log('  ✓ the words are written as [word]{color=red size=48 glow=yellow,10}');
assert.equal(stroke, '2px'); assert.deepEqual(cols, ['2', 2]); assert.deepEqual(grad, [true, 'text']);
assert.match(text, /\n::: box #b x=760 y=300 w=400 h=200 outline=gray,2 columns=2 gradient=green,purple\n/); console.log('  ✓ an effect, columns and a gradient fill apply to a whole box as attributes');
const strip = (t) => t.replace(/::: box #t[\s\S]*?\n:::\n/, '').replace(/^::: box #b .*$/m, '');
assert.equal(strip(text), strip(deck)); console.log('  ✓ everything else in the file is unchanged');
