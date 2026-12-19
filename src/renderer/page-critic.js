// Folio — comments and suggestions (D10) in CriticMarkup, which other Markdown tools read as plain text:
//   {++added++}  {--deleted--}  {~~old~>new~~}  {==highlighted==}{>>comment<<}
// A comment may start with its author and time: {>>Ada, 2026-11-20 14:05: Looks good<<}. Comments that follow one
// another form a thread (replies). Pure helpers first (they run on any text, for the Read view and AI tools), then the
// editor's marks and nodes, then suggest mode (typing becomes {++ ++}, deleting becomes {-- --}).
import { Mark, Node, Extension, mergeAttributes } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { reactionOf } from './page-reactions.js';

/* ---------- pure (shared with the MCP tools: src/main/critic-text.js) ---------- */
import { CRITIC, parseComment, stamp, commentBody, listChanges, accept, reject, resolveAll, clean } from '../main/critic-text.js';
export { CRITIC, parseComment, stamp, commentBody, listChanges, accept, reject, resolveAll, clean };

/* ---------- editor ---------- */
const inlineMark = (name, open, close, tag, cls, re) => Mark.create({
  name, inclusive: false, excludes: '',
  parseHTML() { return [{ tag: `${tag}.${cls}` }]; },
  renderHTML() { return [tag, { class: cls }, 0]; },
  parseMarkdown: (token, h) => h.applyMark(name, h.parseInline(token.tokens || [])),
  renderMarkdown: (node, h) => `${open}${h.renderChildren(node)}${close}`,
  markdownTokenizer: {
    name, level: 'inline',
    start: (src) => src.indexOf(open),
    tokenize(src, _t, lexer) { const m = re.exec(src); return m && m[1] ? { type: name, raw: m[0], text: m[1], tokens: lexer.inlineTokens(m[1]) } : undefined; },
  },
});
export const CriticIns = inlineMark('criticIns', '{++', '++}', 'ins', 'critic-ins', /^\{\+\+((?:(?!\+\+\})[^\n])+)\+\+\}/);
export const CriticDel = inlineMark('criticDel', '{--', '--}', 'del', 'critic-del', /^\{--((?:(?!--\})[^\n])+)--\}/);
export const CriticHl = inlineMark('criticHl', '{==', '==}', 'mark', 'critic-hl', /^\{==((?:(?!==\})[^\n])+)==\}/);
export const CriticSub = Node.create({
  name: 'criticSub', group: 'inline', inline: true, atom: true, selectable: true,
  addAttributes() { return { old: { default: '' }, new: { default: '' } }; },
  parseHTML() { return [{ tag: 'span[data-critic-sub]', getAttrs: (el) => ({ old: el.getAttribute('data-old') || '', new: el.getAttribute('data-new') || '' }) }]; },
  renderHTML({ node, HTMLAttributes }) { return ['span', mergeAttributes(HTMLAttributes, { 'data-critic-sub': '', 'data-old': node.attrs.old, 'data-new': node.attrs.new, class: 'critic-sub' }), ['del', { class: 'critic-del' }, node.attrs.old], ['ins', { class: 'critic-ins' }, node.attrs.new]]; },
  renderText: ({ node }) => node.attrs.new,
  parseMarkdown: (token, h) => h.createNode('criticSub', { old: token.old, new: token.new }),
  renderMarkdown: (node) => `{~~${node.attrs?.old || ''}~>${node.attrs?.new || ''}~~}`,
  markdownTokenizer: { name: 'criticSub', level: 'inline', start: (src) => src.indexOf('{~~'), tokenize(src) { const m = /^\{~~([^\n]*?)~>([^\n]*?)~~\}/.exec(src); return m ? { type: 'criticSub', raw: m[0], old: m[1], new: m[2] } : undefined; } },
});
export const CriticComment = Node.create({
  name: 'criticComment', group: 'inline', inline: true, atom: true, selectable: true,
  addAttributes() { return { body: { default: '' } }; },
  parseHTML() { return [{ tag: 'span[data-critic-comment]', getAttrs: (el) => ({ body: el.getAttribute('data-body') || '' }) }]; },
  renderHTML({ node, HTMLAttributes }) { const c = parseComment(node.attrs.body); return ['span', mergeAttributes(HTMLAttributes, { 'data-critic-comment': '', 'data-body': node.attrs.body, class: 'critic-comment', title: `${c.author ? c.author + ': ' : ''}${c.text}`, contenteditable: 'false' })]; },
  renderText: () => '',
  parseMarkdown: (token, h) => h.createNode('criticComment', { body: token.body }),
  renderMarkdown: (node) => `{>>${node.attrs?.body || ''}<<}`,
  markdownTokenizer: { name: 'criticComment', level: 'inline', start: (src) => src.indexOf('{>>'), tokenize(src) { const m = /^\{>>([^\n]*?)<<\}/.exec(src); return m ? { type: 'criticComment', raw: m[0], body: m[1] } : undefined; } },
});

