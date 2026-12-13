// Folio — AI Writer in the page editor (TipTap): finds the text to work on, keeps hold of it while the preview is open,
// shows the preview under it and writes the answer in one transaction (one undo step). The text is read and written as
// Markdown through the editor's own codec, so the page's formatting survives. The surface is write-ai-ui.js.
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, NodeSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { Fragment, Slice } from '@tiptap/pm/model';
import { tidy } from './page-core.js';
import { softBreaks } from './page-syntax.js';
import { actionOf, LIMITS } from './write-ai.js';

const KEY = new PluginKey('aiWriter');

/** the tracked text: { mode: 'inline' | 'blocks' | 'span' | 'after', from, to, blockPos, orig, el }, moved along with every change to the page */
export const AiWriterTarget = Extension.create({
  name: 'aiWriterTarget',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: KEY,
      state: {
        init: () => null,
        apply(tr, st) {
          const m = tr.getMeta(KEY);
          if (m) return m.clear ? null : m.set;
          if (!st || !tr.docChanged) return st;
          return { ...st, from: tr.mapping.map(st.from, 1), to: tr.mapping.map(st.to, -1), blockPos: st.blockPos == null ? null : tr.mapping.map(st.blockPos, 1) };
        },
      },
      props: {
        decorations(state) {
          const st = KEY.getState(state); if (!st?.el) return null;
          try {
            const at = widgetAt(state.doc, st); const list = [];
            if (st.to > st.from) list.push(Decoration.inline(st.from, st.to, { class: 'writer-target' }));
            list.push(Decoration.widget(at, () => st.el, { side: 1, key: 'ai-writer', stopEvent: () => true, ignoreSelection: true }));
            return DecorationSet.create(state.doc, list);
          } catch { return null; }
        },
      },
    })];
  },
});

// blockPos is the position before the paragraph the cursor was in. It maps with association 1: a block added right at that
// position goes before the paragraph, and blockPos stays on the paragraph it was taken from.
// 'span': a selection that starts or ends inside a paragraph and reaches into another one of the same container. It keeps its
// exact ends, so the unselected start of the first paragraph and the unselected end of the last one are never rewritten.
function widgetAt(doc, st) {
  if (st.mode === 'blocks') return Math.min(st.to, doc.content.size);
  if (st.mode === 'after') { const n = doc.nodeAt(st.blockPos); return st.blockPos + (n ? n.nodeSize : 0); }
  const $t = doc.resolve(Math.min(st.to, doc.content.size)); return $t.depth ? $t.after($t.depth) : $t.pos;
}

