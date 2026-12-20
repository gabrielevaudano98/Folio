import { esc } from '../shared/escape.js';
import { t as tr, tl } from './i18n.js';
import { tailLength, parseMention, mentionText, whenLabel, remindAt, startOf } from './page-when.js';
import { Extension, InputRule } from '@tiptap/core';
import katex from 'katex';
import Typography from '@tiptap/extension-typography';
import Suggestion, { exitSuggestion } from '@tiptap/suggestion';
import { filterInserts, runInsert, turnIdAtSelection } from './inserts.js';
import { mentionEntries, TAG, FIELD, statusClass } from './page-mentions.js';
import { highlight } from './fuzzy.js';
import { blockCmd, currentBlock } from './page-blocks.js';
import { icons } from './icons.js';
import { Plugin, PluginKey, NodeSelection, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { render } from './markdown.js';
import { FolioRaw } from './page-schema.js';
import { InlineMath, BlockMath, FootnoteRef, FootnoteInline, FootnoteDef, Align, PageImage, mediaKind, webProvider } from './page-syntax.js';


/** `![[Note#Heading]]` alone on a line is shown live under the line (read-only; the text stays as written) */
function embedCard(target, opts) {
  const box = document.createElement('div'); box.className = 'rich-embed'; box.contentEditable = 'false'; box.setAttribute('role', 'group'); box.setAttribute('aria-label', `Embedded ${target}`);
  box.innerHTML = '<div class="rich-embed-bar"><span></span><button type="button" class="btn btn-quiet">' + tr('rich.open') + '</button></div><div class="rich-embed-body prose">' + tr('rich.loading') + '</div>';
  box.querySelector('span').textContent = target; box.querySelector('button').onclick = () => opts.onWikiLink?.(target);
  Promise.resolve(opts.preview(target)).then(
    (html) => {
      box.querySelector('.rich-embed-body').innerHTML = html || '<p class="rich-embed-missing">' + tr('rich.this-target-does-not-exist-yet') + '</p>';
    },
    () => {
      box.querySelector('.rich-embed-body').textContent = tl('rich', 'Could not load this embed.');
    },
  );
  return box;
}

/* callouts and [[wiki links]] are drawn, the Markdown text stays as written.
   Chips (Notion style): a [[link]], a day, a person, a status or an inline field is drawn as a small label in place of its
   source; the source text stays in the document (hidden, font-size 0) and shows again while the caret is inside it, as in
   Obsidian's Live Preview. Backspace after a chip removes it whole. */
const CHIP_RE = /\[\[\d{4}-\d{2}-\d{2}\]\]\{[^{}\n]{1,60}\}|!?\[\[[^\]\n]+\]\]|\[[A-Za-z][\w ]{0,29}?::[ \t]*[^\]\n]{0,80}?[ \t]*\]/g;
/** chips of the textblock around `pos`: [{from, to}] in document positions */
function chipsNear(doc, pos) {
  const $p = doc.resolve(pos); const parent = $p.parent; if (!parent.isTextblock || parent.type.spec.code) return { list: [], off: 0, start: 0 };
  const start = $p.start(); let text = '';
  parent.forEach((ch) => { text += ch.isText ? (ch.marks.some((m) => m.type.name === 'code') ? '\0'.repeat(ch.text.length) : ch.text) : '\0'.repeat(ch.nodeSize); }); // inline code is literal text, never a chip
  const list = []; CHIP_RE.lastIndex = 0; let m;
  while ((m = CHIP_RE.exec(text))) {
    if (m[0][0] === '!') continue;
    let len = m[0].length; const end = m[0].indexOf(']]{');
    if (end > 0 && !tailLength(m[0].slice(end + 2))) { len = end + 2; CHIP_RE.lastIndex = m.index + len; } // braces that are not a date tail are ordinary text
    list.push({ from: start + m.index, to: start + m.index + len });
  }
  return { list, off: $p.parentOffset, start };
}
/** the chip the caret is strictly inside (its source is shown), or null */
function chipUnderCaret(state) {
  const head = state.selection.head; const { list } = chipsNear(state.doc, head);
  return list.find((c) => head > c.from && head < c.to) || null;
}
const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/; // the same days linkKind() and link health accept
/** what a [[link]] reads as: its alias, else "Name" or "Name › Heading" (folders and .md dropped) */
function linkLabel(inner) {
  const [target, alias] = inner.split('|'); if (alias && alias.trim()) return alias.trim().replace(/^@/, '');
  const [doc, part] = target.split('#'); const name = doc.trim().split('/').pop().replace(/\.(md|markdown|mdx|txt)$/i, '');
  return part && !part.startsWith('^') ? `${name || ''} › ${part.trim()}`.replace(/^ › /, '') : name || target;
}
function chipEl(cls, label, data) {
  const s = document.createElement('span'); s.className = cls; s.contentEditable = 'false'; s.textContent = label;
  for (const [k, v] of Object.entries(data)) if (v != null) s.setAttribute(k, String(v));
  return s;
}

