// Folio — CriticMarkup helpers on plain text (no editor, no Node imports): shared by the page editor, the Read view and the MCP tools.
export const CRITIC = /\{\+\+([\s\S]*?)\+\+\}|\{--([\s\S]*?)--\}|\{~~([\s\S]*?)~>([\s\S]*?)~~\}|\{==([\s\S]*?)==\}|\{>>([\s\S]*?)<<\}/g;
const META = /^([^,:\n]{1,48}), (\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2})?): ([\s\S]*)$/;
/** a comment's author, time and text */
export function parseComment(body) { const m = META.exec(body); return m ? { author: m[1].trim(), date: m[2], text: m[3] } : { author: '', date: '', text: body }; }
export const stamp = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
/** a comment's text with its author and time; the author is cut to the 48 characters parseComment reads back */
export const commentBody = (author, text, date = stamp()) => { const a = String(author || '').replace(/[,:\n]/g, ' ').trim().slice(0, 48).trim(); return (a ? `${a}, ${date}: ${text}` : text).replace(/<</g, '‹‹'); };

/* code spans and fences are never markup: blank them out (same length) before matching */
export function maskCode(text) {
  return text.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[ \t]*$/gm, (m) => m.replace(/[^\n]/g, ' ')).replace(/`[^`\n]+`/g, (m) => ' '.repeat(m.length));
}
/** every change and comment in a text: { kind: ins|del|sub|hl|comment, from, to, text, old?, new?, comment? } */
export function listChanges(text) {
  const masked = maskCode(String(text)); const out = []; CRITIC.lastIndex = 0; let m;
  while ((m = CRITIC.exec(masked))) {
    const raw = text.slice(m.index, m.index + m[0].length); const r = new RegExp(CRITIC.source).exec(raw);
    const base = { from: m.index, to: m.index + m[0].length, raw };
    if (r[1] != null) out.push({ ...base, kind: 'ins', text: r[1] });
    else if (r[2] != null) out.push({ ...base, kind: 'del', text: r[2] });
    else if (r[3] != null) out.push({ ...base, kind: 'sub', old: r[3], new: r[4], text: r[4] });
    else if (r[5] != null) out.push({ ...base, kind: 'hl', text: r[5] });
    else out.push({ ...base, kind: 'comment', text: r[6], comment: parseComment(r[6]) });
  }
  return out;
}
const apply = (text, pick) => { let out = '', at = 0; for (const c of listChanges(text)) { const r = pick(c); if (r == null) continue; out += text.slice(at, c.from) + r; at = c.to; } return out + text.slice(at); };
/* a change settled with its [suggested] tag (who suggested it, page-critic.js): the tag right after it goes too */
/* the tag goes when every change of its side-by-side group is settled; otherwise it moves to just after the last change
   still open, which it goes on naming */
function settleWith(text, from, pick) {
  let out = '', at = 0, group = [];
  const flush = (tag = null) => {
    const open = group.map((g) => g.r == null).lastIndexOf(true);
    group.forEach((g, k) => { out += text.slice(at, g.c.from) + (g.r ?? g.c.raw); at = g.c.to; if (tag && k === open) out += tag.raw; });
    if (tag) at = tag.to; group = [];
  };
  for (const c of listChanges(text)) {
    const change = c.kind === 'ins' || c.kind === 'del' || c.kind === 'sub';
    if (c.kind === 'comment' && c.comment.text.trim() === '[suggested]' && group.length && group.at(-1).c.to === c.from) { flush(c); continue; }
    if (group.length && (!change || group.at(-1).c.to !== c.from)) flush();
    if (change) group.push({ c, r: from != null && c.from !== from ? null : pick(c) });
  }
  flush();
  return out + text.slice(at);
}
/** accept one change (by its `from`) or all of them; comments and highlights stay */
export const accept = (text, from = null) => settleWith(text, from, (c) => (c.kind === 'ins' ? c.text : c.kind === 'del' ? '' : c.kind === 'sub' ? c.new : null));
export const reject = (text, from = null) => settleWith(text, from, (c) => (c.kind === 'ins' ? '' : c.kind === 'del' ? c.text : c.kind === 'sub' ? c.old : null));
/** the comment threads of a text that are still open: [{ text, author, date, quote, replies, page, from }]. Comments next to
 *  each other are one thread; a [resolved] reply last (one-emoji reactions aside) closes it; [suggested] tags are not comments;
 *  a thread alone on its line is a comment on the page */
export function openThreads(text) {
  const src = String(text); const all = listChanges(src); const out = []; let i = 0;
  const reaction = (s) => /^\s*\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}]*(\u200D\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}]*)*\s*$/u.test(s); // skin tones and ZWJ sequences too
  while (i < all.length) {
    const c = all[i]; const before = all[i - 1];
    if (c.kind !== 'comment' || c.comment.text.trim() === '[suggested]') { i++; continue; }
    const run = [c]; while (all[i + 1]?.kind === 'comment' && all[i + 1].from === run.at(-1).to && all[i + 1].comment.text.trim() !== '[suggested]') run.push(all[++i]);
    i++;
    const quote = before?.kind === 'hl' && before.to === c.from ? before.text : '';
    const last = [...run].reverse().find((r, k) => k === run.length - 1 || !reaction(r.comment.text));
    if (run.length > 1 && last.comment.text.trim() === '[resolved]') continue;
    const lineStart = src.lastIndexOf('\n', (quote ? before.from : c.from) - 1) + 1, lineEnd = (src.indexOf('\n', run.at(-1).to) + 1 || src.length + 1) - 1;
    const page = !quote && src.slice(lineStart, c.from).trim() === '' && src.slice(run.at(-1).to, lineEnd).trim() === '';
    out.push({ text: c.comment.text, author: c.comment.author, date: c.comment.date, quote, replies: run.length - 1, page, from: c.from });
  }
  return out;
}
/** remove comments and highlight markup (the text stays), as Resolve all does */
export const resolveAll = (text) => apply(text, (c) => (c.kind === 'comment' ? '' : c.kind === 'hl' ? c.text : null));
/** the text as it would read with every suggestion accepted and no comments: for exports and AI tools */
export const clean = (text) => resolveAll(accept(text));
