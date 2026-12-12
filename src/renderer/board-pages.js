// Folio — several pages in one board file. The first page is the file as before (front matter, `board` block, view,
// notes); every further page is a section that starts with `## Page: Name` and holds its own `board` block, view and
// notes. A page is read and written as a board file of its own (board-doc.js), so nothing else changes; the pieces
// always join back to the exact bytes they were split from.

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

/** the index of the page called `name` (null: the first page), else `fallback` kept inside the pages */
export function pageIndex(pages, name, fallback = 0) {
  const i = pages.findIndex((p) => p.name === name);
  return i >= 0 ? i : Math.max(0, Math.min(fallback, pages.length - 1));
}

/** the number of lines before page `i` (a line number in the file is that plus one in the page) */
export const pageLineOffset = (pages, i) => pages.slice(0, i).reduce((n, p) => n + (p.text.match(/\n/g) || []).length, 0);
