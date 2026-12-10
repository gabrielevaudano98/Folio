// Slides → Insert → 3D model: a .glb is copied into .asset, a poster PNG of the default view is written beside it, the object
// is a `::: model` line, turning the model and choosing "Use this view" writes orbit= and a new poster, and the PowerPoint
// and PNG exports carry the poster. A .gltf that needs other files is refused with a message and nothing is added.
import fs from 'node:fs'; import path from 'node:path';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { PNG } from 'pngjs';
import { workspace, runApp, errors, log } from './harness.mjs';
import { cubeGlb, cubeGltfExternal } from './glb-fixture.mjs';

console.log('\nslides: insert a 3D model');
const menu = (label) => {
  if (!/^[\w .…]+$/.test(label)) throw new Error('Unexpected menu label: ' + label); // only plain words go into the page script
  return `[...document.querySelectorAll('#menu .menu-item')].find((b) => b.textContent.trim() === '${label}').click();1`;
};
const deck = '---\nmarp: true\n---\n\n# Model\n\nText.\n\n---\n\n# Two\n';
process.on('exit', () => { for (const x of [w, w2]) if (x) fs.rmSync(x.tmp, { recursive: true, force: true }); }); // removed when the process ends, pass or fail
const w = workspace('model', 47694); fs.writeFileSync(path.join(w.ws, 'Model.slides.md'), deck);
const glb = path.join(w.tmp, 'Cube.glb'); fs.writeFileSync(glb, cubeGlb());
const open = { js: "document.querySelector('[data-file=\"Model.slides.md\"]').click();1", wait: 2200 };
const live = "(() => { const m = document.querySelector('.sl-frame .sl-model'); return m ? [m.classList.contains('is-live'), m.classList.contains('is-failed'), m.querySelector('.sl-model-note')?.textContent || ''] : null; })()";

const r1 = await runApp(w, [
  { size: [1500, 950], wait: 1200 }, open,
  { js: "document.querySelector('[data-sl=insert]').click();1", wait: 300 }, { js: menu('3D model…'), wait: 5000 },
  log(live, 2500),
  // turn the model (what a drag does), keep the view: orbit= and a new poster
  { js: "document.querySelector('.sl-frame .sl-model').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));1", wait: 600 },
  log("!!document.querySelector('.sl-frame .sl-model.is-orbiting .sl-model-bar')", 100),
  { js: "document.querySelector('.sl-frame .sl-model').__model.setOrbit({ az: 100, el: 30, dist: 1 });1", wait: 500 },
  { js: "document.querySelector('.sl-frame .sl-model [data-mv=save]').click();1", wait: 2500 },
  log("document.querySelector('.sl-frame .sl-model')?.dataset.orbit || null", 100),
  { js: "window.__folioRun('export-pptx');1", wait: 7000 },
  { js: "window.__folioRun('export-png');1", wait: 6000 },
  // presenting: the viewer is draggable, a click on it does not change slide, Reset view returns to the saved view
  { js: "window.__folioRun('present');1", wait: 3500 },
  log("(() => { const m = document.querySelector('.presenter .sl-model'); return [m?.classList.contains('is-live'), m?.classList.contains('is-interactive'), !!m?.querySelector('[data-mv=reset]'), document.querySelector('.pr-bar').textContent]; })()", 100),
  { js: "(() => { const m = document.querySelector('.presenter .sl-model'); m.__model.setOrbit({ az: -50, el: 5, dist: 2 }); const c = m.querySelector('canvas'); c.dispatchEvent(new MouseEvent('click', { bubbles: true })); c.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 100 })); return 1; })()", wait: 400 },
  log("(() => { const m = document.querySelector('.presenter .sl-model'); const before = m.__model.getOrbit(); m.querySelector('[data-mv=reset]').click(); const after = m.__model.getOrbit(); return [document.querySelector('.pr-bar').textContent, before.az.toFixed(0), after.az.toFixed(0), after.el.toFixed(0), after.dist.toFixed(1)]; })()", 300),
  // keyboard: the viewer is a tab stop, arrows turn it, + and - zoom, and its box is a group so the controls inside stay reachable
  log("(() => { const m = document.querySelector('.presenter .sl-model'); const c = m.querySelector('canvas'); const a = m.__model.getOrbit(); c.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })); const b = m.__model.getOrbit(); c.dispatchEvent(new KeyboardEvent('keydown', { key: '-', bubbles: true, cancelable: true })); const z = m.__model.getOrbit(); c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true })); return [m.getAttribute('role'), c.tabIndex, Math.round(b.az - a.az), z.dist > b.dist, Math.round(m.__model.getOrbit().az)]; })()", 300),
  errors,
], { FOLIO_PICK_MODEL: glb, FOLIO_SOFT_GL: '1' });

