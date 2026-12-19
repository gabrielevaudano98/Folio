// Folio — board surface: a draw.io-style canvas on top of board-md. Every edit changes the canonical model
// (board-doc.js) and the line-preserving writer saves only what changed: moving a shape touches its view line, renaming
// one touches its code line. Undo restores the exact bytes of each gesture.
import { t as tr, tl } from './i18n.js';
import { buildRibbon, wireRibbon } from './ribbon.js';
import { tabs as boardTabs, COMPACT as BOARD_COMPACT, L as boardL, MOVED, run as runBoardCmd, mirror as boardMirror } from './board-ribbon.js';
import { loadEngine } from './board-layout.js';
import {
  LIBRARY,
  SHAPES,
  CUSTOM_SHAPE,
  customSvgSrc,
  CONTAINERS,
  MARKERS as MARKER_LIST,
  ER_MARKERS,
  autoLayout,
  edgePath,
  edgeAnchors,
  waypointIndex,
  nearestAlong,
  applySequence,
  seqSvg,
  applyCollapse,
  drawingBox,
  penCurveFromTrace,
  penPaths,
  shapeSvg,
  labelBox,
  defaultSize,
  fitAuto,
  ports,
} from './board-core.js';
import { splitPages, joinPages, partTarget, addPage, renamePage, removePage, pageIndex, pageLineOffset } from './board-pages.js';
import { parseBoardDoc, boardModel, writeBoardDoc, separateLayout, loadBoard, STATUSES, statusOf, votesOf, rankByVotes, MAX_VOTES } from './board-doc.js';
import { applyOps, LIMITS, restoreOp, textHunk, revertHunk } from './board-ops.js';
import { diffBoards } from './board-diff.js';
import { fitShape, fitArrow, arrowPath, drawingPoints } from './board-autoshape.js';
import { lassoIds, eraseArea, scaleSrc } from './board-ink.js';
import { boardIssues } from './board-lint.js';
import { renderBoardSvg, effectiveStyle, markerDefs, SKETCH_FILTER, SKETCH_CSS, pngWithText, pngText, sourceFromSvg, PNG_KEY, nodeVars, drawingSvg, cleanStyle, countBadge, statusBadge, votesBadge, labelText, edgeParts, tooltipOf, fillPlaceholders, labelPlain } from './board-render.js';
import { isMermaidFlowchart, parseMermaid, mergeOpsFromMermaid, boardToMermaid, importFromBoard } from './board-mermaid.js';
import { parseD2, boardToD2, parseDot, boardToDot, parseCanvas, boardToCanvas, detectDiagram } from './board-formats.js';
import { parseBpmn, boardToBpmn } from './board-bpmn.js';
import { parseTfstate } from './board-terraform.js';
import { parseVsdx, boardToVsdx } from './board-vsdx.js';
import { readDrawio, boardToDrawio, drawioSvg, parseExcalidraw, boardToExcalidraw } from './board-interop.js';
import { viewModel, boardViews, boardToStructurizr } from './board-views.js';
import { parseCsv, boardToCsv, parseSql, boardToSql, parseOutline, boardToOutline } from './board-data.js';
import { minimapGeometry, viewAtMinimap } from './board-minimap.js';
import { boardLegend } from './board-legend.js';
import { boardSteps, viewShowing } from './board-present.js';
import { framesToPptx } from './board-pptx.js';
import { reanchor } from './board-sequence.js';
import { isLocked, layerOf, layerNames, withoutHiddenLayers } from './board-layers.js';
import { rulerTicks, snapToGuides, guidesText, parseGuidesText, moveGuide, guideFits } from './board-guides.js';
const FORMAT_READERS = {
  outline: [parseOutline, 'outline'],
  csv: [parseCsv, 'CSV'],
  sql: [parseSql, 'SQL'],
  d2: [parseD2, 'D2'],
  dot: [parseDot, 'Graphviz DOT'],
  canvas: [parseCanvas, 'JSON Canvas'],
  drawio: [readDrawio, 'draw.io'],
  excalidraw: [parseExcalidraw, 'Excalidraw'],
  bpmn: [parseBpmn, 'BPMN'],
  tfstate: [parseTfstate, 'Terraform state'],
  vsdx: [parseVsdx, 'Visio'],
};
import { perDoc } from './history.js';

