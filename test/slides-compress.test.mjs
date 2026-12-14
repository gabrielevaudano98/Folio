// Folio — compress picture and artistic effects (#441): the size maths, the saved name, and that every effect preset is a
// value the picture's `adjust` attribute understands (it becomes CSS filters and survives a slides-md round trip).
import assert from 'node:assert/strict';
import { canCompress, fitSize, compressedName, ART_PRESETS } from '../src/renderer/slides-compress.js';
import { adjustCss, scanObjects, setObjectAttrs } from '../src/renderer/slides-objects.js';

assert.deepEqual(fitSize(4000, 3000), [1920, 1440]); assert.deepEqual(fitSize(3000, 4000), [1440, 1920]);
assert.deepEqual(fitSize(800, 600), [800, 600], 'a small picture is never enlarged'); assert.deepEqual(fitSize(0, 0), [0, 0]);
assert.deepEqual(fitSize(10000, 1), [1920, 1], 'the short side never drops below 1 px');
console.log('  ✓ pictures are reduced to a longer side of 1920 px and never enlarged');

assert.equal(compressedName('Photo.JPG', 'jpg'), 'Photo-small.jpg'); assert.equal(compressedName('a-small.png', 'jpg'), 'a-small.jpg', 'compressing twice does not stack suffixes'); assert.equal(compressedName('', 'png'), 'picture-small.png');
console.log('  ✓ the compressed copy gets its own name');
assert.ok(canCompress('a.PNG') && canCompress('x/b.jpeg') && canCompress('c.webp?v=1'));
assert.ok(!canCompress('https://example.com/a.png') && !canCompress('http://x/b.jpg'), 'a web picture is never fetched by compression');
assert.ok(canCompress('file:///w/a.png') && !canCompress('C:\\w\\a.png'), 'local file addresses are fine');
assert.ok(!canCompress('anim.gif') && !canCompress('logo.svg') && !canCompress(''), 'animated and vector pictures are left alone');
console.log('  ✓ GIF and SVG pictures are never flattened');

for (const [k, v] of Object.entries(ART_PRESETS)) {
  if (v === null) { assert.equal(k, 'none'); continue; }
  const css = adjustCss(v);
  assert.equal(css.length, v.split(',').length, `every part of "${k}" is a known filter`);
}
console.log('  ✓ every effect preset is made of filters the picture understands');

const base = '![](a.png){#p1 x=10 y=20 w=300 h=200}\n';
const set = setObjectAttrs(base, 0, { adjust: ART_PRESETS.sepia });
assert.equal(scanObjects(set)[0].attrs.adjust, ART_PRESETS.sepia, set);
assert.equal(scanObjects(setObjectAttrs(set, 0, { adjust: null }))[0].attrs.adjust, undefined, 'None removes the effect');
console.log('  ✓ an effect is written to the slides file and None removes it');

// compressImage with a fake page: smaller copy is saved beside the originating note; nothing is saved when it is not smaller
const mk = (size, type) => ({ size, type, arrayBuffer: async () => new ArrayBuffer(size) });
const run = async (srcBytes, outBytes, alpha, src = 'a.png') => {
  const saved = [];
  globalThis.fetch = async () => ({ blob: async () => mk(srcBytes, 'image/png') });
  globalThis.createImageBitmap = async () => ({ width: 4000, height: 3000, close() {} });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ drawImage() {}, getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(alpha ? [0, 0, 0, 0] : [0, 0, 0, 255]) }) }), toBlob: (cb, type) => cb(mk(outBytes, type)) }) };
  const ctx = { getPath: () => 'n.slides.md', workspace: () => '/w', dataUrl: async (s) => s, saveAssetFor: async (note, name, bytes, ws) => { saved.push([note, name, bytes.length, ws]); return '.asset/' + name; } };
  const { compressImage } = await import('../src/renderer/slides-compress.js');
  return { r: await compressImage(ctx, src, 'Photo.png'), saved };
};
let o = await run(500000, 80000, false);
assert.deepEqual(o.saved, [['n.slides.md', 'Photo-small.jpg', 80000, '/w']]); assert.equal(o.r.path, '.asset/Photo-small.jpg'); assert.deepEqual([o.r.before, o.r.after], [500000, 80000]);
o = await run(500000, 80000, true); assert.equal(o.saved[0][1], 'Photo-small.png', 'transparency keeps PNG');
o = await run(50000, 80000, false); assert.equal(o.r, null); assert.equal(o.saved.length, 0, 'a copy that is not smaller is not saved');
o = await run(500000, 80000, false, 'anim.gif'); assert.equal(o.r, null); assert.equal(o.saved.length, 0, 'a GIF is left alone');
console.log('  ✓ compressImage saves a smaller copy beside its note, keeps transparency, and saves nothing otherwise');
