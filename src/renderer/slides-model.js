// Folio — 3D models on a slide: the viewer. This is the one file that imports three.js (MIT, bundled, no network), so
// esbuild puts it in its own chunk that loads only when a slide with a `::: model` object is drawn live or a model is inserted.
//   - loads a .glb or a self-contained .gltf from bytes the app already read from the open folder; nothing else is requested:
//     the loading manager refuses every address that is not data: or blob: (the pieces of the model itself)
//   - orbit by dragging, zoom with the wheel, reset view; no turning by itself when the person asks the system for less motion
//   - renders a PNG poster of the current view for the exports (PowerPoint, PDF, PNG and GIF show the poster)
import { WebGLRenderer, Scene, PerspectiveCamera, Box3, Sphere, LoadingManager, PMREMGenerator, DirectionalLight, SRGBColorSpace, ACESFilmicToneMapping, Mesh } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { DEFAULT_ORBIT, orbitOffset, offsetOrbit } from './slides-model-core.js';

const FOV = 40;
const reduced = () => document.documentElement.dataset.motion === 'reduce' || !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches; // the system setting or Settings → Appearance

/** the bytes behind a `data:` URL (what the app's file reader returns), as an ArrayBuffer */
export function bytesOfDataUrl(url) {
  const comma = String(url).indexOf(','); if (comma < 0) throw new Error('Not a data address.');
  const bin = atob(String(url).slice(comma + 1)); const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

/** a manager that allows only what is inside the model itself (data: and blob:), so a model can never make the app fetch anything */
function guardedManager() {
  const m = new LoadingManager();
  m.setURLModifier((url) => { if (/^(data|blob):/i.test(url)) return url; throw new Error('This model points to a file outside itself, which Folio does not load.'); });
  return m;
}

/** parse a model: an ArrayBuffer (.glb) or a string (.gltf with its data inside) → { root, center, radius } */
export async function parseModel(bytes) {
  const loader = new GLTFLoader(guardedManager());
  const gltf = await new Promise((res, rej) => loader.parse(bytes, '', res, (e) => rej(e instanceof Error ? e : new Error(String(e?.message || e)))));
  const root = gltf.scene || gltf.scenes?.[0]; if (!root) throw new Error('This file has no scene to show.');
  const box = new Box3().setFromObject(root); if (box.isEmpty()) throw new Error('This model is empty.');
  const sphere = box.getBoundingSphere(new Sphere());
  return { root, center: sphere.center.clone(), radius: Math.max(sphere.radius, 1e-6) };
}

/** the distance at which the model's bounding sphere fits both ways: FOV is vertical, the horizontal angle narrows with the box's aspect */
const fitDistance = (radius, aspect = 1) => { const v = (FOV * Math.PI) / 360, h = Math.atan(Math.tan(v) * (aspect > 0 ? aspect : 1)); return (radius / Math.sin(Math.min(v, h))) * 1.05; };
function stage(canvas, { alpha = true } = {}) {
  let renderer;
  try { renderer = new WebGLRenderer({ canvas, antialias: true, alpha, preserveDrawingBuffer: false, powerPreference: 'low-power' }); }
  catch { throw Object.assign(new Error('This computer cannot draw 3D (WebGL is not available).'), { code: 'webgl' }); }
  renderer.outputColorSpace = SRGBColorSpace; renderer.toneMapping = ACESFilmicToneMapping;
  const scene = new Scene();
  const pm = new PMREMGenerator(renderer); const env = pm.fromScene(new RoomEnvironment(), 0.04); scene.environment = env.texture; pm.dispose();
  const sun = new DirectionalLight(0xffffff, 1.2); sun.position.set(2, 4, 3); scene.add(sun);
  const camera = new PerspectiveCamera(FOV, 1, 0.01, 1000);
  return { renderer, scene, camera, env };
}
const MAX_ZOOM = 6; // how far out the person can zoom, as a multiple of the framing distance (a saved view may be farther)
function place(camera, controls, model, orbit) {
  const d = fitDistance(model.radius, camera.aspect); const o = orbitOffset({ ...DEFAULT_ORBIT, ...orbit });
  camera.near = model.radius / 100; const far = Math.max(MAX_ZOOM, Number({ ...DEFAULT_ORBIT, ...orbit }.dist) || 1); // a saved view (parseOrbit allows up to 20) must not be pulled back by the controls
  camera.far = Math.max(model.radius * 100, d * far + model.radius * 2); // the farthest the person can zoom out, and the whole model behind it
  camera.updateProjectionMatrix();
  camera.position.set(model.center.x + o.x * d, model.center.y + o.y * d, model.center.z + o.z * d);
  controls.target.copy(model.center); controls.minDistance = d * 0.15; controls.maxDistance = d * far; controls.update();
}
function disposeScene(scene, renderer, env) {
  scene.traverse((n) => { if (n instanceof Mesh) { n.geometry?.dispose(); for (const m of [].concat(n.material || [])) { for (const v of Object.values(m)) if (v?.isTexture) v.dispose(); m.dispose?.(); } } });
  env?.dispose(); renderer.dispose(); renderer.forceContextLoss?.();
}

/** a PNG of the model seen from `orbit`, at width × height pixels (transparent background) */
export async function renderPoster(bytes, { orbit = DEFAULT_ORBIT, width = 1280, height = 720 } = {}) {
  const model = await parseModel(bytes);
  const canvas = document.createElement('canvas'); canvas.width = Math.round(width); canvas.height = Math.round(height);
  const { renderer, scene, camera, env } = stage(canvas);
  try {
    renderer.setPixelRatio(1); renderer.setSize(canvas.width, canvas.height, false);
    camera.aspect = canvas.width / canvas.height; scene.add(model.root);
    const controls = new OrbitControls(camera, canvas); place(camera, controls, model, orbit); controls.dispose();
    renderer.render(scene, camera);
    return await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not make the picture of the model.'))), 'image/png')); // same task as the render: the buffer is still there
  } finally { disposeScene(scene, renderer, env); }
}

/**
 * Mount a live viewer in `el` (the object's box). Returns { dispose, getOrbit, reset, setOrbit, poster, setInteractive }.
 *   bytes      ArrayBuffer (.glb) or string (.gltf)
 *   orbit      the saved view, autorotate  turn slowly until the person drags (never with reduced motion)
 *   onChange   called when the person moved the view
 */
export async function mountModel(el, { bytes, orbit, autorotate = false, onChange = null }) {
  const model = await parseModel(bytes);
  const canvas = document.createElement('canvas'); canvas.className = 'sl-model-canvas'; canvas.tabIndex = -1;
  const parts = stage(canvas);
  const { renderer, scene, camera, env } = parts;
  scene.add(model.root);
  camera.aspect = (el.clientWidth || 1) / (el.clientHeight || 1); // framing depends on the box's shape
  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false; controls.enableDamping = false; controls.rotateSpeed = 0.8;
  const start = { ...DEFAULT_ORBIT, ...orbit };
  place(camera, controls, model, start);
  let spin = !!autorotate && !reduced(); controls.autoRotate = spin; controls.autoRotateSpeed = 1.6;
  // reduced motion asked for after the viewer mounted (system setting or Settings → Appearance): the turning stops and reset() no longer starts it
  const mq = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  const calm = () => { if (reduced()) { spin = false; controls.autoRotate = false; } };
  mq?.addEventListener?.('change', calm);
  const motionObs = typeof MutationObserver === 'function' ? new MutationObserver(calm) : null; motionObs?.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });
  el.append(canvas);
  let dead = false, raf = 0, moved = false, ticking = false;
  const size = () => {
    const w = el.clientWidth || 1, h = el.clientHeight || 1; const k = (el.getBoundingClientRect().width / w) || 1;
    renderer.setPixelRatio(Math.min(2, (globalThis.devicePixelRatio || 1) * k)); renderer.setSize(w, h, false);
    const keep = api ? api.getOrbit() : null; // the same view at the new shape of the box
    camera.aspect = w / h; camera.updateProjectionMatrix(); if (keep) place(camera, controls, model, keep); draw();
  };
  const draw = () => { if (!dead) renderer.render(scene, camera); };
  const tick = () => {
    raf = 0; if (dead) return;
    if (!el.isConnected) return api.dispose(); // the slide went away (another slide, the show ended): free the graphics memory
    if (controls.autoRotate) { ticking = true; try { controls.update(); } finally { ticking = false; } draw(); raf = requestAnimationFrame(tick); } else draw(); // update() fires `change`; `ticking` keeps that from starting a second loop
  };
  const wake = () => { if (!raf && !dead) raf = requestAnimationFrame(tick); };
  controls.addEventListener('start', () => { controls.autoRotate = false; moved = true; });
  controls.addEventListener('change', () => { if (!ticking) wake(); });
  controls.addEventListener('end', () => onChange?.(api.getOrbit()));
  // a removed slide is freed by events, not a timer: its parent changes, or it is cut loose with an ancestor and its size drops to 0
  const gone = () => { if (!el.isConnected) api.dispose(); };
  const ro = new ResizeObserver(() => { if (el.isConnected) size(); else api.dispose(); }); ro.observe(el);
  const gc = new MutationObserver(gone); if (el.parentNode) gc.observe(el.parentNode, { childList: true });
  const api = {
    get moved() { return moved; },
    /** the view now, as written in `orbit=` */
    getOrbit() { const d = fitDistance(model.radius, camera.aspect); const o = offsetOrbit({ x: camera.position.x - model.center.x, y: camera.position.y - model.center.y, z: camera.position.z - model.center.z }); return { az: o.az, el: o.el, dist: o.dist / d }; },
    setOrbit(o) { place(camera, controls, model, o); wake(); },
    /** keyboard turning: degrees around and up, and a distance factor (below 1 is closer) */
    nudge(dAz = 0, dEl = 0, zoom = 1) { controls.autoRotate = false; moved = true; const o = api.getOrbit(); api.setOrbit({ az: o.az + dAz, el: Math.max(-85, Math.min(85, o.el + dEl)), dist: Math.min(o.dist * zoom, Math.max(MAX_ZOOM, start?.dist || 0)) }); onChange?.(api.getOrbit()); },
    reset(o = start) { calm(); controls.autoRotate = spin; api.setOrbit(o); if (spin) wake(); },
    /** a PNG of what the camera sees now */
    poster({ width = 1280, height = 720 } = {}) {
      const prev = [renderer.getPixelRatio(), el.clientWidth, el.clientHeight];
      renderer.setPixelRatio(1); renderer.setSize(width, height, false); camera.aspect = width / height; camera.updateProjectionMatrix(); renderer.render(scene, camera);
      const p = new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not make the picture of the model.'))), 'image/png'));
      renderer.setPixelRatio(prev[0]); renderer.setSize(prev[1], prev[2], false); camera.aspect = prev[1] / prev[2]; camera.updateProjectionMatrix(); draw();
      return p;
    },
    dispose() { if (dead) return; dead = true; mq?.removeEventListener?.('change', calm); motionObs?.disconnect(); cancelAnimationFrame(raf); gc.disconnect(); ro.disconnect(); controls.dispose(); canvas.remove(); disposeScene(scene, renderer, env); },
  };
  size(); if (spin) wake();
  return api;
}

/** what parseModel and mountModel take, from the data: address the app returns for a file: a .gltf is text, a .glb is bytes */
export function modelInput(dataUrl, src) { const buf = bytesOfDataUrl(dataUrl); return /\.gltf$/i.test(String(src).split(/[?#]/)[0]) ? new TextDecoder().decode(buf) : buf; }
