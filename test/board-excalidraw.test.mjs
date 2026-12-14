// Folio — Excalidraw boards (#465): the file format (a ```excalidraw block holding the scene as JSON) and the real window
// (the editor loads on first use, draws a stored scene, keeps edits in the block, exports SVG and PNG).
import assert from 'node:assert/strict';
import fsSync from 'node:fs';
import path from 'node:path';
import { diagramKind, diagramSource, excalidrawScene, excalidrawText, newDiagramDoc, withDiagramSource } from '../src/renderer/board-diagram-core.js';
import { workspace, runApp, open, errors } from './harness.mjs';

let n = 0; const ok = (m) => { n++; console.log('ok', m); };
// 1 the format
const doc = newDiagramDoc('excalidraw', 'Sketch');
assert.equal(diagramKind(doc), 'excalidraw'); assert.match(doc, /^# Sketch/); assert.deepEqual(excalidrawScene(doc).elements, []);
const rect = { id: 'r1', type: 'rectangle', x: 10, y: 20, width: 100, height: 50, version: 1 };
const gone = { id: 'r2', type: 'ellipse', x: 0, y: 0, width: 5, height: 5, isDeleted: true };
const src = excalidrawText({ elements: [rect, gone], appState: { viewBackgroundColor: '#fff' }, files: {} });
assert.equal(src.split('\n').filter((l) => l.startsWith('  {')).length, 1, 'one element per line, deleted ones left out');
const next = withDiagramSource(doc, src, 'excalidraw');
assert.equal(withDiagramSource(next, excalidrawText(excalidrawScene(next)), 'excalidraw'), next, 'the scene round-trips byte for byte');
assert.deepEqual(excalidrawScene(next).elements, [rect]); assert.match(next, /^# Sketch/);
assert.equal(excalidrawScene('# x\n\n```excalidraw\nnot json\n```\n').valid, false, 'a broken block reads as an empty scene');
assert.equal(diagramKind('```board\na: rect "A"\n```'), null);
ok('the Excalidraw block round-trips and keeps the rest of the file');
// 2 the real window
const w = workspace('board-excalidraw', 47397);
fsSync.mkdirSync(path.join(w.ws, 'diagrams'), { recursive: true });
fsSync.writeFileSync(path.join(w.ws, 'diagrams/Sketch.board.md'), next);
const probe = (expr, wait = 300) => ({ js: `(()=>{try{const v=(()=>{${expr}})();return v===undefined?null:v}catch(e){return 'ERR '+e.message}})()`, log: true, wait });
const steps = [{ wait: 2500 },
  { js: "document.querySelector('[data-file=\"diagrams\"], .tree-folder')?.click();1", wait: 300 },
  open('diagrams/Sketch.board.md'), { wait: 6000 },
  probe("return [!!document.querySelector('.excali-root .excalidraw'), !!document.querySelector('.excali-root canvas'), document.querySelector('.excali-surface')?.hidden === false]"),
  // a change made in the editor is saved into the block
  { js: "(()=>{const a=document.querySelector('.excali-root').excalidrawAPI;a.updateScene({elements:[...a.getSceneElements(),{id:'n1',type:'ellipse',x:200,y:200,width:80,height:60,angle:0,strokeColor:'#1e1e1e',backgroundColor:'transparent',fillStyle:'solid',strokeWidth:2,strokeStyle:'solid',roughness:1,opacity:100,groupIds:[],frameId:null,roundness:null,seed:7,version:1,versionNonce:7,isDeleted:false,boundElements:[],updated:1,link:null,locked:false,index:'a1'}]});return 1})()", wait: 2500 },
  { js: "document.querySelector('[data-act=svg]').click();1", wait: 1500 },
  { js: "document.querySelector('[data-act=png]').click();1", wait: 1500 },
  errors,
];
const r = await runApp(w, steps);
const [shown, errs] = [r.js[0], r.js.at(-1)];
assert.deepEqual(shown, [true, true, true], r.log.slice(-600)); ok('the editor loads and draws the stored scene');
assert.match(fsSync.readFileSync(path.join(w.out, 'Sketch.svg'), 'utf8'), /<svg/); assert.ok(fsSync.statSync(path.join(w.out, 'Sketch.png')).size > 200); ok('SVG and PNG export');
const saved = w.read('diagrams/Sketch.board.md'); assert.equal(excalidrawScene(saved).elements.length, 2, saved.slice(-1500)); assert.ok(excalidrawScene(saved).elements.some((e) => e.id === 'r1'), 'the stored element is kept'); assert.match(saved, /^# Sketch/); ok('a drawn shape is saved into the block, the rest of the file untouched');
assert.deepEqual(errs, []); ok('no errors in the window');
console.log(`\n${n} excalidraw board checks passed`);
