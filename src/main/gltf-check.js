// Folio — what a 3D model file must be before it goes into a deck: a .glb, or a .gltf whose buffers and pictures are inside it
// (data: addresses). A model that points at other files (a .bin next to it, textures in a folder, a web address) is refused, so
// a deck never depends on a file that was not copied with it and the viewer never has to fetch anything. Pure, shared with tests.
export const MAX_MODEL_BYTES = 60 * 1024 * 1024;
// compression the viewer has no decoder for; the file would open as an empty box
const UNSUPPORTED = ['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_texture_basisu'];

/** the glTF JSON of a .glb (first chunk) or a .gltf (whole file) */
function jsonOf(name, buf) {
  if (/\.glb$/i.test(name)) {
    if (buf.length < 20 || buf.readUInt32LE(0) !== 0x46546c67) return { error: 'not-glb' };
    if (buf.readUInt32LE(4) !== 2) return { error: 'version' };
    const len = buf.readUInt32LE(12), type = buf.readUInt32LE(16);
    if (type !== 0x4e4f534a || 20 + len > buf.length) return { error: 'not-glb' };
    try { return { json: JSON.parse(buf.subarray(20, 20 + len).toString('utf8')) }; } catch { return { error: 'not-glb' }; }
  }
  try { return { json: JSON.parse(buf.toString('utf8').replace(/^﻿/, '')) }; } catch { return { error: 'not-gltf' }; }
}

/** → { ok: true } or { ok: false, code } where code is one of: empty, too-big, ext, not-glb, not-gltf, version, external, compressed */
export function checkModel(name, buf) {
  if (!/\.(glb|gltf)$/i.test(String(name))) return { ok: false, code: 'ext' };
  if (!buf?.length) return { ok: false, code: 'empty' };
  if (buf.length > MAX_MODEL_BYTES) return { ok: false, code: 'too-big' };
  const { json, error } = jsonOf(String(name), buf); if (error) return { ok: false, code: error };
  if (!json || typeof json !== 'object' || !json.asset || String(json.asset.version || '')[0] !== '2') return { ok: false, code: /\.glb$/i.test(name) ? 'not-glb' : 'not-gltf' };
  for (const k of ['buffers', 'images', 'extensionsRequired', 'extensionsUsed']) if (json[k] != null && !Array.isArray(json[k])) return { ok: false, code: /\.glb$/i.test(name) ? 'not-glb' : 'not-gltf' };
  for (const x of [...(json.buffers || []), ...(json.images || [])]) if (x && x.uri != null && !/^data:/i.test(String(x.uri))) return { ok: false, code: 'external' };
  const needs = [...(json.extensionsRequired || []), ...(json.extensionsUsed || [])];
  if (needs.some((e) => UNSUPPORTED.includes(e))) return { ok: false, code: 'compressed' };
  return { ok: true };
}
