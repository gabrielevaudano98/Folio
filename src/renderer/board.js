// Folio — board surface: a draw.io-style canvas on top of board-md.
import { t as tr, tl } from './i18n.js';
import { LIBRARY, SHAPES, CONTAINERS, ARROWS, parseBoard, serializeBoard, splitBoardDoc, joinBoardDoc, autoLayout, edgePath, shapeSvg, labelBox, defaultSize, fitAuto, ports, applyEdgeStyle } from './board-core.js';

import { perDoc } from './history.js';

const NS = 'http://www.w3.org/2000/svg';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const GRID = 10;
const snap = (v) => Math.round(v / GRID) * GRID;
const FILLS = ['', '#ffffff', '#f2f2f2', '#e3e3e3', '#cfcfcf', '#a8a8a8', '#6e6e6e', '#3a3a3a', '#1c1c1c'];
const STROKES = ['', '#1c1c1c', '#5c5c5c', '#9a9a9a', '#d0d0d0', '#ffffff'];
const MARKERS = [['', tl('board', 'None')], ['arrow', tl('board', 'Arrow')], ['open', tl('board', 'Open arrow')], ['triangle', tl('board', 'Hollow triangle')], ['diamond', tl('board', 'Filled diamond')], ['diamondOpen', tl('board', 'Hollow diamond')], ['circle', tl('board', 'Circle')]];

let measureCtx, boards = 0;
function wrap(text, width, font) {
  measureCtx ||= document.createElement('canvas').getContext('2d');
  measureCtx.font = font;
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      const t = line ? line + ' ' + word : word;
      if (measureCtx.measureText(t).width > width && line) { out.push(line); line = word; } else line = t;
    }
    out.push(line);
  }
  return out;
}