const NS = 'http://www.w3.org/2000/svg';
import { esc } from '../shared/escape.js';
const GRID = 10;
const snap = (v) => Math.round(v / GRID) * GRID;
const INK_COLORS = ['', 'gray', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink']; // '' is the interface ink; the others are the content colour tokens (--content-*)
const FILLS = ['', '#ffffff', '#f2f2f2', '#e3e3e3', '#cfcfcf', '#a8a8a8', '#6e6e6e', '#3a3a3a', '#1c1c1c'];
const STROKES = ['', '#1c1c1c', '#5c5c5c', '#9a9a9a', '#d0d0d0', '#ffffff'];
const MARKER_NAMES = {
  arrow: tl('board', 'Arrow'),
  open: tl('board', 'Open arrow'),
  triangle: tl('board', 'Hollow triangle'),
  diamond: tl('board', 'Filled diamond'),
  diamondOpen: tl('board', 'Hollow diamond'),
  circle: tl('board', 'Circle'),
  one: tl('board', 'One'),
  onlyOne: tl('board', 'Only one'),
  zeroOne: tl('board', 'Zero or one'),
  many: tl('board', 'Many'),
  oneMany: tl('board', 'One or many'),
  zeroMany: tl('board', 'Zero or many'),
};
const NO_END = tl('board', 'None');
const MARKERS = [['', NO_END], ...MARKER_LIST.map((k) => [k, MARKER_NAMES[k]])];
const HISTORY = 200;

let measureCtx, boards = 0;
/** the width of text in the canvas font, as the exports measure it */
function measureText(t, size, bold) { measureCtx ||= document.createElement('canvas').getContext('2d'); measureCtx.font = `${bold ? 600 : 400} ${size}px -apple-system, "Segoe UI", system-ui, sans-serif`; return measureCtx.measureText(t).width; }
/** a point of a shape's box as the fractions a connector port is written with (`0.25,1`): where the pointer is, held to the box */
function fractionPort(n, x, y) { const f = (v, o, l) => Math.round(Math.max(0, Math.min(1, (v - o) / (l || 1))) * 100) / 100; return `${f(x, n.x, n.w)},${f(y, n.y, n.h)}`; }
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
const emptyModel = () => ({ mode: 'split', settings: {}, nodes: [], edges: [], rules: [], layers: {}, layout: null, notes: [], errors: [], warnings: [], zTouched: [] });

export function mountBoard(host, ctx) {
  const { icons } = ctx;
  let inkReady = false; // the pen gallery exists (set once its buttons are wired)
  const inkName = {
    '': tr('board.ink-color-ink'),
    gray: tr('board.ink-color-gray'),
    red: tr('board.ink-color-red'),
    orange: tr('board.ink-color-orange'),
    yellow: tr('board.ink-color-yellow'),
    green: tr('board.ink-color-green'),
    blue: tr('board.ink-color-blue'),
    purple: tr('board.ink-color-purple'),
    pink: tr('board.ink-color-pink'),
  };
  const uid = `bd${++boards}`; // ids for aria-activedescendant and aria-describedby, unique per board surface
  host.innerHTML = `
    <div class="sf-toolbar" role="toolbar" aria-label="${tr('board.board')}">
      <button class="rb" type="button" data-b="undo" aria-label="${tr('board.undo')}" data-tip="Undo (${ctx.keyLabel('Mod+Z')})">${icons.undo}</button>
      <button class="rb" type="button" data-b="redo" aria-label="${tr('board.redo')}" data-tip="Redo (${ctx.keyLabel('Mod+Shift+Z')})">${icons.redo}</button>
      <div class="sf-sep"></div>
      <button class="btn" type="button" data-b="layout" aria-haspopup="menu">${tr('board.auto-layout')}</button>
      <button class="btn" type="button" data-b="arrange" aria-haspopup="menu">${tr('board.arrange')}</button>
      <button class="btn" type="button" data-b="pen" aria-pressed="false" data-tip="${tr('board.pen-tip')}">${tr('board.pen')}</button>
      <div class="bd-presets" data-b="presets" role="group" aria-label="${tr('board.pens')}">${[0, 1, 2].map((i) => `<button class="btn bd-preset" type="button" data-preset="${i}" aria-pressed="false" aria-label="${tr('board.pen-preset', { n: i + 1 })}" data-tip="${tr('board.pen-preset-tip')}"><span class="bd-preset-dot"></span></button>`).join('')}</div>
      <button class="btn" type="button" data-b="highlighter" aria-pressed="false" data-tip="${tr('board.highlighter-tip')}">${tr('board.highlighter')}</button>
      <button class="btn" type="button" data-b="eraser" aria-pressed="false" data-tip="${tr('board.eraser-tip')}">${tr('board.eraser')}</button>
      <button class="btn" type="button" data-b="eraser-area" aria-pressed="false" data-tip="${tr('board.eraser-area-tip')}">${tr('board.eraser-area')}</button>
      <button class="btn" type="button" data-b="lasso" aria-pressed="false" data-tip="${tr('board.lasso-tip')}">${tr('board.lasso')}</button>
      <div class="bd-ink-colors" data-b="ink-colors" role="group" aria-label="${tr('board.ink-color')}">${INK_COLORS.map((c) => `<button type="button" class="bd-sw bd-ink-sw" data-ink-color="${c}" aria-pressed="false" aria-label="${inkName[c]}" style="background:var(${c ? '--content-' + c : '--color-ink'})"></button>`).join('')}</div>
      <label class="bd-ink-range" data-b="ink-width-box"><span>${tr('board.ink-width')}</span><input type="range" data-b="ink-width" min="1" max="24" step="1" value="2"></label>
      <label class="bd-ink-range" data-b="ink-opacity-box"><span>${tr('board.ink-opacity')}</span><input type="range" data-b="ink-opacity" min="10" max="100" step="5" value="100"></label>
      <button class="btn" type="button" data-b="ink-smaller" data-tip="${tr('board.ink-smaller-tip')}">${tr('board.ink-smaller')}</button>
      <button class="btn" type="button" data-b="ink-bigger" data-tip="${tr('board.ink-bigger-tip')}">${tr('board.ink-bigger')}</button>
      <button class="btn" type="button" data-b="autoshape" data-tip="${tr('board.autoshape-tip')}">${tr('board.autoshape')}</button>
      <button class="btn" type="button" data-b="image">${tr('board.image')}</button>
      <div class="sf-sep"></div>
      <button class="rb" type="button" data-b="zoom-out" aria-label="${tr('board.zoom-out')}">${icons.minus || '−'}</button>
      <button class="btn bd-zoom" type="button" data-b="fit" data-tip="${tr('board.fit-to-screen')}">100%</button>
      <button class="rb" type="button" data-b="zoom-in" aria-label="${tr('board.zoom-in')}">${icons.plus}</button>
      <button class="btn bd-panel-toggle" type="button" data-b="panel-lib" aria-pressed="false" aria-controls="bd-lib-panel">${tr('board.shapes')}</button>
      <button class="btn bd-panel-toggle" type="button" data-b="panel-format" aria-pressed="false" aria-controls="bd-format-panel">${tr('board.format')}</button>
      <button class="btn" type="button" data-b="minimap" aria-pressed="true" data-tip="${tr('board.minimap-tip')}">${tr('board.minimap')}</button>
      <button class="btn" type="button" data-b="rulers" aria-pressed="false" data-tip="${tr('board.rulers-tip')}">${tr('board.rulers')}</button>
      <button class="btn" type="button" data-b="legend" aria-pressed="false" data-tip="${tr('board.legend-tip')}">${tr('board.legend')}</button>
      <button class="btn" type="button" data-b="present" aria-pressed="false" data-tip="${tr('board.present-tip')}">${tr('board.present')}</button>
      <button class="btn" type="button" data-b="sketch" aria-pressed="false" data-tip="${tr('board.sketch-tip')}">${tr('board.sketch')}</button>
      <button class="btn" type="button" data-b="ranking" aria-pressed="false" data-tip="${tr('board.ranking-tip')}">${tr('board.ranking')}</button>
      <div class="sf-spacer"></div>
      <span class="bd-errors" hidden></span>
      <button class="btn" type="button" data-b="export" aria-haspopup="menu">${icons.export} Export</button>
    </div>
    <div class="bd-banner" role="status" hidden></div>
    <div class="bd-main">
      <aside class="bd-lib" id="bd-lib-panel" aria-label="${tr('board.shapes')}">
        <label class="sidebar-search bd-search"><span class="search-glyph">${icons.search}</span><input type="search" placeholder="${tr('board.search-shapes')}" aria-label="${tr('board.search-shapes')}"></label>
        <button class="btn bd-custom" type="button" data-b="custom-shape">${tr('board.custom-shape')}</button>
        <div class="bd-lib-list"></div>
      </aside>
      <div class="bd-canvas" tabindex="0" role="application" aria-roledescription="${tr('board.canvas-role')}" aria-label="${tr('board.canvas-name')}" aria-describedby="${uid}-keys">
        <p class="visually-hidden" id="${uid}-keys">${tr('board.canvas-keys')}</p>
        <div class="visually-hidden bd-live" aria-live="polite"></div>
        <svg class="bd-svg" xmlns="${NS}">
          <defs>
            <pattern id="bd-grid" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" class="bd-dot"/></pattern>
            ${markerDefs()}${SKETCH_FILTER}<style>${SKETCH_CSS}</style>
          </defs>
          <rect class="bd-bg" width="100%" height="100%" fill="url(#bd-grid)"/>
          <g class="bd-view"><g class="bd-nodes-back"></g><g class="bd-edges"></g><g class="bd-nodes"></g><g class="bd-elabels"></g><g class="bd-draw"></g><g class="bd-over"></g></g>
          <g class="bd-guides"></g>
          <rect class="bd-marquee" hidden/>
        </svg>
        <svg class="bd-ruler bd-ruler-x" xmlns="${NS}" tabindex="0" role="button" aria-label="${tr('board.guide-add-y')}" hidden></svg>
        <svg class="bd-ruler bd-ruler-y" xmlns="${NS}" tabindex="0" role="button" aria-label="${tr('board.guide-add-x')}" hidden></svg>
        <svg class="bd-minimap" xmlns="${NS}" aria-hidden="true" hidden></svg>
        <div class="bd-legend" role="note" aria-label="${tr('board.legend')}" hidden></div>
        <div class="bd-ranking" role="region" aria-label="${tr('board.ranking')}" hidden></div>
        <div class="bd-preview" role="group" aria-label="${tr('board.preview-layout')}" hidden><span class="bd-pv-n" role="status" aria-live="polite"></span><button class="btn" type="button" data-pv="apply">${tr('board.preview-apply')}</button><button class="btn" type="button" data-pv="cancel">${tr('board.preview-cancel')}</button></div>
        <div class="bd-present" role="group" aria-label="${tr('board.present')}" hidden><button class="btn" type="button" data-pr="-1">${tr('board.present-prev')}</button><span class="bd-pr-n" role="status" aria-live="polite"></span><button class="btn" type="button" data-pr="1">${tr('board.present-next')}</button><button class="btn" type="button" data-pr="0">${tr('board.present-exit')}</button></div>
        <textarea class="bd-editor" hidden spellcheck="true" aria-label="${tr('board.edit-label')}"></textarea>
        <div class="bd-find" hidden><input class="input" type="search" placeholder="${tr('board.find-on-board')}" aria-label="${tr('board.find-on-board')}"><span class="bd-find-n" aria-live="polite"></span></div>
        <div class="bd-pages" role="group" aria-label="${tr('board.pages')}" hidden></div>
        <div class="bd-changes" hidden role="status"><span class="bd-changes-text"></span><button class="btn" type="button" data-changes-close>${tr('board.changes-close')}</button></div>
        <div class="bd-empty" hidden><p><b>${tr('board.empty-board')}</b> ${tr('board.drag-a-shape-from-the-left-or-write-it')} <code>${tr('board.a-rect-idea')}</code>${tr('board.then')} <code>a -> b</code>.</p></div>
      </div>
      <aside class="bd-inspector" id="bd-format-panel" aria-label="${tr('board.format')}"></aside>
    </div>`;

  const svg = host.querySelector('.bd-svg'), viewG = host.querySelector('.bd-view');
  const drawG = host.querySelector('.bd-draw'), nodesG = host.querySelector('.bd-nodes'), backG = host.querySelector('.bd-nodes-back'), edgesG = host.querySelector('.bd-edges'), elabG = host.querySelector('.bd-elabels'), overG = host.querySelector('.bd-over');
  const canvas = host.querySelector('.bd-canvas'), editorEl = host.querySelector('.bd-editor'), marquee = host.querySelector('.bd-marquee');
  const inspector = host.querySelector('.bd-inspector'), banner = host.querySelector('.bd-banner');
  const findBox = host.querySelector('.bd-find'), findInput = findBox.querySelector('input');
  // "what changed since…": an earlier version's model; the changes from it are drawn over the board until closed
  const changesBar = host.querySelector('.bd-changes'), pagesBar = host.querySelector('.bd-pages');
  pagesBar.addEventListener('click', (e) => { const b = e.target.closest('[data-page]'); if (b) gotoPage(Number(b.dataset.page)); });
  let changesBase = null, changesLabel = '';
  changesBar.querySelector('[data-changes-close]').addEventListener('click', () => { hideChanges(); canvas.focus(); });
  function hideChanges() { changesBase = null; changesBar.hidden = true; render(); }
  function changesMarkup() {
    if (!changesBase) return '';
    const { changes, summary } = diffBoards(changesBase, model);
    changesBar.hidden = false;
    changesBar.querySelector('.bd-changes-text').textContent = `${changesLabel}: ${changes.length ? summary : tr('board.changes-none')}`;
    const box = (n, cls, pad = 5) => `<rect class="bd-diff ${cls}" x="${n.x - pad}" y="${n.y - pad}" width="${n.w + 2 * pad}" height="${n.h + 2 * pad}" rx="6"/>`;
    const at = (id) => vis.get(id) || vis.get(shown(id));
    let h = '';
    for (const c of changes) {
      if (['added', 'relabelled', 'changed', 'status', 'resized', 'moved'].includes(c.type)) {
        const n = at(c.id); if (!n || n.x == null) continue;
        if (c.type === 'moved') h += `<rect class="bd-diff bd-diff-was" x="${c.from[0]}" y="${c.from[1]}" width="${c.size[0]}" height="${c.size[1]}" rx="6"/>`; // where it was, at the size it had
        h += box(n, c.type === 'added' ? 'bd-diff-add' : 'bd-diff-chg');
      } else if (c.type === 'removed' && c.box) h += `<rect class="bd-diff bd-diff-del" x="${c.box[0]}" y="${c.box[1]}" width="${c.box[2]}" height="${c.box[3]}" rx="6"/>`;
      else if (c.type === 'connected' || c.type === 'connector') {
        const e = drawnEdges.find((x) => x.key === c.key), a = e && vis.get(e.from), b = e && vis.get(e.to);
        if (a && b && a.x != null && b.x != null) {
          try {
            h += `<path class="bd-diff ${c.type === 'connected' ? 'bd-diff-add' : 'bd-diff-chg'}" d="${edgePath(a, b, { ...e, style: effectiveStyle(model, e) }, obstacles).d}"/>`;
          } catch {
            /* a connector that cannot be drawn is listed in the summary only */
          }
        }
      }
    }
    return `<g class="bd-diffs" aria-hidden="true">${h}</g>`;
  }

  let text = '', doc = parseBoardDoc(''), model = emptyModel();
  let pages = [{ name: null, text: '' }], pageIdx = 0, fileReadOnly = false; // the file's pages; `text` is the one shown (board-pages.js)
  let ghosts = { nodes: [], edges: [] }; // elements whose line does not parse right now: drawn faded, never written
  let sel = new Set(); // node ids and 'e:<key>'
  let view = { x: 40, y: 40, k: 1 }, fitted = false;
  const undo = [], redo = [];
  const docs = perDoc(undo, redo); let seen = false;
  const autoPos = new Map(); // where auto shapes were drawn, so they stay put while the board is edited
  let clipboard = null, found = [], foundAt = -1;
  let linking = null; // connecting from the keyboard: { from: id, target: id | null }
  // the tab whose board this surface holds (ctx.docKey): every change names it, so one that lands after the tab changed
  // (the label field waits for a pause) reaches that board and no other
  let tabKey = null;
  let previewing = null; // a layout shown but not applied yet: { before: the model as it was, ops }; nothing is written until Apply

  /* ---------- model io ---------- */
  function placeAuto() {
    const cached = [];
    for (const n of model.nodes) if (n.auto) { const p = autoPos.get(n.id); if (p) { n.x = p[0]; n.y = p[1]; n.auto = false; cached.push(n); } }
    autoLayout(model, { dir: model.settings.direction || 'LR' });
    for (const n of cached) n.auto = true;
    for (const n of model.nodes) if (n.auto) autoPos.set(n.id, [n.x, n.y]);
  }
  function load(t, { keepGhosts = true } = {}) {
    if (previewing) { previewing = null; host.querySelector('.bd-preview').hidden = true; } // new text: the preview no longer fits
    const prev = keepGhosts ? { nodes: [...model.nodes, ...ghosts.nodes], edges: [...model.edges, ...ghosts.edges] } : null;
    text = t; doc = parseBoardDoc(t); model = boardModel(doc);
    if (fileReadOnly) doc.readOnly = true; // the file's version is in its first page's front matter
    placeAuto();
    ghosts = { nodes: [], edges: [] };
    if (prev && doc.errors.some((e) => !e.soft)) {
      const ids = new Set(model.nodes.map((n) => n.id));
      ghosts.nodes = prev.nodes.filter((n) => !ids.has(n.id) && n.x != null);
      const all = new Set([...ids, ...ghosts.nodes.map((n) => n.id)]), sig = (e) => `${e.from} ${e.op} ${e.to}`, have = new Set(model.edges.map(sig));
      ghosts.edges = prev.edges.filter((e) => !have.has(sig(e)) && all.has(e.from) && all.has(e.to));
    }
    const ids = new Set(model.nodes.map((n) => n.id)), keys = new Set(model.edges.map((e) => e.key));
    const dids = new Set(model.drawings.map((d) => d.id));
    sel = new Set([...sel].filter((s) => (s.startsWith('e:') ? keys.has(s.slice(2)) : s.startsWith('d:') ? dids.has(s.slice(2)) : ids.has(s))));
  }
  // connectors without an id are known by their ends: a selection survives the re-read after a save
  function selSig() {
    return [...sel]
      .map((s) => {
        if (!s.startsWith('e:')) return s;
        const e = edge(s.slice(2));
        if (!e) return null;
        const same = model.edges.filter((x) => x.from === e.from && x.to === e.to && x.op === e.op);
        return { e: [e.id, e.from, e.to, e.op, same.indexOf(e)] };
      })
      .filter(Boolean);
  }
  function restoreSel(sig) {
    sel = new Set(sig.map((s) => {
      if (typeof s === 'string' && s.startsWith('d:')) return model.drawings.some((d) => d.id === s.slice(2)) ? s : null;
      if (typeof s === 'string') return model.nodes.some((n) => n.id === s) ? s : null;
      const [id, from, to, op, i] = s.e;
      const e = (id && model.edges.find((x) => x.id === id)) || model.edges.filter((x) => x.from === from && x.to === to && x.op === op)[i];
      return e ? 'e:' + e.key : null;
    }).filter(Boolean));
  }
  function pushHistory(stack, before, after, beforeModel, afterModel) {
    stack.push({ hunk: textHunk(before, after), inv: restoreOp(beforeModel, afterModel) });
    if (stack.length > HISTORY) stack.shift();
  }
  /** the page shown goes back into the file, and the file to the editor */
  function emit() { pages[pageIdx] = { ...pages[pageIdx], text }; ctx.onChange(joinPages(pages), tabKey); }
  function renderPages() {
    pagesBar.hidden = pages.length < 2;
    pagesBar.innerHTML = pages.map((p, i) => `<button type="button" class="btn bd-page" data-page="${i}"${i === pageIdx ? ' aria-current="page"' : ''}>${esc(p.name ?? tr('board.page-n', { n: 1 }))}</button>`).join('');
  }
  /** show another page: its own history starts empty (a step is a change of one page's text) */
  function gotoPage(i, { dropped = false } = {}) {
    if ((i === pageIdx && !dropped) || !pages[i]) return;
    if (!dropped) { flushPending(); pages[pageIdx] = { ...pages[pageIdx], text }; } // a removed page's text is not written back
    cancelInk(); if (linking) stopLink();
    pageIdx = i; undo.length = 0; redo.length = 0; autoPos.clear(); sel = new Set(); activeView = null; changesBase = null; changesBar.hidden = true;
    load(pages[i].text, { keepGhosts: false }); renderPages(); render(); fitted = false; requestAnimationFrame(() => { if (canvas.clientWidth) { fitted = true; fit(); } });
    canvas.focus();
  }
  const locked = () => doc.readOnly || fileReadOnly; // this page or the file (its first page) is read-only
  function newPage() {
    if (locked()) { ctx.toast(tr('board.read-only-toast')); return; }
    flushPending(); emit();
    let next;
    try { next = addPage(joinPages(pages)); } catch (e) { ctx.toast(e.message, { kind: 'error' }); return; }
    pages = splitPages(next); ctx.onChange(next, tabKey);
    gotoPage(pages.length - 1);
  }
  /** rename or remove the page shown (never the first, which has no heading). The page, the tab and the file are captured
   *  before the dialog: a tab switch or an outside edit while it is open means nothing is changed */
  async function changePage(kind) {
    if (locked()) { ctx.toast(tr('board.read-only-toast')); return; }
    const name = pages[pageIdx]?.name, key = tabKey; if (name == null) return;
    flushPending(); emit(); const before = joinPages(pages);
    let to = null;
    if (kind === 'rename') { to = await ctx.prompt({ title: tr('board.rename-page'), label: tr('board.page-name'), value: name, action: tr('board.rename'), validate: false }); if (to == null) return; }
    else if (!await ctx.confirm({ title: tr('board.delete-page-title', { name }), body: tr('board.delete-page-body'), action: tr('board.delete-page'), danger: true })) return;
    if (key !== tabKey || joinPages(pages) !== before) { ctx.toast(tr('board.page-changed'), { kind: 'error' }); return; }
    let next;
    try { next = kind === 'rename' ? renamePage(before, name, to) : removePage(before, name); } catch (e) { ctx.toast(e.message, { kind: 'error' }); return; }
    const was = pageIdx; pages = splitPages(next); ctx.onChange(next, tabKey);
    if (kind === 'rename') { // the page shown is the renamed one: reload it, so the next edit writes the new heading; its history is of the old text
      undo.length = 0; redo.length = 0; load(pages[pageIdx].text, { keepGhosts: false }); renderPages(); render(); return;
    }
    gotoPage(Math.min(was - 1, pages.length - 1), { dropped: true });
  }
  /** save the model: only changed elements are rewritten; returns false when nothing could be written */
  function commit({ history = true } = {}) {
    if (previewing) { cancelPreview(); ctx.toast(tr('board.preview-dropped')); return false; }
    if (doc.readOnly) { ctx.toast(tr('board.read-only-toast')); load(text, { keepGhosts: false }); render(); return false; }
    let next;
    try { next = writeBoardDoc(doc, model); } catch (e) { ctx.toast(e.message, { kind: 'error' }); load(text, { keepGhosts: false }); render(); return false; }
    if (next === text) { render(); return true; }
    const before = text, beforeModel = boardModel(doc);
    const keep = selSig();
    load(next, { keepGhosts: false }); restoreSel(keep);
    if (history) { pushHistory(undo, before, next, beforeModel, boardModel(doc)); redo.length = 0; }
    render(); emit();
    revealSelection();
    return true;
  }
  /** run operations through board-ops (locks, validation), then save */
  function run(ops, opts) {
    if (previewing) cancelPreview(); // any other change first drops the layout that was only shown
    try { model = applyOps(model, ops, opts).model; } catch (e) { ctx.toast(e.message.replace(/^op \d+ \([\w_]+\): /, ''), { kind: 'error' }); return false; }
    return commit();
  }
  const node = (id) => model.nodes.find((n) => n.id === id);
  const lk = (n) => isLocked(model, n); // locked itself, or by its layer
  const edge = (key) => model.edges.find((e) => e.key === key);
  /* ---------- names: what a screen reader says for a shape or a line ---------- */
  const libName = ([, name, key]) => (key ? tr(key) : name); // a library entry's shown name
  const typeName = (shape) => { const e = LIBRARY.flatMap(([, l]) => l).find(([x]) => x === shape); return e ? libName(e) : shape; };
  const nameOf = (n) => { const l = String(n.label || '').trim(); return l && l !== n.id ? tr('board.shape-name', { label: l, type: typeName(n.shape) }) : `${typeName(n.shape)} ${n.id}`; };
  const edgeName = (e) => {
    const a = node(e.from),
      b = node(e.to);
    const t = tr('board.connector-name', { from: a ? nameOf(a) : e.from, to: b ? nameOf(b) : e.to }) + (e.label ? `, ${e.label}` : '');
    return ER_MARKERS.includes(e.start) || ER_MARKERS.includes(e.end) ? `${t} (${MARKER_NAMES[e.start] || NO_END} – ${MARKER_NAMES[e.end] || NO_END})` : t;
  };
  const live = host.querySelector('.bd-live');
  /** say something politely; the same words twice in a row are said again */
  function say(msg) { live.textContent = ''; requestAnimationFrame(() => { live.textContent = msg; }); }
  const geoText = (n) => tr('board.say-geometry', { x: Math.round(n.x), y: Math.round(n.y), w: Math.round(n.w), h: Math.round(n.h) });
  /** after a keyboard move through the board: what is selected and where */
  function describe() {
    const ns = selNodes();
    if (sel.size > 1) return say(tr('board.say-many', { n: sel.size }));
    if (ns.length === 1) { const n = ns[0]; const k = model.edges.filter((e) => e.from === n.id || e.to === n.id).length; return say(`${nameOf(n)}. ${geoText(n)}. ${tr('board.say-connectors', { count: k, n: k })}`); }
    const s0 = String([...sel][0] || '');
    if (s0.startsWith('d:')) { const d = drawingOf(s0); if (d) say(`${d.kind === 'image' ? tr('board.image-name', { src: d.src }) : tr('board.pen-name', { id: d.id })}. x ${d.x}, y ${d.y}`); return; }
    const e = edge(s0.slice(2)); if (e) say(edgeName(e));
  }
  /** keyboard: a bend point in the middle of the connector's longest segment (arrows then move it) */
  let bendAt = null; // [connector key, index]: the bend point the arrows move (the one added last, else the last one)
  function addBend(e) {
    if (seqOf.has(e.key) || !node(e.from) || !node(e.to)) return;
    const pts = edgeAnchors(node(e.from), node(e.to), e);
    let i = 0; for (let j = 1; j < pts.length - 1; j++) if (Math.hypot(pts[j + 1][0] - pts[j][0], pts[j + 1][1] - pts[j][1]) > Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1])) i = j;
    const p = [snap((pts[i][0] + pts[i + 1][0]) / 2), snap((pts[i][1] + pts[i + 1][1]) / 2)];
    const via = [...(e.via || []).slice(0, i), p, ...(e.via || []).slice(i)].map((q) => [...q]);
    if (run([{ op: 'update_connector', id: e.key, via }])) { bendAt = [e.key, i]; say(tr('board.say-bend', { x: p[0], y: p[1] })); }
  }
  /** the one selected connector (the one whose bend points are drawn), else null: a drawing or a shape beside it is not a connector */
  const bendEdge = () => { const es = [...sel].filter((x) => x.startsWith('e:')).map((x) => edge(x.slice(2))).filter(Boolean); return es.length === 1 ? es[0] : null; };
  /** a connector whose bend points can be edited here */
  const bendable = (e) => !doc.readOnly && !seqOf.has(e.key) && node(e.from) && node(e.to) && !hiddenIds.has(e.from) && !hiddenIds.has(e.to);
  /** where a dragged bend point lands: on a guide when one is within a few pixels, else on the grid (Alt: free, to the pixel) */
  function bendSpot(mx, my, free) {
    if (free) return [Math.round(mx), Math.round(my)];
    const s = model.guides ? snapToGuides({ x: mx, y: my, w: 0, h: 0 }, model.guides, 6 / view.k) : null;
    return [s?.x != null ? s.x : snap(mx), s?.y != null ? s.y : snap(my)];
  }
  /** keyboard: the bend point that has focus (survives the redraw after each change); Shift+B moves focus to one */
  let wpFocus = null; // { key, i }
  let overBuilding = false;
  function focusBend(e) {
    if (!e?.via?.length) { say(tr('board.say-no-bends')); return; }
    const i = bendAt?.[0] === e.key && bendAt[1] < e.via.length ? bendAt[1] : 0;
    const el = overG.querySelector(`.bd-wp[data-i="${i}"]`); // no handle (a connector inside a collapsed container): nothing to hold, so a redraw must not steal focus later
    if (!el) { say(tr('board.say-no-bends')); return; }
    wpFocus = { key: e.key, i }; el.focus({ preventScroll: true });
  }
  const drawingOf = (s) => model.drawings.find((d) => d.id === String(s).replace(/^d:/, ''));
  /** the element id of a node or line, for aria-activedescendant */
  const domId = (s) => {
    if (s == null) return null;
    if (s.startsWith('d:')) return `${uid}-d-${s.slice(2)}`;
    if (s.startsWith('e:')) {
      const i = model.edges.indexOf(edge(s.slice(2)));
      return i < 0 ? null : `${uid}-e${i}`;
    }
    const i = model.nodes.indexOf(node(s));
    return i < 0 ? null : `${uid}-n${i}`;
  };
  function newId(base) { const b = base.replace(/[^A-Za-z_]/g, '') || 'n'; let i = 1; while (node(b + i)) i++; return b + i; }

  /* ---------- render ---------- */
  const styleOf = (el) => effectiveStyle(model, el);
  function nodeMarkup(n) {
    const s = styleOf(n);
    const cls = [
      'b-node',
      s.dashed || s.line === 'dashed' ? 'b-dashed' : '',
      s.line === 'dotted' ? 'b-dotted' : '',
      sel.has(n.id) ? 'selected' : '',
      CONTAINERS.includes(n.shape) ? 'b-is-container' : '',
      n.ghost ? 'b-ghost' : '',
      found.includes(n.id) ? 'b-found' : '',
      lk(n) ? 'b-locked' : '',
    ]
      .filter(Boolean)
      .join(' ');
    const cs = customSvgSrc(n);
    let inner = shapeSvg({ ...n, style: s, href: cs ? imageUrl(cs) : undefined });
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
    } else if (n.label && !(['initial', 'final', 'fork'].includes(n.shape) && n.label === n.id)) {
      const lb = labelBox(n);
      if (lb.vertical) {
        inner += `<text class="b-text" font-weight="600" font-size="${fs}" text-anchor="middle" transform="translate(${lb.w / 2 + 5},${lb.h / 2}) rotate(-90)">${esc(n.label)}</text>`;
      } else {
        inner += labelText({ label: n.label, el: n, lb, fs, size: lb.size || fs, bold: !!(s.bold || lb.bold), s, measure: measureText, link: 'data' });
      }
    }
    const notes = model.notes.filter((x) => x.on.includes(n.id)).length;
    if (notes) inner += `<g class="b-note-mark" transform="translate(${n.w - 6},-6)"><circle r="8"/><text text-anchor="middle" y="3.5" font-size="10">${notes}</text></g>`;
    if (n.hiddenCount) inner += countBadge(n);
    inner += statusBadge(n) + votesBadge(n);
    const a11y = n.ghost ? '' : ` id="${uid}-n${model.nodes.indexOf(n)}" role="img" aria-label="${esc(nameOf(n) + (votesOf(n) ? `, ${tr('board.votes')} ${votesOf(n)}` : ''))}"`;
    const tip = tooltipOf(n);
    return `<g class="${cls}" data-id="${esc(n.id)}"${a11y} transform="translate(${n.x},${n.y})" style="${nodeVars(s)}">${tip ? `<title>${esc(tip)}</title>` : ''}${inner}</g>`;
  }
  // pictures are loaded through the app (relative to this note); until then a dashed frame stands in
  const imgUrls = new Map();
  function imageUrl(src) {
    const key = `${ctx.getPath?.() || ''}\n${src}`; // the same relative path names another picture in another folder
    if (imgUrls.has(key)) return imgUrls.get(key);
    imgUrls.set(key, '');
    Promise.resolve(ctx.resolveImage?.(src)).then((u) => { imgUrls.set(key, u || ''); if (u) render(); }).catch(() => {});
    return '';
  }
  function drawingMarkup(d) {
    const b = drawingBox(d), url = d.kind === 'image' ? imageUrl(d.src) : null;
    const inner = d.kind === 'image' && !url ? `<rect class="b-image-wait" x="${d.x}" y="${d.y}" width="${d.w}" height="${d.h}"/>` : drawingSvg(d, url || d.src);
    const name = d.kind === 'image' ? tr('board.image-name', { src: d.src }) : tr('board.pen-name', { id: d.id });
    return `<g class="b-drawing${sel.has('d:' + d.id) ? ' selected' : ''}${drag?.type === 'erase' && drag.ids.has(d.id) ? ' b-erasing' : ''}" data-d="${esc(d.id)}" id="${uid}-d-${esc(d.id)}" role="img" aria-label="${esc(name)}">${inner}<rect class="b-draw-hit" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}"/></g>`;
  }
  let seqOf = new Map(), priorLines = []; // priorLines: the connector lines drawn so far in this render (line jumps hop over them)
  let vis = new Map(), hiddenIds = new Set(), obstacles = [], drawnEdges = [];
  const shownModel = () => { const v = activeView != null && boardViews(doc.settings).find((x) => x.name === activeView); return withoutHiddenLayers(v ? viewModel(model, v.filter) : model); };
  let activeView = null, viewHidden = new Set(); // the view shown (front matter board → views; null: every shape) and the shapes it leaves out
  const vnode = (id) => vis.get(id) || node(id); // as drawn: a collapsed container at its drawn size
  const labelsOf = new Map();
  function edgeMarkup(e) {
    const a = vis.get(e.from) || ghosts.nodes.find((n) => n.id === e.from), b = vis.get(e.to) || ghosts.nodes.find((n) => n.id === e.to);
    if (!a || !b) return '';
    const s = styleOf(e);
    const p = edgeParts({ ...e, seq: seqOf.get(e.key) }, a, b, s, obstacles, priorLines, measureText, 'data'), d = p.d, label = p.labels;
    if (label) labelsOf.set(e.key, label);
    const vars = esc([s.stroke && `--b-stroke:${s.stroke}`, s.width && `--b-sw:${s.width}`].filter(Boolean).join(';'));
    const tip = tooltipOf(e);
    return `<g class="b-edge ${sel.has('e:' + e.key) ? 'selected' : ''}${e.ghost ? ' b-ghost' : ''}" ${e.ghost ? '' : `data-e="${esc(e.key)}" id="${uid}-e${model.edges.findIndex((x) => x.key === e.key)}" role="img" aria-label="${esc(edgeName(e))}"`} style="${vars}">${tip ? `<title>${esc(tip)}</title>` : ''}
      <path class="b-edge-hit" d="${d}"/>
      <path class="b-edge-line ${(s.line || e.line) === 'dashed' ? 'b-dash' : (s.line || e.line) === 'dotted' ? 'b-dot' : ''}${p.flow ? ' b-flow' : ''}" d="${d}"${e.start ? ` marker-start="url(#m-${e.start}-s)"` : ''}${e.end ? ` marker-end="url(#m-${e.end}-e)"` : ''}/>
      </g>`;
  }
  /** a connector's labels, drawn above the shapes so a label wider than the gap between two shapes is not cut by one (#503); the group answers to the same connector */
  function edgeLabels(e) {
    if (e.ghost || !(vis.get(e.from) || node(e.from)) || !(vis.get(e.to) || node(e.to))) return '';
    return `<g class="b-elabels" data-e="${esc(e.key)}" style="${esc([styleOf(e).stroke && `--b-stroke:${styleOf(e).stroke}`].filter(Boolean).join(';'))}">${labelsOf.get(e.key) || ''}</g>`;
  }
  function render() {
    // messages between lifelines are laid out at draw time (lifelines drawn longer, activation bars on top)
    // a collapsed container hides what is in it and is drawn small; its connectors end at it
    // a named view shows only its shapes (with their containers) and the connectors between them
    const views = boardViews(doc.settings); if (activeView != null && !views.some((v) => v.name === activeView)) activeView = null;
    const shown = shownModel(); // a view, then the layers that are hidden
    const drawn = {
      nodes: [...shown.nodes, ...ghosts.nodes.map((n) => ({ ...n, ghost: true }))].map((n) => (n.shape === 'lifeline' || n.collapsed ? { ...n } : n)),
      edges: shown.edges.map((e) => ({ ...e })),
      directives: shown === model ? shown.directives : reanchor(shown.directives, model.edges, shown.edges),
    };
    const edges0 = drawn.edges.slice();
    hiddenIds = applyCollapse(drawn) || new Set(); drawnEdges = drawn.edges;
    drawn.directives = reanchor(drawn.directives || [], edges0, drawn.edges); // connectors hidden in a collapsed container leave their lines at the connector before
    // shapes outside the view count as hidden: Select all, keyboard moves, find and the panel skip them
    viewHidden = new Set(); if (shown !== model) { const keep = new Set(shown.nodes.map((n) => n.id)); for (const n of model.nodes) if (!keep.has(n.id)) { hiddenIds.add(n.id); viewHidden.add(n.id); } }
    // the one guard for every way a selection is made (click, marquee, find, a note, a line in the code, Select all):
    // nothing a view hides stays selected, so no action reaches it
    if (shown !== model) { const keepE = new Set(shown.edges.map((e) => 'e:' + e.key)); for (const s of [...sel]) if (viewHidden.has(s) || (activeView != null && s.startsWith('d:')) || (s.startsWith('e:') && !keepE.has(s))) sel.delete(s); }
    vis = new Map(drawn.nodes.map((n) => [n.id, n]));
    obstacles = drawn.nodes.filter((n) => !CONTAINERS.includes(n.shape) && n.x != null);
    const bars = applySequence(drawn);
    seqOf = new Map(drawn.edges.filter((e) => e.seq).map((e) => [e.key, e.seq]));
    const all = drawn.nodes, sq = seqSvg(drawn);
    backG.innerHTML = all.filter((n) => CONTAINERS.includes(n.shape)).map(nodeMarkup).join('') + sq.under;
    nodesG.innerHTML = all.filter((n) => !CONTAINERS.includes(n.shape)).map(nodeMarkup).join('') + bars.map((b) => `<rect class="b-shape b-act" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}"/>`).join('') + sq.over;
    priorLines = [];
    labelsOf.clear();
    const allEdges = [...drawn.edges, ...ghosts.edges.map((e) => ({ ...e, ghost: true }))];
    edgesG.innerHTML = allEdges.map(edgeMarkup).join('');
    elabG.innerHTML = allEdges.filter((e) => labelsOf.has(e.key)).map(edgeLabels).join('');
    drawG.innerHTML = (activeView == null ? model.drawings : []).map(drawingMarkup).join('') + changesMarkup(); // a view shows shapes only
    applyView(); drawOverlay(); renderInspector(); renderBanner(); drawLegend(); if (inkReady) inkUi(); drawRanking(drawn); if (presenting != null) showStep(presenting, false);
    // the selected shape or line is the canvas's active descendant: focus stays on the canvas, the name is read
    const ad = domId([...sel][0]);
    if (ad && host.querySelector('#' + ad)) canvas.setAttribute('aria-activedescendant', ad); else canvas.removeAttribute('aria-activedescendant');
    if (linking) drawLinkTarget();
    host.querySelector('.bd-empty').hidden = model.nodes.length > 0 || model.drawings.length > 0;
    const hard = doc.errors.filter((e) => !e.soft); // an unknown kind is still drawn (as a rectangle): not an error here
    const errs = host.querySelector('.bd-errors');
    errs.hidden = !hard.length;
    errs.textContent = hard.length ? tr('board.lines-not-understood', { n: hard.length }) : '';
    errs.title = hard.map((e) => tr('board.error-at', { line: e.line, col: e.col || 1, msg: e.msg }) + (e.fix ? ` ${e.fix}.` : '')).join('\n');
    host.querySelector('[data-b="undo"]').disabled = !undo.length;
    host.querySelector('[data-b="redo"]').disabled = !redo.length;
    ctx.onStatus?.(`${model.nodes.length} ${model.nodes.length === 1 ? 'shape' : 'shapes'}, ${model.edges.length} ${model.edges.length === 1 ? 'connector' : 'connectors'}`);
  }
  function renderBanner() {
    const msgs = [];
    if (doc.readOnly) msgs.push(tr('board.read-only-banner', { version: doc.settings.version }));
    if (doc.viewTruncated) msgs.push(tr('board.view-broken-banner'));
    const orphans = doc.warnings.filter((w) => w.kind === 'orphan');
    if (orphans.length) msgs.push(tr('board.orphan-view-lines', { n: orphans.length, ids: orphans.map((w) => w.id).join(', ') }));
    const unknown = doc.warnings.filter((w) => !['orphan', 'version', 'view'].includes(w.kind) || (w.kind === 'view' && !doc.viewTruncated));
    if (unknown.length) msgs.push(tr('board.kept-lines', { n: unknown.length }));
    banner.hidden = !msgs.length;
    banner.textContent = msgs.join(' ');
    banner.title = doc.warnings.map((w) => `Line ${w.line}: ${w.msg}`).join('\n');
    host.classList.toggle('bd-readonly', !!doc.readOnly);
  }
  // the legend: one row per look the board uses, named by what its shapes share (board-legend.js); derived, never
  // written; showing it is a per-viewer choice
  const LEGEND_KEY = 'folio.board.legend', legendEl = host.querySelector('.bd-legend');
  let legendOn = (() => { try { return localStorage.getItem(LEGEND_KEY) === 'on'; } catch { return false; } })();
  function drawLegend() {
    host.querySelector('[data-b="legend"]').setAttribute('aria-pressed', String(legendOn));
    const lg = legendOn ? boardLegend(model) : { shapes: [], connectors: [] };
    legendEl.toggleAttribute('hidden', !lg.shapes.length && !lg.connectors.length);
    const dash = (l) => (l === 'dashed' ? ' stroke-dasharray="4 3"' : l === 'dotted' ? ' stroke-dasharray="1.5 3"' : '');
    // inline style, so the board's own colours win over the swatch's defaults in the stylesheet
    const paint = (fill, stroke) => { const s = [fill && `fill:${fill}`, stroke && `stroke:${stroke}`].filter(Boolean).join(';'); return s ? ` style="${esc(s)}"` : ''; };
    legendEl.innerHTML = [
      ...lg.shapes.map(
        (s) =>
          `<div class="bd-lg-row"><svg class="bd-lg-sw" viewBox="0 0 24 16" aria-hidden="true"><rect class="bd-lg-shape" x="1" y="1" width="22" height="14" rx="${s.shape === 'rect' ? 0 : 4}"${dash(s.line)}${paint(s.fill, s.stroke)}/></svg><span>${esc(s.label)}</span><span class="bd-lg-n">${s.count}</span></div>`,
      ),
      ...lg.connectors.map(
        (c) =>
          `<div class="bd-lg-row"><svg class="bd-lg-sw" viewBox="0 0 24 16" aria-hidden="true"><path class="bd-lg-line" d="M1,8 H23"${dash(c.line)}${paint(null, c.stroke)}/></svg><span>${esc(c.label)}</span><span class="bd-lg-n">${c.count}</span></div>`,
      ),
    ].join('');
  }
  // the ranked view of the dot votes: the shapes of the board as drawn (a view, no hidden layer, nothing inside a collapsed container), most votes first
  // (rankByVotes); derived, never written; a row selects its shape; showing it is a per-viewer choice
  // hand-drawn look: a per-viewer choice (localStorage), never written to the file; exports follow it
  const SKETCH_KEY = 'folio.board.sketch';
  let sketchOn = (() => { try { return localStorage.getItem(SKETCH_KEY) === 'on'; } catch { return false; } })();
  { // the Board ribbon (#484): the old toolbar stays as the hidden engine, the ribbon runs its controls
    const engine = host.querySelector('.sf-toolbar'); engine.classList.add('bd-engine'); engine.setAttribute('aria-hidden', 'true');
    const el = document.createElement('div'); el.className = 'bd-ribbon';
    el.innerHTML = buildRibbon({ icons, keyLabel: ctx.keyLabel, tabs: boardTabs(), compact: BOARD_COMPACT, label: boardL, trailing: '' });
    engine.before(el);
    const root = el.querySelector('.ribbon'); let mirror = null;
    const moved = MOVED.map((sel) => engine.querySelector(sel)).filter(Boolean);
    const ribbon = wireRibbon(root, {
      modeKey: 'folio.ribbon.board',
      defaultMode: 'full',
      run: (cmd, b) => {
        if (cmd.startsWith('cmd:')) {
          ctx.runCommand?.(cmd.slice(4));
          return;
        }
        if (cmd.startsWith('add:')) {
          if (!doc.readOnly) addShape(cmd.slice(4));
          return;
        }
        if (cmd === 'b:check') {
          checkBoard();
          return;
        }
        if (cmd.startsWith('align:')) {
          if (!doc.readOnly) align(cmd.slice(6));
          return;
        }
        if (cmd.startsWith('lay:')) {
          if (!doc.readOnly) layoutPreview(cmd.slice(4));
          return;
        }
        if (cmd.startsWith('z:')) {
          if (!doc.readOnly) zorder(Number(cmd.slice(2)));
          return;
        }
        if (cmd === 'b:connect') {
          if (!doc.readOnly) {
            startLink();
            if (linking) canvas.focus?.();
          }
          return;
        }
        /* the target is chosen with the arrow keys on the canvas */ runBoardCmd(engine, cmd, undefined, b);
      },
      onPanelBuilt: (id, p) => {
        mirror?.sync();
        if (id === 'draw')
          p.querySelectorAll('.rb-g')[1]
            ?.querySelector('.rb-g-body')
            ?.append(...moved);
      },
      focusDocument: () => host.querySelector('.bd-stage, svg')?.focus?.(),
    });
    mirror = boardMirror(engine, root, ribbon);
    ribbon.build('draw'); // the ink presets, colours and sliders live there: reachable in every mode
    mirror.sync();
  }
  function drawSketch() { svg.classList.toggle('b-sketch', sketchOn); host.querySelector('[data-b="sketch"]').setAttribute('aria-pressed', String(sketchOn)); }
  drawSketch();
  const RANKING_KEY = 'folio.board.ranking', rankingEl = host.querySelector('.bd-ranking');
  let rankingOn = (() => { try { return localStorage.getItem(RANKING_KEY) === 'on'; } catch { return false; } })();
  function drawRanking(drawn) { // the shapes as drawn (view, hidden layers and collapse applied), not the ghosts of the page before
    host.querySelector('[data-b="ranking"]').setAttribute('aria-pressed', String(rankingOn));
    const rows = rankingOn ? rankByVotes({ nodes: drawn.nodes.filter((n) => !n.ghost) }) : [];
    rankingEl.toggleAttribute('hidden', !rows.length);
    rankingEl.innerHTML = rows.length ? `<ol>${rows.map((r) => `<li><button class="bd-rk-row" type="button" data-rk="${esc(r.id)}"><span class="bd-rk-label">${esc(r.label)}</span><span class="bd-lg-n">${r.votes}</span></button></li>`).join('')}</ol>` : '';
  }
  rankingEl.onclick = (ev) => {
    const id = ev.target.closest?.('[data-rk]')?.dataset.rk, n = id && node(id);
    if (!n || viewHidden.has(id)) return;
    stopLink(); sel = new Set([id]); view = viewShowing(view, vis.get(id) || n, canvas.getBoundingClientRect()); render(); revealSelection(); canvas.focus(); // an unfinished connection ends, as on a click in the canvas
  };
  // walkthrough: the frames of the shown board, one at a time (boardSteps); a viewing mode, nothing is written
  const presentEl = host.querySelector('.bd-present');
  let presenting = null; // the step shown, or null
  const stepsNow = () => boardSteps({ nodes: [...vis.values()] }, hiddenIds);
  function showStep(i, refit = true) { // i past either end stays on the first or last step; no frames ends the walkthrough
    const st = stepsNow();
    presenting = st.length ? Math.max(0, Math.min(st.length - 1, i)) : null;
    if (presenting != null && refit) fitTo([st[presenting]], 2);
    host.querySelector('[data-b="present"]').setAttribute('aria-pressed', String(presenting != null));
    presentEl.toggleAttribute('hidden', presenting == null);
    presentEl.querySelector('.bd-pr-n').textContent = presenting == null ? '' : `${presenting + 1} / ${st.length} ${st[presenting].label}`;
  }
  function endPresent() { presenting = null; host.querySelector('[data-b="present"]').setAttribute('aria-pressed', 'false'); presentEl.hidden = true; canvas.focus(); }
  function presentKey(e) { // true when the key belonged to the walkthrough
    const d = { ArrowRight: 1, PageDown: 1, ' ': 1, ArrowLeft: -1, PageUp: -1 }[e.key];
    if (d) showStep(presenting + d); else if (e.key === 'Escape' || e.key === 'End') endPresent(); else return false;
    e.preventDefault(); return true;
  }
  presentEl.onclick = (ev) => { const d = ev.target.closest?.('[data-pr]')?.dataset.pr; if (d === '0') endPresent(); else if (d) { showStep(presenting + Number(d)); canvas.focus(); } };
  host.querySelector('[data-b="present"]').onclick = () => { if (presenting != null) endPresent(); else { showStep(0); if (presenting != null) canvas.focus(); } };
  function applyView() {
    viewG.setAttribute('transform', `translate(${view.x},${view.y}) scale(${view.k})`);
    host.querySelector('#bd-grid')?.setAttribute('patternTransform', `translate(${view.x},${view.y}) scale(${view.k})`);
    host.querySelector('.bd-zoom').textContent = `${Math.round(view.k * 100)}%`;
    drawMinimap(); drawRulers(); drawGuides();
  }
  // rulers along the top and left of the canvas (a per-viewer choice), and the board's guides: lines across the board,
  // kept in the file, that moving shapes snap to. Drag from a ruler to add a guide, drag a guide to move it, drag it
  // back onto a ruler (or double-click it) to remove it. In text, a guides line in the view does the same
  const RULERS_KEY = 'folio.board.rulers', RULER = 18;
  let guideDrag = null; // the guide being dragged (also the canvas drag), drawn where the pointer is
  let guidePress = null; // the guide last pressed: pointer capture sends a double-click on it to the svg
  let rulersOn = (() => { try { return localStorage.getItem(RULERS_KEY) === 'on'; } catch { return false; } })();
  const rulerX = host.querySelector('.bd-ruler-x'), rulerY = host.querySelector('.bd-ruler-y'), guidesG = host.querySelector('.bd-guides');
  function drawRulers() {
    host.querySelector('[data-b="rulers"]').setAttribute('aria-pressed', String(rulersOn));
    const r = canvas.getBoundingClientRect();
    for (const [el, axis] of [[rulerX, 'x'], [rulerY, 'y']]) {
      el.toggleAttribute('hidden', !rulersOn || !r.width);
      if (!rulersOn || !r.width) continue;
      const len = axis === 'x' ? r.width : r.height;
      el.innerHTML = rulerTicks(view, axis, len).map((t) => {
        const p = Math.round(t.px) + 0.5, h = t.major ? RULER : RULER / 3;
        return (axis === 'x' ? `<path class="bd-tick" d="M${p},${RULER} v-${h}"/>` : `<path class="bd-tick" d="M${RULER},${p} h-${h}"/>`)
          + (t.major ? (axis === 'x' ? `<text class="bd-tick-n" x="${p + 3}" y="9">${t.value}</text>` : `<text class="bd-tick-n" transform="translate(9,${p - 3}) rotate(-90)">${t.value}</text>`) : '');
      }).join('');
    }
  }
  function drawGuides() {
    const r = canvas.getBoundingClientRect(), g = model.guides || { x: [], y: [] }, moving = guideDrag;
    const list = (a) => [...(g[a] || []).filter((v) => !(moving && moving.axis === a && moving.from === v)), ...(moving && moving.axis === a && moving.v != null ? [moving.v] : [])];
    let h = '';
    for (const a of ['x', 'y']) for (const v of list(a)) {
      const p = Math.round(v * view.k + (a === 'x' ? view.x : view.y)) + 0.5;
      const d = a === 'x' ? `M${p},0 V${r.height}` : `M0,${p} H${r.width}`;
      h +=
        `<path class="bd-guide" d="${d}"/>` +
        (doc.readOnly
          ? ''
          : `<path class="bd-guide-hit bd-guide-${a}" data-axis="${a}" data-v="${v}" d="${d}" tabindex="0" role="slider" aria-orientation="${a === 'x' ? 'horizontal' : 'vertical'}" aria-valuemin="${-LIMITS.coord}" aria-valuemax="${LIMITS.coord}" aria-valuenow="${v}" aria-label="${esc(guideName(a, v))}"><title>${esc(tr('board.guide-tip'))}</title></path>`);
    }
    const had = guidesG.contains(document.activeElement) ? document.activeElement.dataset : null; // a redraw keeps the focus on the guide
    guidesG.innerHTML = h;
    if (had) focusGuide(had.axis, Number(had.v));
  }
  function guideName(axis, v) { return axis === 'x' ? tr('board.guide-name-x', { v }) : tr('board.guide-name-y', { v }); }
  function focusGuide(axis, v) { const el = [...guidesG.querySelectorAll('.bd-guide-hit')].find((x) => x.dataset.axis === axis && Number(x.dataset.v) === v); if (el) el.focus(); else canvas.focus(); }
  // from the keyboard: Enter or Space on a ruler adds a guide across the middle of what is shown (focused, to move with
  // the arrows); on a guide the arrows move it (Shift 50, Alt 1), Delete removes it, Escape returns to the canvas
  function addGuideAt(axis) {
    if (locked()) return;
    const r = canvas.getBoundingClientRect(), v = snap(axis === 'x' ? (r.width / 2 - view.x) / view.k : (r.height / 2 - view.y) / view.k);
    if (!guideFits(model.guides?.[axis], v)) { ctx.toast(tr('board.guides-hint'), { kind: 'error' }); return; }
    if (run([{ op: 'guides', [axis]: moveGuide(model.guides?.[axis], v, 0) }])) { say(tr('board.say-guide', { name: guideName(axis, v) })); focusGuide(axis, v); }
  }
  for (const [el, axis] of [[rulerX, 'y'], [rulerY, 'x']]) el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); ev.stopPropagation(); addGuideAt(axis); } });
  guidesG.addEventListener('keydown', (ev) => {
    const t = ev.target; if (!t.classList?.contains('bd-guide-hit') || locked()) return;
    const axis = t.dataset.axis, v = Number(t.dataset.v), arrow = (axis === 'x' ? { ArrowLeft: -1, ArrowRight: 1 } : { ArrowUp: -1, ArrowDown: 1 })[ev.key];
    if (arrow) {
      ev.preventDefault(); ev.stopPropagation();
      const nv = v + arrow * (ev.altKey ? 1 : ev.shiftKey ? 50 : GRID);
      if (run([{ op: 'guides', [axis]: moveGuide(model.guides?.[axis], v, nv - v) }])) { say(tr('board.say-guide', { name: guideName(axis, nv) })); focusGuide(axis, nv); }
    } else if (ev.key === 'Delete' || ev.key === 'Backspace') {
      ev.preventDefault(); ev.stopPropagation();
      if (run([{ op: 'guides', [axis]: moveGuide(model.guides?.[axis], v, null) }])) { say(tr('board.say-guide-removed')); canvas.focus(); }
    } else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); canvas.focus(); }
  });
  /** Arrange > Guides: the guides as the view line writes them, edited as text. The board and tab are captured before the dialog */
  async function editGuides() {
    if (locked()) { ctx.toast(tr('board.read-only-toast')); return; }
    const key = tabKey + '#' + pageIdx, was = guidesText(model.guides), at = () => tabKey + '#' + pageIdx;
    const typed = await ctx.prompt({ title: tr('board.guides'), label: tr('board.guides-label'), value: was, hint: tr('board.guides-hint'), action: tr('app.apply'), allowEmpty: true, validate: false });
    if (typed == null) return;
    if (key !== at() || guidesText(model.guides) !== was) { ctx.toast(tr('board.page-changed'), { kind: 'error' }); return; }
    const g = parseGuidesText(typed);
    if (!g) { ctx.toast(tr('board.guides-hint'), { kind: 'error' }); return; }
    run([{ op: 'guides', x: g.x, y: g.y }]);
  }
  function startGuide(ev, axis, from) {
    if (doc.readOnly || ev.button !== 0) return;
    ev.preventDefault(); ev.stopPropagation();
    guideDrag = drag = { type: 'guide', axis, from, v: from, tab: tabKey }; capture(ev);
    guidePress = from == null ? null : { axis, v: from, at: ev.timeStamp, tab: tabKey };
  }
  // the top ruler gives a horizontal guide (a y), the left one a vertical guide (an x)
  rulerX.addEventListener('pointerdown', (ev) => startGuide(ev, 'y', null));
  rulerY.addEventListener('pointerdown', (ev) => startGuide(ev, 'x', null));
  function endGuide(d, ev) {
    // another board was opened while the guide was dragged: nothing is written to it
    if (d.tab !== tabKey) { drawGuides(); return; }
    const r = canvas.getBoundingClientRect(), sx = ev.clientX - r.left, sy = ev.clientY - r.top;
    // dropped on a ruler, or off the canvas: the guide goes (a new one is not made)
    const away = sx < 0 || sy < 0 || sx > r.width || sy > r.height || (rulersOn && (d.axis === 'x' ? sx < RULER : sy < RULER));
    const now = (model.guides?.[d.axis] || []).filter((v) => v !== d.from);
    if (away || d.v == null) { if (d.from != null) run([{ op: 'guides', [d.axis]: now }]); else drawGuides(); return; }
    if (d.v === d.from) { drawGuides(); return; }
    if (!guideFits(now, d.v)) { ctx.toast(tr('board.guides-hint'), { kind: 'error' }); drawGuides(); return; } // a full side keeps what it has
    run([{ op: 'guides', [d.axis]: [...now, d.v] }]);
  }
  // the minimap: the whole board small in a corner, the part on screen framed; a click or drag there moves the view.
  // Shown while some of the board is off screen (and the person has not turned it off); the canvas keys stay the way
  // to move for keyboard and screen-reader users, so the map is hidden from assistive technology
  const MINIMAP_KEY = 'folio.board.minimap', MAP = { w: 180, h: 120 };
  let minimapOn = (() => { try { return localStorage.getItem(MINIMAP_KEY) !== 'off'; } catch { return true; } })(), mapGeo = null, mapDrag = null;
  const minimapEl = host.querySelector('.bd-minimap');
  function drawMinimap() {
    host.querySelector('[data-b="minimap"]').setAttribute('aria-pressed', String(minimapOn));
    const r = canvas.getBoundingClientRect();
    const boxes = [...vis.values()].filter((n) => n.x != null && !hiddenIds.has(n.id)).map((n) => ({ x: n.x, y: n.y, w: n.w, h: n.h, container: CONTAINERS.includes(n.shape) }))
      .concat((activeView == null ? model.drawings : []).map(drawingBox));
    // while dragging, the map keeps the scale it had when the drag began, so the board does not slide under the pointer
    const geo = mapDrag || minimapGeometry(boxes, view, { w: r.width, h: r.height }, MAP);
    // an svg element has no hidden property: the attribute itself is set
    const off = !minimapOn || !r.width || !boxes.length || (geo.fits && !mapDrag); minimapEl.toggleAttribute('hidden', off);
    if (off) return;
    mapGeo = geo;
    const frame = mapDrag ? minimapGeometry(boxes, view, { w: r.width, h: r.height }, MAP).frame : geo.frame;
    // the frame in the frozen map: the view's visible box at the drag's scale
    const f = mapDrag ? { x: (-view.x / view.k) * geo.s + geo.ox, y: (-view.y / view.k) * geo.s + geo.oy, w: (r.width / view.k) * geo.s, h: (r.height / view.k) * geo.s } : frame;
    const n = (v) => Math.round(v * 10) / 10;
    minimapEl.setAttribute('viewBox', `0 0 ${MAP.w} ${MAP.h}`);
    minimapEl.innerHTML = geo.rects.map((b) => `<rect class="${b.container ? 'bd-mm-group' : 'bd-mm-shape'}" x="${n(b.x)}" y="${n(b.y)}" width="${n(b.w)}" height="${n(b.h)}"/>`).join('') + `<rect class="bd-mm-frame" x="${n(f.x)}" y="${n(f.y)}" width="${n(f.w)}" height="${n(f.h)}"/>`;
  }
  function minimapTo(e) {
    const m = minimapEl.getBoundingClientRect(), r = canvas.getBoundingClientRect();
    if (!m.width || !mapGeo) return;
    view = viewAtMinimap(mapGeo, (e.clientX - m.left) * (MAP.w / m.width), (e.clientY - m.top) * (MAP.h / m.height), view, { w: r.width, h: r.height });
    applyView(); drawOverlay();
  }
  minimapEl.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; e.preventDefault(); e.stopPropagation(); mapDrag = mapGeo; try { minimapEl.setPointerCapture(e.pointerId); } catch { /* no such pointer (a synthetic event) */ } minimapTo(e); });
  minimapEl.addEventListener('pointermove', (e) => { if (mapDrag) { e.stopPropagation(); minimapTo(e); } });
  const endMapDrag = (e) => { if (!mapDrag) return; mapDrag = null; try { minimapEl.releasePointerCapture(e.pointerId); } catch { /* not captured */ } drawMinimap(); };
  minimapEl.addEventListener('pointerup', endMapDrag); minimapEl.addEventListener('pointercancel', endMapDrag);
  minimapEl.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
  function drawOverlay(hoverId) {
    let h = '';
    const nodesSel = [...sel].filter((s) => !s.startsWith('e:') && !s.startsWith('d:') && !hiddenIds.has(s)).map(vnode).filter(Boolean);
    if (nodesSel.length === 1) {
      const n = nodesSel[0], hs = 7 / view.k;
      h += `<rect class="bd-sel" x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" style="stroke-width:${1.5 / view.k}"/>`;
      if (!lk(n) && !n.collapsed) for (const [k, x, y] of handles(n)) h += `<rect class="bd-handle" data-h="${k}" x="${x - hs / 2}" y="${y - hs / 2}" width="${hs}" height="${hs}" style="stroke-width:${1 / view.k}"/>`;
    } else for (const n of nodesSel) h += `<rect class="bd-sel" x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" style="stroke-width:${1.5 / view.k}"/>`;
    for (const n of nodesSel.filter(lk)) h += `<g class="bd-lock" transform="translate(${n.x + n.w + 4 / view.k},${n.y - 14 / view.k}) scale(${1 / view.k})"><rect x="0" y="5" width="10" height="8" rx="1.5"/><path d="M2.5,5 V3.5 a2.5,2.5 0 0 1 5,0 V5"/></g>`;
    for (const s of sel) if (s.startsWith('d:')) { const d = model.drawings.find((x) => x.id === s.slice(2)); if (d) { const b = drawingBox(d); h += `<rect class="bd-sel" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" style="stroke-width:${1.5 / view.k}"/>`; } }
    // one selected connector: its ends (drag to reconnect), waypoints (drag; double-click removes) and a + on each segment (drag to add)
    const es = [...sel].filter((s) => s.startsWith('e:')).map((s) => edge(s.slice(2))).filter(Boolean);
    if (es.length === 1 && !nodesSel.length && bendable(es[0])) {
      const e = es[0], pts = edgeAnchors(vnode(e.from), vnode(e.to), e), r = 5 / view.k, sw = `stroke-width:${1.5 / view.k}`;
      const th = 24 / view.k; // a bend point is drawn small but can be hit (touch, pen) in a 24 px square; every hit square lies under every marker
      pts.slice(1, -1).forEach(([x, y], i) => { h += `<rect class="bd-wp-hit" data-i="${i}" x="${x - th / 2}" y="${y - th / 2}" width="${th}" height="${th}"/>`; });
      // the add handles come after the hit squares, so two close bends never cover the + between them
      for (let i = 0; i < pts.length - 1; i++) h += `<circle class="bd-wpadd" data-i="${i}" cx="${(pts[i][0] + pts[i + 1][0]) / 2}" cy="${(pts[i][1] + pts[i + 1][1]) / 2}" r="${r * 0.8}" style="${sw}"><title>${esc(tr('board.waypoint-add'))}</title></circle>`;
      pts.slice(1, -1).forEach(([x, y], i) => {
        h += `<rect class="bd-wp" data-i="${i}" x="${x - r}" y="${y - r}" width="${2 * r}" height="${2 * r}" style="${sw}" tabindex="0" role="button" aria-label="${esc(tr('board.waypoint-label', { i: i + 1, n: pts.length - 2, x: Math.round(x), y: Math.round(y) }))}"><title>${esc(tr('board.waypoint-move'))}</title></rect>`;
      });
      for (const [end, [x, y]] of [['from', pts[0]], ['to', pts.at(-1)]]) h += `<circle class="bd-end" data-end="${end}" cx="${x}" cy="${y}" r="${r * 1.2}" style="${sw}"><title>${esc(tr('board.connector-reconnect'))}</title></circle>`;
    }
    const portFor = hoverId ? node(hoverId) : nodesSel.length === 1 ? nodesSel[0] : null;
    if (portFor && !CONTAINERS.includes(portFor.shape) && !doc.readOnly) for (const [k, [x, y]] of Object.entries(ports(portFor))) h += `<circle class="bd-port" data-port="${k}" data-node="${esc(portFor.id)}" cx="${x}" cy="${y}" r="${5 / view.k}" style="stroke-width:${1.5 / view.k}"/>`;
    overBuilding = true; overG.innerHTML = h; overBuilding = false;
    if (wpFocus) {
      // focus follows the bend point through each redraw; when it is gone (undo, a removal) the nearest one, else the canvas, takes it
      const hs = es.length === 1 && es[0].key === wpFocus.key ? [...overG.querySelectorAll('.bd-wp')] : [];
      const el = hs[Math.min(wpFocus.i, hs.length - 1)];
      if (el) { wpFocus.i = Number(el.dataset.i); el.focus({ preventScroll: true }); } else { wpFocus = null; canvas.focus({ preventScroll: true }); }
    }
  }
  const handles = (n) => [['nw', n.x, n.y], ['n', n.x + n.w / 2, n.y], ['ne', n.x + n.w, n.y], ['e', n.x + n.w, n.y + n.h / 2], ['se', n.x + n.w, n.y + n.h], ['s', n.x + n.w / 2, n.y + n.h], ['sw', n.x, n.y + n.h], ['w', n.x, n.y + n.h / 2]];

  function fitTo(list, maxK = 1.5) {
    const r = canvas.getBoundingClientRect();
    if (!list.length || !r.width) { view = { x: 40, y: 40, k: 1 }; applyView(); return; }
    const minX = Math.min(...list.map((n) => n.x)) - 40, minY = Math.min(...list.map((n) => n.y)) - 40;
    const maxX = Math.max(...list.map((n) => n.x + n.w)) + 40, maxY = Math.max(...list.map((n) => n.y + n.h)) + 60;
    const k = Math.min(maxK, Math.max(0.15, Math.min(r.width / (maxX - minX), r.height / (maxY - minY))));
    view = { k, x: (r.width - (maxX - minX) * k) / 2 - minX * k, y: (r.height - (maxY - minY) * k) / 2 - minY * k };
    applyView(); drawOverlay();
  }
  const fit = () => fitTo(model.nodes.filter((n) => !viewHidden.has(n.id))); // not what a view or a hidden layer leaves out
  function zoomAt(k, cx, cy) {
    k = Math.max(0.1, Math.min(4, k));
    view.x = cx - (cx - view.x) * (k / view.k); view.y = cy - (cy - view.y) * (k / view.k); view.k = k;
    applyView(); drawOverlay();
  }
  const center = () => { const r = canvas.getBoundingClientRect(); return [r.width / 2, r.height / 2]; };
  const toModel = (ev) => { const r = svg.getBoundingClientRect(); return [(ev.clientX - r.left - view.x) / view.k, (ev.clientY - r.top - view.y) / view.k]; };
  /** in split view, the code view follows the selected shape or connector */
  function revealSelection() {
    if (sel.size !== 1) return;
    const s = [...sel][0];
    const el = s.startsWith('e:') ? edge(s.slice(2)) : node(s);
    const line = el?.src?.code?.[0] ?? el?.src?.view?.[0];
    if (line) ctx.revealLine?.(line);
  }

  /* ---------- library ---------- */
  function libTile(shape, name) {
    const [w, h] = defaultSize(shape);
    const n = { shape, w, h: h || 80, label: '', style: {}, body: shape === 'class' ? ['+ field', '--', '+ method()'] : shape === 'table' ? ['id uuid PK', 'name text'] : [], id: '' };
    fitAuto(n);
    const pad = 6;
    return `<button class="bd-tile" type="button" tabindex="-1" draggable="true" data-shape="${shape}" aria-label="${esc(name)}" data-tip="${esc(name)}">
      <svg viewBox="${-pad - 10} ${-pad} ${n.w + pad * 2 + 20} ${n.h + pad * 2}" width="44" height="34">${shapeSvg(n)}</svg></button>`;
  }
  function renderLib(q = '') {
    const ql = q.trim().toLowerCase();
    host.querySelector('.bd-lib-list').innerHTML = LIBRARY.map(([cat, list]) => {
      const items = list.filter((e) => !ql || libName(e).toLowerCase().includes(ql) || e[0].includes(ql) || cat.toLowerCase().includes(ql));
      return items.length ? `<details class="bd-cat" open><summary>${esc(cat)}</summary><div class="bd-tiles">${items.map((e) => libTile(e[0], libName(e))).join('')}</div></details>` : '';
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
    const [cx, cy] = at || (() => { const [x, y] = center(); return [(x - view.x) / view.k, (y - view.y) / view.k]; })();
    const name = LIBRARY.flatMap(([, l]) => l).find(([s]) => s === shape)?.[1] || shape;
    const n = {
      id: newId(shape),
      kind: shape,
      shape,
      label: ['initial', 'final', 'fork'].includes(shape) ? '' : name,
      parent: null,
      tags: [],
      data: {},
      x: snap(cx - w / 2),
      y: snap(cy - (h || 60) / 2),
      w,
      h,
      sized: false,
      auto: false,
      style: {},
      codeStyle: {},
      body: [],
      locked: false,
      src: { code: null, view: null },
    };
    if (shape === 'class') { n.label = 'ClassName'; n.body = ['+ attribute: Type', '--', '+ operation(): void']; }
    if (shape === 'interface') { n.label = 'InterfaceName'; n.body = ['+ operation(): void']; }
    if (shape === 'table') { n.label = 'entity'; n.body = ['id uuid PK', 'name text', 'created_at timestamp']; }
    if (['initial', 'final', 'fork'].includes(shape)) n.label = n.id;
    fitAuto(n);
    // dropped inside a container: it belongs to it
    const box = model.nodes.filter((c) => CONTAINERS.includes(c.shape) && cx >= c.x && cy >= c.y && cx <= c.x + c.w && cy <= c.y + c.h).at(-1);
    if (box && !CONTAINERS.includes(shape)) n.parent = box.id;
    model.nodes.push(n);
    sel = new Set([n.id]);
    if (commit() && !['initial', 'final', 'fork'].includes(shape)) setTimeout(() => editLabel(n.id), 0);
  }

  /* ---------- label editor ---------- */
  let labelEdit = null; // the label being typed on the canvas: { write() keeps it open, done(save) closes it }
  function editLabel(id) {
    if (doc.readOnly) return;
    const n = node(id) ?? null;
    const ed = id.startsWith?.('e:') ? edge(id.slice(2)) : null;
    if (!n && !ed) return;
    let box;
    if (n) { const lb = ['class', 'interface', 'table', 'note'].includes(n.shape) ? { x: 0, y: 0, w: n.w, h: Math.max(n.h, 80) } : labelBox(n); box = { x: n.x + lb.x, y: n.y + lb.y, w: Math.max(lb.w, 120), h: Math.max(lb.h, 36) }; }
    else { const { mid } = edgePath(vnode(ed.from), vnode(ed.to), { ...ed, style: styleOf(ed), seq: seqOf.get(ed.key) }, obstacles); box = { x: mid[0] - 70, y: mid[1] - 16, w: 140, h: 32 }; }
    Object.assign(editorEl.style, { left: `${box.x * view.k + view.x}px`, top: `${box.y * view.k + view.y}px`, width: `${box.w * view.k}px`, height: `${box.h * view.k}px`, fontSize: `${13 * view.k}px` });
    editorEl.value = n ? (n.body.length ? [n.label, ...n.body].join('\n') : n.label) : ed.label;
    editorEl.hidden = false; editorEl.focus(); editorEl.select();
    let written = editorEl.value;
    const nodeId = n?.id, edgeKey = ed?.key;
    /** the label typed so far goes into the board (when it changed); the element is looked up again, as a save re-reads the model */
    const write = () => {
      const v = editorEl.value; if (v === written) return; written = v;
      const n2 = nodeId ? node(nodeId) : null, e2 = edgeKey ? edge(edgeKey) : null;
      if (n2) {
        if (['class', 'interface', 'table'].includes(n2.shape) || (n2.shape === 'note' && v.includes('\n'))) { const [first, ...rest] = v.split('\n'); n2.label = first; n2.body = rest; fitAuto(n2); }
        else n2.label = v;
      } else if (e2) e2.label = v.replace(/\n/g, ' ');
      else return;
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
  let drag = null, spaceDown = false, penOn = false, ink = 'pen'; // ink: what the freehand tool does: pen, highlighter (wide, see-through) or eraser (takes whole strokes)
  const HIGHLIGHT = { stroke: '#9a9a9a', width: 14, opacity: 0.45 };
  // the pen gallery: three presets (a content colour token or '' for the ink, and a width) and the highlighter's look; a per-viewer choice kept in localStorage, never written to the file
  const INK_KEY = 'folio.board.ink';
  let lassoOn = false,
    areaOn = false,
    inkSet = (() => {
      const d = {
        presets: [
          { color: '', width: 2 },
          { color: 'blue', width: 4 },
          { color: 'red', width: 8 },
        ],
        active: 0,
        hl: { color: '', width: 14, opacity: 0.45 },
      };
      try {
        const j = JSON.parse(localStorage.getItem(INK_KEY) || 'null');
        if (j && Array.isArray(j.presets) && j.presets.length === 3) return { ...d, ...j };
      } catch {
        /* unset or unreadable */
      }
      return d;
    })();
  const saveInk = () => { try { localStorage.setItem(INK_KEY, JSON.stringify(inkSet)); } catch { /* storage unavailable */ } };
  /** a colour token's value as the hex a stroke keeps in the file (the file cannot hold a token) */
  const hexOf = new Map(); // a token's computed value (it follows the theme) → its hex
  const tokenHex = (c) => {
    const v = getComputedStyle(document.documentElement).getPropertyValue('--content-' + c).trim() || '#000000';
    if (!hexOf.has(v)) { const g = document.createElement('canvas').getContext('2d'); g.canvas.width = g.canvas.height = 1; g.fillStyle = v; g.fillRect(0, 0, 1, 1); hexOf.set(v, '#' + [...g.getImageData(0, 0, 1, 1).data].slice(0, 3).map((x) => x.toString(16).padStart(2, '0')).join('')); }
    return hexOf.get(v);
  };
  const inkTool = () => (ink === 'highlighter' ? inkSet.hl : inkSet.presets[inkSet.active]);
  /** the style the next stroke gets: nothing for the default pen (so the file stays plain), else its colour, width and opacity */
  function inkStyle() {
    const t = inkTool(), st = {};
    if (ink === 'highlighter') return { stroke: t.color ? tokenHex(t.color) : HIGHLIGHT.stroke, width: t.width, opacity: t.opacity };
    if (t.color) st.stroke = tokenHex(t.color);
    if (t.width !== 2) st.width = t.width;
    return st;
  }
  const selStrokes = () => [...sel].filter((x) => x.startsWith('d:')).map(drawingOf).filter((d) => d?.kind === 'pen' && !d.locked);
  const capture = (ev) => { try { svg.setPointerCapture(ev.pointerId); } catch { /* a synthetic or ended pointer */ } };
  // the eraser: a pen stroke the pointer passes close to (not a locked one) is marked, and goes with one erase when the pointer is released
  function eraseAt(mx, my) {
    if (activeView != null) return; // a named view draws no drawings, so it erases none
    if (drag.area) { // the area eraser: the trail is kept and shown, the strokes are cut when the pointer is released
      drag.trail.push([mx, my]);
      let tmp = overG.querySelector('.bd-tmp-pen');
      if (!tmp) { tmp = document.createElementNS(NS, 'path'); tmp.setAttribute('class', 'b-pen bd-tmp-pen'); tmp.setAttribute('style', `--b-stroke:var(--color-muted);--b-sw:${16 / view.k};opacity:0.3`); overG.appendChild(tmp); }
      tmp.setAttribute('d', 'M' + drag.trail.map((q) => q.join(',')).join(' L'));
      return;
    }
    const last = drag.last || [mx, my]; drag.last = [mx, my];
    const steps = Math.max(1, Math.ceil(Math.hypot(mx - last[0], my - last[1]) / (4 / view.k))); // the pointer's path between two samples, not only the samples
    for (const d of model.drawings) {
      if (d.kind !== 'pen' || d.locked || drag.ids.has(d.id)) continue;
      const reach = (Number(cleanStyle(d.style).width) || 2) / 2 + 6 / view.k, segs = []; // the width the renderer draws, not the raw one
      for (const sub of penPaths(d.src)) { const pts = sub.map(([x, y]) => [d.x + x, d.y + y]); if (pts.length < 2) continue; for (let i = 1; i < pts.length; i++) segs.push([pts[i - 1], pts[i]]); }
      const dist = (px, py, [[x1, y1], [x2, y2]]) => { const dx = x2 - x1, dy = y2 - y1, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l)) : 0; return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy)); };
      let near = false;
      for (let k = 0; k <= steps && !near; k++) { const px = last[0] + (mx - last[0]) * k / steps, py = last[1] + (my - last[1]) * k / steps; near = segs.some((sg) => dist(px, py, sg) <= reach); }
      if (near) { drag.ids.add(d.id); host.querySelector(`.b-drawing[data-d="${CSS.escape(d.id)}"]`)?.classList.add('b-erasing'); }
    }
  }
  // Esc or switching tools in the middle of a stroke or an erase drops that gesture
  function cancelInk() {
    if (drag && (drag.type === 'erase' || drag.type === 'pen' || drag.type === 'lasso')) {
      overG.querySelector('.bd-tmp-pen')?.remove();
      overG.querySelector('.bd-lasso')?.remove();
      host.querySelectorAll('.b-erasing').forEach((x) => x.classList.remove('b-erasing'));
      drag = null;
    }
  }
  function setPen(on, mode = 'pen') {
    const was = penOn; if (!on || mode !== ink) cancelInk(); penOn = on && !doc.readOnly; if (!penOn || mode !== 'eraser') { areaOn = false; host.querySelector('[data-b="eraser-area"]').setAttribute('aria-pressed', 'false'); } // the area mode belongs to the eraser in hand
    if (penOn) { ink = mode; lassoOn = false; host.querySelector('[data-b="lasso"]').setAttribute('aria-pressed', 'false'); }
    canvas.classList.toggle('is-pen', penOn || lassoOn);
    for (const m of ['pen', 'highlighter', 'eraser']) host.querySelector(`[data-b="${m}"]`).setAttribute('aria-pressed', String(penOn && ink === m));
    if (penOn || was) say(tr(penOn ? `board.${ink}-on` : `board.${ink}-off`));
    inkUi();
  }
  function setLasso(on) {
    if (on) setPen(false);
    cancelInk(); lassoOn = on && !doc.readOnly; canvas.classList.toggle('is-pen', lassoOn);
    host.querySelector('[data-b="lasso"]').setAttribute('aria-pressed', String(lassoOn));
    say(tr(lassoOn ? 'board.lasso-on' : 'board.lasso-off')); inkUi();
  }
  /** what the colour, width and opacity controls show and change: the selected strokes when no pen is on, else the pen in hand */
  function inkUi() {
    const strokes = penOn ? [] : selStrokes(), on = strokes.length > 0, t = inkTool();
    const cur = on ? { color: null, width: Number(cleanStyle(strokes[0].style).width) || 2, opacity: Number(cleanStyle(strokes[0].style).opacity) || 1, stroke: cleanStyle(strokes[0].style).stroke || '' } : { ...t, opacity: t.opacity ?? 1 };
    host.querySelectorAll('[data-preset]').forEach((b) => {
      const p = inkSet.presets[Number(b.dataset.preset)], dot = b.firstElementChild;
      dot.style.background = `var(${p.color ? '--content-' + p.color : '--color-ink'})`; dot.style.setProperty('--w', Math.min(14, Math.max(4, p.width)) + 'px');
      b.setAttribute('aria-pressed', String(penOn && ink === 'pen' && inkSet.active === Number(b.dataset.preset)));
    });
    host.querySelectorAll('[data-ink-color]').forEach((b) => b.setAttribute('aria-pressed', String(on ? (b.dataset.inkColor ? cur.stroke === tokenHex(b.dataset.inkColor) : cur.stroke === '') : cur.color === b.dataset.inkColor)));
    host.querySelector('[data-b="ink-width"]').value = String(cur.width);
    host.querySelector('[data-b="ink-opacity"]').value = String(Math.round(cur.opacity * 100));
    host.querySelector('[data-b="ink-opacity-box"]').hidden = !(on || ink === 'highlighter');
    for (const b of ['ink-smaller', 'ink-bigger']) host.querySelector(`[data-b="${b}"]`).disabled = !selStrokes().length;
  }
  /** a colour, width or opacity chosen: it goes to the selected strokes (one undo step) when no pen is on, else to the pen in hand */
  function setInk({ color, width, opacity }) {
    const strokes = penOn ? [] : selStrokes();
    if (strokes.length) {
      if (doc.readOnly) return ctx.toast(tr('board.read-only-toast'));
      const style = {}; if (color !== undefined) style.stroke = color ? tokenHex(color) : ''; if (width !== undefined) style.width = width; if (opacity !== undefined) style.opacity = opacity >= 1 ? '' : opacity;
      run(strokes.map((d) => ({ op: 'update_drawing', id: d.id, style })));
    } else {
      const t = inkTool(); if (color !== undefined) t.color = color; if (width !== undefined) t.width = width; if (opacity !== undefined && ink === 'highlighter') t.opacity = opacity;
      saveInk();
    }
    inkUi();
  }
  function scaleSelection(k) {
    const ds = selStrokes(); if (!ds.length) return ctx.toast(tr('board.ink-pick'));
    const bs = ds.map(drawingBox), cx = (Math.min(...bs.map((b) => b.x)) + Math.max(...bs.map((b) => b.x + b.w))) / 2, cy = (Math.min(...bs.map((b) => b.y)) + Math.max(...bs.map((b) => b.y + b.h))) / 2;
    run(ds.map((d) => ({ op: 'update_drawing', id: d.id, x: Math.round(cx + (d.x - cx) * k), y: Math.round(cy + (d.y - cy) * k), src: scaleSrc(d.src, k) })));
  }
  /** a picture file → saved next to the note (assets): its path and its size, at most 480 wide; null when it could not be saved */
  async function savePicture(file) {
    if (!ctx.saveAsset) return null;
    const note = ctx.getPath?.(), ws = ctx.workspace?.(); // the note this board belongs to, taken before the awaits: a tab switched meanwhile must not receive the file
    const bytes = new Uint8Array(await file.arrayBuffer());
    let w = 240, h = 160;
    try { const bm = await createImageBitmap(new Blob([bytes], { type: file.type || 'image/png' })); const k = Math.min(1, 480 / bm.width); w = Math.max(8, Math.round(bm.width * k)); h = Math.max(8, Math.round(bm.height * k)); bm.close?.(); } catch { /* no size known: the default box is used */ }
    try { const name = file.name.replace(/[^\w.-]+/g, '-'); return { src: await (ctx.saveAssetFor && note ? ctx.saveAssetFor(note, name, bytes, ws) : ctx.saveAsset(name, bytes)), w, h }; } catch (e) { ctx.toast(e.message, { kind: 'error' }); return null; }
  }
  const viewPoint = () => { const [cx, cy] = center(); return [(cx - view.x) / view.k, (cy - view.y) / view.k]; };
  /** a picture file → placed at a point */
  async function placeImage(file, at) {
    const p = await savePicture(file); if (!p) return;
    const [x, y] = at || viewPoint();
    if (run([{ op: 'draw', kind: 'image', x: Math.round(x - p.w / 2), y: Math.round(y - p.h / 2), w: p.w, h: p.h, src: p.src }])) { sel = new Set(['d:' + model.drawings.at(-1).id]); render(); }
  }
  /** an SVG file → saved next to the note and added as a custom shape (a shape that draws it, with a label and connectors) */
  async function placeCustomShape(file) {
    const p = await savePicture(file); if (!p) return;
    const [x, y] = viewPoint();
    if (run([{ op: 'add', kind: CUSTOM_SHAPE, label: file.name.replace(/\.svg$/i, ''), x: snap(x - p.w / 2), y: snap(y - p.h / 2), w: p.w, h: p.h, data: { svg: p.src } }])) { sel = new Set([model.nodes.at(-1).id]); render(); }
  }
  const lockedToast = (n) => ctx.toast(tr('board.locked-cannot-move', { id: n.id }));
  /** hovering a shape for a moment shows its data and notes (nothing when it has none); built with text nodes, never markup */
  const popEl = document.createElement('div'); popEl.className = 'bd-pop'; popEl.hidden = true; popEl.setAttribute('role', 'tooltip'); host.appendChild(popEl);
  let popTimer = 0;
  const hidePopover = () => { clearTimeout(popTimer); popEl.hidden = true; };
  function showPopover(id, x, y) {
    hidePopover();
    const n = id && node(id); if (!n || n.ghost || presenting != null) return;
    const data = Object.entries(n.data || {}).filter(([k]) => k !== 'svg'), notes = model.notes.filter((o) => o.on.includes(n.id));
    if (!data.length && !notes.length) return;
    popTimer = setTimeout(() => {
      popEl.textContent = '';
      const add = (cls, text) => { const d = document.createElement('div'); d.className = cls; d.textContent = text; popEl.appendChild(d); };
      add('bd-pop-h', labelPlain(n.label || n.id, n));
      for (const [k, v] of data) add('bd-pop-row', `${k}: ${fillPlaceholders(String(v), n)}`);
      for (const o of notes) add('bd-pop-note', `${o.kind ? o.kind + ': ' : ''}${o.text}`);
      popEl.hidden = false;
      const r = popEl.getBoundingClientRect();
      popEl.style.left = `${Math.max(4, Math.min(innerWidth - r.width - 4, x + 14))}px`; popEl.style.top = `${Math.max(4, Math.min(innerHeight - r.height - 4, y + 14))}px`;
    }, 450);
  }
  svg.addEventListener('pointerleave', () => { hidePopover(); svg.__hover = null; });
  svg.addEventListener('wheel', hidePopover, { passive: true });
  /** what a press lands on: a guide's hit band lies over the canvas, so a bend point (or its hit square) under it wins, else a bend snapped to a guide could never be grabbed */
  const pressTarget = (ev) => (ev.target.classList.contains('bd-guide-hit') ? document.elementsFromPoint(ev.clientX, ev.clientY).find((x) => x.classList.contains('bd-wp') || x.classList.contains('bd-wp-hit')) : null) || ev.target;
  svg.addEventListener('pointerdown', (ev) => {
    hidePopover();
    {
      const la = ev.target.closest?.('a.b-link[data-href]');
      if (la && /^(https?|mailto):/i.test(la.dataset.href) && (ev.ctrlKey || ev.metaKey || doc.readOnly || presenting != null)) {
        ev.preventDefault();
        window.folio?.openExternal?.(la.dataset.href);
        return;
      }
    } // opened on press: the redraw after a select would remove the link before a click
    const hit = pressTarget(ev);
    if (!hit.classList.contains('bd-guide-hit')) guidePress = null; // a press elsewhere disarms the guide double-click
    if (linking) stopLink();
    canvas.focus();
    if (!editorEl.hidden) return;
    const [mx, my] = toModel(ev);
    let t = hit;
    if (t.classList.contains('bd-wp-hit')) t = overG.querySelector(`.bd-wp[data-i="${t.dataset.i}"]`) || t;
    if (ev.button === 1 || spaceDown) {
      drag = { type: 'pan', sx: ev.clientX, sy: ev.clientY, vx: view.x, vy: view.y };
      capture(ev);
      return;
    }
    if (previewing || ((doc.readOnly || presenting != null) && !t.closest('.b-node, .b-edge, .b-elabels'))) {
      sel.clear();
      render();
      drag = { type: 'pan', sx: ev.clientX, sy: ev.clientY, vx: view.x, vy: view.y };
      capture(ev);
      return;
    }
    if (t.classList.contains('bd-guide-hit')) {
      startGuide(ev, t.dataset.axis, Number(t.dataset.v));
      return;
    }
    if (t.classList.contains('bd-handle')) {
      const n = node([...sel][0]);
      drag = { type: 'resize', h: t.dataset.h, n, o: { ...n }, mx, my };
      capture(ev);
      return;
    }
    if (t.classList.contains('b-elabel-mid') && !doc.readOnly && sel.size === 1) {
      // the label of the selected connector is dragged along its line
      const le = edge(t.closest('.b-edge[data-e], .b-elabels[data-e]')?.dataset.e);
      if (le && sel.has('e:' + le.key) && bendable(le)) {
        drag = { type: 'label', e: le, before: le.labelAt ?? null, moved: false, cx: ev.clientX, cy: ev.clientY };
        capture(ev);
        return;
      }
    }
    const selE = bendEdge;
    if (t.classList.contains('bd-wp') || t.classList.contains('bd-wpadd')) {
      const e = selE();
      if (!e) return;
      const before = e.via ? e.via.map((p) => [...p]) : null,
        i = Number(t.dataset.i);
      if (t.classList.contains('bd-wpadd')) e.via = [...(e.via || []).slice(0, i), [snap(mx), snap(my)], ...(e.via || []).slice(i)];
      drag = { type: 'wp', e, i, before, moved: false, mx, my };
      capture(ev);
      return;
    }
    if (t.classList.contains('bd-end')) {
      const e = selE();
      if (e) {
        drag = { type: 'reend', e, end: t.dataset.end, mx, my };
        capture(ev);
      }
      return;
    }
    if (t.classList.contains('bd-port')) {
      drag = { type: 'connect', from: t.dataset.node, port: t.dataset.port, mx, my };
      capture(ev);
      return;
    }
    if (lassoOn && !doc.readOnly && ev.button === 0 && activeView == null) {
      drag = { type: 'lasso', pts: [[mx, my]] };
      capture(ev);
      return;
    }
    if (penOn && !doc.readOnly && ev.button === 0) {
      drag =
        ink === 'eraser'
          ? { type: 'erase', ids: new Set(), mx, my, area: areaOn, trail: [[mx, my]] }
          : { type: 'pen', ink, style: inkStyle(), pts: [[mx, my]] };
      if (ink === 'eraser') eraseAt(mx, my);
      capture(ev);
      return;
    }
    // the selected connector's own line: dragging it makes a bend point where it was taken (a plain click only selects)
    const he = t.classList.contains('b-edge-hit') ? t.closest('.b-edge[data-e]') : null;
    if (he && ev.button === 0 && !ev.shiftKey && sel.size === 1 && sel.has('e:' + he.dataset.e)) {
      const e = edge(he.dataset.e);
      if (e && bendable(e)) {
        drag = {
          type: 'wp',
          e,
          i: waypointIndex(edgeAnchors(vnode(e.from), vnode(e.to), e), [mx, my]),
          before: e.via ? e.via.map((p) => [...p]) : null,
          moved: false,
          add: true,
          mx,
          my,
        };
        capture(ev);
        return;
      }
    }
    const dg = t.closest('.b-drawing');
    if (dg) {
      const id = 'd:' + dg.dataset.d,
        d = model.drawings.find((x) => x.id === dg.dataset.d);
      if (ev.shiftKey) sel.has(id) ? sel.delete(id) : sel.add(id);
      else if (!sel.has(id)) sel = new Set([id]);
      const group = [...sel]
        .filter((x) => x.startsWith('d:'))
        .map(drawingOf)
        .filter((g) => g && !g.locked)
        .map((g) => [g, g.x, g.y]); // the whole selection moves together
      drag = d && !d.locked && !doc.readOnly && group.length ? { type: 'dmove', d, group, mx, my, moved: false } : null;
      if (drag) capture(ev);
      render();
      return;
    }
    const g = t.closest('.b-node:not(.b-ghost)'),
      eg = t.closest('.b-edge[data-e], .b-elabels[data-e]');
    if (g) {
      const id = g.dataset.id;
      if (ev.shiftKey || ev.metaKey || ev.ctrlKey) {
        sel.has(id) ? sel.delete(id) : sel.add(id);
      } else if (!sel.has(id)) sel = new Set([id]);
      const moving = new Set([...sel].filter((s) => !s.startsWith('e:')));
      // a container carries what is in it: its children by `in`, and what lies inside its box
      for (const id2 of [...moving]) {
        const c = node(id2);
        if (c && CONTAINERS.includes(c.shape))
          for (const m of model.nodes)
            if (m !== c && (m.parent === c.id || (m.x >= c.x && m.y >= c.y && m.x + m.w <= c.x + c.w && m.y + m.h <= c.y + c.h))) moving.add(m.id);
      }
      const start = [...moving]
        .map((i) => node(i))
        .filter((n) => n && !lk(n))
        .map((n) => [n, n.x, n.y]);
      drag = { type: 'move', mx, my, start, moved: false, locked: [...moving].map(node).find((n) => n && lk(n)) };
      capture(ev);
      render();
      revealSelection();
      return;
    }
    if (eg) {
      const id = 'e:' + eg.dataset.e;
      if (ev.shiftKey) sel.add(id);
      else sel = new Set([id]);
      render();
      revealSelection();
      return;
    }
    sel.clear();
    render();
    drag = { type: 'marquee', mx, my, cx: ev.clientX, cy: ev.clientY };
    capture(ev);
  });
  svg.addEventListener('pointermove', (ev) => {
    const [mx, my] = toModel(ev);
    if (!drag) { const g = ev.target.closest('.b-node'); const id = g?.dataset.id || (ev.target.classList.contains('bd-port') ? ev.target.dataset.node : null); if (id !== svg.__hover) { svg.__hover = id; drawOverlay(id); showPopover(id, ev.clientX, ev.clientY); } return; }
    if (drag.type === 'pan') { view.x = drag.vx + ev.clientX - drag.sx; view.y = drag.vy + ev.clientY - drag.sy; applyView(); drawOverlay(); }
    if (drag.type === 'guide') { drag.v = snap(drag.axis === 'x' ? mx : my); drawGuides(); return; }
    if (drag.type === 'label') {
      const g = edgePath(vnode(drag.e.from), vnode(drag.e.to), { ...drag.e, labelAt: null, style: styleOf(drag.e) }, obstacles);
      if (g.line && (drag.moved || Math.hypot(ev.clientX - drag.cx, ev.clientY - drag.cy) > 4)) { drag.moved = true; drag.e.labelAt = nearestAlong(g.line, [mx, my]); render(); }
      return;
    }
    if (drag.type === 'move') {
      const rx = mx - drag.mx, ry = my - drag.my;
      let dx = snap(rx), dy = snap(ry);
      // an edge or the centre of what moves sits on a guide when it comes within a few pixels of one (measured where the
      // pointer puts it, before the grid, so a guide off the grid is reachable at any zoom); elsewhere the grid holds
      if (model.guides && drag.start.length) {
        const xs = drag.start.map(([n, x]) => [x + rx, x + rx + n.w]), ys = drag.start.map(([n, , y]) => [y + ry, y + ry + n.h]);
        const x0 = Math.min(...xs.map((p) => p[0])), y0 = Math.min(...ys.map((p) => p[0]));
        const s = snapToGuides({ x: x0, y: y0, w: Math.max(...xs.map((p) => p[1])) - x0, h: Math.max(...ys.map((p) => p[1])) - y0 }, model.guides, 6 / view.k);
        if (s.x != null) dx = rx + s.dx;
        if (s.y != null) dy = ry + s.dy;
      }
      if ((dx || dy) && !drag.moved) { drag.moved = true; if (drag.locked) lockedToast(drag.locked); }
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
    if (drag.type === 'pen') {
      drag.pts.push([mx, my]);
      let tmp = overG.querySelector('.bd-tmp-pen');
      if (!tmp) {
        tmp = document.createElementNS(NS, 'path');
        tmp.setAttribute('class', 'b-pen bd-tmp-pen');
        const st = drag.style;
        if (st.stroke || st.width || st.opacity)
          tmp.setAttribute(
            'style',
            [st.stroke && `--b-stroke:${st.stroke}`, st.width && `--b-sw:${st.width}`, st.opacity && `opacity:${st.opacity}`].filter(Boolean).join(';'),
          );
        overG.appendChild(tmp);
      }
      tmp.setAttribute('d', 'M' + drag.pts.map((p) => p.join(',')).join(' L'));
    }
    if (drag.type === 'lasso') {
      drag.pts.push([mx, my]);
      let tmp = overG.querySelector('.bd-lasso');
      if (!tmp) { tmp = document.createElementNS(NS, 'path'); tmp.setAttribute('class', 'bd-lasso'); overG.appendChild(tmp); }
      tmp.setAttribute('d', 'M' + drag.pts.map((q) => q.join(',')).join(' L') + 'Z'); tmp.style.strokeWidth = String(1.5 / view.k);
    }
    if (drag.type === 'erase') eraseAt(mx, my);
    if (drag.type === 'dmove') {
      const dx = snap(mx - drag.mx), dy = snap(my - drag.my);
      if (dx || dy) drag.moved = true;
      for (const [g, gx, gy] of drag.group) { g.x = gx + dx; g.y = gy + dy; } render();
    }
    if (drag.type === 'wp') {
      if (!drag.moved && Math.hypot(mx - drag.mx, my - drag.my) < 3 / view.k) return;
      if (!drag.moved && drag.add) drag.e.via = [...(drag.before || []).slice(0, drag.i), [0, 0], ...(drag.before || []).slice(drag.i)];
      drag.moved = true; const q = bendSpot(mx, my, ev.altKey); drag.e.via = drag.e.via.map((p, j) => (j === drag.i ? q : p)); render();
    }
    if (drag.type === 'reend') {
      const e = drag.e, other = node(drag.end === 'from' ? e.to : e.from), pts = edgeAnchors(node(e.from), node(e.to), e), [x1, y1] = drag.end === 'from' ? pts.at(-1) : pts[0];
      let tmp = overG.querySelector('.bd-tmp');
      if (!tmp) { tmp = document.createElementNS(NS, 'path'); tmp.setAttribute('class', 'bd-tmp'); overG.appendChild(tmp); }
      tmp.setAttribute('d', `M${x1},${y1} L${mx},${my}`);
      const target = model.nodes.find((n) => n !== other && !CONTAINERS.includes(n.shape) && mx >= n.x && mx <= n.x + n.w && my >= n.y && my <= n.y + n.h);
      overG.querySelectorAll('.bd-target').forEach((x) => x.remove());
      if (target) overG.insertAdjacentHTML('afterbegin', `<rect class="bd-target" x="${target.x - 4}" y="${target.y - 4}" width="${target.w + 8}" height="${target.h + 8}" rx="6" style="stroke-width:${2 / view.k}"/>`);
      drag.target = target;
    }
    if (drag.type === 'connect') {
      const a = node(drag.from), [x1, y1] = ports(a)[drag.port];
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
      sel = new Set(model.nodes.filter((n) => !hiddenIds.has(n.id) && n.x >= x0 && n.y >= y0 && n.x + n.w <= x1 && n.y + n.h <= y1).map((n) => n.id));
      drawOverlay();
    }
  });
  svg.addEventListener('pointerup', (ev) => {
    if (!drag) return;
    if (drag.type === 'erase') { const [ex, ey] = toModel(ev); eraseAt(ex, ey); } // the last move may not have been sampled: the release point counts too
    const d = drag; drag = null;
    marquee.hidden = true;
    if (d.type === 'move' && d.moved) { for (const [n, x, y] of d.start) if (n.x !== x || n.y !== y) pin(n); commit(); }
    if (d.type === 'resize' && d.moved) { if (d.n.x !== d.o.x || d.n.y !== d.o.y) pin(d.n); commit(); }
    if (d.type === 'marquee') render();
    if (d.type === 'guide') { guideDrag = null; endGuide(d, ev); }
    if (d.type === 'pen') {
      overG.querySelector('.bd-tmp-pen')?.remove();
      const p = d.pts.length > 1 && penCurveFromTrace(d.pts);
      if (p) run([{ op: 'draw', kind: 'pen', ...p, ...(Object.keys(d.style).length ? { style: d.style } : {}) }]);
    }
    if (d.type === 'lasso') {
      overG.querySelector('.bd-lasso')?.remove();
      const ids = lassoIds(model.drawings, d.pts);
      if (ids.length) { sel = new Set(ids.map((id) => 'd:' + id)); setLasso(false); render(); say(tr('board.lasso-n', { count: ids.length })); }
    }
    if (d.type === 'erase' && d.area) { // the area eraser cuts every stroke the trail crossed: what is left of each is written again, as one undo step
      overG.querySelector('.bd-tmp-pen')?.remove();
      const ops = [];
      if (activeView == null) for (const x of model.drawings) {
        if (x.kind !== 'pen' || x.locked) continue;
        const pieces = eraseArea(x, d.trail, 8 / view.k); if (!pieces) continue;
        ops.push({ op: 'erase', id: x.id }, ...pieces.map((q) => ({ op: 'draw', kind: 'pen', ...q, ...(Object.keys(x.style || {}).length ? { style: { ...x.style } } : {}) })));
      }
      if (ops.length) run(ops);
    } else if (d.type === 'erase') { host.querySelectorAll('.b-erasing').forEach((x) => x.classList.remove('b-erasing')); const ids = [...d.ids].filter((id) => model.drawings.some((x) => x.id === id && x.kind === 'pen' && !x.locked)); if (ids.length) run([{ op: 'erase', ids }]); }
    if (d.type === 'dmove' && d.moved) { const ops = d.group.filter(([g]) => model.drawings.includes(g)).map(([g, gx, gy]) => { const x = g.x, y = g.y; g.x = gx; g.y = gy; return { op: 'update_drawing', id: g.id, x, y }; }); run(ops); }
    if (d.type === 'label') { const t = d.e.labelAt; d.e.labelAt = d.before; if (d.moved) run([{ op: 'update_connector', id: d.e.key, labelAt: t }]); else render(); }
    if (d.type === 'wp') {
      // through the op layer, so the change is validated and undone like any other
      const via = d.e.via; d.e.via = d.before;
      if (d.moved) { if (run([{ op: 'update_connector', id: d.e.key, via }])) bendAt = [d.e.key, d.i]; } else render();
    }
    if (d.type === 'reend') {
      overG.querySelector('.bd-tmp')?.remove();
      if (d.target && d.target.id !== d.e[d.end]) {
        const [mx, my] = toModel(ev);
        const p = ev.altKey ? fractionPort(d.target, mx, my) : Object.entries(ports(d.target)).sort((u, v) => Math.hypot(u[1][0] - mx, u[1][1] - my) - Math.hypot(v[1][0] - mx, v[1][1] - my))[0][0]; // Alt: the point under the pointer, not the nearest side
        run([{ op: 'update_connector', id: d.e.key, ['new_' + d.end]: d.target.id, [d.end + 'Port']: p }]);
      } else drawOverlay();
    }
    if (d.type === 'connect') {
      overG.querySelector('.bd-tmp')?.remove();
      if (d.target) {
        const [mx, my] = toModel(ev);
        const tp = ev.altKey ? fractionPort(d.target, mx, my) : Object.entries(ports(d.target)).sort((p, q) => Math.hypot(p[1][0] - mx, p[1][1] - my) - Math.hypot(q[1][0] - mx, q[1][1] - my))[0][0];
        const r = applyOps(model, [{ op: 'connect', from: d.from, fromPort: d.port, to: d.target.id, toPort: tp }]);
        model = r.model;
        const ne = model.edges.at(-1);
        sel = new Set(['e:' + ne.key]);
        commit();
      } else drawOverlay();
    }
  });
  // a cancelled pointer (a system gesture, a lost touch) leaves everything as it was before the drag
  svg.addEventListener('pointercancel', () => {
    if (!drag) return;
    const d = drag; drag = null;
    if (d.type === 'wp') d.e.via = d.before;
    if (d.type === 'label') d.e.labelAt = d.before;
    if (d.type === 'guide') { guideDrag = null; drawGuides(); }
    if (d.type === 'dmove') for (const [g, gx, gy] of d.group) { g.x = gx; g.y = gy; }
    if (d.type === 'move') for (const [n, x, y] of d.start) { n.x = x; n.y = y; }
    if (d.type === 'resize') Object.assign(d.n, { x: d.o.x, y: d.o.y, w: d.o.w, h: d.o.h, sized: d.o.sized });
    overG.querySelectorAll('.bd-tmp, .bd-tmp-pen, .bd-target').forEach((x) => x.remove());
    marquee.hidden = true; render();
  });
  // a shape that moves keeps its new place; a container sized by the layout keeps its size
  function pin(n) { n.auto = false; if (CONTAINERS.includes(n.shape) && !n.sized) n.sized = true; }
  // a link in a label opens outside the app (only web and mail addresses are drawn as links)
  svg.addEventListener('click', (ev) => { const a = ev.target.closest?.('a.b-link[data-href]'); if (a) ev.preventDefault(); }); // the link opens on press (above), once
  svg.addEventListener('keydown', (ev) => { const a = ev.key === 'Enter' && ev.target.closest?.('a.b-link[data-href]'); if (a && /^(https?|mailto):/i.test(a.dataset.href)) { ev.preventDefault(); ev.stopPropagation(); window.folio?.openExternal?.(a.dataset.href); } }, true);
  svg.addEventListener('dblclick', (ev) => {
    if (doc.readOnly) return;
    const hit = pressTarget(ev), gp = hit.classList.contains('bd-guide-hit') ? { axis: hit.dataset.axis, v: Number(hit.dataset.v) }
      : guidePress && guidePress.tab === tabKey && ev.timeStamp - guidePress.at < 800 ? guidePress : null;
    guidePress = null;
    if (gp) { run([{ op: 'guides', [gp.axis]: (model.guides?.[gp.axis] || []).filter((x) => x !== gp.v) }]); return; }
    if (hit.classList.contains('bd-wp') || hit.classList.contains('bd-wp-hit')) { const e = bendEdge(); if (e?.via) { const i = Number(hit.dataset.i); run([{ op: 'update_connector', id: e.key, via: e.via.length > 1 ? e.via.filter((_, j) => j !== i) : null }]); } return; }
    const g = ev.target.closest('.b-node:not(.b-ghost)'), eg = ev.target.closest('.b-edge[data-e], .b-elabels[data-e]');
    if (g) editLabel(g.dataset.id);
    else if (eg) editLabel('e:' + eg.dataset.e);
    else { const [mx, my] = toModel(ev); addShape('rounded', [mx, my]); }
  });
  svg.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    const r = svg.getBoundingClientRect();
    if (ev.ctrlKey || ev.metaKey) zoomAt(view.k * Math.exp(-ev.deltaY * 0.01), ev.clientX - r.left, ev.clientY - r.top);
    else { view.x -= ev.deltaX; view.y -= ev.deltaY; applyView(); drawOverlay(); }
  }, { passive: false });
  svg.addEventListener('contextmenu', (ev) => {
    ev.preventDefault();
    if (doc.readOnly) return;
    const g = ev.target.closest('.b-node:not(.b-ghost)'), eg = ev.target.closest('.b-edge[data-e], .b-elabels[data-e]');
    if (g && !sel.has(g.dataset.id)) { sel = new Set([g.dataset.id]); render(); }
    if (eg) { sel = new Set(['e:' + eg.dataset.e]); render(); }
    const at = { x: ev.clientX, y: ev.clientY };
    if (!sel.size) { const [mx, my] = toModel(ev); return ctx.showMenu(null, [{ label: tr('board.paste'), run: () => paste([mx, my]) }, { label: tr('board.select-all'), run: selectAll }, '-', { label: tr('board.auto-layout'), run: () => layoutAll('LR') }], at); }
    const ns = selNodes(), anyLocked = ns.some((n) => n.locked);
    ctx.showMenu(null, [
      { label: tr('board.edit-label'), key: 'Enter', run: () => editLabel([...sel][0]) },
      { label: tr('board.duplicate'), key: 'Mod+D', run: duplicate }, { label: tr('board.copy'), key: 'Mod+C', run: copy }, '-',
      { label: tr('board.bring-to-front'), run: () => zorder(1) }, { label: tr('board.send-to-back'), run: () => zorder(-1) },
      ...(ns.length ? [{ label: anyLocked ? tr('board.unlock') : tr('board.lock'), key: 'Mod+Shift+L', run: toggleLock }, ns.some((n) => n.auto) ? { label: tr('board.pin'), run: () => pinSelection(true) } : { label: tr('board.unpin'), run: () => pinSelection(false) }] : []),
      ...(ns.length === 1 && CONTAINERS.includes(ns[0].shape) ? [{ label: tr('board.layout-contents'), run: layoutContainer }] : []), '-',
      ...(g ? [{ label: tr('board.copy-link-to-shape'), run: () => ctx.copyRef?.(g.dataset.id, 'link') }, { label: tr('board.copy-embed-reference'), run: () => ctx.copyRef?.(g.dataset.id, 'embed') }, '-'] : []),
      { label: tr('board.delete'), danger: true, key: 'Delete', run: remove },
    ], at);
  });

  // library drag and click
  host.querySelector('.bd-lib-list').addEventListener('click', (e) => { const t = e.target.closest('[data-shape]'); if (t && !doc.readOnly) addShape(t.dataset.shape); });
  host.querySelector('.bd-lib-list').addEventListener('dragstart', (e) => { const t = e.target.closest('[data-shape]'); if (t) e.dataTransfer.setData('text/x-folio-shape', t.dataset.shape); });
  canvas.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/x-folio-shape') || e.dataTransfer.types.includes('Files')) e.preventDefault(); });
  canvas.addEventListener('drop', async (e) => {
    if (doc.readOnly) return;
    const s = e.dataTransfer.getData('text/x-folio-shape');
    if (s) { e.preventDefault(); const [mx, my] = toModel(e); addShape(s, [mx, my]); return; }
    // a diagram file from another tool merges by id, as a paste does
    const dia = [...(e.dataTransfer.files || [])].find((x) => /\.(drawio|bpmn|vsdx|excalidraw|canvas|d2|dot|gv|mmd|csv|tsv|sql|tfstate)$/i.test(x.name));
    // the file is read after the drop: if another board is shown by then, it is not merged into that one
    const key = tabKey;
    if (dia && /\.vsdx$/i.test(dia.name)) { e.preventDefault(); const bytes = new Uint8Array(await dia.arrayBuffer()); if (tabKey === key) importDiagram('vsdx', bytes); return; }
    if (dia) {
      e.preventDefault();
      const t = await dia.text();
      if (tabKey !== key) return;
      const fmt = /\.(csv|tsv)$/i.test(dia.name) ? 'csv' : /\.sql$/i.test(dia.name) ? 'sql' : detectDiagram(t);
      if (isMermaidFlowchart(t)) importMermaid(t);
      else if (FORMAT_READERS[fmt]) importDiagram(fmt, t);
      else ctx.toast(tr('board.not-a-diagram', { name: dia.name }), { kind: 'error' });
      return;
    }
    const f = [...(e.dataTransfer.files || [])].find((x) => /\.(svg|png|jpe?g|gif|webp|avif)$/i.test(x.name));
    if (!f) return;
    e.preventDefault();
    // an image that carries a board merges that board; a .drawio.svg its draw.io diagram; any other picture is placed
    const svgText = /\.svg$/i.test(f.name) ? await f.text() : null;
    const src = svgText != null ? sourceFromSvg(svgText) : /\.png$/i.test(f.name) ? pngText(new Uint8Array(await f.arrayBuffer()), PNG_KEY) : null;
    if (tabKey !== key) return;
    if (src) return importBoardText(src);
    if (svgText != null && detectDiagram(svgText) === 'drawio') return importDiagram('drawio', svgText);
    placeImage(f, toModel(e));
  });
  host.querySelector('.bd-search input').addEventListener('input', (e) => renderLib(e.target.value));
  // a Mermaid flowchart pasted on the canvas becomes shapes and connectors (merged by id)
  canvas.addEventListener('paste', (e) => {
    if (e.target !== canvas || doc.readOnly) return;
    const t = e.clipboardData?.getData('text/plain') || '';
    if (isMermaidFlowchart(t)) { e.preventDefault(); importMermaid(t); return; }
    // D2, Graphviz DOT or JSON Canvas text: the same merge by id
    const fmt = detectDiagram(t);
    if (fmt && FORMAT_READERS[fmt]) { e.preventDefault(); importDiagram(fmt, t); }
  });

  /* ---------- keyboard ---------- */
  canvas.addEventListener('keydown', (e) => {
    if (e.target !== canvas) return;
    const m = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    if (linking) return linkKey(e);
    if (previewing) { if (e.key === 'Escape') { e.preventDefault(); cancelPreview(); return; } if (e.key === 'Enter' && !m) { e.preventDefault(); applyPreview(); return; } if (e.key !== 'Tab') return; }
    if (presenting != null && !m && presentKey(e)) return;
    if (presenting != null && e.key !== 'Tab') return; // a walkthrough only views: no key edits the board
    const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (e.key === 'Tab' && !m && !e.altKey) return walk(e);
    if (arrow && e.altKey && !e.shiftKey && !m) { e.preventDefault(); return selectToward(arrow); }
    if (arrow && e.altKey && e.shiftKey && !m) { e.preventDefault(); if (!doc.readOnly) resizeBy(arrow); return; }
    if (arrow && !sel.size && !m) { e.preventDefault(); view.x -= arrow[0] * 40; view.y -= arrow[1] * 40; applyView(); drawOverlay(); return; }
    if (k === 'c' && !m && !e.altKey && !doc.readOnly) { e.preventDefault(); return startLink(); }
    if (e.key === ' ') { spaceDown = true; canvas.classList.add('panning'); e.preventDefault(); return; }
    if (m && !e.shiftKey && k === 'f') { e.preventDefault(); openFind(); return; }
    if (m && k === '0') { e.preventDefault(); fit(); return; }
    if (!m && !e.altKey && e.key === '0') { const [x, y] = center(); zoomAt(1, x, y); return; }
    if (!m && !e.altKey && e.key === '1') { fit(); return; }
    if (!m && !e.altKey && e.key === '2') { if (selNodes().length) fitTo(selNodes(), 2); return; }
    if (e.key === '+' || e.key === '=') { const [x, y] = center(); zoomAt(view.k * 1.2, x, y); return; }
    if (e.key === '-') { const [x, y] = center(); zoomAt(view.k / 1.2, x, y); return; }
    if (e.key === 'Escape') { if (penOn) setPen(false); if (lassoOn) setLasso(false); sel.clear(); render(); return; }
    if (m && k === 'a') { e.preventDefault(); selectAll(); return; }
    if (m && k === 'c') { e.preventDefault(); copy(); return; }
    if (doc.readOnly) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel.size) { e.preventDefault(); remove(); }
    else if (m && k === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
    else if (m && k === 'y') { e.preventDefault(); doRedo(); }
    else if (m && e.shiftKey && k === 'l') { e.preventDefault(); toggleLock(); }
    else if (m && k === 'd') { e.preventDefault(); duplicate(); }
    else if (m && k === 'x') { e.preventDefault(); copy(); remove(); }
    else if (m && k === 'v') { /* the paste event handles text; a copied selection pastes here */ if (clipboard) { e.preventDefault(); paste(); } }
    else if (e.key === 'Enter' && sel.size === 1 && !String([...sel][0]).startsWith('d:')) { e.preventDefault(); editLabel([...sel][0]); }
    else if (k === 'b' && !m && !e.altKey && sel.size === 1 && selEdges().length === 1) { e.preventDefault(); if (e.shiftKey) focusBend(selEdges()[0]); else addBend(selEdges()[0]); }
    else if (e.key.startsWith('Arrow') && sel.size) {
      e.preventDefault();
      const st = e.shiftKey ? 50 : GRID, [dx, dy] = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }[e.key];
      // drawings move by an op; a lone connector moves its last bend point
      const ds = [...sel].filter((s) => s.startsWith('d:')).map(drawingOf).filter((d) => d && !d.locked);
      if (ds.length) { run(ds.map((d) => ({ op: 'update_drawing', id: d.id, dx, dy }))); describe(); return; }
      const es = selEdges();
      if (es.length === 1 && !selNodes().length && es[0].via?.length) {
        const via = es[0].via.map((p) => [...p]),
          j = bendAt?.[0] === es[0].key && bendAt[1] < via.length ? bendAt[1] : via.length - 1;
        via[j][0] += dx;
        via[j][1] += dy;
        run([{ op: 'update_connector', id: es[0].key, via }]);
        say(tr('board.say-bend', { x: via[j][0], y: via[j][1] }));
        return;
      }
      const ns = selNodes(); const locked = ns.find(lk); if (locked) lockedToast(locked);
      for (const n of ns) if (!lk(n)) { n.x += dx; n.y += dy; pin(n); }
      commit();
      if (ns.length === 1) { reveal(ns[0]); say(geoText(ns[0])); }
    }
  });
  // a bend point with focus: arrows move it (Shift 50, Alt 1), Delete removes it, Escape returns to the canvas
  overG.addEventListener('focusin', (ev) => { const t = ev.target; const e = bendEdge(); if (t.classList?.contains('bd-wp') && e) { wpFocus = { key: e.key, i: Number(t.dataset.i) }; bendAt = [e.key, wpFocus.i]; } });
  overG.addEventListener('focusout', () => { if (!overBuilding) wpFocus = null; });
  overG.addEventListener('keydown', (ev) => {
    const t = ev.target; if (!t.classList?.contains('bd-wp') || doc.readOnly) return;
    const e = bendEdge(); if (!e?.via) return;
    const i = Number(t.dataset.i), arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key];
    if (arrow) {
      ev.preventDefault(); ev.stopPropagation();
      const st = ev.altKey ? 1 : ev.shiftKey ? 50 : GRID, via = e.via.map((p) => [...p]);
      via[i] = [via[i][0] + arrow[0] * st, via[i][1] + arrow[1] * st];
      if (run([{ op: 'update_connector', id: e.key, via }])) say(tr('board.say-bend', { x: via[i][0], y: via[i][1] }));
    } else if (ev.key === 'Delete' || ev.key === 'Backspace') {
      ev.preventDefault(); ev.stopPropagation();
      const via = e.via.filter((_, j) => j !== i);
      wpFocus = via.length ? { key: e.key, i: Math.min(i, via.length - 1) } : null;
      if (run([{ op: 'update_connector', id: e.key, via: via.length ? via : null }])) { say(tr('board.say-bend-removed', { n: via.length })); if (!via.length) canvas.focus(); }
    } else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); wpFocus = null; canvas.focus(); }
  });
  /** keyboard order of what can be selected: shapes as they are read (top to bottom, then left to right), then lines */
  function order() {
    const ns = model.nodes.filter((n) => !hiddenIds.has(n.id)).sort((a, b) => (Math.round(a.y / 20) - Math.round(b.y / 20)) || (a.x - b.x)).map((n) => n.id);
    const drawnKeys = new Set(drawnEdges.map((e) => e.key)); // a connector inside a collapsed container is not drawn, so not in the order
    return [...ns, ...model.edges.filter((e) => drawnKeys.has(e.key)).map((e) => 'e:' + e.key), ...(activeView == null ? model.drawings : []).map((d) => 'd:' + d.id)]; // a view draws no drawings
  }
  /** Tab and Shift+Tab walk the board; past either end the selection clears and focus leaves the canvas (no trap) */
  function walk(e) {
    const all = order(); if (!all.length) return;
    const cur = sel.size ? all.indexOf([...sel].at(-1)) : -1;
    const next = e.shiftKey ? (cur < 0 ? -2 : cur - 1) : cur + 1;
    if (next < 0 || next >= all.length) { if (sel.size) { sel.clear(); render(); } return; }
    e.preventDefault();
    sel = new Set([all[next]]); render();
    const n = node(all[next]) || (all[next].startsWith('d:') ? drawingBox(drawingOf(all[next])) : null); if (n) reveal(n);
    describe();
  }
  /** Alt+arrow: select the nearest shape in that direction */
  function selectToward([dx, dy]) {
    const from = selNodes()[0];
    const [cx, cy] = from ? [from.x + from.w / 2, from.y + from.h / 2] : (() => { const [x, y] = center(); return [(x - view.x) / view.k, (y - view.y) / view.k]; })();
    const best = nearest(cx, cy, dx, dy, (n) => n !== from);
    if (!best) return say(tr('board.say-nothing-there'));
    sel = new Set([best.id]); render(); reveal(best); describe();
  }
  function nearest(cx, cy, dx, dy, ok) {
    let best = null, score = Infinity;
    for (const n of model.nodes) {
      if (hiddenIds.has(n.id) || !ok(n)) continue;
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
    const locked = ns.find(lk); if (locked) lockedToast(locked);
    for (const n of ns) if (!lk(n)) { n.w = Math.max(20, n.w + dx * GRID); n.h = Math.max(8, n.h + dy * GRID); n.sized = true; pin(n); }
    commit(); const one = selNodes(); if (one.length === 1) say(geoText(one[0]));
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
    if (!model.nodes.some((n) => n !== ns[0] && linkable(n))) return say(tr('board.say-link-nothing'));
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
  /** a connector from a to b, from the side of each that faces the other (what dragging from a dot does) */
  function connect(fromId, toId) {
    const a = node(fromId), b = node(toId); if (!a || !b || a === b) return;
    const side = (n, [x, y]) => Object.entries(ports(n)).sort((p, q) => Math.hypot(p[1][0] - x, p[1][1] - y) - Math.hypot(q[1][0] - x, q[1][1] - y))[0][0];
    const ca = [a.x + a.w / 2, a.y + a.h / 2], cb = [b.x + b.w / 2, b.y + b.h / 2];
    if (run([{ op: 'connect', from: a.id, fromPort: side(a, cb), to: b.id, toPort: side(b, ca) }])) say(tr('board.say-connected', { from: nameOf(a), to: nameOf(b) }));
  }
  canvas.addEventListener('keyup', (e) => { if (e.key === ' ') { spaceDown = false; canvas.classList.remove('panning'); } });

  /* ---------- find on board ---------- */
  function openFind() { findBox.hidden = false; findInput.focus(); findInput.select(); }
  function runFind(step = 0) {
    const q = findInput.value.trim().toLowerCase();
    found = q
      ? model.nodes
          .filter(
            (n) =>
              !viewHidden.has(n.id) &&
              [n.id, n.label, ...(n.body || []), ...(n.tags || []).map((t) => '#' + t), ...Object.values(n.data || {})].some((s) =>
                String(s).toLowerCase().includes(q),
              ),
          )
          .map((n) => shown(n.id))
          .filter((id, i, a) => a.indexOf(id) === i)
      : []; // a match inside a collapsed container finds the container
    foundAt = found.length ? (foundAt + step + found.length) % found.length : -1;
    findBox.querySelector('.bd-find-n').textContent = q ? (found.length ? `${foundAt + 1} / ${found.length}` : tr('board.find-no-match')) : '';
    if (foundAt >= 0) {
      const n = node(found[foundAt]);
      sel = new Set([n.id]);
      fitTo([n], Math.max(view.k, 1));
    }
    render();
  }
  findInput.addEventListener('input', () => { foundAt = -1; runFind(1); });
  findInput.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); runFind(e.shiftKey ? -1 : 1); }
    if (e.key === 'Escape') { findBox.hidden = true; found = []; render(); canvas.focus(); }
  });

  /* ---------- operations ---------- */
  // Undo puts back the exact bytes of a gesture. If the text moved on since (it cannot through the canvas, whose outside
  // changes are steps of their own), the inverse operations are applied to the board as it is now.
  function step(from, to) {
    const h = from.pop(); if (!h) return;
    const before = text, beforeModel = boardModel(doc);
    let next = revertHunk(text, h.hunk);
    if (next == null) {
      try { next = writeBoardDoc(doc, applyOps(model, [h.inv]).model); } catch { next = null; }
      if (next == null) { ctx.toast(tr('board.undo-unavailable')); return; }
    }
    load(next, { keepGhosts: false });
    pushHistory(to, before, next, beforeModel, boardModel(doc));
    render(); emit();
  }
  // typing still waiting is written first, as a step of its own: Undo takes it back, instead of the timer putting it
  // back on the restored board a moment later
  const doUndo = () => { flushPending({ keepEditing: true }); step(undo, redo); }, doRedo = () => { flushPending({ keepEditing: true }); step(redo, undo); };
  /** Check board (#580): count the problems, select the shapes of the first one that names some */
  function checkBoard() {
    let issues; try { issues = boardIssues(doc, model); } catch (e) { return ctx.toast(e.message, { kind: 'error' }); }
    if (!issues.length) return ctx.toast(tr('board.check-ok'));
    const known = new Set(model.nodes.map((n) => n.id)), pick = issues.find((i) => i.ids?.some((id) => known.has(id))), shown = pick || issues[0];
    if (pick) { sel = new Set(pick.ids.filter((id) => known.has(id))); render(); }
    ctx.toast(tr('board.check-found', { n: issues.length, first: shown.message }), { kind: 'error' });
  }
  function selectAll() { sel = new Set(model.nodes.filter((n) => !hiddenIds.has(n.id)).map((n) => n.id)); render(); }
  /** the shape as drawn: itself, or the collapsed container that hides it */
  function shown(id) { let v = id; while (hiddenIds.has(v) && node(v)?.parent) v = node(v).parent; return v; }
  function remove() {
    const ids = selNodes().map((n) => n.id), keys = selEdges().map((e) => e.key);
    const dids = [...sel].filter((s) => s.startsWith('d:')).map((s) => s.slice(2));
    const ops = [...keys.filter((k) => !ids.includes(edge(k).from) && !ids.includes(edge(k).to)).map((k) => ({ op: 'disconnect', id: edge(k).id || k })), ...(ids.length ? [{ op: 'remove', ids }] : []), ...(dids.length ? [{ op: 'erase', ids: dids }] : [])];
    if (!ops.length) return;
    if (run(ops)) { sel.clear(); render(); }
  }
  function toggleLock() { const ns = selNodes(); if (!ns.length) return; const lock = !ns.some((n) => n.locked); run([{ op: 'lock', ids: ns.map((n) => n.id), locked: lock }]); }
  function copy() {
    const ids = new Set(selNodes().map((n) => n.id));
    if (!ids.size) { if (sel.size) clipboard = null; return false; } // only edges selected: nothing to copy, and neither Duplicate nor a later paste may bring back an older clipboard
    clipboard = { nodes: model.nodes.filter((n) => ids.has(n.id)).map((n) => structuredClone(n)), edges: model.edges.filter((e) => ids.has(e.from) && ids.has(e.to)).map((e) => structuredClone(e)) };
  }
  function paste(at) {
    if (!clipboard || doc.readOnly) return;
    const map = {};
    const minX = Math.min(...clipboard.nodes.map((n) => n.x)), minY = Math.min(...clipboard.nodes.map((n) => n.y));
    const add = clipboard.nodes.map((n) => {
      const c = structuredClone(n);
      c.src = { code: null, view: null };
      c.codeStyle = {};
      c.codePos = null;
      c.codeSize = null;
      c.locked = false;
      map[n.id] = c.id = newId(n.shape);
      c.x = at ? snap(at[0] + n.x - minX) : n.x + 20;
      c.y = at ? snap(at[1] + n.y - minY) : n.y + 20;
      c.auto = false;
      model.nodes.push(c);
      return c;
    });
    for (const c of add) if (c.parent && map[c.parent]) c.parent = map[c.parent];
    let i = 0;
    for (const e of clipboard.edges) model.edges.push({ ...structuredClone(e), key: `#paste${Date.now()}-${i++}`, id: null, codeStyle: {}, src: { code: null, view: null }, from: map[e.from], to: map[e.to] });
    clipboard = { nodes: add.map((n) => structuredClone(n)), edges: clipboard.edges.map((e) => ({ ...e, from: map[e.from], to: map[e.to] })) };
    sel = new Set(add.map((n) => n.id)); commit();
  }
  function duplicate() { if (copy() !== false) paste(); }
  function zorder(dir) { const ids = selNodes().map((n) => n.id); if (ids.length) run([{ op: dir > 0 ? 'front' : 'back', ids }]); }
  function align(how) {
    const ns = selNodes().filter((n) => !lk(n)); if (ns.length < 2) return;
    const x0 = Math.min(...ns.map((n) => n.x)), x1 = Math.max(...ns.map((n) => n.x + n.w)), y0 = Math.min(...ns.map((n) => n.y)), y1 = Math.max(...ns.map((n) => n.y + n.h));
    const before = new Map(ns.map((n) => [n.id, [n.x, n.y]]));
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
    for (const n of ns) { const [x, y] = before.get(n.id); if (n.x !== x || n.y !== y) pin(n); }
    commit();
  }
  function layoutAll(dir, engine) { if (run([{ op: 'layout', dir, ...(engine ? { engine } : {}) }])) fit(); }
  // A layout is first shown, then applied or cancelled: the ops run on a copy and the canvas draws that; Apply runs the
  // same ops for real (one undo step), Cancel puts the board back. Any other change cancels it first.
  function previewOps(ops) {
    let next; try { next = applyOps(model, ops).model; } catch (e) { ctx.toast(e.message.replace(/^op \d+ \([\w_]+\): /, ''), { kind: 'error' }); return; }
    const was = new Map(model.nodes.map((n) => [n.id, n]));
    const moved = next.nodes.filter((n) => { const b = was.get(n.id); return b && (n.x !== b.x || n.y !== b.y || n.w !== b.w || n.h !== b.h); }).length;
    previewing = { before: model, ops }; model = next;
    const bar = host.querySelector('.bd-preview'); bar.hidden = false; bar.querySelector('.bd-pv-n').textContent = tr('board.preview-n', { count: moved, n: moved });
    render(); fit(); bar.querySelector('[data-pv="apply"]').focus();
  }
  function applyPreview() { const p = previewing; if (!p) return; previewing = null; host.querySelector('.bd-preview').hidden = true; model = p.before; if (run(p.ops)) fit(); else render(); canvas.focus(); }
  function cancelPreview() { const p = previewing; if (!p) return; previewing = null; host.querySelector('.bd-preview').hidden = true; model = p.before; render(); fit(); canvas.focus(); }
  // an edit never meets the preview model: a press on a shape, line, button or field, a double-click or typing outside the bar drops the preview first
  const EDITY = '.b-node, .b-edge, button, input, select, textarea, [contenteditable]';
  for (const t of ['pointerdown', 'dblclick', 'input', 'change']) host.addEventListener(t, (ev) => { if (previewing && !ev.target.closest?.('.bd-preview') && ev.target.closest?.(EDITY)) { cancelPreview(); ctx.toast(tr('board.preview-dropped')); } }, true);
  host.querySelector('.bd-preview').onkeydown = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); cancelPreview(); } };
  host.querySelector('.bd-preview').onclick = (ev) => { const b = ev.target.closest('[data-pv]')?.dataset.pv; if (b === 'apply') applyPreview(); else if (b === 'cancel') cancelPreview(); };
  // ELK is loaded on first use. One guard when it is ready: the same document is active and its text (code-pane typing
  // and outside edits included) is what it was when the layout was asked for; otherwise the layout is skipped with a
  // notice. A gesture under way finishes first, and a label or field being edited is committed before the check.
  let layoutReq = 0;
  function layoutPreview(dir, engine, extra = {}) {
    if (presenting != null) return; // the preview bar and the walkthrough bar share the bottom edge
    layoutReq++; if (previewing) cancelPreview();
    const op = { op: 'layout', dir, ...(engine ? { engine } : {}), ...extra };
    if (engine !== 'elk') { previewOps([op]); return; }
    const key = ctx.docKey?.(), page = pageIdx, docText = () => ctx.docText?.() ?? text, before = docText();
    const mine = ++layoutReq;
    const go = () => {
      if (mine !== layoutReq || previewing || presenting != null) return; // a newer layout, or a walkthrough, came while ELK loaded; a newer layout was asked for while ELK loaded
      if (drag) { setTimeout(go, 100); return; }
      if (ctx.docKey?.() === key) flushPending();
      if (ctx.docKey?.() !== key || pageIdx !== page || docText() !== before) { ctx.toast(tr('board.layout-stale')); return; }
      previewOps([op]);
    };
    loadEngine('elk').then(go, (e) => ctx.toast(e.message, { kind: 'error' }));
  }
  /** the engine a "place only new shapes" or container layout uses: the one the board was laid out with, else dagre */
  const lastEngine = () => (ENGINES_NAMES.includes(model.layout?.engine) ? model.layout.engine : 'dagre');
  const ENGINES_NAMES = ['dagre', 'elk', 'tree', 'org', 'radial', 'mindmap', 'circle', 'grid'];
  function pinSelection(on) { const ids = selNodes().map((n) => n.id); if (ids.length) run([{ op: on ? 'pin' : 'unpin', ids }]); }
  function layoutContainer() { const c = selNodes()[0]; if (c && CONTAINERS.includes(c.shape)) layoutPreview(model.settings?.direction || 'LR', lastEngine(), { container: c.id, scope: 'container' }); }
  function separate() {
    const next = separateLayout(text);
    if (next === text) return;
    const before = text, beforeModel = boardModel(doc);
    load(next, { keepGhosts: false });
    pushHistory(undo, before, next, beforeModel, boardModel(doc)); redo.length = 0;
    render(); emit();
    ctx.toast(tr('board.separated'));
  }
  function importMermaid(source) {
    const parsed = parseMermaid(source);
    const ops = mergeOpsFromMermaid(model, parsed);
    if (ops.length && !run(ops)) return;
    ctx.toast(parsed.report.length ? tr('board.mermaid-imported-report', { n: parsed.nodes.length, skipped: parsed.report.length, lines: parsed.report.slice(0, 3).map((r) => `${r.text}: ${r.reason}`).join('; ') }) : tr('board.mermaid-imported', { n: parsed.nodes.length }));
  }
  async function importDiagram(fmt, source) {
    const [read, raw] = FORMAT_READERS[fmt], name = fmt === 'outline' ? tr('board.outline') : raw; // a format name that is a word is translated
    // draw.io pages may be compressed, so its reader is async; the others answer at once
    const key = tabKey;
    let parsed; try { parsed = await read(source); } catch (e) { return ctx.toast(e.message, { kind: 'error' }); }
    // the board shown changed while a draw.io file was being read: it is not merged into the other board
    if (tabKey !== key) return;
    const empty = !model.nodes.length;
    const ops = mergeOpsFromMermaid(model, parsed);
    if (ops.length && !run(ops)) return;
    if (empty) fit();
    ctx.toast(parsed.report.length ? tr('board.imported-from-report', { n: parsed.nodes.length, format: name, lines: parsed.report.slice(0, 3).map((r) => `${r.text}: ${r.reason}`).join('; ') }) : tr('board.imported-from', { n: parsed.nodes.length, format: name }));
  }
  function importBoardText(src) {
    const parsed = importFromBoard(boardModel(parseBoardDoc(src)));
    // always merged by id into this file, never replacing it: its prose, comments and kept lines stay
    const empty = !model.nodes.length;
    if (run(mergeOpsFromMermaid(model, parsed)) && empty) fit();
  }

  host.querySelector('[data-b="undo"]').onclick = doUndo;
  host.querySelector('[data-b="redo"]').onclick = doRedo;
  host.querySelector('[data-b="fit"]').onclick = fit;
  host.querySelector('[data-b="legend"]').onclick = () => { legendOn = !legendOn; try { localStorage.setItem(LEGEND_KEY, legendOn ? 'on' : 'off'); } catch { /* storage unavailable: the choice lasts this session */ } drawLegend(); };
  host.querySelector('[data-b="sketch"]').onclick = () => { sketchOn = !sketchOn; try { localStorage.setItem(SKETCH_KEY, sketchOn ? 'on' : 'off'); } catch { /* storage unavailable: the choice lasts this session */ } drawSketch(); };
  host.querySelector('[data-b="ranking"]').onclick = () => { rankingOn = !rankingOn; try { localStorage.setItem(RANKING_KEY, rankingOn ? 'on' : 'off'); } catch { /* storage unavailable: the choice lasts this session */ } render(); };
  host.querySelector('[data-b="rulers"]').onclick = () => { rulersOn = !rulersOn; try { localStorage.setItem(RULERS_KEY, rulersOn ? 'on' : 'off'); } catch { /* storage unavailable: the choice lasts this session */ } drawRulers(); };
  // #540: below 1000 px the shape library and the Format panel float over the canvas; they start closed and each opens and closes with its own button (and Esc)
  for (const [b, cls, panel] of [['panel-lib', 'bd-show-lib', '.bd-lib'], ['panel-format', 'bd-show-insp', '.bd-inspector']]) {
    const btn = host.querySelector(`[data-b="${b}"]`), el = host.querySelector(panel);
    const set = (on) => { host.classList.toggle(cls, on); btn.setAttribute('aria-pressed', String(on)); };
    btn.onclick = () => { set(!host.classList.contains(cls)); if (host.classList.contains(cls)) el.querySelector('input, button, [tabindex]')?.focus(); };
    el.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.isComposing && host.classList.contains(cls) && window.matchMedia('(max-width: 1000px)').matches) { e.preventDefault(); e.stopPropagation(); set(false); (btn.offsetParent ? btn : host.querySelector('.bd-canvas'))?.focus(); } });
  }
  host.querySelector('.bd-canvas').addEventListener('keydown', (e) => { // Esc on the canvas (nothing selected) also puts the floating panels away
    if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented || e.target !== e.currentTarget || host.querySelector('.b-node.selected') || !window.matchMedia('(max-width: 1000px)').matches) return;
    for (const [b, cls] of [['panel-lib', 'bd-show-lib'], ['panel-format', 'bd-show-insp']]) if (host.classList.contains(cls)) { e.stopPropagation(); host.classList.remove(cls); host.querySelector(`[data-b="${b}"]`).setAttribute('aria-pressed', 'false'); }
  });
  host.querySelector('[data-b="minimap"]').onclick = () => { minimapOn = !minimapOn; try { localStorage.setItem(MINIMAP_KEY, minimapOn ? 'on' : 'off'); } catch { /* storage unavailable: the choice lasts this session */ } drawMinimap(); };
  host.querySelector('[data-b="zoom-in"]').onclick = () => { const [x, y] = center(); zoomAt(view.k * 1.2, x, y); };
  host.querySelector('[data-b="zoom-out"]').onclick = () => { const [x, y] = center(); zoomAt(view.k / 1.2, x, y); };
  host.querySelector('[data-b="layout"]').onclick = (e) =>
    ctx.showMenu(e.currentTarget, [
      { label: tr('board.left-to-right'), run: () => layoutPreview('LR') },
      { label: tr('board.top-to-bottom'), run: () => layoutPreview('TB') },
      { label: tr('board.right-to-left'), run: () => layoutPreview('RL') },
      { label: tr('board.bottom-to-top'), run: () => layoutPreview('BT') },
      { label: tr('board.layout-elk'), run: () => layoutPreview(model.settings?.direction || 'LR', 'elk') },
      { label: tr('board.layout-tree'), run: () => layoutPreview('TB', 'tree') },
      { label: tr('board.layout-org'), run: () => layoutPreview('TB', 'org') },
      { label: tr('board.layout-radial'), run: () => layoutPreview('LR', 'radial') },
      { label: tr('board.layout-mindmap'), run: () => layoutPreview('LR', 'mindmap') },
      { label: tr('board.layout-circle'), run: () => layoutPreview('LR', 'circle') },
      { label: tr('board.layout-grid'), run: () => layoutPreview('LR', 'grid') },
      '-',
      { label: tr('board.layout-new-only'), run: () => layoutPreview(model.settings?.direction || 'LR', lastEngine(), { scope: 'auto' }) },
      { label: tr('board.layout-route'), run: () => layoutPreview('LR', 'route') },
    ]);
  for (const m of ['pen', 'highlighter', 'eraser']) { const b = host.querySelector(`[data-b="${m}"]`); b.onclick = () => setPen(!(penOn && ink === m), m); b.addEventListener('keydown', (e) => { if (e.key === 'Escape' && penOn) { e.preventDefault(); setPen(false); } }); }
  host.querySelector('[data-b="autoshape"]').onclick = () => { // ink to shape: the selected strokes become the shape or the arrow they look like, as one undo step
    if (doc.readOnly) return ctx.toast(tr('board.read-only-toast'));
    const ops = [];
    for (const d of selStrokes()) {
      const pts = drawingPoints(d); if (!pts) continue;
      const f = fitShape(pts) ? null : fitArrow(pts);
      if (!f) { if (fitShape(pts)) ops.push({ op: 'autoshape', id: d.id }); continue; }
      ops.push({ op: 'erase', id: d.id }, { op: 'draw', kind: 'pen', ...arrowPath(f), ...(Object.keys(d.style || {}).length ? { style: { ...d.style } } : {}) });
    }
    if (!ops.length) return ctx.toast(tr('board.autoshape-pick'));
    const hadN = new Set(model.nodes.map((n) => n.id)), hadD = new Map(model.drawings.map((x) => [x.id, x.src])); // an arrow keeps its id when it is redrawn, so a changed path counts as new
    if (run(ops)) { sel = new Set([...model.nodes.filter((n) => !hadN.has(n.id)).map((n) => n.id), ...model.drawings.filter((x) => hadD.get(x.id) !== x.src).map((x) => 'd:' + x.id)]); render(); }
  };
  host.querySelectorAll('[data-preset]').forEach((b) => { b.onclick = () => { inkSet.active = Number(b.dataset.preset); saveInk(); setPen(true, 'pen'); }; b.addEventListener('keydown', (e) => { if (e.key === 'Escape' && penOn) { e.preventDefault(); setPen(false); } }); });
  host.querySelectorAll('[data-ink-color]').forEach((b) => { b.onclick = () => setInk({ color: b.dataset.inkColor }); });
  host.querySelector('[data-b="ink-width"]').onchange = (e) => setInk({ width: Number(e.target.value) });
  host.querySelector('[data-b="ink-opacity"]').onchange = (e) => setInk({ opacity: Number(e.target.value) / 100 });
  host.querySelector('[data-b="lasso"]').onclick = () => setLasso(!lassoOn);
  host.querySelector('[data-b="eraser-area"]').onclick = (e) => { areaOn = !areaOn; e.currentTarget.setAttribute('aria-pressed', String(areaOn)); if (areaOn) setPen(true, 'eraser'); }; // choosing the area eraser takes the eraser in hand
  host.querySelector('[data-b="ink-bigger"]').onclick = () => scaleSelection(1.25);
  host.querySelector('[data-b="ink-smaller"]').onclick = () => scaleSelection(0.8);
  inkReady = true; inkUi();
  host.querySelector('[data-b="image"]').onclick = () => {
    if (doc.readOnly) return;
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/png,image/jpeg,image/gif,image/webp,image/svg+xml,image/avif';
    inp.onchange = () => { if (inp.files[0]) placeImage(inp.files[0]); };
    inp.click();
  };
  host.querySelector('[data-b="custom-shape"]').onclick = () => {
    if (doc.readOnly) return;
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/svg+xml,.svg';
    inp.onchange = () => { if (inp.files[0]) placeCustomShape(inp.files[0]); };
    inp.click();
  };
  host.querySelector('[data-b="arrange"]').onclick = (e) => ctx.showMenu(e.currentTarget, [
    ...(boardViews(doc.settings).length ? [{ head: tr('board.views') }, { label: (activeView == null ? '✓ ' : '') + tr('board.view-all'), run: () => showView(null) },
      ...boardViews(doc.settings).map((v) => ({ label: (activeView === v.name ? '✓ ' : '') + v.name, run: () => showView(v.name) })), '-'] : []),
    ...(layerNames(model).length ? [{ head: tr('board.layers') }, ...layerNames(model).flatMap((l) => { const st = model.layers?.[l] || {}; return [
      { label: tr(st.hidden ? 'board.layer-show' : 'board.layer-hide', { name: l }), run: () => run([{ op: 'layer', name: l, hidden: !st.hidden }]) },
      { label: tr(st.locked ? 'board.layer-unlock' : 'board.layer-lock', { name: l }), run: () => run([{ op: 'layer', name: l, locked: !st.locked }]) }]; }), '-'] : []),
    { label: tr('board.guides'), run: editGuides },
    { label: tr('board.add-page'), run: newPage },
    ...(pageIdx > 0 && !locked() ? [{ label: tr('board.rename-page'), run: () => changePage('rename') }, { label: tr('board.delete-page'), run: () => changePage('delete') }] : []), '-',
    { head: tr('board.align-two-or-more-shapes') }, { label: tr('board.align-left'), run: () => align('left') }, { label: tr('board.align-center'), run: () => align('center') }, { label: tr('board.align-right'), run: () => align('right') },
    { label: tr('board.align-top'), run: () => align('top') }, { label: tr('board.align-middle'), run: () => align('middle') }, { label: tr('board.align-bottom'), run: () => align('bottom') }, '-',
    { label: tr('board.distribute-horizontally'), run: () => align('hdist') }, { label: tr('board.distribute-vertically'), run: () => align('vdist') }, '-',
    { label: tr('board.bring-to-front'), run: () => zorder(1) }, { label: tr('board.send-to-back'), run: () => zorder(-1) }, '-',
    { label: tr('board.lock-unlock'), key: 'Mod+Shift+L', run: toggleLock },
    ...(doc.mode === 'inline' ? [{ label: tr('board.separate-layout'), run: separate }] : []),
  ]);
  host.querySelector('[data-b="export"]').onclick = (e) =>
    ctx.showMenu(e.currentTarget, [
      { label: tr('board.png-image'), run: () => exportImage('png') },
      { label: tr('board.svg-image'), run: () => exportImage('svg') },
      '-',
      { label: tr('board.export-pptx'), run: exportPptx },
      { label: tr('board.copy-png'), run: copyPng },
      { label: tr('board.copy-mermaid'), run: copyMermaid },
      { label: tr('board.copy-as', { format: 'D2' }), run: () => copyAs(boardToD2, 'D2') },
      {
        label: tr('board.copy-as', { format: 'Structurizr DSL' }),
        run: () => copyAs((m) => boardToStructurizr(m, { title: doc.title, views: doc.settings.views }), 'Structurizr DSL'),
      },
      { label: tr('board.copy-as', { format: 'Graphviz DOT' }), run: () => copyAs(boardToDot, 'Graphviz DOT') },
      '-',
      { label: tr('board.export-canvas'), run: () => exportFile('canvas', boardToCanvas, 'JSON Canvas') },
      { label: tr('board.export-file', { format: 'draw.io (.drawio)' }), run: () => exportFile('drawio', boardToDrawio, 'draw.io') },
      {
        label: tr('board.export-file', { format: 'draw.io SVG (.drawio.svg)' }),
        run: () =>
          exportFile(
            'drawio.svg',
            async (m) => {
              const r = boardToDrawio(m);
              return { text: drawioSvg(await exportSvg('light'), r.text), warnings: r.warnings };
            },
            'draw.io SVG',
          ),
      },
      { label: tr('board.export-file', { format: 'BPMN 2.0 (.bpmn)' }), run: () => exportFile('bpmn', boardToBpmn, 'BPMN') },
      {
        label: tr('board.export-file', { format: 'Visio (.vsdx)' }),
        run: () => {
          const shown = shownModel();
          if (!shown.nodes.length) return ctx.toast(tr('board.the-board-is-empty'));
          exportFile('vsdx', () => boardToVsdx(shown), 'Visio');
        },
      },
      {
        label: tr('board.export-file', { format: 'Excalidraw (.excalidraw)' }),
        run: () => exportFile('excalidraw', boardToExcalidraw, 'Excalidraw', { pens: true }),
      },
      { label: tr('board.export-file', { format: 'CSV (.csv)' }), run: () => exportFile('csv', boardToCsv, 'CSV') },
      { label: tr('board.export-file', { format: tr('board.outline') + ' (.md)' }), run: () => exportFile('md', boardToOutline, tr('board.outline')) },
      { label: tr('board.export-file', { format: 'SQL (.sql)' }), run: () => exportFile('sql', boardToSql, 'SQL') },
    ]);
  function showView(name) { activeView = name; sel = new Set(); render(); ctx.toast(name == null ? tr('board.view-off') : tr('board.view-on', { name })); }
  function copyAs(writer, name) {
    const r = writer(model);
    ctx.copy ? ctx.copy(r.text) : navigator.clipboard.writeText(r.text);
    ctx.toast(r.warnings.length ? tr('board.copied-as-warn', { format: name, warnings: r.warnings.slice(0, 2).join('; ') }) : tr('board.copied-as', { format: name }));
  }
  /** a file in another tool's format; what it cannot hold is named in the toast */
  async function exportFile(ext, writer, name, { pens = false } = {}) {
    // these formats hold shapes, so a board of drawings alone has nothing to write; Excalidraw also holds pen strokes
    if (!model.nodes.length && !(pens && model.drawings.some((d) => d.kind === 'pen'))) return ctx.toast(tr('board.the-board-is-empty'));
    try {
      const out = await writer(model);
      const r = await ctx.saveBinary(ext, out.bytes || new TextEncoder().encode(out.text));
      if (r) ctx.toast(out.warnings.length ? tr('board.file-exported-warn', { format: name, warnings: out.warnings.slice(0, 2).join('; ') }) : tr('board.file-exported', { format: name }));
    }
    catch (e) { ctx.toast(tr('board.export-failed-message', { message: e.message }), { kind: 'error' }); }
  }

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
  const dataText = (d) => Object.entries(d || {}).map(([k, v]) => (v === true ? k : `${k}: ${v}`)).join('\n');
  /** redraw the format panel; the field being typed in stays: focus, caret and its text are carried over (a commit
   *  redraws the panel, and keystrokes after it must still reach the field) */
  let drawing = false; // the panel is being redrawn: a field leaving the page then is not the person leaving it
  function renderInspector() {
    const f = document.activeElement;
    const key = inspector.contains(f) && f.matches?.('input, textarea') ? (f.dataset.nLabel !== undefined ? '[data-n-label]' : f.dataset.eLabel !== undefined ? '[data-e-label]' : f.dataset.geo ? `[data-geo="${f.dataset.geo}"]` : f.dataset.nVotes !== undefined ? '[data-n-votes]' : null) : null;
    const was = key && { sel: [...sel].join('\u0001'), value: f.value, a: f.selectionStart, b: f.selectionEnd, dir: f.selectionDirection };
    const inside = inspector.contains(f), other = inside && !key ? controlKey(f) : null;
    drawing = true; try { drawInspector(); nameFields(); } finally { drawing = false; }
    // a button or list that was redrawn keeps the focus; when it is gone (Delete), focus goes to the canvas, never to the page
    if (inside && !key && !inspector.contains(document.activeElement)) { const g = other && inspector.querySelector(other); (g || canvas).focus({ preventScroll: true }); }
    if (!was || was.sel !== [...sel].join('\u0001')) { if (key && document.activeElement === document.body) canvas.focus({ preventScroll: true }); return; }
    const g = inspector.querySelector(key); if (!g) return;
    g.value = was.value; g.focus({ preventScroll: true }); try { g.setSelectionRange(was.a, was.b, was.dir); } catch { /* the field does not take a selection */ }
    const p = pendingFields.get(f); if (p) { pendingFields.delete(f); pendingFields.set(g, p); p.field = g; }
  }
  function drawInspector() {
    const ns = selNodes(), es = selEdges();
    if (!ns.length && !es.length) {
      inspector.innerHTML = `<h3 class="bd-ins-h">${tr('board.board')}</h3>
        <p class="bd-ins-note">${esc(tr('board.ins-mouse', { mod: ctx.keyLabel('Mod') }))}</p>
        <p class="bd-ins-note">${esc(tr('board.ins-keys'))}</p>
        <div class="bd-ins-row"><button class="btn" type="button" data-ins="layout-lr">${tr('board.auto-layout-2')}</button><button class="btn" type="button" data-ins="layout-tb">${tr('board.auto-layout-3')}</button></div>
        ${doc.mode === 'inline' && !doc.readOnly ? `<h3 class="bd-ins-h">${tr('board.layout-in-code')}</h3><p class="bd-ins-note">${tr('board.separate-layout-help')}</p><div class="bd-ins-row"><button class="btn" type="button" data-ins="separate">${tr('board.separate-layout')}</button></div>` : ''}
        <div class="field"><label for="${uid}-bstatus">${tr('board.board-status')}</label>${statusSelect(model.settings?.status, 'data-board-status', `${uid}-bstatus`)}</div>
        ${notesHtml(null)}
        <div class="bd-ins-row"><h3 class="bd-ins-h" id="${uid}-code">${tr('board.in-code')}</h3><button class="btn" type="button" data-ins="open-code">${tr('board.open-code')}</button></div>
        <pre class="bd-cheat" tabindex="0" role="region" aria-labelledby="${uid}-code">api: component "Orders API"
db: cylinder "Orders DB" in backend
a -> b "next"
a -> b, c      ${tr('board.cheat-fanout')}
a -> b -> c    ${tr('board.cheat-chain')}
a: rect #tag {owner: me}
c: class "Order" [
  + id: UUID
  --
  + pay()
]
A -|> B   inherits
A ..|> B  implements
A *-- B   composition
A o-- B   aggregation
u: lifeline "User"
u ->> api "call"   ${tr('board.cheat-message')}
api -->> u "ok"    ${tr('board.cheat-return')}</pre>`;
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
        ${
          es.length === 1
            ? ['from', 'to']
                .map(
                  (end) =>
                    `<div class="field"><label>${tr(end === 'from' ? 'board.conn-from' : 'board.conn-to')}</label><select class="select" data-reend="${end}">${model.nodes
                      .filter(linkable)
                      .map((o) => `<option value="${esc(o.id)}"${o.id === e[end] ? ' selected' : ''}>${esc(nameOf(o))}</option>`)
                      .join('')}</select></div>`,
                )
                .join('')
            : ''
        }
        <div class="bd-ins-row"><button class="btn" type="button" data-ins="swap">${tr('board.reverse')}</button>${es.length === 1 && !seqOf.has(e.key) ? `<button class="btn" type="button" data-ins="bend" data-tip="B">${tr('board.add-bend')}</button>` : ''}${es.some((ed) => ed.via?.length) ? `<button class="btn" type="button" data-ins="unbend">${tr('board.clear-waypoints')}</button>` : ''}<button class="btn" type="button" data-ins="delete">${tr('board.delete')}</button></div>
        <div class="bd-ins-row">${[
          ['ejumps', 'jumps', 'board.line-jumps'],
          ['eflow', 'flow', 'board.flow'],
          ['eunderline', 'underline', 'board.underline'],
        ]
          .map(([a, k, l]) => `<button class="btn" type="button" data-ins="${a}" aria-pressed="${!!e.style[k]}">${tr(l)}</button>`)
          .join(
            '',
          )}${es.some((ed) => ed.labelAt != null) ? `<button class="btn" type="button" data-ins="labelreset">${tr('board.label-reset')}</button>` : ''}</div>`;
      inspector.querySelector('[data-e="line"]').value = e.line || 'solid';
      inspector.querySelector('[data-e="route"]').value = e.style.route || 'orthogonal';
      inspector.querySelector('[data-e="start"]').value = e.start || '';
      inspector.querySelector('[data-e="end"]').value = e.end || '';
      inspector.querySelectorAll('input, select, button').forEach((x) => { x.disabled = !!doc.readOnly; });
      return;
    }
    const n = ns[0], one = ns.length === 1;
    const containers = model.nodes.filter((c) => CONTAINERS.includes(c.shape) && c.id !== n.id);
    inspector.innerHTML = `<h3 class="bd-ins-h">${one ? 'Shape' : `${ns.length} shapes`}</h3>
      ${
        one
          ? `<div class="field"><label>${tr('board.type')}</label><select class="select" data-n="shape">${SHAPES.map((s) => `<option value="${s}">${s}</option>`).join('')}</select></div>
      <div class="field"><label>${tr('board.label')}</label><textarea class="input bd-label-input" data-n-label rows="${n.body.length ? 5 : 2}">${esc(n.body.length ? [n.label, ...n.body].join('\n') : n.label)}</textarea></div>`
          : ''
      }
      <div class="field"><label>${tr('board.fill')}</label>${swatches(FILLS, n.style.fill, 'fill')}</div>
      <div class="field"><label>${tr('board.line')}</label>${swatches(STROKES, n.style.stroke, 'stroke')}
        <div class="bd-ins-row"><select class="select" data-n="line"><option value="">${tr('board.solid')}</option><option value="dashed">${tr('board.dashed')}</option><option value="dotted">${tr('board.dotted')}</option></select>
        <select class="select" data-n="width"><option value="">${tr('board.1-5-pt')}</option><option value="1">${tr('board.1-pt')}</option><option value="2">${tr('board.2-pt')}</option><option value="3">${tr('board.3-pt')}</option></select></div></div>
      <div class="field"><label>${tr('board.text')}</label><div class="bd-ins-row"><select class="select" data-n="size"><option value="">${tr('board.13-pt')}</option>${[11, 12, 15, 18, 22, 28, 36].map((v) => `<option value="${v}">${v} pt</option>`).join('')}</select>
        <button class="rb" type="button" data-ins="bold" aria-pressed="${!!n.style.bold}" aria-label="${tr('board.bold')}">${icons.bold}</button>
        <button class="rb" type="button" data-ins="italic" aria-pressed="${!!n.style.italic}" aria-label="${tr('board.italic')}">${icons.italic}</button>
        <button class="rb" type="button" data-ins="underline" aria-pressed="${!!n.style.underline}" aria-label="${tr('board.underline')}">${icons.underline}</button>
        <select class="select" data-n="align"><option value="">${tr('board.center')}</option><option value="left">${tr('board.left')}</option><option value="right">${tr('board.right')}</option></select></div></div>
      ${
        one
          ? `<div class="field"><label>${tr('board.position-and-size')}</label><div class="bd-xywh">${['x', 'y', 'w', 'h'].map((k) => `<label><span aria-hidden="true">${k.toUpperCase()}</span><input class="input" data-geo="${k}" inputmode="numeric" value="${Math.round(n[k])}"${lk(n) ? ' disabled' : ''} aria-label="${{ x: tr('board.geo-x'), y: tr('board.geo-y'), w: tr('board.geo-w'), h: tr('board.geo-h') }[k]}"></label>`).join('')}</div>${n.auto ? `<p class="bd-ins-note">${tr('board.auto-placed')}</p>` : ''}</div>
      ${
        one && linkable(n) && !doc.readOnly
          ? `<div class="field"><label>${tr('board.connect-to')}</label><select class="select" data-connect><option value="">${tr('board.choose-a-shape')}</option>${model.nodes
              .filter((o) => o !== n && linkable(o))
              .map((o) => `<option value="${esc(o.id)}">${esc(nameOf(o))}</option>`)
              .join('')}</select></div>`
          : ''
      }
      <div class="field"><label>${tr('board.container')}</label><select class="select" data-n-parent><option value="">${tr('board.no-container')}</option>${containers.map((c) => `<option value="${esc(c.id)}">${esc(c.label)} (${esc(c.id)})</option>`).join('')}</select></div>
      <div class="field"><label>${tr('board.tags')}</label><input class="input" data-n-tags value="${esc((n.tags || []).map((t) => '#' + t).join(' '))}" placeholder="#critical #v2"></div>
      <div class="field"><label>${tr('board.data')}</label><textarea class="input bd-label-input" data-n-data rows="${Math.max(2, Object.keys(n.data || {}).length + 1)}" placeholder="owner: payments&#10;status: review">${esc(dataText(n.data))}</textarea></div>`
          : ''
      }
      <div class="field"><label for="${uid}-nstatus">${tr('board.status')}</label>${statusSelect(ns.every((x) => statusOf(x.data?.status) === statusOf(n.data?.status)) ? n.data?.status : null, 'data-n-status', `${uid}-nstatus`)}</div>
      <div class="field"><label for="${uid}-nvotes">${tr('board.votes')}</label><input class="input" id="${uid}-nvotes" data-n-votes type="number" min="0" max="${MAX_VOTES}" step="1" value="${ns.every((x) => votesOf(x) === votesOf(n)) && votesOf(n) ? votesOf(n) : ''}"></div>
      <div class="field"><label for="${uid}-nlayer">${tr('board.layer')}</label><input class="input" id="${uid}-nlayer" data-n-layer list="${uid}-layers" placeholder="${tr('board.no-layer')}" value="${esc(ns.every((x) => layerOf(x) === layerOf(n)) ? layerOf(n) || '' : '')}"><datalist id="${uid}-layers">${layerNames(
        model,
      )
        .map((l) => `<option value="${esc(l)}">`)
        .join('')}</datalist></div>
      ${one ? notesHtml(n.id) : ''}
      <div class="bd-ins-row"><button class="btn" type="button" data-ins="front">${tr('board.front')}</button><button class="btn" type="button" data-ins="back">${tr('board.back')}</button><button class="btn" type="button" data-ins="lock" aria-pressed="${ns.every((x) => x.locked)}">${ns.some((x) => x.locked) ? tr('board.unlock') : tr('board.lock')}</button><button class="btn" type="button" data-ins="pin" aria-pressed="${ns.every((x) => !x.auto)}" data-tip="${tr('board.pin-tip')}">${ns.every((x) => !x.auto) ? tr('board.unpin') : tr('board.pin')}</button>${one && CONTAINERS.includes(n.shape) ? `<button class="btn" type="button" data-ins="layout-contents">${tr('board.layout-contents')}</button>` : ''}${one && CONTAINERS.includes(n.shape) ? `<button class="btn" type="button" data-ins="collapse" aria-pressed="${!!n.collapsed}">${tr(n.collapsed ? 'board.expand' : 'board.collapse')}</button>` : ''}<button class="btn" type="button" data-ins="delete">${tr('board.delete')}</button></div>`;
    if (one) { inspector.querySelector('[data-n="shape"]').value = n.shape; inspector.querySelector('[data-n-parent]').value = n.parent && containers.some((c) => c.id === n.parent) ? n.parent : ''; }
    inspector.querySelector('[data-n="line"]').value = n.style.line || (n.style.dashed ? 'dashed' : '');
    inspector.querySelector('[data-n="width"]').value = n.style.width || '';
    inspector.querySelector('[data-n="size"]').value = n.style.size || '';
    inspector.querySelector('[data-n="align"]').value = n.style.align || '';
    inspector.querySelectorAll('input, select, textarea, button').forEach((x) => { if (doc.readOnly) x.disabled = true; });
  }
  /** a status picker: none, then Draft, In review, Approved, Blocked (written in English, shown in the user's language) */
  function statusSelect(value, attr, id) {
    const cur = statusOf(value);
    return `<select class="select" id="${id}" ${attr}><option value="">${tr('board.status-none')}</option>${STATUSES.map((s) => `<option value="${s}"${s === cur ? ' selected' : ''}>${tr({ Draft: 'board.status-draft', 'In review': 'board.status-in-review', Approved: 'board.status-approved', Blocked: 'board.status-blocked' }[s])}</option>`).join('')}</select>`;
  }
  /** the notes under the board (all of them, or those on one shape), each with Resolve, and a field to add one */
  function notesHtml(on) {
    const list = model.notes.map((x, i) => ({ x, i })).filter(({ x }) => !on || x.on.includes(on));
    const items = list
      .map(
        ({ x, i }) =>
          `<li class="${x.kind === 'done' ? 'is-done' : ''}"><button type="button" class="bd-note" data-note="${esc(x.on[0] || '')}">${x.on.length && !on ? `<b>${esc(x.on.join(', '))}</b> ` : ''}${esc(x.text)}${x.kind !== 'note' ? ` <span class="bd-note-kind">${esc(x.kind)}</span>` : ''}</button>${x.kind !== 'done' && x.kind !== 'note' && !doc.readOnly ? `<button type="button" class="btn bd-note-resolve" data-resolve="${i + 1}">${tr('board.resolve-note')}</button>` : ''}</li>`,
      )
      .join('');
    return `<h3 class="bd-ins-h">${tr('board.notes')}</h3>${items ? `<ul class="bd-notes">${items}</ul>` : ''}${doc.readOnly ? '' : `<div class="field"><input class="input" data-add-note="${esc(on || '')}" placeholder="${esc(tr('board.add-note'))}" aria-label="${esc(tr('board.add-note'))}"></div>`}`;
  }
  const selNodes = () => [...sel].filter((s) => !s.startsWith('e:')).map(node).filter(Boolean);
  const selEdges = () => [...sel].filter((s) => s.startsWith('e:')).map((s) => edge(s.slice(2))).filter(Boolean);
  const setStyle = (k, v) => { for (const n of selNodes()) { n.style = { ...n.style }; if (v) n.style[k] = v; else delete n.style[k]; if (k === 'line') delete n.style.dashed; } commit(); };
  inspector.addEventListener('click', (e) => {
    if (e.target.closest('[data-ins="open-code"]')) { // #516: the syntax cheat sheet, full screen
      const src = inspector.querySelector('.bd-cheat'); if (!src) return;
      const d = document.createElement('dialog'); d.className = 'bd-code-full'; d.setAttribute('aria-label', tr('board.in-code'));
      d.innerHTML = `<div class="bd-code-bar"><h3 class="bd-ins-h">${tr('board.in-code')}</h3><button class="btn" type="button" data-close>${tr('board.close-code')}</button></div><pre class="bd-cheat" tabindex="0"></pre>`;
      d.querySelector('pre').textContent = src.textContent;
      d.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') ev.stopPropagation(); }); // closes the dialog only, not focus mode
      d.addEventListener('close', () => d.remove()); d.querySelector('[data-close]').onclick = () => d.close();
      document.body.append(d); d.showModal(); d.querySelector('pre').focus();
      return;
    }
    const note = e.target.closest('[data-note]');
    if (note && note.dataset.note) {
      // a note's anchor is a shape (shown as itself, or as the collapsed container that hides it) or a named connector
      const id = note.dataset.note, n = node(id) && vnode(shown(id)), ed = !n && model.edges.find((x) => x.id === id);
      if (n) { sel = new Set([n.id]); fitTo([n], Math.max(view.k, 1)); }
      else if (ed) { sel = new Set(['e:' + ed.key]); const a = vnode(ed.from), c = vnode(ed.to); if (a && c) fitTo([a, c], Math.max(view.k, 1)); }
      else return ctx.toast(tr('board.note-anchor-missing', { id }));
      render(); describe(); return;
    }
    const b = e.target.closest('button'); if (!b || doc.readOnly) return;
    if (b.dataset.resolve) return run([{ op: 'resolve_note', note: Number(b.dataset.resolve) }]);
    if (b.dataset.fill !== undefined) return setStyle('fill', b.dataset.fill);
    if (b.dataset.stroke !== undefined) return setStyle('stroke', b.dataset.stroke);
    if (b.dataset.estroke !== undefined) { for (const ed of selEdges()) { ed.style = { ...ed.style }; if (b.dataset.estroke) ed.style.stroke = b.dataset.estroke; else delete ed.style.stroke; } return commit(); }
    const a = b.dataset.ins;
    if (a === 'layout-lr') layoutAll('LR'); if (a === 'layout-tb') layoutAll('TB');
    if (a === 'delete') remove(); if (a === 'front') zorder(1); if (a === 'back') zorder(-1);
    if (a === 'lock') toggleLock(); if (a === 'separate') separate();
    if (a === 'pin') pinSelection(selNodes().some((n) => n.auto)); if (a === 'layout-contents') layoutContainer();
    if (a === 'bold') { const on = !selNodes()[0]?.style.bold; setStyle('bold', on ? true : ''); }
    if (a === 'italic') { const on = !selNodes()[0]?.style.italic; setStyle('italic', on ? true : ''); }
    if (a === 'underline') { const on = !selNodes()[0]?.style.underline; setStyle('underline', on ? true : ''); }
    if (a === 'ejumps' || a === 'eflow' || a === 'eunderline') { const k = a.slice(1), on = !selEdges()[0]?.style[k]; run(selEdges().map((ed) => ({ op: 'update_connector', id: ed.key, style: { [k]: on ? true : null } }))); }
    if (a === 'labelreset') run(selEdges().filter((ed) => ed.labelAt != null).map((ed) => ({ op: 'update_connector', id: ed.key, labelAt: null })));
    if (a === 'collapse') { const c = selNodes()[0]; if (c) run([{ op: 'collapse', id: c.id, collapsed: !c.collapsed }]); }
    if (a === 'bend') { const ed = selEdges()[0]; if (ed) addBend(ed); }
    if (a === 'unbend') run(selEdges().filter((ed) => ed.via?.length).map((ed) => ({ op: 'update_connector', id: ed.key, via: null })));
    if (a === 'swap') { for (const ed of selEdges()) { [ed.from, ed.to] = [ed.to, ed.from]; [ed.fromPort, ed.toPort] = [ed.toPort, ed.fromPort]; [ed.start, ed.end] = [ed.end, ed.start]; } commit(); }
  });
  inspector.addEventListener('keydown', (e) => {
    const f = e.target.closest?.('[data-add-note]');
    if (!f || e.key !== 'Enter' || e.isComposing || doc.readOnly) return;
    e.preventDefault(); e.stopPropagation();
    const text = f.value.trim(); if (!text) return;
    const on = f.dataset.addNote;
    if (run([{ op: 'add_note', on: on ? [on] : [], text }])) say(tr('board.say-note-added'));
  });
  inspector.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-reend]')) { const ed = selEdges()[0]; if (ed && t.value && t.value !== ed[t.dataset.reend]) run([{ op: 'update_connector', id: ed.key, ['new_' + t.dataset.reend]: t.value }]); return; }
    if (t.matches('[data-connect]')) { const a = selNodes()[0]; if (a && t.value) connect(a.id, t.value); return; }
    if (doc.readOnly) return;
    if (t.matches('[data-board-status]')) return run([{ op: 'set_status', status: t.value || null }]);
    if (t.matches('[data-n-layer]')) return run([{ op: 'set_data', id: selNodes().map((x) => x.id), data: { layer: t.value.trim().replace(/\s+/g, '-') || null } }]);
    if (t.matches('[data-n-votes]')) { const raw = t.value.trim(); if (raw !== '' && !/^\d{1,4}$/.test(raw)) { renderInspector(); return; } const v = Number(raw || 0); return run([{ op: 'set_data', id: selNodes().map((x) => x.id), data: { votes: v || null } }]); }
    if (t.matches('[data-n-status]')) return run([{ op: 'set_status', id: selNodes().map((x) => x.id), status: t.value || null }]);
    if (t.dataset.n === 'shape') { const n = selNodes()[0]; return run([{ op: 'update', id: n.id, kind: t.value }]); }
    if (t.matches('[data-n-parent]')) { const n = selNodes()[0]; return run([{ op: 'set_parent', id: n.id, parent: t.value || null }]); }
    if (t.matches('[data-n-tags]')) { const n = selNodes()[0]; return run([{ op: 'update', id: n.id, tags: t.value.split(/[\s,]+/).filter(Boolean) }]); }
    if (t.matches('[data-n-data]')) {
      const n = selNodes()[0], next = {};
      for (const line of t.value.split('\n')) { const [k, ...v] = line.split(':'); if (k.trim()) next[k.trim()] = v.length ? v.join(':').trim() : true; }
      const patch = { ...Object.fromEntries(Object.keys(n.data || {}).map((k) => [k, null])), ...next };
      return run([{ op: 'set_data', id: n.id, data: patch }]);
    }
    if (t.dataset.n) return setStyle(t.dataset.n, t.value);
    if (t.dataset.e === 'route') { for (const ed of selEdges()) { ed.style = { ...ed.style }; if (t.value === 'orthogonal') delete ed.style.route; else ed.style.route = t.value; } return commit(); }
    if (t.dataset.e) { for (const ed of selEdges()) ed[t.dataset.e] = t.value || null; return commit(); }
    if (t.dataset.geo) {
      const n = selNodes()[0]; const v = Number(t.value);
      if (!Number.isFinite(v)) return;
      // through the op layer, which refuses to move or resize a locked shape (and clamps the numbers)
      if (lk(n)) { lockedToast(n); renderInspector(); return; }
      const k = t.dataset.geo;
      const op = 'xy'.includes(k) ? { op: 'update', id: n.id, x: k === 'x' ? v : n.x, y: k === 'y' ? v : n.y } : { op: 'update', id: n.id, [k]: v };
      if (!run([op])) renderInspector();
    }
  });
  // a label typed in the format panel is written after a pause, to the shape or connectors selected when typing began
  // (even if the selection or the tab changed since); flushFields() writes it at once
  const pendingFields = new Map(); // field → { field, timer, apply }
  function flushFields() { for (const [t, p] of [...pendingFields]) { clearTimeout(p.timer); pendingFields.delete(t); p.apply(); } }
  inspector.addEventListener('input', (e) => {
    const t = e.target;
    if (!t.matches('[data-n-label], [data-e-label]') || doc.readOnly) return;
    let p = pendingFields.get(t);
    if (!p) {
      const sig = selSig(); // what was selected when typing began, by identity (a shape's id, a connector's id or ends)
      // p.field is the field now on screen: a redraw of the panel puts a new one in its place (see renderInspector)
      p = { field: t };
      p.apply = t.matches('[data-n-label]')
        ? () => {
            const n = node(sig.find((s) => typeof s === 'string'));
            if (!n) return;
            const v = p.field.value;
            const [first, ...rest] = v.split('\n');
            if (n.body.length || ['class', 'interface', 'table'].includes(n.shape)) {
              n.label = first;
              n.body = rest;
              fitAuto(n);
            } else n.label = v;
            commit();
          }
        : () => {
            const keep = sel;
            restoreSel(sig.filter((s) => typeof s !== 'string'));
            const eds = selEdges();
            sel = keep;
            if (!eds.length) return;
            for (const ed of eds) ed.label = p.field.value;
            commit();
          };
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
  // the DOM-free renderer draws the export, so two exports of the same board are byte-identical and the SVG (or the
  // PNG's text chunk) carries the board source: dropped back on a board, it gives the board again
  const hasContent = () => model.nodes.length > 0 || model.drawings.length > 0;
  // a standalone image cannot load the note's pictures by a relative path: they are embedded as data URLs
  async function pictureUrls(mdl) {
    const images = new Map();
    const srcs = [...mdl.drawings.filter((d) => d.kind === 'image').map((d) => d.src), ...mdl.nodes.map(customSvgSrc).filter(Boolean)];
    for (const src of srcs) if (!images.has(src)) { const u = await Promise.resolve(ctx.dataUrl?.(src)).catch(() => null); if (u) images.set(src, u); }
    return images;
  }
  async function exportSvg(theme, extra = {}) {
    const mdl = extra.model || model;
    if (!mdl.nodes.length && !mdl.drawings.length) return null;
    const images = extra.images || await pictureUrls(mdl);
    return renderBoardSvg(mdl, { sketch: sketchOn, ...extra, images, theme: theme || 'light', source: extra.region ? undefined : text, title: doc.title, measure: measureText });
  }
  // an SVG drawn to a PNG at 2x; `text` goes into the PNG's text chunk (the board source), none for a slide
  async function svgToPng(out, text) {
    const w = Number(out.match(/width="([\d.]+)"/)[1]), h = Number(out.match(/height="([\d.]+)"/)[1]);
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(out);
    await img.decode();
    const c = document.createElement('canvas'); c.width = Math.ceil(w * 2); c.height = Math.ceil(h * 2);
    const g = c.getContext('2d'); g.scale(2, 2); g.drawImage(img, 0, 0);
    const bytes = new Uint8Array(await (await new Promise((res) => c.toBlob(res, 'image/png'))).arrayBuffer());
    return text == null ? bytes : pngWithText(bytes, PNG_KEY, text);
  }
  async function pngBytes() {
    const out = await exportSvg();
    return out ? svgToPng(out, text) : null;
  }
  // one slide per frame of the walkthrough, captured now: the note and the model may change during the awaits
  async function exportPptx() {
    const steps = stepsNow();
    if (!steps.length) return ctx.toast(tr('board.no-frames-to-export'));
    try {
      const m0 = structuredClone(shownModel()), title = doc.title, sketch = sketchOn; // the board as shown now (view, layers): the awaits below may let it change
      const images = await pictureUrls(m0); // read once, not for every slide
      const bytes = await framesToPptx(steps, async (st) => {
        const out = await exportSvg(undefined, { model: m0, images, sketch, region: { x: st.x, y: st.y, w: st.w, h: st.h } });
        return out ? svgToPng(out) : null;
      }, { title });
      const r = await ctx.saveBinary('pptx', bytes);
      if (r) ctx.toast(tr('board.board-exported-as-pptx'));
    } catch (e) { ctx.toast(tr('board.export-failed-message', { message: e.message }), { kind: 'error' }); }
  }
  async function exportImage(kind) {
    if (!hasContent()) return ctx.toast(tr('board.the-board-is-empty'));
    try {
      if (kind === 'svg') { const r = await ctx.saveBinary('svg', new TextEncoder().encode(await exportSvg())); if (r) ctx.toast(tr('board.board-exported-as-svg')); return; }
      const r = await ctx.saveBinary('png', await pngBytes());
      if (r) ctx.toast(tr('board.board-exported-as-png'));
    } catch (e) { ctx.toast(tr('board.export-failed-message', { message: e.message }), { kind: 'error' }); }
  }
  async function copyPng() {
    if (!hasContent()) return ctx.toast(tr('board.the-board-is-empty'));
    try { const bytes = await pngBytes(); await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([bytes], { type: 'image/png' }) })]); ctx.toast(tr('board.png-copied')); }
    catch (e) { ctx.toast(tr('board.export-failed-message', { message: e.message }), { kind: 'error' }); }
  }
  function copyMermaid() {
    const r = boardToMermaid(model);
    ctx.copy ? ctx.copy(r.text) : navigator.clipboard.writeText(r.text);
    ctx.toast(r.warnings.length ? tr('board.mermaid-copied-warn', { warnings: r.warnings.slice(0, 2).join('; ') }) : tr('board.mermaid-copied'));
  }

  // the first size the canvas gets fits the board; any later size keeps the view and redraws the minimap for it
  new ResizeObserver(() => { if (!fitted && model.nodes.length && canvas.clientWidth) { fitted = true; fit(); } else { drawMinimap(); drawRulers(); drawGuides(); } }).observe(canvas);
  renderLib();

  return {
    setText(whole) {
      const key = ctx.docKey?.();
      if (key && key !== tabKey) { if (tabKey) flushPending(); tabKey = key; } // what the board shown so far still holds is written to it first
      const moved = docs.bind(key); const had = seen; seen = true;
      // the file's pages: the one shown is the board (another board's file opens on its first page)
      const shown = moved ? null : pages[pageIdx]?.name ?? null, was = pageIdx;
      pages = splitPages(whole);
      pageIdx = moved ? 0 : pageIndex(pages, shown, pageIdx); // the same page by name, even when pages moved or one was added
      if (!moved && (pageIdx !== was || pages[pageIdx].name !== shown)) { undo.length = 0; redo.length = 0; } // another page than before: its history is not this one's
      fileReadOnly = parseBoardDoc(pages[0].text).readOnly;
      const t = pages[pageIdx].text; renderPages();
      if (moved) { autoPos.clear(); changesBase = null; changesBar.hidden = true; activeView = null; } // changes and the view shown were another board's
      if (moved) cancelInk(); // a stroke or an erase begun on another board never lands here (A→B→A included); a reload of the same board does not stop it
      if (moved && linking) stopLink(); // a connection begun on another board's shapes never lands on this one
      if (moved || t !== text) guidePress = null;
      if (drag && (drag.type === 'wp' || drag.type === 'resize' || drag.type === 'label') && (moved || t !== text)) drag = null; // the shapes it holds were replaced: it never lands on the new text
      if (moved || t !== text) { hidePopover(); svg.__hover = null; } // a pending or visible popover belongs to the old document
      if (guideDrag && (moved || t !== text)) { if (drag === guideDrag) drag = null; guideDrag = null; drawGuides(); } // a guide drag begun on another document never lands (A→B→A included)
      if (t === text) { if (moved) { load(t, { keepGhosts: false }); render(); } return; }
      const before = text, beforeModel = doc ? boardModel(doc) : emptyModel();
      const first = !text && !had, outside = !moved && had;
      const kept = outside ? selSig() : null; // the selection, by identity
      load(t, { keepGhosts: outside });
      if (kept) restoreSel(kept);
      if (outside) { pushHistory(undo, before, t, beforeModel, boardModel(doc)); redo.length = 0; } // an outside change is its own undo step
      render();
      // the same board changed from outside (the code pane, an AI edit, the file on disk) while a label typed here still
      // waits: the outside change is taken, then the label is put on its shape or connector, so neither is lost
      if (outside) flushPending({ keepEditing: true });
      if (first || moved || !fitted) { fitted = false; requestAnimationFrame(() => { if (canvas.clientWidth) { fitted = true; fit(); } }); }
    },
    setMode(v) { host.classList.toggle('bd-compact', v === 'split'); requestAnimationFrame(() => { drawOverlay(); }); },
    flush: flushPending,
    /** a `[[Board#part]]` link: switch to the page that holds the shape (or is named), then select and reveal the shape */
    gotoNode(part) {
      const hit = partTarget(pages.map((p, k) => (k === pageIdx ? { ...p, text } : p)), part);
      if (!hit) return;
      if (hit.i !== pageIdx) gotoPage(hit.i);
      if (!hit.id || !model) return;
      const e = model.edges.find((x) => x.id === hit.id), d = model.drawings.find((x) => x.id === hit.id), n = model.nodes.find((x) => x.id === hit.id);
      const key = n ? n.id : e ? 'e:' + e.key : d ? 'd:' + d.id : null;
      if (!key || hiddenIds.has(key)) return; // a shape a collapsed container, a view or a hidden layer leaves out has nothing to select
      sel = new Set([key]); render(); if (n) reveal(vis.get(n.id) || n);
    },
    /** the code view's cursor moved to a line: select the shape or connector written there (code or view line) */
    selectAtLine(fileLine) {
      const line = fileLine - pageLineOffset(pages, pageIdx); // the code view counts lines of the whole file
      const hit = (r) => r && line >= r[0] && line <= r[1];
      const n = model.nodes.find((x) => hit(x.src?.code) || hit(x.src?.view));
      const e = n ? null : model.edges.find((x) => hit(x.src?.code) || hit(x.src?.view));
      const id = n ? n.id : e ? 'e:' + e.key : null;
      if (id && !(sel.size === 1 && sel.has(id))) { sel = new Set([id]); render(); }
    },
    exportPng: () => exportImage('png'),
    /** draw what changed since `baseText` (an earlier version of this board) until closed; returns the summary */
    showChanges(baseText, label = '') {
      try { changesBase = loadBoard(baseText).model; } catch (e) { ctx.toast(e.message, { kind: 'error' }); return null; }
      // shapes the old version left to auto layout get a place (drawn there, still auto), so a removed one has a box
      if (changesBase.nodes.some((n) => n.x == null)) autoLayout(changesBase, { dir: changesBase.settings?.direction || 'LR' });
      changesLabel = label || tr('board.changes-since-version'); render();
      const { summary } = diffBoards(changesBase, model); say(summary); return summary;
    },
    hideChanges,
    undo: () => doUndo(), redo: () => doRedo(), canUndo: () => undo.length > 0, canRedo: () => redo.length > 0,
    focus() { canvas.focus(); },
  };
}
