// Folio — several pages in one board file. The first page is the file as before (front matter, `board` block, view,
// notes); every further page is a section that starts with `## Page: Name` and holds its own `board` block, view and
// notes. A page is read and written as a board file of its own (board-doc.js), so nothing else changes; the pieces
// always join back to the exact bytes they were split from.
import { parseBoardDoc, boardModel } from './board-doc.js';

/** a page heading: `## Page: Name` (outside a code fence) */
export const PAGE_HEAD = /^## Page:[ \t]*(\S.*?)[ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/**
 * Split a file into pages: [{ name, text }]. The first page has name null; `texts.join('')` is the file, byte for byte.
 * A heading inside a code fence or an HTML comment (the board's view) does not start a page.
 */
export function splitPages(text) {
  const src = String(text ?? '');
  const pages = [{ name: null, text: '' }];
  let fence = null, comment = false;
  for (const line of src.match(/[^\n]*\n|[^\n]+/g) || []) {
    const t = line.replace(/\r?\n$/, '');
    let head = null;
    if (fence) { const m = FENCE.exec(t); if (m && m[1][0] === fence[0] && m[1].length >= fence.length && !t.slice(m[0].length).trim()) fence = null; }
    else if (comment) { if (t.includes('-->') || t.includes('--!>')) comment = false; }
    else {
      const m = FENCE.exec(t);
      if (m) fence = m[1];
      else if (t.includes('<!--') && !/--!?>/.test(t.slice(t.indexOf('<!--') + 4))) comment = true;
      else head = PAGE_HEAD.exec(t);
    }
    if (head) pages.push({ name: head[1], text: line });
    else pages[pages.length - 1].text += line;
  }
  return pages;
}

export const joinPages = (pages) => pages.map((p) => (typeof p === 'string' ? p : p.text)).join('');

/** the file with a new empty page at the end, named `Page N` (the first number no page has) unless a name is given */
export function addPage(text, name) {
  const src = String(text ?? ''), pages = splitPages(src), used = new Set(pages.map((p) => p.name));
  let n = 2, title = String(name ?? '').replace(/\s+/g, ' ').trim();
  if (!title) { while (used.has(`Page ${n}`)) n++; title = `Page ${n}`; }
  else if (used.has(title)) throw new Error(`There is already a page called “${title}”`);
  const eol = /\r\n/.test(src) ? '\r\n' : '\n';
  const gap = !src ? '' : src.endsWith('\n') ? (src.endsWith('\n\n') ? '' : eol) : eol + eol;
  const out = `${src}${gap}## Page: ${title}${eol}${eol}\`\`\`board${eol}\`\`\`${eol}`;
  // a file that ends inside a code fence or a comment would swallow the heading
  if (splitPages(out).length !== pages.length + 1) throw new Error('The file ends inside a code block or a comment, so a page cannot be added after it');
  return out;
}

const pageNamed = (pages, name) => {
  const i = name == null ? -1 : pages.findIndex((p) => p.name === name);
  if (i < 0) throw new Error(name == null ? 'The first page has no heading, so it cannot be renamed or removed' : `There is no page called “${name}”`);
  if (pages.some((p, k) => k !== i && p.name === name)) throw new Error(`Two pages are called “${name}”: give one of them another name in the file first`);
  return i;
};

/** the file with the further page `name` called `to` (its heading line only; everything else stays byte for byte) */
export function renamePage(text, name, to) {
  const pages = splitPages(text), i = pageNamed(pages, name), title = String(to ?? '').replace(/\s+/g, ' ').trim();
  if (!title) throw new Error('A page needs a name');
  if (title === name) return text;
  if (pages.some((p) => p.name === title)) throw new Error(`There is already a page called “${title}”`);
  pages[i] = { name: title, text: pages[i].text.replace(/^## Page:.*?(\r?\n|$)/, (_, eol) => `## Page: ${title}${eol}`) };
  const out = joinPages(pages), back = splitPages(out);
  if (back.length !== pages.length || back[i].name !== title) throw new Error('That name cannot be used as a page heading');
  return out;
}

/** the file without the further page `name`; the text before it is left exactly as it was */
export function removePage(text, name) {
  const pages = splitPages(text), i = pageNamed(pages, name);
  pages.splice(i, 1);
  const out = joinPages(pages);
  if (splitPages(out).length !== pages.length) throw new Error('The page cannot be removed here: the text before it ends inside a code block or a comment');
  return out;
}

/** the index of the page called `name` (null: the first page), else `fallback` kept inside the pages */
export function pageIndex(pages, name, fallback = 0) {
  const i = pages.findIndex((p) => p.name === name);
  return i >= 0 ? i : Math.max(0, Math.min(fallback, pages.length - 1));
}

/** the number of lines before page `i` (a line number in the file is that plus one in the page) */
export const pageLineOffset = (pages, i) => pages.slice(0, i).reduce((n, p) => n + (p.text.match(/\n/g) || []).length, 0);

/** how a page is named to people and tools: the first page has no heading and is called "Page 1" */
export const pageLabel = (p) => p.name ?? 'Page 1';
const nameKey = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * The page a tool or link means: `name` (omitted: the first page; "Page 1" is the first page unless a page is called that).
 * Returns { pages, i, text, join(pageText) }: `join` is the whole file with that page replaced, every other byte as it was.
 */
export function pageSlice(text, name) {
  const pages = splitPages(text);
  let i = 0;
  if (name != null && String(name).trim() !== '') {
    const hits = pages.map((p, k) => (p.name != null && nameKey(p.name) === nameKey(name) ? k : -1)).filter((k) => k >= 0);
    if (hits.length > 1) throw new Error(`Two pages are called “${name}”; give one of them another name in the file first`);
    if (hits.length) i = hits[0];
    else if (nameKey(name) !== 'page 1') throw new Error(`There is no page called “${name}”; the pages are ${pages.map((p) => `“${pageLabel(p)}”`).join(', ')}`);
  }
  return { pages, i, text: pages[i].text, join: (t) => joinPages(pages.map((p, k) => (k === i ? t : p))) };
}

/** the ids a link can name on one page: shapes, connectors with an id, drawings */
const modelIds = (m) => [...m.nodes.map((n) => n.id), ...m.edges.map((e) => e.id).filter(Boolean), ...m.drawings.map((d) => d.id)];

/**
 * What a `[[Board#part]]` link can name in a whole file: the ids of the shapes, connectors and drawings on every page,
 * and (with two pages or more) the page names. `pages` keeps each page's parsed board and its line offset, for lint.
 */
export function boardTargets(text) {
  const pages = splitPages(text), ids = new Set(), names = new Set(), parsed = [];
  let offset = 0;
  for (const p of pages) {
    const doc = parseBoardDoc(p.text), model = boardModel(doc);
    for (const id of modelIds(model)) ids.add(id);
    parsed.push({ name: p.name, doc, model, offset }); offset += (p.text.match(/\n/g) || []).length;
  }
  if (pages.length > 1) for (const p of pages) names.add(nameKey(pageLabel(p)));
  return { ids, names, pages: parsed, has: (part) => ids.has(part) || names.has(nameKey(part)) };
}

/**
 * Where a `[[Board#part]]` link leads on the canvas: { i, id } with `i` the page index and `id` the shape, connector or drawing
 * to select (null for a page name), or null when nothing is named. `pages` is [{ name, text }] as splitPages gives it.
 */
export function partTarget(pages, part) {
  const key = String(part ?? '').trim();
  if (!key) return null;
  for (let i = 0; i < pages.length; i++) if (modelIds(boardModel(parseBoardDoc(pages[i].text))).includes(key)) return { i, id: key };
  if (pages.length < 2) return null;
  const hits = pages.map((p, k) => (p.name != null && nameKey(p.name) === nameKey(key) ? k : -1)).filter((k) => k >= 0);
  if (hits.length) return { i: hits[0], id: null };
  return nameKey(key) === 'page 1' ? { i: 0, id: null } : null; // as pageSlice: a page really called "Page 1" wins over the first page's label
}

/**
 * The page a reference draws: `[[Board#part]]` where part is a shape on some page (that page, the shape marked), else a page
 * name (that page), else the first page as before. Returns { text, part } for boardSvg.
 */
export function pageForPart(text, part) {
  const pages = splitPages(text);
  if (!part || pages.length < 2) return { text, part };
  for (const p of pages) if (modelIds(boardModel(parseBoardDoc(p.text))).includes(part)) return { text: p.text, part };
  try { const hit = pageSlice(text, part); return { text: hit.text, part: '' }; } catch { return { text: pages[0].text, part }; } // the same page naming as the tools
}
