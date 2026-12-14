// Folio — an Excalidraw board (#465). The file is a `.board.md` whose first block is ```excalidraw: the scene as JSON, one
// element per line, so the note stays readable, diffable and editable by an AI. Excalidraw itself is large, so it is loaded
// the first time one of these files opens (like Univer for sheets); its stylesheet is a file of its own and its fonts are
// copied next to the app (build.mjs), never fetched from a CDN. Export is SVG and PNG, as for the text diagrams.
import { t as tr } from './i18n.js';
import { diagramSource, excalidrawScene, excalidrawText, withDiagramSource } from './board-diagram-core.js';

const CSS_ID = 'folio-excalidraw-css';
function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  document.head.append(Object.assign(document.createElement('link'), { id: CSS_ID, rel: 'stylesheet', href: 'excalidraw.css' }));
}
let loading = null;
/** Excalidraw, React and the React DOM client, imported once (the asset path must be set before Excalidraw loads) */
function libs() {
  window.EXCALIDRAW_ASSET_PATH = new URL('./excalidraw/', document.baseURI).href; // fonts shipped with the app
  return (loading ||= Promise.all([import('@excalidraw/excalidraw'), import('react'), import('react-dom/client')]).catch((e) => { loading = null; throw e; }));
}

/** SVG text → PNG bytes at twice its size (shared with the text diagrams' export) */
async function svgToPng(svg) {
  const img = new Image(); img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`; await img.decode();
  const w = Math.max(1, img.naturalWidth || 800), h = Math.max(1, img.naturalHeight || 600), k = Math.min(2, 8000 / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

export function mountExcalidraw(host, ctx) {
  host.classList.add('diagram-surface', 'excali-surface');
  host.innerHTML = `<div class="diagram-bar"><span class="diagram-kind">Excalidraw</span><span class="diagram-sp"></span>
      <button class="btn" type="button" data-act="svg">${tr('diagram.export-svg')}</button><button class="btn" type="button" data-act="png">${tr('diagram.export-png')}</button></div>
    <p class="diagram-note" data-broken hidden>${tr('diagram.excalidraw-broken')}</p>
    <div class="excali-root" role="application" aria-label="${tr('diagram.excalidraw-canvas')}"></div>`;
  const rootEl = host.querySelector('.excali-root');
  let text = '', api = null, lib = null, reactRoot = null, emitted = null, timer = 0, seq = 0, lastSource = '';
  let settling = false, touched = false, broken = false, idle = false, booting = false, pending = null; // the scene of a document that arrived before the editor was ready

  const theme = () => (ctx.isDark?.() ? 'dark' : 'light');

  /** the scene as it is now, as the text kept in the block */
  function sceneText() {
    const els = api.getSceneElementsIncludingDeleted().filter((e) => !e.isDeleted);
    const app = api.getAppState(), files = api.getFiles();
    const used = new Set(els.map((e) => e.fileId).filter(Boolean)), kept = {};
    for (const id of used) if (files[id]) kept[id] = files[id]; // images no element uses are not kept
    return excalidrawText({ elements: els, appState: { viewBackgroundColor: app.viewBackgroundColor, gridSize: app.gridSize ?? null }, files: kept });
  }
  function emit() {
    if (!api) return;
    const src = sceneText();
    if (broken || idle) return; // the block is not a scene, or the file is no longer an Excalidraw one: never write over it
    if (settling && !touched) { settling = false; lastSource = src; return; } // the editor settling the stored scene (defaults, fit to view) is not an edit; a touch of the person's is
    if (src === lastSource) return; // a selection or a scroll is not an edit
    lastSource = src;
    text = withDiagramSource(text, src, 'excalidraw'); emitted = text;
    ctx.onChange(text, ctx.docKey?.());
  }
  const later = () => { clearTimeout(timer); timer = setTimeout(emit, 400); };

  function load(scene) {
    const { restoreElements } = lib.excal;
    const els = restoreElements(scene.elements, null);
    if (Object.keys(scene.files).length) api.addFiles(Object.values(scene.files));
    api.updateScene({ elements: els, appState: { viewBackgroundColor: scene.appState.viewBackgroundColor || '#ffffff', gridSize: scene.appState.gridSize ?? null } });
    api.history.clear();
    settling = true; touched = false;
    queueMicrotask(() => api.scrollToContent?.(undefined, { fitToViewport: true, viewportZoomFactor: 0.9 }));
  }

  async function boot() {
    const mine = ++seq;
    try {
      ensureCss();
      const [excal, reactNs, clientNs] = await libs();
      const React = reactNs.createElement ? reactNs : reactNs.default, client = clientNs.createRoot ? clientNs : clientNs.default; // CommonJS packages arrive as a namespace or as default
      if (mine !== seq && api) return;
      lib = { excal, React };
      const scene0 = excalidrawScene(text); settling = true; touched = false;
      reactRoot ||= client.createRoot(rootEl);
      reactRoot.render(React.createElement(excal.Excalidraw, {
        excalidrawAPI: (a) => { api = rootEl.excalidrawAPI = a; /* the element carries the editor's API, for tests and scripts */ if (pending) { const p = pending; pending = null; load(p); } },
        initialData: { elements: excal.restoreElements(scene0.elements, null), appState: { viewBackgroundColor: scene0.appState.viewBackgroundColor || '#ffffff', gridSize: scene0.appState.gridSize ?? null }, files: scene0.files, scrollToContent: true },
        onChange: later, theme: theme(), langCode: 'en-US',
        UIOptions: { canvasActions: { loadScene: false, saveToActiveFile: false, export: false, saveAsImage: false } },
      }));
    } catch (e) {
      booting = false; // a later document tries again
      rootEl.textContent = ''; const p = document.createElement('p'); p.className = 'diagram-note'; p.textContent = tr('diagram.excalidraw-failed', { error: String(e.message || e) }); rootEl.append(p);
    }
  }

  async function exportAs(ext) {
    if (!api || broken) return ctx.toast(tr('diagram.nothing-to-export'));
    try {
      const els = api.getSceneElements();
      if (!els.length) return ctx.toast(tr('diagram.nothing-to-export'));
      const dark = !!ctx.isDark?.();
      const el = await lib.excal.exportToSvg({ elements: els, appState: { exportBackground: true, exportWithDarkMode: dark, viewBackgroundColor: dark ? '#1c1c1c' : (api.getAppState().viewBackgroundColor || '#ffffff') }, files: api.getFiles() });
      const svg = new XMLSerializer().serializeToString(el);
      const bytes = ext === 'png' ? await svgToPng(svg) : new TextEncoder().encode(svg);
      const r = await ctx.saveBinary(ext, bytes); if (r) ctx.toast(tr('diagram.exported'));
    } catch (e) { ctx.toast(e.message, { kind: 'error' }); }
  }
  // a person's pointer or key means the next change is theirs, not the editor settling a stored scene
  for (const t of ['pointerdown', 'keydown']) host.addEventListener(t, () => { touched = true; }, true);
  host.addEventListener('click', (e) => { const a = e.target.closest?.('[data-act]')?.dataset.act; if (a === 'svg' || a === 'png') exportAs(a); });

  return {
    setText(t) {
      idle = false; // the surface is showing this document again
      if (t === emitted) { emitted = null; return; } // our own edit coming back
      emitted = null; text = t;
      const scene = excalidrawScene(t);
      broken = !scene.valid; host.querySelector('[data-broken]').hidden = !broken; rootEl.hidden = broken;
      if (broken) { clearTimeout(timer); pending = null; return; } // shown as a note; the text stays editable in the code view
      if (api) { clearTimeout(timer); load(scene); } else if (booting) pending = scene; else { booting = true; boot(); }
    },
    setMode() {},
    focus() { rootEl.querySelector('canvas')?.focus(); },
    flush() { clearTimeout(timer); emit(); }, cancel() { clearTimeout(timer); pending = null; idle = true; },
    refresh() { api?.updateScene?.({ appState: { theme: theme() } }); api?.refresh?.(); }, gotoNode() {}, selectAtLine() {}, showChanges() { ctx.toast(tr('diagram.no-changes-view')); },
    get svg() { return ''; },
    get source() { return diagramSource(text, 'excalidraw'); },
  };
}
