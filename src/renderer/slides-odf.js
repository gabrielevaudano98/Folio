// Folio — OpenDocument presentations and templates (.odp, .otp) to a slides-md template.
// Reads styles.xml and content.xml with a small tolerant parser (no DTD, no entities beyond the five, no network):
// master pages become masters with placeholders and backgrounds, drawing styles give the colours and fonts,
// one sample slide per master. Anything else is listed in the report.
import { SIZES } from './slides-core.js';
import { loadPackage, scanPackage, readText } from './slides-package.js';

const unxml = (s) =>
  String(s ?? '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Math.min(parseInt(n, 16) || 32, 0x10ffff)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(+n, 0x10ffff)))
    .replace(/&amp;/g, '&');
const round = (n) => Math.round(n * 10) / 10;

/** a tiny XML tree: {tag, a, kids, text}; refuses a DOCTYPE and nesting deeper than 200 */
export function parseXml(xml) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('This file uses an XML feature Folio does not read, so it was not imported.');
  const root = { tag: '#root', a: {}, kids: [], text: '' }; const stack = [root]; let nodes = 0;
  for (const m of xml.matchAll(/<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g)) {
    const top = stack[stack.length - 1];
    if (++nodes > 1500000) throw new Error('This file has too many elements to import safely.');
    if (m[1] !== undefined) { top.kids.push({ tag: '#text', text: m[1] }); continue; }
    if (m[6] !== undefined) { top.kids.push({ tag: '#text', text: unxml(m[6]) }); continue; }
    if (!m[3]) continue;
    if (m[2]) { if (stack.length > 1) stack.pop(); continue; }
    const a = {}; for (const x of m[4].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) a[x[1]] = unxml(x[2] ?? x[3]);
    const node = { tag: m[3], a, kids: [] }; top.kids.push(node);
    if (!m[5]) { if (stack.length > 200) throw new Error('This file is nested too deeply to import.'); stack.push(node); }
  }
  return root;
}
const walk = (n, f) => { for (const k of n.kids || []) { if (k.tag !== '#text') { f(k); walk(k, f); } } };
const all = (n, tag) => { const out = []; walk(n, (k) => { if (k.tag === tag) out.push(k); }); return out; };
const first = (n, tag) => all(n, tag)[0];
const textOf = (n) => (n.tag === '#text' ? n.text : n.tag === 'text:s' ? ' '.repeat(Math.min(+n.a['text:c'] || 1, 50)) : n.tag === 'text:tab' ? '\t' : n.tag === 'text:line-break' ? ' ' : (n.kids || []).map(textOf).join(''));
const UNIT = { cm: 96 / 2.54, mm: 96 / 25.4, in: 96, pt: 96 / 72, px: 1 };
/** an ODF length ("2.5cm") in CSS px */
export const len = (v) => { const m = String(v || '').match(/^(-?[\d.]+)\s*(cm|mm|in|pt|px)$/); return m ? +m[1] * UNIT[m[2]] : null; };
const hex = (v) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v.toLowerCase() : null);
const q = (v) => { const t = String(v).replace(/[\r\n\u2028\u2029]+/g, ' '); return /[\s"]/.test(t) ? `"${t.replace(/"/g, "'")}"` : t; };
const attrs = (o) => Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '' && !Number.isNaN(v)).map(([k, v]) => `${k}=${q(v)}`).join(' ');
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'layout';
// literal text stays literal: Markdown and HTML-comment characters are backslash-escaped in one linear pass (no `<!--`, `-->` or `![` survives)
const safeText = (s) => String(s).replace(/[\r\n]+/g, ' ').trim().replace(/[\\`*_[\]<>#|~!]/g, '\\$&').replace(/^(\d+)([.)])(?=\s|$)/, '$1\\$2').replace(/^([-+])(?=\s|$)/, '\\$1').replace(/^(?:-{3,}|={2,})$/, (m) => m.replace(/./g, '\\$&'));

export async function importOdf(buf, { name = 'Presentation', saveAsset, onReport } = {}) {
  const zip = await loadPackage(buf);
  const mime = (await zip.file('mimetype')?.async('string')) || '';
  if (!/^application\/vnd\.oasis\.opendocument\.presentation(-template)?$/.test(mime.trim())) throw new Error('This file is not an OpenDocument presentation.');
  const report = await scanPackage(zip, 'odf');
  const stylesX = parseXml((await readText(zip, 'styles.xml')) || '<x/>');
  const contentX = parseXml((await readText(zip, 'content.xml')) || '<x/>');
  // style tables from both files
  const styles = Object.create(null);
  for (const root of [stylesX, contentX]) for (const s of all(root, 'style:style')) styles[s.a['style:name']] = s;
  const prop = (st, tag, key, depth = 0) => { if (!st || depth > 5) return undefined; const p = first(st, tag); const v = p?.a[key]; return v !== undefined ? v : prop(styles[st.a['style:parent-style-name']], tag, key, depth + 1); };
  const faces = Object.create(null); for (const f of all(stylesX, 'style:font-face')) if (f.a['style:name'] && f.a['svg:font-family']) faces[f.a['style:name']] = f.a['svg:font-family'];
  const fontOf = (st) => { const f = prop(st, 'style:text-properties', 'fo:font-family') || faces[prop(st, 'style:text-properties', 'style:font-name')] || prop(st, 'style:text-properties', 'style:font-name'); return f ? f.replace(/['"]/g, '').trim() : null; };
  const fillOf = (st) => { const gp = prop(st, 'style:drawing-page-properties', 'draw:fill'); const c = prop(st, 'style:drawing-page-properties', 'draw:fill-color') || prop(st, 'style:drawing-page-properties', 'draw:background-color'); return gp === 'none' ? null : hex(c); };

  // page size → nearest Folio size
  const pl = first(stylesX, 'style:page-layout-properties');
  const pw = len(pl?.a['fo:page-width']) || 1280, ph = len(pl?.a['fo:page-height']) || 720;
  const sizeName = Object.entries(SIZES).sort((a, b) => Math.abs(a[1][0] / a[1][1] - pw / ph) - Math.abs(b[1][0] / b[1][1] - pw / ph))[0][0];
  const k = SIZES[sizeName][0] / pw;

  const masters = all(stylesX, 'style:master-page');
  const tokens = {};
  const m0 = masters[0];
  const m0style = m0 && styles[m0.a['draw:style-name']];
  tokens.paper = fillOf(m0style) || null;
  // presentation styles named like the standard ones give ink, heading and body fonts
  const pres = (n) => Object.values(styles).find((s) => s.a['style:family'] === 'presentation' && new RegExp(`(^|-)${n}$`, "i").test(s.a['style:name'] || ''));
  const titleSt = pres('title'), outlineSt = pres('outline1') || pres('outline');
  tokens.ink = hex(prop(outlineSt, 'style:text-properties', 'fo:color')) || hex(prop(titleSt, 'style:text-properties', 'fo:color'));
  tokens['heading-font'] = fontOf(titleSt); tokens['body-font'] = fontOf(outlineSt);
  const acc = Object.values(styles).filter((s) => s.a['style:family'] === 'graphic').map((s) => hex(prop(s, 'style:graphic-properties', 'draw:fill-color'))).find(Boolean);
  tokens.accent = acc || null;
  for (const kk of Object.keys(tokens)) if (!tokens[kk]) delete tokens[kk];

  let assetN = 0;
  const saved = new Map(); // one saved copy per picture, however many frames use it
  const picture = async (frame) => {
    const img = first(frame, 'draw:image'); const href = img?.a['xlink:href'];
    if (!href) return null;
    if (saved.has(href)) return saved.get(href);
    const out = await savePicture(href); saved.set(href, out); return out;
  };
  const savePicture = async (href) => {
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) && !/^data:/i.test(href)) { if (!report.includes('Pictures from outside links were not fetched.')) report.push('Pictures from outside links were not fetched.'); return null; }
    const f = zip.file(href.replace(/^\.\//, '')); if (!f || /\.\./.test(href)) return null;
    const ext = (href.match(/\.(png|jpe?g|gif|webp|bmp)$/i) || [])[1]?.toLowerCase(); if (!ext) { report.push(`A picture of an unsupported type (${href.split('/').pop()}) was left out.`); return null; }
    return saveAsset ? saveAsset(`template-${++assetN}.${ext}`, new Uint8Array(await f.async('uint8array'))) : null;
  };
  const geo = (n) => ({ x: round((len(n.a['svg:x']) || 0) * k), y: round((len(n.a['svg:y']) || 0) * k), w: round((len(n.a['svg:width']) || 0) * k), h: round((len(n.a['svg:height']) || 0) * k) });
  const paras = (n) => { const out = []; walk(n, (k) => { if (k.tag === 'text:p' || k.tag === 'text:h') out.push(k); }); return out.map((p) => safeText(textOf(p))).filter(Boolean); };
  const ROLE = { title: 'title', subtitle: 'subtitle', outline: 'body', text: 'body' };
  const SKIP = new Set(['date-time', 'footer', 'page-number', 'header']);
  let unsupported = 0;

  const shapes = async (container, { master }) => {
    const out = [];
    for (const n of container.kids || []) {
      if (!n.tag.startsWith('draw:') && !n.tag.startsWith('presentation:')) continue;
      const cls = n.a['presentation:class'];
      if (SKIP.has(cls)) continue;
      if (n.tag === 'draw:frame') {
        const g = geo(n);
        if (cls && ROLE[cls]) {
          const st = styles[n.a['presentation:style-name']];
          const size = len(prop(st, 'style:text-properties', 'fo:font-size')); const size2 = size ? round(size * k) : undefined;
          const align = { center: 'center', end: 'right', right: 'right' }[prop(st, 'style:paragraph-properties', 'fo:text-align')];
          const valign = { middle: 'middle', bottom: 'bottom' }[prop(st, 'style:graphic-properties', 'draw:textarea-vertical-align')];
          const role = ROLE[cls];
          if (master) out.push(`::: box ${attrs({ placeholder: role, ...g, size: size2, align, valign })}\n${role === 'title' ? '## Slide title' : role === 'subtitle' ? 'Slide subtitle' : '- Body text'}\n:::`);
          else { const t = paras(n); if (t.length) out.push(role === 'title' ? `# ${t.join(' ')}` : role === 'subtitle' ? t.join('\n\n') : t.map((x) => `- ${x}`).join('\n')); }
          continue;
        }
        if (first(n, 'draw:image')) { const src = await picture(n); if (src) out.push(`::: box ${attrs(g)}\n![](${src})\n:::`); continue; }
        const t = paras(n);
        if (t.length) { out.push(`::: box ${attrs(g)}\n${t.join('\n\n')}\n:::`); continue; }
        unsupported++; continue;
      }
      if (n.tag === 'draw:rect' || n.tag === 'draw:custom-shape' || n.tag === 'draw:ellipse') {
        const g = geo(n); const st = styles[n.a['draw:style-name']];
        const fill = hex(prop(st, 'style:graphic-properties', 'draw:fill-color'));
        const t = paras(n);
        const head = `::: ${n.tag === 'draw:ellipse' ? 'shape' : 'box'} ${attrs({ ...(n.tag === 'draw:ellipse' ? { type: 'ellipse' } : {}), ...g, fill })}`;
        out.push(`${head}\n${t.join('\n\n')}${t.length ? '\n' : ''}:::`);
        continue;
      }
      unsupported++;
    }
    return out;
  };

  const bgOf = async (st) => {
    const fill = prop(st, 'style:drawing-page-properties', 'draw:fill');
    if (fill === 'bitmap') { report.push('A picture or gradient background was left out.'); return []; }
    if (fill === 'gradient') { report.push('A gradient background was replaced by a plain colour.'); }
    const c = fillOf(st); return c && c !== tokens.paper ? [`<!-- _backgroundColor: ${c} -->`] : [];
  };

  const blocks = [], used = [];
  for (const mp of masters) {
    const mname = mp.a['style:name'] || 'Layout'; let key = slug(mname); for (let i = 2; used.some((u) => u.key === key); i++) key = `${slug(mname)}-${i}`;
    const lines = [`<!-- master: ${key} only -->`, ...(await bgOf(styles[mp.a['draw:style-name']])), `## Master: ${safeText(mp.a['style:display-name'] || mname)}`, ...(await shapes(mp, { master: true }))];
    // the layout of a slide page that uses this master supplies placeholders when the master page has none
    blocks.push(lines.join('\n\n')); used.push({ key, mp });
  }
  // sample slides: one per master, from the first slide that uses it (an .otp has its own, or none)
  const pages = all(contentX, 'draw:page'); const slides = [];
  for (const used1 of used) {
    const pg = pages.find((p) => p.a['draw:master-page-name'] === used1.mp.a['style:name']);
    const lines = [`<!-- layout: ${used1.key} -->`];
    const body = pg ? await shapes(pg, { master: false }) : [];
    if (!body.some((l) => l.startsWith('# '))) body.unshift(`# ${safeText(used1.mp.a['style:display-name'] || used1.mp.a['style:name'] || 'Layout')}`);
    slides.push([...lines, ...body].join('\n\n'));
  }
  if (!masters.length) throw new Error('This file has no slide layouts to import.');
  if (unsupported) report.push(`${unsupported} drawing object${unsupported === 1 ? '' : 's'} (lines, groups, charts or similar) were left out.`);
  report.push('Animations and transitions were not imported.');
  onReport?.(report);

  const fm = ['marp: true', `template-name: ${q(name)}`, `template-description: ${q(`Imported from ${name}`)}`, 'theme: folio'];
  if (sizeName !== '16:9') fm.push(`size: ${sizeName}`);
  for (const [kk, v] of Object.entries(tokens)) fm.push(`${kk}: ${v.startsWith('#') ? `"${v}"` : q(v)}`);
  fm.push('paginate: true');
  return `---\n${fm.join('\n')}\n---\n\n${[...blocks, ...slides].join('\n\n---\n\n')}\n`;
}