/* Who suggested a change, and when: a comment right after it whose text is exactly [suggested],
   {++new++}{>>Ada, 2026-11-29 10:00: [suggested]<<}. It names every change it directly follows (a replacement is a deletion
   and an addition side by side), is not a comment thread, and goes when that change is accepted or rejected. */
export const SUGGESTED = '[suggested]';
export const isSuggestedTag = (c) => String(c?.text ?? '').trim() === SUGGESTED;
const CHANGE = new Set(['ins', 'del', 'sub']);
/** the changes and comment threads of a document, in order, with document positions. A thread alone in its paragraph is a
 *  comment on the page (page: true) */
export function docReview(doc) {
  const items = []; const thread = (pos) => items.findLast?.((x) => x.kind === 'thread' && x.end === pos) || [...items].reverse().find((x) => x.kind === 'thread' && x.end === pos);
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    let run = null; const flush = () => { if (run) items.push(run); run = null; };
    node.forEach((child, off) => {
      const at = pos + 1 + off;
      if (child.type.name === 'criticComment') {
        flush();
        const parsed = parseComment(child.attrs.body);
        if (isSuggestedTag(parsed)) { // who suggested the changes just before it (an orphan tag is ignored)
          const prev = items.at(-1);
          if (prev && CHANGE.has(prev.kind) && prev.to === at) {
            const group = [];
            for (let k = items.length - 1; k >= 0 && CHANGE.has(items[k].kind) && (k === items.length - 1 || items[k].to === items[k + 1].from); k--) group.unshift(items[k]);
            for (const g of group) Object.assign(g, { author: parsed.author, date: parsed.date, tagPos: at, group });
          }
          return;
        }
        const t = thread(at);
        if (t) { t.comments.push({ pos: at, body: child.attrs.body, ...parseComment(child.attrs.body) }); t.end = at + 1; return; }
        const prev = items.at(-1); const anchor = prev && prev.kind === 'hl' && prev.to === at ? items.pop() : null;
        items.push({ kind: 'thread', from: anchor ? anchor.from : at, to: anchor ? anchor.to : at, quote: anchor ? anchor.text : '', hl: !!anchor, start: at, end: at + 1, comments: [{ pos: at, body: child.attrs.body, ...parseComment(child.attrs.body) }] });
        return;
      }
      if (child.type.name === 'criticSub') { flush(); items.push({ kind: 'sub', from: at, to: at + 1, old: child.attrs.old, new: child.attrs.new, text: child.attrs.new }); return; }
      const kind = child.isText ? (child.marks.find((m) => m.type.name === 'criticIns') ? 'ins' : child.marks.find((m) => m.type.name === 'criticDel') ? 'del' : child.marks.find((m) => m.type.name === 'criticHl') ? 'hl' : null) : null;
      if (kind && run && run.kind === kind && run.to === at) { run.to += child.nodeSize; run.text += child.text; return; }
      flush(); if (kind) run = { kind, from: at, to: at + child.nodeSize, text: child.text };
    });
    flush();
    const own = items.filter((x) => x.kind === 'thread' && !x.hl && x.start > pos && x.end <= pos + node.nodeSize - 1);
    if (own.length === 1 && node.textContent.trim() === '' && own[0].start === pos + 1 && own[0].end === pos + node.nodeSize - 1) own[0].page = true; // only comments in this paragraph
    return false;
  });
  for (const x of items) if (x.kind === 'thread') x.resolved = threadResolved(x.comments);
  return items;
}

