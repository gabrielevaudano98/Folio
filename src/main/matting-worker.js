// Folio — the background-removal engine, run as an Electron utilityProcess (never in the main process or the window).
// Loads the downloaded ONNX Runtime Web (WASM build for Node) and the model once, then answers { id, input } with { id, ok, value }.
// It never reads a picture or any file but the two it is given: the window sends the model's input as numbers.
import { createRequire } from 'node:module';
import path from 'node:path';

const cfg = JSON.parse(process.env.FOLIO_MATTING || '{}');
let session = null;
async function load() {
  if (session) return session;
  const ort = createRequire(path.join(cfg.ortDir, 'dist', 'x.js'))(path.join(cfg.ortDir, 'dist', 'ort.node.min.js'));
  ort.env.wasm.numThreads = 1;
  session = { ort, s: await ort.InferenceSession.create(cfg.modelPath, { executionProviders: ['wasm'] }) };
  return session;
}
process.parentPort.on('message', async ({ data }) => {
  const { id, input } = data || {};
  try {
    const { ort, s } = await load();
    const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', new Float32Array(input), [1, 3, 320, 320]) });
    const first = out[s.outputNames[0]].data;
    process.parentPort.postMessage({ id, ok: true, value: Float32Array.from(first).buffer });
  } catch (e) { process.parentPort.postMessage({ id, ok: false, error: String(e?.message || e) }); }
});
