// Folio — AI Writer in the code view (CodeMirror): the same adapter as write-ai-rich.js, on the Markdown source. The text
// is the selection, or else the paragraph at the cursor; the preview is a block widget under it; the answer is written in
// one transaction (one undo step).
import { StateField, StateEffect } from '@codemirror/state';
import { EditorView, Decoration, WidgetType } from '@codemirror/view';
import { syntaxTree, ensureSyntaxTree } from '@codemirror/language';
import { actionOf, LIMITS } from './write-ai.js';

const setTarget = StateEffect.define();
const HEADING = /^ {0,3}#{1,6}(\s|$)/; // an ATX heading line is a block of its own
/** a fence line as Markdown reads it: indentation, then three or more backticks (no backtick in the info string) or tildes; horizontal space only, so it never reads across lines */
const FENCE = /^[ \t]*(?:`{3,}[^`\n]*|~{3,}[^\n]*)$/m;
const OTHER_BLOCK = /^(ATXHeading|SetextHeading|FencedCode|CodeBlock|Table|HTMLBlock|CommentBlock|HorizontalRule)/;
/** the Markdown paragraph that holds the cursor (a list item's or a quote's own paragraph, not its neighbours), or null */
/** is there any code block inside the range (an indented one too), not only at its two ends */
function codeWithin(state, from, to) {
  let hit = false; (ensureSyntaxTree(state, Math.min(state.doc.length, to + 1), 50) || syntaxTree(state)).iterate({ from, to, enter: (n) => { if (n.name === 'FencedCode' || n.name === 'CodeBlock') { hit = true; return false; } } });
  return hit;
}
function paragraphAt(state, head, line) {
  const tree = ensureSyntaxTree(state, Math.min(state.doc.length, line.to + 1), 50) || syntaxTree(state);
  for (const [pos, side] of [[head, 1], [head, -1], [line.to, -1]]) {
    for (let n = tree.resolveInner(pos, side); n; n = n.parent) { if (n.name === 'Paragraph' || /^(ATX|Setext)Heading/.test(n.name)) return n; if (OTHER_BLOCK.test(n.name)) break; }
  }
  return null;
}
/** a position inside fenced or indented code */
const inCode = (state, pos) => { for (let n = syntaxTree(state).resolveInner(pos, 1); n; n = n.parent) if (n.name === 'FencedCode' || n.name === 'CodeBlock') return true; return false; };

class PanelWidget extends WidgetType {
  constructor(el) { super(); this.el = el; }
  eq(o) { return o.el === this.el; }
  toDOM() { return this.el; }
  ignoreEvent() { return true; }
}

/** the tracked text: { from, to, at (where a continuation goes), orig, el }, moved along with every change */
export const aiWriterField = StateField.define({
  create: () => null,
  update(st, tr) {
    for (const e of tr.effects) if (e.is(setTarget)) return e.value;
    if (!st || !tr.docChanged) return st;
    return { ...st, from: tr.changes.mapPos(st.from, 1), to: tr.changes.mapPos(st.to, -1), at: tr.changes.mapPos(st.at, 1), lineEnd: tr.changes.mapPos(st.lineEnd, 1) };
  },
  provide: (f) => EditorView.decorations.from(f, (st) => {
    if (!st?.el) return Decoration.none;
    const list = [];
    if (st.to > st.from) list.push(Decoration.mark({ class: 'writer-target' }).range(st.from, st.to));
    list.push(Decoration.widget({ widget: new PanelWidget(st.el), block: true, side: 1 }).range(st.lineEnd));
    return Decoration.set(list, true);
  }),
});

export function codeWriter(view) {
  let pending = null;
  const doc = () => view.state.doc;
  return {
    capture(actionId) {
      const a = actionOf(actionId); if (!a) return null;
      const d = doc(); const r = view.state.selection.main; let from, to, text, at, blank = false;
      if (!r.empty) {
        from = r.from; to = r.to;
        if (to - from > LIMITS.text) return { tooLong: true }; // before any pattern runs over it
        if (to > from && d.lineAt(to).from === to) to -= 1; // a selection that ends at the start of the next line stops at the end of the one before: the answer and its panel belong there
        if (to <= from) return null;
        text = d.sliceString(from, to); at = to;
        if (FENCE.test(text) || inCode(view.state, from) || inCode(view.state, to) || codeWithin(view.state, from, to)) return null; // code is not text to rewrite
      }
      else {
        const line = d.lineAt(r.head);
        if (inCode(view.state, line.from)) return null;
        if (!line.text.trim()) { if (!a.empty) return null; from = to = at = line.from; text = ''; blank = true; }
        else {
          const para = paragraphAt(view.state, r.head, line);
          if (para) { from = para.from; to = para.to; } // the block the cursor is in, by Markdown's own boundaries (a heading, a list item and a quote are blocks of their own)
          else {
            let s = line.number, e = line.number;
            const head = HEADING.test(line.text);
            const edge = (n) => !d.line(n).text.trim() || FENCE.test(d.line(n).text) || head || HEADING.test(d.line(n).text) || inCode(view.state, d.line(n).from);
            while (s > 1 && !edge(s - 1)) s--;
            while (e < d.lines && !edge(e + 1)) e++;
            from = d.line(s).from; to = d.line(e).to;
          }
          text = d.sliceString(from, to); at = to;
        }
      }
      if (text.length > LIMITS.text) return { tooLong: true };
      const fromLine = d.lineAt(from), toLine = d.lineAt(to);
      pending = { from, to, at, orig: text, blank, lineEnd: toLine.to };
      return { text, before: d.sliceString(Math.max(0, fromLine.from - 1200), fromLine.from).slice(-LIMITS.around), after: d.sliceString(Math.min(d.length, toLine.to), Math.min(d.length, toLine.to + 1200)).slice(0, LIMITS.around), insert: !!a.insert };
    },
    mount(el) { if (pending) view.dispatch({ effects: setTarget.of({ ...pending, el }) }); },
    unmount() { if (view.state.field(aiWriterField, false)) view.dispatch({ effects: setTarget.of(null) }); pending = null; },
    check() { const st = view.state.field(aiWriterField, false); return !!st && st.to <= doc().length && st.from <= st.to && doc().sliceString(st.from, st.to) === st.orig; },
    apply(write, { insert = false } = {}) {
      const st = view.state.field(aiWriterField, false); if (!st || !this.check()) return false;
      const d = doc(); let change;
      if (st.blank) { // an empty line: blank lines stay around the new text
        const line = d.lineAt(st.from); const prev = line.number > 1 && d.line(line.number - 1).text.trim(); const next = line.number < d.lines && d.line(line.number + 1).text.trim();
        change = { from: st.from, to: st.to, insert: (prev ? '\n' : '') + write + (next ? '\n' : '') };
      } else if (insert) change = { from: st.to, insert: `\n\n${write}` };
      else change = { from: st.from, to: st.to, insert: write };
      view.dispatch({ changes: change, effects: setTarget.of(null), userEvent: 'input.ai', scrollIntoView: true }); pending = null; return true;
    },
    rect() {
      try {
        const t = view.state.field(aiWriterField, false) || pending || view.state.selection.main; const a = view.coordsAtPos(t.from), b = view.coordsAtPos(t.to);
        return { left: Math.min(a.left, b.left), right: Math.max(a.right, b.right), top: Math.min(a.top, b.top), bottom: Math.max(a.bottom, b.bottom) };
      } catch { return null; }
    },
    focus() { view.focus(); },
  };
}
