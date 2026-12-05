// Folio — the background-removal engine, run as an Electron utilityProcess (never in the main process or the window).
// Loads the downloaded ONNX Runtime Web (WASM build for Node) and the model once, then answers { id, input } with { id, ok, value }.
// It never reads a picture or any file but the two it is given: the window sends the model's input as numbers.
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const cfg = JSON.parse(process.env.FOLIO_MATTING || '{}');
let loading = null; // one load at a time: calls that arrive while it runs share it
function load() {
  return (loading ||= (async () => {
    const dist = path.join(cfg.ortDir, 'dist');
    const ort = createRequire(path.join(dist, 'x.js'))(path.join(dist, 'ort.wasm.min.js')); // self-contained, no other package needed
    ort.env.wasm.numThreads = 1; ort.env.wasm.proxy = false;
    ort.env.wasm.wasmPaths = pathToFileURL(dist + path.sep).href;
    return { ort, s: await ort.InferenceSession.create(cfg.modelPath, { executionProviders: ['wasm'] }) };
  })().catch((e) => { loading = null; throw e; }));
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
