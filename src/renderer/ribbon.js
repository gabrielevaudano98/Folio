// Folio — the shared ribbon component (docs/RIBBON-STUDY.md, #480). Editors pass pure data (tabs → groups → columns →
// buttons, each with a data-cmd); this file draws it, lays it out and wires the keyboard. Editor definitions live in
// page-ribbon.js (Pages) and sheets/ui/ribbon.js (Sheets). API:
//   buildRibbon({ icons, keyLabel, tabs, compact, label, trailing, styleTiles, styleOptions }) -> markup string
//   wireRibbon(el, { run, modeKey, defaultMode, onModeChange, onPanelBuilt, focusDocument, describe }) -> controller
//     controller: mode, setMode, select, setContext(ids, { activate }), context, setTable(on), setState(cmd, state)
// Display modes: 'full' (classic), 'compact' (simplified) and 'tabs' (tabs only; a tab opens its panel as an overlay).

import { t as tr, tl } from './i18n.js';
import { wireKeyTips } from './ribbon-keytips.js';
const L0 = (s) => tl('rib', s);

/* Open choices of the study (section 7): each default is one value here, so the maintainer's answer is a one-line flip. */
export const RIBBON_DEFAULTS = {
  keytipsMac: false,      // Q1: KeyTips with Option on macOS are off unless the person opts in (used by the KeyTips PR)
  startTab: 'home',       // Q3: a document opens on Home; set to 'last' to reopen the tab last used in that editor
  contextualAccent: 'tone', // Q4: contextual tabs differ by a grey tone only ('hue' would allow one colour)
  allowDuplicates: true,  // Q5: a command may appear on two tabs when Office does the same
  doubleClickMode: 'tabs', // Q2 keeps each editor's own default mode; double-click on a tab folds to tabs only
};

const MODES = ['full', 'compact', 'tabs'];
const MODE_KEY = 'folio.ribbon';
export const ribbonMode = (key = MODE_KEY, dflt = 'compact') => { try { const v = localStorage.getItem(key); return MODES.includes(v) ? v : dflt; } catch { return dflt; } };
const saveMode = (m, key = MODE_KEY) => { try { localStorage.setItem(key, m); } catch { /* storage unavailable */ } };
const lastTabKey = (key) => `${key}.tab`;

export const B = (cmd, label, icon, key, opts = {}) => ({ cmd, label, icon, key, ...opts });

import { esc } from '../shared/escape.js';

