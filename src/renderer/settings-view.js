// Folio — the Settings page (issue #159): it replaces the window's content, categories in the sidebar's place, one category on the right, a search that looks across
// every category, an All / Changed filter and a Reset for each setting that differs from Folio's default.
// This module draws the sheet and owns its navigation, search, filter and reset. It never saves anything itself: every
// control carries data-setting (or the updater's and the port's own hooks), and app.js's one change handler applies it.
// A reset sets the control back to its default and fires the same event a person would, so every side effect runs.
import { t as tr, instance } from './i18n.js';

/** the categories, in order; `id` is also what openSettings(which) accepts */
export const PANES = ['general', 'appearance', 'pages', 'dates', 'ai', 'features', 'about'];
/** each category's icon in the list (icons.js), so the list reads at a glance as System Settings does */
const PANE_ICON = { general: 'gear', appearance: 'palette', pages: 'doc', dates: 'calendar', ai: 'spark', features: 'plug', about: 'info' };
/** names other parts of Folio use for a place in Settings */
const ALIASES = { chat: 'ai', updates: 'general', meeting: 'features', sheets: 'features' };
export const paneOf = (which) => (PANES.includes(which) ? which : ALIASES[which] || null);

/** defaults used when the main process does not send one (it does for every key it knows) */
const FALLBACK = {
  language: 'en', keepRunning: false, openAtLogin: false, autoUpdate: false, homeAtStart: true,
  theme: 'system', uiScale: 1, motion: 'system', fontSize: 16, lineWidth: 72,
  pageFont: '', pageSmallText: false, pageFullWidth: false, spellcheck: true, smartTypography: true, pageBacklinks: 'count', remoteImages: false,
  dateStyle: 'relative', weekStart: 'auto', mcpEnabled: true, allowWrite: true, mcpPort: 47321,
};
export const UI_SCALES = [0.9, 1, 1.1, 1.25];
const SIZES = [14, 15, 16, 17, 18, 20, 22], WIDTHS = [60, 66, 72, 80, 96, 120];

let lastPane = 'general';
/** how the person last acted (pointer or keyboard), so a focus moved by the page only shows its ring to keyboard users */
let lastInputWasPointer = true;
addEventListener('pointerdown', () => { lastInputWasPointer = true; }, { capture: true, passive: true });
addEventListener('keydown', (e) => { if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) lastInputWasPointer = false; }, { capture: true, passive: true });

/**
 * Draw the page into `d` (#settings-page).
 * ctx: { settings, defaults, esc, icons, version, locales, dateStyles, weekStarts, dateLabel(style), backlinks, mcp, findKey }
 * Returns { pane, def }: the category shown and the default of a key.
 */
