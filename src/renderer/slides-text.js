// Folio — editing the text of a box or shape right on the slide (P3).
// A lean TipTap editor works on the object's Markdown body, so bold, lists, headings and links stay plain Markdown.
// Box-level typography (font, size, colour, alignment) lives in attributes and is written by the format bar.
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import Highlight from '@tiptap/extension-highlight';
import { TableKit } from '@tiptap/extension-table';
import { Mark } from '@tiptap/core';
import { parseSpanAttrs, spanAttrsText, spanCss } from './slides-span.js';

/* [word]{color=red size=48 …}: a styled word keeps its attribute text exactly as written (#93) */
const SPAN_MD = /^\[((?:\\.|[^[\]\\\n])+)\]\{([^{}\n]+)\}/;
export const SlideSpan = Mark.create({
  name: 'slideSpan', inclusive: false,
  addAttributes() { return { attrs: { default: '' } }; },
  parseHTML() { return [{ tag: 'span[data-sl-span]', getAttrs: (el) => ({ attrs: el.getAttribute('data-sl-span') || '' }) }]; },
  renderHTML({ mark }) { return ['span', { 'data-sl-span': mark.attrs.attrs, class: 'sl-span', style: spanCss(parseSpanAttrs(mark.attrs.attrs) || {}).join(';') }, 0]; },
  parseMarkdown: (token, h) => h.applyMark('slideSpan', h.parseInline(token.tokens || []), { attrs: token.attrs }),
  renderMarkdown: (node, h) => { const inner = h.renderChildren(node); const a = String(node.attrs?.attrs || ''); return a.trim() ? `[${inner}]{${a}}` : inner; }, // the attribute text as written, spaces too
  markdownTokenizer: {
    name: 'slideSpan', level: 'inline',
    start: (src) => src.search(/\[(?:\\.|[^[\]\\\n])+\]\{/), // the same text as SPAN_MD, escaped brackets included
    tokenize(src, _t, lexer) { const m = SPAN_MD.exec(src); return m && parseSpanAttrs(m[2]) ? { type: 'slideSpan', raw: m[0], text: m[1], attrs: m[2], tokens: lexer.inlineTokens(m[1]) } : undefined; },
  },
});
/** the attribute text of a run after setting (or with null, clearing) one key; the run's other keys stay */
export function patchSpanAttrs(attrs, key, value) {
  const cur = parseSpanAttrs(attrs || '') || {};
  if (value == null || value === '') delete cur[key]; else cur[key] = String(value);
  return spanAttrsText(cur);
}
/** set or clear one key over the selected words, run by run: words already styled keep their own other keys */
function styleSelection(editor, key, value) {
  const { state } = editor; const type = state.schema.marks.slideSpan; const { from, to } = state.selection;
  const tr = state.tr;
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isText) return;
    const a = Math.max(from, pos), b = Math.min(to, pos + node.nodeSize); if (a >= b) return;
    const next = patchSpanAttrs(type.isInSet(node.marks)?.attrs.attrs, key, value);
    tr.removeMark(a, b, type); if (next) tr.addMark(a, b, type.create({ attrs: next }));
  });
  editor.view.dispatch(tr); editor.commands.focus();
  return true;
}

export function startTextEdit({ el, body, onChange, onEnd, onLink, barSelector = '.sl-fmtbar' }) {
  el.innerHTML = ''; el.dataset.editing = '1'; el.classList.add('is-editing');
  let timer, ended = false;
  const editor = new Editor({
    element: el,
    extensions: [StarterKit.configure({ link: { openOnClick: false, autolink: true, HTMLAttributes: { rel: 'noopener' } }, codeBlock: false }), Markdown.configure({ markedOptions: { gfm: true } }), Highlight, SlideSpan, TableKit.configure({ table: { resizable: false } })],
    content: body, contentType: 'markdown', autofocus: 'end',
    editorProps: { attributes: { class: 'sl-prose', spellcheck: 'true', 'aria-label': 'Slide text. Escape to finish.' } },
    onUpdate: () => { clearTimeout(timer); timer = setTimeout(() => onChange(editor.getMarkdown()), 180); },
    onTransaction: () => bar?.dispatchEvent(new CustomEvent('sl-text-state')),
  });
  const bar = document.querySelector(barSelector);
  const flush = () => { clearTimeout(timer); onChange(editor.getMarkdown()); };
  /** finish editing; `write: false` drops the text instead of reporting it (the caller places it itself) */
  function end({ write = true } = {}) {
    if (ended) return; ended = true;
    if (write) flush(); else clearTimeout(timer);
    el.removeEventListener('focusout', onOut); el.removeEventListener('keydown', onKey, true);
    editor.destroy(); delete el.dataset.editing; el.classList.remove('is-editing'); onEnd();
  }
  function onOut(e) { const to = e.relatedTarget; if (to && (el.contains(to) || to.closest?.(barSelector) || to.closest?.('#menu'))) return; setTimeout(() => { if (!el.contains(document.activeElement) && !document.activeElement?.closest?.(barSelector)) end(); }, 0); }
  function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(); } }
  el.addEventListener('focusout', onOut); el.addEventListener('keydown', onKey, true);

  const run = (cmd) => {
    const c = editor.chain().focus();
    switch (cmd) {
      case 'bold': return c.toggleBold().run();
      case 'italic': return c.toggleItalic().run();
      case 'underline': return c.toggleUnderline().run();
      case 'strike': return c.toggleStrike().run();
      case 'highlight': return c.toggleHighlight().run();
      case 'bullet': return c.toggleBulletList().run();
      case 'ordered': return c.toggleOrderedList().run();
      case 'quote': return c.toggleBlockquote().run();
      case 'p': return c.setParagraph().run();
      case 'h1': return c.setHeading({ level: 1 }).run();
      case 'h2': return c.setHeading({ level: 2 }).run();
      case 'h3': return c.setHeading({ level: 3 }).run();
      case 'clear': return c.unsetAllMarks().clearNodes().run();
      case 'link': {
        const prev = editor.getAttributes('link').href || '';
        return Promise.resolve(onLink?.(prev)).then((href) => {
          if (href == null) return;
          const ch = editor.chain().focus().extendMarkRange('link');
          if (!href) ch.unsetLink().run(); else ch.setLink({ href }).run();
        });
      }
    }
  };
  const active = (name, attrs) => editor.isActive(name, attrs);
  /** the styled-span keys at the selection, and a setter for one of them (colour, size, effects of the selected words) */
  const spanAt = () => parseSpanAttrs(editor.getAttributes('slideSpan').attrs || '') || {};
  const style = (key, value) => styleSelection(editor, key, value);
  return { editor, end, run, active, flush, spanAt, style };
}
