// Folio — "mini Word" rich editor for Markdown. TipTap 3 (ProseMirror) with Markdown in and out. The editor itself; its parts are in rich-code.js (code blocks) and rich-parts.js (views, inputs, slash menu, mentions).
import { esc } from '../shared/escape.js';
import { t as tr, tl, locale } from './i18n.js';
import { formatDay, fullDay, dayTense } from './page-dates.js';
import { Editor } from '@tiptap/core';
import { runInsert, INSERTS } from './inserts.js';
import { BlockHandles, NestKeys } from './page-blocks.js';
import { CalloutUI, HeadingFold, HFOLD, TocView, BreadcrumbView, PageBreakView } from './page-ui.js';
import { buildRibbon, wireRibbon, COMPACT_INSERTS } from './page-ribbon.js';
import { TableHandles, tableCmd, tableAt, popupMenu, tableMenuItems, sheetFromTable } from './page-table.js';
import { FindReplace, mountFindBar } from './page-find.js';
import { mountProps } from './page-props-ui.js';
import { readAppearance } from './page-appearance.js';
import { mountToc } from './page-appearance-ui.js';
import { mountReview } from './page-review.js';
import { SuggestMode } from './page-critic.js';
import { SmartPaste, insertMarkdown, insertPlainText } from './page-paste.js';
import { splitTemplate, mergeProps, intoPage, CURSOR } from './page-templates.js';
import { Markdown } from '@tiptap/markdown';
import { Placeholder } from '@tiptap/extensions';
import { BubbleMenu } from '@tiptap/extension-bubble-menu';
import { icons } from './icons.js';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { Fragment } from '@tiptap/pm/model';
import { pageExtensions } from './page-schema.js';
import { COLORS } from './page-syntax.js';
import { createPageCodec } from './page-core.js';
import { AiWriterTarget } from './write-ai-rich.js';
import { BlockMathView, Decorate, FolioImage, FootnoteDefView, FootnoteInlineView, FootnoteRefView, InlineMathView, MarkdownLinkInput, Mentions, NoAlignKeys, RawBlock, STYLES, SlashMenu, SmartTypography, TURN, TodoInput, WordKeys, btn, footnoteLabels, pageCmd } from './rich-parts.js';
import { CodeHighlight, FolioCodeBlock, LARGE_BLOCKS, PageLockGuard } from './rich-code.js';