export function mountBoard(host, ctx) {
  const { icons } = ctx;
  const uid = `bd${++boards}`; // ids for aria-activedescendant and aria-describedby, unique per board surface
  host.innerHTML = `
    <div class="sf-toolbar" role="toolbar" aria-label="${tr('board.board')}">
      <button class="rb" type="button" data-b="undo" aria-label="${tr('board.undo')}" data-tip="Undo (${ctx.keyLabel('Mod+Z')})">${icons.undo}</button>
      <button class="rb" type="button" data-b="redo" aria-label="${tr('board.redo')}" data-tip="Redo (${ctx.keyLabel('Mod+Shift+Z')})">${icons.redo}</button>
      <div class="sf-sep"></div>
      <button class="btn" type="button" data-b="layout" aria-haspopup="menu">${tr('board.auto-layout')}</button>
      <button class="btn" type="button" data-b="arrange" aria-haspopup="menu">${tr('board.arrange')}</button>
      <div class="sf-sep"></div>
      <button class="rb" type="button" data-b="zoom-out" aria-label="${tr('board.zoom-out')}">${icons.minus || '−'}</button>
      <button class="btn bd-zoom" type="button" data-b="fit" data-tip="${tr('board.fit-to-screen')}">100%</button>
      <button class="rb" type="button" data-b="zoom-in" aria-label="${tr('board.zoom-in')}">${icons.plus}</button>
      <div class="sf-spacer"></div>
      <span class="bd-errors" hidden></span>
      <button class="btn" type="button" data-b="export" aria-haspopup="menu">${icons.export} Export</button>
    </div>
    <div class="bd-main">
      <aside class="bd-lib" aria-label="${tr('board.shapes')}">
        <label class="sidebar-search bd-search"><span class="search-glyph">${icons.search}</span><input type="search" placeholder="${tr('board.search-shapes')}" aria-label="${tr('board.search-shapes')}"></label>
        <div class="bd-lib-list"></div>
      </aside>
      <div class="bd-canvas" tabindex="0" role="application" aria-roledescription="${tr('board.canvas-role')}" aria-label="${tr('board.canvas-name')}" aria-describedby="${uid}-keys">
        <p class="visually-hidden" id="${uid}-keys">${tr('board.canvas-keys')}</p>
        <div class="visually-hidden bd-live" aria-live="polite"></div>
        <svg class="bd-svg" xmlns="${NS}">
          <defs>
            <pattern id="bd-grid" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" class="bd-dot"/></pattern>
            ${markerDefs()}
          </defs>
          <rect class="bd-bg" width="100%" height="100%" fill="url(#bd-grid)"/>
          <g class="bd-view"><g class="bd-nodes-back"></g><g class="bd-edges"></g><g class="bd-nodes"></g><g class="bd-over"></g></g>
          <rect class="bd-marquee" hidden/>
        </svg>
        <textarea class="bd-editor" hidden spellcheck="true" aria-label="${tr('board.edit-label')}"></textarea>
        <div class="bd-empty" hidden><p><b>${tr('board.empty-board')}</b> ${tr('board.drag-a-shape-from-the-left-or-write-it')} <code>${tr('board.a-rect-idea')}</code>${tr('board.then')} <code>a -> b</code>.</p></div>
      </div>
      <aside class="bd-inspector" aria-label="${tr('board.format')}"></aside>
    </div>`;

  const svg = host.querySelector('.bd-svg'), viewG = host.querySelector('.bd-view');
  const nodesG = host.querySelector('.bd-nodes'), backG = host.querySelector('.bd-nodes-back'), edgesG = host.querySelector('.bd-edges'), overG = host.querySelector('.bd-over');
  const canvas = host.querySelector('.bd-canvas'), editorEl = host.querySelector('.bd-editor'), marquee = host.querySelector('.bd-marquee');
  const inspector = host.querySelector('.bd-inspector');

  let text = '', parts = null, model = { nodes: [], edges: [], comments: [], errors: [] };
  let sel = new Set(); // node ids and 'e:<index>'
  let view = { x: 40, y: 40, k: 1 }, fitted = false;
  const undo = [], redo = [];
  const docs = perDoc(undo, redo); let seen = false;
  // the tab whose board this surface holds (ctx.docKey): every change names it, so one that lands after the tab changed
  // (the label field waits for a pause) reaches that board and no other
  let doc = null;
  let clipboard = null;
  let linking = null; // connecting from the keyboard: { from: id, target: id | null }

  /* ---------- model io ---------- */
  function load(t) {
    text = t; parts = splitBoardDoc(t);
    model = parseBoard(parts.code);
    model.edges.forEach(applyEdgeStyle);
    autoLayout(model);
    const ids = new Set(model.nodes.map((n) => n.id));
    sel = new Set([...sel].filter((s) => (s.startsWith('e:') ? Number(s.slice(2)) < model.edges.length : ids.has(s))));
  }
  function commit({ history = true } = {}) {
    if (history) { undo.push(text); if (undo.length > 200) undo.shift(); redo.length = 0; }
    text = joinBoardDoc(parts, serializeBoard(model));
    render();
    ctx.onChange(text, doc);
  }
  const node = (id) => model.nodes.find((n) => n.id === id);
  /* ---------- names: what a screen reader says for a shape or a line ---------- */
  const typeName = (shape) => LIBRARY.flatMap(([, l]) => l).find(([x]) => x === shape)?.[1] || shape;
  const nameOf = (n) => { const l = String(n.label || '').trim(); return l && l !== n.id ? tr('board.shape-name', { label: l, type: typeName(n.shape) }) : `${typeName(n.shape)} ${n.id}`; };
  const edgeName = (e) => { const a = node(e.from), b = node(e.to); const s = tr('board.connector-name', { from: a ? nameOf(a) : e.from, to: b ? nameOf(b) : e.to }); return e.label ? `${s}, ${e.label}` : s; };
  const live = host.querySelector('.bd-live');
  /** say something politely; the same words twice in a row are said again */
  function say(msg) { live.textContent = ''; requestAnimationFrame(() => { live.textContent = msg; }); }
  const geoText = (n) => tr('board.say-geometry', { x: Math.round(n.x), y: Math.round(n.y), w: Math.round(n.w), h: Math.round(n.h) });
  /** after a keyboard move through the board: where the selection is (its name comes from aria-activedescendant) */
  function describe() {
    const ns = [...sel].filter((x) => !x.startsWith('e:')).map(node).filter(Boolean);
    if (sel.size > 1) return say(tr('board.say-many', { n: sel.size }));
    if (ns.length === 1) { const n = ns[0]; const k = model.edges.filter((e) => e.from === n.id || e.to === n.id).length; return say(`${nameOf(n)}. ${geoText(n)}. ${tr('board.say-connectors', { count: k, n: k })}`); }
    const e = model.edges[Number([...sel][0]?.slice(2))]; if (e) say(edgeName(e));
  }
  // a line has no id of its own: it is known by its ends and which of the lines between them it is, which deleting or
  // adding other lines does not change (its index in model.edges does)
  const edgeKey = (ed) => { const same = model.edges.filter((x) => x.from === ed.from && x.to === ed.to); return `${ed.from}\u0000${ed.to}\u0000${same.indexOf(ed)}`; };
  const edgeByKey = (k) => { const [from, to, nth] = k.split('\u0000'); return model.edges.filter((x) => x.from === from && x.to === to)[Number(nth)] || null; };
  /** what a selection entry points at, kept across a reload of the model: a node id, or `e:` and a line's key */
  const stableRef = (s) => (s.startsWith('e:') ? (model.edges[Number(s.slice(2))] ? 'e:' + edgeKey(model.edges[Number(s.slice(2))]) : null) : s);
  function newId(base) { const b = base.replace(/[^A-Za-z_]/g, '') || 'n'; let i = 1; while (node(b + i)) i++; return b + i; }

  /* ---------- render ---------- */
  function nodeMarkup(n) {
    const s = n.style;
    const vars = [s.stroke && `--b-stroke:${s.stroke}`, s.color && `--b-text:${s.color}`, s.width && `--b-sw:${s.width}`, s.opacity && `opacity:${s.opacity}`].filter(Boolean).join(';');
    const cls = ['b-node', s.dashed || s.line === 'dashed' ? 'b-dashed' : '', s.line === 'dotted' ? 'b-dotted' : '', sel.has(n.id) ? 'selected' : '', CONTAINERS.includes(n.shape) ? 'b-is-container' : ''].join(' ');
    let inner = shapeSvg(n);
    const fs = Number(s.size) || (n.shape === 'text' ? 15 : 13);
    const font = `${s.bold || ['class', 'interface', 'table'].includes(n.shape) ? 600 : 400} ${fs}px -apple-system, "Segoe UI", system-ui, sans-serif`;
    if (['class', 'interface', 'table'].includes(n.shape)) {
      const head = 30;
      inner += `<path class="b-line" d="M0,${head} H${n.w}"/>`;
      inner += n.shape === 'interface' ? `<text class="b-text" x="${n.w / 2}" y="12" text-anchor="middle" font-size="10">${tr('board.interface')}</text><text class="b-text" x="${n.w / 2}" y="25" text-anchor="middle" font-weight="600" font-size="${fs}">${esc(n.label)}</text>`
        : `<text class="b-text" x="${n.w / 2}" y="${head / 2 + 5}" text-anchor="middle" font-weight="600" font-size="${fs}">${esc(n.label)}</text>`;
      let y = head + 4;
      for (const l of n.body) {
        if (l.trim() === '--') { inner += `<path class="b-line" d="M0,${y + 2} H${n.w}"/>`; y += 8; continue; }
        if (n.shape === 'table') {
          const [name = '', type = '', ...rest] = l.trim().split(/\s+/);
          const key = rest.join(' ');
          inner += `<text class="b-text b-mono" x="8" y="${y + 15}" font-size="12">${key ? `<tspan font-weight="700" font-size="10">${esc(key)} </tspan>` : ''}${esc(name)}</text><text class="b-text b-muted b-mono" x="${n.w - 8}" y="${y + 15}" text-anchor="end" font-size="11">${esc(type)}</text>`;
        } else inner += `<text class="b-text b-mono" x="8" y="${y + 15}" font-size="12">${esc(l)}</text>`;
        y += 22;
      }
    } else if (n.shape === 'note' && n.body.length) {
      const lb = labelBox(n);
      const lines = [n.label, ...n.body].flatMap((l, i) => wrap(l, lb.w, font).map((t) => [t, i === 0]));
      inner += lines.map(([t, b], i) => `<text class="b-text" x="${lb.x}" y="${lb.y + 14 + i * 19}" font-size="${fs}"${b ? ' font-weight="600"' : ''}>${esc(t)}</text>`).join('');
    } else if (n.label && !(n.shape === 'initial' && n.label === n.id) && !(n.shape === 'final' && n.label === n.id) && !(n.shape === 'fork' && n.label === n.id)) {
      const lb = labelBox(n);
      if (lb.vertical) {
        inner += `<text class="b-text" font-weight="600" font-size="${fs}" text-anchor="middle" transform="translate(${lb.w / 2 + 5},${lb.h / 2}) rotate(-90)">${esc(n.label)}</text>`;
      } else {
        const lines = wrap(n.label, Math.max(20, lb.w), font);
        const lh = fs * 1.3, total = lines.length * lh;
        const va = lb.valign || s.valign || 'middle';
        const y0 = va === 'top' ? lb.y + fs : lb.y + (lb.h - total) / 2 + fs * 0.98;
        const al = s.align || lb.align || 'center';
        const x = al === 'left' ? lb.x : al === 'right' ? lb.x + lb.w : lb.x + lb.w / 2;
        const anchor = al === 'left' ? 'start' : al === 'right' ? 'end' : 'middle';
        inner += `<text class="b-text" font-size="${lb.size || fs}" text-anchor="${anchor}"${s.bold || lb.bold ? ' font-weight="600"' : ''}>${lines.map((l, i) => `<tspan x="${x}" y="${y0 + i * lh}">${esc(l)}</tspan>`).join('')}</text>`;
      }
    }
    return `<g class="${cls}" data-id="${esc(n.id)}" id="${uid}-n${model.nodes.indexOf(n)}" role="img" aria-label="${esc(nameOf(n))}" transform="translate(${n.x},${n.y})" style="${vars}">${inner}</g>`;
  }
  function edgeMarkup(e, i) {
    const a = node(e.from), b = node(e.to);
    if (!a || !b) return '';
    const { d, mid } = edgePath(a, b, e);
    const s = e.style;
    const label = e.label ? (() => {
      measureCtx ||= document.createElement('canvas').getContext('2d'); measureCtx.font = '12px -apple-system, "Segoe UI", sans-serif';
      const w = measureCtx.measureText(e.label).width + 10;
      return `<rect class="b-elabel-bg" x="${mid[0] - w / 2}" y="${mid[1] - 10}" width="${w}" height="20" rx="4"/><text class="b-text" x="${mid[0]}" y="${mid[1] + 4}" text-anchor="middle" font-size="12">${esc(e.label)}</text>`;
    })() : '';
    const vars = [s.stroke && `--b-stroke:${s.stroke}`, s.width && `--b-sw:${s.width}`].filter(Boolean).join(';');
    return `<g class="b-edge ${sel.has('e:' + i) ? 'selected' : ''}" data-e="${i}" id="${uid}-e${i}" role="img" aria-label="${esc(edgeName(e))}" style="${vars}">
      <path class="b-edge-hit" d="${d}"/>
      <path class="b-edge-line ${e.line === 'dashed' ? 'b-dash' : e.line === 'dotted' ? 'b-dot' : ''}" d="${d}"${e.start ? ` marker-start="url(#m-${e.start}-s)"` : ''}${e.end ? ` marker-end="url(#m-${e.end}-e)"` : ''}/>
      ${label}</g>`;
  }
  function render() {
    backG.innerHTML = model.nodes.filter((n) => CONTAINERS.includes(n.shape)).map(nodeMarkup).join('');
    nodesG.innerHTML = model.nodes.filter((n) => !CONTAINERS.includes(n.shape)).map(nodeMarkup).join('');
    edgesG.innerHTML = model.edges.map(edgeMarkup).join('');
    applyView(); drawOverlay(); renderInspector();
    // the selected shape or line is the canvas's active descendant: focus stays on the canvas, the name is read
    const first = [...sel][0];
    const ad = first == null ? null : first.startsWith('e:') ? `${uid}-e${first.slice(2)}` : node(first) ? `${uid}-n${model.nodes.indexOf(node(first))}` : null;
    if (ad && host.querySelector('#' + ad)) canvas.setAttribute('aria-activedescendant', ad); else canvas.removeAttribute('aria-activedescendant');
    if (linking) drawLinkTarget();
    host.querySelector('.bd-empty').hidden = model.nodes.length > 0;
    const errs = host.querySelector('.bd-errors');
    errs.hidden = !model.errors.length;
    errs.textContent = model.errors.length ? `${model.errors.length} ${model.errors.length === 1 ? 'line' : 'lines'} not understood, see code view` : '';
    errs.title = model.errors.map((e) => `Line ${e.line}: ${e.msg}`).join('\n');
    host.querySelector('[data-b="undo"]').disabled = !undo.length;
    host.querySelector('[data-b="redo"]').disabled = !redo.length;
    ctx.onStatus?.(`${model.nodes.length} ${model.nodes.length === 1 ? 'shape' : 'shapes'}, ${model.edges.length} ${model.edges.length === 1 ? 'connector' : 'connectors'}`);
  }
  function applyView() {
    viewG.setAttribute('transform', `translate(${view.x},${view.y}) scale(${view.k})`);
    host.querySelector('#bd-grid')?.setAttribute('patternTransform', `translate(${view.x},${view.y}) scale(${view.k})`);
    host.querySelector('.bd-zoom').textContent = `${Math.round(view.k * 100)}%`;
  }
  function drawOverlay(hoverId) {
    let h = '';
    const nodesSel = [...sel].filter((s) => !s.startsWith('e:')).map(node).filter(Boolean);
    if (nodesSel.length === 1) {
      const n = nodesSel[0], hs = 7 / view.k;
      h += `<rect class="bd-sel" x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" style="stroke-width:${1.5 / view.k}"/>`;
      for (const [k, x, y] of handles(n)) h += `<rect class="bd-handle" data-h="${k}" x="${x - hs / 2}" y="${y - hs / 2}" width="${hs}" height="${hs}" style="stroke-width:${1 / view.k}"/>`;
    } else for (const n of nodesSel) h += `<rect class="bd-sel" x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" style="stroke-width:${1.5 / view.k}"/>`;
    const portFor = hoverId ? node(hoverId) : nodesSel.length === 1 ? nodesSel[0] : null;
    if (portFor && !CONTAINERS.includes(portFor.shape)) for (const [k, [x, y]] of Object.entries(ports(portFor))) h += `<circle class="bd-port" data-port="${k}" data-node="${esc(portFor.id)}" cx="${x}" cy="${y}" r="${5 / view.k}" style="stroke-width:${1.5 / view.k}"/>`;
    overG.innerHTML = h;
  }
  const handles = (n) => [['nw', n.x, n.y], ['n', n.x + n.w / 2, n.y], ['ne', n.x + n.w, n.y], ['e', n.x + n.w, n.y + n.h / 2], ['se', n.x + n.w, n.y + n.h], ['s', n.x + n.w / 2, n.y + n.h], ['sw', n.x, n.y + n.h], ['w', n.x, n.y + n.h / 2]];

  function fit() {
    const r = canvas.getBoundingClientRect();
    if (!model.nodes.length || !r.width) { view = { x: 40, y: 40, k: 1 }; applyView(); return; }
    const minX = Math.min(...model.nodes.map((n) => n.x)) - 40, minY = Math.min(...model.nodes.map((n) => n.y)) - 40;
    const maxX = Math.max(...model.nodes.map((n) => n.x + n.w)) + 40, maxY = Math.max(...model.nodes.map((n) => n.y + n.h)) + 60;
    const k = Math.min(1.5, Math.max(0.15, Math.min(r.width / (maxX - minX), r.height / (maxY - minY))));
    view = { k, x: (r.width - (maxX - minX) * k) / 2 - minX * k, y: (r.height - (maxY - minY) * k) / 2 - minY * k };
    applyView(); drawOverlay();
  }
  function zoomAt(k, cx, cy) {
    k = Math.max(0.1, Math.min(4, k));
    view.x = cx - (cx - view.x) * (k / view.k); view.y = cy - (cy - view.y) * (k / view.k); view.k = k;
    applyView(); drawOverlay();
  }
  const toModel = (ev) => { const r = svg.getBoundingClientRect(); return [(ev.clientX - r.left - view.x) / view.k, (ev.clientY - r.top - view.y) / view.k]; };

  /* ---------- library ---------- */
  function libTile(shape, name) {
    const [w, h] = defaultSize(shape);
    const n = { shape, w, h: h || 80, label: '', style: {}, body: shape === 'class' ? ['+ field', '--', '+ method()'] : shape === 'table' ? ['id uuid PK', 'name text'] : [], id: '' };
    fitAuto(n);
    const pad = 6, k = Math.min(40 / (n.w + pad * 2), 32 / (n.h + pad * 2 + (shape === 'actor' ? 0 : 0)));
    return `<button class="bd-tile" type="button" tabindex="-1" draggable="true" data-shape="${shape}" aria-label="${esc(name)}" data-tip="${esc(name)}">
      <svg viewBox="${-pad - 10} ${-pad} ${n.w + pad * 2 + 20} ${n.h + pad * 2}" width="44" height="34">${shapeSvg(n)}</svg></button>`;
  }
  function renderLib(q = '') {
    const ql = q.trim().toLowerCase();
    host.querySelector('.bd-lib-list').innerHTML = LIBRARY.map(([cat, list]) => {
      const items = list.filter(([s, name]) => !ql || name.toLowerCase().includes(ql) || s.includes(ql) || cat.toLowerCase().includes(ql));
      return items.length ? `<details class="bd-cat" open><summary>${esc(cat)}</summary><div class="bd-tiles">${items.map(([s, name]) => libTile(s, name)).join('')}</div></details>` : '';
    }).join('') || '<p class="side-empty">' + tr('board.no-shapes-match') + '</p>';
    host.querySelector('.bd-lib-list .bd-tile')?.setAttribute('tabindex', '0');
  }
  // the shape library is one stop in the Tab order: arrows (three tiles a row), Home and End move, Enter adds the shape
  host.querySelector('.bd-lib-list').addEventListener('keydown', (e) => {
    const t = e.target.closest('.bd-tile'); if (!t) return;
    const tiles = [...host.querySelectorAll('.bd-lib-list details[open] .bd-tile')], i = tiles.indexOf(t);
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, ArrowDown: i + 3, ArrowUp: i - 3, Home: 0, End: tiles.length - 1 }[e.key];
    if (to === undefined || i < 0) return;
    e.preventDefault();
    const next = tiles[Math.max(0, Math.min(tiles.length - 1, to))];
    tiles.forEach((x) => x.setAttribute('tabindex', '-1')); next.setAttribute('tabindex', '0'); next.focus();
  });
  host.querySelector('.bd-lib-list').addEventListener('focusin', (e) => {
    const t = e.target.closest('.bd-tile'); if (!t) return;
    host.querySelectorAll('.bd-lib-list .bd-tile[tabindex="0"]').forEach((x) => x !== t && x.setAttribute('tabindex', '-1')); t.setAttribute('tabindex', '0');
  });
  function addShape(shape, at) {
    const [w, h] = defaultSize(shape);
    const r = canvas.getBoundingClientRect();
    const [cx, cy] = at || [(r.width / 2 - view.x) / view.k, (r.height / 2 - view.y) / view.k];
    const name = LIBRARY.flatMap(([, l]) => l).find(([s]) => s === shape)?.[1] || shape;
    const n = { id: newId(shape), shape, label: ['initial', 'final', 'fork'].includes(shape) ? '' : name, x: snap(cx - w / 2), y: snap(cy - (h || 60) / 2), w, h, style: {}, body: [] };
    if (shape === 'class') { n.label = 'ClassName'; n.body = ['+ attribute: Type', '--', '+ operation(): void']; }
    if (shape === 'interface') { n.label = 'InterfaceName'; n.body = ['+ operation(): void']; }
    if (shape === 'table') { n.label = 'entity'; n.body = ['id uuid PK', 'name text', 'created_at timestamp']; }
    if (['initial', 'final', 'fork'].includes(shape)) n.label = n.id;
    fitAuto(n);
    model.nodes.push(n);
    sel = new Set([n.id]);
    commit();
    if (!['initial', 'final', 'fork'].includes(shape)) setTimeout(() => editLabel(n.id), 0);
  }

  /* ---------- label editor ---------- */
  let labelEdit = null; // the label being typed on the canvas: { write() keeps it open, done(save) closes it }
  function editLabel(id) {
    const n = node(id) ?? null;
    const edge = id.startsWith?.('e:') ? model.edges[Number(id.slice(2))] : null;
    if (!n && !edge) return;
    const r = canvas.getBoundingClientRect();
    let box;
    if (n) { const lb = ['class', 'interface', 'table', 'note'].includes(n.shape) ? { x: 0, y: 0, w: n.w, h: Math.max(n.h, 80) } : labelBox(n); box = { x: n.x + lb.x, y: n.y + lb.y, w: Math.max(lb.w, 120), h: Math.max(lb.h, 36) }; }
    else { const { mid } = edgePath(node(edge.from), node(edge.to), edge); box = { x: mid[0] - 70, y: mid[1] - 16, w: 140, h: 32 }; }
    Object.assign(editorEl.style, { left: `${box.x * view.k + view.x}px`, top: `${box.y * view.k + view.y}px`, width: `${box.w * view.k}px`, height: `${box.h * view.k}px`, fontSize: `${13 * view.k}px` });
    editorEl.value = n ? (n.body.length ? [n.label, ...n.body].join('\n') : n.label) : edge.label;
    editorEl.hidden = false; editorEl.focus(); editorEl.select();
    let written = editorEl.value;
    const ref = n ? n.id : edgeKey(edge);
    /** the label typed so far goes into the board (when it changed), on the node or line it was opened for, found again
     *  by id (or a line's ends) in case the board was reloaded meanwhile */
    const write = () => {
      const v = editorEl.value; if (v === written) return; written = v;
      const n = id.startsWith?.('e:') ? null : node(ref), edge = n ? null : edgeByKey(ref);
      if (!n && !edge) return;
      if (n) {
        if (['class', 'interface', 'table'].includes(n.shape) || (n.shape === 'note' && v.includes('\n'))) { const [first, ...rest] = v.split('\n'); n.label = first; n.body = rest; fitAuto(n); }
        else n.label = v;
      } else edge.label = v.replace(/\n/g, ' ');
      commit();
    };
    const done = (save) => {
      editorEl.hidden = true; editorEl.onkeydown = editorEl.onblur = null; labelEdit = null;
      if (!save) return canvas.focus();
      write(); canvas.focus();
    };
    labelEdit = { write, done };
    editorEl.onkeydown = (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') done(false);
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || (!e.shiftKey && !(n && (n.body.length || ['class', 'interface', 'table', 'note'].includes(n.shape)))))) { e.preventDefault(); done(true); }
    };
    editorEl.onblur = () => done(true);
  }

  /* ---------- pointer interactions ---------- */
  let drag = null, spaceDown = false;
  svg.addEventListener('pointerdown', (ev) => {
    canvas.focus();
    if (linking) stopLink();
    if (!editorEl.hidden) return;
    const [mx, my] = toModel(ev);
    const t = ev.target;
    if (ev.button === 1 || spaceDown) { drag = { type: 'pan', sx: ev.clientX, sy: ev.clientY, vx: view.x, vy: view.y }; svg.setPointerCapture(ev.pointerId); return; }
    if (t.classList.contains('bd-handle')) { const n = node([...sel][0]); drag = { type: 'resize', h: t.dataset.h, n, o: { ...n }, mx, my }; svg.setPointerCapture(ev.pointerId); return; }
    if (t.classList.contains('bd-port')) { drag = { type: 'connect', from: t.dataset.node, port: t.dataset.port, mx, my }; svg.setPointerCapture(ev.pointerId); return; }
    const g = t.closest('.b-node'), eg = t.closest('.b-edge');
    if (g) {
      const id = g.dataset.id;
      if (ev.shiftKey || ev.metaKey || ev.ctrlKey) { sel.has(id) ? sel.delete(id) : sel.add(id); }
      else if (!sel.has(id)) sel = new Set([id]);
      const moving = new Set([...sel].filter((s) => !s.startsWith('e:')));
      for (const id2 of [...moving]) { const c = node(id2); if (c && CONTAINERS.includes(c.shape)) for (const m of model.nodes) if (m !== c && m.x >= c.x && m.y >= c.y && m.x + m.w <= c.x + c.w && m.y + m.h <= c.y + c.h) moving.add(m.id); }
      drag = { type: 'move', mx, my, start: [...moving].map((i) => [node(i), node(i).x, node(i).y]), moved: false };
      svg.setPointerCapture(ev.pointerId);
      render(); return;
    }
    if (eg) { const id = 'e:' + eg.dataset.e; if (ev.shiftKey) sel.add(id); else sel = new Set([id]); render(); return; }
    sel.clear(); render();
    drag = { type: 'marquee', mx, my, cx: ev.clientX, cy: ev.clientY };
    svg.setPointerCapture(ev.pointerId);
  });
  svg.addEventListener('pointermove', (ev) => {
    const [mx, my] = toModel(ev);
    if (!drag) { const g = ev.target.closest('.b-node'); const id = g?.dataset.id || (ev.target.classList.contains('bd-port') ? ev.target.dataset.node : null); if (id !== svg.__hover) { svg.__hover = id; drawOverlay(id); } return; }
    if (drag.type === 'pan') { view.x = drag.vx + ev.clientX - drag.sx; view.y = drag.vy + ev.clientY - drag.sy; applyView(); drawOverlay(); }
    if (drag.type === 'move') {
      const dx = snap(mx - drag.mx), dy = snap(my - drag.my);
      if (dx || dy) drag.moved = true;
      for (const [n, x, y] of drag.start) { n.x = x + dx; n.y = y + dy; }
      render();
    }
    if (drag.type === 'resize') {
      const { n, o, h } = drag; const dx = mx - drag.mx, dy = my - drag.my;
      if (h.includes('e')) n.w = Math.max(20, snap(o.w + dx));
      if (h.includes('s')) n.h = Math.max(8, snap(o.h + dy));
      if (h.includes('w')) { n.w = Math.max(20, snap(o.w - dx)); n.x = o.x + o.w - n.w; }
      if (h.includes('n')) { n.h = Math.max(8, snap(o.h - dy)); n.y = o.y + o.h - n.h; }
      n.sized = true; drag.moved = true; render();
    }
    if (drag.type === 'connect') {
      const a = node(drag.from), [x1, y1] = ports(a)[drag.port];
      overG.insertAdjacentHTML('beforeend', '');
      let tmp = overG.querySelector('.bd-tmp');
      if (!tmp) { tmp = document.createElementNS(NS, 'path'); tmp.setAttribute('class', 'bd-tmp'); tmp.setAttribute('marker-end', 'url(#m-arrow-e)'); overG.appendChild(tmp); }
      tmp.setAttribute('d', `M${x1},${y1} L${mx},${my}`);
      const target = model.nodes.find((n) => n.id !== a.id && !CONTAINERS.includes(n.shape) && mx >= n.x && mx <= n.x + n.w && my >= n.y && my <= n.y + n.h);
      overG.querySelectorAll('.bd-target').forEach((x) => x.remove());
      if (target) overG.insertAdjacentHTML('afterbegin', `<rect class="bd-target" x="${target.x - 4}" y="${target.y - 4}" width="${target.w + 8}" height="${target.h + 8}" rx="6" style="stroke-width:${2 / view.k}"/>`);
      drag.target = target;
    }
    if (drag.type === 'marquee') {
      const r = svg.getBoundingClientRect();
      const x = Math.min(drag.cx, ev.clientX) - r.left, y = Math.min(drag.cy, ev.clientY) - r.top;
      marquee.hidden = false;
      Object.entries({ x, y, width: Math.abs(ev.clientX - drag.cx), height: Math.abs(ev.clientY - drag.cy) }).forEach(([k, v]) => marquee.setAttribute(k, v));
      const [x0, y0, x1, y1] = [Math.min(drag.mx, mx), Math.min(drag.my, my), Math.max(drag.mx, mx), Math.max(drag.my, my)];
      sel = new Set(model.nodes.filter((n) => n.x >= x0 && n.y >= y0 && n.x + n.w <= x1 && n.y + n.h <= y1).map((n) => n.id));
      drawOverlay();
    }
  });
  svg.addEventListener('pointerup', (ev) => {
    if (!drag) return;
    const d = drag; drag = null;
    marquee.hidden = true;
    if ((d.type === 'move' || d.type === 'resize') && d.moved) { const before = text; commit({ history: false }); undo.push(before); redo.length = 0; render(); }
    if (d.type === 'marquee') render();
    if (d.type === 'connect') {
      overG.querySelector('.bd-tmp')?.remove();
      if (d.target) {
        const [mx, my] = toModel(ev);
        const tp = Object.entries(ports(d.target)).sort((p, q) => Math.hypot(p[1][0] - mx, p[1][1] - my) - Math.hypot(q[1][0] - mx, q[1][1] - my))[0][0];
        model.edges.push({ from: d.from, fromPort: d.port, to: d.target.id, toPort: tp, label: '', style: {}, line: 'solid', end: 'arrow' });
        sel = new Set(['e:' + (model.edges.length - 1)]);
        commit();
      } else drawOverlay();
    }
  });
  svg.addEventListener('dblclick', (ev) => {
    const g = ev.target.closest('.b-node'), eg = ev.target.closest('.b-edge');
    if (g) editLabel(g.dataset.id);
    else if (eg) editLabel('e:' + eg.dataset.e);
    else { const [mx, my] = toModel(ev); addShapeAt('rounded', mx, my); }
  });
  function addShapeAt(shape, mx, my) { addShape(shape, [mx, my]); }
  svg.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    const r = svg.getBoundingClientRect();
    if (ev.ctrlKey || ev.metaKey) zoomAt(view.k * Math.exp(-ev.deltaY * 0.01), ev.clientX - r.left, ev.clientY - r.top);
    else { view.x -= ev.deltaX; view.y -= ev.deltaY; applyView(); drawOverlay(); }
  }, { passive: false });
  svg.addEventListener('contextmenu', (ev) => {
    ev.preventDefault();
    const g = ev.target.closest('.b-node'), eg = ev.target.closest('.b-edge');
    if (g && !sel.has(g.dataset.id)) { sel = new Set([g.dataset.id]); render(); }
    if (eg) { sel = new Set(['e:' + eg.dataset.e]); render(); }
    const at = { x: ev.clientX, y: ev.clientY };
    if (!sel.size) { const [mx, my] = toModel(ev); return ctx.showMenu(null, [{ label: tr('board.paste'), run: () => paste([mx, my]) }, { label: tr('board.select-all'), run: selectAll }, '-', { label: tr('board.auto-layout'), run: () => layoutAll('LR') }], at); }
    ctx.showMenu(null, [
      { label: tr('board.edit-label'), key: 'Enter', run: () => editLabel([...sel][0]) },
      { label: tr('board.duplicate'), key: 'Mod+D', run: duplicate }, { label: tr('board.copy'), key: 'Mod+C', run: copy }, '-',
      { label: tr('board.bring-to-front'), run: () => zorder(1) }, { label: tr('board.send-to-back'), run: () => zorder(-1) }, '-',
      ...(g ? [{ label: tr('board.copy-link-to-shape'), run: () => ctx.copyRef?.(g.dataset.id, 'link') }, { label: tr('board.copy-embed-reference'), run: () => ctx.copyRef?.(g.dataset.id, 'embed') }, '-'] : []),
      { label: tr('board.delete'), danger: true, key: 'Delete', run: remove },
    ], at);
  });

  // library drag and click
  host.querySelector('.bd-lib-list').addEventListener('click', (e) => { const t = e.target.closest('[data-shape]'); if (t) addShape(t.dataset.shape); });
  host.querySelector('.bd-lib-list').addEventListener('dragstart', (e) => { const t = e.target.closest('[data-shape]'); if (t) e.dataTransfer.setData('text/x-folio-shape', t.dataset.shape); });
  canvas.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/x-folio-shape')) e.preventDefault(); });
  canvas.addEventListener('drop', (e) => { const s = e.dataTransfer.getData('text/x-folio-shape'); if (!s) return; e.preventDefault(); const [mx, my] = toModel(e); addShape(s, [mx, my]); });
  host.querySelector('.bd-search input').addEventListener('input', (e) => renderLib(e.target.value));

  /* ---------- keyboard ---------- */
  canvas.addEventListener('keydown', (e) => {
    if (e.target !== canvas) return;
    const m = e.metaKey || e.ctrlKey;
    if (linking) return linkKey(e);
    const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (e.key === 'Tab' && !m && !e.altKey) return walk(e);
    if (arrow && e.altKey && !e.shiftKey && !m) { e.preventDefault(); return selectToward(arrow); }
    if (arrow && e.altKey && e.shiftKey && !m) { e.preventDefault(); return resizeBy(arrow); }
    if (arrow && !sel.size && !m) { e.preventDefault(); view.x -= arrow[0] * 40; view.y -= arrow[1] * 40; applyView(); drawOverlay(); return; }
    if ((e.key === 'c' || e.key === 'C') && !m && !e.altKey) { e.preventDefault(); return startLink(); }
    if (e.key === ' ') { spaceDown = true; canvas.classList.add('panning'); e.preventDefault(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel.size) { e.preventDefault(); remove(); }
    else if (m && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
    else if (m && e.key.toLowerCase() === 'y') { e.preventDefault(); doRedo(); }
    else if (m && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicate(); }
    else if (m && e.key.toLowerCase() === 'c') { e.preventDefault(); copy(); }
    else if (m && e.key.toLowerCase() === 'x') { e.preventDefault(); copy(); remove(); }
    else if (m && e.key.toLowerCase() === 'v') { e.preventDefault(); paste(); }
    else if (m && e.key.toLowerCase() === 'a') { e.preventDefault(); selectAll(); }
    else if (m && e.key === '0') { e.preventDefault(); fit(); }
    else if (e.key === '+' || e.key === '=') { const r = canvas.getBoundingClientRect(); zoomAt(view.k * 1.2, r.width / 2, r.height / 2); }
    else if (e.key === '-') { const r = canvas.getBoundingClientRect(); zoomAt(view.k / 1.2, r.width / 2, r.height / 2); }
    else if (e.key === 'Enter' && sel.size === 1) { e.preventDefault(); editLabel([...sel][0]); }
    else if (e.key === 'Escape') { sel.clear(); render(); }
    else if (e.key.startsWith('Arrow') && sel.size) {
      e.preventDefault();
      const st = e.shiftKey ? 50 : GRID, [dx, dy] = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }[e.key];
      for (const id of sel) { const n = node(id); if (n) { n.x += dx; n.y += dy; } }
      commit();
      const ns = selNodes(); if (ns.length === 1) { reveal(ns[0]); say(geoText(ns[0])); }
    }
  });
  /** keyboard order of what can be selected: shapes as they are read (top to bottom, then left to right), then lines */
  function order() {
    const ns = [...model.nodes].sort((a, b) => (Math.round(a.y / 20) - Math.round(b.y / 20)) || (a.x - b.x)).map((n) => n.id);
    return [...ns, ...model.edges.map((_, i) => 'e:' + i)];
  }
  /** Tab and Shift+Tab walk the board; past either end the selection clears and focus leaves the canvas (no trap) */
  function walk(e) {
    const all = order(); if (!all.length) return;
    const cur = sel.size ? all.indexOf([...sel].at(-1)) : -1;
    const next = e.shiftKey ? (cur < 0 ? -2 : cur - 1) : cur + 1;
    if (next < 0 || next >= all.length) { if (sel.size) { sel.clear(); render(); } return; }
    e.preventDefault();
    sel = new Set([all[next]]); render();
    const n = node(all[next]); if (n) reveal(n);
    describe();
  }
  /** Alt+arrow: select the nearest shape in that direction */
  function selectToward([dx, dy]) {
    const from = selNodes()[0];
    const r = canvas.getBoundingClientRect();
    const [cx, cy] = from ? [from.x + from.w / 2, from.y + from.h / 2] : [(r.width / 2 - view.x) / view.k, (r.height / 2 - view.y) / view.k];
    const best = nearest(cx, cy, dx, dy, (n) => n !== from);
    if (!best) return say(tr('board.say-nothing-there'));
    sel = new Set([best.id]); render(); reveal(best); describe();
  }
  function nearest(cx, cy, dx, dy, ok) {
    let best = null, score = Infinity;
    for (const n of model.nodes) {
      if (!ok(n)) continue;
      const vx = n.x + n.w / 2 - cx, vy = n.y + n.h / 2 - cy;
      const along = vx * dx + vy * dy, across = Math.abs(vx * dy - vy * dx);
      if (along <= 0) continue;
      const sc = along + 2 * across; if (sc < score) { score = sc; best = n; }
    }
    return best;
  }
  /** Alt+Shift+arrow: resize the selected shapes by one grid step (right and down grow, left and up shrink) */
  function resizeBy([dx, dy]) {
    const ns = selNodes(); if (!ns.length) return;
    for (const n of ns) { n.w = Math.max(20, n.w + dx * GRID); n.h = Math.max(8, n.h + dy * GRID); n.sized = true; }
    commit(); if (ns.length === 1) say(geoText(ns[0]));
  }
  /** keep a shape the keyboard reached inside the visible canvas (it is never left hidden off screen) */
  function reveal(n) {
    const r = canvas.getBoundingClientRect(); if (!r.width) return;
    const pad = 24, x0 = n.x * view.k + view.x, y0 = n.y * view.k + view.y, x1 = x0 + n.w * view.k, y1 = y0 + n.h * view.k;
    let mx = 0, my = 0;
    if (x1 > r.width - pad) mx = r.width - pad - x1; if (x0 + mx < pad) mx = pad - x0;
    if (y1 > r.height - pad) my = r.height - pad - y1; if (y0 + my < pad) my = pad - y0;
    if (mx || my) { view.x += mx; view.y += my; applyView(); drawOverlay(); if (linking) drawLinkTarget(); }
  }

  /* ---------- connecting from the keyboard: C, then choose the other shape, Enter ---------- */
  const linkable = (n) => n && !CONTAINERS.includes(n.shape);
  function startLink() {
    const ns = selNodes();
    if (ns.length !== 1 || !linkable(ns[0])) return say(tr('board.say-link-needs-one'));
    const others = model.nodes.filter((n) => n !== ns[0] && linkable(n));
    if (!others.length) return say(tr('board.say-link-nothing'));
    linking = { from: ns[0].id, target: null };
    canvas.classList.add('is-linking');
    say(tr('board.say-link-start', { name: nameOf(ns[0]) }));
  }
  function stopLink(msg) { linking = null; canvas.classList.remove('is-linking'); overG.querySelectorAll('.bd-target').forEach((x) => x.remove()); if (msg) say(msg); }
  function drawLinkTarget() {
    overG.querySelectorAll('.bd-target').forEach((x) => x.remove());
    const t = linking && node(linking.target); if (!t) return;
    overG.insertAdjacentHTML('afterbegin', `<rect class="bd-target" x="${t.x - 4}" y="${t.y - 4}" width="${t.w + 8}" height="${t.h + 8}" rx="6" style="stroke-width:${2 / view.k}"/>`);
  }
  function linkKey(e) {
    const a = node(linking.from); if (!a) return stopLink();
    const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (e.key === 'Escape') { e.preventDefault(); return stopLink(tr('board.say-link-cancelled')); }
    if (e.key === 'Enter') {
      e.preventDefault();
      const b = node(linking.target); if (!b) return say(tr('board.say-link-choose'));
      stopLink(); connect(a.id, b.id); return;
    }
    let next = null;
    if (e.key === 'Tab') {
      const list = order().filter((id) => !id.startsWith('e:') && id !== a.id && linkable(node(id)));
      const i = list.indexOf(linking.target);
      next = node(list[((e.shiftKey ? (i < 0 ? list.length - 1 : i - 1) : i + 1) + list.length) % list.length]);
    } else if (arrow) {
      const from = node(linking.target) || a;
      next = nearest(from.x + from.w / 2, from.y + from.h / 2, arrow[0], arrow[1], (n) => n !== a && n !== from && linkable(n));
      if (!next) { e.preventDefault(); return say(tr('board.say-nothing-there')); }
    } else return; // other keys do nothing while connecting (the board is not changed by accident)
    e.preventDefault();
    linking.target = next.id; drawLinkTarget(); reveal(next);
    say(tr('board.say-link-target', { name: nameOf(next) }));
  }
  /** a line from a to b, from the side of each that faces the other (what dragging from a dot does) */
  function connect(fromId, toId) {
    const a = node(fromId), b = node(toId); if (!a || !b || a === b) return;
    const side = (n, [x, y]) => Object.entries(ports(n)).sort((p, q) => Math.hypot(p[1][0] - x, p[1][1] - y) - Math.hypot(q[1][0] - x, q[1][1] - y))[0][0];
    const ca = [a.x + a.w / 2, a.y + a.h / 2], cb = [b.x + b.w / 2, b.y + b.h / 2];
    model.edges.push({ from: a.id, fromPort: side(a, cb), to: b.id, toPort: side(b, ca), label: '', style: {}, line: 'solid', end: 'arrow' });
    commit();
    say(tr('board.say-connected', { from: nameOf(a), to: nameOf(b) }));
  }
  canvas.addEventListener('keyup', (e) => { if (e.key === ' ') { spaceDown = false; canvas.classList.remove('panning'); } });

  /* ---------- operations ---------- */
  // typing still waiting is written first, as a step of its own: Undo takes it back, instead of the timer putting it
  // back on the restored board a moment later
  function doUndo() { flushPending(); if (!undo.length) return; redo.push(text); const t = undo.pop(); load(t); render(); ctx.onChange(text, doc); }
  function doRedo() { flushPending(); if (!redo.length) return; undo.push(text); const t = redo.pop(); load(t); render(); ctx.onChange(text, doc); }
  function selectAll() { sel = new Set(model.nodes.map((n) => n.id)); render(); }
  function remove() {
    const ids = new Set([...sel].filter((s) => !s.startsWith('e:')));
    const eidx = new Set([...sel].filter((s) => s.startsWith('e:')).map((s) => Number(s.slice(2))));
    model.edges = model.edges.filter((e, i) => !eidx.has(i) && !ids.has(e.from) && !ids.has(e.to));
    model.nodes = model.nodes.filter((n) => !ids.has(n.id));
    sel.clear(); commit();
  }
  function copy() {
    const ids = new Set([...sel].filter((s) => !s.startsWith('e:')));
    if (!ids.size) { if (sel.size) clipboard = null; return false; } // only edges selected: nothing to copy, and neither Duplicate nor a later paste may bring back an older clipboard
    clipboard = { nodes: model.nodes.filter((n) => ids.has(n.id)).map((n) => structuredClone(n)), edges: model.edges.filter((e) => ids.has(e.from) && ids.has(e.to)).map((e) => structuredClone(e)) };
  }
  function paste(at) {
    if (!clipboard) return;
    const map = {};
    const minX = Math.min(...clipboard.nodes.map((n) => n.x)), minY = Math.min(...clipboard.nodes.map((n) => n.y));
    const add = clipboard.nodes.map((n) => { const c = structuredClone(n); c.pre = []; map[n.id] = c.id = newId(n.shape); c.x = at ? snap(at[0] + n.x - minX) : n.x + 20; c.y = at ? snap(at[1] + n.y - minY) : n.y + 20; model.nodes.push(c); return c; });
    for (const e of clipboard.edges) model.edges.push({ ...structuredClone(e), from: map[e.from], to: map[e.to] });
    clipboard = { nodes: add.map((n) => structuredClone(n)), edges: clipboard.edges.map((e) => ({ ...e, from: map[e.from], to: map[e.to] })) };
    sel = new Set(add.map((n) => n.id)); commit();
  }
  function duplicate() { if (copy() !== false) paste(); }
  function zorder(dir) {
    const ids = new Set(sel);
    const picked = model.nodes.filter((n) => ids.has(n.id)), rest = model.nodes.filter((n) => !ids.has(n.id));
    model.nodes = dir > 0 ? [...rest, ...picked] : [...picked, ...rest];
    commit();
  }
  function align(how) {
    const ns = [...sel].map(node).filter(Boolean); if (ns.length < 2) return;
    const x0 = Math.min(...ns.map((n) => n.x)), x1 = Math.max(...ns.map((n) => n.x + n.w)), y0 = Math.min(...ns.map((n) => n.y)), y1 = Math.max(...ns.map((n) => n.y + n.h));
    for (const n of ns) {
      if (how === 'left') n.x = x0; if (how === 'right') n.x = x1 - n.w; if (how === 'center') n.x = snap((x0 + x1) / 2 - n.w / 2);
      if (how === 'top') n.y = y0; if (how === 'bottom') n.y = y1 - n.h; if (how === 'middle') n.y = snap((y0 + y1) / 2 - n.h / 2);
    }
    if (how === 'hdist' || how === 'vdist') {
      const key = how === 'hdist' ? 'x' : 'y', size = how === 'hdist' ? 'w' : 'h';
      const sorted = ns.sort((a, b) => a[key] - b[key]);
      const span = (sorted.at(-1)[key] + sorted.at(-1)[size]) - sorted[0][key];
      const gap = (span - sorted.reduce((s, n) => s + n[size], 0)) / (sorted.length - 1);
      let pos = sorted[0][key];
      for (const n of sorted) { n[key] = snap(pos); pos += n[size] + gap; }
    }
    commit();
  }
  function layoutAll(dir) { autoLayout(model, { dir, all: true }); commit(); fit(); }

  host.querySelector('[data-b="undo"]').onclick = doUndo;
  host.querySelector('[data-b="redo"]').onclick = doRedo;
  host.querySelector('[data-b="fit"]').onclick = fit;
  host.querySelector('[data-b="zoom-in"]').onclick = () => { const r = canvas.getBoundingClientRect(); zoomAt(view.k * 1.2, r.width / 2, r.height / 2); };
  host.querySelector('[data-b="zoom-out"]').onclick = () => { const r = canvas.getBoundingClientRect(); zoomAt(view.k / 1.2, r.width / 2, r.height / 2); };
  host.querySelector('[data-b="layout"]').onclick = (e) => ctx.showMenu(e.currentTarget, [{ label: tr('board.left-to-right'), run: () => layoutAll('LR') }, { label: tr('board.top-to-bottom'), run: () => layoutAll('TB') }, { label: tr('board.right-to-left'), run: () => layoutAll('RL') }, { label: tr('board.bottom-to-top'), run: () => layoutAll('BT') }]);
  host.querySelector('[data-b="arrange"]').onclick = (e) => ctx.showMenu(e.currentTarget, [
    { head: tr('board.align-two-or-more-shapes') }, { label: tr('board.align-left'), run: () => align('left') }, { label: tr('board.align-center'), run: () => align('center') }, { label: tr('board.align-right'), run: () => align('right') },
    { label: tr('board.align-top'), run: () => align('top') }, { label: tr('board.align-middle'), run: () => align('middle') }, { label: tr('board.align-bottom'), run: () => align('bottom') }, '-',
    { label: tr('board.distribute-horizontally'), run: () => align('hdist') }, { label: tr('board.distribute-vertically'), run: () => align('vdist') }, '-',
    { label: tr('board.bring-to-front'), run: () => zorder(1) }, { label: tr('board.send-to-back'), run: () => zorder(-1) },
  ]);
  host.querySelector('[data-b="export"]').onclick = (e) => ctx.showMenu(e.currentTarget, [{ label: tr('board.png-image'), run: () => exportImage('png') }, { label: tr('board.svg-image'), run: () => exportImage('svg') }]);

  /* ---------- inspector ---------- */
  /** a grey's name from its lightness ("Grey 89 %"), so a screen reader does not read out a hex code */
  function swatchName(c) {
    if (!c) return tr('board.default');
    const v = parseInt(c.slice(1, 3), 16) / 255;
    return v >= 0.999 ? tr('board.white') : tr('board.grey', { pct: Math.round(v * 100) });
  }
  const FIELD_NAMES = { line: 'board.line-style', width: 'board.line-width', size: 'board.text-size', align: 'board.text-align' };
  /** every control in the panel gets a name: a field's visible label is tied to its control, swatch rows become labelled groups */
  function nameFields() {
    inspector.querySelectorAll('.field').forEach((fd, i) => {
      const lab = fd.querySelector(':scope > label'); if (!lab) return;
      lab.id ||= `${uid}-f${i}`;
      const ctl = fd.querySelector(':scope > input, :scope > select, :scope > textarea');
      if (ctl) { ctl.id ||= `${uid}-c${i}`; lab.htmlFor = ctl.id; return; }
      fd.querySelectorAll('.bd-swatches, .bd-xywh').forEach((g) => { g.setAttribute('role', 'group'); g.setAttribute('aria-labelledby', lab.id); });
    });
    inspector.querySelectorAll('select[data-n], select[data-e]').forEach((x) => { const k = FIELD_NAMES[x.dataset.n]; if (k && !x.labels?.length) x.setAttribute('aria-label', tr(k)); });
  }
  /** the control a redraw replaced, found again by what it does */
  function controlKey(el) {
    for (const a of ['n', 'e', 'ins', 'fill', 'stroke', 'estroke']) { const v = el.dataset?.[a]; if (v !== undefined) return `[data-${a}="${CSS.escape(v)}"]`; }
    return el.matches?.('[data-connect]') ? '[data-connect]' : null;
  }
  function swatches(list, cur, attr) {
    return `<div class="bd-swatches">${list.map((c) => `<button type="button" class="bd-sw ${c ? '' : 'bd-sw-none'}" data-${attr}="${c}" aria-pressed="${(cur || '') === c}" aria-label="${esc(swatchName(c))}" style="${c ? `background:${c}` : ''}"></button>`).join('')}</div>`;
  }
  /** redraw the format panel; the field being typed in stays: focus, caret and its text are carried over (a commit
   *  redraws the panel, and keystrokes after it must still reach the field) */
  let drawing = false; // the panel is being redrawn: a field leaving the page then is not the person leaving it
  function renderInspector() {
    const f = document.activeElement;
    const key = inspector.contains(f) && f.matches?.('input, textarea') ? ['n-label', 'e-label', 'geo'].map((k) => f.dataset[k.replace(/-(\w)/, (_, c) => c.toUpperCase())] !== undefined && `[data-${k}${k === 'geo' ? `="${f.dataset.geo}"` : ''}]`).find(Boolean) : null;
    const was = key && { sel: [...sel].join('\u0001'), value: f.value, a: f.selectionStart, b: f.selectionEnd, dir: f.selectionDirection };
    const inside = inspector.contains(f), other = inside && !key ? controlKey(f) : null;
    drawing = true; try { drawInspector(); nameFields(); } finally { drawing = false; }
    // a button or list that was redrawn keeps the focus; when it is gone (Delete), focus goes to the canvas, never to the page
    if (inside && !key && !inspector.contains(document.activeElement)) { const g = other && inspector.querySelector(other); (g || canvas).focus({ preventScroll: true }); }
    if (!was || was.sel !== [...sel].join('\u0001')) { if (key && !inspector.contains(document.activeElement) && document.activeElement === document.body) canvas.focus({ preventScroll: true }); return; }
    const g = inspector.querySelector(key); if (!g) return;
    g.value = was.value; g.focus({ preventScroll: true }); try { g.setSelectionRange(was.a, was.b, was.dir); } catch {}
    const p = pendingFields.get(f); if (p) { pendingFields.delete(f); pendingFields.set(g, p); p.field = g; }
  }
  function drawInspector() {
    const ns = [...sel].filter((s) => !s.startsWith('e:')).map(node).filter(Boolean);
    const es = [...sel].filter((s) => s.startsWith('e:')).map((s) => model.edges[Number(s.slice(2))]).filter(Boolean);
    if (!ns.length && !es.length) {
      inspector.innerHTML = `<h3 class="bd-ins-h">${tr('board.board')}</h3>
        <p class="bd-ins-note">${esc(tr('board.ins-mouse', { mod: ctx.keyLabel('Mod') }))}</p>
        <p class="bd-ins-note">${esc(tr('board.ins-keys'))}</p>
        <div class="bd-ins-row"><button class="btn" type="button" data-ins="layout-lr">${tr('board.auto-layout-2')}</button><button class="btn" type="button" data-ins="layout-tb">${tr('board.auto-layout-3')}</button></div>
        <h3 class="bd-ins-h">${tr('board.in-code')}</h3>
        <pre class="bd-cheat">a: rect "Idea" @40,40
b: diamond "Ok?"
c: class "Order" [
  + id: UUID
  --
  + pay()
]
a -> b "next"
b -->  c
A -|> B   inherits
A ..|> B  implements
A *-- B   composition
A o-- B   aggregation</pre>`;
      return;
    }
    if (es.length && !ns.length) {
      const e = es[0];
      inspector.innerHTML = `<h3 class="bd-ins-h">${tr('board.connector')}</h3>
        <div class="field"><label>${tr('board.label')}</label><input class="input" data-e-label value="${esc(e.label)}"></div>
        <div class="field"><label>${tr('board.line')}</label><select class="select" data-e="line"><option value="solid">${tr('board.solid')}</option><option value="dashed">${tr('board.dashed')}</option><option value="dotted">${tr('board.dotted')}</option></select></div>
        <div class="field"><label>${tr('board.route')}</label><select class="select" data-e="route"><option value="orthogonal">${tr('board.right-angles')}</option><option value="straight">${tr('board.straight')}</option><option value="curved">${tr('board.curved')}</option></select></div>
        <div class="field"><label>${tr('board.start')}</label><select class="select" data-e="start">${MARKERS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></div>
        <div class="field"><label>${tr('board.end')}</label><select class="select" data-e="end">${MARKERS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></div>
        <div class="field"><label>${tr('board.color')}</label>${swatches(STROKES, e.style.stroke, 'estroke')}</div>
        <div class="bd-ins-row"><button class="btn" type="button" data-ins="swap">${tr('board.reverse')}</button><button class="btn" type="button" data-ins="delete">${tr('board.delete')}</button></div>`;
      inspector.querySelector('[data-e="line"]').value = e.line || 'solid';
      inspector.querySelector('[data-e="route"]').value = e.style.route || 'orthogonal';
      inspector.querySelector('[data-e="start"]').value = e.start || '';
      inspector.querySelector('[data-e="end"]').value = e.end || '';
      return;
    }
    const n = ns[0], one = ns.length === 1;
    inspector.innerHTML = `<h3 class="bd-ins-h">${one ? 'Shape' : `${ns.length} shapes`}</h3>
      ${one ? `<div class="field"><label>${tr('board.type')}</label><select class="select" data-n="shape">${SHAPES.map((s) => `<option value="${s}">${s}</option>`).join('')}</select></div>
      <div class="field"><label>${tr('board.label')}</label><textarea class="input bd-label-input" data-n-label rows="${n.body.length ? 5 : 2}">${esc(n.body.length ? [n.label, ...n.body].join('\n') : n.label)}</textarea></div>` : ''}
      <div class="field"><label>${tr('board.fill')}</label>${swatches(FILLS, n.style.fill, 'fill')}</div>
      <div class="field"><label>${tr('board.line')}</label>${swatches(STROKES, n.style.stroke, 'stroke')}
        <div class="bd-ins-row"><select class="select" data-n="line"><option value="">${tr('board.solid')}</option><option value="dashed">${tr('board.dashed')}</option><option value="dotted">${tr('board.dotted')}</option></select>
        <select class="select" data-n="width"><option value="">${tr('board.1-5-pt')}</option><option value="1">${tr('board.1-pt')}</option><option value="2">${tr('board.2-pt')}</option><option value="3">${tr('board.3-pt')}</option></select></div></div>
      <div class="field"><label>${tr('board.text')}</label><div class="bd-ins-row"><select class="select" data-n="size"><option value="">${tr('board.13-pt')}</option>${[11, 12, 15, 18, 22, 28, 36].map((v) => `<option value="${v}">${v} pt</option>`).join('')}</select>
        <button class="rb" type="button" data-ins="bold" aria-pressed="${!!n.style.bold}" aria-label="${tr('board.bold')}">${icons.bold}</button>
        <select class="select" data-n="align"><option value="">${tr('board.center')}</option><option value="left">${tr('board.left')}</option><option value="right">${tr('board.right')}</option></select></div></div>
      ${one ? `<div class="field"><label>${tr('board.position-and-size')}</label><div class="bd-xywh">${['x', 'y', 'w', 'h'].map((k) => `<label><span aria-hidden="true">${k.toUpperCase()}</span><input class="input" data-geo="${k}" inputmode="numeric" value="${Math.round(n[k])}" aria-label="${{ x: tr('board.geo-x'), y: tr('board.geo-y'), w: tr('board.geo-w'), h: tr('board.geo-h') }[k]}"></label>`).join('')}</div></div>` : ''}
      ${one && linkable(n) ? `<div class="field"><label>${tr('board.connect-to')}</label><select class="select" data-connect><option value="">${tr('board.choose-a-shape')}</option>${model.nodes.filter((o) => o !== n && linkable(o)).map((o) => `<option value="${esc(o.id)}">${esc(nameOf(o))}</option>`).join('')}</select></div>` : ''}
      <div class="bd-ins-row"><button class="btn" type="button" data-ins="front">${tr('board.front')}</button><button class="btn" type="button" data-ins="back">${tr('board.back')}</button><button class="btn" type="button" data-ins="delete">${tr('board.delete')}</button></div>`;
    if (one) inspector.querySelector('[data-n="shape"]').value = n.shape;
    inspector.querySelector('[data-n="line"]').value = n.style.line || (n.style.dashed ? 'dashed' : '');
    inspector.querySelector('[data-n="width"]').value = n.style.width || '';
    inspector.querySelector('[data-n="size"]').value = n.style.size || '';
    inspector.querySelector('[data-n="align"]').value = n.style.align || '';
  }
  const selNodes = () => [...sel].filter((s) => !s.startsWith('e:')).map(node).filter(Boolean);
  const selEdges = () => [...sel].filter((s) => s.startsWith('e:')).map((s) => model.edges[Number(s.slice(2))]).filter(Boolean);
  const setStyle = (k, v) => { for (const n of selNodes()) { if (v) n.style[k] = v; else delete n.style[k]; if (k === 'line') delete n.style.dashed; } commit(); };
  inspector.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.fill !== undefined) return setStyle('fill', b.dataset.fill);
    if (b.dataset.stroke !== undefined) return setStyle('stroke', b.dataset.stroke);
    if (b.dataset.estroke !== undefined) { for (const ed of selEdges()) { if (b.dataset.estroke) ed.style.stroke = b.dataset.estroke; else delete ed.style.stroke; } return commit(); }
    const a = b.dataset.ins;
    if (a === 'layout-lr') layoutAll('LR'); if (a === 'layout-tb') layoutAll('TB');
    if (a === 'delete') remove(); if (a === 'front') zorder(1); if (a === 'back') zorder(-1);
    if (a === 'bold') { const on = !selNodes()[0]?.style.bold; setStyle('bold', on ? true : ''); }
    if (a === 'swap') { for (const ed of selEdges()) { [ed.from, ed.to] = [ed.to, ed.from]; [ed.fromPort, ed.toPort] = [ed.toPort, ed.fromPort]; [ed.start, ed.end] = [ed.end, ed.start]; } commit(); }
  });
  inspector.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-connect]')) { const a = selNodes()[0]; if (a && t.value) connect(a.id, t.value); return; }
    if (t.dataset.n === 'shape') { const n = selNodes()[0]; n.shape = t.value; if (!n.sized) { [n.w, n.h] = defaultSize(n.shape); fitAuto(n); } return commit(); }
    if (t.dataset.n) return setStyle(t.dataset.n, t.value);
    if (t.dataset.e === 'route') { for (const ed of selEdges()) { if (t.value === 'orthogonal') delete ed.style.route; else ed.style.route = t.value; } return commit(); }
    if (t.dataset.e) { for (const ed of selEdges()) ed[t.dataset.e] = t.value || null; return commit(); }
    if (t.dataset.geo) { const n = selNodes()[0]; const v = Number(t.value); if (Number.isFinite(v)) { n[t.dataset.geo] = v; if ('wh'.includes(t.dataset.geo)) n.sized = true; commit(); } }
  });
  // a label typed in the format panel is written after a pause, to the node or lines selected when typing began (even
  // if the selection or the tab changed since); flushFields() writes it at once
  const pendingFields = new Map(); // field → { field, timer, apply }
  function flushFields() { for (const [t, p] of [...pendingFields]) { clearTimeout(p.timer); pendingFields.delete(t); p.apply(); } }
  inspector.addEventListener('input', (e) => {
    const t = e.target;
    if (!t.matches('[data-n-label], [data-e-label]')) return;
    let p = pendingFields.get(t);
    if (!p) {
      const refs = [...sel].map(stableRef).filter(Boolean); // what was selected when typing began, by stable identity
      const node1 = () => node(refs.find((s) => !s.startsWith('e:')));
      const lines = () => refs.filter((s) => s.startsWith('e:')).map((s) => edgeByKey(s.slice(2))).filter(Boolean);
      // p.field is the field now on screen: a redraw of the panel puts a new one in its place (see renderInspector)
      p = { field: t };
      p.apply = t.matches('[data-n-label]')
        ? () => { const n = node1(); if (!n) return; const v = p.field.value; const [first, ...rest] = v.split('\n'); if (n.body.length || ['class', 'interface', 'table'].includes(n.shape)) { n.label = first; n.body = rest; fitAuto(n); } else n.label = v; commit(); }
        : () => { const eds = lines(); if (!eds.length) return; for (const ed of eds) ed.label = p.field.value; commit(); };
      pendingFields.set(t, p);
    }
    clearTimeout(p.timer);
    p.timer = setTimeout(() => { pendingFields.delete(p.field); p.apply(); }, 300);
  });
  inspector.addEventListener('focusout', (e) => { if (drawing) return; const p = pendingFields.get(e.target); if (p) { clearTimeout(p.timer); pendingFields.delete(e.target); p.apply(); } });
  /** everything typed and not written yet goes into the board now; `keepEditing` leaves the label being typed open */
  function flushPending({ keepEditing = false } = {}) {
    flushFields();
    if (labelEdit) { if (keepEditing) labelEdit.write(); else labelEdit.done(true); }
  }

  /* ---------- export ---------- */
  function exportSvgString() {
    if (!model.nodes.length) return null;
    const minX = Math.min(...model.nodes.map((n) => n.x)) - 50, minY = Math.min(...model.nodes.map((n) => n.y)) - 50;
    const maxX = Math.max(...model.nodes.map((n) => n.x + n.w)) + 50, maxY = Math.max(...model.nodes.map((n) => n.y + n.h)) + 70;
    const save = new Set(sel); sel.clear(); render();
    const body = backG.outerHTML + edgesG.outerHTML + nodesG.outerHTML;
    sel = save; render();
    const css = `.b-shape{fill:#fff;stroke:var(--b-stroke,#1c1c1c);stroke-width:var(--b-sw,1.5)}.b-container{fill:rgba(0,0,0,.025);stroke:var(--b-stroke,#9a9a9a);stroke-width:var(--b-sw,1.2);stroke-dasharray:6 4}.b-line{fill:none;stroke:var(--b-stroke,#1c1c1c);stroke-width:var(--b-sw,1.5)}.b-dash{stroke-dasharray:6 4}.b-dot{stroke-dasharray:1.5 4;stroke-linecap:round}.b-dashed .b-shape,.b-dashed .b-line{stroke-dasharray:6 4}.b-dotted .b-shape{stroke-dasharray:1.5 4}.b-fill-ink{fill:var(--b-stroke,#1c1c1c)}.b-hit{fill:transparent}.b-text{fill:var(--b-text,#1c1c1c);font-family:-apple-system,"Segoe UI",system-ui,sans-serif}.b-muted{fill:#777}.b-mono{font-family:ui-monospace,"SF Mono",Consolas,monospace}.b-edge-hit{display:none}.b-edge-line{fill:none;stroke:var(--b-stroke,#1c1c1c);stroke-width:var(--b-sw,1.5)}.b-elabel-bg{fill:#fff}.bd-mk{fill:#1c1c1c;stroke:#1c1c1c}.bd-mk-o{fill:#fff;stroke:#1c1c1c}`;
    return { w: maxX - minX, h: maxY - minY, svg: `<svg xmlns="${NS}" viewBox="${minX} ${minY} ${maxX - minX} ${maxY - minY}" width="${maxX - minX}" height="${maxY - minY}"><style>${css}</style><defs>${markerDefs()}</defs><rect x="${minX}" y="${minY}" width="${maxX - minX}" height="${maxY - minY}" fill="#fff"/>${body}</svg>` };
  }
  async function exportImage(kind) {
    const out = exportSvgString();
    if (!out) return ctx.toast(tr('board.the-board-is-empty'));
    try {
      if (kind === 'svg') { const r = await ctx.saveBinary('svg', new TextEncoder().encode(out.svg)); if (r) ctx.toast(tr('board.board-exported-as-svg')); return; }
      const img = new Image();
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(out.svg);
      await img.decode();
      const c = document.createElement('canvas'); c.width = out.w * 2; c.height = out.h * 2;
      const g = c.getContext('2d'); g.scale(2, 2); g.drawImage(img, 0, 0);
      const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
      const r = await ctx.saveBinary('png', new Uint8Array(await blob.arrayBuffer()));
      if (r) ctx.toast(tr('board.board-exported-as-png'));
    } catch (e) { ctx.toast(tr('board.export-failed-message', { message: e.message }), { kind: 'error' }); }
  }

  new ResizeObserver(() => { if (!fitted && model.nodes.length && canvas.clientWidth) { fitted = true; fit(); } }).observe(canvas);
  renderLib();

  return {
    setText(t) {
      const key = ctx.docKey?.();
      if (key && key !== doc) { if (doc) flushPending(); doc = key; } // what the board shown so far still holds is written to it first
      const moved = docs.bind(key); const had = seen; seen = true;
      if (t === text) { if (moved) render(); return; }
      const outside = !moved && had;
      if (outside) { undo.push(text); if (undo.length > 200) undo.shift(); redo.length = 0; } // an outside change is its own undo step
      const first = !parts;
      const kept = outside ? [...sel].map(stableRef).filter(Boolean) : null; // the selection, by identity
      load(t);
      // lines are selected by index: after an outside edit that added, removed or reordered lines, the selection is put
      // back on the same lines (by their ends), so the panel and a label typed next go to the line still highlighted
      if (kept) sel = new Set(kept.map((r) => { if (!r.startsWith('e:')) return node(r) ? r : null; const e = edgeByKey(r.slice(2)); return e ? 'e:' + model.edges.indexOf(e) : null; }).filter(Boolean));
      render();
      // the same board changed from outside (the code pane, an AI edit, the file on disk) while a label typed here still
      // waits: the outside change is taken, then the label is put on its node or line (found by id, or a line's ends), so
      // neither is lost; on the very same label the typing wins, as it is what the person sees and is still writing
      if (outside) flushPending({ keepEditing: true });
      if (first || !fitted) { fitted = false; requestAnimationFrame(() => { if (canvas.clientWidth) { fitted = true; fit(); } }); }
    },
    setMode(v) { host.classList.toggle('bd-compact', v === 'split'); requestAnimationFrame(() => { drawOverlay(); }); },
    flush: flushPending,
    gotoNode(id) { if (model?.nodes.some((n) => n.id === id)) { sel = new Set([id]); render(); } },
    selectAtLine(line) {
      const n = model.nodes.find((x) => x.line === line - (parts.before.split('\n').length));
      if (n && !(sel.size === 1 && sel.has(n.id))) { sel = new Set([n.id]); render(); }
    },
    exportPng: () => exportImage('png'),
    undo: () => doUndo(), redo: () => doRedo(), canUndo: () => undo.length > 0, canRedo: () => redo.length > 0,
    focus() { canvas.focus(); },
  };
}

function markerDefs() {
  const mk = (id, path, open, w = 12, h = 12, rx = 10, ry = 6) => ['e', 's'].map((d) => `<marker id="m-${id}-${d}" viewBox="0 0 ${w} ${h}" refX="${rx}" refY="${ry}" markerWidth="${w}" markerHeight="${h}" markerUnits="userSpaceOnUse" orient="${d === 'e' ? 'auto' : 'auto-start-reverse'}"><path class="${open ? 'bd-mk-o' : 'bd-mk'}" d="${path}"/></marker>`).join('');
  return mk('arrow', 'M1,1 L11,6 L1,11 Z', false)
    + mk('open', 'M1,1 L11,6 L1,11', true).replace(/class="bd-mk-o"/g, 'class="bd-mk-line"')
    + mk('triangle', 'M1,1 L13,7 L1,13 Z', true, 14, 14, 13, 7)
    + mk('diamond', 'M1,6 L8,1 L15,6 L8,11 Z', false, 16, 12, 15, 6)
    + mk('diamondOpen', 'M1,6 L8,1 L15,6 L8,11 Z', true, 16, 12, 15, 6)
    + mk('circle', 'M6,2 A4,4 0 1 1 5.99,2 Z', false, 12, 12, 10, 6);
}