export const Decorate = Extension.create({
  name: 'folioDecorate',
  addOptions() { return { onWikiLink: null, onPeek: null, resolveValue: null, linkKind: null, preview: null, onTag: null, onStatus: null, onDate: null, dayLabel: null, dayTitle: null, dayTense: null }; },
  addProseMirrorPlugins() {
    const opts = this.options;
    const hover = { el: null, card: null, timer: 0, seq: 0, hide() { clearTimeout(this.timer); this.seq++; this.card?.remove(); this.card = null; this.el = null; } };
    /* open a page preview after a short rest on a link */
    const onOver = (view, e) => {
          const el = e.target.closest?.('.rich-wikilink:not(.is-missing):not(.is-date)');
          if (!el || !opts.preview || el === hover.el) return false;
          hover.hide(); hover.el = el;
          hover.timer = setTimeout(async () => {
            const n = ++hover.seq; const html = await Promise.resolve(opts.preview(el.dataset.target)).catch(() => null);
            if (!html || n !== hover.seq || hover.el !== el || !el.isConnected) return;
            const card = document.createElement('div'); card.className = 'rich-hover prose'; card.setAttribute('role', 'tooltip'); card.innerHTML = html;
            document.body.append(card); hover.card = card;
            const r = el.getBoundingClientRect(), h = card.offsetHeight;
            card.style.left = Math.max(8, Math.min(r.left, innerWidth - card.offsetWidth - 8)) + 'px';
            card.style.top = (innerHeight - r.bottom - 8 >= h ? r.bottom + 6 : Math.max(8, r.top - h - 6)) + 'px';
          }, 450);
          return false;
        };
    const build = (doc, reveal) => {
      const deco = [];
      const chip = (from, to, cls, label, data) => {
        if (reveal && reveal.from === from) return false;
        deco.push(Decoration.inline(from, to, { class: 'rich-chip-src', 'aria-hidden': 'true' }));
        deco.push(Decoration.widget(from, () => chipEl(`rich-chip ${cls}`, label, { ...data, 'data-from': from, 'data-to': to }), { side: 1, key: `chip:${from}:${to}:${cls}:${label}`, ignoreSelection: true }));
        return true;
      };
      // the parent and the end of its content come from the walk itself: resolving each text node's position cost two
      // tree searches per node, most of a keystroke's time on a long page
      let blockEnd = -1;
      doc.descendants((n, pos, parent) => {
        if (n.isTextblock) blockEnd = pos + n.nodeSize - 1;
        if (n.type.name === 'paragraph' && n.childCount === 1 && n.firstChild.isText && opts.preview) {
          const em = /^!\[\[([^\]\n|]+)(?:\|[^\]\n]*)?\]\]$/.exec(n.firstChild.text.trim());
          if (em) deco.push(Decoration.widget(pos + n.nodeSize, () => embedCard(em[1], opts), { side: -1, key: 'embed:' + em[1] + ':' + opts.version?.() }));
        }
        if (n.type.name === 'paragraph' && n.childCount === 1 && n.firstChild.isText) {
          const link = n.firstChild.marks.find((m) => m.type.name === 'link'); const href = link?.attrs.href || '';
          if (link && href && !/\.(md|markdown)(#.*)?$/i.test(href)) {
            const web = /^https?:/i.test(href);
            const host = web ? href.replace(/^https?:\/\/(?:www\.)?([^/]+).*$/i, '$1') : href.split('/').pop();
            deco.push(Decoration.node(pos, pos + n.nodeSize, { class: web ? 'rich-bookmark' : 'rich-filecard', 'data-host': web && link.attrs.title ? `${link.attrs.title} · ${host}` : host }));
          }
        }
        if (n.isText) {
          const code = n.marks.some((mk) => mk.type.name === 'code') || parent.type.spec.code; // inline code and code blocks stay literal
          const bid = /\s\^[A-Za-z0-9-]+\s*$/.exec(n.text);
          if (bid && pos + n.nodeSize === blockEnd) deco.push(Decoration.inline(pos + bid.index, pos + n.text.length, { class: 'rich-block-id', title: tr('rich.block-id-links-like-note-id-point-here') }));
          const re = /\[\[([^\]\n]+)\]\]/g; let m;
          while ((m = re.exec(n.text))) {
            const embed = n.text[m.index - 1] === '!';
            const target = m[1].replace(/\|.*$/, ''); const kind = embed ? null : opts.linkKind?.(target);
            const from = pos + m.index - (embed ? 1 : 0), to = pos + m.index + m[0].length;
            const title = embed ? tl('rich', 'Embedded in the Read view and on slides. Ctrl or ⌘ click to open') : kind === 'missing' ? tl('rich', 'No page with this name yet. Ctrl or ⌘ click to create it') : tl('rich', 'Ctrl or ⌘ click to open');
            if (!embed && !code) {
              const day = kind === 'date' && DAY_ONLY.test(target.trim()) && !m[1].includes('|');
              let bs = 0; while (m.index - 1 - bs >= 0 && n.text[m.index - 1 - bs] === '\\') bs++; // an escaped bracket is literal text, as in the Read view and the scanner
              const tail = day && !(bs % 2) ? tailLength(n.text.slice(m.index + m[0].length)) : 0; // [[2026-12-01]]{09:00 remind}: one chip
              const w = tail ? parseMention(n.text.slice(m.index, m.index + m[0].length + tail)) : null;
              let cls = `rich-wikilink${kind && kind !== 'doc' ? ' is-' + kind : ''}${day ? ' is-' + (opts.dayTense?.(target.trim()) || 'future') : ''}`;
              if (w?.remind != null) { cls += ' is-remind'; if ((startOf(w) || remindAt(w)) <= (opts.now?.() || new Date()) || opts.dayTense?.(w.day) === 'today') cls += ' is-due'; } // Notion: red on the day and after
              const dl = (d) => opts.dayLabel?.(d) || d;
              const label = w ? whenLabel(w, dl) : day ? dl(target.trim()) : linkLabel(m[1]);
              if (
                chip(from, to + tail, cls, label, {
                  'data-target': target,
                  'data-day': day ? target.trim() : null,
                  'data-when': w ? n.text.slice(m.index + m[0].length, m.index + m[0].length + tail) : null,
                  title: day ? opts.dayTitle?.(target.trim()) || title : title,
                  role: 'link',
                  tabindex: '-1',
                })
              ) {
                re.lastIndex = m.index + m[0].length + tail;
                continue;
              }
            }
            deco.push(Decoration.inline(from, to, { class: embed ? 'rich-ref' : `rich-wikilink${kind && kind !== 'doc' ? ' is-' + kind : ''}`, 'data-target': target, title }));
          }
          if (!code) {
            TAG.lastIndex = 0; let t;
            while ((t = TAG.exec(n.text))) { const from = pos + t.index + t[1].length; deco.push(Decoration.inline(from, from + t[2].length + 1, { class: 'rich-tag', title: tr('rich.tag-ctrl-or-click-to-see-every-page-wi') })); }
            FIELD.lastIndex = 0; let f;
            while ((f = FIELD.exec(n.text))) {
              const key = f[1].trim().toLowerCase(); const from = pos + f.index, to = from + f[0].length;
              const cls = key === 'status' ? `rich-field rich-status is-${statusClass(f[2])}` : 'rich-field';
              if (!chip(from, to, cls, f[2].trim() || '—', { 'data-key': key, 'data-name': key === 'status' ? null : f[1].trim(), title: key === 'status' ? tl('rich', 'Status') : f[1], role: key === 'status' ? 'button' : null, tabindex: '-1' }))
                deco.push(Decoration.inline(from, to, { class: cls, 'data-key': key }));
            }
          }
          const rv = /\{\{([^}\n]+?)\}\}/g;
          while ((m = rv.exec(n.text))) {
            const raw = m[1].trim(); const end = pos + m.index + m[0].length;
            deco.push(Decoration.inline(pos + m.index, end, { class: 'rich-ref', 'data-target': raw.replace(/\|.*$/, ''), title: tr('rich.live-value-ctrl-or-click-to-open-the-s') }));
            if (opts.resolveValue)
              deco.push(
                Decoration.widget(
                  end,
                  () => {
                    const sp = document.createElement('span');
                    sp.className = 'rich-ref-out';
                    sp.contentEditable = 'false';
                    sp.textContent = '…';
                    opts.resolveValue(raw).then(
                      (v) => {
                        sp.textContent = '= ' + v;
                      },
                      (e) => {
                        sp.textContent = '= ?';
                        sp.title = e.message;
                        sp.classList.add('is-broken');
                      },
                    );
                    return sp;
                  },
                  { side: 1, key: 'ref:' + raw + ':' + end },
                ),
              );
          }
        }
      });
      return deco;
    };
    const KEY = new PluginKey('folioDecorate');
    /* a chip's text, from its document range */
    const chipText = (state, from, to) => state.doc.textBetween(from, to, '\0', '\0');
    /* a menu or the date popover can stay open while the page changes (typing, an AI edit, a reload): only write if the chip is still there */
    const replaceChip = (view, from, to, text, was, { focus = true } = {}) => {
      const doc = view.state.doc; if (to > doc.content.size || (was != null && doc.textBetween(from, to, '\0', '\0') !== was)) return false;
      if (text === was) return true;
      const tr = text ? view.state.tr.insertText(text, from, to) : view.state.tr.delete(from, to); view.dispatch(tr); if (focus) view.focus();
      return true;
    };
    /* what clicking a chip (or Alt+Enter beside it) does */
    const activate = (view, from, to, el, { modifier = false } = {}) => {
      const src = chipText(view.state, from, to);
      const st = /^\[(status)::[ \t]*([^\]\n]*?)[ \t]*\]$/i.exec(src);
      if (st && opts.onStatus) { opts.onStatus(el, st[2], (v) => replaceChip(view, from, to, `[${st[1]}:: ${v}]`, src)); return true; }
      if (/^\[[A-Za-z][\w ]{0,29}?::/.test(src)) { view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from + src.indexOf('::') + 2)).scrollIntoView()); view.focus(); return true; }
      const when = parseMention(src);
      if (when && opts.onDate && !modifier) {
        // the popover writes as you change it (time, end, reminder) and stays open; each write checks the chip is still there
        let cur = src;
        const apply = (v, { live = false } = {}) => { const text = v == null ? '' : typeof v === 'string' ? `[[${v}]]` : mentionText(v); if (replaceChip(view, from, from + cur.length, text, cur, { focus: !live })) cur = text; };
        opts.onDate(el, when, apply, () => opts.onWikiLink?.(when.day)); return true;
      }
      const lk = /^\[\[([^\]\n]+)\]\]/.exec(src); if (!lk) return false;
      const target = lk[1].replace(/\|.*$/, '').trim();
      opts.onWikiLink?.(target); return true;
    };
    return [new Plugin({
      key: KEY,
      state: {
        init: (_, s) => { const reveal = chipUnderCaret(s); return { set: DecorationSet.create(s.doc, build(s.doc, reveal)), reveal }; },
        apply: (tr, old, _o, s) => {
          const reveal = tr.selectionSet || tr.docChanged ? chipUnderCaret(s) : old.reveal;
          const same = (reveal?.from ?? -1) === (old.reveal?.from ?? -1) && (reveal?.to ?? -1) === (old.reveal?.to ?? -1);
          if (tr.docChanged || !same || tr.getMeta('folioRedecorate')) return { set: DecorationSet.create(tr.doc, build(tr.doc, reveal)), reveal };
          return old;
        },
      },
      /* the link preview card belongs to a chip: when the page changes and the chip is redrawn, the card goes with it */
      view: () => ({ update(v, prev) { if (v.state.doc !== prev.doc) { hover.hide(); hover.typing = true; } else if (hover.el && !hover.el.isConnected) hover.hide(); }, destroy() { hover.hide(); } }), // while typing no card opens until the pointer really moves (Notion)
      props: {
        decorations(state) { return KEY.getState(state).set; },
        handleDOMEvents: {
          mousemove(view, e) { if (!hover.typing) return false; hover.typing = false; return onOver(view, e); }, // the first real move counts as the hover
          mouseover(view, e) { return hover.typing ? false : onOver(view, e); },
          mouseout(view, e) { const el = e.target.closest?.('.rich-wikilink'); if (el && el === hover.el && !el.contains(e.relatedTarget)) hover.hide(); return false; },
          keydown() { hover.hide(); return false; },
          scroll() { hover.hide(); return false; },
          /* a chip is one thing: a press never puts the caret into its hidden source */
          mousedown(view, e) {
            const el = e.target.closest?.('.rich-chip'); if (!el || e.button !== 0) return false;
            e.preventDefault(); hover.hide();
            const from = +el.dataset.from, to = +el.dataset.to; if (!(to > from)) return true;
            if (e.altKey) { view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from + 1))); view.focus(); return true; } // Alt-click: edit the source
            if (e.shiftKey && opts.onPeek && el.dataset.target && !el.classList.contains('is-missing') && !el.dataset.day) { opts.onPeek(el.dataset.target); return true; } // Shift-click: peek at the page beside this one (Notion's side peek)
            activate(view, from, to, el, { modifier: e.ctrlKey || e.metaKey });
            return true;
          },
        },
        /* from the keyboard: Alt+Enter with the caret in or right beside a chip does what clicking it does;
           Backspace right after a chip (Delete right before it) removes the whole chip */
        handleKeyDown(view, e) {
          const { state } = view;
          const sel = state.selection;
          if ((e.key === 'Backspace' || e.key === 'Delete') && sel.empty && !e.altKey && !e.ctrlKey && !e.metaKey) {
            const at = sel.head;
            const { list } = chipsNear(state.doc, at);
            const c = list.find((x) => (e.key === 'Backspace' ? x.to === at : x.from === at));
            if (c && !chipUnderCaret(state)) {
              e.preventDefault();
              view.dispatch(state.tr.delete(c.from, c.to));
              return true;
            }
            return false;
          }
          if (e.key !== 'Enter' || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return false;
          const at = sel.head;
          const { list } = chipsNear(state.doc, at);
          const c = list.find((x) => at >= x.from && at <= x.to);
          if (c) {
            e.preventDefault();
            const el = view.dom.querySelector(`.rich-chip[data-from="${c.from}"]`) || view.domAtPos(c.from).node.parentElement || view.dom;
            activate(view, c.from, c.to, el);
            return true;
          }
          let node = view.root.getSelection?.()?.anchorNode;
          if (!node || !view.dom.contains(node)) {
            try {
              node = view.domAtPos(sel.from).node;
            } catch {
              return false;
            }
          }
          const tag = (node.nodeType === 3 ? node.parentElement : node)?.closest?.('.rich-tag, .rich-ref');
          if (!tag) return false;
          e.preventDefault();
          if (tag.classList.contains('rich-tag')) {
            const { $from } = sel;
            const off = $from.parentOffset,
              txt = $from.parent.textContent;
            let t = tag.textContent;
            for (const m of txt.matchAll(/#[\p{L}\p{N}_\/-]+/gu)) if (off >= m.index && off <= m.index + m[0].length) t = m[0];
            opts.onTag?.(t.replace(/^#/, ''));
            return true;
          } // the chip can be split in two by an open suggestion: read the whole tag from the text
          if (tag.dataset.target) {
            opts.onWikiLink?.(tag.dataset.target);
            return true;
          }
          return false;
        },
        handleClick(view, pos, event) {
          const tag = event.target.closest?.('.rich-tag');
          if (tag && (event.metaKey || event.ctrlKey)) { opts.onTag?.(tag.textContent.replace(/^#/, '')); return true; }
          const el = event.target.closest?.('.rich-wikilink, .rich-ref');
          if (el && !el.classList.contains('rich-chip') && (event.metaKey || event.ctrlKey)) { opts.onWikiLink?.(el.dataset.target); return true; }
          return false;
        },
      },
    })];
  },
});

/* A block shown drawn and edited as source in place: raw Markdown, block maths */
function sourceBlockView({ attr, label, draw, clean = (v) => v.replace(/^\n+|\s+$/g, '') }) {
  return ({ node, editor, getPos }) => {
    const dom = document.createElement('div'); dom.className = `rich-raw rich-${node.type.name}`; dom.contentEditable = 'false';
    const bar = document.createElement('div'); bar.className = 'rich-raw-bar';
    bar.innerHTML = `<span>${label}</span><button type="button" class="btn btn-quiet">${tr('rich.edit-source')}</button>`;
    const preview = document.createElement('div'); preview.className = 'rich-raw-preview prose';
    const area = document.createElement('textarea'); area.className = 'rich-raw-src'; area.spellcheck = false; area.setAttribute('aria-label', `${label}: source`); area.hidden = true;
    dom.append(bar, preview, area);
    const btn = bar.querySelector('button');
    let editing = false;
    const fit = () => { area.style.height = 'auto'; area.style.height = area.scrollHeight + 'px'; };
    const open = () => {
      if (editing) return; editing = true; dom.classList.add('raw-editing'); btn.textContent = tl('rich', 'Done');
      area.hidden = false; area.value = node.attrs[attr]; fit(); area.focus();
    };
    const close = () => {
      if (!editing) return; editing = false; dom.classList.remove('raw-editing'); btn.textContent = tl('rich', 'Edit source'); area.hidden = true;
      const pos = typeof getPos === 'function' ? getPos() : null;
      const value = clean(area.value);
      if (value !== node.attrs[attr] && pos != null) {
        if (value.trim()) editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, [attr]: value }));
        else editor.view.dispatch(editor.state.tr.delete(pos, pos + node.nodeSize));
      } else draw(preview, node.attrs[attr]);
      editor.commands.focus();
    };
    dom.folioOpen = open;
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    btn.addEventListener('click', () => (editing ? close() : open()));
    preview.addEventListener('dblclick', open);
    preview.addEventListener('click', (e) => { if (e.target.closest('a')) e.preventDefault(); });
    area.addEventListener('input', fit);
    area.addEventListener('blur', () => setTimeout(close, 0));
    area.addEventListener('keydown', (e) => { if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); close(); } });
    draw(preview, node.attrs[attr]);
    if (!node.attrs[attr]) requestAnimationFrame(open);
    return {
      dom,
      update(n) { if (n.type !== node.type) return false; node = n; if (!editing) draw(preview, n.attrs[attr]); return true; },
      selectNode() { dom.classList.add('raw-selected'); },
      deselectNode() { dom.classList.remove('raw-selected'); },
      stopEvent: (e) => area.contains(e.target) || bar.contains(e.target),
      ignoreMutation: () => true,
    };
  };
}

