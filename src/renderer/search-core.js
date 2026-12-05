// Folio — the search window's pure core (Notion's search, help/search): the query ("quoted phrase" plus words, all must
// appear), content matches with a snippet, ranking (Best match: titles first, then content, recent edits higher; or
// Last edited) and the recent-pages groups (Today, Yesterday, Past week, Older). Shared by the main process (content
// search over the notes) and the window (ranking and drawing); no DOM, no Node.
import { fuzzy } from './fuzzy.js';

const DAY = 86400000;

/** "my projects" alpha → terms ['my projects', 'alpha'] (lower case); an unclosed quote counts as text */
export function parseQuery(raw) {
  const s = String(raw || '').trim();
  const terms = [];
  const rest = s.replace(/"([^"]+)"/g, (_, p) => { const t = p.trim().toLowerCase(); if (t) terms.push(t); return ' '; });
  for (const w of rest.replace(/"/g, ' ').split(/\s+/)) if (w) terms.push(w.toLowerCase());
  return { raw: s, terms: [...new Set(terms)], text: s.replace(/"/g, '').replace(/\s+/g, ' ').trim() };
}

/** [from, to) ranges of every term in s, merged and sorted */
export function termMarks(s, terms) {
  const low = s.toLowerCase(); const out = [];
  if (low.length !== s.length) return out; // a character changed length in lower case: no highlight rather than a wrong one
  for (const t of terms) for (let i = low.indexOf(t); i >= 0 && out.length < 50; i = low.indexOf(t, i + t.length)) out.push([i, i + t.length]);
  out.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const m of out) { const last = merged[merged.length - 1]; if (last && m[0] <= last[1]) last[1] = Math.max(last[1], m[1]); else merged.push([...m]); }
  return merged;
}

/** the visible text of a line: list, quote and heading markers and the commonest inline marks removed */
const plainLine = (l) => l.replace(/^\s*(?:#{1,6}\s+|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+|>\s?)+/, '').replace(/\*\*|__|`/g, '').trim();

/** one line around its first match, at most `width` characters, with the marks inside it */
export function snippetOf(line, terms, width = 140) {
  let text = plainLine(line);
  let marks = termMarks(text, terms);
  if (text.length > width) {
    const first = marks[0]?.[0] ?? 0;
    let from = Math.max(0, first - Math.floor(width / 3));
    if (from > 0) { const sp = text.indexOf(' ', from); if (sp > 0 && sp < first) from = sp + 1; }
    if (from > 0 && /[\uDC00-\uDFFF]/.test(text[from])) from++; // never cut an emoji in half
    let to = Math.min(text.length, from + width); if (to < text.length && /[\uDC00-\uDFFF]/.test(text[to])) to--;
    text = (from > 0 ? '…' : '') + text.slice(from, to) + (to < text.length ? '…' : '');
    const shift = (from > 0 ? 1 : 0) - from;
    marks = marks.map(([a, b]) => [a + shift, b + shift]).filter(([a, b]) => a >= 0 && b <= text.length);
  }
  return { text, marks };
}

/** the page icon written in front matter (`icon: 🚀`), or '' */
export function iconOf(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text || '');
  const i = m && /^icon:\s*["']?([^"'\r\n]+?)["']?\s*$/m.exec(m[1]);
  return i ? [...i[1].trim()].slice(0, 4).join('') : '';
}

/**
 * Content match of a note. Every term must appear somewhere in the text (Notion: all words, "exact phrase").
 * Returns null, or { total, line, snippets: [{ line, text, marks }] } with up to `max` snippets, best lines first
 * (the lines with the most distinct terms, then document order).
 */
export function matchContent(text, terms, { low = text.toLowerCase(), max = 2 } = {}) {
  if (!terms.length) return null;
  let total = 0;
  for (const t of terms) {
    let n = 0; for (let i = low.indexOf(t); i >= 0; i = low.indexOf(t, i + t.length)) if (++n >= 999) break;
    if (!n) return null;
    total += n;
  }
  const lines = text.split('\n'); const cand = [];
  for (let i = 0; i < lines.length && cand.length < 200; i++) {
    const l = lines[i].toLowerCase(); let k = 0;
    for (const t of terms) if (l.includes(t)) k++;
    if (k) cand.push({ i, k });
  }
  cand.sort((a, b) => b.k - a.k || a.i - b.i);
  const snippets = cand.slice(0, max).sort((a, b) => a.i - b.i).map(({ i }) => ({ line: i + 1, ...snippetOf(lines[i], terms) }));
  return { total, line: snippets[0]?.line || 1, snippets };
}

/** how a title matches: all terms inside it (strong), or the old Go-to-note fuzzy match of the whole query */
export function titleMatch(title, q) {
  if (!q.terms.length) return null;
  const low = title.toLowerCase();
  if (q.terms.every((t) => low.includes(t))) {
    const marks = termMarks(title, q.terms);
    const exact = low === q.text.toLowerCase();
    const starts = low.startsWith(q.terms[0]);
    return { score: 300 + (exact ? 120 : 0) + (starts ? 40 : 0) - Math.min(40, title.length - q.text.length), marks, strong: true };
  }
  const f = fuzzy(q.text, title);
  return f ? { score: Math.min(f.score, 120), marks: f.marks, strong: false } : null;
}

/** a boost for recent edits (Notion: "Pages that have been recently edited show up higher") */
export function recencyBoost(modified, now = Date.now()) {
  if (!modified) return 0;
  const age = now - modified;
  return age < DAY ? 30 : age < 7 * DAY ? 18 : age < 30 * DAY ? 8 : 0;
}

/**
 * Merge title and content matches into ranked rows.
 * files: [{ path, title, modified, created, open }]; content: Map path → matchContent result (or null to skip content).
 * sort: 'best' | 'edited' | 'created' (newest page first). Returns [{ path, title, modified, created, titleMarks, content, score }].
 */
export function rankResults(files, q, content, { sort = 'best', now = Date.now(), titleOnly = false } = {}) {
  const rows = [];
  for (const f of files) {
    const tm = titleMatch(f.title, q);
    const cm = titleOnly ? null : content?.get(f.path) || null;
    if (!tm && !cm) continue;
    let score = 0;
    if (tm) score += tm.strong ? tm.score : tm.score * 0.5;
    if (cm) score += Math.min(60, 12 * Math.log2(1 + cm.total)) + (tm?.strong ? 0 : 40);
    score += recencyBoost(f.modified, now) + (f.open ? 6 : 0);
    rows.push({ path: f.path, title: f.title, modified: f.modified || 0, created: f.created || 0, titleMarks: tm?.marks || [], titleStrong: !!tm?.strong, content: cm, score });
  }
  if (sort === 'edited') rows.sort((a, b) => b.modified - a.modified || a.title.localeCompare(b.title));
  else if (sort === 'created') rows.sort((a, b) => (b.created || 0) - (a.created || 0) || a.title.localeCompare(b.title));
  else rows.sort((a, b) => b.score - a.score || b.modified - a.modified || a.title.localeCompare(b.title));
  return rows;
}

/**
 * Recent pages for the empty query, grouped by day (local time).
 * items: [{ path, time }] (time: last opened or last edited, whichever is later). Returns [{ key, items }] in the order
 * today, yesterday, week (the 7 days before yesterday), older; empty groups left out.
 */
export function recencyGroups(items, now = Date.now(), { limit = 40 } = {}) {
  const d = new Date(now); const today = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const yesterday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1).getTime();
  const week = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 8).getTime();
  const groups = { today: [], yesterday: [], week: [], older: [] };
  const sorted = items.filter((x) => x.time).sort((a, b) => b.time - a.time).slice(0, limit);
  for (const it of sorted) groups[it.time >= today ? 'today' : it.time >= yesterday ? 'yesterday' : it.time >= week ? 'week' : 'older'].push(it);
  return ['today', 'yesterday', 'week', 'older'].filter((k) => groups[k].length).map((key) => ({ key, items: groups[key] }));
}

/* ---- filters (Notion's Date and Created by) ---- */
export const DATE_FILTERS = ['edited-today', 'edited-week', 'edited-month', 'created-today', 'created-week', 'created-month'];
/** does a row ({ modified, created }) fall in the date filter ('' = any time). Today is since local midnight; a week and a month are the past 7 and 30 days */
export function inDateRange(row, filter, now = Date.now()) {
  if (!filter) return true;
  const [field, span] = filter.split('-'); const t = field === 'created' ? row.created : row.modified;
  if (!t) return false;
  const d = new Date(now); const since = span === 'today' ? new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() : now - (span === 'week' ? 7 : 30) * DAY;
  return t >= since && t <= now; // a date in the future (a clock that was wrong, a copied file) is not "today"
}
/** who created a page, from its version history: 'you', an AI client's name, or '' when Folio did not see it being created */
export const creatorOf = (creators, path) => (creators && Object.hasOwn(creators, path) ? creators[path]?.by || '' : '');
/** the Created by choices of a folder: [{ value, count }], 'you' first, then AI clients by name, then '' (not known) */
export function creatorChoices(creators, files) {
  const n = new Map(); for (const p of files) { const by = creatorOf(creators, p); n.set(by, (n.get(by) || 0) + 1); }
  const rank = (v) => (v === 'you' ? 0 : v ? 1 : 2);
  return [...n.entries()].sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0])).map(([value, count]) => ({ value, count }));
}

