// Folio — the Home screen: a full-window view of every file in the folder (Docs, Sheets, Slides, Boards), reached from the
// sidebar's Home button or shown when no file is open. New (one card per type plus a few templates), tabs (Recent,
// Favorites, All), search, kind filter, grouping, list or grid. The host (app.js) owns files, favourites and recents.
import { t as tr, locale } from './i18n.js';
import { KINDS, homeRows, groupRows, kindCounts } from './home-core.js';

import { esc } from '../shared/escape.js';
const PREF = 'folio.home';
const readPrefs = () => { try { const v = JSON.parse(localStorage.getItem(PREF) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };

/**
 * host: { icons, typeIcon(kind), workspace(): name, files(): Promise<[{path, modified}]>, recents(): {path: ms}, favs(): [path],
 *   toggleFav(path), open(path), newDoc(kind), gallery(), templates(): Promise<[{id, name}]>, useTemplate(item) }
 */
export function createHome(root, host) {
  const prefs = { tab: 'recent', view: 'list', group: 'none', sort: 'date', ...readPrefs() }; let kind = 'all', query = '', items = [], gen = 0;
  const save = () => { try { localStorage.setItem(PREF, JSON.stringify({ tab: prefs.tab, view: prefs.view, group: prefs.group, sort: prefs.sort })); } catch { /* a convenience only */ } };
  const kindName = (k) => tr(`app.type-${k}`);
  const when = (ms) => {
    if (!ms) return '';
    const d = new Date(ms);
    const same = new Date().getFullYear() === d.getFullYear();
    try {
      return d.toLocaleDateString(locale(), { day: 'numeric', month: 'short', ...(same ? {} : { year: 'numeric' }), hour: undefined });
    } catch {
      return d.toDateString();
    }
  };
  const groupLabel = (by, key) => by === 'folder' ? (key || tr('home.top-folder')) : by === 'type' ? kindName(key) : tr(`home.date-${key}`);

  root.innerHTML = `<div class="home-inner">
    <header class="home-head"><h1 id="home-title">${esc(tr('home.title'))}</h1><span class="home-ws" id="home-ws"></span><span class="rb-spacer"></span>
      <button class="icon-btn" type="button" id="home-close" aria-label="${esc(tr('home.close'))}" data-tip="${esc(tr('home.close'))} (Esc)">${host.icons.close || '×'}</button></header>
    <label class="home-search"><span class="search-glyph" aria-hidden="true"></span><input id="home-q" type="search" autocomplete="off" spellcheck="false" placeholder="${esc(tr('home.search'))}" aria-label="${esc(tr('home.search'))}"></label>
    <section class="home-new" aria-labelledby="home-new-h"><h2 id="home-new-h" class="home-h">${esc(tr('home.new'))}</h2><div class="home-cards" id="home-cards"></div></section>
    <div class="home-bar"><div class="home-tabs" role="tablist" aria-label="${esc(tr('home.title'))}" id="home-tabs"></div><span class="rb-spacer"></span>
      <label class="home-sel"><span class="visually-hidden">${esc(tr('home.group-by'))}</span><select class="rb-select" id="home-group">${['none', 'folder', 'date', 'type'].map((g) => `<option value="${g}">${esc(tr(`home.group-${g}`))}</option>`).join('')}</select></label>
      <label class="home-sel"><span class="visually-hidden">${esc(tr('home.sort'))}</span><select class="rb-select" id="home-sort"><option value="date">${esc(tr('home.sort-date'))}</option><option value="name">${esc(tr('home.sort-name'))}</option></select></label>
      <div class="home-seg" role="group" aria-label="${esc(tr('home.view'))}"><button type="button" class="icon-btn" data-layout="list" aria-label="${esc(tr('home.list'))}" data-tip="${esc(tr('home.list'))}">${host.icons.listBullet}</button><button type="button" class="icon-btn" data-layout="grid" aria-label="${esc(tr('home.grid'))}" data-tip="${esc(tr('home.grid'))}">${host.icons.grid}</button></div></div>
    <div class="home-chips" id="home-chips" role="group" aria-label="${esc(tr('home.kind'))}"></div>
    <p class="visually-hidden" id="home-status" role="status"></p><div class="home-results" id="home-results"></div></div>`;
  const $ = (s) => root.querySelector(s);
  const q = $('#home-q'), results = $('#home-results');

  const card = (k, name, desc, attr) => `<button type="button" class="home-card" ${attr}><span class="home-card-art" data-kind="${k}">${host.typeIcon(k)}</span><span class="home-card-name">${esc(name)}</span>${desc ? `<span class="home-card-desc">${esc(desc)}</span>` : ''}</button>`;
  async function paintCards() {
    const my = gen; let tpl = []; try { tpl = (await host.templates()).slice(0, 3); } catch { /* the gallery stays reachable */ }
    if (my !== gen) return; // a newer refresh has started: it draws the cards
    $('#home-cards').innerHTML = KINDS.map((k) => card(k, tr(`home.new-${k}`), tr(`home.new-${k}-d`), `data-new="${k}"`)).join('')
      + tpl.map((t, i) => card('md', t.name, tr('home.template'), `data-tpl="${i}"`)).join('')
      + card('md', tr('home.all-templates'), tr('home.all-templates-d'), 'data-gallery');
    root.__tpl = tpl;
  }
  function paintTabs() {
    $('#home-tabs').innerHTML = ['recent', 'favs', 'all'].map((t) => `<button type="button" role="tab" class="home-tab" data-tab="${t}" aria-selected="${prefs.tab === t}" tabindex="${prefs.tab === t ? 0 : -1}">${esc(tr(`home.tab-${t}`))}</button>`).join('');
    root.querySelectorAll('[data-layout]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.layout === prefs.view)));
    $('#home-group').value = prefs.group; $('#home-sort').value = prefs.sort;
  }
  /* a repaint rebuilds buttons: keep the keyboard on the control the person just used */
  const keep = (fn) => {
    const a = document.activeElement;
    const d = a && root.contains(a) ? a.dataset : {};
    const sel = d.tab
      ? `[data-tab="${d.tab}"]`
      : d.kind
        ? `[data-kind="${d.kind}"]`
        : d.layout
          ? `[data-layout="${d.layout}"]`
          : d.fav
            ? `[data-fav="${CSS.escape(d.fav)}"]`
            : '';
    fn();
    if (sel) root.querySelector(sel)?.focus();
  };
  function paint() {
    const args = { items, recents: host.recents(), favs: host.favs(), tab: prefs.tab, query, sort: prefs.sort };
    const counts = kindCounts(args); // a chosen kind stays chosen even when a search leaves it empty, so clearing the search brings its files back
    $('#home-chips').innerHTML = ['all', ...KINDS].map((k) => `<button type="button" class="home-chip" data-kind="${k}" aria-pressed="${kind === k}">${esc(k === 'all' ? tr('home.kind-all') : kindName(k))} <span class="home-count">${counts[k]}</span></button>`).join('');
    const rows = homeRows({ ...args, kind }); const groups = groupRows(rows, prefs.group); $('#home-status').textContent = tr('home.count', { n: rows.length });
    if (!rows.length) { results.innerHTML = `<p class="home-empty">${esc(query ? tr('home.no-match') : tr(`home.empty-${prefs.tab}`))}</p>`; return; }
    const item = (r) => {
      const dir = r.dir ? `<span class="home-dir">${esc(r.dir)}</span>` : '';
      const star = `<button type="button" class="icon-btn home-star${r.fav ? ' is-on' : ''}" data-fav="${esc(r.path)}" aria-pressed="${r.fav}" aria-label="${esc(tr(r.fav ? 'home.unfav' : 'home.fav', { name: r.title }))}">${r.fav ? host.icons.starFilled : host.icons.star}</button>`;
      return prefs.view === 'grid'
        ? `<div class="home-tile" role="listitem"><button type="button" class="home-open" data-open="${esc(r.path)}" title="${esc(r.path)}"><span class="home-thumb" data-kind="${r.kind}">${host.typeIcon(r.kind)}<span class="home-thumb-kind">${esc(kindName(r.kind))}</span></span><span class="home-name">${esc(r.title)}</span><span class="home-meta">${dir}<span>${esc(when(r.time))}</span></span></button>${star}</div>`
        : `<div class="home-row" role="listitem"><button type="button" class="home-open" data-open="${esc(r.path)}" title="${esc(r.path)}"><span class="home-ico" data-kind="${r.kind}">${host.typeIcon(r.kind)}</span><span class="home-name">${esc(r.title)}</span>${dir}<span class="home-kind">${esc(kindName(r.kind))}</span><span class="home-date">${esc(when(r.time))}</span></button>${star}</div>`;
    };
    results.innerHTML = groups
      .map(
        (g) =>
          `<section class="home-group">${g.key !== '' || prefs.group === 'folder' ? `<h3 class="home-gh">${esc(groupLabel(prefs.group, g.key))} <span class="home-count">${g.rows.length}</span></h3>` : ''}<div class="home-list ${prefs.view}" role="list">${g.rows.map(item).join('')}</div></section>`,
      )
      .join('');
  }
  async function refresh() {
    const my = ++gen; $('#home-ws').textContent = host.workspace() || '';
    paintTabs(); paintCards();
    try { const list = await host.files(); if (my !== gen) return; items = list; } catch { if (my !== gen) return; items = []; }
    if (prefs.tab === 'recent' && !Object.keys(host.recents()).some((p) => items.some((i) => i.path === p))) { prefs.tab = host.favs().length ? 'favs' : 'all'; paintTabs(); } // nothing opened yet: start where there is something to show
    paint();
  }
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || !root.contains(b)) return; const d = b.dataset;
    if (b.id === 'home-close') return api.close();
    if (d.open) { api.close(); return host.open(d.open); }
    if (d.fav) { host.toggleFav(d.fav); return void setTimeout(() => keep(paint), 150); } // the favourites are saved before they are read again
    if (d.new) { api.close(); return host.newDoc(d.new); }
    if (d.tpl != null) { api.close(); return host.useTemplate(root.__tpl[+d.tpl]); }
    if ('gallery' in d) { api.close(); return host.gallery(); }
    if (d.tab) { prefs.tab = d.tab; save(); return keep(() => { paintTabs(); paint(); }); }
    if (d.layout) { prefs.view = d.layout; save(); return keep(() => { paintTabs(); paint(); }); }
    if (d.kind) { kind = d.kind; return keep(paint); }
  });
  $('#home-tabs').addEventListener('keydown', (e) => { // arrows move between the tabs, as a tablist does
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return; const tabs = ['recent', 'favs', 'all']; const i = tabs.indexOf(prefs.tab); const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    e.preventDefault(); prefs.tab = n; save(); paintTabs(); paint(); $(`[data-tab="${n}"]`).focus();
  });
  q.addEventListener('input', () => { query = q.value.trim(); paint(); });
  $('#home-group').addEventListener('change', (e) => { prefs.group = e.target.value; save(); paint(); });
  $('#home-sort').addEventListener('change', (e) => { prefs.sort = e.target.value; save(); paint(); });
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (query) { q.value = ''; query = ''; paint(); } else api.close(); } });

  let from = null; // what had the focus before Home opened
  const behind = (on) => root.parentElement?.querySelectorAll(':scope > :not(#home)').forEach((el) => { if (on) el.setAttribute('inert', ''); else el.removeAttribute('inert'); }); // the sidebar and the editor are out of reach while Home covers them
  const api = {
    isOpen: () => !root.hidden,
    open() { if (!root.hidden) return; from = document.activeElement; root.hidden = false; behind(true); root.closest('.app')?.setAttribute('data-home', 'open'); q.value = ''; query = ''; refresh(); q.focus(); },
    close() { if (root.hidden) return; root.hidden = true; behind(false); root.closest('.app')?.removeAttribute('data-home'); if (from?.isConnected && !from.closest('[hidden]')) from.focus?.(); from = null; },
    toggle() { return api.isOpen() ? api.close() : api.open(); },
    repaint() { if (api.isOpen()) refresh(); },
  };
  return api;
}