/* An inline atom shown drawn and edited as source in place: inline maths, inline footnotes */
function sourceInlineView({ attr, className, draw, title }) {
  return ({ node, editor, getPos }) => {
    const dom = document.createElement('span'); dom.className = className; dom.contentEditable = 'false';
    let editing = false;
    const paint = () => { draw(dom, node.attrs[attr]); dom.classList.toggle('is-empty', !node.attrs[attr]); if (title) dom.title = title(node.attrs[attr]); };
    const open = () => {
      if (editing) return; editing = true;
      const input = document.createElement('input'); input.className = 'rich-src-input'; input.spellcheck = false; input.value = node.attrs[attr];
      input.setAttribute('aria-label', title ? title('') : tl('rich', 'Source'));
      input.size = Math.max(4, input.value.length + 1);
      dom.replaceChildren(input); input.focus(); input.select();
      const done = (commit) => {
        if (!editing) return; editing = false;
        const pos = typeof getPos === 'function' ? getPos() : null;
        const value = input.value.trim();
        if (commit && pos != null && value !== node.attrs[attr]) {
          const tr = value ? editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, [attr]: value }) : editor.state.tr.delete(pos, pos + node.nodeSize);
          editor.view.dispatch(tr);
        } else if (!value && pos != null && !node.attrs[attr]) editor.view.dispatch(editor.state.tr.delete(pos, pos + node.nodeSize));
        else paint();
        const at = (typeof getPos === 'function' ? getPos() : null);
        editor.chain().focus().setTextSelection(at == null ? editor.state.selection.from : Math.min(editor.state.doc.content.size, at + (value ? node.nodeSize : 0))).run();
      };
      input.addEventListener('input', () => { input.size = Math.max(4, input.value.length + 1); });
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); done(e.key !== 'Escape' || !!node.attrs[attr]); } });
      input.addEventListener('blur', () => done(true));
    };
    dom.folioOpen = open;
    dom.addEventListener('dblclick', open);
    paint();
    if (!node.attrs[attr]) requestAnimationFrame(open);
    return {
      dom,
      update(n) { if (n.type !== node.type) return false; node = n; if (!editing) paint(); return true; },
      stopEvent: (e) => e.target instanceof HTMLInputElement,
      ignoreMutation: () => true,
    };
  };
}