/** accept or reject one change (an item of docReview) in a transaction; returns the transaction */
export function settle(state, item, ok, tr = state.tr) {
  const { schema } = state; const map = (p) => tr.mapping.map(p);
  const from = map(item.from), to = map(item.to);
  if (item.kind === 'ins') ok ? tr.removeMark(from, to, schema.marks.criticIns) : tr.delete(from, to);
  else if (item.kind === 'del') ok ? tr.delete(from, to) : tr.removeMark(from, to, schema.marks.criticDel);
  else if (item.kind === 'sub') { const t = ok ? item.new : item.old; if (t) tr.replaceWith(from, to, schema.text(t, state.doc.resolve(item.from).marks())); else tr.delete(from, to); }
  item.settled = true; // the [suggested] tag goes once every change it names is settled (Accept all settles them in one go)
  if (item.tagPos != null && item.to === item.tagPos) { // the change right before the tag: it goes, or moves after the last change still open
    const p = map(item.tagPos); const tag = tr.doc.nodeAt(p);
    if (tag?.type.name === 'criticComment') { const open = (item.group || []).filter((g) => !g.settled).at(-1); tr.delete(p, p + 1); if (open) tr.insert(map(open.to), tag); }
  } else if (item.tagPos != null && (item.group || []).every((g) => g.settled)) { const p = map(item.tagPos); if (tr.doc.nodeAt(p)?.type.name === 'criticComment') tr.delete(p, p + 1); }
  return tr;
}
/* Resolved threads stay in the file: Resolve adds a reply whose text is exactly [resolved] (with the usual author and
   time), {>>Ada, 2026-11-27 10:05: [resolved]<<}. A thread is resolved while that reply is its last message (reactions
   aside), so a new reply reopens it, as in Google Docs. Other editors show the marker as an ordinary short reply. */
export const RESOLVED = '[resolved]';
export const isResolvedMarker = (c) => String(c?.text ?? '').trim() === RESOLVED;
/** is a thread (its parsed comments) resolved */
export function threadResolved(comments) {
  for (let k = comments.length - 1; k > 0; k--) { if (isResolvedMarker(comments[k])) return true; if (!reactionOf(comments[k].text)) return false; }
  return false;
}
/** resolve a thread losslessly: a [resolved] reply goes after its last comment; the comments and the highlight stay */
export function resolveThread(state, t, tr = state.tr, author = '') {
  if (threadResolved(t.comments)) return tr;
  if (!String(t.comments.at(-1)?.text ?? '').trim()) return tr; // a reply still being written (empty draft) is finished first, never sealed
  tr.insert(tr.mapping.map(t.end), state.schema.nodes.criticComment.create({ body: commentBody(author, RESOLVED) }));
  return tr;
}
/** reopen a resolved thread: the trailing [resolved] replies go */
export function reopenThread(state, t, tr = state.tr) {
  for (let k = t.comments.length - 1; k > 0; k--) {
    const c = t.comments[k];
    if (isResolvedMarker(c)) tr.delete(tr.mapping.map(c.pos), tr.mapping.map(c.pos + 1)); else if (!reactionOf(c.text)) break;
  }
  return tr;
}
/** delete a thread: its comments go, the highlighted text stays (the explicit Delete; Resolve keeps them) */
export function deleteThread(state, t, tr = state.tr) {
  for (const c of [...t.comments].reverse()) tr.delete(tr.mapping.map(c.pos), tr.mapping.map(c.pos + 1));
  if (t.hl) tr.removeMark(tr.mapping.map(t.from), tr.mapping.map(t.to), state.schema.marks.criticHl);
  return tr;
}

