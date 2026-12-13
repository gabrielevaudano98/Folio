// Folio — a board drawn without a DOM: board model → SVG string. Used by export, MCP render_board and tests. Same model
// in, byte-identical SVG out (text is measured with a fixed character-width table unless the caller passes a measure).
// The exported SVG carries the board's source in <metadata> and a PNG carries it in an iTXt chunk, so either file opens
// again as the same board.
import { reanchor } from './board-sequence.js';
import { CONTAINERS, customSvgSrc, LABEL_BELOW, shapeSvg, labelBox, edgePath, autoLayout, applySequence, seqSvg, applyCollapse, drawingBox, connectionCounts, pointAlong } from './board-core.js';
import { statusOf, votesOf } from './board-doc.js';
import { withoutHiddenLayers } from './board-layers.js';

const NS = 'http://www.w3.org/2000/svg';
export const SOURCE_NS = 'https://folio.md/board';
export const PNG_KEY = 'folio-board';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const r2 = (v) => Math.round(v * 100) / 100;

// average advance of common characters at 1px font size (system sans): good enough to wrap labels the same everywhere
const NARROW = new Set('iljtfI.,:;\'!|()[] '), WIDE = new Set('mwMW@%&');
export function charWidth(text, size = 13, bold = false) {
  let w = 0;
  for (const ch of String(text)) w += NARROW.has(ch) ? 0.3 : WIDE.has(ch) ? 0.85 : /[A-Z0-9]/.test(ch) ? 0.64 : /[^\x00-\x7f]/.test(ch) ? 0.9 : 0.53;
  return w * size * (bold ? 1.06 : 1);
}
export function wrapText(text, width, size = 13, bold = false, measure = charWidth) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      const t = line ? line + ' ' + word : word;
      if (measure(t, size, bold) > width && line) { out.push(line); line = word; } else line = t;
    }
    out.push(line);
  }
  return out;
}