export function createRich(
  host,
  {
    onWriteAi = null,
    onStatus,
    onPropType,
    onChange,
    resolveImage,
    onPickImage,
    onLink,
    onWikiLink,
    resolveValue,
    readNote,
    isDark = () => false,
    keyLabel = (k) => k,
    smartTypography = () => true,
    pickRef = null,
    onCopyBlockLink = null,
    breadcrumb = () => '',
    createDoc = null,
    openMedia = null,
    pickMedia = null,
    askUrl = null,
    mentions = null,
    linkKind = null,
    preview = null,
    onCommand = null,
    isOn = () => false,
    onStats = null,
    onTag = null,
    onTemplate = null,
    author = () => '',
    saveImage = null,
    onError = null,
    reviewDock = null,
    onReviewCount = null,
    onRemoteBlocked = null,
    onDate = null,
    dateStyle = () => 'relative',
    onBlockDeleted = null,
    onCopyCode = null,
    onUnlock = null,
    onTurnIntoPage = null,
    onTurnIntoPages = null,
    onPeek = null,
    onFetchBookmark = null,
    appearanceDefaults = () => ({}),
    downloadMedia = null,
  },
) {
  host.innerHTML = `
    ${buildRibbon({ icons, keyLabel, styleOptions: STYLES.map(([v, l]) => `<option value="${v}">${l}</option>`).join('') })}
    <div class="rich-lock" hidden><span class="rich-lock-badge">${icons.lock}<span>${tr('rich.locked')}</span></span><button type="button" class="btn btn-quiet rich-unlock">${tr('rich.unlock')}</button></div>
    <div class="rich-scroll"><div class="rich-page"></div></div>
    <div class="bubble" role="toolbar" aria-label="${tr('rich.selection')}">
      <label class="visually-hidden" for="rb-turn">${tr('rich.turn-into')}</label>
      <select class="bubble-select" id="rb-turn" data-tip="${tr('rich.turn-into')}">${TURN.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
      <span class="bubble-sep"></span>
      ${btn('bold', tl('rich', 'Bold'), icons.bold)}${btn('italic', tl('rich', 'Italic'), icons.italic)}${btn('underline', tl('rich', 'Underline'), icons.underline)}${btn('strike', tl('rich', 'Strikethrough'), icons.strike)}
      ${btn('highlight', tl('rich', 'Highlight'), icons.highlighter)}${btn('code', tl('rich', 'Inline code'), icons.codeInline)}${btn('linkInline', tl('rich', 'Link'), icons.link)}${btn('comment', tl('rich', 'Comment'), icons.comment)}
      <span class="bubble-sep"></span>
      ${btn('writeAi', tr('writer.title'), icons.sparkles, keyLabel('Mod+J'))}
      <span class="bubble-sep"></span>
      ${btn('superscript', tl('rich', 'Superscript'), icons.superscript)}${btn('subscript', tl('rich', 'Subscript'), icons.subscript)}${btn('colour', tl('rich', 'Text colour'), icons.palette)}${btn('inlineMath', tl('rich', 'Maths'), icons.sigma)}${btn('hiddenComment', tl('rich', 'Hidden comment'), icons.commentHidden)}
      <div class="bubble-link" hidden>
        <input type="url" placeholder="${tr('rich.paste-or-type-a-link-enter-to-apply')}" aria-label="${tr('rich.link-address')}" spellcheck="false">
        ${btn('linkRemove', tl('rich', 'Remove link'), icons.clear)}
      </div>
    </div>
    <div class="rb-pop" id="rb-colours" role="dialog" aria-label="${tr('rich.text-colour')}" hidden>
      <span class="rb-pop-title">${tr('rich.text')}</span>
      <div class="rb-swatches">${['', ...COLORS].map((c) => `<button type="button" class="rb-swatch" data-colour="${c}" aria-label="${c ? `${c[0].toUpperCase()}${c.slice(1)} text` : 'Default text'}"><span ${c ? `data-color="${c}"` : ''}>A</span></button>`).join('')}</div>
      <span class="rb-pop-title">${tr('rich.background')}</span>
      <div class="rb-swatches">${['', ...COLORS].map((c) => `<button type="button" class="rb-swatch" data-bgc="${c}" aria-label="${c ? `${c[0].toUpperCase()}${c.slice(1)} background` : 'No background'}"><span class="sw" ${c ? `data-bg="${c}"` : ''}></span></button>`).join('')}</div>
    </div>`;

  let model = null; // what was loaded, so saving rewrites only the blocks that changed
  let silent = false;
  let ready = false; // the ribbon and its state exist (transactions can run while the editor is built)
  const page = host.querySelector('.rich-page');
  const bubble = host.querySelector('.bubble');

  // web images and media held back until the person allows them; the app shows a notice with their count
  const blockedViews = new Set();
  const blocked = {
    add(fn) {
      blockedViews.add(fn);
      onRemoteBlocked?.(blockedViews.size);
    },
    delete(fn) {
      if (blockedViews.delete(fn)) onRemoteBlocked?.(blockedViews.size);
    },
  };
  const insertCtx = () => ({
    appCommand: (id) => onCommand?.(id),
    addProperty: () => props.add(),
    pickImage: onPickImage,
    pickRef,
    createDoc,
    pickMedia,
    askUrl,
    footnote: (e) => pageCmd.footnote(e),
    writeAi: (a) => onWriteAi?.(a),
  });
  const editor = new Editor({
    element: page,
    extensions: [
      ...pageExtensions({
        codeBlock: FolioCodeBlock.configure({
          readNote,
          isDark,
          onTemplateButton: (b, pos) => onTemplate?.(b, pos),
          onCopy: (t) => onCopyCode?.(t),
          plusIcon: icons.plus,
          HTMLAttributes: { spellcheck: 'false' },
        }),
        image: FolioImage.configure({
          resolve: resolveImage,
          blocked,
          inline: false,
          allowBase64: true,
          openFile: (src) => openMedia?.(src),
          openUrl: (u) => openMedia?.(u),
          replace: (kind) => (kind === 'image' ? onPickImage?.() : pickMedia?.(kind)),
          download: (src) => downloadMedia?.(src),
        }),
        raw: RawBlock,
        views: [
          InlineMathView,
          BlockMathView,
          FootnoteRefView,
          FootnoteInlineView,
          FootnoteDefView,
          NoAlignKeys,
          TocView,
          BreadcrumbView.configure({ html: breadcrumb }),
          PageBreakView,
        ],
      }),
      SmartTypography.configure({ enabled: smartTypography }),
      SlashMenu.configure({ keyLabel, ctx: insertCtx, onCopyLink: (id) => onCopyBlockLink?.(id) }),
      TableHandles.configure({ icons, toSheet: (e) => tableToSheet(e) }),
      FindReplace,
      SuggestMode.configure({ author }),
      SmartPaste.configure({ toNodes: (md) => codec.load(md).json.content, saveImage, onError }),
      Mentions.configure({ ctx: () => (mentions ? mentions() : null), keyLabel }),
      CodeHighlight,
      CalloutUI.configure({ icons }),
      HeadingFold.configure({ icons }),
      PageLockGuard,
      BlockHandles.configure({
        keyLabel,
        onBookmark: onFetchBookmark ? (pos) => fillBookmark(pos) : null,
        onTurnIntoPage: (range, o) => (o?.each ? turnIntoPages(range) : turnIntoPage(range, o)),
        onCopyLink: (id) => onCopyBlockLink?.(id),
        onDelete: (n) => onBlockDeleted?.(() => editor.chain().focus().undo().run(), n),
        icons: {
          plus: icons.plus,
          grip: icons.grip,
          quote: icons.quote,
          listBullet: icons.listBullet,
          listOrdered: icons.listOrdered,
          listTask: icons.listTask,
          codeBlock: icons.codeBlock,
          check: icons.check,
        },
      }),
      MarkdownLinkInput,
      TodoInput,
      NestKeys,
      Decorate.configure({
        onWikiLink,
        onPeek: (n) => onPeek?.(n),
        resolveValue,
        linkKind,
        preview,
        onTag: (t) => onTag?.(t),
        onStatus: (el, cur, apply) => onStatus?.(el, cur, apply),
        onDate: onDate ? (el, day, apply, open) => onDate(el, day, apply, open) : null,
        dayLabel: (d) => formatDay(d, { style: dateStyle(), lang: locale() }),
        dayTitle: (d) => fullDay(d, locale()),
        dayTense: (d) => dayTense(d),
      }),
      Markdown.configure({ markedOptions: { gfm: true } }),
      Placeholder.configure({ placeholder: ({ node }) => (node.type.name === 'heading' ? 'Heading' : tl('rich', 'Write, or press / for commands')) }),
      BubbleMenu.configure({
        element: bubble,
        shouldShow: ({ editor: e, state }) =>
          !state.selection.empty && !e.isActive('codeBlock') && !e.isActive('image') && !(state.selection instanceof NodeSelection),
      }),
      WordKeys,
      AiWriterTarget,
    ],
    editorProps: { attributes: { class: 'prose rich-prose', spellcheck: 'true', 'aria-label': 'Document' } },
    onUpdate: () => {
      if (!silent) emit();
    },
    onSelectionUpdate: () => syncToolbar(),
    onTransaction: () => syncToolbar(),
  });

  const codec = createPageCodec(editor.markdown);
  let emitTimer = 0;
  function emit() {
    clearTimeout(emitTimer);
    emitTimer = setTimeout(() => {
      emitTimer = 0;
      onChange?.(api.getMarkdown());
      toc?.refresh(readAppearance(model?.fm || '').toc);
    }, 220);
  }
  /** report a change still waiting for its pause now (the app calls this before the tab changes) */
  /* Turn into page (Notion): the chosen blocks become a page of their own and a [[link]] takes their place. The app creates the
     file; the blocks are replaced only after it exists, as one undo step. */
  /* with { embed: true } it is a synced block (Notion): the blocks move to a page of their own and ![[that page]] shows them
     here, live; they are edited in that page and every page that embeds it shows the change */
  function turnIntoPage({ from, to }, { embed = false } = {}) {
    if (!onTurnIntoPage || editor.storage.pageLock?.on) return;
    const doc = editor.state.doc; // the blocks are replaced only if the page is still this very document (no edit, no page switch while the file was created)
    const slice = doc.slice(from, to).content;
    // footnotes travel with the text that cites them: the definitions of the [^labels] used in the blocks go to the new page;
    // the source keeps a definition only while it still cites that label (Markdown footnotes are per page)
    const used = footnoteLabels(slice);
    const defs = [];
    doc.descendants((n, pos) => {
      if (n.type.name === 'footnoteDef') {
        if (used.has(n.attrs.label) && (pos < from || pos >= to)) defs.push({ node: n, pos });
        return false;
      }
      return true;
    });
    const inSlice = new Set();
    slice.forEach((n) => {
      if (n.type.name === 'footnoteDef') inSlice.add(n.attrs.label);
    });
    const carried = defs.filter(
      (d) => !inSlice.has(d.node.attrs.label) && !defs.some((e) => e !== d && e.node.attrs.label === d.node.attrs.label && e.pos < d.pos),
    ); // the first definition wins, as in Markdown
    let md;
    try {
      md = codec.save(codec.load(''), editor.state.schema.topNodeType.create(null, slice.append(Fragment.from(carried.map((d) => d.node)))));
    } catch {
      return onError?.(new Error(tl('rich', 'These blocks cannot become a page.')));
    }
    onTurnIntoPage(md, (name) => {
      if (editor.state.doc !== doc) return false;
      try {
        const { schema } = editor.state;
        const tr = editor.state.tr.replaceWith(from, to, schema.nodes.paragraph.create(null, schema.text(`${embed ? '!' : ''}[[${name}]]`)));
        const left = footnoteLabels(tr.doc.content);
        // a definition that moved with the blocks but is still cited here stays here too
        const keep = [];
        slice.forEach((n) => {
          if (n.type.name === 'footnoteDef' && left.has(n.attrs.label)) keep.push(n);
        });
        for (const d of defs.slice().sort((a, b) => b.pos - a.pos)) {
          if (left.has(d.node.attrs.label)) continue;
          const at = tr.mapping.map(d.pos);
          if (tr.doc.nodeAt(at)?.type.name === 'footnoteDef') tr.delete(at, at + d.node.nodeSize);
        }
        if (keep.length) {
          let end = tr.doc.content.size;
          const last = tr.doc.lastChild;
          if (last?.type.name === 'paragraph' && !last.content.size) end -= last.nodeSize;
          tr.insert(end, keep);
        }
        if (!tr.doc.childCount) tr.insert(0, schema.nodes.paragraph.create());
        editor.view.dispatch(tr.scrollIntoView());
        return true;
      } catch {
        return false;
      }
    });
  }
  /* a bookmark's title and description (asked for from the block menu; the app reads the page in the main process): the
     link text becomes the title, the description its Markdown link title: [Title](https://… "Description") */
  async function fillBookmark(pos) {
    const node = editor.state.doc.nodeAt(pos);
    const link = node?.firstChild?.marks.find((m) => m.type.name === 'link');
    if (!link) return;
    const meta = await onFetchBookmark(link.attrs.href);
    if (!meta) return;
    if (editor.state.doc.nodeAt(pos) !== node || editor.storage.pageLock?.on) return; // the page changed meanwhile: nothing is written
    const title =
      String(meta.title || '')
        .replace(/[[\]\\]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim() || link.attrs.href;
    const desc =
      String(meta.description || '')
        .replace(/["\\]/g, '')
        .replace(/\s+/g, ' ')
        .trim() || null;
    const { schema } = editor.state;
    editor.view.dispatch(
      editor.state.tr.replaceWith(pos + 1, pos + node.nodeSize - 1, schema.text(title, [schema.marks.link.create({ ...link.attrs, title: desc })])),
    );
  }
  /* one page per block (Notion, a multi-line selection): each chosen block becomes its own page and a [[link]] line takes its
     place, all in one undo step once every file exists */
  function turnIntoPages({ from, to }) {
    if (!onTurnIntoPages || editor.storage.pageLock?.on) return;
    const doc = editor.state.doc;
    const parts = [];
    doc.nodesBetween(from, to, (n, pos) => {
      if (pos >= from && pos + n.nodeSize <= to) parts.push({ pos, node: n });
      return false;
    });
    if (parts.length < 2) return turnIntoPage({ from, to });
    // footnotes travel as with Turn into page: each new page gets the definitions its block cites (the first one in the page)
    const firstDef = new Map();
    doc.descendants((n, pos) => {
      if (n.type.name === 'footnoteDef') {
        if (!firstDef.has(n.attrs.label)) firstDef.set(n.attrs.label, { node: n, pos });
        return false;
      }
      return true;
    });
    let mds;
    try {
      mds = parts.map(({ node }) => {
        const own = node.type.name === 'footnoteDef' ? new Set([node.attrs.label]) : new Set();
        const carried = [...footnoteLabels(Fragment.from(node))].filter((l) => !own.has(l) && firstDef.has(l)).map((l) => firstDef.get(l).node);
        return codec.save(codec.load(''), editor.state.schema.topNodeType.create(null, Fragment.from([node, ...carried])));
      });
    } catch {
      return onError?.(new Error(tl('rich', 'These blocks cannot become a page.')));
    }
    onTurnIntoPages(mds, (names) => {
      if (editor.state.doc !== doc || names.length !== parts.length) return false;
      try {
        const { schema } = editor.state;
        const tr = editor.state.tr;
        for (let i = parts.length - 1; i >= 0; i--)
          tr.replaceWith(parts[i].pos, parts[i].pos + parts[i].node.nodeSize, schema.nodes.paragraph.create(null, schema.text(`[[${names[i]}]]`)));
        const left = footnoteLabels(tr.doc.content);
        const gone = [];
        tr.doc.descendants((n, pos) => {
          if (n.type.name === 'footnoteDef') {
            if (!left.has(n.attrs.label) && [...firstDef.values()].some((d) => d.node === n)) gone.push({ pos, size: n.nodeSize });
            return false;
          }
          return true;
        });
        for (const g of gone.reverse()) tr.delete(g.pos, g.pos + g.size); // a definition no longer cited here moved with its text
        if (!tr.doc.childCount) tr.insert(0, schema.nodes.paragraph.create());
        editor.view.dispatch(tr.scrollIntoView());
        return true;
      } catch {
        return false;
      }
    });
  }
  function flushEmit() {
    if (!emitTimer) return;
    clearTimeout(emitTimer);
    emitTimer = 0;
    onChange?.(api.getMarkdown());
  }

  host.querySelector('.rich-unlock').addEventListener('click', () => onUnlock?.());
  const LOCK_OK =
    /^(find|copy|writeAi|reviewPane|prevChange|nextChange|app:(focus|outline|help|link-health|daily-note)|cmd:(history|page-info|mode-edit|mode-split|mode-preview|toggle-sidebar|export-(docx|pdf|html|md)))$/;
  const run = (id, btn) => {
    if (!id) return false;
    if (editor.storage.pageLock?.on && !LOCK_OK.test(id)) return false; // a locked page changes through no command
    if (id.startsWith('ins:')) return api.insert(id.slice(4));
    if (id.startsWith('app:')) {
      const r = onCommand?.(id.slice(4));
      setTimeout(syncToolbar, 50);
      return r;
    }
    if (id.startsWith('cmd:')) {
      const r = onCommand?.(id);
      setTimeout(syncToolbar, 50);
      return r;
    } // a palette command of the app (app.js: COMMANDS)
    if (id.startsWith('style:')) return setStyle(id.slice(6));
    if (id.startsWith('width:')) return setWidth(id.slice(6));
    const c = editor.chain().focus();
    switch (id) {
      case 'writeAi':
        return onWriteAi?.(null);
      case 'cut':
      case 'copy':
      case 'paste': {
        editor.commands.focus();
        return folio.editOp(id);
      } // the main window runs the native command, so the editor's own clipboard handlers (paste rules) run as for the keys
      case 'painter':
        return painter.toggle(false);
      case 'addProperty':
        return props.add();
      case 'comment':
        return review.comment();
      case 'suggest':
        review.suggest();
        return syncToolbar();
      case 'reviewPane':
        review.toggle();
        return syncToolbar();
      case 'prevChange':
        return review.step(-1);
      case 'nextChange':
        return review.step(1);
      case 'acceptChange':
        return review.settleHere(true);
      case 'rejectChange':
        return review.settleHere(false);
      case 'acceptAll':
        return review.all(true);
      case 'rejectAll':
        return review.all(false);
      case 'resolveAll':
        return review.resolveAll();
      case 'find':
        return findBar.open(false);
      case 'replace':
        return findBar.open(true);
      case 'selectAll':
        return c.selectAll().run();
      case 'tableGrid':
        return openTableGrid(btn);
      case 'insertMenu':
        return openInsertMenu(btn);
      case 'align':
        return openAlignMenu(btn);
      case 'tableMenu':
        return popupMenu(btn, tableMenuItems(editor, { icons, toSheet: () => tableToSheet(editor) }), { label: tr('rich.table') });
      case 'slash':
        return openSlash();
      case 'emoji':
        return typeTrigger(':');
      case 'counts':
        return showCounts(btn);
      case 'typewriter':
        pv.typewriter = !pv.typewriter;
        savePref('typewriter', pv.typewriter ? '1' : '');
        if (pv.typewriter) centreCaret();
        return syncToolbar();
      case 'foldAll':
        return editor.view.dispatch(editor.state.tr.setMeta(HFOLD, 'all'));
      case 'unfoldAll':
        return editor.view.dispatch(editor.state.tr.setMeta(HFOLD, 'none'));
      case 'zoomIn':
        return setZoom(pv.zoom + 0.1);
      case 'zoomOut':
        return setZoom(pv.zoom - 0.1);
      case 'zoomReset':
        return setZoom(1);
      case 'rowUp':
        return tableCmd.moveRow(editor, -1);
      case 'rowDown':
        return tableCmd.moveRow(editor, 1);
      case 'colLeft':
        return tableCmd.moveCol(editor, -1);
      case 'colRight':
        return tableCmd.moveCol(editor, 1);
      case 'cellLeft':
        return tableCmd.alignCol(editor, 'left');
      case 'cellCenter':
        return tableCmd.alignCol(editor, 'center');
      case 'cellRight':
        return tableCmd.alignCol(editor, 'right');
      case 'sortAsc':
        return tableCmd.sort(editor, false);
      case 'sortDesc':
        return tableCmd.sort(editor, true);
      case 'tableToSheet':
        return tableToSheet(editor);
      case 'undo':
        return c.undo().run();
      case 'redo':
        return c.redo().run();
      case 'bold':
        return c.toggleBold().run();
      case 'italic':
        return c.toggleItalic().run();
      case 'underline':
        return c.toggleUnderline().run();
      case 'strike':
        return c.toggleStrike().run();
      case 'highlight':
        return c.toggleHighlight().run();
      case 'code':
        return c.toggleCode().run();
      case 'clear':
        return c.unsetAllMarks().clearNodes().run();
      case 'bullet':
        return c.toggleBulletList().run();
      case 'ordered':
        return c.toggleOrderedList().run();
      case 'task':
        return c.toggleTaskList().run();
      case 'quote':
        return c.toggleBlockquote().run();
      case 'h2':
        return c.toggleHeading({ level: 2 }).run();
      case 'indent':
        return editor.isActive('taskItem') ? c.sinkListItem('taskItem').run() : c.sinkListItem('listItem').run();
      case 'outdent':
        return editor.isActive('taskItem') ? c.liftListItem('taskItem').run() : c.liftListItem('listItem').run();
      case 'table':
        return c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
      case 'hr':
        return c.setHorizontalRule().run();
      case 'codeblock':
        return c.toggleCodeBlock().run();
      case 'rowBefore':
        return c.addRowBefore().run();
      case 'rowAfter':
        return c.addRowAfter().run();
      case 'colBefore':
        return c.addColumnBefore().run();
      case 'colAfter':
        return c.addColumnAfter().run();
      case 'delRow':
        return c.deleteRow().run();
      case 'delCol':
        return c.deleteColumn().run();
      case 'delTable':
        return c.deleteTable().run();
      case 'image':
        return Promise.resolve(onPickImage?.()).then(
          (src) =>
            src &&
            editor
              .chain()
              .focus()
              .setImage({
                src,
                alt: src
                  .split('/')
                  .pop()
                  .replace(/^[a-z0-9]+-/, '')
                  .replace(/\.\w+$/, ''),
              })
              .run(),
        );
      case 'superscript':
        return c.toggleSuperscript().run();
      case 'subscript':
        return c.toggleSubscript().run();
      case 'inlineMath':
        return pageCmd.inlineMath(editor);
      case 'blockMath':
        return pageCmd.blockMath(editor);
      case 'footnote':
        return pageCmd.footnote(editor);
      case 'hiddenComment':
        return pageCmd.hiddenComment(editor);
      case 'alignLeft':
        return pageCmd.align(editor, 'left');
      case 'alignCenter':
        return pageCmd.align(editor, 'center');
      case 'alignRight':
        return pageCmd.align(editor, 'right');
      case 'alignJustify':
        return pageCmd.align(editor, 'justify');
      case 'colour':
        return toggleColours();
      case 'linkInline':
        return openLinkEditor();
      case 'linkRemove': {
        c.extendMarkRange('link').unsetLink().run();
        return closeLinkEditor();
      }
      case 'link': {
        const prev = editor.getAttributes('link').href || '';
        return Promise.resolve(onLink?.(prev)).then((href) => {
          if (href == null) return;
          const ch = editor.chain().focus().extendMarkRange('link');
          if (!href) ch.unsetLink().run();
          else if (editor.state.selection.empty && !prev) ch.insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run();
          else ch.setLink({ href }).run();
        });
      }
    }
  };

  host.addEventListener('mousedown', (e) => {
    if (e.target.closest('.bubble .rb')) e.preventDefault();
  });
  host.addEventListener('click', (e) => {
    const b = e.target.closest('.bubble .rb');
    if (b) run(b.dataset.cmd, b);
  });

  /* ---- the ribbon: compact or full (ribbon.js, definitions in page-ribbon.js) ---- */
  const ribbonEl = host.querySelector('.ribbon');
  const ribbon = wireRibbon(ribbonEl, {
    run,
    onModeChange: () => requestAnimationFrame(syncToolbar),
    onPanelBuilt: () => requestAnimationFrame(syncToolbar),
    focusDocument: () => editor.commands.focus(),
  });
  ribbonEl.addEventListener('dblclick', (e) => {
    if (e.target.closest('[data-cmd="painter"]')) painter.toggle(true);
  });
  const visibleBtn = (cmd) => [...ribbonEl.querySelectorAll(`[data-cmd="${cmd}"]`)].find((b) => b.offsetParent) || null;
  const prefKey = (k) => `folio.page.${k}`;
  const pref = (k, d) => {
    try {
      return localStorage.getItem(prefKey(k)) ?? d;
    } catch {
      return d;
    }
  };
  const savePref = (k, v) => {
    try {
      localStorage.setItem(prefKey(k), v);
    } catch {
      /* storage unavailable */
    }
  };
  const pv = { zoom: Math.min(2, Math.max(0.5, Number(pref('zoom', '1')) || 1)), width: pref('width', 'normal'), typewriter: pref('typewriter', '') === '1' };

  function setStyle(v) {
    const c = editor.chain().focus();
    if (v === 'p') return c.setParagraph().run();
    if (v === 'quote') return c.setParagraph().toggleBlockquote().run();
    if (v === 'code') return c.toggleCodeBlock().run();
    return c.setHeading({ level: Number(v.slice(1)) }).run();
  }
  function setWidth(w) {
    pv.width = w;
    savePref('width', w);
    host.dataset.width = w;
    syncToolbar();
  }
  function setZoom(z) {
    pv.zoom = Math.round(Math.min(2, Math.max(0.5, z)) * 10) / 10;
    savePref('zoom', String(pv.zoom));
    page.style.zoom = pv.zoom === 1 ? '' : String(pv.zoom);
    syncToolbar();
    onStats?.(api.stats());
  }
  host.dataset.width = pv.width;
  if (pv.zoom !== 1) page.style.zoom = String(pv.zoom);
  host.querySelector('.rich-scroll').addEventListener(
    'wheel',
    (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey) return;
      e.preventDefault();
      setZoom(pv.zoom + (e.deltaY < 0 ? 0.1 : -0.1));
    },
    { passive: false },
  );

  /* typewriter scrolling: the line being typed stays in the middle of the window */
  const scroller = host.querySelector('.rich-scroll');
  function centreCaret() {
    if (!pv.typewriter || !editor.isFocused) return;
    let r;
    try {
      r = editor.view.coordsAtPos(editor.state.selection.head);
    } catch {
      return;
    }
    const sr = scroller.getBoundingClientRect();
    scroller.scrollTop += (r.top + r.bottom) / 2 - (sr.top + sr.height / 2);
  }

  /* the / menu from a button: on an empty line or after a space type /, otherwise open a new line below */
  function typeTrigger(ch) {
    const { $from, empty } = editor.state.selection;
    const before = $from.parent.textBetween(0, $from.parentOffset, ' ', ' ');
    const c = editor.chain().focus();
    if (!empty) c.setTextSelection(editor.state.selection.to);
    return c.insertContent({ type: 'text', text: (!before || /\s$/.test(before) ? '' : ' ') + ch }).run();
  }
  function openSlash() {
    const { $from } = editor.state.selection;
    const para = $from.parent;
    if (para.type.name === 'paragraph' && !para.content.size) return editor.chain().focus().insertContent({ type: 'text', text: '/' }).run();
    if ($from.depth >= 1) {
      const end = $from.after(1);
      return editor
        .chain()
        .focus()
        .insertContentAt(end, { type: 'paragraph', content: [{ type: 'text', text: '/' }] })
        .setTextSelection(end + 2)
        .run();
    }
    return typeTrigger('/');
  }
  function openInsertMenu(btn) {
    const items = COMPACT_INSERTS.map((id) => INSERTS.find((i) => i.id === id))
      .filter(Boolean)
      .map((i) => ({ label: i.label, icon: icons[i.icon] || `<span class="slash-badge">${i.badge || ''}</span>`, run: () => api.insert(i.id) }));
    btn?.setAttribute('aria-expanded', 'true');
    popupMenu(btn, [...items, '-', { label: tr('rich.all-blocks'), icon: icons.plus, key: '/', run: openSlash }], {
      label: tr('rich.insert'),
      onClose: () => btn?.setAttribute('aria-expanded', 'false'),
    });
  }
  function openAlignMenu(btn) {
    const cur = editor.getAttributes('paragraph').textAlign ?? editor.getAttributes('heading').textAlign ?? 'left';
    const a = (v, label, icon, key) => ({ label, icon: icons[icon], key: keyLabel(key), checked: (cur || 'left') === v, run: () => pageCmd.align(editor, v) });
    popupMenu(
      btn,
      [
        a('left', tl('rich', 'Align left'), 'alignLeft', 'Mod+Shift+L'),
        a('center', 'Centre', 'alignCenter', 'Mod+Alt+E'),
        a('right', tl('rich', 'Align right'), 'alignRight', 'Mod+Shift+R'),
        a('justify', 'Justify', 'alignJustify', 'Mod+Shift+J'),
      ],
      { label: tr('rich.alignment') },
    );
  }
  /* Word's table grid: point at the size, click to insert */
  function openTableGrid(btn) {
    const R = 8,
      C = 10;
    let pick = [3, 3];
    const cells = Array.from(
      { length: R * C },
      (_, i) =>
        `<button type="button" class="tg-cell" data-r="${Math.floor(i / C) + 1}" data-c="${(i % C) + 1}" aria-label="${Math.floor(i / C) + 1} by ${(i % C) + 1}"></button>`,
    ).join('');
    const { menu, close } = popupMenu(
      btn,
      [
        {
          html: `<div class="tg"><div class="tg-label">${tr('rich.insert-a-3-3-table')}</div><div class="tg-grid" style="grid-template-columns:repeat(${C},16px)">${cells}</div></div>`,
        },
        '-',
        { label: tr('rich.table-from-pasted-cells-copy-them-in-e'), icon: icons.paste, disabled: true, run() {} },
      ],
      { label: tr('rich.insert-table') },
    );
    const paint = () => {
      menu.querySelector('.tg-label').textContent = `Insert a ${pick[0]} × ${pick[1]} table`;
      menu.querySelectorAll('.tg-cell').forEach((b) => b.classList.toggle('on', +b.dataset.r <= pick[0] && +b.dataset.c <= pick[1]));
    };
    menu.addEventListener('mouseover', (e) => {
      const b = e.target.closest('.tg-cell');
      if (b) {
        pick = [+b.dataset.r, +b.dataset.c];
        paint();
      }
    });
    menu.addEventListener('focusin', (e) => {
      const b = e.target.closest('.tg-cell');
      if (b) {
        pick = [+b.dataset.r, +b.dataset.c];
        paint();
      }
    });
    menu.addEventListener('click', (e) => {
      const b = e.target.closest('.tg-cell');
      if (!b) return;
      close('pick');
      const item = INSERTS.find((i) => i.id === 'table');
      runInsert(editor, { item, args: { rows: +b.dataset.r, cols: +b.dataset.c } }, insertCtx());
    });
    menu.addEventListener(
      'keydown',
      (e) => {
        const step = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] }[e.key];
        if (!step) return;
        e.preventDefault();
        e.stopPropagation();
        pick = [Math.min(R, Math.max(1, pick[0] + step[0])), Math.min(C, Math.max(1, pick[1] + step[1]))];
        menu.querySelector(`.tg-cell[data-r="${pick[0]}"][data-c="${pick[1]}"]`).focus();
        paint();
      },
      true,
    );
    menu.querySelector(`.tg-cell[data-r="3"][data-c="3"]`).focus();
    paint();
  }
  /* "Open as sheet": the table moves to a new sheet next to the page, and an embed takes its place */
  async function tableToSheet(ed) {
    const data = tableCmd.rows(ed.state);
    if (!data || !createDoc) return false;
    const { t } = data;
    let name = 'Table';
    ed.state.doc.nodesBetween(0, t.pos, (n) => {
      if (n.type.name === 'heading') name = n.textContent.trim() || name;
      return n.type.name !== 'table';
    });
    const made = await createDoc({ type: 'sheet', name, content: (title) => sheetFromTable(title, data.rows, data.aligns) });
    if (!made) return false;
    const now = tableAt(ed.state) || t;
    const at = now.pos;
    ed.chain()
      .focus()
      .insertContentAt({ from: at, to: at + now.table.nodeSize }, { type: 'paragraph', content: [{ type: 'text', text: `![[${made.ref}]]` }] })
      .run();
    return true;
  }

  /* format painter (Word, Docs): copy the look of the text at the cursor, paint it on the next selection */
  const painter = {
    on: false,
    sticky: false,
    marks: [],
    block: null,
    toggle(sticky) {
      if (this.on && !sticky) return this.off();
      const { $from } = editor.state.selection;
      const para = $from.parent;
      this.marks = (editor.state.storedMarks || $from.marks()).filter((m) => m.type.name !== 'link');
      this.block = { type: para.type.name, attrs: { ...para.attrs } };
      this.on = true;
      this.sticky = !!sticky;
      host.classList.add('is-painting');
      syncToolbar();
    },
    off() {
      this.on = false;
      this.sticky = false;
      host.classList.remove('is-painting');
      syncToolbar();
    },
    apply() {
      let { from, to, empty, $from } = editor.state.selection;
      if (empty) {
        const t = $from.parent.textContent;
        let a = $from.parentOffset,
          b = a;
        while (a > 0 && /[\p{L}\p{N}_]/u.test(t[a - 1])) a--;
        while (b < t.length && /[\p{L}\p{N}_]/u.test(t[b])) b++;
        if (a === b) return;
        from = $from.start() + a;
        to = $from.start() + b;
      }
      const { state } = editor;
      const tr = state.tr;
      for (const name of Object.keys(state.schema.marks)) if (name !== 'link') tr.removeMark(from, to, state.schema.marks[name]);
      for (const m of this.marks) tr.addMark(from, to, m);
      const blk = this.block;
      if (blk && (blk.type === 'paragraph' || blk.type === 'heading')) {
        state.doc.nodesBetween(from, to, (n, pos) => {
          if (!n.isTextblock) return true;
          if (n.type.name === 'paragraph' || n.type.name === 'heading')
            tr.setNodeMarkup(pos, state.schema.nodes[blk.type], {
              ...n.attrs,
              ...(blk.type === 'heading' ? { level: blk.attrs.level } : {}),
              textAlign: blk.attrs.textAlign ?? null,
            });
          return false;
        });
      }
      editor.view.dispatch(tr);
      if (!this.sticky) this.off();
    },
  };
  editor.view.dom.addEventListener('mouseup', () => {
    if (painter.on) setTimeout(() => painter.apply(), 0);
  });
  editor.view.dom.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && painter.on) {
      e.preventDefault();
      painter.off();
    }
  });
  editor.view.dom.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.altKey && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      painter.toggle(false);
    }
    if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      showCounts(null);
    }
  });

  /* word count (Docs: Ctrl+Shift+C) */
  function showCounts(btn) {
    const st = api.stats();
    const f = new Intl.NumberFormat();
    const row = (l, a, b) => `<div class="counts-row"><span>${l}</span><b>${f.format(a)}</b>${b != null ? `<b>${f.format(b)}</b>` : '<b></b>'}</div>`;
    const sel = st.selection;
    popupMenu(
      btn || visibleBtn('find') || host,
      [
        {
          html: `<div class="counts"><div class="counts-row counts-head"><span></span><span>${tr('rich.document')}</span><span>${sel ? 'Selection' : ''}</span></div>${row(tl('rich', 'Words'), st.words, sel?.words)}${row(tl('rich', 'Characters'), st.chars, sel?.chars)}${row(tl('rich', 'Characters without spaces'), st.charsNoSpace, sel?.charsNoSpace)}${row(tl('rich', 'Paragraphs'), st.paragraphs, sel?.paragraphs)}${row(tl('rich', 'Pages'), Math.max(1, Math.ceil(st.words / 500)))}<div class="counts-note">About ${Math.max(1, Math.round(st.words / 230))} min to read</div></div>`,
        },
      ],
      { label: tr('rich.word-count') },
    );
  }

  /* find and replace */
  const findBar = mountFindBar(host.querySelector('.rich-scroll').parentElement === host ? host : host, editor, { icons, keyLabel });
  host.insertBefore(host.querySelector('.find-bar'), host.querySelector('.rich-scroll'));

  /* comments and suggestions (CriticMarkup) in a pane beside the page */
  const review = mountReview(host, editor, {
    icons,
    author,
    keyLabel,
    mentions: () => (mentions ? mentions() : null),
    onToggle: () => syncToolbar(),
    dock: reviewDock,
    onCount: onReviewCount,
  });
  editor.view.dom.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.altKey && !e.shiftKey && e.code === 'KeyM') {
      e.preventDefault();
      review.comment();
    }
  });

  /* properties: the front matter as fields above the title; only the lines of a changed property are rewritten */
  const props = mountProps(page, {
    icons,
    onTag: (t) => onTag?.(t),
    onLink: (n) => onWikiLink?.(n),
    onType: (k, t) => onPropType?.(k, t),
    tags: () => (mentions ? mentions()?.tags?.() : []) || [],
    get: () => model?.fm || '',
    locked: () => !!editor.storage.pageLock?.on,
    resolveImage,
    pickCover: () => onPickImage?.(),
    set: (fm) => setFm(fm),
  });
  /* per-page appearance (page-appearance.js): font, small text and full width as attributes of the page, the floating contents */
  function setFm(fm) {
    if (editor.storage.pageLock?.on) return;
    if (!model) model = codec.load('');
    const old = model.fm;
    if (!old && /\r\n/.test(model.text.split('\n', 1)[0] + '\n')) fm = fm.replace(/\r?\n/g, '\r\n');
    model.fm = fm;
    model.text = fm + model.text.slice(old.length);
    emit();
    applyAppearance();
  }
  const toc = mountToc(host.querySelector('.rich-scroll'), { root: () => editor.view.dom });
  /* backlinks at the top of the page (Notion): Settings → Backlinks on the page, expanded, as a count, or off.
     The app gives the list ({ path, name, line, ref }); a link carries data-bl, which the app opens. */
  const backBar = document.createElement('nav');
  backBar.className = 'page-backlinks';
  backBar.hidden = true;
  backBar.setAttribute('aria-label', tr('rich.backlinks'));
  host.querySelector('.props')?.after(backBar);
  let backOpen = false;
  function paintBacklinks(list, mode) {
    backBar.hidden = mode === 'off' || !list?.length;
    if (backBar.hidden) {
      backBar.replaceChildren();
      return;
    }
    const expanded = mode === 'expanded' || backOpen;
    backBar.dataset.mode = mode;
    const rows = list
      .map(
        (b) =>
          `<li><a href="#" class="page-bl-link" data-bl="${esc(b.path)}" data-bl-line="${b.line || 0}" title="${esc(b.ref || b.path)}">${icons.doc || ''}<span>${esc(b.name)}</span></a></li>`,
      )
      .join('');
    backBar.innerHTML = `<button type="button" class="page-bl-toggle" aria-expanded="${expanded}">${icons.link || ''}<span>${esc(tr('rich.backlinks-n', { n: list.length }))}</span></button>${expanded ? `<ul class="page-bl-list">${rows}</ul>` : ''}`;
    backBar._list = list;
  }
  backBar.addEventListener('click', (e) => {
    if (!e.target.closest('.page-bl-toggle') || backBar.dataset.mode === 'expanded') return;
    backOpen = !backOpen;
    paintBacklinks(backBar._list, backBar.dataset.mode);
    backBar.querySelector('.page-bl-toggle')?.focus();
  });
  function applyAppearance() {
    const a = readAppearance(model?.fm || '', appearanceDefaults());
    for (const [k, v] of [
      ['font', a.font],
      ['small-text', a.small],
      ['full-width', a.full],
    ]) {
      if (v) page.dataset[k.replace(/-(\w)/g, (_, c) => c.toUpperCase())] = v === true ? 'true' : v;
      else delete page.dataset[k.replace(/-(\w)/g, (_, c) => c.toUpperCase())];
    }
    toc.refresh(a.toc);
  }
  const styleSel = host.querySelector('#rb-style');
  styleSel.addEventListener('change', () => {
    const v = styleSel.value,
      c = editor.chain().focus();
    if (v === 'p') c.setParagraph().run();
    else if (v === 'quote') c.setParagraph().toggleBlockquote().run();
    else if (v === 'code') c.toggleCodeBlock().run();
    else c.setHeading({ level: Number(v.slice(1)) }).run();
  });

  /* inline link editor in the selection bubble */
  const linkBox = bubble.querySelector('.bubble-link'),
    linkInput = linkBox.querySelector('input');
  function openLinkEditor() {
    bubble.classList.add('is-link');
    linkBox.hidden = false;
    linkInput.value = editor.getAttributes('link').href || '';
    requestAnimationFrame(() => {
      linkInput.focus();
      linkInput.select();
    });
  }
  function closeLinkEditor(refocus = true) {
    bubble.classList.remove('is-link');
    linkBox.hidden = true;
    if (refocus) editor.commands.focus();
  }
  linkInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeLinkEditor();
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      let href = linkInput.value.trim();
      if (href && !/^([a-z][a-z0-9+.-]*:|#|\/|\.)/i.test(href) && /\.[a-z]{2,}/i.test(href) && !/\.md$/i.test(href)) href = 'https://' + href;
      const ch = editor.chain().focus().extendMarkRange('link');
      (href ? ch.setLink({ href }) : ch.unsetLink()).run();
      closeLinkEditor(false);
    }
  });
  linkInput.addEventListener('blur', () =>
    setTimeout(() => {
      if (!bubble.contains(document.activeElement)) closeLinkEditor(false);
    }, 0),
  );

  /* colour popover: text colour and background, Notion's nine colours */
  const colours = host.querySelector('#rb-colours');
  let colourFrom = null;
  function toggleColours() {
    if (!colours.hidden) return hideColours();
    const anchor =
      (bubble.style.visibility === 'visible' || bubble.matches('[data-show]')) && bubble.contains(document.activeElement)
        ? bubble.querySelector('[data-cmd="colour"]')
        : visibleBtn('colour') || host.querySelector('.ribbon [data-cmd="colour"]');
    const r = (anchor || host).getBoundingClientRect();
    colourFrom = anchor;
    colours.hidden = false;
    const a = editor.getAttributes('folioColor');
    colours.querySelectorAll('[data-colour]').forEach((b) => b.setAttribute('aria-pressed', String((a.color || '') === b.dataset.colour)));
    colours.querySelectorAll('[data-bgc]').forEach((b) => b.setAttribute('aria-pressed', String((a.bg || '') === b.dataset.bgc)));
    colours.style.left = Math.min(r.left, innerWidth - colours.offsetWidth - 8) + 'px';
    colours.style.top = r.bottom + 6 + 'px';
    colours.querySelector('[aria-pressed="true"]')?.focus() || colours.querySelector('button')?.focus();
  }
  function hideColours(refocus = true) {
    if (colours.hidden) return;
    colours.hidden = true;
    if (refocus) editor.commands.focus();
  }
  colours.addEventListener('mousedown', (e) => e.preventDefault());
  colours.addEventListener('click', (e) => {
    const b = e.target.closest('.rb-swatch');
    if (!b) return;
    if (b.dataset.colour != null) pageCmd.color(editor, { color: b.dataset.colour || null });
    else pageCmd.color(editor, { bg: b.dataset.bgc || null });
    hideColours();
  });
  colours.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      hideColours();
      colourFrom?.focus?.();
    }
    const all = [...colours.querySelectorAll('.rb-swatch')];
    const i = all.indexOf(document.activeElement);
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 10, ArrowUp: -10 }[e.key];
    if (step && i >= 0) {
      e.preventDefault();
      all[(i + step + all.length) % all.length].focus();
    }
  });
  document.addEventListener('mousedown', (e) => {
    if (!colours.hidden && !colours.contains(e.target) && !e.target.closest('[data-cmd="colour"]')) hideColours(false);
  });

  /* turn into, from the selection bubble */
  const turnSel = host.querySelector('#rb-turn');
  turnSel.addEventListener('change', () => {
    const v = turnSel.value,
      c = editor.chain().focus();
    if (v === 'p') c.setParagraph().run();
    else if (v === 'bullet') c.toggleBulletList().run();
    else if (v === 'ordered') c.toggleOrderedList().run();
    else if (v === 'task') c.toggleTaskList().run();
    else if (v === 'quote') c.setParagraph().toggleBlockquote().run();
    else if (v === 'code') c.toggleCodeBlock().run();
    else c.setHeading({ level: Number(v.slice(1)) }).run();
  });

  const ACTIVE = {
    bold: 'bold',
    italic: 'italic',
    underline: 'underline',
    strike: 'strike',
    highlight: 'highlight',
    code: 'code',
    link: 'link',
    linkInline: 'link',
    bullet: 'bulletList',
    ordered: 'orderedList',
    task: 'taskList',
    quote: 'blockquote',
    codeblock: 'codeBlock',
    superscript: 'superscript',
    subscript: 'subscript',
    hiddenComment: 'hiddenComment',
    colour: 'folioColor',
    inlineMath: 'inlineMath',
    blockMath: 'blockMath',
  };
  const ALIGN_BTN = { alignLeft: null, alignCenter: 'center', alignRight: 'right', alignJustify: 'justify' };
  function syncToolbar() {
    host.classList.toggle('rich-large', editor.state.doc.childCount > LARGE_BLOCKS);
    for (const b of host.querySelectorAll('.rb[data-cmd]')) {
      const n = ACTIVE[b.dataset.cmd];
      if (n) b.setAttribute('aria-pressed', String(editor.isActive(n)));
      if (b.dataset.cmd in ALIGN_BTN) {
        const cur = editor.getAttributes('paragraph').textAlign ?? editor.getAttributes('heading').textAlign ?? null;
        b.setAttribute('aria-pressed', String((cur === 'left' ? null : cur) === ALIGN_BTN[b.dataset.cmd]));
      }
    }
    const canUndo = editor.can().undo(),
      canRedo = editor.can().redo();
    host.querySelectorAll('[data-cmd="undo"]').forEach((b) => {
      b.disabled = !canUndo;
    });
    host.querySelectorAll('[data-cmd="redo"]').forEach((b) => {
      b.disabled = !canRedo;
    });
    let v = 'p';
    for (let l = 1; l <= 6; l++) if (editor.isActive('heading', { level: l })) v = 'h' + l;
    if (editor.isActive('blockquote')) v = 'quote';
    if (editor.isActive('codeBlock')) v = 'code';
    styleSel.value = v;
    turnSel.value = editor.isActive('taskList')
      ? 'task'
      : editor.isActive('bulletList')
        ? 'bullet'
        : editor.isActive('orderedList')
          ? 'ordered'
          : ['p', 'h1', 'h2', 'h3', 'quote', 'code'].includes(v)
            ? v
            : 'p';
    if (!ready) return;
    ribbon.setTable(editor.isActive('table'));
    ribbonEl.querySelectorAll('.rb-style-tile').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.style === v)));
    const cur = editor.getAttributes('paragraph').textAlign ?? editor.getAttributes('heading').textAlign ?? 'left';
    const alignBtn = ribbonEl.querySelector('[data-cmd="align"]');
    const ai = icons[{ left: 'alignLeft', center: 'alignCenter', right: 'alignRight', justify: 'alignJustify' }[cur || 'left']];
    if (alignBtn && alignBtn.dataset.icon !== cur) {
      alignBtn.dataset.icon = cur;
      alignBtn.innerHTML = ai + '<i class="rb-caret" aria-hidden="true"></i>';
    }
    const ca = editor.isActive('table') ? tableCmd.colAlign(editor.state) : null;
    const press = (cmd, on) => ribbonEl.querySelectorAll(`[data-cmd="${cmd}"]`).forEach((b) => b.setAttribute('aria-pressed', String(!!on)));
    press('cellLeft', ca === 'left');
    press('cellCenter', ca === 'center');
    press('cellRight', ca === 'right');
    press('painter', painter.on);
    press('typewriter', pv.typewriter);
    press('suggest', editor.storage.suggestMode.on);
    press('reviewPane', review.open);
    for (const w of ['narrow', 'normal', 'wide']) press('width:' + w, pv.width === w);
    for (const a of ['focus', 'outline', 'spellcheck']) press('app:' + a, isOn(a));
    ribbonEl.querySelectorAll('.rb-zoom-val').forEach((z) => {
      z.textContent = `${Math.round(pv.zoom * 100)}%`;
    });
    cancelAnimationFrame(statsRaf);
    statsRaf = requestAnimationFrame(() => {
      onStats?.(api.stats());
      centreCaret();
    });
  }
  let statsRaf = 0;

  ready = true;
  const api = {
    /** the person allowed web images: try again every one that was held back */
    /** the front matter block of the page, and a way to change it (Appearance): fn gets it and returns the new one */
    getFm() {
      return model?.fm || '';
    },
    /** the pages that link here, drawn at the top of the page; mode: expanded | count | off. null clears it (another page opened). */
    setBacklinks(list, mode = 'count') {
      if (list == null) backOpen = false;
      paintBacklinks(list || [], mode);
    },
    editFm(fn) {
      const old = model?.fm || '';
      const next = fn(old);
      if (next !== old) {
        setFm(next);
        props.render();
      }
    },
    refreshImages() {
      for (const fn of [...blockedViews]) fn();
    },
    editor,
    /** redraw chips after a setting that changes how they read (date format, language) */
    /** X3: a locked page opens read-only (state kept by the app, never in the file) and shows a Locked badge with Unlock */
    setLocked(on) {
      editor.storage.pageLock = { on: !!on };
      host.classList.toggle('is-locked', !!on);
      host.querySelector('.rich-lock').hidden = !on;
      editor.setEditable(!on && !host.classList.contains('is-viewing'));
      props.render();
      review.render(); // their controls follow the lock
    },
    /** B8: open or close every toggle in one transaction (one undo step); returns how many changed */
    setToggles(open) {
      if (editor.storage.pageLock?.on) return 0;
      const t2 = editor.state.tr;
      let n = 0;
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === 'details' && !!node.attrs.open !== open) {
          t2.setNodeMarkup(pos, undefined, { ...node.attrs, open });
          n++;
        }
      });
      if (n) editor.view.dispatch(t2);
      return n;
    },
    /** how many toggles are open and closed: the toggle-all command opens them all unless they all are */
    toggleCount() {
      let open = 0,
        closed = 0;
      editor.state.doc.descendants((node) => {
        if (node.type.name === 'details') node.attrs.open ? open++ : closed++;
      });
      return { open, closed };
    },
    /** the app-wide appearance defaults (Settings) changed */
    refreshAppearance() {
      applyAppearance();
    },
    refreshDecorations() {
      editor.view.dispatch(editor.state.tr.setMeta('folioRedecorate', true).setMeta('addToHistory', false));
    },
    /** load text into the editor; `keepHistory` is for an outside update of the same document (an AI edit, a change on disk) */
    setMarkdown(md, { keepHistory = false } = {}) {
      const oldFm = model ? model.fm : '';
      silent = true;
      try {
        model = codec.load(md);
        host.classList.toggle('rich-large', (model.json.content?.length || 0) > LARGE_BLOCKS); // before the first layout
        // the front matter lives outside the editor's history, so an outside change to it starts a fresh history
        if (model.fm !== oldFm) keepHistory = false;
        editor.commands.setContent(model.json, { emitUpdate: false });
        // a loaded document starts with a clean history, so Undo never reaches into the previous tab. Only the history
        // plugin starts over (taken out and put back: reconfigure keeps every other plugin's state); a fresh state ran
        // every plugin's full-document pass (highlighting, decorations) a second time when a long page opened
        if (!keepHistory) {
          const st = editor.state,
            hist = st.plugins.filter((p) => p.key.startsWith('history$'));
          editor.view.updateState(st.reconfigure({ plugins: st.plugins.filter((p) => !hist.includes(p)) }).reconfigure({ plugins: st.plugins }));
        }
        codec.bind(model, editor.state.doc);
      } finally {
        silent = false;
      }
      host.querySelector('.rich-scroll').scrollTop = 0;
      props.render();
      review.render();
      applyAppearance();
      syncToolbar();
    },
    /** the visual editor state of this document, with its undo history; `md` says which text it matches */
    snapshot() {
      return { state: editor.view.state, md: api.getMarkdown(), model };
    },
    flush: flushEmit,
    restore(snap) {
      model = snap.model;
      silent = true;
      try {
        editor.view.updateState(snap.state);
      } finally {
        silent = false;
      }
      props.render();
      applyAppearance();
      syncToolbar();
    },
    undo() {
      return editor.commands.undo();
    },
    redo() {
      return editor.commands.redo();
    },
    canUndo() {
      return editor.can().undo();
    },
    canRedo() {
      return editor.can().redo();
    },
    getMarkdown() {
      if (!model) model = codec.load('');
      return codec.save(model, editor.state.doc);
    },
    focus(where) {
      editor.commands.focus(where);
    },
    run,
    insert(id) {
      if (editor.storage.pageLock?.on) return false;
      const item = INSERTS.find((i) => i.id === id);
      return item ? runInsert(editor, { item }, insertCtx()) : false;
    },
    headings() {
      const out = [];
      editor.state.doc.descendants((n, pos) => {
        if (n.type.name === 'heading') out.push(pos);
      });
      return out;
    },
    scrollToHeading(i) {
      const pos = api.headings()[i];
      if (pos == null) return;
      const dom = editor.view.nodeDOM(pos);
      dom?.scrollIntoView?.({
        block: 'start',
        behavior: document.documentElement.dataset.motion === 'reduce' || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
      editor.commands.setTextSelection(pos + 1);
    },
    currentHeading() {
      const scroller = host.querySelector('.rich-scroll');
      const top = scroller.getBoundingClientRect().top + 60;
      let idx = -1;
      api.headings().forEach((pos, i) => {
        const d = editor.view.nodeDOM(pos);
        if (d && d.getBoundingClientRect().top <= top) idx = i;
      });
      return idx;
    },
    /* counts for the status bar and the Word count box: the document, and the selection when there is one */
    stats() {
      const count = (text, paragraphs) => ({
        words: (text.match(/[\p{L}\p{N}’'-]+/gu) || []).length,
        chars: [...text].length,
        charsNoSpace: [...text.replace(/\s/g, '')].length,
        paragraphs,
      });
      let paras = 0;
      editor.state.doc.descendants((n) => {
        if (n.isTextblock && n.content.size) paras++;
        return !n.isTextblock;
      });
      const all = count(editor.state.doc.textBetween(0, editor.state.doc.content.size, '\n', ' '), paras);
      all.words = api.words();
      const { from, to, empty } = editor.state.selection;
      let sp = 0;
      if (!empty)
        editor.state.doc.nodesBetween(from, to, (n) => {
          if (n.isTextblock && n.content.size) sp++;
          return !n.isTextblock;
        });
      return { ...all, zoom: pv.zoom, selection: empty ? null : count(editor.state.doc.textBetween(from, to, '\n', ' '), sp) };
    },
    find(replace = false) {
      return findBar.open(replace);
    },
    addProperty() {
      props.add();
    },
    /* paste-like insertion: Markdown goes through the codec, plain text stays text */
    insertMarkdown(md) {
      editor.commands.focus();
      return insertMarkdown(editor, md, (m) => codec.load(m).json.content);
    },
    insertPlain(text) {
      editor.commands.focus();
      return insertPlainText(editor, text);
    },
    review: () => review,
    /* put a filled template in this page: its properties join the page's, its body goes at the cursor (or at pos) */
    insertTemplate(text, pos = null) {
      if (editor.storage.pageLock?.on) return false;
      const { fm, body: raw } = splitTemplate(text);
      const body = text.startsWith('```template-button') ? raw : intoPage(raw);
      if (fm) {
        const merged = mergeProps(model?.fm || '', fm);
        if (merged !== (model?.fm || '')) {
          const old = model.fm;
          model.fm = merged;
          model.text = merged + model.text.slice(old.length);
          props.render();
        }
      }
      const nodes = body.trim() ? codec.load(body).json.content : [];
      if (nodes.length) {
        const c = editor.chain().focus();
        if (pos != null) c.insertContentAt(pos, nodes);
        else {
          const { $from } = editor.state.selection;
          if ($from.parent.type.name === 'paragraph' && !$from.parent.content.size && $from.depth >= 1)
            c.insertContentAt({ from: $from.before(), to: $from.after() }, nodes);
          else c.insertContentAt($from.depth >= 1 ? $from.after(1) : $from.pos, nodes);
        }
        c.run();
      }
      // the caret goes where the template said {{cursor}}; the marker never reaches the file
      let at = null;
      editor.state.doc.descendants((n, p) => {
        if (at == null && n.isText && n.text.includes(CURSOR)) at = p + n.text.indexOf(CURSOR);
        return at == null;
      });
      if (at != null)
        editor
          .chain()
          .focus()
          .deleteRange({ from: at, to: at + CURSOR.length })
          .setTextSelection(at)
          .run();
      else {
        const tr = editor.state.tr;
        editor.state.doc.descendants((n, p) => {
          if (n.type.name === 'folioRaw' && n.attrs.source.includes(CURSOR))
            tr.setNodeMarkup(p, undefined, { ...n.attrs, source: n.attrs.source.split(CURSOR).join('') });
        });
        if (tr.docChanged) editor.view.dispatch(tr);
      }
      emit();
      return true;
    },
    setRibbonMode(m) {
      ribbon.setMode(m);
    },
    zoom(step) {
      return step === 0 ? setZoom(1) : setZoom(pv.zoom + step * 0.1);
    },
    sync() {
      syncToolbar();
    },
    /* the outline moves and re-levels sections here, so the change is one undo step */
    moveSection(from, before) {
      const tops = [];
      editor.state.doc.forEach((n, pos) => {
        if (n.type.name === 'heading') tops.push({ pos, level: n.attrs.level });
      });
      const all = api.headings();
      const fromPos = all[from],
        beforePos = before < 0 ? -1 : all[before];
      const s = tops.findIndex((h) => h.pos === fromPos);
      if (s < 0 || (before >= 0 && !tops.some((h) => h.pos === beforePos))) return false;
      const end = tops.slice(s + 1).find((h) => h.level <= tops[s].level)?.pos ?? editor.state.doc.content.size;
      if (beforePos >= fromPos && beforePos < end) return false;
      const slice = editor.state.doc.slice(fromPos, end);
      const tr = editor.state.tr.delete(fromPos, end);
      const at = beforePos < 0 ? tr.doc.content.size : tr.mapping.map(beforePos);
      tr.insert(at, slice.content);
      tr.setSelection(TextSelection.near(tr.doc.resolve(at + 1)));
      editor.view.dispatch(tr.scrollIntoView());
      editor.commands.focus();
      return true;
    },
    shiftSection(index, delta) {
      const tops = [];
      editor.state.doc.forEach((n, pos) => {
        if (n.type.name === 'heading') tops.push({ pos, level: n.attrs.level });
      });
      const fromPos = api.headings()[index];
      const s = tops.findIndex((h) => h.pos === fromPos);
      if (s < 0) return false;
      const end = tops.slice(s + 1).find((h) => h.level <= tops[s].level)?.pos ?? editor.state.doc.content.size;
      const inside = tops.filter((h) => h.pos >= fromPos && h.pos < end);
      if (inside.some((h) => h.level + delta < 1 || h.level + delta > 6)) return false;
      const tr = editor.state.tr;
      for (const h of inside) tr.setNodeMarkup(h.pos, undefined, { ...tr.doc.nodeAt(h.pos).attrs, level: h.level + delta });
      editor.view.dispatch(tr);
      return true;
    },
    words() {
      let text = editor.state.doc.textContent;
      editor.state.doc.descendants((n) => {
        if (n.type.name === 'folioRaw') text += ' ' + n.attrs.source.replace(/<[^>]+>|[#*_`>|[\]()$-]/g, ' ');
      });
      return (text.match(/[\p{L}\p{N}’'-]+/gu) || []).length;
    },
    destroy() {
      editor.destroy();
    },
  };
  return api;
}

