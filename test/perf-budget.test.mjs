// Performance budgets on a long page (#90): the costs that were removed must not come back. Bounds sit about twice
// above what a 4-core CI runner measures now and below what it measured before the fixes (scripts/perf.mjs gives the
// full numbers; docs/performance/budget.md keeps the table).
import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path';
import { workspace, runApp } from './harness.mjs';

const w = workspace('perfbudget', 47697);
for (let i = 0; i < 200; i++) fs.writeFileSync(path.join(w.ws, `Note ${i}.md`), `# Note ${i}\n\nText with a [[Note ${(i + 1) % 200}]] link.\n`);
const block = (i) => `## Section ${i}\n\nA paragraph with **bold**, *italic*, \`code\` and a [link](https://example.com) number ${i}.\n\n- item one\n- item two\n  - nested ${i}\n\n| a | b | c |\n|---|---|---|\n| ${i} | x | y |\n\n\`\`\`js\nconst n${i} = ${i} * 2;\n\`\`\`\n`;
fs.writeFileSync(path.join(w.ws, 'Long page.md'), '# Long page\n\n' + Array.from({ length: 400 }, (_, i) => block(i)).join('\n'));
const observe = "window.__lt=[];new PerformanceObserver((l)=>{for(const e of l.getEntries())window.__lt.push(Math.round(e.duration))}).observe({type:'longtask',buffered:true});1";
const take = (label) => ({ js: `(()=>{const v={action:'${label}',longest:Math.max(0,...window.__lt),over50:window.__lt.length};window.__lt=[];return v})()`, log: true, wait: 50 });
const steps = [
  { size: [1400, 900], wait: 800 },
  { js: observe, wait: 200 }, take('startup'),
  { js: "document.querySelector('[data-file=\"Long page.md\"]').click();1", wait: 2500 }, take('open'),
  { js: "({large: !!document.querySelector('.rich-large .ProseMirror')})", log: true, wait: 10 },
  { js: "(()=>{const e=document.querySelector('.ProseMirror');e.focus();let i=0;const t=setInterval(()=>{document.execCommand('insertText',false,'x');if(++i>=40)clearInterval(t)},60);return 1})()", wait: 3500 }, take('typing'),
  { js: "(()=>{let s=document.querySelector('.ProseMirror');while(s&&!(s.scrollHeight>s.clientHeight+10&&/(auto|scroll)/.test(getComputedStyle(s).overflowY)))s=s.parentElement;let y=0;const t=setInterval(()=>{y+=300;if(s)s.scrollTop=y},16);setTimeout(()=>clearInterval(t),1500);return 1})()", wait: 2000 }, take('scroll'),
  // highlighting is per touched block: an edited code block is highlighted again, the others keep theirs
  { js: "(()=>{const ed=document.querySelector('.ProseMirror').editor;let at=null;ed.state.doc.descendants((n,p)=>{if(at==null&&n.type.name==='codeBlock')at=p;return at==null});ed.commands.insertContentAt(at+1,'return ');return 1})()", wait: 300 },
  { js: "(()=>{const pre=[...document.querySelectorAll('.ProseMirror pre')];const kw=(el)=>[...el.querySelectorAll('[class*=hljs-keyword]')].map((s)=>s.textContent);return {hl:[kw(pre[0]),kw(pre[1]),pre.length]}})()", log: true, wait: 10 },
  // a code block turned into a paragraph keeps no colours
  { js: "(()=>{const ed=document.querySelector('.ProseMirror').editor;let at=null;ed.state.doc.descendants((n,p)=>{if(at==null&&n.type.name==='codeBlock')at=p;return at==null});ed.chain().setTextSelection(at+2).setParagraph().run();return 1})()", wait: 300 },
  { js: "({unhl:[document.querySelectorAll('.ProseMirror p [class*=hljs-]').length,document.querySelectorAll('.ProseMirror pre').length]})", log: true, wait: 10 },
  { js: "window.__folioRun('palette');1", wait: 800 }, take('palette'),
  { js: "document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));1", wait: 300 },
  { js: "window.__folioRun('quick-open')||1", wait: 1000 }, take('quick open'),
];
const r = await runApp(w, steps, {}, 180000);
const by = Object.fromEntries(r.js.filter((x) => x?.action).map((x) => [x.action, x]));
console.log('performance budgets on a 400-section page');
console.log('  ' + JSON.stringify(by));
let passed = 0; const ok = (m) => { passed++; console.log(`  ✓ ${m}`); };
assert.equal(r.js.find((x) => x && 'large' in x)?.large, true, 'a page this long lays out only what is on screen (rich-large)');
ok('a 400-section page turns on content-visibility before its first layout');
const hl = r.js.find((x) => x && 'hl' in x).hl;
assert.deepEqual([hl[0], hl[1], hl[2]], [['return', 'const'], ['const'], 400], JSON.stringify(hl));
ok('an edit re-highlights the code block it touched and leaves the other 399 highlighted');
const unhl = r.js.find((x) => x && 'unhl' in x).unhl;
assert.deepEqual(unhl, [0, 399], JSON.stringify(unhl));
ok('a code block turned into a paragraph loses its highlighting');
// before: 300–353 ms per key (a full reflow plus two document walks); a count of keys over 50 ms sits on the line and is noise
assert.ok(by.typing.longest <= 150, `typing: longest key ${by.typing.longest} ms (budget 150)`);
ok(`typing 40 keys: longest ${by.typing.longest} ms (budget 150; it was 300–353)`);
// before: 255–318 ms scrolling, 230–248 ms opening the palette, 234–369 ms quick open (the preview rendered the whole page)
for (const [k, max] of [['scroll', 200], ['palette', 160], ['quick open', 200]]) assert.ok(by[k].longest <= max, `${k}: longest task ${by[k].longest} ms (budget ${max})`);
ok(`scroll ${by.scroll.longest} ms, palette ${by.palette.longest} ms, quick open ${by['quick open'].longest} ms: under 200, 160 and 200`);
assert.ok(by.open.longest <= 300, `open: longest task ${by.open.longest} ms (budget 300)`);
ok(`opening the page: longest task ${by.open.longest} ms (budget 300; it was 330–415)`);
console.log(`\n${passed} performance checks passed`);
