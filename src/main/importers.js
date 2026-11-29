// Folio — pages from other apps' exports, read locally (no account, no network): WorkFlowy or any outliner (.opml),
// Evernote (.enex), Notion ("Markdown & CSV" .zip), Dropbox Paper and Quip (.md; their .docx and .html go through the
// Word/HTML import). The result is Markdown (or HTML the renderer converts); the app writes the files.
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const xmlText = (s) => String(s || '').replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m));
const attr = (tag, name) => { const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tag); return m ? xmlText(m[2] ?? m[3]) : null; };
const line = (s) => String(s || '').replace(/[\r\n]+/g, ' ').trim();
/** a file name for a page: no path characters, not empty, not too long */
export const pageName = (s, fallback = 'Untitled') => (line(s).replace(/[\\/:*?"<>|#^[\]]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 100).trim() || fallback);

/** OPML (WorkFlowy, Dynalist, any outliner) -> { name, markdown }: the outline as a nested list, notes under their item,
 *  completed items as done to-dos */
export function opmlToMarkdown(xml) {
  const src = String(xml || '');
  const title = xmlText(/<title>([\s\S]*?)<\/title>/i.exec(src)?.[1] || '').trim();
  const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(src)?.[1] ?? '';
  const out = []; let depth = 0;
  for (const m of body.matchAll(/<outline\b([^>]*?)(\/?)>|<\/outline>/gi)) {
    if (m[0][1] === '/') { depth = Math.max(0, depth - 1); continue; }
    const tag = m[1]; const text = line(attr(tag, 'text') ?? ''); const note = attr(tag, '_note');
    const done = attr(tag, '_complete') === 'true';
    const pad = '  '.repeat(depth);
    out.push(`${pad}- ${done ? '[x] ' : ''}${text}`);
    if (note) for (const l of note.split(/\r?\n/)) if (l.trim()) out.push(`${pad}  ${l.trim()}`);
    if (!m[2]) depth++;
  }
  const name = pageName(title, 'Outline');
  return { name, markdown: `# ${line(title) || name}\n\n${out.join('\n')}\n` };
}

/** ENEX (Evernote export) -> [{ name, html, created }]: each note's ENML as HTML (to-dos as checkboxes); attachments are
 *  not in the HTML (they are listed as a line saying so) */
export function enexNotes(xml) {
  const notes = [];
  for (const m of String(xml || '').matchAll(/<note>([\s\S]*?)<\/note>/gi)) {
    const n = m[1];
    const title = xmlText(/<title>([\s\S]*?)<\/title>/i.exec(n)?.[1] || '').trim();
    let content = /<content>\s*(?:<!\[CDATA\[([\s\S]*?)\]\]>|([\s\S]*?))\s*<\/content>/i.exec(n); content = content ? (content[1] ?? xmlText(content[2] || '')) : '';
    const inner = /<en-note[^>]*>([\s\S]*)<\/en-note>/i.exec(content)?.[1] ?? content;
    const media = (inner.match(/<en-media\b/gi) || []).length;
    const html = inner
      .replace(/<div\b[^>]*>\s*<en-todo\b([^>]*)\/?>(?:<\/en-todo>)?([\s\S]*?)<\/div>/gi, (m, a, text) => `<ul><li><input type="checkbox"${/checked\s*=\s*["']true/i.test(a) ? ' checked' : ''}>${text}</li></ul>`) // a to-do line: a task item
      .replace(/<en-todo\b[^>]*checked\s*=\s*["']true["'][^>]*\/?>(?:<\/en-todo>)?/gi, '<input type="checkbox" checked> ')
      .replace(/<en-todo\b[^>]*\/?>(?:<\/en-todo>)?/gi, '<input type="checkbox"> ')
      .replace(/<en-media\b[^>]*\/?>(?:<\/en-media>)?/gi, '')
      .replace(/<en-crypt\b[\s\S]*?<\/en-crypt>/gi, '');
    const created = /<created>(\d{4})(\d{2})(\d{2})T/i.exec(n); // 20240131T101500Z
    notes.push({ name: pageName(title), html: media ? `${html}<p><em>(${media} attachment${media === 1 ? '' : 's'} not imported)</em></p>` : html, created: created ? `${created[1]}-${created[2]}-${created[3]}` : null });
  }
  return notes;
}

// "Plan 0123…cdef.md": Notion adds the page id to every name
const notionName = (s) => s.replace(/[ ]?[0-9a-f]{32}$/i, '').trim();
const cleanPath = (p) => p.split('/').map((part) => { if (part === '.' || part === '..') return part; /* relative steps stay */ const ext = /\.[a-z0-9]+$/i.exec(part)?.[0] || ''; return pageName(notionName(part.slice(0, part.length - ext.length)), 'Untitled') + ext; }).join('/');
/** a Notion "Markdown & CSV" export (zip entries) -> { pages: [{ path, markdown }], files: [{ path, bytes }] }: names lose their
 *  ids, links between exported pages become [[wiki links]], pictures keep relative paths to the copied files */
/** an entry's bytes, read as a stream that stops as soon as it passes `room` bytes (a zip can lie about its sizes) */
function readEntry(e, room) {
  return new Promise((resolve, reject) => {
    const parts = []; let size = 0; const s = e.internalStream('uint8array');
    s.on('data', (c) => { size += c.byteLength; if (size > room) { s.pause(); reject(new Error('That archive is larger than 300 MB once unpacked.')); return; } parts.push(c); })
      .on('error', reject).on('end', () => resolve(Buffer.concat(parts.map((c) => Buffer.from(c))))).resume();
  });
}
export async function notionPages(zip, { maxFiles = 5000, maxBytes = 300 * 1024 * 1024 } = {}) {
  const entries = Object.values(zip.files).filter((e) => !e.dir);
  if (entries.length > maxFiles) throw new Error(`That archive has more than ${maxFiles} files.`);
  const nested = entries.find((e) => /\.zip$/i.test(e.name)); // Notion wraps large exports in a zip inside the zip
  if (nested && entries.length === 1) { const JSZip = (await import('jszip')).default; return notionPages(await JSZip.loadAsync(await readEntry(nested, maxBytes)), { maxFiles, maxBytes }); }
  const pages = []; const files = []; let total = 0;
  for (const e of entries) {
    if (/(^|\/)\.\.?(\/|$)/.test(e.name) || e.name.startsWith('/')) continue;
    const bytes = await readEntry(e, maxBytes - total); total += bytes.byteLength; // the budget is for all entries together
    if (/\.md$/i.test(e.name)) pages.push({ path: cleanPath(e.name), markdown: notionMarkdown(Buffer.from(bytes).toString('utf8')) });
    else if (/\.(png|jpe?g|gif|webp|svg|pdf|csv|mp4|mov|mp3|wav|m4a|zip|docx|xlsx|pptx|txt)$/i.test(e.name)) files.push({ path: cleanPath(e.name), bytes });
  }
  return { pages, files };
}
/** one Notion Markdown page: links to other exported pages become [[Name]], links to files lose their ids */
export function notionMarkdown(md) {
  return String(md).replace(/(!?)\[([^\]\n]*)\]\(([^)\s]+)\)/g, (all, bang, text, href) => {
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('#')) return all;
    let path; try { path = decodeURIComponent(href); } catch { return all; }
    if (!bang && /\.md$/i.test(path)) { const name = pageName(notionName(path.split('/').pop().replace(/\.md$/i, ''))); return text && text !== name ? `[[${name}|${text}]]` : `[[${name}]]`; }
    return `${bang}[${text}](${encodeURI(cleanPath(path))})`;
  });
}