// the pane shows a screenful or two: a long page is previewed from a slice (around the first match, cut at a
// paragraph break), since rendering a 400-section page took a 200 ms task on every selection
export const PREVIEW_MAX = 12000;
export function previewSlice(text, q, max = PREVIEW_MAX) {
  if (text.length <= max) return text;
  // blank lines outside fenced code: the only places a slice may start or end (a cut inside a fence would turn the
  // rest of the slice into code, or code into prose)
  const breaks = [], fences = []; let fence = null, off = 0, blank = false;
  for (const line of text.split('\n')) {
    // any indent, after a list marker too: a fence nested in a list item is still a fence
    const f = /^\s*(?:(?:[-*+]|\d+[.)])\s+)*(`{3,}|~{3,})/.exec(line);
    // a backtick opener with a backtick in its info string is inline code, not a fence (CommonMark)
    const rest = f ? line.slice(f[0].length) : '';
    if (f && !fence) { if (!(f[1][0] === '`' && rest.includes('`'))) fence = f[1]; }
    else if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !rest.trim()) fence = null;
    const isBlank = !line.trim();
    if (isBlank && !fence && !blank) breaks.push(off);
    fences.push([off, fence]); blank = isBlank; off += line.length + 1;
  }
  const before = (pos) => { let b = 0; for (const x of breaks) { if (x > pos) break; b = x; } return b; };
  const fenceBefore = (pos) => { let open = null; for (const [o, f] of fences) { if (o >= pos) break; open = f; } return open; };
  // the same matcher as matchContent (indexOf on the lowercased text), mapped back to an offset in the text itself:
  // lowercasing can change lengths (İ becomes two code units) and shift every offset after it
  const low = text.toLowerCase(), li = q ? low.indexOf(q.toLowerCase()) : -1;
  let hit = li;
  if (li > 0 && low.length !== text.length) { let n = 0; hit = 0; for (const ch of text) { if (n >= li) break; n += ch.toLowerCase().length; hit += ch.length; } }
  const need = hit < 0 ? 0 : hit + q.length; // the slice must reach past the match
  // the end: the last break in reach, or (none past the match: one long code block) a hard cut with its fence closed
  const sliceFrom = (at, head = '') => {
    const cut = before(at + max);
    if (cut > at && cut >= need) return head + text.slice(at, cut);
    let end = at + max; const c = text.charCodeAt(end - 1);
    if (c >= 0xd800 && c <= 0xdbff) end--; // never half an emoji (a surrogate pair)
    const open = fenceBefore(end);
    return head + text.slice(at, end) + (open ? `\n${open}\n` : '');
  };
  const at = hit > max / 2 ? before(hit - max / 8) : 0; // a little context above the match
  if (need <= at + max) return sliceFrom(at);
  // the match lies past a stretch with no break (deep in a long code block): start on a line just above it, fenced
  const near = Math.max(0, Math.floor(hit - max / 8));
  let from = text.lastIndexOf('\n', near) + 1;
  if (hit - from > max / 2) { from = near; if (/[\udc00-\udfff]/.test(text[from] || '')) from--; } // one very long line: start mid-line
  const open = fenceBefore(from);
  return sliceFrom(from, open ? `${open}\n` : '');
}