export function renderSettings(d, which, ctx) {
  const { esc, icons } = ctx, s = ctx.settings;
  const def = (k) => (ctx.defaults && k in ctx.defaults ? ctx.defaults[k] : FALLBACK[k]);
  const pane = paneOf(which) || lastPane;
  lastPane = pane;
  // the words a search also matches: this language's keywords, plus the English ones (people search "dark" in any language)
  const kw = (k) => { const key = `set.kw.${k}`; const here = tr(key), en = instance.t(key, { lng: 'en' }); return here === key ? '' : here === en ? here : `${here} ${en}`; };
  const reset = (k, name) => `<button class="btn btn-quiet set-reset" type="button" data-reset="${k}" aria-label="${esc(tr('set.reset-one', { name }))}" hidden>${esc(tr('set.reset'))}</button>`;
  const opts = (list, cur) => list.map(([v, label]) => `<option value="${esc(String(v))}"${String(v) === String(cur) ? ' selected' : ''}>${esc(label)}</option>`).join('');
  /** a row with a menu */
  const select = (k, id, title, sub, list) => `
    <div class="row" data-key="${k}" data-kw="${esc(kw(k))}"><div class="row-main"><label class="row-title" for="${id}">${esc(title)}</label>${sub ? `<span class="row-sub" id="${id}-h">${esc(sub)}</span>` : ''}</div>
      ${reset(k, title)}<select class="select" id="${id}" data-setting="${k}"${sub ? ` aria-describedby="${id}-h"` : ''}>${opts(list, value(k))}</select></div>`;
  /** a row with a switch */
  const toggle = (k, id, title, sub) => `
    <div class="row" data-key="${k}" data-kw="${esc(kw(k))}"><div class="row-main"><span class="row-title" id="${id}-l">${esc(title)}</span>${sub ? `<span class="row-sub" id="${id}-h">${esc(sub)}</span>` : ''}</div>
      ${reset(k, title)}<label class="switch"><input type="checkbox" role="switch" id="${id}" data-setting="${k}" aria-labelledby="${id}-l"${sub ? ` aria-describedby="${id}-h"` : ''}${value(k) ? ' checked' : ''}></label></div>`;
  const group = (title, rows, note = '', id = '') => `<section class="group"${id ? ` id="${id}"` : ''}>${title ? `<h3>${esc(title)}</h3>` : ''}${note ? `<p class="group-note">${esc(note)}</p>` : ''}<div class="rows">${rows}</div></section>`;
  function value(k) {
    const v = s[k], dv = def(k);
    if (k === 'pageBacklinks') return ctx.backlinks;
    if (k === 'smartTypography') return v !== false;
    if (k === 'language') return v || 'en';
    if (typeof dv === 'boolean') return v === undefined ? dv : !!v;
    if (typeof dv === 'number') return Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : dv;
    return v == null ? dv : v;
  }

  const panes = {
    general: group('', select('language', 'set-lang', tr('settings.language'), tr('settings.languageHint'), Object.entries(ctx.locales).map(([c, l]) => [c, l.name])))
      + group(tr('set.g-startup'), toggle('keepRunning', 'set-keep-running', tr('set.keep-running'), tr('set.keep-running-hint'))
        + toggle('openAtLogin', 'set-open-at-login', tr('set.open-at-login'), tr('set.open-at-login-hint'))
        + toggle('homeAtStart', 'set-home-at-start', tr('set.home-at-start'), tr('set.home-at-start-hint')))
      + `<section class="group" id="set-updates"><h3>${esc(tr('upd.title'))}</h3><div class="rows" id="set-updates-rows"></div></section>`
      + `<section class="group"><h3>${esc(tr('set.g-reset'))}</h3><div class="rows"><div class="row"><div class="row-main"><span class="row-title">${esc(tr('set.reset-all'))}</span><span class="row-sub">${esc(tr('set.reset-all-hint'))}</span></div>
          <button class="btn" type="button" data-reset-all>${esc(tr('set.reset-all-btn'))}</button></div></div></section>`,
    appearance: group(tr('set.g-interface'), select('theme', 'set-theme', tr('app.theme'), '', [['system', tr('app.match-system')], ['light', tr('app.light')], ['dark', tr('app.dark')]])
        + select('uiScale', 'set-ui-scale', tr('set.ui-scale'), tr('set.ui-scale-hint'), UI_SCALES.map((n) => [n, `${Math.round(n * 100)} %`]))
        + select('motion', 'set-motion', tr('set.motion'), tr('set.motion-hint'), [['system', tr('app.match-system')], ['reduce', tr('set.motion-reduce')]]))
      + group(tr('set.g-editor'), select('fontSize', 'set-size', tr('app.text-size'), tr('app.editor-and-preview'), SIZES.map((n) => [n, `${n} pt`]))
        + select('lineWidth', 'set-width', tr('app.line-length'), tr('app.characters-per-line'), WIDTHS.map((n) => [n, String(n)]))),
    pages: group(tr('set.g-new-pages'), select('pageFont', 'set-page-font', tr('settings.page-font'), tr('settings.page-defaults-hint'), [['', tr('appearance.font-sans')], ['serif', tr('appearance.font-serif')], ['mono', tr('appearance.font-mono')]])
        + toggle('pageSmallText', 'set-page-small', tr('settings.page-small-text'), tr('settings.page-small-text-hint'))
        + toggle('pageFullWidth', 'set-page-full', tr('settings.page-full-width'), tr('settings.page-full-width-hint')))
      + group(tr('app.writing'), toggle('spellcheck', 'set-spellcheck', tr('app.check-spelling'), '')
        + toggle('smartTypography', 'set-smart', tr('app.smart-quotes-and-dashes'), tr('app.typing-becomes-in-the-write-view')))
      + group(tr('set.g-links-media'), select('pageBacklinks', 'set-backlinks', tr('app.page-backlinks'), tr('app.page-backlinks-hint'), [['expanded', tr('app.page-backlinks-expanded')], ['count', tr('app.page-backlinks-count')], ['off', tr('app.page-backlinks-off')]])
        + toggle('remoteImages', 'set-remote-images', tr('app.load-remote-images-always'), tr('app.load-remote-images-always-help'))),
    dates: group('', select('dateStyle', 'set-date', tr('date.setting'), tr('date.setting-hint'), ctx.dateStyles.map((k) => [k, ctx.dateLabel(k)]))
        + select('weekStart', 'set-week', tr('date.week-start'), tr('date.week-start-hint'), ctx.weekStarts.map((k) => [k, { auto: tr('date.week-auto'), monday: tr('date.week-monday'), sunday: tr('date.week-sunday'), saturday: tr('date.week-saturday') }[k]]))),
    ai: group(tr('set.g-ai-access'), toggle('mcpEnabled', 'set-mcp-enabled', tr('app.allow-ai-access'), ctx.mcp?.port ? tr('set.ai-listening', { port: ctx.mcp.port }) : tr('set.ai-stopped'))
        + toggle('allowWrite', 'set-allow-write', tr('app.let-ai-edit-notes'), tr('app.off-means-assistants-can-only-read-and'))
        + `<div class="row"><div class="row-main"><span class="row-title">${esc(tr('app.connect-your-ai'))}</span><span class="row-sub">${esc(tr('set.connect-hint'))}</span></div><button class="btn" type="button" data-open-ai>${esc(tr('set.connect-btn'))}</button></div>`)
      + `<section class="group" id="set-chat" aria-busy="true"></section>`
      + group(tr('app.ai-server'), `<div class="row" data-key="mcpPort" data-kw="${esc(kw('mcpPort'))}"><div class="row-main"><label class="row-title" for="set-port">${esc(tr('app.port'))}</label><span class="row-sub field-help" id="port-help">${esc(tr('app.local-only-1024-to-65535'))}</span></div>
          ${reset('mcpPort', tr('app.port'))}<input class="input set-port" id="set-port" type="text" inputmode="numeric" name="port" autocomplete="off" value="${esc(String(value('mcpPort')))}" aria-describedby="port-help"></div>`),
    features: `<section class="group" id="set-features" aria-busy="true"><h3>${esc(tr('app.optional-features'))}</h3></section>`
      + `<section class="group" id="set-sheets-components" aria-busy="true"><h3>${esc(tr('sc.title'))}</h3></section>`,
    about: group('', `<div class="row"><div class="row-main"><span class="row-title">Folio ${esc(ctx.version || '')}</span><span class="row-sub">${esc(tr('app.based-on-folio-by-gabriele-vaudano-fre'))}</span></div>
          <button class="btn" type="button" data-open-url="https://github.com/gabrielevaudano98/folio">${esc(tr('app.source-code'))}</button></div>`),
  };
  const name = (p) => tr(`set.cat-${p}`);
  // a page, not a dialog: the categories take the sidebar's place and the settings the whole main area (Notion, System Settings)
  d.innerHTML = `
    <div class="settings-shell">
      <aside class="settings-side">
        <div class="settings-side-top drag"><button class="btn btn-quiet settings-back no-drag" type="button" data-close-settings aria-label="${esc(tr('set.back-label'))}" data-tip="${esc(tr('set.back-tip'))}">${icons.back}<span>${esc(tr('set.back'))}</span></button></div>
        <h2 class="settings-heading" id="settings-title">${esc(tr('app.settings-2'))}</h2>
        <nav class="settings-nav" role="tablist" aria-orientation="vertical" aria-label="${esc(tr('set.categories'))}">
          ${PANES.map((p) => `<button type="button" role="tab" id="set-tab-${p}" data-pane="${p}" aria-controls="set-pane-${p}" aria-selected="${p === pane}" tabindex="${p === pane ? 0 : -1}"><span class="set-tab-icon" aria-hidden="true">${icons[PANE_ICON[p]] || ''}</span><span class="set-tab-name">${esc(name(p))}</span><span class="set-dot" aria-hidden="true" hidden></span></button>`).join('')}
        </nav>
        <p class="settings-side-note">${esc(tr('app.saved-on-this-computer'))}</p>
      </aside>
      <div class="settings-main">
        <header class="settings-bar drag">
          <div class="settings-bar-inner">
          <div class="set-find no-drag" data-open="false">
            <button class="icon-btn set-find-btn" type="button" aria-label="${esc(tr('app.settings-search'))}" data-tip="${esc(tr('set.search-tip', { key: ctx.findKey || 'Ctrl+F' }))}" aria-expanded="false" aria-controls="settings-search">${icons.search}</button>
            <input class="set-find-input" type="search" id="settings-search" autocomplete="off" spellcheck="false" tabindex="-1" placeholder="${esc(tr('app.settings-search'))}" aria-label="${esc(tr('app.settings-search'))}" aria-controls="settings-body">
            <button class="icon-btn set-find-close" type="button" tabindex="-1" aria-label="${esc(tr('set.search-close'))}">${icons.close}</button>
          </div>
          <div class="segmented set-filter no-drag" role="radiogroup" aria-label="${esc(tr('set.filter'))}">
            <button type="button" role="radio" data-filter="all" aria-checked="true">${esc(tr('set.filter-all'))}</button>
            <button type="button" role="radio" data-filter="changed" aria-checked="false">${esc(tr('set.filter-changed'))} <span class="set-count" id="set-changed-count"></span></button>
          </div>
          </div>
          <div class="winctl-space"></div>
        </header>
        <div class="settings-body" id="settings-body" data-view="pane">
          <div class="settings-col">
            <p class="settings-none" id="settings-none" role="status" hidden>${esc(tr('app.settings-none'))}</p>
            ${PANES.map((p) => `<div class="set-pane" id="set-pane-${p}" role="tabpanel" aria-labelledby="set-tab-${p}" data-pane="${p}"${p === pane ? '' : ' hidden'}><h3 class="set-pane-title">${esc(name(p))}</h3>${panes[p]}</div>`).join('')}
          </div>
        </div>
      </div>
    </div>`;
  const ol = d.querySelector('#set-open-at-login'); if (ol) ol.disabled = !value('keepRunning');
  return { pane, def };
}

