// Folio — 3D model objects, the page side: puts the viewer (slides-model.js, the lazy three.js chunk) over a drawn `.sl-model`
// object, with its Reset view button, and falls back to the poster picture when the viewer cannot run. Nothing here imports three.js.
import { t as tr } from './i18n.js';
import { parseOrbit, isTrue, DEFAULT_ORBIT } from './slides-model-core.js';

const bar = (edit) => `<div class="sl-model-bar" role="group" aria-label="${tr('model.view')}"><button type="button" class="btn" data-mv="reset">${tr('model.reset-view')}</button>${edit ? `<button type="button" class="btn btn-primary" data-mv="save">${tr('model.use-view')}</button><button type="button" class="btn" data-mv="cancel">${tr('app.cancel')}</button>` : ''}</div>`;
const note = (el, text) => { const n = document.createElement('div'); n.className = 'sl-model-note'; n.setAttribute('role', 'status'); n.textContent = text; el.append(n); };

/**
 * Mount a viewer in every `.sl-model` of `root` that has none yet.
 *  live         'show' (always draggable, Reset view button, never lets a click or the wheel move the slide) or 'edit' (the box is
 *               moved like any object; the viewer only reacts after `orbit(el)`, from a double-click or Enter)
 *  readBytes    (src) → Promise of what slides-model.js loads (ctx.dataUrl + modelInput)
 */
export function hydrateModels(root, { live, readBytes, onError = null }) {
  for (const el of root.querySelectorAll('.sl-model[data-model]')) {
    if (el.dataset.mounted || el.closest('.sl-master, .sl-zoom-view')) continue;
    el.dataset.mounted = '1';
    const src = el.dataset.model; if (!src) continue;
    (async () => {
      try {
        const M = await import('./slides-model.js');
        const bytes = await readBytes(src);
        if (!el.isConnected) return;
        const orbit = el.dataset.orbit ? parseOrbit(el.dataset.orbit) : { ...DEFAULT_ORBIT };
        const view = await M.mountModel(el, { bytes, orbit, autorotate: live === 'show' && isTrue(el.dataset.autorotate) });
        if (!el.isConnected) return view.dispose();
        el.__model = view; el.classList.add('is-live'); el.dataset.orbitHome = JSON.stringify(orbit);
        if (live === 'show') {
          el.classList.add('is-interactive'); el.insertAdjacentHTML('beforeend', bar(false));
          for (const ev of ['click', 'dblclick', 'wheel', 'pointerdown', 'mousedown']) el.addEventListener(ev, (e) => e.stopPropagation()); // a drag or a wheel turns the model, it does not change slide
          el.querySelector('[data-mv="reset"]').addEventListener('click', () => view.reset());
        }
      } catch (e) {
        el.classList.add('is-failed'); note(el, e.code === 'webgl' || /WebGL/i.test(e.message) ? tr('model.no-webgl') : tr('model.cannot-show', { message: String(e.message || e).slice(0, 160) })); onError?.(e);
      }
    })();
  }
}

/**
 * Edit mode: let the person turn the model of this object. Returns { done() } or null when the viewer is not ready.
 * `onSave({ orbit, blob })` gets the view to keep (the poster is made from it); Cancel and Esc keep the old view.
 */
export function orbitEdit(el, { onSave, onEnd }) {
  const view = el.__model; if (!view) return null;
  el.classList.add('is-interactive', 'is-orbiting'); el.insertAdjacentHTML('beforeend', bar(true));
  const b = el.querySelector('.sl-model-bar');
  const end = () => { el.classList.remove('is-interactive', 'is-orbiting'); b.remove(); el.removeEventListener('keydown', key, true); onEnd?.(); };
  const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); view.reset(JSON.parse(el.dataset.orbitHome)); end(); } };
  el.tabIndex = -1; el.addEventListener('keydown', key, true);
  b.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-mv]')?.dataset.mv; if (!a) return;
    if (a === 'reset') view.reset(); // the default view, or the saved one the model had before
    if (a === 'cancel') { view.reset(JSON.parse(el.dataset.orbitHome)); end(); }
    if (a === 'save') { const orbit = view.getOrbit(); const w = el.clientWidth, h = el.clientHeight, k = Math.min(1, 1920 / Math.max(w, h) / 2); await onSave({ orbit, poster: () => view.poster({ width: Math.round(w * 2 * k), height: Math.round(h * 2 * k) }) }); end(); }
  });
  b.querySelector('[data-mv="reset"]').focus();
  return { done: end };
}