/* other surfaces (sheets) pass their own `tabs`, `compact` row and `label` translator; a button may also be a `select` */
export function buildRibbon({ icons, keyLabel = (k) => k, styleOptions, tabs: TABS_ = [], compact: COMPACT_ = [], label: L_ = L0, trailing = null, styleTiles = [] }) {
  const L = L_;
  const ic = (n) => (n && icons[n]) || '';
  const tip = (b) => `${L(b.tip || b.label)}${b.key ? ` (${keyLabel(b.key)})` : ''}`;
  const button = (b, cls = '') => {
    if (b.combo) return combo(b);
    if (b.select) return `<label class="visually-hidden" for="rb-${b.cmd}">${esc(L(b.label))}</label><select class="rb-select${b.wide ? ' rb-select-wide' : ''}" id="rb-${b.cmd}" data-cmd="${b.cmd}" data-tip="${esc(tip(b))}"${b.width ? ` style="width:${b.width}px"` : ''}>${b.select.map(([v, l]) => `<option value="${esc(v)}">${esc(L(l ?? v))}</option>`).join('')}</select>`;
    const pressed = b.pressable ? ' aria-pressed="false"' : '';
    const menu = b.menu ? ' aria-haspopup="menu" aria-expanded="false"' : '';
    if (b.big) return `<button type="button" class="rb rb-big${cls}" data-cmd="${b.cmd}" data-tip="${esc(tip(b))}"${pressed}${menu}>${ic(b.icon)}<span>${esc(L(b.label))}</span>${b.menu ? '<i class="rb-caret" aria-hidden="true"></i>' : ''}</button>`;
    if (b.text) return `<button type="button" class="rb rb-wide${cls}" data-cmd="${b.cmd}" data-tip="${esc(tip(b))}"${pressed}${menu}>${ic(b.icon)}<span>${esc(L(b.label))}</span>${b.menu ? '<i class="rb-caret" aria-hidden="true"></i>' : ''}</button>`;
    if (b.label100) return `<button type="button" class="rb rb-zoom" data-cmd="${b.cmd}" data-tip="${esc(tip(b))}" aria-label="${tr('rib.reset-zoom')}"><span class="rb-zoom-val">100%</span></button>`;
    return `<button type="button" class="rb${cls}" data-cmd="${b.cmd}" aria-label="${esc(L(b.label))}" data-tip="${esc(tip(b))}"${pressed}${menu}>${ic(b.icon)}${b.menu ? '<i class="rb-caret" aria-hidden="true"></i>' : ''}</button>`;
  };
  /* Excel's combo boxes (font, size, number format): a text field with a list. `editable` lets the person type a value
     that is not in the list (a size of 13, a font the list does not name); `font` draws each name in its own face */
  const combo = (b) => {
    const opts = b.combo.map(([v, l]) => [v, L(l ?? v)]);
    return `<span class="rb-combo${b.editable ? ' is-editable' : ''}" style="width:${b.width || 120}px" data-tip="${esc(tip(b))}"><input class="rb-combo-input" type="text" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-label="${esc(L(b.label))}" data-cmd="${b.cmd}" data-value="${esc(opts[0]?.[0] ?? '')}" value="${esc(opts[0]?.[1] ?? '')}" data-options="${esc(JSON.stringify(opts))}"${b.font ? ' data-font="1"' : ''}${b.editable ? '' : ' readonly'}${b.numeric ? ` data-min="${b.numeric[0]}" data-max="${b.numeric[1]}" inputmode="decimal"` : ''} spellcheck="false" autocomplete="off"><button type="button" class="rb-combo-btn" tabindex="-1" aria-label="${esc(L(b.label))}"><i class="rb-caret" aria-hidden="true"></i></button></span>`;
  };
  const styles = `<div class="rb-styles" role="listbox" aria-label="${tr('rib.styles')}">${styleTiles.map(([v, l]) => `<button type="button" class="rb-style-tile" role="option" aria-selected="false" data-style="${v}"><span class="rb-style-sample" data-s="${v}">${v === 'code' ? 'code()' : 'AaBb'}</span><span class="rb-style-name">${L(l)}</span></button>`).join('')}</div>`;
  const groupIcon = (g) => (g.styles ? 'heading' : g.items.map((c) => (Array.isArray(c) ? c.flat()[0] : c)).find(Boolean)?.icon || 'more');
  const group = (g, i, all) => `<div class="rb-g" role="group" aria-label="${esc(L(g.label))}" data-rank="${g.rank ?? all.length - i}"${g.sizes ? ` data-sizes="${g.sizes.join(' ')}"` : ''}${!g.styles && g.items.flat(2).length < 2 ? ' data-single="1"' : ''}><button type="button" class="rb rb-big rb-g-more" aria-haspopup="true" aria-expanded="false" data-tip="${esc(L(g.label))}">${ic(groupIcon(g))}<span>${esc(L(g.label))}</span><i class="rb-caret" aria-hidden="true"></i></button><div class="rb-g-body">${g.styles ? styles : g.items.map((col) => (Array.isArray(col)
    ? `<div class="rb-col">${col.map((row) => `<div class="rb-row">${row.map((b) => button(b)).join('')}</div>`).join('')}</div>`
    : button(col))).join('')}</div><div class="rb-g-label" aria-hidden="true">${esc(L(g.label))}</div></div>`;
  const tabs = TABS_.map((t) => `<button type="button" role="tab" class="rb-tab${t.contextual ? ' rb-tab-ctx' : ''}" id="rb-tab-${t.id}" data-tab="${t.id}"${t.contextual?.set ? ` data-set="${t.contextual.set}" data-tone="${t.contextual.tone || 1}"` : ''}${t.contextual?.keytip ? ` data-keytip="${t.contextual.keytip}"` : ''} aria-controls="rb-panel-${t.id}" aria-selected="false" tabindex="-1"${t.contextual ? ' hidden' : ''}>${esc(L(t.label))}</button>`).join('');
  /* lazy panels (R25): the markup of a tab waits in a <template> and becomes DOM the first time the tab is selected */
  const ovf = `<button type="button" class="rb rb-big rb-ovf" hidden aria-haspopup="true" aria-expanded="false" aria-label="${tr('rib.more')}" data-tip="${tr('rib.more')}">${ic('more')}<span>${tr('rib.more')}</span></button>`;
  const panels = TABS_.map((t) => `<div class="rb-panel" role="tabpanel" id="rb-panel-${t.id}" aria-labelledby="rb-tab-${t.id}" data-panel="${t.id}"${t.contextual?.tone ? ` data-ctx-tone="${t.contextual.tone}"` : ''} hidden></div><template data-tpl="${t.id}"><div class="rb-bar" role="toolbar" aria-labelledby="rb-tab-${t.id}">${t.groups.map(group).join('')}${ovf}</div></template>`).join('');
  const compact = COMPACT_.map((g) => {
    if (g === 'style') return `<div class="rb-group"><label class="visually-hidden" for="rb-style">${tr('rib.paragraph-style')}</label><select class="rb-select" id="rb-style" data-tip="${tr('rib.paragraph-style')}">${styleOptions}</select></div>`;
    if (g === 'table') return `<div class="rb-group rb-table" role="group" aria-label="${tr('rib.table')}" hidden><span class="rb-label">${tr('rib.table')}</span>${[B('rowAfter', 'Row below', 'rowBelow'), B('colAfter', 'Column right', 'colRight'), B('delRow', 'Delete row', 'rowDelete'), B('delCol', 'Delete column', 'colDelete'), B('tableMenu', 'More table commands', 'more', null, { menu: true })].map((b) => button(b)).join('')}</div>`;
    return `<div class="rb-group">${g.map((b) => button(b)).join('')}</div>`;
  }).join('');
  const modeBtn = (to) => `<button type="button" class="rb rb-mode" data-cmd="ribbonMode" aria-label="${tr(to === 'full' ? 'rib.show-full' : 'rib.show-simple')}" data-tip="${tr(to === 'full' ? 'rib.tip-full' : 'rib.tip-simple')}">${ic(to === 'full' ? 'chevronDown' : 'chevronUp')}</button>`;
  return `<div class="ribbon" role="toolbar" aria-label="${tr('rib.formatting')}" data-mode="compact">
    <div class="rb-compact">${compact}<span class="rb-spacer"></span><div class="rb-group">${trailing ?? button(B('find', 'Find and replace', 'find', 'Mod+F'))}${modeBtn('full')}</div></div>
    <div class="rb-full">
      <div class="rb-tabs"><div class="rb-quick" role="group" aria-label="${tr('rib.quick-access')}">${button(B('undo', 'Undo', 'undo', 'Mod+Z'))}${button(B('redo', 'Redo', 'redo', 'Mod+Shift+Z'))}</div><div class="rb-tablist" role="tablist" aria-label="${tr('rib.ribbon-tabs')}">${tabs}</div><span class="rb-spacer"></span><button type="button" class="rb rb-search" data-cmd="commandSearch" aria-label="${tr('rib.search-commands')}">${ic('search')}<span>${tr('rib.search-commands')}</span></button>${modeBtn('compact')}</div>
      <div class="rb-panels">${panels}</div>
    </div>
  </div>`;
}

