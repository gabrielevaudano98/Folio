// A tiny cube as glTF 2.0, made in the test (no binary fixture in the repo): .glb, a .gltf with its buffer inside, and one that points at a file beside it.
const P = [-1, -1, -1, 1, -1, -1, 1, 1, -1, -1, 1, -1, -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1];
const I = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6, 1, 2, 6, 1, 6, 5, 0, 4, 7, 0, 7, 3];
function binary() {
  const pos = Buffer.alloc(P.length * 4); P.forEach((v, i) => pos.writeFloatLE(v, i * 4));
  const idx = Buffer.alloc(I.length * 2); I.forEach((v, i) => idx.writeUInt16LE(v, i * 2));
  return { buf: Buffer.concat([pos, idx]), posLen: pos.length, idxLen: idx.length };
}
function json(uri) {
  const { buf, posLen, idxLen } = binary();
  return {
    asset: { version: '2.0', generator: 'folio-test' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.9, 0.2, 0.2, 1], metallicFactor: 0.1, roughnessFactor: 0.6 } }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 8, type: 'VEC3', min: [-1, -1, -1], max: [1, 1, 1] }, { bufferView: 1, componentType: 5123, count: 36, type: 'SCALAR' }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: posLen, target: 34962 }, { buffer: 0, byteOffset: posLen, byteLength: idxLen, target: 34963 }],
    buffers: [{ byteLength: buf.length, ...(uri ? { uri } : {}) }],
  };
}
const pad = (b, fill) => (b.length % 4 ? Buffer.concat([b, Buffer.alloc(4 - (b.length % 4), fill)]) : b);
export function cubeGlb() {
  const j = pad(Buffer.from(JSON.stringify(json(null))), 0x20), { buf } = binary(), bin = pad(buf, 0);
  const head = Buffer.alloc(12); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + j.length + 8 + bin.length, 8);
  const ch = (len, type) => { const h = Buffer.alloc(8); h.writeUInt32LE(len, 0); h.writeUInt32LE(type, 4); return h; };
  return Buffer.concat([head, ch(j.length, 0x4e4f534a), j, ch(bin.length, 0x004e4942), bin]);
}
export const cubeGltf = () => Buffer.from(JSON.stringify(json(`data:application/octet-stream;base64,${binary().buf.toString('base64')}`)));
export const cubeGltfExternal = () => Buffer.from(JSON.stringify(json('cube.bin')));
