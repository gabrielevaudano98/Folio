// Folio — the surface of a Mermaid or PlantUML board (#424): the diagram's text on one side, the drawing on the other, and
// SVG / PNG export. Mermaid is drawn by the bundled library (strict security level). PlantUML is drawn by the optional
// renderer the person downloads first (src/main/plantuml.js); its SVG is shown as a picture, so nothing in it can run.
// `mountBoardOrDiagram` wraps the visual board surface and picks by what the file holds, so the app sees one surface.
import { t as tr } from './i18n.js';
import { diagramKind, diagramSource, withDiagramSource } from './board-diagram-core.js';
import { mountExcalidraw } from './board-excalidraw.js';

const svgUrl = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
let mermaidSeq = 0;
async function drawMermaid(source, dark) {
  const mermaid = (await import('mermaid')).default;
  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: dark ? 'dark' : 'neutral', flowchart: { htmlLabels: false }, htmlLabels: false });
  return (await mermaid.render(`folio-diagram-${++mermaidSeq}`, source)).svg;
}

/** SVG text → PNG bytes at twice its size (white or dark background so a transparent picture stays readable) */
async function svgToPng(svg, dark) {
  const img = new Image(); img.src = svgUrl(svg); await img.decode();
  const w = Math.max(1, img.naturalWidth || 800), h = Math.max(1, img.naturalHeight || 600), k = Math.min(2, 8000 / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
  const g = c.getContext('2d'); g.fillStyle = dark ? '#1c1c1c' : '#ffffff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

export function mountDiagram(host, ctx) {
  host.classList.add('diagram-surface');
  host.innerHTML = `<div class="diagram-bar"><span class="diagram-kind"></span><span class="diagram-sp"></span>
      <button class="btn" type="button" data-act="convert" hidden>${tr('diagram.convert')}</button>
      <button class="btn" type="button" data-act="svg">${tr('diagram.export-svg')}</button><button class="btn" type="button" data-act="png">${tr('diagram.export-png')}</button></div>
    <div class="diagram-body"><textarea class="diagram-code" spellcheck="false" aria-label="${tr('diagram.source')}"></textarea>
      <div class="diagram-view" aria-live="polite"></div></div>`;
  const $ = (s) => host.querySelector(s);
  const code = $('.diagram-code'), view = $('.diagram-view'), kindEl = $('.diagram-kind');
  let text = '', kind = 'mermaid', svg = '', timer = 0, seq = 0, emitted = null;
  const message = (m, extra = '') => { view.replaceChildren(); const p = document.createElement('p'); p.className = 'diagram-note'; p.textContent = m; view.append(p); if (extra) view.insertAdjacentHTML('beforeend', extra); };
  const showSvg = (s) => { svg = s; const img = new Image(); img.alt = tr('diagram.drawing'); img.src = svgUrl(s); view.replaceChildren(img); };

  async function plantumlSetup(mine) {
    const st = await ctx.plantuml.state(); if (mine !== seq) return;
    const mb = (st.bytes / 1048576).toFixed(1);
    view.replaceChildren();
    const box = document.createElement('div'); box.className = 'diagram-note diagram-consent';
    const p = document.createElement('p'); p.textContent = tr('diagram.plantuml-needs', { name: st.name, size: mb, license: st.license }); box.append(p);
    const src = document.createElement('p'); src.className = 'diagram-small'; src.textContent = `${st.url}\nSHA-256 ${st.sha256}`; box.append(src);
    if (!st.java) { const j = document.createElement('p'); j.textContent = tr('diagram.no-java'); box.append(j); }
    const b = document.createElement('button'); b.className = 'btn btn-primary'; b.type = 'button'; b.textContent = tr('diagram.download', { size: mb });
    b.onclick = async () => { b.disabled = true; b.textContent = tr('diagram.downloading'); try { await ctx.plantuml.install(true); } catch (e) { ctx.toast(e.message, { kind: 'error' }); } render(); };
    box.append(b); view.append(box);
  }
  async function render() {
    const mine = ++seq, src = diagramSource(text, kind);
    if (!src.trim()) { svg = ''; return message(tr('diagram.empty')); }
    try {
      if (kind === 'mermaid') { const s = await drawMermaid(src, ctx.isDark?.()); if (mine === seq) showSvg(s); return; }
      const st = await ctx.plantuml.state();
      if (mine !== seq) return;
      if (!st.ready) { svg = ''; await plantumlSetup(mine); return; }
      const s = await ctx.plantuml.render(src); if (mine === seq) showSvg(s);
    } catch (e) { if (mine === seq) { svg = ''; message(String(e.message || e).replace(/^Error invoking remote method '[^']*': (Error: )?/, '')); } }
  }
  const later = (ms = 350) => { clearTimeout(timer); timer = setTimeout(render, ms); };
  code.addEventListener('input', () => {
    seq++; svg = ''; // a drawing of the old source is not exportable, and a render still running is dropped
    text = withDiagramSource(text, code.value, kind); emitted = text;
    ctx.onChange(text, ctx.docKey?.()); later();
  });

  async function exportAs(ext) {
    if (!svg) return ctx.toast(tr('diagram.nothing-to-export'));
    try {
      const bytes = ext === 'png' ? await svgToPng(svg, ctx.isDark?.()) : new TextEncoder().encode(svg);
      const r = await ctx.saveBinary(ext, bytes); if (r) ctx.toast(tr('diagram.exported'));
    } catch (e) { ctx.toast(e.message, { kind: 'error' }); }
  }
  /** Mermaid → visual board (#465): replace this file, or keep it and make a copy; never back to text */
  async function convert(anchor) {
    const path0 = ctx.getPath?.(), text0 = text; // the menu acts on this document only: another tab or an edit cancels it
    const stale = () => ctx.getPath?.() !== path0 || text !== text0 || (ctx.docText && ctx.docText() !== text0); // the app's own copy of the document too
    let mod; try { mod = await import('./board-mermaid.js'); } catch (e) { return ctx.toast(e.message || String(e), { kind: 'error' }); }
    const read = (to) => { try { return mod.visualFromDiagramFile(text0, { to }); } catch (e) { ctx.toast(e.code === 'not-text-diagram' ? tr('diagram.convert-not-mermaid') : e.code === 'empty' ? tr('diagram.convert-empty') : e.message, { kind: 'error' }); return null; } };
    if (!read('board')) return; // nothing to convert: say so once, before the menu
    const changed = () => ctx.toast(tr('diagram.convert-changed'), { kind: 'error' });
    const entries = (to, suffix, keys) => {
      const make = () => { const out = read(to); return out && { out, done: (key) => ctx.toast(tr(key) + (out.report.length ? ` ${tr('diagram.converted-lost', { n: out.report.length })}` : '')) }; };
      return [
        { label: tr(keys.copy), run: async () => {
          if (stale()) return changed();
          const r0 = make(); if (!r0) return;
          const name = (path0 || 'diagram').split('/').pop().replace(/\.board\.md$|\.md$/i, '');
          const r = await ctx.createDoc({ type: 'board', name: `${name} (${tr(suffix)})`, content: () => r0.out.text });
          if (r) { await ctx.openFile(r.path); r0.done(keys.copied); }
        } },
        { label: tr(keys.replace), run: async () => {
          if (stale()) return changed();
          const r0 = make(); if (!r0) return;
          const body = tr(keys.confirm) + (r0.out.dropsText ? ` ${tr('diagram.convert-confirm-text')}` : '');
          if (!await ctx.confirm({ title: tr('diagram.convert-confirm-title'), body, action: tr(keys.replace), danger: true })) return;
          if (stale()) return changed(); // the confirmation took time
          ctx.replaceText(r0.out.text); r0.done(keys.converted);
        } },
      ];
    };
    let ex = true; try { mod.visualFromDiagramFile(text0, { to: 'excalidraw' }); } catch { ex = false; } // a sequence diagram has no Excalidraw layout: only the visual board is offered
    ctx.showMenu(anchor, [
      ...entries('board', 'diagram.visual-suffix', {
        copy: 'diagram.convert-copy',
        replace: 'diagram.convert-replace',
        copied: 'diagram.converted-copy',
        converted: 'diagram.converted',
        confirm: 'diagram.convert-confirm-body',
      }),
      ...(!ex
        ? []
        : entries('excalidraw', 'diagram.excalidraw-suffix', {
            copy: 'diagram.convert-copy-excalidraw',
            replace: 'diagram.convert-replace-excalidraw',
            copied: 'diagram.converted-copy-excalidraw',
            converted: 'diagram.converted-excalidraw',
            confirm: 'diagram.convert-confirm-body-excalidraw',
          })),
    ]);
  }
  host.addEventListener('click', (e) => { const b = e.target.closest?.('[data-act]'); const a = b?.dataset.act; if (a === 'convert') convert(b); else if (a) exportAs(a); });

  return {
    setText(t) {
      if (t === emitted) { emitted = null; return; } // our own edit coming back
      seq++; emitted = null; // a different document is loading: no echo to wait for
      text = t; kind = diagramKind(t) || kind; svg = ''; // the old drawing is not exportable while the new one is pending
      kindEl.textContent = kind === 'plantuml' ? 'PlantUML' : 'Mermaid';
      $('[data-act="convert"]').hidden = false;
      const src = diagramSource(t, kind); if (code.value !== src) code.value = src;
      later(0);
    },
    setMode() {},
    focus() { code.focus(); },
    flush() {}, refresh() { later(0); }, gotoNode() {},
    selectAtLine() {}, showChanges() { ctx.toast(tr('diagram.no-changes-view')); },
    get svg() { return svg; },
  };
}

/**
 * The board surface the app mounts: the visual board as before, the Excalidraw editor, or the diagram surface when the file holds a Mermaid or
 * PlantUML block. Each is built the first time it is needed; a file that changes kind (code view edit) switches.
 */
export function mountBoardOrDiagram(mountBoard) {
  return (host, ctx) => {
    let visual = null, diagram = null, active = null, visualEls = [];
    const diagramHost = document.createElement('div'); diagramHost.style.cssText = 'position:absolute;inset:0'; diagramHost.hidden = true; host.append(diagramHost);
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    const excaliHost = document.createElement('div'); excaliHost.style.cssText = 'position:absolute;inset:0'; excaliHost.hidden = true; host.append(excaliHost);
    let excali = null;
    const use = (kind) => {
      if (kind !== 'excalidraw') excali?.cancel(); // a save still waiting must not write the old drawing over the new document
      excaliHost.hidden = kind !== 'excalidraw';
      if (kind === 'excalidraw') { // the editor itself loads on first use (board-excalidraw.js)
        excali ||= mountExcalidraw(excaliHost, ctx);
        visualEls.forEach((el) => { el.hidden = true; }); diagramHost.hidden = true;
        return (active = excali);
      }
      if (kind) {
        if (!diagram) diagram = mountDiagram(diagramHost, { ...ctx, replaceText: (t) => { ctx.onChange(t, ctx.docKey?.()); own.setText(t); } });
        visualEls.forEach((el) => { el.hidden = true; }); diagramHost.hidden = false; active = diagram;
      } else {
        if (!visual) { const before = new Set(host.children); visual = mountBoard(host, ctx); host.append(diagramHost, excaliHost); visualEls = [...host.children].filter((el) => !before.has(el)); } // mountBoard may replace the host's contents
        visualEls.forEach((el) => { el.hidden = el.dataset?.folded === '1'; }); /* a folded ribbon stays folded */ diagramHost.hidden = true; active = visual;
      }
      return active;
    };
    const own = {
      setText(t) { const a = use(diagramKind(t)); a.setText(t); },
    };
    return new Proxy(own, {
      get: (o, k) => (k in o ? o[k] : active ? active[k] : typeof k === 'string' && k !== 'then' ? (...a) => use(null)[k]?.(...a) : undefined), // before the first text, a call mounts the visual board
      set: (o, k, v) => { o[k] = v; return true; },
    });
  };
}