/* ---------- layout steps (docs/RIBBON-STUDY.md 3.7) ---------- */
export const SIZE_ORDER = ['large', 'medium', 'small', 'popup'];
/**
 * The order in which groups shrink: one layout level at a time (all groups to medium, then all to small, then all to a
 * pop-up), inside a level by rank (lower first, the rightmost first on ties). The first group never shrinks to a pop-up
 * (Word keeps Home's first group whole) and a group of one control never becomes one. Pure: `groups` is
 * [{ rank, sizes?, single? }] in DOM order; returns [[index, size], ...].
 */
export function collapseSteps(groups) {
  const order = groups.map((g, i) => ({ ...g, i })).filter((g) => g.i > 0).sort((a, b) => a.rank - b.rank || b.i - a.i);
  const steps = [];
  for (const size of SIZE_ORDER.slice(1)) {
    for (const g of order) {
      if (g.sizes && !g.sizes.includes(size)) continue;
      if (size === 'popup' && g.single) continue;
      steps.push([g.i, size]);
    }
  }
  return steps;
}

const CTRL = '.rb, .rb-style-tile, select.rb-select, .rb-combo-input';
const shown = (el) => el.getClientRects().length > 0;

/* tabs, layout switch and contextual tab; `run(cmd, button)` executes a command */
export function wireRibbon(ribbon, { run, onModeChange, onPanelBuilt, focusDocument, modeKey = MODE_KEY, defaultMode = 'compact', describe = null }) {
  const tabs = [...ribbon.querySelectorAll('.rb-tab')];
  const tabEl = (id) => tabs.find((t) => t.dataset.tab === id);
  const panelEl = (id) => ribbon.querySelector(`#rb-panel-${id}`);
  let fly = null, current = 'home', inTable = false, lastCore = 'home', ctxIds = [], mode = 'compact', prevDocked = 'full';
  const states = new Map(); // command -> { disabled, pressed }, applied to panels built after the call
  const disabled = (el) => (el?.element ?? el)?.getAttribute?.('aria-disabled') === 'true';
  const act = (cmd, el) => { if (disabled(el) || states.get(cmd)?.disabled) return; run(cmd, el); if (mode === 'tabs') closeOverlay(); };
  const applyState = (root, cmd, st) => {
    for (const b of root.querySelectorAll(`[data-cmd="${CSS.escape(cmd)}"]`)) {
      if ('disabled' in st) b.setAttribute('aria-disabled', String(!!st.disabled));
      if ('pressed' in st && b.hasAttribute('aria-pressed')) b.setAttribute('aria-pressed', String(!!st.pressed));
    }
  };

  /* ---- lazy panels (R25) and the roving tabindex of a panel (one Tab stop, R8) ---- */
  const rove = new WeakMap();
  const setRove = (panel, el) => { for (const c of panel.querySelectorAll(CTRL)) c.tabIndex = c === el ? 0 : -1; rove.set(panel, el); };
  const resetRove = (panel) => { const keep = rove.get(panel); setRove(panel, keep && shown(keep) ? keep : [...panel.querySelectorAll(CTRL)].find(shown) || panel.querySelector(CTRL)); };
  const build = (id) => {
    const p = panelEl(id); if (!p || p.dataset.built) return p;
    const tpl = ribbon.querySelector(`template[data-tpl="${id}"]`); if (!tpl) return p;
    p.append(tpl.content.cloneNode(true)); p.dataset.built = '1';
    for (const [cmd, st] of states) applyState(p, cmd, st);
    resetRove(p); onPanelBuilt?.(id, p);
    return p;
  };
  ribbon.addEventListener('focusin', (e) => { const p = e.target.closest('.rb-panel'); const c = e.target.closest(CTRL); if (p && c) setRove(p, c); });

  /* ---- overlay of the tabs-only mode (R18) ---- */
  const outsideOverlay = (e) => { if (!ribbon.contains(e.target) && !e.target.closest('.rb-flyout, .rb-listbox, .menu')) closeOverlay(); };
  function openOverlay() { if (mode !== 'tabs' || ribbon.classList.contains('is-open')) return; ribbon.classList.add('is-open'); build(current); document.addEventListener('mousedown', outsideOverlay, true); requestAnimationFrame(fit); }
  function closeOverlay() { closeFly(); ribbon.classList.remove('is-open'); document.removeEventListener('mousedown', outsideOverlay, true); }

  const select = (id, { focus = false } = {}) => {
    closeFly();
    current = id; if (!tabEl(id)?.classList.contains('rb-tab-ctx')) { lastCore = id; if (RIBBON_DEFAULTS.startTab === 'last') try { localStorage.setItem(lastTabKey(modeKey), id); } catch { /* storage unavailable */ } }
    for (const t of tabs) { const on = t.dataset.tab === id; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; if (on && focus) t.focus(); }
    for (const p of ribbon.querySelectorAll('.rb-panel')) p.hidden = p.dataset.panel !== id;
    if (mode !== 'compact') build(id);
    requestAnimationFrame(fit);
  };
  const setMode = (m, persist = true) => {
    closeFly(); if (!MODES.includes(m)) return;
    mode = m; ribbon.dataset.mode = m; if (m !== 'tabs') { prevDocked = m; closeOverlay(); }
    syncModeButtons();
    if (persist) saveMode(m, modeKey);
    if (m !== 'compact') build(current);
    onModeChange?.(m); requestAnimationFrame(() => { fit(); document.dispatchEvent(new CustomEvent('folio:ribbon-wired')); }); // the top bar's Undo/Redo follow what the ribbon shows (#518)
  };
  /* the button in the tab row names what it will do: from tabs only it docks the ribbon again */
  function syncModeButtons() {
    const to = mode === 'tabs' ? prevDocked : mode === 'full' ? 'compact' : 'full';
    for (const b of ribbon.querySelectorAll('.rb-mode')) { b.setAttribute('aria-label', tr(to === 'full' ? 'rib.show-full' : 'rib.show-simple')); b.dataset.tip = tr(to === 'full' ? 'rib.tip-full' : 'rib.tip-simple'); }
  }
  const stored = () => { try { return localStorage.getItem(lastTabKey(modeKey)); } catch { return null; } };
  const start = RIBBON_DEFAULTS.startTab === 'last' && tabEl(stored()) && !tabEl(stored()).classList.contains('rb-tab-ctx') ? stored() : 'home';
  mode = ribbonMode(modeKey, defaultMode); ribbon.dataset.mode = mode; if (mode !== 'tabs') prevDocked = mode; else prevDocked = defaultMode === 'tabs' ? 'full' : defaultMode;
  select(start); syncModeButtons(); onModeChange?.(mode);

  ribbon.addEventListener('change', (e) => { const sel = e.target.closest('select[data-cmd]'); if (sel) act(sel.dataset.cmd, sel); });
  /* automation hook (tests, KeyTips, search): build every panel now */
  ribbon.addEventListener('ribbon:build', () => { for (const t of tabs) build(t.dataset.tab); });
  const list = ribbon.querySelector('.rb-tablist');
  list.addEventListener('click', (e) => {
    const t = e.target.closest('.rb-tab'); if (!t) return;
    if (mode === 'tabs') { if (current === t.dataset.tab && ribbon.classList.contains('is-open')) return closeOverlay(); select(t.dataset.tab); return openOverlay(); }
    select(t.dataset.tab);
  });
  const toggleTabsOnly = () => setMode(mode === 'tabs' ? prevDocked : RIBBON_DEFAULTS.doubleClickMode);
  list.addEventListener('dblclick', (e) => { if (e.target.closest('.rb-tab')) toggleTabsOnly(); });
  list.addEventListener('keydown', (e) => {
    // DOM order: contextual tabs are moved after the core ones
    const vis = [...ribbon.querySelectorAll('.rb-tab')].filter((t) => !t.hidden); const i = vis.findIndex((t) => t.dataset.tab === current);
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (step) { e.preventDefault(); select(vis[(i + step + vis.length) % vis.length].dataset.tab, { focus: true }); }
    if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); select((e.key === 'Home' ? vis[0] : vis.at(-1)).dataset.tab, { focus: true }); }
    if (e.key === 'ArrowDown') { e.preventDefault(); if (mode === 'tabs') openOverlay(); const p = build(current); (p && rove.get(p) && shown(rove.get(p)) ? rove.get(p) : [...(p?.querySelectorAll(CTRL) || [])].find(shown))?.focus(); }
  });
  ribbon.addEventListener('mousedown', (e) => { if (e.target.closest('.rb, .rb-style-tile') && !e.target.closest('select')) e.preventDefault(); });
  ribbon.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cmd]');
    if (b?.dataset.cmd === 'commandSearch') return document.dispatchEvent(new CustomEvent('folio:command-search')); // the command palette, from the ribbon
    if (b?.dataset.cmd === 'ribbonMode') return setMode(mode === 'tabs' ? prevDocked : mode === 'full' ? 'compact' : 'full');
    const tile = e.target.closest('.rb-style-tile');
    if (tile) return act('style:' + tile.dataset.style, tile);
    if (b && b.tagName !== 'SELECT' && b.tagName !== 'INPUT') act(b.dataset.cmd, b);
  });

  /* ---- keyboard inside a panel or flyout (3.10): Left/Right between controls across groups, Ctrl+Left/Right between groups ---- */
  const navigate = (e, root) => {
    if (e.defaultPrevented || e.altKey || e.shiftKey) return;
    const t = e.target.closest(CTRL); if (!t || !root.contains(t)) return;
    const isInput = t.matches('.rb-combo-input') && !t.readOnly, isSelect = t.tagName === 'SELECT';
    const horiz = e.key === 'ArrowLeft' || e.key === 'ArrowRight';
    if (!horiz && e.key !== 'Home' && e.key !== 'End' && e.key !== 'ArrowUp') return;
    if (isSelect && !(horiz && e.ctrlKey)) return;
    if (isInput && !e.ctrlKey) {
      const atEdge = t.selectionStart === t.selectionEnd && (e.key === 'ArrowLeft' ? t.selectionStart === 0 : e.key === 'ArrowRight' ? t.selectionEnd === t.value.length : false);
      if (!(horiz && atEdge)) return;
    }
    const all = [...root.querySelectorAll(CTRL)].filter(shown); const i = all.indexOf(t); if (i < 0) return;
    let to = null;
    if (e.key === 'ArrowUp') { if (root.classList.contains('rb-flyout') || t.matches('.rb-combo-input')) return; e.preventDefault(); return void tabEl(current)?.focus(); }
    if (e.key === 'Home') to = all[0]; else if (e.key === 'End') to = all.at(-1);
    else if (e.ctrlKey) {
      const gs = [...new Set(all.map((c) => c.closest('.rb-g')))]; const gi = gs.indexOf(t.closest('.rb-g'));
      const ng = gs[(gi + (e.key === 'ArrowRight' ? 1 : -1) + gs.length) % gs.length]; to = all.find((c) => c.closest('.rb-g') === ng);
    } else to = all[(i + (e.key === 'ArrowRight' ? 1 : -1) + all.length) % all.length];
    if (!to) return; e.preventDefault(); to.focus();
  };
  const escape = (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    if (!e.target.closest('.rb-panel, .rb-tablist, .rb-compact, .rb-quick') || e.target.closest('.rb-combo-input[aria-expanded="true"]')) return; // an open list takes Esc itself
    e.preventDefault();
    if (mode === 'tabs' && ribbon.classList.contains('is-open')) { closeOverlay(); tabEl(current)?.focus(); } else focusDocument?.();
  };
  ribbon.addEventListener('keydown', (e) => { navigate(e, ribbon.querySelector(`#rb-panel-${current}`) || ribbon); escape(e); });
  const foldKey = (e) => { if (e.key === 'F1' && (e.ctrlKey || e.metaKey) && ribbon.isConnected && shown(ribbon)) { e.preventDefault(); toggleTabsOnly(); } };
  document.addEventListener('keydown', foldKey);

  /* ---- fit (R11-R14): shrink groups step by step, then fold the trailing ones into one overflow button ---- */
  function fit() {
    if (mode === 'compact' || (mode === 'tabs' && !ribbon.classList.contains('is-open'))) return;
    const panel = panelEl(current); if (!panel || panel.hidden || !panel.dataset.built) return;
    closeFly();
    const bar = panel.querySelector('.rb-bar'), more = bar.querySelector('.rb-ovf'), groups = [...bar.querySelectorAll('.rb-g')];
    for (const g of groups) { g.classList.remove('is-collapsed', 'is-overflow'); delete g.dataset.size; }
    more.hidden = true;
    const over = () => panel.scrollWidth > panel.clientWidth + 1;
    if (over()) {
      const steps = collapseSteps(groups.map((g) => ({ rank: +g.dataset.rank, sizes: g.dataset.sizes?.split(' '), single: !!g.dataset.single })));
      for (const [i, size] of steps) { if (!over()) break; groups[i].dataset.size = size; groups[i].classList.toggle('is-collapsed', size === 'popup'); }
      if (over()) { more.hidden = false; for (let i = groups.length - 1; i > 0 && over(); i--) groups[i].classList.add('is-overflow'); if (!groups.some((g) => g.classList.contains('is-overflow'))) more.hidden = true; }
    }
    resetRove(panel);
  }
  let fitRaf = 0;
  new ResizeObserver(() => { cancelAnimationFrame(fitRaf); fitRaf = requestAnimationFrame(fit); }).observe(ribbon);

  /* ---- flyouts: a collapsed group's body, or the groups of the overflow button ---- */
  function closeFly() {
    if (!fly) return; const { opener, restore, el } = fly; fly = null;
    opener.setAttribute('aria-expanded', 'false'); restore(); el.remove();
    document.removeEventListener('mousedown', outsideFly, true);
  }
  function outsideFly(e) { if (fly && !fly.el.contains(e.target) && !fly.opener.contains(e.target) && !e.target.closest('.rb-listbox')) closeFly(); }
  const openFly = (opener, label, nodes, restore, multi) => {
    const el = document.createElement('div');
    el.className = `rb-flyout${multi ? ' rb-flyout-multi' : ''}`; el.setAttribute('role', 'group'); el.setAttribute('aria-label', label); el.append(...nodes); document.body.append(el);
    const r = opener.getBoundingClientRect(); el.style.top = `${r.bottom + 4}px`; el.style.left = `${Math.max(8, Math.min(r.left, innerWidth - el.offsetWidth - 8))}px`;
    opener.setAttribute('aria-expanded', 'true'); fly = { el, opener, restore };
    el.addEventListener('mousedown', (ev) => { if (ev.target.closest('.rb, .rb-style-tile')) ev.preventDefault(); });
    el.addEventListener('click', (ev) => { const tile = ev.target.closest('.rb-style-tile'); const b = ev.target.closest('[data-cmd]'); if (!tile && !b) return; if (b?.tagName === 'SELECT' || b?.tagName === 'INPUT' || disabled(b)) return; if (tile) act('style:' + tile.dataset.style, tile); else act(b.dataset.cmd, b); closeFly(); }); // run first: a menu anchors on the control while it is still shown
    el.addEventListener('change', (ev) => { const sel = ev.target.closest('select[data-cmd]'); if (sel) act(sel.dataset.cmd, sel); });
    wireCombos(el, { run: act, describe });
    el.addEventListener('keydown', (ev) => { navigate(ev, el); if (ev.defaultPrevented) return; if (ev.key === 'Escape') { ev.preventDefault(); closeFly(); opener.focus(); } });
    document.addEventListener('mousedown', outsideFly, true);
    [...el.querySelectorAll(CTRL)].find(shown)?.focus({ preventScroll: true });
  };
  ribbon.addEventListener('click', (e) => {
    const gm = e.target.closest('.rb-g-more'), om = e.target.closest('.rb-ovf'); const opener = gm || om; if (!opener) return;
    e.stopPropagation();
    if (fly?.opener === opener) return closeFly(); closeFly();
    if (gm) {
      const group = gm.closest('.rb-g'), body = group.querySelector('.rb-g-body');
      openFly(gm, group.getAttribute('aria-label'), [body], () => group.insertBefore(body, group.querySelector('.rb-g-label')));
    } else {
      const bar = om.closest('.rb-bar'), gs = [...bar.querySelectorAll('.rb-g.is-overflow')], flags = gs.map((g) => g.classList.contains('is-collapsed'));
      gs.forEach((g) => g.classList.remove('is-overflow', 'is-collapsed'));
      openFly(om, tr('rib.more'), gs, () => gs.forEach((g, i) => { g.classList.add('is-overflow'); g.classList.toggle('is-collapsed', flags[i]); bar.insertBefore(g, om); }), true);
    }
  }, true);
  wireCombos(ribbon, { run: act, describe });
  const keytips = wireKeyTips(ribbon, {
    visible: () => mode !== 'compact' && shown(ribbon.querySelector('.rb-tablist')),
    tabs: () => tabs.filter((t) => !t.hidden).map((t) => ({ id: t.dataset.tab, label: t.textContent, keytip: t.dataset.keytip, el: t })),
    select: (id) => { if (mode === 'tabs') openOverlay(); select(id); },
    controls: () => [...(panelEl(current)?.querySelectorAll('.rb[data-cmd], .rb-combo-btn, .rb-style-tile') || [])].filter(shown)
      .map((el, i) => ({ id: `${el.dataset.cmd || 'c'}#${i}`, label: el.getAttribute('aria-label') || el.querySelector('span')?.textContent || el.dataset.style || '', el })),
    focusDocument,
  }, { allowMac: RIBBON_DEFAULTS.keytipsMac });
  setTimeout(() => document.dispatchEvent(new CustomEvent('folio:ribbon-wired')), 0); // the app hides its own Undo/Redo when a ribbon has them (#518)
  return {
    keytips,
    get mode() { return mode; },
    get open() { return ribbon.classList.contains('is-open'); },
    setMode, select, fit, build, openOverlay, closeOverlay,
    /* state of a command's controls: `disabled` keeps the control focusable and inert (R9), `pressed` is a toggle's state (R10) */
    setState(cmd, st = {}) {
      states.set(cmd, { ...states.get(cmd), ...st });
      applyState(ribbon, cmd, st);
      for (const f of document.querySelectorAll('.rb-flyout')) applyState(f, cmd, st);
    },
    /* contextual tabs (docs/RIBBON-STUDY.md 3.5): `ids` are the tabs that belong to the selection, shown after the core tabs in
       the order given; the others are hidden. `activate` switches to that tab (an object just inserted or double-clicked); a plain
       selection only shows it. When the tab in use goes away the last core tab comes back. The tabs stay in the arrow-key order. */
    setContext(ids = [], { activate = null } = {}) {
      let lostFocus = false;
      const same = ids.length === ctxIds.length && ids.every((x, i) => x === ctxIds[i]);
      ctxIds = [...ids];
      if (!same) {
        const tl_ = ribbon.querySelector('.rb-tablist');
        const ae = document.activeElement; // hiding or moving a tab drops its focus: give it back (also when it sits in a contextual panel that goes)
        const focused = tabs.find((t) => t === ae);
        const owner = tabs.find((t) => t.classList.contains('rb-tab-ctx') && ae && panelEl(t.dataset.tab)?.contains(ae));
        for (const t of tabs) if (t.classList.contains('rb-tab-ctx')) t.hidden = !ids.includes(t.dataset.tab);
        for (const id of ids) { const t = tabEl(id); if (t) tl_.append(t); }
        if (focused && !focused.hidden) focused.focus({ preventScroll: true });
        else if ((focused || owner)?.hidden) lostFocus = true; // the tab (or its panel) that had the focus went away: the core tab that takes over gets it
      }
      if (activate && ids.includes(activate)) { select(activate); return mode === 'tabs' ? openOverlay() : undefined; }
      const cur = tabEl(current);
      if (cur?.classList.contains('rb-tab-ctx') && cur.hidden) select(lastCore, { focus: lostFocus });
    },
    get context() { return [...ctxIds]; },
    /* show the Table tab while the cursor is in a table, as Word does; leaving the table goes back to Home */
    setTable(on) {
      if (on === inTable) return; inTable = on;
      const g = ribbon.querySelector('.rb-table'); if (g) g.hidden = !on;
      const tb = ribbon.querySelector('#rb-tab-table'); if (tb) tb.hidden = !on;
      if (!on && current === 'table') select('home');
    },
  };
}


