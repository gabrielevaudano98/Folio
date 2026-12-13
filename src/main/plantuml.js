// Folio — PlantUML boards (#424): the renderer is a separate component (the MIT build of PlantUML, a .jar) that downloads only
// after the person confirms, through the shared installer (ADR 0005: pinned address, SHA-256, size shown). It runs with the
// Java already on this computer, in the SANDBOX security profile (no includes, no files, no network), and returns SVG.
// The window shows that SVG as a picture, so nothing in it can run.
import path from 'node:path';
import fs from 'node:fs/promises';
import { execFile, spawn } from 'node:child_process';
import { COMPONENTS } from './features/catalog.js';

export const PLANTUML_ID = 'plantuml-mit';
const MAX_SOURCE = 200_000, MAX_SVG = 20_000_000, RUN_MS = 30_000;

/** the Java check: true when `java -version` runs */
export const javaFound = (exec = execFile) => new Promise((resolve) => { try { exec('java', ['-version'], { timeout: 8000, windowsHide: true }, (e) => resolve(!e)); } catch { resolve(false); } });

/** runs the renderer: source in, SVG text out (spawn is replaceable for tests) */
export function renderWith(jar, source, { spawnFn = spawn, ms = RUN_MS } = {}) {
  return new Promise((resolve, reject) => {
    const c = spawnFn('java', ['-Djava.awt.headless=true', '-jar', jar, '-charset', 'UTF-8', '-tsvg', '-pipe', '-nometadata'], { env: { ...process.env, PLANTUML_SECURITY_PROFILE: 'SANDBOX' }, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    const out = []; let size = 0, done = false;
    const end = (fn, v) => { if (done) return; done = true; clearTimeout(timer); fn(v); };
    const timer = setTimeout(() => { c.kill(); end(reject, new Error('PlantUML took too long and was stopped.')); }, ms);
    c.stdout.on('data', (d) => { size += d.length; if (size > MAX_SVG) { c.kill(); end(reject, new Error('The diagram is too large to draw.')); } else out.push(d); });
    c.on('error', (e) => end(reject, new Error(e.code === 'ENOENT' ? 'Java was not found on this computer.' : e.message)));
    c.on('close', () => { const svg = Buffer.concat(out).toString('utf8'); if (/<svg[\s>]/.test(svg)) end(resolve, svg); else end(reject, new Error('PlantUML could not draw this diagram.')); });
    c.stdin.on('error', () => {}); c.stdin.end(source);
  });
}

export function createPlantuml({ installer, h, java = javaFound, render = renderWith, components = COMPONENTS }) {
  const jarOf = () => path.join(installer.pathOf(PLANTUML_ID), 'plantuml.jar');
  async function state() {
    const st = (await installer.statuses([PLANTUML_ID]))[PLANTUML_ID], c = components[PLANTUML_ID], f = c.files[0];
    let s = st.state;
    if (s === 'ready' && !(await fs.stat(jarOf()).then((x) => x.isFile(), () => false))) s = 'corrupt';
    return { ready: s === 'ready', java: await java(), name: c.name, license: c.license, licenseUrl: c.licenseUrl, url: f.url, sha256: f.sha256, bytes: f.bytes, state: s, done: st.done };
  }
  /** consent is the person's explicit yes: the app never fetches the renderer on its own */
  async function install(consent) {
    if (consent !== true) throw new Error('Confirm the download first.');
    if ((await state()).state === 'corrupt') await installer.uninstall(PLANTUML_ID);
    try { await installer.install([PLANTUML_ID]); } catch (e) { if (!e.cancelled) throw e; }
    return state();
  }
  async function draw(source) {
    if (typeof source !== 'string' || !source.trim()) throw new Error('There is nothing to draw yet.');
    if (source.length > MAX_SOURCE) throw new Error('The diagram is too large to draw.');
    const s = await state();
    if (!s.ready) throw new Error('Download the PlantUML renderer first.');
    if (!s.java) throw new Error('Java was not found on this computer. PlantUML needs it to draw.');
    return render(jarOf(), source);
  }
  h('plantuml:state', state);
  h('plantuml:install', (consent) => install(consent));
  h('plantuml:cancel', async () => { installer.cancel(); return true; });
  h('plantuml:render', (source) => draw(source));
  h('plantuml:remove', async () => { await installer.uninstall(PLANTUML_ID); return state(); });
  return { state, install, draw };
}