// what a style value may be once it is drawn (in SVG attributes, inline styles and CSS custom properties): anything else
// is not drawn, so a value from a file or an assistant can never close an attribute or carry markup
const COLOR = /^(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20}|(rgb|rgba|hsl|hsla)\(\s*[\d.%\s,/]+\))$/;
const NUMBER = /^\d{1,4}(\.\d{1,3})?$/;
const FLAGS = ['bold', 'italic', 'underline', 'dashed', 'dotted', 'rounded', 'jumps', 'flow'];
const CHOICES = { line: ['solid', 'dashed', 'dotted'], align: ['left', 'center', 'right'], valign: ['top', 'middle', 'bottom'], route: ['orthogonal', 'straight', 'curved'] };
/** a style with only drawable values: colours, numbers, known words; `bold: false` (or no, 0) is off */
export function cleanStyle(style) {
  const out = {};
  for (const [k, raw] of Object.entries(style || {})) {
    const v = typeof raw === 'string' ? raw.trim() : raw;
    if (FLAGS.includes(k)) { if (v === true || /^(true|yes|on|1)$/i.test(String(v))) out[k] = true; continue; }
    if (['fill', 'stroke', 'color'].includes(k)) { if (COLOR.test(String(v))) out[k] = String(v); continue; }
    if (['width', 'size'].includes(k)) { if (NUMBER.test(String(v)) && Number(v) > 0) out[k] = String(v); continue; }
    if (k === 'opacity') { if (NUMBER.test(String(v)) && Number(v) <= 1) out[k] = String(v); continue; }
    if (CHOICES[k]) { if (CHOICES[k].includes(String(v))) out[k] = String(v); continue; }
  }
  return out;
}
/* ---------- label text: placeholders and inline Markdown (drawn only; the file keeps the label as written) ---------- */
/** `%key%` in a label shows that data key of the shape or connector (and `%id%` its id); a key it has no value for stays as written */
export function fillPlaceholders(text, el) {
  const t = String(text ?? '');
  if (!t.includes('%')) return t;
  return t.replace(/%([A-Za-z_][\w-]*)%/g, (all, k) => {
    const has = Object.hasOwn(el?.data || {}, k) && el.data[k] != null && String(el.data[k]) !== '';
    return has ? String(el.data[k]) : k === 'id' && el?.id ? String(el.id) : all;
  });
}
const LINK_OK = /^(https?:\/\/|mailto:)[^\s"'<>]+$/i;
/** inline Markdown of a label as runs `{t, b, i, u, code, href}`; null when the label has none (it is then drawn as plain text, as it always was) */
/** is the character before position j escaped, i.e. an odd run of backslashes ends there (walked back from j) */
const oddBackslashes = (s, j) => { let n = 0; for (let k = j - 1; k >= 0 && s[k] === '\\'; k--) n++; return n % 2 === 1; };
/** `[text](address)` at the start of `s`; the address may hold balanced parentheses (`/a_(b)`), no spaces, up to 500 characters */
function linkAt(s) {
  const m = /^\[([^\][]+)\]\(/.exec(s); if (!m) return null;
  let depth = 1, j = m[0].length;
  for (; j < s.length && j - m[0].length <= 500; j++) {
    const ch = s[j];
    if (/\s/.test(ch)) return null;
    if (ch === '(') depth++;
    else if (ch === ')' && --depth === 0) break;
  }
  const href = s.slice(m[0].length, j);
  return depth === 0 && href.length >= 1 && href.length <= 500 ? { text: m[1], href, len: j + 1 } : null;
}
export function inlineRuns(text) {
  const s = String(text ?? '');
  if (!/[*_`+[]/.test(s)) return null;
  const out = [];
  const scan = (src, st) => {
    const dead = new Set();
    let i = 0, buf = '';
    const flush = () => { if (buf) { out.push({ t: buf, ...st }); buf = ''; } };
    while (i < src.length) {
      const c = src[i];
      if (c === '\\' && /[\\`*_+[\]()]/.test(src[i + 1] || '')) { buf += src[i + 1]; i += 2; continue; }
      if (c === '`') { const j = src.indexOf('`', i + 1); if (j > i + 1) { flush(); out.push({ t: src.slice(i + 1, j), ...st, code: true }); i = j + 1; continue; } }
      if (c === '[') { const m = linkAt(src.slice(i, i + 800)); if (m && LINK_OK.test(m.href)) { flush(); scan(m.text, { ...st, href: m.href, u: true }); i += m.len; continue; } }
      let hit = false;
      for (const [d, key] of [['**', 'b'], ['++', 'u'], ['*', 'i'], ['_', 'i']]) {
        if (!src.startsWith(d, i)) continue;
        const prev = src[i - 1] || '', after = src[i + d.length] || '';
        if (dead.has(d) || !after || /\s/.test(after) || after === d[0] || (d === '_' && /\w/.test(prev))) continue; // opens only before text, and `_` not inside a word
        let j = i + d.length, close = -1;
        while ((j = src.indexOf(d, j)) >= 0) {
          const bef = src[j - 1], aft = src[j + d.length] || '';
          if (j > i + d.length && !/\s/.test(bef) && !(d === '_' && /\w/.test(aft)) && !(d.length === 1 && aft === d) && !(bef === '\\' && oddBackslashes(src, j))) { close = j; break; }
          j += d.length;
        }
        if (close < 0) { dead.add(d); continue; } // no later opener of this mark can find a closer either
        flush(); scan(src.slice(i + d.length, close), { ...st, [key]: true }); i = close + d.length; hit = true; break;
      }
      if (hit) continue;
      buf += c; i++;
    }
    flush();
  };
  scan(s, {});
  return out.some((r) => r.b || r.i || r.u || r.code || r.href) ? out : null;
}
/** a label as plain words: placeholders filled and Markdown marks taken out */
export function labelPlain(text, el) {
  const t = fillPlaceholders(text, el), runs = inlineRuns(t);
  return runs ? runs.map((r) => r.t).join('') : t;
}
/** runs wrapped into lines (each a list of runs) no wider than `width` */
function wrapRuns(runs, width, size, bold, measure) {
  const lines = [[]]; let w = 0;
  for (const r of runs) {
    for (const tk of r.t.split(/(\n|[ \t]+)/)) {
      if (tk === '') continue;
      if (tk === '\n') { lines.push([]); w = 0; continue; }
      const sp = /^[ \t]+$/.test(tk), tw = measure(tk, r.code ? size * 0.92 : size, bold || !!r.b);
      if (sp && w === 0) continue;
      if (!sp && w > 0 && w + tw > width) { while (lines.at(-1).length && /^[ \t]+$/.test(lines.at(-1).at(-1).t)) lines.at(-1).pop(); lines.push([]); w = 0; }
      lines.at(-1).push({ ...r, t: tk }); w += tw;
    }
  }
  for (const l of lines) while (l.length && /^[ \t]+$/.test(l.at(-1).t)) l.pop();
  return lines;
}
/** the runs of one line as tspans; a link is an `<a>` (`link` 'href' in exports, 'data' on the canvas, where the app opens it) */
export function runsSvg(runs, link = 'href') {
  return runs.map((r) => {
    const at = `${r.b ? ' font-weight="600"' : ''}${r.i ? ' font-style="italic"' : ''}${r.u ? ' text-decoration="underline"' : ''}${r.code ? ' class="b-mono"' : ''}`;
    const t = `<tspan${at}>${esc(r.t)}</tspan>`;
    return r.href ? `<a class="b-link" ${link === 'data' ? 'data-href' : 'href'}="${esc(r.href)}"${link === 'data' ? ' tabindex="0" role="link"' : ''}>${t}</a>` : t;
  }).join('');
}
/** the lines of a label: `[{ text }]` when plain, `[{ runs }]` with Markdown; wrapped to `width` */
export function labelLines(label, el, width, size, bold, measure = charWidth) {
  const t = fillPlaceholders(label, el), runs = inlineRuns(t);
  return runs ? wrapRuns(runs, width, size, bold, measure).map((runs2) => ({ runs: runs2 })) : wrapText(t, width, size, bold, measure).map((text) => ({ text }));
}
/** the <text> element of a shape label, shared by the canvas and the exports */
export function labelText({ label, el, lb, fs, size, bold, s, measure = charWidth, link = 'href' }) {
  const lines = labelLines(label, el, Math.max(20, lb.w), size, bold, measure);
  const lh = fs * 1.3, total = lines.length * lh;
  const va = lb.valign || s.valign || 'middle';
  const y0 = va === 'top' ? lb.y + fs : lb.y + (lb.h - total) / 2 + fs * 0.98;
  const al = s.align || lb.align || 'center';
  const x = al === 'left' ? lb.x : al === 'right' ? lb.x + lb.w : lb.x + lb.w / 2;
  const anchor = al === 'left' ? 'start' : al === 'right' ? 'end' : 'middle';
  const deco = `${s.italic ? ' font-style="italic"' : ''}${s.underline ? ' text-decoration="underline"' : ''}`;
  return `<text class="b-text" font-size="${size}" text-anchor="${anchor}"${bold ? ' font-weight="600"' : ''}${deco}>${lines.map((l, i) => `<tspan x="${r2(x)}" y="${r2(y0 + i * lh)}">${l.runs ? runsSvg(l.runs, link) : esc(l.text)}</tspan>`).join('')}</text>`;
}
/** the text a shape or connector shows when hovered: its data key `tooltip`, with placeholders filled */
export const tooltipOf = (el) => { const t = el?.data?.tooltip; return t == null || String(t).trim() === '' ? '' : fillPlaceholders(String(t), el); };
const titleTag = (el) => { const t = tooltipOf(el); return t ? `<title>${esc(t)}</title>` : ''; };

