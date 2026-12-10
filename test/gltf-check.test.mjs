// 3D models: which files Insert → 3D model accepts (a .glb, or a .gltf with everything inside) and the scene camera maths.
import assert from 'node:assert/strict';
import { checkModel, MAX_MODEL_BYTES } from '../src/main/gltf-check.js';
import { parseOrbit, formatOrbit, orbitOffset, offsetOrbit, DEFAULT_ORBIT, modelName, sameOrbit } from '../src/renderer/slides-model-core.js';
import { cubeGlb, cubeGltf, cubeGltfExternal } from './glb-fixture.mjs';

console.log('\n3D models: file check and view');
assert.deepEqual(checkModel('cube.glb', cubeGlb()), { ok: true });
assert.deepEqual(checkModel('Cube.GLTF', cubeGltf()), { ok: true });
console.log('  ✓ a .glb and a .gltf with its data inside are accepted');
assert.equal(checkModel('cube.gltf', cubeGltfExternal()).code, 'external');
assert.equal(checkModel('x.gltf', Buffer.from(JSON.stringify({ asset: { version: '2.0' }, images: [{ uri: 'https://example.com/a.png' }] }))).code, 'external');
assert.equal(checkModel('x.gltf', Buffer.from(JSON.stringify({ asset: { version: '2.0' }, images: [{ uri: 'tex/a.png' }] }))).code, 'external');
console.log('  ✓ a .gltf that points at another file or a web address is refused');
assert.equal(checkModel('x.glb', Buffer.from('not a model at all, just text')).code, 'not-glb');
assert.equal(checkModel('x.gltf', Buffer.from('{ nope')).code, 'not-gltf');
assert.equal(checkModel('x.gltf', Buffer.from('{"asset":{"version":"1.0"}}')).code, 'not-gltf');
assert.equal(checkModel('x.glb', Buffer.alloc(0)).code, 'empty');
assert.equal(checkModel('x.obj', Buffer.from('v 0 0 0')).code, 'ext');
assert.equal(checkModel('x.gltf', Buffer.from(JSON.stringify({ asset: { version: '2.0' }, extensionsRequired: ['KHR_draco_mesh_compression'] }))).code, 'compressed');
assert.equal(checkModel('x.glb', Buffer.alloc(MAX_MODEL_BYTES + 1)).code, 'too-big');
console.log('  ✓ broken, empty, wrong-type and compressed files are refused with a reason');

assert.deepEqual(parseOrbit('30,15,1'), { az: 30, el: 15, dist: 1 });
assert.deepEqual(parseOrbit(undefined), DEFAULT_ORBIT); assert.deepEqual(parseOrbit('a,b,c'), DEFAULT_ORBIT); assert.deepEqual(parseOrbit('1,2'), DEFAULT_ORBIT);
assert.deepEqual(parseOrbit('200,120,0'), { az: -160, el: 89, dist: 0.05 });
assert.equal(formatOrbit({ az: 30.04, el: -10, dist: 0.5 }), '30,-10,0.5'); assert.equal(formatOrbit(parseOrbit('45.55,10,2.345')), '45.5,10,2.35');
assert(sameOrbit({ az: 30, el: 15, dist: 1 }, DEFAULT_ORBIT));
for (const o of [{ az: 30, el: 15, dist: 1 }, { az: -120, el: -40, dist: 2.5 }, { az: 0, el: 0, dist: 0.5 }]) {
  const back = offsetOrbit(orbitOffset(o)); assert(Math.abs(back.az - o.az) < 1e-9 && Math.abs(back.el - o.el) < 1e-9 && Math.abs(back.dist - o.dist) < 1e-9, JSON.stringify(o));
}
assert.deepEqual(Object.values(orbitOffset({ az: 0, el: 0, dist: 1 })).map((v) => Math.round(v * 1e6) / 1e6), [0, 0, 1]);
console.log('  ✓ orbit=az,el,dist reads, writes and converts to a camera position and back');
assert.equal(modelName('.asset/1a2b3c4d-Robot%20Arm.glb'), 'Robot Arm');
console.log('  ✓ the placeholder name drops the hash and the extension');

{ // fields that must be lists are checked before anything is spread, so a hostile file cannot make the main process allocate or throw
  const bad = (field, value) => { const j = JSON.parse(cubeGltf().toString()); j[field] = value; return checkModel('x.gltf', Buffer.from(JSON.stringify(j))); };
  for (const f of ['buffers', 'images', 'extensionsUsed', 'extensionsRequired']) { assert.deepEqual(bad(f, 'x'), { ok: false, code: 'not-gltf' }); assert.deepEqual(bad(f, { a: 1 }), { ok: false, code: 'not-gltf' }); }
  console.log('  ✓ a glTF whose buffers, images or extension lists are not arrays is refused');
}
assert.equal(modelName('.asset/bad%E0%A4%A.glb'), 'bad%E0%A4%A'); console.log('  ✓ a stray % in a model name does not break drawing the slide');