/** the value a control holds now, in the type of its default */
function controlValue(row) {
  const c = row.querySelector('[data-setting], [data-update-auto], #set-port'); if (!c) return undefined;
  return c.type === 'checkbox' ? c.checked : c.value;
}
/** text is set only when it differs, so the sheet's own MutationObserver does not wake itself */
const setText = (el, v) => { if (el && el.textContent !== v) el.textContent = v; };
const same = (a, b) => (typeof b === 'boolean' ? !!a === b
  : typeof b === 'number' ? String(a).trim() !== '' && Number(a) === b // "047321" is the port 47321, saved as such
  : String(a) === String(b));

/**
 * Navigation, search, filter and reset for a page drawn by renderSettings. `def(key)` gives a default;
 * `resetAll()` puts every changed setting back (app.js: saves open notes, then reloads the window); `close()` leaves Settings.
 * Returns { mark, show, openFind } (mark: after the page changes outside a control event).
 */
export function bindSettings(d, { def, resetAll, close }) {
  const body = d.querySelector('#settings-body'), input = d.querySelector('#settings-search'), none = d.querySelector('#settings-none');
  let filter = 'all';
  const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const tabs = () => [...d.querySelectorAll('.settings-nav [role=tab]')];

  function show(p, { focus = false } = {}) {
    lastPane = p;
    for (const t of tabs()) { const on = t.dataset.pane === p; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; if (on && focus) t.focus(); }
    if (body.dataset.view === 'pane') for (const el of body.querySelectorAll('.set-pane')) el.hidden = el.dataset.pane !== p;
    body.scrollTop = 0;
  }
  /** a setting differs from its default: mark the row, show its Reset, count it per category */
  function mark() {
    let n = 0; const per = {};
    for (const row of body.querySelectorAll('.row[data-key]')) {
      const v = controlValue(row); if (v === undefined) continue;
      const changed = !same(v, def(row.dataset.key));
      row.toggleAttribute('data-changed', changed);
      const r = row.querySelector('[data-reset]'); if (r) r.hidden = !changed;
      if (changed) { n++; const p = row.closest('.set-pane')?.dataset.pane; per[p] = (per[p] || 0) + 1; }
    }
    setText(d.querySelector('#set-changed-count'), n ? String(n) : '');
    for (const t of tabs()) t.querySelector('.set-dot').hidden = !per[t.dataset.pane];
    const all = d.querySelector('[data-reset-all]'); if (all) all.disabled = !changedKeys().length; // AI permissions alone are not reset by it
    if (filter === 'changed') apply();
  }
  /** search and filter: with either on, every category shows, cut down to the rows that match */
  function apply() {
    const words = norm(input.value).split(/\s+/).filter(Boolean), searching = words.length > 0 || filter === 'changed';
    body.dataset.view = searching ? 'results' : 'pane';
    let any = false;
    for (const pane of body.querySelectorAll('.set-pane')) {
      const paneName = norm(pane.querySelector('.set-pane-title')?.textContent || '');
      let paneShown = 0;
      for (const g of pane.querySelectorAll('.group')) {
        const head = paneName + ' ' + norm(g.querySelector('h3')?.textContent || ''); let shown = 0;
        for (const r of g.querySelectorAll('.row')) {
          // what a row is called and what it is for, never its menu's options or its Reset button ("mono" or "reset" would match everything)
          const main = r.querySelector('.row-main'), named = [...r.querySelectorAll('[aria-label]:not([data-reset])')].map((e) => e.getAttribute('aria-label')).join(' ');
          const text = head + ' ' + norm((main ? main.textContent : r.textContent) + ' ' + (r.dataset.kw || '') + ' ' + named);
          const ok = (!searching || words.every((w) => text.includes(w))) && (filter !== 'changed' || r.hasAttribute('data-changed'));
          r.hidden = !ok; if (ok) shown++;
        }
        g.hidden = searching && !shown && !(filter === 'all' && words.every((w) => head.includes(w)));
        if (!g.hidden) paneShown++;
      }
      pane.hidden = searching ? !paneShown : pane.dataset.pane !== lastPane;
      if (searching && paneShown) any = true;
    }
    setText(none, filter === 'changed' && !words.length ? none.dataset.noneChanged : none.dataset.noneSearch);
    none.hidden = !searching || any;
  }
  none.dataset.noneSearch = none.textContent; none.dataset.noneChanged = tr('set.none-changed');

  d.querySelector('.settings-nav').addEventListener('click', (e) => {
    const t = e.target.closest('[role=tab]'); if (!t) return;
    if (input.value || filter !== 'all') { input.value = ''; setFilter('all'); }
    show(t.dataset.pane); apply();
  });
  d.querySelector('.settings-nav').addEventListener('keydown', (e) => {
    const list = tabs(), i = list.indexOf(document.activeElement); if (i < 0) return;
    const j = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: list.length - 1 }[e.key]; if (j === undefined) return;
    e.preventDefault(); const t = list[(j + list.length) % list.length];
    if (input.value || filter !== 'all') { input.value = ''; setFilter('all'); }
    show(t.dataset.pane, { focus: true }); apply();
  });
  function setFilter(f) {
    filter = f;
    for (const b of d.querySelectorAll('[data-filter]')) b.setAttribute('aria-checked', String(b.dataset.filter === f));
  }
  d.querySelector('.set-filter').addEventListener('click', (e) => { const b = e.target.closest('[data-filter]'); if (!b) return; setFilter(b.dataset.filter); apply(); });
  d.querySelector('.set-filter').addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return; e.preventDefault();
    const f = filter === 'all' ? 'changed' : 'all'; setFilter(f); apply(); d.querySelector(`[data-filter="${f}"]`).focus();
  });
  /* the search is an icon until it is wanted: a click, Mod+F or simply typing while Settings is open opens it */
  const find = d.querySelector('.set-find'), findBtn = d.querySelector('.set-find-btn'), findClose = d.querySelector('.set-find-close');
  function openFind(text) {
    if (find.dataset.open !== 'true') { find.dataset.open = 'true'; findBtn.setAttribute('aria-expanded', 'true'); input.tabIndex = 0; findClose.tabIndex = 0; findBtn.tabIndex = -1; }
    if (text != null) { input.value += text; apply(); }
    input.focus();
  }
  function closeFind() {
    if (input.value) { input.value = ''; apply(); }
    find.dataset.open = 'false'; findBtn.setAttribute('aria-expanded', 'false'); input.tabIndex = -1; findClose.tabIndex = -1; findBtn.tabIndex = 0;
    findBtn.focus();
  }
  findBtn.addEventListener('click', () => openFind());
  findClose.addEventListener('click', closeFind);
  input.addEventListener('input', apply);
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault(); e.stopPropagation();
    if (input.value) { input.value = ''; apply(); } else closeFind();
  });
  input.addEventListener('blur', () => { if (!input.value) setTimeout(() => { if (!input.value && !find.contains(document.activeElement)) { find.dataset.open = 'false'; findBtn.setAttribute('aria-expanded', 'false'); input.tabIndex = -1; findClose.tabIndex = -1; findBtn.tabIndex = 0; } }, 120); });
  d.querySelector('.settings-shell').addEventListener('keydown', (e) => {
    const field = e.target.closest('input, select, textarea, [contenteditable="true"]');
    // a field you type into (the port, an API key) keeps the first Escape: it only leaves the field; switches and menus go straight back
    const typing = e.target.closest('textarea, [contenteditable="true"], input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button])');
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); openFind(); return; }
    if (e.key === 'Escape') { e.preventDefault(); if (typing) d.querySelector('.settings-nav [aria-selected="true"]')?.focus(); else close(); return; }
    // typing a letter anywhere but a field starts a search with it
    if (!field && e.key.length === 1 && e.key !== ' ' && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); openFind(e.key); }
  });
  d.querySelector('[data-close-settings]').addEventListener('click', () => close());
  // opened with the mouse: the category that takes focus shows no ring until a key is pressed (the ring is for keyboard use)
  const shell = d.querySelector('.settings-shell');
  if (lastInputWasPointer) shell.dataset.quietFocus = '';
  shell.addEventListener('keydown', () => delete shell.dataset.quietFocus, { capture: true });

  body.addEventListener('click', async (e) => {
    const r = e.target.closest('[data-reset]');
    if (r) {
      const row = r.closest('.row'), c = row.querySelector('[data-setting], [data-update-auto], #set-port'), dv = def(r.dataset.reset);
      if (c.type === 'checkbox') c.checked = !!dv; else c.value = String(dv);
      c.dispatchEvent(new Event(c.id === 'set-port' ? 'input' : 'change', { bubbles: true }));
      // keep the focus in the row (the Reset button hides itself)
      c.focus(); mark(); return;
    }
    if (e.target.closest('[data-reset-all]')) resetAll(changedKeys());
  });
  // Reset all leaves what AI may do as the person set it: turning access or editing back on must be a choice made row by row
  const KEEP_ON_RESET_ALL = ['mcpEnabled', 'allowWrite'];
  function changedKeys() { return [...body.querySelectorAll('.row[data-key][data-changed]')].map((row) => row.dataset.key).filter((k) => !KEEP_ON_RESET_ALL.includes(k)); }
  body.addEventListener('change', () => mark());
  body.addEventListener('input', () => mark());
  // sections drawn later (optional features, chat, updates) are searched and marked as they appear
  new MutationObserver(() => { mark(); if (input.value || filter !== 'all') apply(); }).observe(body, { childList: true, subtree: true });
  mark();
  return { mark, show, openFind };
}

/** the patch that puts `keys` back to their defaults */
export const resetPatch = (keys, def) => Object.fromEntries(keys.map((k) => [k, def(k)]));