/**
 * A connector as markup: its line (with arrowheads), and its labels: the middle one (`label`, at `labelAt` along the line),
 * and the start and end ones (data `startLabel`, `endLabel`). `prior` collects the lines drawn before, for `jumps`.
 * Returns { d, labels, flow } (the path, the label markup, whether the line flows).
 */
export function edgeParts(e, a, c, s, obstacles, prior, measure = charWidth, link = 'href') {
  const g = edgePath(a, c, { ...e, style: s }, obstacles, prior);
  if (prior && g.exact && g.line) prior.push(g.line);
  const pill = (x, y, text, el, cls = 'b-elabel-bg') => {
    const runs = inlineRuns(fillPlaceholders(text, el)), plain = labelPlain(text, el), lw = measure(plain, 12) + 10;
    const deco = `${s.underline ? ' text-decoration="underline"' : ''}`;
    return `<rect class="${cls}" x="${r2(x - lw / 2)}" y="${r2(y - 10)}" width="${r2(lw)}" height="20" rx="4"/><text class="b-text" x="${r2(x)}" y="${r2(y + 4)}" text-anchor="middle" font-size="12"${deco}>${runs ? runsSvg(runs, link) : esc(plain)}</text>`;
  };
  let labels = e.label ? pill(g.mid[0], g.mid[1], e.label, e, link === 'data' ? 'b-elabel-bg b-elabel-mid' : 'b-elabel-bg') : '';
  if (g.line && g.line.length > 1) {
    const len = g.line.slice(1).reduce((t, p, i) => t + Math.hypot(p[0] - g.line[i][0], p[1] - g.line[i][1]), 0) || 1;
    for (const [key, at] of [['startLabel', Math.min(0.4, 26 / len)], ['endLabel', 1 - Math.min(0.4, 26 / len)]]) {
      const text = e.data?.[key]; if (text == null || String(text) === '') continue;
      const q = pointAlong(g.line, at); // off the line, on its left side as it is travelled
      labels += pill(q.x + q.dy * 14, q.y - q.dx * 14, String(text), e);
    }
  }
  return { d: g.d, labels, flow: !!s.flow };
}

/** the "+N" a collapsed container shows (inside its group, which is translated to the container's corner) */
export function countBadge(n) {
  const t = `+${n.hiddenCount}`, w = 12 + t.length * 7;
  return `<g class="b-count" transform="translate(${r2(n.w - w - 6)},${r2((n.h - 20) / 2)})"><rect width="${w}" height="20" rx="10"/><text x="${r2(w / 2)}" y="14" text-anchor="middle" font-size="11">${esc(t)}</text></g>`;
}
/** a shape's review status (data `status`: Draft, In review, Approved, Blocked) as a pill on its top edge */
export function statusBadge(n) {
  const s = statusOf(n.data?.status); if (!s) return '';
  const w = 14 + s.length * 6.2;
  return `<g class="b-status b-status-${s.toLowerCase().replace(/\s+/g, '-')}" transform="translate(8,-8)"><title>${esc(s)}</title><rect width="${r2(w)}" height="16" rx="8"/><text x="${r2(w / 2)}" y="11.5" text-anchor="middle" font-size="10">${esc(s)}</text></g>`;
}
/** dot votes (data `votes`) as a count pill on the bottom edge, right side */
export function votesBadge(n) {
  const v = votesOf(n); if (!v) return '';
  const t = String(v), w = 14 + t.length * 7;
  return `<g class="b-votes" transform="translate(${r2(n.w - w - 8)},${r2(n.h - 8)})"><title>${v} ${v === 1 ? 'vote' : 'votes'}</title><rect width="${r2(w)}" height="16" rx="8"/><text x="${r2(w / 2)}" y="11.5" text-anchor="middle" font-size="10">${t}</text></g>`;
}
/** an image or pen stroke; `href` is where the picture is loaded from (the file's relative path by default) */
export function drawingSvg(d, href = d.src) {
  if (d.kind === 'image') return `<image class="b-image" href="${esc(href)}" x="${r2(d.x)}" y="${r2(d.y)}" width="${r2(d.w)}" height="${r2(d.h)}" preserveAspectRatio="xMidYMid meet"/>`;
  const s = cleanStyle(d.style);
  const vars = esc([s.stroke && `--b-stroke:${s.stroke}`, s.width && `--b-sw:${s.width}`, s.opacity && `opacity:${s.opacity}`].filter(Boolean).join(';'));
  return `<path class="b-pen" transform="translate(${r2(d.x)},${r2(d.y)})" d="${esc(d.src)}"${vars ? ` style="${vars}"` : ''}/>`;
}
/** does a `when key op value` rule fit this shape? A data key that is missing never matches; `connections` is the shape's connector count */
export function whenMatches(model, el, { key, op, value }) {
  if (el.from != null) return false; // connectors are not matched
  let have;
  if (key === 'connections') have = (model.connections || connectionCounts(model.edges || [])).get(el.id) || 0;
  else have = Object.hasOwn(el.data || {}, key) ? el.data[key] : undefined;
  if (have == null) return false;
  const a = String(have).trim(), b = String(value).trim(), na = a === '' ? NaN : Number(a), nb = b === '' ? NaN : Number(b), num = Number.isFinite(na) && Number.isFinite(nb);
  if (op === '=' || op === '!=') return (num ? na === nb : a.toLowerCase() === b.toLowerCase()) === (op === '=');
  if (!num) return false;
  return op === '>' ? na > nb : op === '<' ? na < nb : op === '>=' ? na >= nb : na <= nb;
}
/** style of a shape or connector: rules (by tag, or `when`) in file order first, then its own; only drawable values (see cleanStyle) */
export function effectiveStyle(model, el) {
  const out = {};
  for (const r of model.rules || []) if (r.when ? whenMatches(model, el, r.when) : r.match.startsWith('#') && (el.tags || []).includes(r.match.slice(1))) Object.assign(out, r.style);
  return cleanStyle(Object.assign(out, el.style || {}));
}