/* suggest mode: what you type is marked as added, what you delete is marked as deleted (text you added yourself goes) */
export const SUGGEST = new PluginKey('folioSuggest');
function markDeleted(tr, from, to) {
  const { criticIns, criticDel } = tr.doc.type.schema.marks; const gone = [];
  tr.doc.nodesBetween(from, to, (n, pos) => {
    if (!n.isText) return true;
    const a = Math.max(from, pos), b = Math.min(to, pos + n.nodeSize);
    if (n.marks.some((m) => m.type === criticIns)) gone.push([a, b]); else tr.addMark(a, b, criticDel.create());
    return false;
  });
  for (const [a, b] of gone.reverse()) tr.delete(a, b);
  return gone.reduce((s, [a, b]) => s + (b - a), 0);
}
function insertSuggested(state, tr, at, text) {
  const marks = [...(state.storedMarks || state.doc.resolve(at).marks()).filter((m) => m.type.name !== 'criticDel' && m.type.name !== 'criticIns'), state.schema.marks.criticIns.create()];
  tr.insert(at, state.schema.text(text, marks)); return at + text.length;
}
export const SuggestMode = Extension.create({
  name: 'suggestMode',
  addOptions() { return { author: () => '' }; },
  addStorage() { return { on: false }; },
  addProseMirrorPlugins() {
    const store = this.storage; const opts = this.options;
    const replace = (view, from, to, text) => {
      const { state } = view; const tr = state.tr;
      let at = to;
      if (from < to) { const removed = markDeleted(tr, from, to); at = to - removed; }
      const end = text ? insertSuggested(state, tr, at, text) : at;
      tr.setSelection(TextSelection.create(tr.doc, text ? end : Math.min(from, tr.doc.content.size))).setMeta(SUGGEST, true);
      view.dispatch(tr.scrollIntoView()); return true;
    };
    const step = (view, dir) => {
      const { state } = view; const { selection } = state;
      if (!selection.empty) return replace(view, selection.from, selection.to, '');
      const $p = selection.$from; const del = state.schema.marks.criticDel;
      let pos = selection.from;
      // step over text already marked deleted
      for (;;) {
        const n = dir < 0 ? state.doc.resolve(pos).nodeBefore : state.doc.resolve(pos).nodeAfter;
        if (!n || !n.isText || !n.marks.some((m) => m.type === del) || pos === (dir < 0 ? $p.start() : $p.end())) break;
        pos += dir * n.nodeSize;
      }
      const $at = state.doc.resolve(pos);
      if ((dir < 0 && pos <= $at.start()) || (dir > 0 && pos >= $at.end())) { view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, pos))); return true; }
      const chars = [...(dir < 0 ? $at.parent.textBetween(0, $at.parentOffset) : $at.parent.textBetween($at.parentOffset, $at.parent.content.size))];
      const w = (dir < 0 ? chars.at(-1) : chars[0])?.length || 1;
      const from = dir < 0 ? pos - w : pos, to = dir < 0 ? pos : pos + w;
      const tr = state.tr; const removed = markDeleted(tr, from, to);
      tr.setSelection(TextSelection.create(tr.doc, dir < 0 ? from : to - removed)).setMeta(SUGGEST, true);
      view.dispatch(tr); return true;
    };
    return [new Plugin({
      key: SUGGEST,
      // the change at the cursor gets a [suggested] tag with the author and time once (the first keystroke of it)
      appendTransaction(trs, _old, state) {
        if (!trs.some((t) => t.getMeta(SUGGEST))) return null;
        const tr = state.tr; const pos = state.selection.from;
        // a tag whose change is gone (you deleted your own suggested text) goes too
        const orphans = []; state.doc.descendants((n, p) => {
          if (!n.isTextblock) return true;
          n.forEach((ch, off, i) => {
            if (ch.type.name !== 'criticComment' || !isSuggestedTag(parseComment(ch.attrs.body))) return;
            const b = i > 0 ? n.child(i - 1) : null;
            if (!b || !(b.type.name === 'criticSub' || (b.isText && b.marks.some((m) => m.type.name === 'criticIns' || m.type.name === 'criticDel'))))
              orphans.push(p + 1 + off);
          });
          return false;
        });
        for (const p of orphans.reverse()) tr.delete(p, p + 1);
        const who = String(opts.author?.() || '').trim();
        if (who) {
          const at = tr.mapping.map(pos); const items = docReview(tr.doc);
          let k = items.findIndex((x) => CHANGE.has(x.kind) && at >= x.from && at <= x.to);
          if (k >= 0) {
            while (k + 1 < items.length && CHANGE.has(items[k + 1].kind) && items[k + 1].from === items[k].to) k++; // the last change of a side-by-side group
            const last = items[k];
            if (last.tagPos == null) { tr.insert(last.to, state.schema.nodes.criticComment.create({ body: commentBody(who, SUGGESTED) })); if (at === last.to) tr.setSelection(TextSelection.create(tr.doc, at)); } // keep typing inside the change, before its tag
          }
        }
        return tr.docChanged ? tr : null;
      },
      props: {
        handleTextInput(view, from, to, text) { if (!store.on || view.state.selection.$from.parent.type.spec.code) return false; return replace(view, from, to, text); },
        handleKeyDown(view, e) {
          if (!store.on || view.state.selection.$from.parent.type.spec.code) return false;
          if (e.key === 'Backspace' && !e.metaKey && !e.ctrlKey && !e.altKey) return step(view, -1);
          if (e.key === 'Delete' && !e.metaKey && !e.ctrlKey && !e.altKey) return step(view, 1);
          return false;
        },
        handlePaste(view, e) {
          if (!store.on) return false; const text = e.clipboardData?.getData('text/plain'); if (!text || text.includes('\n')) return false;
          e.preventDefault(); const { from, to } = view.state.selection; return replace(view, from, to, text);
        },
        handleDOMEvents: {
          cut(view, e) {
            if (!store.on || view.state.selection.empty) return false;
            const { from, to } = view.state.selection; e.clipboardData?.setData('text/plain', view.state.doc.textBetween(from, to, '\n')); e.preventDefault();
            replace(view, from, to, ''); return true;
          },
        },
      },
    })];
  },
});

export const critic = () => [CriticIns, CriticDel, CriticHl, CriticSub, CriticComment];
