// Folio — background removal for slide pictures (#95): consent-gated download of the model and its runtime through the
// shared installer (ADR 0005: pinned address, SHA-256, size shown), and the engine process that runs it (matting-worker.js).
// The window sends the picture as model input and gets a mask back; it saves the new picture with fs:save-image, so the
// original is never changed and every path still goes through assets.js and notes.resolve.
import path from 'node:path';
import { COMPONENTS } from './features/catalog.js';

export const MATTING_IDS = ['onnx-runtime-web', 'u2netp-matting'];
const IDLE_MS = 60_000, CALL_MS = 120_000, SIZE = 320;

export function createMatting({ installer, h, utilityProcess, workerPath, send = () => {}, env = process.env, idleMs = IDLE_MS, callMs = CALL_MS, components = COMPONENTS }) {
  let child = null, seq = 0, idle = null;
  const pending = new Map();
  const stop = () => { clearTimeout(idle); child?.kill(); child = null; };
  /** stops the engine and waits until it has exited, so its files are not in use when they are removed */
  async function stopAndWait() {
    const c = child; if (!c) return;
    await new Promise((resolve) => { const t = setTimeout(resolve, 5000); c.once?.('exit', () => { clearTimeout(t); resolve(); }); stop(); });
  }
  function start() {
    if (child) return child;
    const opts = { ortDir: path.join(installer.pathOf('onnx-runtime-web'), 'ort'), modelPath: path.join(installer.pathOf('u2netp-matting'), 'u2netp.onnx') };
    const c = utilityProcess.fork(workerPath, [], { serviceName: 'Folio background removal', stdio: 'pipe', env: { ...env, FOLIO_MATTING: JSON.stringify(opts) }, execArgv: ['--max-old-space-size=1024'] });
    c.on('message', (m) => {
      const p = pending.get(m?.id); if (!p) return;
      pending.delete(m.id); clearTimeout(p.timer);
      if (m.ok) p.resolve(m.value); else p.reject(new Error(m.error || 'Background removal failed.'));
      arm();
    });
    c.on('exit', () => { if (child === c) child = null; for (const [id, p] of pending) if (p.child === c) { clearTimeout(p.timer); pending.delete(id); p.reject(new Error('The background removal engine stopped. Try again.')); } }); // only this engine's calls: a newer engine keeps its own
    child = c; return c;
  }
  const arm = () => { clearTimeout(idle); if (!pending.size) { idle = setTimeout(stop, idleMs); idle.unref?.(); } };

  /** what the confirmation dialog shows: names, licences, sizes, and where the files come from */
  async function state() {
    const st = await installer.statuses(MATTING_IDS);
    const parts = MATTING_IDS.map((id) => {
      const c = components[id], f = c.files[0];
      return { id, name: c.name, license: c.license, licenseUrl: c.licenseUrl, url: f.url, sha256: f.sha256, bytes: f.bytes, state: st[id].state, done: st[id].done };
    });
    return { ready: parts.every((p) => p.state === 'ready'), bytes: parts.reduce((n, p) => n + p.bytes, 0), parts };
  }
  /** consent is the person's explicit yes: the app never fetches the model on its own */
  async function install(consent) {
    if (consent !== true) throw new Error('Confirm the download first.');
    try { await installer.install(MATTING_IDS); } catch (e) { if (!e.cancelled) throw e; }
    stop(); send('matting:progress', {});
    return state();
  }
  /** model input (Float32 CHW 1x3x320x320) → model output (Float32, 320x320) */
  async function run(input) {
    if (!(await state()).ready) throw new Error('Download the background removal model first.');
    const buf = input instanceof ArrayBuffer ? input : ArrayBuffer.isView(input) ? input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength) : null;
    if (!buf || buf.byteLength !== 3 * SIZE * SIZE * 4) throw new Error('Not a picture the model can read.');
    const c = start(); clearTimeout(idle);
    const id = ++seq;
    const out = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error('Background removal took too long and was stopped.')); stop(); }, callMs);
      pending.set(id, { resolve, reject, timer, child: c });
      c.postMessage({ id, input: new Float32Array(buf) });
    });
    return new Float32Array(out);
  }
  async function remove() { await stopAndWait(); for (const id of MATTING_IDS) await installer.uninstall(id); return state(); }

  h('matting:state', state);
  h('matting:install', (consent) => install(consent));
  h('matting:cancel', async () => { installer.cancel(); return true; });
  h('matting:run', (input) => run(input));
  h('matting:remove', remove);
  return { state, install, run, stop };
}