/** the long description: every shape and connector with its label, readable by a screen reader */
export function describeForReaders(model) {
  const label = (n) => (n.label && n.label !== n.id ? `“${n.label.replace(/\n/g, ' ')}”` : n.id);
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  const shapes = model.nodes.map((n) => `${label(n)} (${n.shape}${n.parent ? `, in ${label(byId.get(n.parent) || { id: n.parent })}` : ''}${n.hiddenCount ? `, collapsed with ${n.hiddenCount} shape${n.hiddenCount === 1 ? '' : 's'} inside` : ''})`);
  const edges = model.edges.map((e) => `${label(byId.get(e.from) || { id: e.from })} to ${label(byId.get(e.to) || { id: e.to })}${e.label ? ` “${e.label}”` : ''}`);
  return `${model.nodes.length} shape${model.nodes.length === 1 ? '' : 's'}: ${shapes.join('; ') || 'none'}. ${model.edges.length} connector${model.edges.length === 1 ? '' : 's'}: ${edges.join('; ') || 'none'}.`;
}

export const THEMES = {
  light: { bg: '#ffffff', ink: '#1c1c1c', muted: '#6e6e6e', fill: '#ffffff', container: 'rgba(0,0,0,.025)', cstroke: '#9a9a9a', labelBg: '#ffffff' },
  dark: { bg: '#161616', ink: '#e8e8e8', muted: '#9a9a9a', fill: '#232323', container: 'rgba(255,255,255,.04)', cstroke: '#6e6e6e', labelBg: '#161616' },
};
function css(t) {
  return `.b-status text{font-family:sans-serif;font-weight:600}.b-status-draft rect{fill:${t.bg};stroke:${t.muted};stroke-dasharray:3 2}.b-status-draft text{fill:${t.muted}}.b-status-in-review rect{fill:${t.muted}}.b-status-in-review text{fill:${t.bg}}.b-status-approved rect{fill:${t.ink}}.b-status-approved text{fill:${t.bg}}.b-status-blocked rect{fill:${t.bg};stroke:${t.ink};stroke-width:2}.b-status-blocked text{fill:${t.ink}}.b-votes rect{fill:${t.bg};stroke:${t.ink}}.b-votes text{fill:${t.ink};font-family:sans-serif;font-weight:600}.b-count rect{fill:${t.ink}}.b-count text{fill:${t.bg};font-family:sans-serif}.b-image-wait{fill:none;stroke:${t.muted};stroke-dasharray:4 3}.b-pen{fill:none;stroke:var(--b-stroke,${t.ink});stroke-width:var(--b-sw,2);stroke-linecap:round;stroke-linejoin:round}.b-shape{fill:${t.fill};stroke:var(--b-stroke,${t.ink});stroke-width:var(--b-sw,1.5)}.b-container{fill:${t.container};stroke:var(--b-stroke,${t.cstroke});stroke-width:var(--b-sw,1.2);stroke-dasharray:6 4}.b-line{fill:none;stroke:var(--b-stroke,${t.ink});stroke-width:var(--b-sw,1.5)}.b-dash{stroke-dasharray:6 4}.b-dot{stroke-dasharray:1.5 4;stroke-linecap:round}.b-dashed .b-shape,.b-dashed .b-line{stroke-dasharray:6 4}.b-dotted .b-shape{stroke-dasharray:1.5 4}.b-fill-ink{fill:var(--b-stroke,${t.ink})}.b-hit{fill:transparent}.b-text{fill:var(--b-text,${t.ink});font-family:-apple-system,"Segoe UI",system-ui,sans-serif}.b-muted{fill:${t.muted}}.b-mono{font-family:ui-monospace,"SF Mono",Consolas,monospace}.b-edge-line{fill:none;stroke:var(--b-stroke,${t.ink});stroke-width:var(--b-sw,1.5)}.b-elabel-bg{fill:${t.labelBg}}.bd-mk{fill:${t.ink};stroke:${t.ink}}.bd-mk-o{fill:${t.bg};stroke:${t.ink}}.bd-mk-line{fill:none;stroke:${t.ink}}`;
}
/** flowing connectors (style `flow`): a dash that travels along the line; none for a viewer who asked for less motion. Only in an export that has one */
export const FLOW_CSS = '@keyframes b-flow{to{stroke-dashoffset:-28}}@keyframes b-flow-dash{to{stroke-dashoffset:-20}}@keyframes b-flow-dot{to{stroke-dashoffset:-22}}.b-edge-line.b-flow:not(.b-dash):not(.b-dot){stroke-dasharray:8 6}.b-edge-line.b-flow{animation:b-flow 1.4s linear infinite}.b-edge-line.b-flow.b-dash{animation-name:b-flow-dash}.b-edge-line.b-flow.b-dot{animation-name:b-flow-dot}@media (prefers-reduced-motion:reduce){.b-edge-line.b-flow{animation:none}}';
/** hand-drawn look (render only, nothing is stored): a fixed-seed turbulence wobbles outlines and connectors, so the same board always draws the same lines */
export const SKETCH_FILTER = '<filter id="b-sketch" filterUnits="userSpaceOnUse" x="-100000" y="-100000" width="200000" height="200000"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="7" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="3.2" xChannelSelector="R" yChannelSelector="G"/></filter>';
export const SKETCH_CSS = '.b-sketch .b-shape,.b-sketch .b-container,.b-sketch .b-line,.b-sketch .b-edge-line,.b-sketch .b-pen{filter:url(#b-sketch);stroke-linecap:round;stroke-linejoin:round}';
export function markerDefs(pre = 'm') {
  const mk = (id, path, open, w = 12, h = 12, rx = 10, ry = 6) => ['e', 's'].map((d) => `<marker id="${pre}-${id}-${d}" viewBox="0 0 ${w} ${h}" refX="${rx}" refY="${ry}" markerWidth="${w}" markerHeight="${h}" markerUnits="userSpaceOnUse" orient="${d === 'e' ? 'auto' : 'auto-start-reverse'}"><path class="${open ? 'bd-mk-o' : 'bd-mk'}" d="${path}"/></marker>`).join('');
  return mk('arrow', 'M1,1 L11,6 L1,11 Z', false)
    + mk('open', 'M1,1 L11,6 L1,11', true).replace(/class="bd-mk-o"/g, 'class="bd-mk-line"')
    + mk('triangle', 'M1,1 L13,7 L1,13 Z', true, 14, 14, 13, 7)
    + mk('diamond', 'M1,6 L8,1 L15,6 L8,11 Z', false, 16, 12, 15, 6)
    + mk('diamondOpen', 'M1,6 L8,1 L15,6 L8,11 Z', true, 16, 12, 15, 6)
    + mk('circle', 'M6,2 A4,4 0 1 1 5.99,2 Z', false, 12, 12, 10, 6)
    + crowsFoot(mk);
}