const [state, orbiting, orbitAttr, shown, presented, keys, errs] = r1.js;
assert.deepEqual(errs, [], r1.log.slice(-3000));
const text = w.read('Model.slides.md');
const m = text.match(/^::: model #model-1 src=(\.asset\/[0-9a-f]{8}-Cube\.glb) poster=(\.asset\/[0-9a-f]{8}-Cube-view\.png) x=\d+ y=\d+ w=640 h=420 orbit=100,30,1 :::$/m);
assert(m, text);
console.log('  ✓ Insert, 3D model adds a model line; "Use this view" keeps the new view (orbit=) and a new poster');
const assetDir = path.join(w.ws, '.asset');
const files = fs.readdirSync(assetDir).filter((f) => !f.startsWith('.'));
assert(files.includes(path.basename(m[1])), files.join(','));
assert.deepEqual(fs.readFileSync(path.join(w.ws, m[1])), cubeGlb()); console.log('  ✓ the .glb is copied into .asset unchanged');
const posters = files.filter((f) => /^[0-9a-f]{8}-Cube-poster\.png$/.test(f));
const pngOf = (f) => PNG.sync.read(fs.readFileSync(path.join(assetDir, f)));
// FOLIO_SOFT_GL gives the app software WebGL, so the viewer must mount; only the viewer's own "3D is not available" note excuses its absence
const noGl = !!state && state[1] && /3D is not available/.test(state[2]);
assert(noGl || (state && state[0]), 'the viewer did not mount: ' + JSON.stringify(state));
const webgl = !noGl;
if (webgl) {
  assert.equal(posters.length, 1, files.join(',')); const p0 = pngOf(posters[0]); assert.deepEqual([p0.width, p0.height], [1280, 840]);
  const pv = pngOf(path.basename(m[2])); assert.deepEqual([pv.width, pv.height], [1280, 840]);
  const opaque = (p) => { let n = 0; for (let i = 3; i < p.data.length; i += 4) if (p.data[i] > 200) n++; return n; };
  assert(opaque(p0) > 20000 && opaque(pv) > 20000, 'the cube is drawn in both pictures');
  assert(!fs.readFileSync(path.join(assetDir, posters[0])).equals(fs.readFileSync(path.join(w.ws, m[2]))), 'the turned view is a different picture');
  console.log('  ✓ a PNG poster of the default view is written to .asset when the model is inserted, and another for the saved view');
  assert.deepEqual(state, [true, false, ''], 'the viewer draws the model on the slide'); assert.equal(orbiting, true); assert.equal(orbitAttr, '100,30,1');
  console.log('  ✓ the live viewer shows over the poster; double-click opens "Use this view / Reset view"');
  assert.deepEqual(shown, [true, true, true, '1 / 2']); assert.deepEqual(presented, ['1 / 2', '-50', '100', '30', '1.0']);
  assert.equal(keys[0], 'group'); assert.equal(keys[1], 0); assert.equal(keys[2], 5); assert.equal(keys[3], true); assert.equal(keys[4], 100, 'Home returns to the saved view');
  console.log('  ✓ the viewer is keyboard-operable: arrows turn, minus zooms out, Home resets');
  console.log('  ✓ presenting: drag and wheel belong to the model, a click does not change slide, Reset view returns to the saved view');
} else console.log('  - WebGL is not available here: ' + JSON.stringify(state));

const pptx = await JSZip.loadAsync(fs.readFileSync(path.join(w.out, 'Model.pptx')));
const media = Object.keys(pptx.files).filter((f) => /^ppt\/media\/.*\.png$/.test(f));
if (webgl) {
  const view = fs.readFileSync(path.join(w.ws, m[2]));
  const same = await Promise.all(media.map(async (f) => Buffer.from(await pptx.file(f).async('uint8array')).equals(view)));
  assert(same.some(Boolean), `the PowerPoint file embeds the saved poster (${media.join(', ')})`);
  console.log('  ✓ PowerPoint export embeds the poster picture');
  const shot = fs.readdirSync(w.out).find((f) => fs.statSync(path.join(w.out, f)).isDirectory());
  const png = PNG.sync.read(fs.readFileSync(path.join(w.out, shot, fs.readdirSync(path.join(w.out, shot))[0])));
  let dark = 0; for (let y = 200; y < 600; y++) for (let x = 200; x < 900; x++) { const i = 4 * (png.width * y + x); if (png.data[i] - png.data[i + 1] > 50) dark++; } // reddish: the cube
  assert(dark > 500, `the exported slide picture shows the cube (${dark} reddish pixels)`); console.log('  ✓ PNG export draws the poster where the model is');
}

// a .gltf that points at another file is refused with a message and adds nothing
var w2 = workspace('model2', 47695); fs.writeFileSync(path.join(w2.ws, 'Model.slides.md'), deck);
const ext = path.join(w2.tmp, 'Cube.gltf'); fs.writeFileSync(ext, cubeGltfExternal());
const r2 = await runApp(w2, [
  { size: [1500, 950], wait: 1200 }, open,
  { js: "document.querySelector('[data-sl=insert]').click();1", wait: 300 }, { js: menu('3D model…'), wait: 1500 },
  log('window.__folioToasts || []', 100), errors,
], { FOLIO_PICK_MODEL: ext });
assert.deepEqual(r2.js[1], [], r2.log.slice(-2000));
assert(r2.js[0].some((t) => /needs other files/.test(t)), JSON.stringify(r2.js[0]));
assert.equal(w2.read('Model.slides.md'), deck); assert(!fs.existsSync(path.join(w2.ws, '.asset')) || !fs.readdirSync(path.join(w2.ws, '.asset')).some((f) => /Cube/.test(f)));
console.log('  ✓ a .gltf that needs other files is refused with a clear message; the deck and .asset stay as they were');