/** the adapter write-ai-ui.js drives, for one page editor */
export function richWriter(editor) {
  let pending = null;
  const md = (content) => tidy(editor.markdown.serialize({ type: 'doc', content }));
  const plain = (doc, a, b) => doc.textBetween(Math.max(0, a), Math.min(doc.content.size, b), '\n\n', ' ');
  const nodesOf = (text) => softBreaks(editor.markdown.parse(text)).content || [];
  const live = () => KEY.getState(editor.state);
  /** the range as Markdown, the way capture read it: a link or a mark changed meanwhile shows here, not in the plain text */
  const mdRange = (doc, mode, from, to) => {
    if (mode === 'blocks' || mode === 'span') return md(doc.slice(from, to).content.toJSON());
    return from === to ? '' : md([{ type: 'paragraph', content: doc.slice(from, to).content.toJSON() }]);
  };

  return {
    /** what the action would work on at the selection or the cursor, or null (nothing to work on, or code) */
    capture(actionId) {
      const a = actionOf(actionId); if (!a) return null;
      const { state } = editor; const sel = state.selection; const doc = state.doc;
      if (sel instanceof NodeSelection) return null;
      const { $from, $to } = sel;
      if ($from.parent.type.spec.code || $to.parent.type.spec.code) return null;
      let mode, from, to, blockPos = null, text = '';
      try {
        if (!sel.empty) {
          if ($from.sameParent($to) && $from.parent.isTextblock) { mode = 'inline'; from = sel.from; to = sel.to; text = md([{ type: 'paragraph', content: doc.slice(from, to).content.toJSON() }]); }
          else {
            const r = $from.blockRange($to); if (!r) return null;
            const partial = $from.parent.isTextblock && $to.parent.isTextblock && r.depth === $from.depth - 1 && r.depth === $to.depth - 1 && ($from.parentOffset > 0 || $to.parentOffset < $to.parent.content.size);
            if (partial) { mode = 'span'; from = sel.from; to = sel.to; } else { mode = 'blocks'; from = r.start; to = r.end; }
            text = md(doc.slice(from, to).content.toJSON());
          }
        } else {
          if (!$from.parent.isTextblock) return null;
          blockPos = $from.before(); from = $from.start(); to = $from.end();
          const empty = from === to;
          if (empty && !a.empty) return null;
          if (a.insert || empty) { mode = 'after'; if (!empty) text = md([{ type: 'paragraph', content: doc.slice(from, to).content.toJSON() }]); }
          else { mode = 'inline'; text = md([{ type: 'paragraph', content: doc.slice(from, to).content.toJSON() }]); }
        }
      } catch { return null; }
      if (text.length > LIMITS.text) return { tooLong: true };
      const startPos = mode === 'after' ? blockPos : from, endPos = mode === 'after' ? blockPos + doc.nodeAt(blockPos).nodeSize : to;
      pending = { mode, from, to, blockPos, orig: plain(doc, from, to), origMd: text };
      return { text, before: plain(doc, startPos - 1200, startPos).slice(-LIMITS.around), after: plain(doc, endPos, endPos + 1200).slice(0, LIMITS.around), insert: !!a.insert };
    },
    /** puts the panel under the text and starts tracking it */
    mount(el) {
      if (!pending) return;
      editor.view.dispatch(editor.state.tr.setMeta(KEY, { set: { ...pending, el } }).setMeta('addToHistory', false));
    },
    unmount() { if (live()) editor.view.dispatch(editor.state.tr.setMeta(KEY, { clear: true }).setMeta('addToHistory', false)); pending = null; },
    /** the text the answer was made for is still where it was */
    check() {
      const st = live(); if (!st) return false; const doc = editor.state.doc;
      if (st.to > doc.content.size || st.from > st.to) return false;
      if (st.blockPos != null) { // the paragraph the cursor was in is still that paragraph, and still holds the tracked range
        const n = doc.nodeAt(st.blockPos); if (!n || !n.isTextblock || st.from < st.blockPos + 1 || st.to > st.blockPos + n.nodeSize - 1) return false;
      } else if (st.mode === 'after') return false;
      try { return plain(doc, st.from, st.to) === st.orig && mdRange(doc, st.mode, st.from, st.to) === st.origMd; } catch { return false; }
    },
    /** writes the answer (Markdown) in place of the text, or after it: one transaction */
    apply(write, { insert = false } = {}) {
      const st = live(); if (!st || !this.check()) return false;
      const nodes = nodesOf(write); const { state } = editor;
      if (!nodes.length) { if (st.mode === 'after') return false; return editor.chain().focus().deleteRange({ from: st.from, to: st.to }).run(); }
      if (insert && st.mode !== 'after') return editor.chain().focus().insertContentAt(widgetAt(state.doc, st), nodes).run(); // a continuation goes after the chosen text, which stays
      if (st.mode === 'span') { // the answer joins the paragraph the selection started in and the one it ended in
        try {
          const frag = Fragment.fromJSON(state.schema, nodes);
          const $f = state.doc.resolve(st.from), $t = state.doc.resolve(st.to); // an edge is open only where it joins a block of the same type as the paragraph the selection started or ended in
          const slice = new Slice(frag, frag.firstChild.type === $f.parent.type ? 1 : 0, frag.lastChild.type === $t.parent.type ? 1 : 0);
          let tr; try { tr = state.tr.replace(st.from, st.to, slice); } catch { tr = state.tr.replaceRange(st.from, st.to, slice); } // a list or a heading in the answer fits where it can
          if (!tr.docChanged) return false;
          editor.view.dispatch(tr.scrollIntoView()); return true;
        } catch { return false; }
      }
      if (st.mode === 'inline' && nodes.length === 1 && nodes[0].type === 'paragraph') {
        const frag = Fragment.fromJSON(state.schema, nodes[0].content || []);
        editor.view.dispatch(state.tr.replaceWith(st.from, st.to, frag).scrollIntoView()); return true;
      }
      if (st.mode === 'after') {
        const n = state.doc.nodeAt(st.blockPos);
        return editor.chain().focus().insertContentAt(n.content.size ? st.blockPos + n.nodeSize : { from: st.blockPos, to: st.blockPos + n.nodeSize }, nodes).run();
      }
      return editor.chain().focus().insertContentAt({ from: st.from, to: st.to }, nodes).run();
    },
    rect() {
      try {
        const t = live() || pending || editor.state.selection; const a = editor.view.coordsAtPos(Math.max(1, t.from)), b = editor.view.coordsAtPos(Math.max(1, t.to));
        return { left: Math.min(a.left, b.left), right: Math.max(a.right, b.right), top: Math.min(a.top, b.top), bottom: Math.max(a.bottom, b.bottom) };
      } catch { return null; }
    },
    focus() { editor.commands.focus(); },
  };
}