/* ---------- combo boxes ---------- */
const comboOptions = (input) => { try { return JSON.parse(input.dataset.options || '[]'); } catch { return []; } };
/** show a value in every combo of a command (the ribbon's full and one-row layouts, and an open flyout) */
export function setComboValue(root, cmd, value) {
  const all = new Set([...root.querySelectorAll(`.rb-combo-input[data-cmd="${cmd}"]`), ...document.querySelectorAll(`.rb-flyout .rb-combo-input[data-cmd="${cmd}"]`)]);
  for (const input of all) {
    if (document.activeElement === input && input.getAttribute('aria-expanded') === 'true') continue; // the person is typing
    const v = String(value ?? '');
    const o = comboOptions(input).find(([ov]) => ov === v);
    input.dataset.value = v;
    input.value = input.dataset.label = o ? o[1] : v;
    if (input.dataset.font) input.style.fontFamily = v ? `"${v.replace(/"/g, '')}", var(--font-sans)` : '';
  }
}
let comboSeq = 0;
function wireCombos(root, { run, describe }) {
  let open = null; // { input, list, items, active, before }
  const close = (restore) => {
    if (!open) return;
    const { input, list, before } = open;
    if (restore) { input.value = before.label; input.dataset.value = before.value; }
    if (restore && input.dataset.font) input.style.fontFamily = before.value ? `"${before.value.replace(/"/g, '')}", var(--font-sans)` : '';
    input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); input.removeAttribute('aria-controls');
    list.remove(); open = null; document.removeEventListener('mousedown', outside, true); removeEventListener('blur', blurWin);
  };
  const outside = (e) => { if (open && !open.list.contains(e.target) && !open.input.parentElement.contains(e.target)) commitTyped(); };
  const blurWin = () => close(true);
  const commit = (value, label) => {
    if (!open) return;
    const { input } = open;
    input.dataset.value = value; input.dataset.label = label; input.value = label;
    close(false);
    run(input.dataset.cmd, { value, element: input, dataset: input.dataset, getBoundingClientRect: () => input.getBoundingClientRect() });
    if (input.dataset.font) input.style.fontFamily = value ? `"${value.replace(/"/g, '')}", var(--font-sans)` : '';
  };
  /** what was typed: an option it names, or (editable combos) the text itself, checked against data-min/max */
  const commitTyped = () => {
    if (!open) return;
    const { input, items, active } = open;
    const text = input.value.trim();
    if (input.readOnly) { if (active >= 0) return commit(items[active][0], items[active][1]); return close(true); }
    if (!text) return close(true);
    const exact = items.find(([v, l]) => l.toLowerCase() === text.toLowerCase() || v.toLowerCase() === text.toLowerCase());
    if (exact) return commit(exact[0], exact[1]);
    if (input.dataset.min) {
      const n = Number(text.replace(',', '.'));
      if (!Number.isFinite(n) || n < +input.dataset.min || n > +input.dataset.max) { input.classList.add('is-invalid'); setTimeout(() => input.classList.remove('is-invalid'), 600); return close(true); }
      const r = String(Math.round(n * 2) / 2); return commit(r, r); // Excel keeps sizes to half points
    }
    return commit(text, text);
  };
  const paint = () => {
    const { list, items, active, input } = open;
    list.replaceChildren(...items.map(([v, l], i) => {
      const li = document.createElement('div');
      li.className = 'rb-option'; li.id = `${list.id}-${i}`; li.setAttribute('role', 'option'); li.setAttribute('aria-selected', String(i === active)); li.dataset.i = i;
      const name = document.createElement('span'); name.className = 'rb-option-label'; name.textContent = l;
      if (input.dataset.font && v) name.style.fontFamily = `"${v.replace(/"/g, '')}", var(--font-sans)`;
      li.append(name);
      const hint = describe?.(input.dataset.cmd, v);
      if (hint) { const h = document.createElement('span'); h.className = 'rb-option-hint'; h.textContent = hint; li.append(h); }
      return li;
    }));
    if (active >= 0) { input.setAttribute('aria-activedescendant', `${list.id}-${active}`); list.children[active]?.scrollIntoView({ block: 'nearest' }); } else input.removeAttribute('aria-activedescendant');
  };
  const show = (input, filter = '') => {
    if (input.getAttribute('aria-disabled') === 'true') return;
    if (open && open.input !== input) commitTyped();
    const all = comboOptions(input);
    const f = filter.trim().toLowerCase();
    const items = f && !input.readOnly ? all.filter(([v, l]) => l.toLowerCase().includes(f) || v.toLowerCase().startsWith(f)) : all;
    if (!open) {
      const list = document.createElement('div');
      list.className = 'rb-listbox'; list.id = `rb-list-${++comboSeq}`; list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', input.getAttribute('aria-label'));
      list.addEventListener('mousedown', (e) => e.preventDefault());
      list.addEventListener('click', (e) => { const o = e.target.closest('.rb-option'); if (o) { const [v, l] = open.items[+o.dataset.i]; commit(v, l); } });
      document.body.append(list);
      // what to go back to on Escape: the last value set or chosen, not what is being typed
      open = { input, list, items, active: -1, before: { value: input.dataset.value, label: input.dataset.label ?? input.value } };
      input.setAttribute('aria-expanded', 'true'); input.setAttribute('aria-controls', list.id);
      document.addEventListener('mousedown', outside, true); addEventListener('blur', blurWin);
      const r = input.parentElement.getBoundingClientRect();
      list.style.minWidth = `${Math.max(r.width, input.dataset.font ? 200 : 0)}px`;
      list.style.left = `${Math.max(8, Math.min(r.left, innerWidth - Math.max(r.width, 200) - 8))}px`;
      const below = innerHeight - r.bottom - 12;
      list.style.maxHeight = `${Math.max(160, Math.min(360, below))}px`; list.style.top = `${r.bottom + 2}px`;
    }
    open.items = items;
    const cur = f ? 0 : items.findIndex(([v]) => v === input.dataset.value);
    open.active = items.length ? Math.max(0, cur) : -1;
    if (f && input.readOnly) open.active = -1;
    paint();
  };
  root.addEventListener('mousedown', (e) => {
    const btn = e.target.closest('.rb-combo-btn'); const input = e.target.closest('.rb-combo-input');
    if (btn) { e.preventDefault(); const i = btn.parentElement.querySelector('input'); if (open?.input === i) close(true); else { i.focus(); show(i); } }
    else if (input?.readOnly) { e.preventDefault(); input.focus(); if (open?.input === input) close(true); else show(input); }
  }, true);
  root.addEventListener('focusin', (e) => { const i = e.target.closest('.rb-combo-input'); if (i && !i.readOnly) requestAnimationFrame(() => { if (document.activeElement === i) i.select(); }); /* select() focuses in Chromium: not if the person moved on */ });
  root.addEventListener('input', (e) => { const i = e.target.closest('.rb-combo-input'); if (i) show(i, i.value); });
  root.addEventListener('keydown', (e) => {
    const input = e.target.closest('.rb-combo-input'); if (!input) return;
    const isOpen = open?.input === input;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen || e.altKey) { if (!isOpen) show(input); return; }
      const n = open.items.length; if (!n) return;
      open.active = (open.active + (e.key === 'ArrowDown' ? 1 : -1) + n) % n; paint();
      if (!input.readOnly) input.value = open.items[open.active][1];
    } else if (e.key === 'Enter') { e.preventDefault(); if (isOpen) { if (input.readOnly && open.active >= 0) { const [v, l] = open.items[open.active]; commit(v, l); } else commitTyped(); } else if (input.readOnly) show(input); else { show(input, input.value); commitTyped(); } }
    else if (e.key === 'Escape') { if (isOpen) { e.preventDefault(); e.stopPropagation(); close(true); } }
    else if (e.key === 'Tab') { if (isOpen) commitTyped(); }
    else if (e.key === ' ' && input.readOnly) { e.preventDefault(); if (!isOpen) show(input); }
  });
  root.addEventListener('focusout', (e) => { const i = e.target.closest('.rb-combo-input'); if (i && open?.input === i && !open.list.contains(e.relatedTarget)) commitTyped(); });
}
