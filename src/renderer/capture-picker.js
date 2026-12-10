// Folio — the capture picker's page (a window of its own, owned by the main process; src/main/capture-picker.js).
// Main sends it the screens and windows; the person chooses one here; main records the choice. This page has no other power:
// its preload (`folioPicker`) can list, choose and cancel, and nothing else of the app.
const api = window.folioPicker;
const $ = (q) => document.querySelector(q);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const KEY = 'folio.capture.hideOwn';
let strings = {}, mode = 'shot', sources = [], chosen = null, busy = false;
const tr = (k) => strings[k] ?? k;

const groups = $('[data-groups]'), go = $('[data-go]'), note = $('.cap-note');
const tiles = () => [...groups.querySelectorAll('.cap-tile')];
const storedHide = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };

function choose(id, focus = false) {
  chosen = id; go.disabled = !id;
  for (const b of tiles()) { const on = b.dataset.id === id; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus(); }
  if (!id && tiles()[0]) tiles()[0].tabIndex = 0; // with nothing chosen, Tab must still reach the group
}
function render() {
  const part = (kind, title) => {
    const list = sources.filter((s) => s.kind === kind); if (!list.length) return '';
    return `<section class="cap-group"><h3>${esc(title)}</h3><div class="cap-grid" role="radiogroup" aria-label="${esc(title)}">${list.map((s) => `<button type="button" class="cap-tile" role="radio" aria-checked="false" tabindex="-1" data-id="${esc(s.id)}" title="${esc(s.name)}"><span class="cap-thumb">${s.thumb ? `<img alt="" src="${esc(s.thumb)}">` : ''}</span><span class="cap-name">${esc(s.name || tr('capture.untitled'))}</span></button>`).join('')}</div></section>`;
  };
  groups.innerHTML = part('screen', tr('capture.screens')) + part('window', tr('capture.windows')) || `<p class="cap-empty">${esc(tr('capture.none'))}</p>`;
  const first = tiles()[0]; if (first) first.tabIndex = 0;
  if (chosen && !sources.some((s) => s.id === chosen)) chosen = null;
  choose(chosen);
}
async function load() {
  groups.setAttribute('aria-busy', 'true');
  try {
    const r = await api.list($('[data-hide]').checked);
    sources = r.sources;
    const bad = r.permission && r.permission !== 'granted';
    note.hidden = !bad; note.textContent = bad ? tr('capture.mac-permission') : '';
  } catch (e) { sources = []; note.hidden = false; note.textContent = e.message; }
  groups.removeAttribute('aria-busy'); render();
  (tiles().find((b) => b.dataset.id === chosen) || tiles()[0])?.focus();
}
const cancel = () => { api.cancel().catch(() => {}); };
async function accept() {
  if (busy || !chosen) return; busy = true; go.disabled = true;
  try { await api.choose(chosen, !!$('[data-mic]')?.checked); }
  catch (e) { busy = false; note.hidden = false; note.textContent = e.message; load(); } // the list went stale: show it again
}

function paint(o) {
  strings = o.strings || strings; mode = o.mode || mode;
  document.documentElement.dataset.mode = o.dark ? 'dark' : 'light';
  document.documentElement.lang = o.language || 'en';
  const title = tr(mode === 'record' ? 'capture.title-record' : 'capture.title-shot');
  document.title = title;
  $('#cap-title').textContent = title; $('#cap-sub').textContent = tr('capture.choose');
  $('#cap-hide-label').textContent = tr('capture.hide-folio'); $('#cap-mic-label').textContent = tr('capture.microphone');
  $('[data-mic-row]').hidden = mode !== 'record';
  $('[data-refresh]').textContent = tr('capture.refresh'); $('[data-cancel]').textContent = tr('app.cancel');
  go.textContent = tr(mode === 'record' ? 'capture.record' : 'capture.take');
}

groups.addEventListener('click', (e) => { const b = e.target.closest('.cap-tile'); if (b) choose(b.dataset.id, true); });
groups.addEventListener('dblclick', (e) => { const b = e.target.closest('.cap-tile'); if (b) { choose(b.dataset.id); accept(); } });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.preventDefault(); return cancel(); }
  const b = e.target.closest?.('.cap-tile');
  if (b && ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
    e.preventDefault(); const all = [...b.parentElement.querySelectorAll('.cap-tile')]; const i = all.indexOf(b); // only the grid (screens or windows) that holds the focused tile
    const cols = Math.max(1, Math.round(b.parentElement.clientWidth / b.offsetWidth)); // tiles per row
    const j = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'ArrowDown' ? i + cols : e.key === 'ArrowUp' ? i - cols : e.key === 'Home' ? 0 : all.length - 1;
    if (all[j]) choose(all[j].dataset.id, true);
  } else if (e.key === 'Enter' && b) { e.preventDefault(); choose(b.dataset.id); accept(); }
});
$('[data-hide]').addEventListener('change', (e) => { try { localStorage.setItem(KEY, e.target.checked ? '1' : '0'); } catch { /* storage unavailable */ } load(); });
$('[data-refresh]').onclick = load;
$('[data-cancel]').onclick = cancel;
go.onclick = accept;
api.onTheme((o) => paint(o));
api.init().then((o) => { paint(o); $('[data-hide]').checked = storedHide(); load(); }, (e) => { note.hidden = false; note.textContent = e.message; });
