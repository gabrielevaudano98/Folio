// Folio — Mermaid and PlantUML boards in the real window (#424): a Mermaid board is drawn and edited, exports SVG and PNG,
// a PlantUML board offers the download first, a visual board still opens. (Format and renderer checks: board-diagram-core.test.mjs.)
import assert from 'node:assert/strict';
import fsSync from 'node:fs';
import path from 'node:path';
import { newDiagramDoc } from '../src/renderer/board-diagram-core.js';
import { workspace, runApp, open, errors } from './harness.mjs';

let n = 0; const ok = (m) => { n++; console.log('ok', m); };
const visual = '# V\n\n```board\na: rect "A"\n```\n';
// 4 the real window
const w = workspace('board-diagram', 47396);
fsSync.mkdirSync(path.join(w.ws, 'diagrams'), { recursive: true });
fsSync.writeFileSync(path.join(w.ws, 'diagrams/Flow.board.md'), newDiagramDoc('mermaid', 'Flow'));
fsSync.writeFileSync(path.join(w.ws, 'diagrams/Seq.board.md'), newDiagramDoc('plantuml', 'Seq'));
fsSync.writeFileSync(path.join(w.ws, 'diagrams/Vis.board.md'), visual);
const probe = (expr, wait = 300) => ({ js: `(()=>{try{const v=(()=>{${expr}})();return v===undefined?null:v}catch(e){return 'ERR '+e.message}})()`, log: true, wait });
const view = "document.querySelector('.diagram-view')";
const steps = [{ wait: 2500 },
  { js: "document.querySelector('[data-file=\"diagrams\"], .tree-folder')?.click();1", wait: 300 },
  open('diagrams/Flow.board.md'), { until: `!!${view}?.querySelector('img')`, settle: 200, wait: 10000 },
  probe(`return [!!${view}?.querySelector('img'), document.querySelector('.diagram-code')?.value.startsWith('flowchart')]`),
  // typing in the text redraws and saves into the file
  { js: "(()=>{const t=document.querySelector('.diagram-code');t.value='flowchart TD\\n  p --> q';t.dispatchEvent(new Event('input',{bubbles:true}));return 1})()", wait: 1500 },
  probe(`return !!${view}?.querySelector('img')`),
  { js: "document.querySelector('[data-act=png]').click();1", wait: 1500 },
  { js: "document.querySelector('[data-act=svg]').click();1", wait: 1000 },
  open('diagrams/Seq.board.md'), { until: `!!${view}?.querySelector('.diagram-consent button')`, settle: 200, wait: 10000 },
  probe(`return [${view}?.querySelector('.diagram-consent button')?.textContent || null, !!document.querySelector('.diagram-code')?.value.includes('@startuml')]`),
  open('diagrams/Vis.board.md'), { until: "!!document.querySelector('.surface-board .bd-main')?.offsetParent", settle: 300, wait: 10000 },
  probe(`return [!!document.querySelector('.surface-board .bd-main'), (document.querySelector('.diagram-surface')?.hidden ?? true), document.querySelector('.surface-board .bd-main')?.offsetParent !== null]`),
  errors,
];
const r = await runApp(w, steps);
const [drawn, redrawn, consent, vis, errs] = [r.js[0], r.js[1], r.js[2], r.js[3], r.js.at(-1)];
assert.deepEqual(drawn, [true, true], r.log.slice(-600)); ok('a Mermaid board is drawn from its text');
assert.equal(redrawn, true); assert.match(w.read('diagrams/Flow.board.md'), /```mermaid\nflowchart TD\n {2}p --> q\n```/); assert.match(w.read('diagrams/Flow.board.md'), /^# Flow/); ok('editing the text redraws and saves only the block');
assert.ok(fsSync.existsSync(path.join(w.out, 'Flow.png')) && fsSync.statSync(path.join(w.out, 'Flow.png')).size > 200, 'png exported'); assert.match(fsSync.readFileSync(path.join(w.out, 'Flow.svg'), 'utf8'), /<svg/); ok('SVG and PNG export');
assert.ok(consent[0] && /Download/i.test(consent[0]) && consent[1], JSON.stringify(consent)); ok('a PlantUML board offers the download first and keeps its text editable');
assert.deepEqual(vis, [true, true, true], JSON.stringify(vis)); ok('a visual board still opens on the canvas');
assert.deepEqual(errs, []); ok('no errors in the window');
console.log(`\n${n} board diagram checks passed`);