/* Enter on a selected atom opens its source */
const openOnEnter = (name) => function () {
  return { Enter: () => { const s = this.editor.state.selection; if (!(s instanceof NodeSelection) || s.node.type.name !== name) return false; this.editor.view.nodeDOM(s.from)?.folioOpen?.(); return true; } };
};

const katexHtml = (latex, display) => { try { return katex.renderToString(latex || '', { displayMode: display, throwOnError: false, strict: 'ignore' }); } catch { return ''; } };

/* Markdown the editor cannot hold without loss: drawn, edited as source, written back exactly as typed */
export const RawBlock = FolioRaw.extend({
  addKeyboardShortcuts: openOnEnter('folioRaw'),
  addNodeView() {
    return sourceBlockView({
      attr: 'source', label: tr('rich.kept-as-written'),
      draw: (el, src) => {
        el.innerHTML = render(src);
        if (!el.textContent.trim() && !el.querySelector('img, svg, table, hr, math')) { el.innerHTML = '<pre class="rich-raw-plain"></pre>'; el.firstChild.textContent = src; }
      },
    });
  },
});
export const BlockMathView = BlockMath.extend({
  addKeyboardShortcuts: openOnEnter('blockMath'),
  addInputRules() {
    return [new InputRule({ find: /^\$\$\s$/, handler: ({ state, range }) => {
      const $from = state.doc.resolve(range.from);
      state.tr.replaceWith($from.before(), $from.after(), this.type.create({ latex: '' }));
    } })];
  },
  addNodeView() {
    return sourceBlockView({ attr: 'latex', label: tr('rich.maths'), clean: (v) => v.replace(/^\n+|\s+$/g, ''), draw: (el, v) => { el.innerHTML = v ? katexHtml(v, true) : '<p class="rich-raw-plain">' + tr('rich.empty-formula') + '</p>'; } });
  },
});
export const InlineMathView = InlineMath.extend({
  addKeyboardShortcuts: openOnEnter('inlineMath'),
  addNodeView() { return sourceInlineView({ attr: 'latex', className: 'rich-math', draw: (el, v) => { el.innerHTML = katexHtml(v, false); }, title: () => tl('rich', 'Maths (double-click or Enter to edit)') }); },
});
export const FootnoteInlineView = FootnoteInline.extend({
  addKeyboardShortcuts: openOnEnter('footnoteInline'),
  addNodeView() { return sourceInlineView({ attr: 'text', className: 'rich-fn is-inline', draw: (el) => { el.textContent = '*'; }, title: (v) => (v ? `Note: ${v}` : tl('rich', 'Note text')) }); },
});
const footnoteText = (doc, label) => { let t = ''; doc.descendants((n) => { if (!t && n.type.name === 'footnoteDef' && n.attrs.label === label) t = n.textContent; return !t; }); return t; };
export const FootnoteRefView = FootnoteRef.extend({
  addNodeView() {
    return ({ node, editor }) => {
      const dom = document.createElement('sup'); dom.className = 'rich-fn'; dom.contentEditable = 'false';
      const paint = () => { dom.textContent = node.attrs.label; };
      dom.addEventListener('mouseenter', () => { const t = footnoteText(editor.state.doc, node.attrs.label); dom.title = t ? `${t}\n\nCtrl or ⌘ click to go to the note` : tl('rich', 'No text for this footnote yet'); });
      dom.addEventListener('click', (e) => {
        if (!(e.metaKey || e.ctrlKey)) return;
        let at = null; editor.state.doc.descendants((n, pos) => { if (at == null && n.type.name === 'footnoteDef' && n.attrs.label === node.attrs.label) at = pos; return at == null; });
        if (at != null) { editor.chain().focus().setTextSelection(at + 1).scrollIntoView().run(); }
      });
      paint();
      return { dom, update(n) { if (n.type !== node.type) return false; node = n; paint(); return true; }, ignoreMutation: () => true };
    };
  },
});
export const FootnoteDefView = FootnoteDef.extend({
  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement('div'); dom.className = 'rich-fn-def';
      const label = document.createElement('span'); label.className = 'rich-fn-label'; label.contentEditable = 'false';
      const body = document.createElement('div'); body.className = 'rich-fn-body';
      label.textContent = `${node.attrs.label}.`; dom.append(label, body);
      return { dom, contentDOM: body, update(n) { if (n.type !== node.type) return false; node = n; label.textContent = `${n.attrs.label}.`; return true; } };
    };
  },
});
/* smart quotes and dashes, switchable in Settings */
export const SmartTypography = Typography.extend({
  addOptions() { return { ...this.parent?.(), enabled: () => true }; },
  addInputRules() {
    const on = this.options.enabled;
    return (this.parent?.() || []).map((r) => new InputRule({ find: r.find, handler: (p) => (on() ? r.handler(p) : null) }));
  },
});
/* [text](url) typed becomes a link */
export const MarkdownLinkInput = Extension.create({
  name: 'markdownLinkInput',
  addInputRules() {
    return [new InputRule({
      find: /(?:^|[^!\\])\[([^\][\n]+)\]\(([^()\s]+)\)$/,
      handler: ({ state, range, match }) => {
        const [full, text, href] = match; const start = range.from + (full.length - (text.length + href.length + 4));
        state.tr.replaceWith(start, range.to, state.schema.text(text, [state.schema.marks.link.create({ href })]));
      },
    })];
  },
});