/** the ER ends, drawn in strokes at the shape's edge (x = 20): a bar is one, a circle zero (on the line), a fork many */
function crowsFoot(mk) {
  const fork = 'M20,1 L9,6 L20,11 M9,6 H20', zero = (cx) => `<circle class="bd-mk-o" cx="${cx}" cy="6" r="3"/>`;
  const cf = (id, d, z) => mk(id, d, true, 20, 12, 20, 6).replace(/<path class="bd-mk-o"/g, `${z ? zero(z) : ''}<path class="bd-mk-line"`);
  return cf('one', 'M14,1 V11') + cf('onlyOne', 'M11,1 V11 M15,1 V11') + cf('zeroOne', 'M15,1 V11', 6)
    + cf('many', fork) + cf('oneMany', `M5,1 V11 ${fork}`) + cf('zeroMany', fork, 4);
}

/** the markup of one shape, as the canvas draws it (label wrapped with `measure`) */
export function nodeInner(n, style, measure = charWidth) {
  const s = style;
  let inner = shapeSvg({ ...n, style: s });
  const table = ['class', 'interface', 'table'].includes(n.shape);
  const fs = Number(s.size) || (n.shape === 'text' ? 15 : 13);
  const bold = !!s.bold || table;
  if (table) {
    const head = 30;
    inner += `<path class="b-line" d="M0,${head} H${n.w}"/>`;
    inner += n.shape === 'interface' ? `<text class="b-text" x="${r2(n.w / 2)}" y="12" text-anchor="middle" font-size="10">«interface»</text><text class="b-text" x="${r2(n.w / 2)}" y="25" text-anchor="middle" font-weight="600" font-size="${fs}">${esc(n.label)}</text>`
      : `<text class="b-text" x="${r2(n.w / 2)}" y="${head / 2 + 5}" text-anchor="middle" font-weight="600" font-size="${fs}">${esc(n.label)}</text>`;
    let y = head + 4;
    for (const l of n.body) {
      if (l.trim() === '--') { inner += `<path class="b-line" d="M0,${y + 2} H${n.w}"/>`; y += 8; continue; }
      if (n.shape === 'table') {
        const [name = '', type = '', ...rest] = l.trim().split(/\s+/); const key = rest.join(' ');
        inner += `<text class="b-text b-mono" x="8" y="${y + 15}" font-size="12">${key ? `<tspan font-weight="700" font-size="10">${esc(key)} </tspan>` : ''}${esc(name)}</text><text class="b-text b-muted b-mono" x="${r2(n.w - 8)}" y="${y + 15}" text-anchor="end" font-size="11">${esc(type)}</text>`;
      } else inner += `<text class="b-text b-mono" x="8" y="${y + 15}" font-size="12">${esc(l)}</text>`;
      y += 22;
    }
    return inner;
  }
  if (n.shape === 'note' && n.body.length) {
    const lb = labelBox(n);
    const lines = [n.label, ...n.body].flatMap((l, i) => wrapText(l, lb.w, fs, i === 0, measure).map((t) => [t, i === 0]));
    return inner + lines.map(([t, b], i) => `<text class="b-text" x="${r2(lb.x)}" y="${r2(lb.y + 14 + i * 19)}" font-size="${fs}"${b ? ' font-weight="600"' : ''}>${esc(t)}</text>`).join('');
  }
  if (!n.label || (['initial', 'final', 'fork'].includes(n.shape) && n.label === n.id)) return inner;
  const lb = labelBox(n);
  if (lb.vertical) return inner + `<text class="b-text" font-weight="600" font-size="${fs}" text-anchor="middle" transform="translate(${r2(lb.w / 2 + 5)},${r2(lb.h / 2)}) rotate(-90)">${esc(n.label)}</text>`;
  const size = lb.size || fs;
  return inner + labelText({ label: n.label, el: n, lb, fs, size, bold: bold || !!lb.bold, s, measure });
}
export function nodeVars(s) { return esc([s.stroke && `--b-stroke:${s.stroke}`, s.color && `--b-text:${s.color}`, s.width && `--b-sw:${s.width}`, s.opacity && `opacity:${s.opacity}`].filter(Boolean).join(";")); } // values are already clean (cleanStyle); escaped as well
export function nodeClass(n, s) { return ['b-node', s.dashed || s.line === 'dashed' ? 'b-dashed' : '', s.line === 'dotted' ? 'b-dotted' : '', CONTAINERS.includes(n.shape) ? 'b-is-container' : ''].filter(Boolean).join(' '); }

