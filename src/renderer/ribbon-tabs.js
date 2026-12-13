// Folio — ribbon tabs for the Slides and Board toolbars (#422). The toolbar keeps every control it already has, with the
// same listeners; this only sorts them under tabs, as PowerPoint and Visio do, and shows one tab at a time.
//   assign: { tabId: [css selectors] }  controls that belong to a tab; anything not listed stays on every tab
//   The strip is a real tablist (arrow keys, Home, End), the chosen tab is remembered per surface, and a button folds the
//   toolbar away to give the canvas the room back (double-click on a tab does the same).
import { t as tr } from './i18n.js';

const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { /* storage unavailable */ } return null; };

let seq = 0;
/** @param {HTMLElement} bar the .sf-toolbar  @param {{key:string, tabs:string[], assign:Record<string,string[]>, label:string, onSelect?:(id:string)=>void}} o */
export function ribbonTabs(bar, { key, tabs, assign, label, onSelect }) {
  const tag = (sel, id) => { for (const el of bar.querySelectorAll(sel)) { const c = el.closest('label') || el; c.dataset.rt = ((c.dataset.rt || '') + ' ' + id).trim(); } };
  for (const id of tabs) for (const s of assign[id] || []) tag(s, id);
  bar.classList.add('rb-tabbed');
  const strip = document.createElement('div');
  strip.className = 'rb-tabs rb-tabs-bar';
  strip.innerHTML = `<div class="rb-tablist" role="tablist" aria-label="${label}">${tabs.map((id) => `<button type="button" role="tab" class="rb-tab" data-tab="${id}" aria-selected="false" tabindex="-1">${tr('ribbon.' + id)}</button>`).join('')}</div><span class="rb-spacer"></span><button type="button" class="rb rb-fold" aria-expanded="true" aria-label="${tr('ribbon.collapse')}" data-tip="${tr('ribbon.collapse')}">⌃</button>`;
  bar.before(strip);
  const uid = `rb-${key}-${++seq}`;
  bar.id = bar.id || `${uid}-panel`;
  const btns = [...strip.querySelectorAll('.rb-tab')]; for (const b of btns) { b.id = `${uid}-${b.dataset.tab}`; b.setAttribute('aria-controls', bar.id); }
  const fold = strip.querySelector('.rb-fold');
  const saved = store(`folio.ribbon.${key}`); let cur = tabs.includes(saved) ? saved : tabs[0];
  const select = (id, focus) => {
    cur = id; bar.dataset.tab = id; store(`folio.ribbon.${key}`, id);
    for (const b of btns) { const on = b.dataset.tab === id; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus(); if (on) bar.setAttribute('aria-labelledby', b.id); }
    onSelect?.(id);
  };
  const collapse = (on) => { bar.hidden = on; bar.dataset.folded = on ? '1' : ''; // other code that re-shows the surface reads this
    fold.setAttribute('aria-expanded', String(!on)); store(`folio.ribbon.${key}.folded`, on ? '1' : '0'); };
  let wasFolded = false; // the fold state before this click gesture, so a double-click toggles that and not what the first click did
  strip.querySelector('.rb-tablist').addEventListener('click', (e) => { const b = e.target.closest('.rb-tab'); if (!b) return; if (e.detail <= 1) wasFolded = bar.hidden; select(b.dataset.tab); if (bar.hidden) collapse(false); });
  strip.querySelector('.rb-tablist').addEventListener('dblclick', (e) => { if (e.target.closest('.rb-tab')) collapse(!wasFolded); });
  strip.querySelector('.rb-tablist').addEventListener('keydown', (e) => {
    const i = tabs.indexOf(cur); const to = { ArrowRight: (i + 1) % tabs.length, ArrowLeft: (i + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return; e.preventDefault(); select(tabs[to], true);
  });
  fold.addEventListener('click', () => collapse(!bar.hidden));
  select(cur); collapse(store(`folio.ribbon.${key}.folded`) === '1');
  return { select, collapse, strip };
}