/* [] at the start of a line becomes a to-do (Notion); "[ ] " and "[x] " already do through the task list. Undo brings the text back. */
export const TodoInput = Extension.create({
  name: 'todoInput',
  addInputRules() {
    return [new InputRule({
      find: /^\[\]$/,
      handler: ({ state, range, chain }) => {
        const $f = state.doc.resolve(range.from);
        if ($f.parent.type.name !== 'paragraph') return null;
        for (let d = $f.depth; d > 0; d--) if (/^(listItem|taskItem|tableCell|tableHeader)$/.test($f.node(d).type.name)) return null; // inside a list or a table the brackets stay text
        chain().deleteRange(range).toggleTaskList().run();
      },
    })];
  },
});
/* images keep their relative src in Markdown, the view resolves it to a file URL */
/* images and media (page-syntax.js): an image you can resize and caption; video and audio players; PDF, file and web cards */
export const FolioImage = PageImage.extend({
  addOptions() { return { ...this.parent?.(), resolve: null, openFile: null, openUrl: null, blocked: null, replace: null, download: null }; },
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const opts = this.options;
      const kind = mediaKind(node.attrs.src || '');
      const dom = document.createElement('figure'); dom.className = `rich-figure rich-media-${kind}`; dom.contentEditable = 'false'; if (kind === 'image' && node.attrs.align) dom.dataset.align = node.attrs.align;
      // every address goes through the app's resolver (workspace boundary, web-image consent); a web image or media it holds back registers a retry
      let retry = null, gone = false; const isWeb = (src) => /^https?:\/\//i.test(src);
      const setSrc = (el, src, miss) => {
        if (/^(data:|blob:)/i.test(src)) { el.src = src; return; }
        let r; try { r = opts.resolve?.(src); } catch { r = null; }
        Promise.resolve(r).then((u) => {
          if (gone) return; // the view was destroyed while the address was being checked
          if (u) { el.src = u; if (retry) { opts.blocked?.delete(retry); retry = null; } el.classList.remove('remote-blocked'); return; }
          miss?.();
          if (isWeb(src) && !retry) { retry = () => setSrc(el, src, miss); opts.blocked?.add(retry); }
        });
      };
      const commit = (attrs) => { const pos = typeof getPos === 'function' ? getPos() : null; if (pos != null) editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs })); };
      const name = (node.attrs.src || '').split(/[/?#]/).filter(Boolean).pop()?.replace(/^(?=[a-z]*\d)[a-z0-9]{8}-/, '') || 'file';
      let body;
      if (kind === 'video' || kind === 'audio') {
        body = document.createElement(kind); body.controls = true; body.preload = 'metadata'; body.className = 'rich-media-el'; if (node.attrs.alt) body.setAttribute('aria-label', node.attrs.alt); setSrc(body, node.attrs.src || '', () => body.classList.add('remote-blocked'));
      } else if (kind === 'image') {
        body = document.createElement('div'); body.className = 'rich-img-wrap';
        const img = document.createElement('img'); img.alt = node.attrs.alt || ''; img.decoding = 'async'; setSrc(img, node.attrs.src || '', () => { img.classList.add('remote-blocked'); img.alt = img.alt || tl('rich', 'Image not loaded'); });
        const w = parseInt(node.attrs.size, 10); if (w) img.style.width = `${w}px`;
        const grip = document.createElement('span'); grip.className = 'rich-img-resize'; grip.setAttribute('aria-hidden', 'true'); grip.title = tl('rich', 'Drag to resize');
        grip.addEventListener('pointerdown', (e) => {
          e.preventDefault(); grip.setPointerCapture(e.pointerId);
          const start = e.clientX, from = img.getBoundingClientRect().width, max = dom.parentElement?.getBoundingClientRect().width || 2000;
          const move = (ev) => { img.style.width = `${Math.round(Math.min(max, Math.max(60, from + ev.clientX - start)))}px`; };
          const up = () => { grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); const nw = Math.round(img.getBoundingClientRect().width); commit({ size: nw >= max - 2 ? null : String(nw) }); };
          grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up);
        });
        body.append(img, grip);
      } else {
        const web = kind === 'web' ? webProvider(node.attrs.src) : null;
        body = document.createElement('div'); body.className = `rich-card rich-card-${kind}`; body.tabIndex = 0; body.setAttribute('role', 'link');
        const label = web ? (node.attrs.alt || web.name) : (node.attrs.alt || name);
        body.innerHTML = `<span class="rich-card-ic" aria-hidden="true">${kind === 'web' ? icons.link : icons.doc}</span><span class="rich-card-text"><span class="rich-card-title"></span><span class="rich-card-sub"></span></span>`;
        body.querySelector('.rich-card-title').textContent = label;
        body.querySelector('.rich-card-sub').textContent = web ? `${web.name} · ${web.host} · Ctrl or ⌘ click to open` : `${kind === 'pdf' ? 'PDF' : 'File'} · ${name} · Ctrl or ⌘ click to open`;
        body.setAttribute('aria-label', `${label}. Open`);
        if (web?.thumb) Promise.resolve(opts.resolve?.(web.thumb)).then((u) => { if (!u) return; const th = document.createElement('img'); th.className = 'rich-card-thumb'; th.alt = ''; th.src = u; body.querySelector('.rich-card-ic')?.replaceWith(th); });
        const open = () => (kind === 'web' ? opts.openUrl?.(node.attrs.src) : opts.openFile?.(node.attrs.src));
        body.addEventListener('click', (e) => { if (e.metaKey || e.ctrlKey) open(); });
        body.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) open(); });
      }
      const cap = document.createElement('figcaption'); cap.className = 'rich-caption';
      const paintCap = () => { cap.textContent = node.attrs.title || ''; cap.dataset.empty = node.attrs.title ? '' : 'Add a caption'; };
      cap.addEventListener('dblclick', () => {
        const input = document.createElement('input'); input.className = 'rich-src-input rich-caption-input'; input.value = node.attrs.title || ''; input.placeholder = tl('rich', 'Caption'); input.setAttribute('aria-label', tl('rich', 'Caption'));
        cap.replaceChildren(input); input.focus();
        const done = (save) => { if (save) commit({ title: input.value.trim() || null }); else paintCap(); };
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done(true); } if (e.key === 'Escape') { e.preventDefault(); done(false); } });
        input.addEventListener('blur', () => done(true));
      });
      paintCap();
      /* the options of a picture or media file (Notion): Alt text, Replace, Open, Download, and Align for a picture. Shown while it is selected.
         Alt text is the text in ![…]; Replace keeps alt, size and caption and points at a new file in .asset. */
      const tools = document.createElement('div'); tools.className = 'rich-media-bar'; tools.setAttribute('role', 'toolbar'); tools.setAttribute('aria-label', tl('rich', 'Media options'));
      const web = /^https?:/i.test(node.attrs.src || '');
      const aligns = kind === 'image' ? ['left', 'center', 'right'].map((x) => [`align-${x}`, tr(`rich.media-align-${x}`)]) : [];
      tools.innerHTML = [['alt', tr('rich.media-alt')], ...(web ? [] : [['replace', tr('rich.media-replace')]]), ['open', tr('rich.media-open')], ...(web ? [] : [['download', tr('rich.media-download')]]), ...aligns]
        .map(([a, l]) => `<button type="button" class="rich-media-tool" data-media="${a}"${a.startsWith('align-') ? ` aria-pressed="${node.attrs.align === a.slice(6)}"` : ''}>${esc(l)}</button>`).join('');
      const editAlt = () => {
        const input = document.createElement('input'); input.className = 'rich-src-input rich-alt-input'; input.value = node.attrs.alt || ''; input.placeholder = tr('rich.media-alt-placeholder'); input.setAttribute('aria-label', tr('rich.media-alt'));
        tools.replaceChildren(input); input.focus(); input.select();
        let settled = false;
        const done = (save) => { if (settled) return; settled = true; if (save && input.value.replace(/[\[\]\n|]/g, ' ').trim() !== (node.attrs.alt || '')) commit({ alt: input.value.replace(/[\[\]\n|]/g, ' ').trim() }); else { tools.innerHTML = paintTools; editor.commands.focus(); } };
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done(true); } if (e.key === 'Escape') { e.preventDefault(); done(false); } });
        input.addEventListener('blur', () => done(true));
      };
      const paintTools = tools.innerHTML;
      tools.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
      tools.addEventListener('click', async (e) => {
        const a = e.target.closest('[data-media]')?.dataset.media; if (!a) return;
        if (a === 'alt') return editAlt();
        if (a === 'open') return web ? opts.openUrl?.(node.attrs.src) : opts.openFile?.(node.attrs.src);
        if (a === 'download') return opts.download?.(node.attrs.src);
        if (a.startsWith('align-') && !editor.storage.pageLock?.on) return commit({ align: node.attrs.align === a.slice(6) ? null : a.slice(6) }); // a second click clears it
        if (a === 'replace' && !editor.storage.pageLock?.on) { const src = await opts.replace?.(kind); if (src) commit({ src }); }
      });
      dom.append(tools, body, cap);
      return {
        dom,
        selectNode() { dom.classList.add('media-selected'); }, deselectNode() { dom.classList.remove('media-selected'); },
        stopEvent: (e) => !!e.target.closest?.('.rich-img-resize, .rich-caption input, video, audio, .rich-media-bar'),
        ignoreMutation: () => true,
        destroy() { gone = true; if (retry) opts.blocked?.delete(retry); retry = null; },
      };
    };
  },
});

