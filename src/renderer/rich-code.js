import { esc } from '../shared/escape.js';
import { t as tr, tl } from './i18n.js';
import { Extension } from '@tiptap/core';
import { parseButton } from './page-templates.js';
import CodeBlock from '@tiptap/extension-code-block';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { renderMermaid, hydrateCharts } from './markdown.js';
import { parseChartSpec, setSpecKey, CHART_TYPES } from './chart.js';
import hljs from 'highlight.js/lib/common';


/* code blocks: mermaid and chart blocks show the drawing, the source opens on demand */
const VISUAL = ['mermaid', 'chart', 'template-button'];
/* languages offered in a code block's menu (any other name typed in the file is kept) */
const LANGS = [
  ['', tl('rich', 'Plain text')],
  ['js', tl('rich', 'JavaScript')],
  ['ts', tl('rich', 'TypeScript')],
  ['json', 'JSON'],
  ['python', tl('rich', 'Python')],
  ['bash', tl('rich', 'Shell')],
  ['html', 'HTML'],
  ['css', 'CSS'],
  ['sql', 'SQL'],
  ['yaml', 'YAML'],
  ['markdown', tl('rich', 'Markdown')],
  ['java', tl('rich', 'Java')],
  ['kotlin', tl('rich', 'Kotlin')],
  ['swift', tl('rich', 'Swift')],
  ['go', tl('rich', 'Go')],
  ['rust', tl('rich', 'Rust')],
  ['c', 'C'],
  ['cpp', 'C++'],
  ['csharp', 'C#'],
  ['php', 'PHP'],
  ['ruby', tl('rich', 'Ruby')],
  ['xml', 'XML'],
  ['diff', tl('rich', 'Diff')],
  ['ini', 'INI / TOML'],
  ['mermaid', tl('rich', 'Diagram (Mermaid)')],
  ['chart', tl('rich', 'Chart')],
];