/** the bounding box of the drawn shapes (and connector waypoints) */
export function boardBounds(model, pad = 50) {
  const ns = model.nodes.filter((n) => n.x != null), ds = model.drawings || [];
  if (!ns.length && !ds.length) return { x: 0, y: 0, w: 200, h: 100 };
  const xs = [], ys = [];
  for (const n of ns) { xs.push(n.x, n.x + n.w); ys.push(n.y, n.y + n.h + (LABEL_BELOW.has(n.shape) ? 44 : 0)); }
  for (const e of model.edges) for (const [x, y] of e.via || []) { xs.push(x); ys.push(y); }
  for (const d of ds) { const b = drawingBox(d); xs.push(b.x, b.x + b.w); ys.push(b.y, b.y + b.h); }
  const x0 = Math.min(...xs) - pad, y0 = Math.min(...ys) - pad;
  return { x: x0, y: y0, w: Math.max(...xs) + pad - x0, h: Math.max(...ys) + pad + 20 - y0 };
}

/** the bounds grown to hold what is drawn past the shapes: connector labels, and a shape label wider than its shape */
function labelBounds(b, nodes, edges, by, m, measure, pad = 20) {
  let x0 = b.x, y0 = b.y, x1 = b.x + b.w, y1 = b.y + b.h;
  const grow = (a, c, d, e) => { x0 = Math.min(x0, a - pad); y0 = Math.min(y0, c - pad); x1 = Math.max(x1, d + pad); y1 = Math.max(y1, e + pad); };
  for (const n of nodes) {
    if (!n.label || n.x == null || ['class', 'interface', 'table'].includes(n.shape)) continue;
    const s = effectiveStyle(m, n), fs = Number(s.size) || 13;
    // a label below the shape (LABEL_BELOW): its lines at its size, under the shape, as labelBox places them
    if (LABEL_BELOW.has(n.shape)) {
      if (['initial', 'final', 'fork'].includes(n.shape) && n.label === n.id) continue;
      const lb = labelBox(n), lines = wrapText(labelPlain(n.label, n), Math.max(20, lb.w), fs, !!s.bold, measure);
      const w2 = Math.max(...lines.map((l) => measure(l, fs, !!s.bold))) / 2, cx = n.x + n.w / 2;
      grow(cx - w2, n.y, cx + w2, n.y + lb.y + lines.length * fs * 1.3);
      continue;
    }
    const wide = Math.max(...wrapText(labelPlain(n.label, n), Math.max(20, n.w - 12), fs, !!s.bold, measure).map((l) => measure(l, fs, !!s.bold)));
    if (wide > n.w) grow(n.x + n.w / 2 - wide / 2, n.y, n.x + n.w / 2 + wide / 2, n.y + n.h);
    const th = wrapText(labelPlain(n.label, n), Math.max(20, labelBox(n).w), fs, !!s.bold, measure).length * fs * 1.3; // many lines run past the shape: the export grows to hold them
    if (th > n.h) grow(n.x, n.y + n.h / 2 - th / 2, n.x + n.w, n.y + n.h / 2 + th / 2);
  }
  for (const e of edges) {
    const a = by.get(e.from), c = by.get(e.to);
    if (!(e.label || e.data?.startLabel || e.data?.endLabel) || !a || !c || a.x == null || c.x == null) continue;
    const { mid, line } = edgePath(a, c, { ...e, style: effectiveStyle(m, e) }, nodes.filter((n) => !CONTAINERS.includes(n.shape)));
    if (e.label) { const lw = measure(labelPlain(e.label, e), 12) + 10; grow(mid[0] - lw / 2, mid[1] - 10, mid[0] + lw / 2, mid[1] + 10); }
    const llen = line?.length > 1 ? line.slice(1).reduce((t, p, i) => t + Math.hypot(p[0] - line[i][0], p[1] - line[i][1]), 0) || 1 : 1, endAt = Math.min(0.4, 26 / llen);
    for (const [k, at] of [['startLabel', endAt], ['endLabel', 1 - endAt]]) if (e.data?.[k] && line?.length > 1) { const q = pointAlong(line, at), lw = measure(labelPlain(String(e.data[k]), e), 12) + 10; grow(q.x + q.dy * 14 - lw / 2, q.y - q.dx * 14 - 10, q.x + q.dy * 14 + lw / 2, q.y - q.dx * 14 + 10); }
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * Render a board model to a standalone SVG string.
 * opts: { sketch (hand-drawn look), theme: 'light'|'dark', title, description, source (the .board.md text to embed), ids (only these shapes and
 * the connectors between them), region {x,y,w,h}, scale, measure, maxSize (largest side in px) }
 */
export function renderBoardSvg(model, opts = {}) {
  model = withoutHiddenLayers(model); // a hidden layer is not drawn, so it is not exported either
  const m = { ...model, nodes: model.nodes.map((n) => ({ ...n })), edges: model.edges.map((e) => ({ ...e })) };
  if (m.nodes.some((n) => n.x == null || n.y == null)) autoLayout(m);
  const parentOf = new Map(m.nodes.map((n) => [n.id, n.parent]));
  const edges0 = m.edges.slice();
  const hidden = applyCollapse(m); // collapsed containers: drawn small, what is in them left out
  m.directives = reanchor(m.directives || [], edges0, m.edges);
  const bars = applySequence(m), sq = opts.ids?.length ? { under: '', over: '', boxes: [] } : seqSvg(m); // messages between lifelines, their activation bars, fragment frames and numbers
  let nodes = m.nodes, edges = m.edges;
  const drawings = opts.ids?.length ? [] : m.drawings || []; // images and pen strokes, on top (not part of a selection by ids)
  // a hidden shape stands for its collapsed container
  if (opts.ids?.length) { const keep = new Set(opts.ids.map((id) => { let v = id; while (hidden?.has(v) && parentOf.get(v)) v = parentOf.get(v); return v; })); nodes = nodes.filter((n) => keep.has(n.id) || (n.parent && keep.has(n.parent))); const ids = new Set(nodes.map((n) => n.id)); edges = edges.filter((e) => ids.has(e.from) && ids.has(e.to)); }
  const theme = THEMES[opts.theme] || THEMES.light;
  const by = new Map(nodes.map((n) => [n.id, n]));
  const measure = opts.measure || charWidth;
  const b = opts.region || labelBounds(boardBounds({ nodes, edges, drawings: [...drawings, ...sq.boxes.map((x) => ({ ...x, kind: 'image' }))] }), nodes, edges, by, m, measure);
  const scale = opts.scale || 1;
  let W = b.w * scale, H = b.h * scale;
  if (opts.maxSize && Math.max(W, H) > opts.maxSize) { const k = opts.maxSize / Math.max(W, H); W *= k; H *= k; }
  const title = opts.title ?? model.title ?? '';
  const desc = opts.description || describeForReaders({ nodes, edges });
  const drawNode = (n) => { const s = effectiveStyle(m, n); const cs = customSvgSrc(n); return `<g class="${nodeClass(n, s)}" transform="translate(${r2(n.x)},${r2(n.y)})"${nodeVars(s) ? ` style="${nodeVars(s)}"` : ''}>${titleTag(n)}${nodeInner(cs ? { ...n, href: opts.images ? (opts.images.get(cs) ?? '') : cs } : n, s, measure)}${n.hiddenCount ? countBadge(n) : ''}${statusBadge(n)}${votesBadge(n)}</g>`; };
  const obstacles = nodes.filter((n) => !CONTAINERS.includes(n.shape)); // connectors are routed around the shapes
  const prior = []; // the lines of the connectors drawn so far, for line jumps
  const drawEdge = (e) => {
    const a = by.get(e.from), c = by.get(e.to); if (!a || !c) return '';
    const s = effectiveStyle(m, e);
    const p = edgeParts(e, a, c, s, obstacles, prior, measure);
    const vars = esc([s.stroke && `--b-stroke:${s.stroke}`, s.width && `--b-sw:${s.width}`].filter(Boolean).join(';'));
    return `<g class="b-edge"${vars ? ` style="${vars}"` : ''}>${titleTag(e)}<path class="b-edge-line${(s.line || e.line) === 'dashed' ? ' b-dash' : (s.line || e.line) === 'dotted' ? ' b-dot' : ''}${p.flow ? ' b-flow' : ''}" d="${p.d}"${e.start ? ` marker-start="url(#m-${esc(e.start)}-s)"` : ''}${e.end ? ` marker-end="url(#m-${esc(e.end)}-e)"` : ''}/>${p.labels}</g>`;
  };
  const meta = opts.source != null ? `<metadata><folio:board xmlns:folio="${SOURCE_NS}" version="1"><![CDATA[${String(opts.source).replace(/]]>/g, ']]]]><![CDATA[>')}]]></folio:board></metadata>` : '';
  return `<svg xmlns="${NS}" viewBox="${r2(b.x)} ${r2(b.y)} ${r2(b.w)} ${r2(b.h)}" width="${Math.round(W)}" height="${Math.round(H)}" ${opts.sketch ? ' class="b-sketch"' : ''} role="img" aria-labelledby="board-title board-desc">`
    + `<title id="board-title">${esc(title || 'Board')}</title><desc id="board-desc">${esc(desc)}</desc>${meta}`
    + `<style>${css(theme)}${edges.some((e) => effectiveStyle(m, e).flow) ? FLOW_CSS : ''}${opts.sketch ? SKETCH_CSS : ''}</style><defs>${markerDefs()}${opts.sketch ? SKETCH_FILTER : ''}</defs>`
    + `<rect x="${r2(b.x)}" y="${r2(b.y)}" width="${r2(b.w)}" height="${r2(b.h)}" fill="${theme.bg}"/>`
    + `<g>${nodes.filter((n) => CONTAINERS.includes(n.shape)).map(drawNode).join('')}${sq.under}</g>`
    + `<g>${edges.map(drawEdge).join('')}</g>`
    + `<g>${nodes.filter((n) => !CONTAINERS.includes(n.shape)).map(drawNode).join('')}${bars.filter((x) => by.has(x.id)).map((x) => `<rect class="b-shape" x="${r2(x.x)}" y="${r2(x.y)}" width="${r2(x.w)}" height="${r2(x.h)}"/>`).join('')}${sq.over}</g>`
    + (drawings.length ? `<g>${drawings.map((d) => drawingSvg(d, opts.images?.get(d.src) ?? d.src)).join('')}</g>` : '') + '</svg>';
}

/** the board source embedded in an exported SVG, or null */
export function sourceFromSvg(svg) {
  // read the element's CDATA sections in order: a board text may itself hold "</folio:board>" or "]]>" (split across
  // sections on export), and only a closing tag outside CDATA ends the element
  const s = String(svg), open = /<folio:board\b[^>]*>/.exec(s);
  if (!open) return null;
  let i = open.index + open[0].length, out = '';
  for (;;) {
    if (s.startsWith('<![CDATA[', i)) { const end = s.indexOf(']]>', i + 9); if (end < 0) return null; out += s.slice(i + 9, end); i = end + 3; continue; }
    if (s.startsWith('</folio:board>', i)) return out;
    const next = s.indexOf('<', i); if (next < 0) return null;
    out += s.slice(i, next).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&'); i = next;
    if (!s.startsWith('<![CDATA[', i) && !s.startsWith('</folio:board>', i)) return null;
  }
}

/* ---------- PNG text chunks ---------- */
let CRC;
function crc32(bytes) {
  if (!CRC) { CRC = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } }
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const SIG = [137, 80, 78, 71, 13, 10, 26, 10];
const isPng = (u8) => SIG.every((v, i) => u8[i] === v);
/** add (or replace) an uncompressed iTXt chunk before IEND */
export function pngWithText(bytes, key, text) {
  const u8 = new Uint8Array(bytes);
  if (!isPng(u8)) throw new Error('Not a PNG file');
  const enc = new TextEncoder();
  const data = new Uint8Array([...enc.encode(key), 0, 0, 0, 0, 0, ...enc.encode(text)]);
  const chunks = []; let p = 8;
  while (p < u8.length) {
    const len = new DataView(u8.buffer, u8.byteOffset + p, 4).getUint32(0);
    const type = String.fromCharCode(...u8.slice(p + 4, p + 8));
    const end = p + 12 + len;
    const isOurs = type === 'iTXt' && new TextDecoder().decode(u8.slice(p + 8, p + 8 + Math.min(len, key.length + 1))) === key + '\0';
    if (type === 'IEND') {
      const head = new Uint8Array(8); new DataView(head.buffer).setUint32(0, data.length); head.set(enc.encode('iTXt'), 4);
      const body = new Uint8Array([...head.slice(4), ...data]);
      const crc = new Uint8Array(4); new DataView(crc.buffer).setUint32(0, crc32(body));
      chunks.push(head, data, crc);
    }
    if (!isOurs) chunks.push(u8.slice(p, end));
    p = end;
    if (type === 'IEND') break;
  }
  const out = new Uint8Array(8 + chunks.reduce((s, c) => s + c.length, 0));
  out.set(SIG, 0); let o = 8; for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}
/** the text of an iTXt or tEXt chunk with this keyword, or null */
export function pngText(bytes, key = PNG_KEY) {
  const u8 = new Uint8Array(bytes);
  if (!isPng(u8)) return null;
  let p = 8; const dec = new TextDecoder();
  while (p + 8 <= u8.length) {
    const len = new DataView(u8.buffer, u8.byteOffset + p, 4).getUint32(0);
    const type = String.fromCharCode(...u8.slice(p + 4, p + 8));
    const d = u8.slice(p + 8, p + 8 + len);
    if (type === 'iTXt' || type === 'tEXt') {
      const z = d.indexOf(0);
      if (dec.decode(d.slice(0, z)) === key) {
        if (type === 'tEXt') return dec.decode(d.slice(z + 1));
        if (d[z + 1] !== 0) return null; // compressed: not written by Folio
        let q = z + 3; q = d.indexOf(0, q) + 1; q = d.indexOf(0, q) + 1; // language tag, translated keyword
        return dec.decode(d.slice(q));
      }
    }
    if (type === 'IEND') break;
    p += 12 + len;
  }
  return null;
}