/** the footnote labels a fragment cites: [^label] references, also inside blocks kept as written (definitions are not citations) */
export function footnoteLabels(frag) {
  const out = new Set();
  frag.descendants((n) => {
    if (n.type.name === 'footnoteRef') out.add(n.attrs.label);
    else if (n.type.name === 'folioRaw') for (const m of n.attrs.source.replace(/^ {0,3}\[\^[^\]\s]+\]:/gm, '').matchAll(/\[\^([^\]\s]+)\]/g)) out.add(m[1]);
    return true;
  });
  return out;
}
/* page commands shared by the ribbon, the bubble, the keyboard and the command palette */
export const pageCmd = {
  footnote(editor) {
    const { state, view } = editor; const labels = [];
    state.doc.descendants((n) => { if (n.type.name === 'footnoteRef' || n.type.name === 'footnoteDef') labels.push(n.attrs.label); });
    const nums = labels.map(Number).filter(Number.isInteger);
    const label = String((nums.length ? Math.max(...nums) : 0) + 1);
    const tr = state.tr.replaceSelectionWith(state.schema.nodes.footnoteRef.create({ label }), false);
    let end = tr.doc.content.size; const last = tr.doc.lastChild;
    if (last?.type.name === 'paragraph' && !last.content.size) end -= last.nodeSize;
    tr.insert(end, state.schema.nodes.footnoteDef.create({ label }));
    tr.setSelection(TextSelection.create(tr.doc, end + 1)).scrollIntoView();
    view.dispatch(tr); view.focus(); return true;
  },
  inlineMath(editor) {
    const { state } = editor; const { from, to, empty } = state.selection;
    const latex = empty ? '' : state.doc.textBetween(from, to, ' ');
    editor.chain().focus().insertContentAt({ from, to }, { type: 'inlineMath', attrs: { latex } }).run();
    return true;
  },
  blockMath(editor) { return editor.chain().focus().insertContent({ type: 'blockMath', attrs: { latex: '' } }).run(); },
  toggleChecked(editor) {
    const { $from } = editor.state.selection;
    for (let d = $from.depth; d > 0; d--) {
      const n = $from.node(d);
      if (n.type.name === 'taskItem') { editor.view.dispatch(editor.state.tr.setNodeMarkup($from.before(d), undefined, { ...n.attrs, checked: !n.attrs.checked })); return true; }
    }
    return false;
  },
  align(editor, a) { const c = editor.chain().focus(); return (a === 'left' ? c.unsetTextAlign() : c.setTextAlign(a)).run(); },
  color(editor, patch) {
    const next = { color: null, bg: null, ...editor.getAttributes('folioColor'), ...patch };
    const c = editor.chain().focus();
    return (next.color || next.bg ? c.setMark('folioColor', next) : c.unsetMark('folioColor')).run();
  },
  hiddenComment(editor) { return editor.chain().focus().toggleMark('hiddenComment').run(); },
};
/* the block actions of the / menu (inserts.js BLOCK_ITEMS), on the block the caret is in */
function blockAction(editor, a, arg, opts) {
  const b = currentBlock(editor.state); if (!b) return false;
  switch (a) {
    case 'duplicate': return blockCmd.duplicate(editor, b);
    case 'up': return blockCmd.move(editor, -1, b);
    case 'down': return blockCmd.move(editor, 1, b);
    case 'delete': return blockCmd.remove(editor, b);
    case 'link': { const id = blockCmd.ensureId(editor, b); if (id) opts.onCopyLink?.(id); return true; }
    case 'colour': return blockCmd.colour(editor, arg, b);
    case 'below': { // under a list item, the new block goes below the whole list (a paragraph cannot sit in a list)
      let blk = b; const $b = editor.state.doc.resolve(b.pos + 1);
      if (/^(listItem|taskItem)$/.test(b.node.type.name)) { const top = $b.before(1); blk = { pos: top, node: editor.state.doc.nodeAt(top) }; }
      const end = blk.pos + blk.node.nodeSize; const tr = editor.state.tr.insert(end, editor.state.schema.nodes.paragraph.create()); tr.setSelection(TextSelection.create(tr.doc, end + 1)); editor.view.dispatch(tr); return true; }
    default: return false;
  }
}
/* The / menu: everything you can insert or turn a block into (inserts.js), Notion style */
const SLASH = new PluginKey('slashMenu');
export const SlashMenu = Extension.create({
  name: 'slashMenu',
  addOptions() { return { ctx: () => ({}), keyLabel: (k) => k, onCopyLink: null }; },
  addProseMirrorPlugins() {
    const opts = this.options;
    return [Suggestion({
      editor: this.editor, char: '/', pluginKey: SLASH, allowSpaces: true, startOfLine: false,
      allow: ({ state, range }) => {
        const $f = state.doc.resolve(range.from);
        if ($f.parent.type.spec.code || $f.parent.type.name === 'detailsSummary') return false;
        if (state.doc.rangeHasMark(range.from, range.to, state.schema.marks.code)) return false;
        /* a space may be part of the query ("2 col", "move up"), but a space with nothing matching ends it, as in Notion */
        const q = state.doc.textBetween(range.from + 1, range.to, ' ', ' ');
        const hasText = $f.parent.isTextblock && $f.parent.textContent.length > q.length + 1;
        return !/\s/.test(q) || (!/^\s|\s{2}/.test(q) && filterInserts(q, { recent: [], hasText }).length > 0);
      },
      items: ({ query, editor }) => {
        if (query.length > 24) return [];
        const $f = editor.state.selection.$from;
        const hasText = $f.parent.isTextblock && $f.parent.textContent.length > query.length + 1;
        return filterInserts(query, { hasText });
      },
      command: ({ editor, range, props }) => {
        // "Alpha /h2": the space typed to open the menu goes too, when nothing follows it
        const $to = editor.state.doc.resolve(range.to);
        const from = range.from > $to.start() && $to.parentOffset === $to.parent.content.size && editor.state.doc.textBetween(range.from - 1, range.from) === ' ' ? range.from - 1 : range.from;
        editor.chain().focus().deleteRange({ from, to: range.to }).run();
        Promise.resolve(runInsert(editor, props, { ...opts.ctx(), block: (a, arg) => blockAction(editor, a, arg, opts) })).catch((e) => console.error(e));
      },
      render: () => slashRenderer(opts),
    })];
  },
});
function slashRenderer(opts, key = SLASH, label = 'Insert or turn into') {
  let el, list, items = [], sel = 0, props = null, view = null; const insertMenu = key === SLASH;
  const iconOf = (it) => (it.swatch !== undefined ? `<span class="slash-swatch${it.bg ? ' is-bg' : ''}" data-c="${it.swatch}">A</span>` : it.badge ? `<span class="slash-badge">${it.badge}</span>` : icons[it.icon] || icons.plus);
  const paint = () => {
    let html = '', group = null;
    const curTurn = insertMenu && props?.editor ? turnIdAtSelection(props.editor.state) : null;
    items.forEach((x, i) => {
      if (x.group !== group) { if (group !== null) html += '</div>'; group = x.group; html += `<div class="slash-group" role="group" aria-label="${tl('grp', group)}"><div class="slash-head" aria-hidden="true">${tl('grp', group)}</div>`; }
      /* the hint on the right: the Markdown you could type instead (Notion: "#", "##", "-", "[]"), else the shortcut */
      const mdh = typeof x.item.md === 'string' && /^(#{1,6}|-|1\.|>|- \[ \]|\$\$|```) ?$/.test(x.item.md) ? x.item.md.trim().replace('- [ ]', '[]') : '';
      const k = mdh ? `<kbd class="slash-md">${mdh.replace(/</g, '&lt;')}</kbd>` : x.item.key ? `<kbd>${opts.keyLabel(x.item.key)}</kbd>` : '';
      const turnTag = x.mode === 'turn' && x.group !== 'Turn into' ? `<span class="slash-turn"> · ${tr('blk.turn-into')}</span>` : '';
      const isCur = x.mode === 'turn' && curTurn && x.item.id === curTurn;
      html += `<div class="slash-item${x.item.danger ? ' is-danger' : ''}${isCur ? ' is-current' : ''}" role="option" id="slash-${i}" data-i="${i}" aria-selected="${i === sel}"${isCur ? ' aria-current="true"' : ''}><span class="slash-ic" aria-hidden="true">${iconOf(x.item)}</span><span class="slash-text"><span class="slash-label">${highlight(x.item.label, x.marks || [])}${turnTag}</span>${x.item.desc ? `<span class="slash-desc">${x.item.desc.replace(/</g, '&lt;')}</span>` : ''}</span>${isCur ? `<span class="slash-check" aria-hidden="true">${icons.check}</span>` : ''}${k}</div>`;
    });
    if (group !== null) html += '</div>';
    list.innerHTML = html || (props?.loading ? '' : '<div class="slash-empty">' + tr('rich.no-matches-keep-typing-or-press-esc') + '</div>');
    view?.dom.setAttribute('aria-activedescendant', items.length ? `slash-${sel}` : '');
    const foot = el?.querySelector('.slash-foot'); if (foot) foot.textContent = (insertMenu && items[sel]?.item.desc) || tr('rich.to-move-enter-to-choose-esc-to-close');
    list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
    ghostPaint();
  };
  /* @dom → "ani" in faint text after the caret, as Notion does; Tab or Enter takes it */
  let ghost = null;
  const ghostPaint = () => {
    const q = props?.query || '', label = items[sel]?.item.label || '';
    const show = key === MENTION_KEYS.at && q.length >= 2 && label.length > q.length && label.toLowerCase().startsWith(q.toLowerCase());
    if (!show) { ghost?.remove(); ghost = null; return; }
    const r = props.clientRect?.(); if (!r) return;
    if (!ghost) { ghost = document.createElement('span'); ghost.className = 'mention-ghost'; ghost.setAttribute('aria-hidden', 'true'); document.body.append(ghost); }
    const at = view.domAtPos(view.state.selection.from).node; const cs = getComputedStyle(at.nodeType === 1 ? at : at.parentElement);
    Object.assign(ghost.style, { left: `${r.right}px`, top: `${r.top}px`, height: `${r.height}px`, lineHeight: `${r.height}px`, font: cs.font });
    ghost.textContent = label.slice(q.length);
  };
  const place = () => {
    const r = props?.clientRect?.(); if (!r || !el) return;
    const h = Math.min(el.offsetHeight || 360, 360), below = innerHeight - r.bottom - 8;
    el.style.left = Math.max(8, Math.min(r.left, innerWidth - el.offsetWidth - 8)) + 'px';
    el.style.top = (below >= h || below >= r.top ? r.bottom + 6 : Math.max(8, r.top - h - 6)) + 'px';
  };
  const choose = (i) => { const x = items[i]; if (x && !x.disabled) props.command(x); };
  return {
    onStart(p) {
      props = p; view = p.editor.view; items = p.items; sel = 0;
      el = document.createElement('div'); el.className = `slash-menu${insertMenu ? ' is-insert' : ''}`;
      el.innerHTML = `<div class="slash-list" role="listbox" id="slash-list" aria-label="${String(label).replace(/[&"<]/g, (c) => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;' }[c]))}"></div><div class="slash-foot" aria-hidden="true">` + tr('rich.to-move-enter-to-choose-esc-to-close') + '</div>';
      list = el.firstChild; document.body.append(el);
      view.dom.setAttribute('aria-controls', 'slash-list'); // aria-expanded is not allowed on a textbox: the list is announced through aria-activedescendant
      list.addEventListener('mousedown', (e) => { e.preventDefault(); const it = e.target.closest('.slash-item'); if (it) choose(+it.dataset.i); });
      list.addEventListener('mousemove', (e) => {
        const it = e.target.closest('.slash-item');
        if (it && +it.dataset.i !== sel) {
          sel = +it.dataset.i;
          list.querySelectorAll('.slash-item').forEach((n) => n.setAttribute('aria-selected', String(+n.dataset.i === sel)));
          view.dom.setAttribute('aria-activedescendant', `slash-${sel}`);
          const foot = el.querySelector('.slash-foot');
          if (foot && insertMenu) foot.textContent = items[sel]?.item.desc || '';
        }
      });
      paint(); place();
    },
    onUpdate(p) { const typed = p.query !== props?.query; props = p; items = p.items; sel = typed ? 0 : Math.max(0, Math.min(sel, items.length - 1)); paint(); place(); }, // a new query starts at its best match
    onKeyDown({ event }) {
      if (event.key === 'Escape') { exitSuggestion(view, key); return true; }
      if (!items.length) return false;
      const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (step) { sel = (sel + step + items.length) % items.length; paint(); return true; }
      if (event.key === 'Home' || event.key === 'End') { sel = event.key === 'Home' ? 0 : items.length - 1; paint(); return true; }
      if ((event.key === 'Enter' && !event.altKey) || event.key === 'Tab') { choose(sel); return true; } // Alt+Enter is "open it" (Decorate), not "pick"
      return false;
    },
    onExit() {
      el?.remove(); el = null; ghost?.remove(); ghost = null;
      view?.dom.removeAttribute('aria-controls'); view?.dom.removeAttribute('aria-activedescendant'); view?.dom.removeAttribute('aria-expanded');
    },
  };
}

/* [[ @ # : + — inline pickers (page-mentions.js). They only ever write plain Markdown text, so the page stays portable. */
const MENTION_KEYS = { link: new PluginKey('mentionLink'), at: new PluginKey('mentionAt'), tag: new PluginKey('mentionTag'), emoji: new PluginKey('mentionEmoji'), plus: new PluginKey('mentionPlus') };
const MENTION_LABEL = { link: tl('rich', 'Link to a page'), at: tl('rich', 'Mention a person, page or date'), tag: 'Tags', emoji: 'Emoji', plus: tl('rich', 'Link to a page or create one') };
export const Mentions = Extension.create({
  name: 'folioMentions',
  addOptions() { return { ctx: () => null, keyLabel: (k) => k }; },
  addProseMirrorPlugins() {
    const opts = this.options;
    const make = (kind, char, { spaces = false, min = 0, anywhere = false }) => Suggestion({
      editor: this.editor, char, pluginKey: MENTION_KEYS[kind], allowSpaces: spaces, startOfLine: false,
      ...(anywhere ? { allowedPrefixes: null } : {}),
      allow: ({ state, range }) => {
        if (!opts.ctx()) return false;
        const $f = state.doc.resolve(range.from);
        if ($f.parent.type.spec.code || state.doc.rangeHasMark(range.from, range.to, state.schema.marks.code)) return false;
        const q = state.doc.textBetween(range.from + char.length, range.to, ' ', ' ');
        return q.length >= min && q.length <= 48 && !/[\]\n]/.test(q) && !(spaces && /^\s/.test(q)) && (kind !== 'emoji' || /^[\w+\-]*$/.test(q)) && (kind !== 'plus' || /^\p{L}/u.test(q)); // +name (Notion): a letter first, so 1 + 1 and +39 stay text
      },
      items: async ({ query }) => { const c = opts.ctx(); return c ? mentionEntries(kind, query, c) : []; },
      command: async ({ editor, range, props: entry }) => {
        if (entry.disabled) return;
        if (entry.create) {
          const typed = editor.state.doc.textBetween(range.from, range.to, ' ', ' ');
          editor.chain().focus().deleteRange(range).run();
          const made = await opts.ctx()?.createDoc?.({ type: 'md', name: entry.create }).catch?.(() => null);
          // a page that could not be made gives back what was typed ([[name, +name) instead of losing it
          editor.chain().focus().insertContent({ type: 'text', text: made ? `[[${made.ref}]]` : typed }).run();
          return;
        }
        // a trailing space after a tag is for typing on; at the end of a block it would only leave a stray space in the file
        const $to = editor.state.doc.resolve(range.to);
        const text = $to.parentOffset >= $to.parent.content.size ? entry.insert.replace(/ +$/, '') : entry.insert;
        editor.chain().focus().insertContentAt(range, { type: 'text', text }).run();
      },
      render: () => slashRenderer(opts, MENTION_KEYS[kind], MENTION_LABEL[kind]),
    });
    return [make('link', '[[', { spaces: true, anywhere: true }), make('at', '@', { spaces: true }), make('tag', '#', { min: 1 }), make('emoji', ':', { min: 2 }), make('plus', '+', { spaces: true, min: 1 })];
  },
});