/* syntax colours in code blocks: highlight.js (as the Read view) turned into decorations; the text is never touched */
const HL = new PluginKey('codeHighlight');
const hlCache = new Map();
function highlightRanges(code, lang) {
  const key = lang + '\u0000' + code; if (hlCache.has(key)) return hlCache.get(key);
  let ranges = [];
  try {
    const html = hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
    const tpl = document.createElement('template'); tpl.innerHTML = html;
    let off = 0;
    const walk = (node, cls) => {
      for (const ch of node.childNodes) {
        if (ch.nodeType === 3) { const len = ch.nodeValue.length; if (cls) ranges.push([off, off + len, cls]); off += len; }
        else if (ch.nodeType === 1) walk(ch, [cls, ch.className].filter(Boolean).join(' '));
      }
    };
    walk(tpl.content, '');
  } catch { ranges = []; }
  if (hlCache.size > 400) hlCache.clear();
  hlCache.set(key, ranges); return ranges;
}
// a page with more top-level blocks than this lays out only what is on screen (CSS content-visibility on .rich-large):
// at 400 sections (about 2,000 blocks) laying out every block cost a 30 ms reflow per keystroke and most of the open
export const LARGE_BLOCKS = 600;
export const CodeHighlight = Extension.create({
  name: 'codeHighlight',
  addProseMirrorPlugins() {
    const blockDeco = (n, pos, deco) => {
      const lang = (n.attrs.language || '').toLowerCase();
      if (!lang || VISUAL.includes(lang) || !hljs.getLanguage(lang) || n.content.size > 60000) return;
      for (const [a, b, cls] of highlightRanges(n.textContent, lang)) deco.push(Decoration.inline(pos + 1 + a, pos + 1 + b, { class: cls }));
    };
    const build = (doc) => {
      const deco = [];
      doc.descendants((n, pos) => { if (n.type.name !== 'codeBlock') return true; blockDeco(n, pos, deco); return false; });
      return DecorationSet.create(doc, deco);
    };
    // an edit re-highlights only the code blocks it touched: the rest of the set is mapped (a keystroke in a long page
    // used to walk every block)
    const update = (tr, old) => {
      let from = Infinity, to = -Infinity;
      tr.mapping.maps.forEach((map, i) => map.forEach((_s, _e, ns, ne) => { const rest = tr.mapping.slice(i + 1); from = Math.min(from, rest.map(ns, -1)); to = Math.max(to, rest.map(ne, 1)); }));
      let set = old.map(tr.mapping, tr.doc);
      if (from > to) return set;
      from = Math.max(0, from); to = Math.min(tr.doc.content.size, to);
      // what lay in the changed range goes first: a block that stopped being code (or changed language) keeps no colours
      set = set.remove(set.find(from, to));
      tr.doc.nodesBetween(from, to, (n, pos) => {
        if (n.type.name !== 'codeBlock') return true;
        const deco = []; blockDeco(n, pos, deco);
        set = set.remove(set.find(pos, pos + n.nodeSize)).add(tr.doc, deco);
        return false;
      });
      return set;
    };
    return [new Plugin({
      key: HL,
      state: { init: (_, st) => build(st.doc), apply: (tr, old) => (tr.docChanged ? update(tr, old) : old) },
      props: { decorations: (st) => HL.getState(st) },
    })];
  },
});
/* X3: a locked page takes no edit from any path (keys, input rules, paste, drop); loading the file (setContent without update) still works */
export const PageLockGuard = Extension.create({
  name: 'pageLockGuard',
  addProseMirrorPlugins() {
    const ed = this.editor;
    return [new Plugin({ key: new PluginKey('pageLockGuard'), filterTransaction: (tr) => !(ed.storage.pageLock?.on && tr.docChanged && !tr.getMeta('preventUpdate')) })];
  },
});
export const FolioCodeBlock = CodeBlock.extend({
  addOptions() { return { ...this.parent?.(), readNote: null, isDark: () => false, onTemplateButton: null, onCopy: null }; },
  /* Mod+Alt+C is the Format painter; TipTap's default would also toggle a code block. Code stays on the / menu, the ribbon and ``` */
  addKeyboardShortcuts() { const k = { ...this.parent?.() }; delete k['Mod-Alt-c']; return k; },
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('div'); dom.className = 'rich-code';
      const pre = document.createElement('pre'); const code = document.createElement('code'); pre.appendChild(code);
      const preview = document.createElement('div'); preview.className = 'rich-code-preview'; preview.contentEditable = 'false';
      const bar = document.createElement('div'); bar.className = 'rich-code-bar'; bar.contentEditable = 'false';
      dom.append(bar, preview, pre);
      let lang = node.attrs.language || '', timer, editing = false, wrapped = false;
      const opts = this.options;
      const draw = (text) => {
        clearTimeout(timer);
        timer = setTimeout(async () => {
          if (lang === 'mermaid') { preview.innerHTML = '<div class="mermaid"><pre class="mermaid-src" hidden></pre></div>'; preview.querySelector('.mermaid-src').textContent = text; await renderMermaid(preview, opts.isDark()); }
          if (lang === 'template-button') {
            const b = parseButton(text);
            preview.innerHTML = `<button type="button" class="btn template-btn" data-tip="Inserts the template “${esc(b.template || '?')}” ${b.where === 'above' ? 'above' : 'below'} this button">${opts.plusIcon || ''}<span>${esc(b.label)}</span></button>`;
            return;
          }
          if (lang === 'chart') { preview.innerHTML = `<div class="chart-block" data-spec="${encodeURIComponent(text)}"></div>`; await hydrateCharts(preview, opts.readNote); }
        }, 250);
      };
      const sync = (n) => {
        lang = n.attrs.language || '';
        const visual = VISUAL.includes(lang);
        dom.classList.toggle('is-visual', visual); dom.classList.toggle('is-editing', !visual || editing);
        const known = LANGS.some(([v]) => v === lang);
        const select = `<select class="rich-code-lang" aria-label="${tr('rich.code-language')}">${(known ? LANGS : [[lang, lang], ...LANGS]).map(([v, l]) => `<option value="${v}"${v === lang ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
        const tools = `<span class="rich-code-tools"><button type="button" class="rich-code-tool" data-tool="copy" aria-label="${tr('rich.copy-code')}">${tr('rich.copy-code')}</button><button type="button" class="rich-code-tool" data-tool="wrap" aria-pressed="${wrapped}" aria-label="${tr('rich.wrap-code')}">${tr('rich.wrap-code')}</button></span>`;
        dom.classList.toggle('is-wrapped', wrapped);
        // a chart's bar also changes its type and value labels; each rewrites one line of the block (setSpecKey)
        let chartTools = '';
        if (lang === 'chart') {
          const spec = parseChartSpec(n.textContent);
          chartTools = `<span class="rich-code-tools"><select class="rich-chart-type" aria-label="${tr('rich.chart-type')}">${CHART_TYPES.map(([v, l]) => `<option value="${v}"${spec.type === v ? ' selected' : ''}>${tl('chart', l)}</option>`).join('')}</select><button type="button" class="rich-code-tool" data-tool="labels" aria-pressed="${!!spec.labels}">${tr('rich.value-labels')}</button></span>`;
        }
        bar.innerHTML = visual ? `<span>${lang === 'chart' ? 'Chart' : lang === 'template-button' ? 'Template button' : 'Diagram'}</span>${chartTools}<button type="button" class="btn btn-quiet">${editing ? 'Done' : 'Edit source'}</button>` : select + tools;
        if (visual) draw(n.textContent); else preview.innerHTML = '';
      };
      const setChartKey = (key, value) => {
        if (typeof getPos !== 'function') return;
        const text = setSpecKey(node.textContent, key, value); if (text === node.textContent) return;
        const pos = getPos(); editor.view.dispatch(editor.state.tr.replaceWith(pos + 1, pos + node.nodeSize - 1, editor.schema.text(text)));
      };
      bar.addEventListener('change', (e) => {
        if (e.target.closest('.rich-chart-type')) { setChartKey('type', e.target.value); return; }
        const sel = e.target.closest('select'); if (!sel || typeof getPos !== 'function') return;
        editor.view.dispatch(editor.state.tr.setNodeMarkup(getPos(), undefined, { ...node.attrs, language: sel.value || null }));
        editor.commands.focus();
      });
      bar.addEventListener('click', (e) => { // Copy puts the code on the clipboard; Wrap only changes how it is drawn (never saved)
        const tool = e.target.closest('.rich-code-tool'); if (!tool) return;
        if (tool.dataset.tool === 'labels') setChartKey('labels', tool.getAttribute('aria-pressed') !== 'true');
        else if (tool.dataset.tool === 'copy') opts.onCopy?.(node.textContent); else { wrapped = !wrapped; dom.classList.toggle('is-wrapped', wrapped); tool.setAttribute('aria-pressed', String(wrapped)); }
      });
      bar.addEventListener('mousedown', (e) => {
        const tool = e.target.closest('.rich-code-tool');
        if (tool) { e.preventDefault(); return; } // keep the caret; the action runs on click, so Enter and Space work too
        if (!e.target.closest('button')) return;
        e.preventDefault(); editing = !editing; sync(node);
        if (editing && typeof getPos === 'function') editor.chain().focus().setTextSelection(getPos() + 1).run();
      });
      preview.addEventListener('dblclick', (e) => { if (e.target.closest('.template-btn')) return; editing = true; sync(node); });
      preview.addEventListener('click', (e) => { if (!e.target.closest('.template-btn') || typeof getPos !== 'function') return; const b = parseButton(node.textContent); opts.onTemplateButton?.(b, b.where === 'above' ? getPos() : getPos() + node.nodeSize); });
      sync(node);
      return { dom, contentDOM: code, update(n) { if (n.type !== node.type) return false; node = n; sync(n); return true; }, stopEvent: (e) => bar.contains(e.target) || preview.contains(e.target), ignoreMutation: (m) => !code.contains(m.target) };
    };
  },
});