export const NoAlignKeys = Align.extend({ addKeyboardShortcuts() { return {}; } });

/* shortcuts from Word, Google Docs and Notion that ProseMirror does not ship (menu accelerators keep theirs) */
export const WordKeys = Extension.create({
  name: 'wordKeys',
  priority: 110,
  addKeyboardShortcuts() {
    const e = () => this.editor;
    return {
      'Mod-Alt-0': () => e().commands.setParagraph(),
      'Mod-Alt-1': () => e().commands.toggleHeading({ level: 1 }),
      'Mod-Alt-2': () => e().commands.toggleHeading({ level: 2 }),
      'Mod-Alt-3': () => e().commands.toggleHeading({ level: 3 }),
      'Mod-Alt-4': () => e().commands.toggleHeading({ level: 4 }),
      'Mod-Alt-5': () => e().commands.toggleHeading({ level: 5 }),
      'Mod-Alt-6': () => e().commands.toggleHeading({ level: 6 }),
      'Mod-Shift-h': () => e().commands.toggleHighlight(),
      'Mod-l': () => e().commands.toggleTaskList(),
      'Mod-e': () => e().commands.toggleCode(),
      'Mod-Shift-.': () => e().commands.toggleSuperscript(),
      'Mod-Shift-,': () => e().commands.toggleSubscript(),
      'Mod-Shift->': () => e().commands.toggleSuperscript(),
      'Mod-Shift-<': () => e().commands.toggleSubscript(),
      'Mod-Shift-m': () => pageCmd.inlineMath(e()),
      'Mod-Alt-f': () => pageCmd.footnote(e()),
      'Mod-Alt-Enter': () => e().chain().focus().insertContent({ type: 'pageBreak' }).run(),
      'Mod-Enter': () => pageCmd.toggleChecked(e()),
      'Mod-Shift-l': () => pageCmd.align(e(), 'left'),
      'Mod-Alt-e': () => pageCmd.align(e(), 'center'),
      'Mod-Shift-r': () => pageCmd.align(e(), 'right'),
      'Mod-Shift-j': () => pageCmd.align(e(), 'justify'),
    };
  },
});

export const TURN = [
  ['p', tl('rich', 'Text')],
  ['h1', tl('rich', 'Heading 1')],
  ['h2', tl('rich', 'Heading 2')],
  ['h3', tl('rich', 'Heading 3')],
  ['bullet', tl('rich', 'Bulleted list')],
  ['ordered', tl('rich', 'Numbered list')],
  ['task', tl('rich', 'Checklist')],
  ['quote', tl('rich', 'Quote')],
  ['code', tl('rich', 'Code block')],
];
export const STYLES = [
  ['p', tl('rich', 'Normal text')], ['h1', tl('rich', 'Heading 1')], ['h2', tl('rich', 'Heading 2')], ['h3', tl('rich', 'Heading 3')], ['h4', tl('rich', 'Heading 4')], ['h5', tl('rich', 'Heading 5')], ['h6', tl('rich', 'Heading 6')],
  ['quote', tl('rich', 'Quote')], ['code', tl('rich', 'Code block')],
];

export function btn(id, label, icon, key) {
  return `<button type="button" class="rb" data-cmd="${id}" aria-label="${label}" data-tip="${label}${key ? ` (${key})` : ''}">${icon}</button>`;
}
