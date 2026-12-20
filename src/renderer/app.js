// Folio — renderer.
import { diffLines } from 'diff';
import { splitHunks, settleHunk, hunkDraft, hunkEditText, hunkKeys } from './ai-hunks.js';
import { createEditor } from './editor.js';
import { EditorView } from '@codemirror/view';
import { undo as cmUndo, redo as cmRedo, undoDepth, redoDepth } from '@codemirror/commands';
import { createActionLog } from './history.js';
import { createRich } from './rich.js';
import { fuzzy, highlight } from './fuzzy.js';
import { INSERTS } from './inserts.js';
import { portableMarkdown, mediaKind } from './page-syntax.js';
import { pageIconOf } from './page-icon-of.js';
import { NEW_DECK, renderSlide, parseFrontmatter } from './slides-core.js';
import { hydrateRefs, resolveRef } from './refs.js';
import { mergeBoards } from './board-doc.js';
import { parseRef, resolveTarget, docKind, findMentions, linkMention, linkAllMentions } from './refs-syntax.js';
import { openDatePicker } from './page-date-ui.js';
import { whenLabel } from './page-when.js';
import { DATE_STYLES, WEEK_STARTS, formatDay, datePrefs } from './page-dates.js';
import { extractTags, blockIds, linkKind, longDay, DAY, JOURNAL, statusOptions } from './page-mentions.js';
import { moveSection, shiftSection } from './page-outline.js';
import { docInfo, infoRows } from './page-info.js';
import { t as tr, setLocale, locale, applyStatic, LOCALES, tl } from './i18n.js';
import { helpSections } from './page-help.js';
import { renameTag, setTypeOverrides, setProp, removeProp } from './page-props.js';
import { openEmojiPicker } from './page-icon.js';
import { listTemplates, fillTemplate, askVars, splitTemplate, intoPage, mergeProps, buttonSource, TEMPLATE_DIR, DAILY, CURSOR, templateMeta, withoutMeta, setMeta, communityItems, templateFileName } from './page-templates.js';
import { openGallery } from './template-gallery.js';
import { popupMenu } from './page-table.js';
import { render, headings, renderMermaid, exportDocument, slugify, hydrateCharts } from './markdown.js';
import { icons } from './icons.js';
import { mountHistory } from './history-view.js';
import { revisionSvg } from './board-replay.js';
import { htmlToMarkdown } from './page-paste.js';
import { pdfOptions, pageCss } from './page-docx.js';
import { parseProps } from './page-props.js';
import { readAppearance, setAppearance } from './page-appearance.js';
import { openAppearance, openCoverPicker, mountToc, paintCover } from './page-appearance-ui.js';
import { clean as cleanCm } from './page-critic.js';
import { createSearchWindow } from './search-window.js';
import { createRecents } from './recents.js';
import { createHome } from './home.js';
import { askRoute, chatReady } from './chat-route.js';
import { createWriterUI } from './write-ai-ui.js';
import { richWriter } from './write-ai-rich.js';
import { codeWriter } from './write-ai-code.js';
import { refusal as writerRefusal, CLIENT as WRITER } from './write-ai.js';
import { renderSettings, bindSettings, resetPatch } from './settings-view.js';
import tokensCss from './tokens.css';
import stylesCss from './styles.css';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
import { esc } from '../shared/escape.js';
import { events } from './events.js';
const base = (p) => p.split('/').pop();
const stem = (p) => base(p).replace(/(\.(slides|board|sheet))?\.(md|markdown|mdx|txt)$/i, '');

/* ---------- document types: every type has a visual view and a code view ---------- */
// the visual editors are loaded the first time a document of their type is opened, so startup parses only what pages need
const SURFACES = { slides: () => import('./slides.js').then((m) => m.mountSlides), board: () => Promise.all([import('./board.js'), import('./board-diagram.js')]).then(([b, d]) => d.mountBoardOrDiagram(b.mountBoard)), sheet: () => import('../sheets/ui/surface.js').then((m) => m.mountSheet) }; // Folio Sheets (src/sheets, docs/sheets)
const surfaceMods = {};
const loadSurface = (type) => (surfaceMods[type] ||= SURFACES[type]().then((mount) => { surfaceMods[type].mount = mount; return mount; }, (e) => { delete surfaceMods[type]; throw e; }));
const NEW_BOARD = (t) =>
  `# ${t}\n\nA board in board-md. The block says what is on the board: shapes (\`id: shape "Label"\`) and connectors (\`a -> b "label"\`). Where things are drawn lives in the board-view comment under it, which the canvas keeps for you.\n\n\`\`\`board\nstart: terminator "Start"\nidea: rect "Write the idea"\nok: diamond "Clear?"\ndone: terminator "Share"\nnote: note "Double-click to edit, drag from the dots to connect"\n\nstart -> idea\nidea -> ok\nok -> done "yes"\nok.bottom -> idea.bottom "no" =retry\n\`\`\`\n\n<!-- board-view\nstart @40,60\nidea @230,55\nok @430,45\ndone @620,60\nnote @220,190 200x80\nretry {route: orthogonal}\n-->\n`;
const NEW_SHEET = (t) =>
  `# ${t}\n\n## Sheet1\n\n| Item | Quantity | Price | Total |\n| --- | --- | --- | --- |\n| Notebooks | 4 | 3.5 | =B2*C2 |\n| Pens | 12 | 1.2 | =B3*C3 |\n| Folders | 6 | 2.1 | =B4*C4 |\n| Total |  |  | =SUM(D2:D4) |\n\n<!-- sheet: {"cols":{"C":{"format":"currency"},"D":{"format":"currency"}}} -->\n`;
const NEW_CONTENT = { md: (t) => `# ${t}\n\n`, slides: () => NEW_DECK, board: NEW_BOARD, sheet: NEW_SHEET };
const TYPE_INFO = { md: 1, slides: 1, board: 1, sheet: 1 }; // names and descriptions: app.type-<id> and app.typedesc-<id>
function docTypeAny(p) { const m = p?.match(/\.(slides|board|sheet)\.md$/i); return m ? m[1].toLowerCase() : 'md'; }
function docType(p) { const m = p?.match(/\.(slides|board|sheet)\.md$/i); const t = m ? m[1].toLowerCase() : 'md'; return SURFACES[t] ? t : 'md'; }
const typeIcon = (t) => ({ slides: icons.slides, board: icons.board, sheet: icons.sheet }[t] || icons.doc);
function viewsFor(type) {
  if (type === 'md') return [['edit', tr('ui.write'), icons.viewWrite, 'Mod+1'], ['split', tr('ui.split'), icons.viewSplit, 'Mod+2'], ['preview', tr('ui.read'), icons.viewRead, 'Mod+3']];
  if (type === 'slides') return [['visual', tr('app.type-slides'), typeIcon(type), 'Mod+1']]; // slides are edited visually only (#429): the file stays text, the editor never shows it
  return [['visual', tr(`app.type-${type}`), typeIcon(type), 'Mod+1'], ['split', tr('app.view-code-and-visual'), icons.viewSplit, 'Mod+2'], ['code', tr('app.view-code'), icons.source, 'Mod+3']];
}
function storedView(type) { const v = type === 'md' ? (S.settings.mode || 'edit') : localStorageGet('folio.view.' + type) || 'visual'; return viewsFor(type).some(([id]) => id === v) ? v : viewsFor(type)[0][0]; }
function renderViewSwitch(type) {
  const sw = $('#view-switch');
  if (sw.dataset.type === type) return;
  sw.dataset.type = type;
  sw.innerHTML = viewsFor(type).map(([id, label, icon, key]) => `<button type="button" role="radio" data-view="${id}" aria-checked="false" aria-label="${label}" data-tip="${label} (${keyLabel(key)})">${icon}</button>`).join('');
}
const surfaces = {};
function surfaceFor(type) {
  if (!SURFACES[type]) return null;
  if (!surfaces[type]) {
    const mount = surfaceMods[type]?.mount;
    if (!mount) return null; // not loaded yet: callers load it with loadSurface() and try again
    const host = document.createElement('div');
    host.className = `surface surface-${type}`; host.id = `surface-${type}`;
    $('#pane-surface').appendChild(host);
    surfaces[type] = mount(host, surfaceCtx(type));
    surfaces[type].host = host;
  }
  $$('#pane-surface > .surface').forEach((h) => (h.hidden = h !== surfaces[type].host));
  return surfaces[type];
}
function surfaceCtx(type) {
  return {
    icons, keyLabel, toast, prompt, confirm: confirmSheet, showMenu,
    runCommand: (id) => COMMANDS.find((x) => x.id === id)?.run(), // a palette command, for the ribbon's `cmd:` buttons
    openSettings: (which, o) => { openSettings(typeof which === 'string' ? which : undefined); if (o?.reveal) revealFeaturePart(o.reveal); },
    // every change a surface reports names the tab whose document it holds (the tab object, which a rename keeps; see
    // docKey): a change that lands after the tab changed (notes and labels wait for a pause) goes to its own tab, never
    // into the one now shown
    onChange: (text, tab) => (tab && tab !== activeTab() ? backgroundChange(tab, text) : onEditorChange(text, false, 'surface')),
    onStatus: (s) => { S.surfaceStatus = s; renderStatus(); },
    resolveImage: resolveImg,
    matting: folio.matting,
    plantuml: folio.plantuml,
    dataUrl: (src, note = S.active) => folio.dataUrl(src, note),
    readNote: (src, from) => readRelative(src, from),
    getPath: () => S.active,
    docKey: () => activeTab(),
    docText: () => activeTab()?.text, // the active tab's text, code-pane typing included
    copy: (t) => folio.copy(t),
    revealLine: (n) => { if (app.dataset.modeView === 'split') editor.scrollToLine(n); },
    exportPdf: (html, o = {}) => folio.exportPdf(S.active, html, { cssPage: true, ...o }),
    exportSlides: (html, o, p = S.active) => folio.exportSlides(p, html, o),
    exportVideo: (html, o, p = S.active) => folio.exportVideo(p, html, o),
    exportVideoCancel: () => folio.exportVideoCancel(),
    onVideoProgress: (fn) => folio.onExportVideoProgress(fn),
    saveAsset: (name, bytes) => folio.saveImage(S.active, name, bytes),
    saveAssetFor: (note, name, bytes, ws) => (ws && ws !== S.workspace ? Promise.reject(new Error(tr('capture.workspace-changed'))) : folio.saveImage(note, name, bytes)), // a folder switched meanwhile would put the file in another folder's note
    workspace: () => S.workspace,
    qa: folio.qa,
    saveBinary: (ext, bytes) => folio.exportBinary(S.active, ext, bytes),
    isDark: () => S.dark,
    refEnv,
    openRef,
    copyRef: (part, kind) => copyRef(S.active, part, kind),
    pickRef,
    templateGallery: slideTemplateGallery, ensureTemplate, saveTemplate,
    userName: () => folio.userName(),
    pickImage: () => folio.pickImage(S.active),
    pickImages: () => folio.pickImages(S.active),
    deckVersions: () => folio.historyList(S.active), deckVersion: (id) => folio.historyGet(S.active, id), // Review → Compare with a version (#443)
    pickMedia: (kind) => folio.pickMedia(S.active, kind),
    pickModel: () => folio.pickModel(S.active),
    capture: folio.capture, notePath: () => S.active,
    createDoc: createDocHere,
    openFile: (p) => openFile(p),
  };
}
const curType = () => app.dataset.doc || 'md';
const curSurface = () => (curType() !== 'md' ? surfaces[curType()] : null);
const dirOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

const S = {
  platform: 'darwin', settings: {}, dark: false, workspace: null, tree: [], files: [], treeSel: new Set(),
  tabs: [], active: null, expanded: new Set(JSON.parse(localStorageGet('folio.expanded') || '[]')),
  mcp: null, aiEdits: new Map(), cursor: { line: 1, col: 1, selection: '' }, saving: false,
};
function localStorageGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function localStorageSet(k, v) { try { localStorage.setItem(k, v); } catch { /* storage may be unavailable */ } }
const mod = () => (S.platform === 'darwin' ? '⌘' : 'Ctrl+');
const shift = () => (S.platform === 'darwin' ? '⇧' : 'Shift+');
const keyLabel = (k) => k.replace(/Mod\+/g, mod()).replace(/Shift\+/g, shift());

/* ============ boot ============ */
const app = $('#app');
let editor, rich, writerUI, richAdapter, codeAdapter;
const isRich = () => app.dataset.modeView === 'edit';

/* Home at start when no file is open: settings.homeAtStart (default on); scripted test runs only when a test sets it to true */
const startHome = () => { const v = S.settings.homeAtStart; if (S.workspace && (S.scripted ? v === true : v !== false)) home.open(); };
async function boot() {
  const init = await folio.init();
  { const before = locale(); setLocale(init.settings.language); if (locale() !== before) { location.reload(); return; } } // menus and tables are built at load: start again in the new language
  localizeCommands();
  S.platform = init.platform;
  S.scripted = !!init.scripted;
  S.settings = init.settings;
  datePrefs.style = init.settings.dateStyle || 'relative';
  datePrefs.weekStart = init.settings.weekStart || 'auto';
  datePrefs.lang = locale();
  S.mcp = init.mcp;
  S.version = init.version;
  S.defaults = init.defaults || {};
  folio.userName().then((n) => { S.userName = n || ''; }).catch(() => {});
  document.documentElement.dataset.platform = init.platform;
  if (init.platform === 'darwin') document.documentElement.classList.add('vibrant');
  applyTheme(init.dark, init.accent);
  paintStaticIcons();
  initRecordButton();
  initUpdates().catch(() => {});
  applyLayoutSettings();

  editor = createEditor($('#editor'), {
    onChange: (text, isRemote) => onEditorChange(text, isRemote),
    onCursor: (c) => { S.cursor = c; renderStatus(); },
    onScroll: () => syncFromEditor(),
    onPasteImage: pasteImage,
    onSave: () => saveActive(),
    resolveImage: (src) => resolveImg(src),
  });
  editor.setSpellcheck(S.settings.spellcheck);

  rich = createRich($('#pane-rich'), {
    onWriteAi: (a) => writerUI?.open(a),
    keyLabel,
    onCopyCode: (text) => {
      folio.copy(text);
      toast(tr('app.copied'));
    },
    onTurnIntoPage: (md, apply) => turnIntoPage(md, apply),
    onTurnIntoPages: (mds, apply) => turnIntoPages(mds, apply),
    onPeek: (name) => peekPage(name),
    onFetchBookmark: (url) =>
      folio.fetchBookmark(url).catch((e) => {
        toast(tr('app.bookmark-failed', { message: e.message }), { kind: 'error' });
        return null;
      }),
    appearanceDefaults: () => pageDefaults(),
    onUnlock: () => setPageLock(S.active, false),
    reviewDock: $('#dock-review'),
    onReviewCount: (n) => {
      const b = $('#dock-badge');
      b.textContent = String(n);
      b.hidden = !n;
    },
    // the page editor reports a change after a short pause: it names the tab whose page it holds (richTab), so a change
    // that lands after the tab changed goes to that page, never into the document now shown
    onChange: (md) => (richTab && richTab !== activeTab() ? backgroundChange(richTab, md) : onEditorChange(md, false, 'rich')),
    resolveImage: resolveImg,
    onRemoteBlocked: (n) => {
      remoteBlockedCount = n;
      renderRemoteNotice();
    },
    onPickImage: async () => {
      const t = activeTab();
      if (!t) return null;
      try {
        return await folio.pickImage(t.path);
      } catch (e) {
        toast(e.message, { kind: 'error' });
        return null;
      }
    },
    readNote: (src) => readRelative(src),
    isDark: () => S.dark,
    onWikiLink: async (name) => {
      if (DAY.test(parseRef(name).target) && !resolveWiki(name)) return openDailyNote(parseRef(name).target);
      const f = resolveWiki(name);
      if (f) return openRef(f, parseRef(name).part);
      if (await confirmSheet({ title: tr('app.create-name', { name }), body: tr('app.this-note-does-not-exist-yet'), action: tr('app.create-note') })) {
        const p = await folio.create(name + '.md', `# ${name}\n\n`);
        await refreshTree();
        openFile(p);
      }
    },
    resolveValue: (raw) => resolveRef(raw, refEnv()).then((r) => r.value),
    smartTypography: () => S.settings.smartTypography !== false,
    pickRef: (o) => pickRef(o),
    breadcrumb: () => breadcrumbHtml(S.active),
    pickMedia: (kind) =>
      folio.pickMedia(S.active, kind).catch((e) => {
        toast(e.message, { kind: 'error' });
        return null;
      }),
    askUrl: (title) =>
      prompt({ title, label: tr('app.address'), placeholder: tr('app.https'), action: tr('app.insert') }).then((u) => {
        u = (u || '').trim();
        if (!u) return null;
        return /^[a-z][\w+.-]*:/i.test(u) ? u : 'https://' + u;
      }),
    openMedia: (src) => openMedia(src),
    downloadMedia: (src) => downloadMedia(src),
    createDoc: createDocHere,
    onCommand: (id) => {
      if (id.startsWith('cmd:')) return COMMANDS.find((x) => x.id === id.slice(4))?.run();
      if (id === 'template') return insertTemplateCmd();
      if (id === 'daily-note') return openDailyNote(todayKey());
      if (id === 'template-button') return insertTemplateButton();
      if (id === 'help') return openHelp();
      if (id === 'link-health') return openLinkHealth();
      if (id === 'focus') toggleFocus();
      else if (id === 'outline') toggleOutline();
      else if (id === 'spellcheck') {
        const v = !S.settings.spellcheck;
        saveSetting({ spellcheck: v });
        editor.setSpellcheck(v);
        rich.editor.view.dom.setAttribute('spellcheck', String(v));
      }
    },
    isOn: (id) =>
      id === 'focus'
        ? app.classList.contains('focus')
        : id === 'outline'
          ? app.dataset.outline === 'open'
          : id === 'spellcheck'
            ? !!S.settings.spellcheck
            : false,
    onTag: (t) => showTag(t),
    onTemplate: (b, pos) => runTemplateButton(b, pos),
    author: () => S.settings.authorName || S.userName || '',
    onStats: (st) => {
      S.richStats = st;
      if (isRich()) renderStatus();
    },
    mentions: mentionCtx,
    onPropType: (k, t) =>
      folio
        .setPropType(k, t)
        .then(setTypeOverrides)
        .catch(() => {}),
    onStatus: (el, cur, apply) =>
      showMenu(
        el,
        statusOptions(activeTab()?.text).map((v) => ({ label: (v.toLowerCase() === cur.toLowerCase() ? '✓ ' : '') + v, run: () => apply(v) })),
      ),
    linkKind: (target) => linkKind(target, S.files, S.active || ''),
    onDate: (el, when, apply, openNote) => openDatePicker(el, when, { onPick: apply, onOpenNote: openNote }),
    dateStyle: () => datePrefs.style,
    preview: previewHtml,
    saveImage: async (src) => {
      const t = activeTab();
      if (!t) return null;
      const data = /^data:/i.test(src) ? src : await folio.dataUrl(src, t.path);
      const m = /^data:image\/([\w+.-]+);base64,(.*)$/is.exec(data || '');
      if (!m) return null; // any case: DATA:IMAGE/PNG is the same picture
      const bin = atob(m[2]);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return folio.saveImage(t.path, `pasted.${m[1].toLowerCase().replace('jpeg', 'jpg').replace(/\+.*/, '')}`, bytes);
    },
    onError: (e) => toast(tr('app.paste-failed-message', { message: e.message }), { kind: 'error' }),
    onBlockDeleted: (undo, n = 1) => {
      const path = S.active;
      toast(tr('app.blocks-deleted', { n }), {
        action: [
          tr('app.undo'),
          () => {
            if (S.active === path && isRich()) undo();
          },
        ],
      });
    }, // only for the page and view it came from
    onCopyBlockLink: (id) => {
      if (!S.active) return;
      const t = `[[${refName(S.active)}#^${id}]]`;
      folio.copy(t);
      toast(tr('app.copied-t-paste-it-anywhere-to-link-to', { t }));
    },
    onLink: (prev) =>
      prompt({
        title: tr(prev ? 'app.edit-link' : 'app.add-link'),
        label: tr('app.address'),
        value: prev || 'https://',
        hint: tr('app.leave-empty-to-remove-the-link'),
        action: tr('app.apply'),
        allowEmpty: true,
        validate: false,
      }),
  });
  writerUI = createWriterUI({
    folio, tr, locale,
    adapter: () => { const t = activeTab(); if (!t || curType() !== 'md' || app.dataset.modeView === 'preview') return null; return isRich() ? (richAdapter ||= richWriter(rich.editor)) : (codeAdapter ||= codeWriter(editor.view)); },
    context: () => ({ path: S.active, title: stem(S.active || ''), workspace: S.workspace, uiLang: locale() }),
    refusal: async (action) => { const st = await folio.chat.state().catch(() => null); return writerRefusal({ action, allowWrite: !!st?.allowWrite, locked: isLocked(S.active), ready: chatReady(st) }); },
    toast, openSetup: () => openSettings('chat'), menu: (items, at) => showMenu(null, items, at || { x: Math.round(innerWidth / 2 - 100), y: 140 }),
    ask: (o) => prompt({ ...o, validate: false }),
    applied: async () => { const t = activeTab(); if (!t) return; t.aiNext = true; flushSurface({ keepEditing: true }); await saveTab(t); },
  });
  $('#pane-rich').addEventListener('paste', async (e) => {
    const file = [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith('image/'));
    if (!file) return; e.preventDefault(); e.stopPropagation();
    const t = activeTab(); if (!t) return;
    try { const rel = await folio.saveImage(t.path, file.name || 'pasted.png', new Uint8Array(await file.arrayBuffer())); rich.editor.chain().focus().setImage({ src: encodeURI(rel), alt: 'image' }).run(); }
    catch (er) { toast(tr('app.could-not-save-the-image-message', { message: er.message }), { kind: 'error' }); }
  }, true);
  /* files dropped from the system onto a page (Notion): copied into the page's .asset folder; pictures are shown, other files
     become a link that reads as a file card. Dropped on the page, they land where they were let go. */
  const fileDrag = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  $('#pane-rich').addEventListener('dragover', (e) => { if (!fileDrag(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; $('#pane-rich').classList.add('is-file-drop'); }, true);
  $('#pane-rich').addEventListener('dragleave', (e) => { if (!e.relatedTarget || !$('#pane-rich').contains(e.relatedTarget)) $('#pane-rich').classList.remove('is-file-drop'); }, true);
  $('#pane-rich').addEventListener('drop', async (e) => {
    $('#pane-rich').classList.remove('is-file-drop');
    const files = [...(e.dataTransfer?.files || [])]; if (!files.length) return;
    e.preventDefault(); e.stopPropagation();
    const t = activeTab(); if (!t || !isRich()) return;
    if (isLocked(t.path)) return toast(tr('app.this-page-is-locked'));
    const at = rich.editor.view.posAtCoords({ left: e.clientX, top: e.clientY }); const docAtDrop = rich.editor.state.doc;
    const lines = [], failed = [];
    for (const f of files) {
      try {
        const rel = await folio.saveImage(t.path, f.name || 'file', new Uint8Array(await f.arrayBuffer()));
        const name = (f.name || 'file').replace(/[\[\]]/g, '');
        const kind = f.type.startsWith('image/') ? 'image' : mediaKind(rel); // pictures, video and audio (real players) and PDFs use image syntax; other files are a link card
        lines.push(['image', 'video', 'audio', 'pdf'].includes(kind) ? `![${name.replace(/\.\w+$/, '')}](${encodeURI(rel)})` : `[${name}](${encodeURI(rel)})`);
      } catch (er) { failed.push(er.message); }
    }
    if (failed.length) toast(tr('app.could-not-save-the-image-message', { message: failed[0] }), { kind: 'error' });
    if (!lines.length || S.active !== t.path || !isRich()) return;
    { // a new empty line under the block where they were let go (or at the page's end if the page changed meanwhile), so the files never split a sentence
      const ed = rich.editor; let after = ed.state.doc.content.size;
      if (at && ed.state.doc === docAtDrop) { const $p = ed.state.doc.resolve(at.pos); after = $p.depth ? $p.after($p.depth) : at.pos; }
      ed.view.dispatch(ed.state.tr.insert(after, ed.state.schema.nodes.paragraph.create())); ed.commands.setTextSelection(after + 1);
    }
    rich.insertMarkdown(lines.join('\n\n'));
  }, true);
  $('.rich-scroll').addEventListener('scroll', () => { if (isRich()) markOutlineCurrent(); }, { passive: true });
  /* quiet chrome while writing (Notion, iA Writer): typing fades the side panels (never the ribbon); the pointer brings them back */
  let lastXY = null;
  $('#pane-rich').addEventListener('keydown', (e) => { if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key.length === 1 || e.key === 'Enter' || e.key === 'Backspace') && e.target.closest?.('.rich-prose')) app.classList.add('is-typing'); });
  document.addEventListener(
    'mousemove',
    (e) => {
      if (!app.classList.contains('is-typing')) return;
      const d = lastXY ? Math.abs(e.clientX - lastXY[0]) + Math.abs(e.clientY - lastXY[1]) : 0;
      lastXY = [e.clientX, e.clientY];
      if (d > 6) {
        app.classList.remove('is-typing');
        lastXY = null;
      }
    },
    { passive: true },
  );

  initHistory();
  bindChrome();
  bindIpc();
  renderAiStatus();

  if (init.settings.workspace) await loadWorkspace(init.settings.workspace, { restore: true });
  else showWelcome();
}

function applyTheme(dark, _accent) {
  S.dark = dark;
  document.documentElement.dataset.mode = dark ? 'dark' : 'light';
  const root = document.documentElement.style;
  // grayscale palette by design: the OS accent colour (`_accent`) is not used
  root.removeProperty('--color-accent'); root.removeProperty('--color-accent-ink');
  if (S.tabs.length) renderPreview();
}

function paintStaticIcons() {
  $('#btn-new').innerHTML = icons.compose; $('#btn-home').innerHTML = icons.home;
  $('#view-switch [data-view="edit"]').innerHTML = icons.viewWrite;
  $('#view-switch [data-view="split"]').innerHTML = icons.viewSplit;
  $('#view-switch [data-view="preview"]').innerHTML = icons.viewRead;
  $('#btn-sidebar').innerHTML = icons.sidebar;
  $('#btn-back').innerHTML = icons.back; $('#btn-forward').innerHTML = icons.forward;
  $('#btn-undo').innerHTML = icons.undo; $('#btn-redo').innerHTML = icons.redo;
  $('#btn-outline').innerHTML = icons.outline;
  $('#btn-more').innerHTML = icons.more;
  $('#btn-tabs').innerHTML = icons.chevronDown; $('#dock-close').innerHTML = icons.close;
  $('#btn-settings').innerHTML = icons.gear;
  $('.workspace-chev').innerHTML = icons.chevronDown;
  $$('.search-glyph').forEach((e) => (e.innerHTML = icons.search));
  $('.ai-status-icon').innerHTML = icons.spark;
  $('.ai-banner-mark').innerHTML = icons.spark;
  $('#ai-banner-close').innerHTML = icons.close;
  $('#search-kbd').textContent = keyLabel('Mod+Shift+F');
  translateStatic();
}
/* the HTML's own words, in the language chosen; ⌘ and ⇧ become what this keyboard calls them */
function translateStatic() {
  const keys = (s) => s.replace(/⌘/g, mod()).replace(/⇧/g, shift());
  applyStatic(document, keys);
  $$('[data-tip]:not([data-i18n-attr])').forEach((el) => (el.dataset.tip = keys(el.dataset.tip)));
  $('#btn-back').dataset.tip = `${tr('ui.back')} (${S.platform === 'darwin' ? '⌘⌥←' : 'Alt+←'})`; $('#btn-forward').dataset.tip = `${tr('ui.forward')} (${S.platform === 'darwin' ? '⌘⌥→' : 'Alt+→'})`;
}

function applyLayoutSettings() {
  const s = S.settings;
  app.dataset.sidebar = s.sidebar === false ? 'closed' : 'open';
  app.dataset.outline = s.showOutline === false ? 'closed' : 'open';
  setView(s.mode || 'split', { persist: false });
  document.documentElement.style.setProperty('--editor-size', `${s.fontSize || 16}px`);
  document.documentElement.style.setProperty('--measure', `${s.lineWidth || 72}ch`);
  if (s.motion === 'reduce') document.documentElement.dataset.motion = 'reduce'; else delete document.documentElement.dataset.motion; // Settings → Appearance → Reduce motion
  const sw = Number(localStorageGet('folio.sidebarW')); if (sw) document.documentElement.style.setProperty('--sidebar-w', `${sw}px`);
  $('#btn-outline').setAttribute('aria-pressed', String(app.dataset.outline === 'open'));
  layoutPanes();
}
// Remote images: the page's CSP blocks them, so a note you did not write cannot make your machine call out just by being opened.
// On request (per note for this session, or always from Settings) the main process fetches them with its network guard and hands back a data: URL.
let remoteGen = 0; // bumped when the folder changes, so a download still in flight cannot fill the new folder's cache
const remoteOK = new Set(), remoteCache = new Map(), remoteJobs = new Map(), remoteFailed = new Set(); // grants, fetched images, downloads in flight and failures belong to the open folder
const isRemote = (s) => /^https?:\/\//i.test(s || '');
const remoteAllowed = (t) => !!t && (S.settings.remoteImages === true || remoteOK.has(t.path));
let remoteBytes = 0; const REMOTE_CACHE_MAX = 64 * 1024 * 1024; // fetched images kept for redraws, oldest dropped past this
function resetRemote() { remoteOK.clear(); remoteCache.clear(); remoteJobs.clear(); remoteFailed.clear(); remoteBytes = 0; remoteGen++; }
// forget a cached picture only if it is still the one that failed (a newer download may already have replaced it)
function dropRemote(src, u) { if (remoteCache.get(src) === u) { remoteCache.delete(src); remoteBytes -= u.length; } }
function cacheRemote(src, u) {
  if (!u || u.length > REMOTE_CACHE_MAX) return;
  remoteCache.set(src, u); remoteBytes += u.length;
  for (const [k, v] of remoteCache) { if (remoteBytes <= REMOTE_CACHE_MAX) break; remoteCache.delete(k); remoteBytes -= v.length; }
}
// one download per address at a time; a failure is not retried until the folder changes or the person asks again
function remoteImage(src, t = activeTab()) {
  if (!remoteAllowed(t)) return Promise.resolve(null);
  if (remoteCache.has(src)) { const u = remoteCache.get(src); remoteCache.delete(src); remoteCache.set(src, u); return Promise.resolve(u); } // most recently used last
  if (remoteFailed.has(src)) return Promise.resolve(null);
  if (!remoteJobs.has(src)) {
    const g = remoteGen;
    remoteJobs.set(src, folio.dataUrl(src, t.path).then((u) => { if (g === remoteGen) cacheRemote(src, u); return u; }, () => { if (g === remoteGen) remoteFailed.add(src); return null; }).finally(() => { if (g === remoteGen) remoteJobs.delete(src); }));
  }
  return remoteJobs.get(src);
}
// Exports follow the Read view's rule (#380): a web picture allowed for this note is embedded as data, any other web picture or
// media becomes a plain link, so no export, and no exported HTML file wherever it is opened, calls out on its own.
// what an exported picture source points at: embedded data, a web address, a place outside this computer (a network share,
// written as //host/…, \\\\host\\… or file://host/…, or any other scheme), or a local file. Tabs and line breaks are dropped first, as browsers do.
function exportSrcKind(src) {
  const s = String(src || '').replace(/[\t\n\r]/g, '').trim();
  if (/^data:/i.test(s)) return ['data', s];
  if (/^blob:/i.test(s)) return ['blob', s]; // lives only in this window: copied into the export as data
  if (/^https?:/i.test(s)) return ['web', s];
  if (/^(\/\/|\\\\)/.test(s)) return ['outside', s];
  if (/^file:/i.test(s)) { let h = ''; try { h = new URL(s).hostname; } catch { return ['outside', s]; } return [!h || h.toLowerCase() === 'localhost' ? 'local' : 'outside', s]; }
  if (/^[a-z]:[\\/](?![\\/])/i.test(s)) return ['local', s]; // C:/… or C:\… is a drive, not a scheme
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return ['outside', s];
  return ['local', s];
}
// one pass over a style value: each url(…) whose address is not embedded, local or a #fragment becomes none (no regex backtracking on broken CSS)
function cssLocalUrls(st) {
  const low = st.replace(/[A-Z]+/g, (c) => c.toLowerCase()); let out = '', i = 0; // ASCII only: offsets stay those of st
  for (;;) {
    const at = low.indexOf('url', i); if (at < 0) return out + st.slice(i);
    let j = at + 3; while (j < st.length && /\s/.test(st[j])) j++;
    if (st[j] !== '(') { out += st.slice(i, j); i = j; continue; }
    let k = j + 1; while (k < st.length && /\s/.test(st[k])) k++;
    const q = st[k] === '"' || st[k] === "'" ? st[k] : ''; // a quoted address may itself hold ")" (an SVG with url(#g) inside data:)
    const close = q ? st.indexOf(q, k + 1) : -1;
    const end = q ? (close < 0 ? -1 : st.indexOf(')', close + 1)) : st.indexOf(')', j);
    if (end < 0) return out + st.slice(i, at) + 'none'; // unclosed: dropped
    const addr = q ? st.slice(k + 1, close) : st.slice(j + 1, end).trim();
    const [kind] = exportSrcKind(addr);
    out += st.slice(i, at) + (addr.startsWith('#') || kind === 'data' || kind === 'local' ? st.slice(at, end + 1) : 'none'); i = end + 1;
  }
}
async function exportMedia(html, t) {
  const tpl = document.createElement('template'); tpl.innerHTML = html;
  let left = 0;
  const link = (src, label) => { const a = document.createElement('a'); a.href = src; a.className = 'remote-omitted'; a.textContent = label ? `${label} (${src})` : src; return a; };
  for (const img of tpl.content.querySelectorAll('img[srcset]:not([src])')) { const first = img.getAttribute('srcset').trim().split(/\s+/)[0]; if (first) img.setAttribute('src', first.replace(/,$/, '')); } // a picture given only as a candidate list keeps its first candidate, checked below
  for (const el of tpl.content.querySelectorAll('[srcset]')) el.removeAttribute('srcset'); // a candidate list cannot be checked address by address
  for (const el of tpl.content.querySelectorAll('[style]')) { const st = el.getAttribute('style'); if (/url\s*\(/i.test(st)) el.setAttribute('style', cssLocalUrls(st)); } // a background in the page's own HTML: a web or outside address becomes none
  const jobs = [...tpl.content.querySelectorAll('img')].map(async (img) => {
    if (/^data:/i.test(img.getAttribute('src') || '')) { img.removeAttribute('data-remote-src'); return; } // already embedded by the Read view
    const [kind, src] = exportSrcKind(img.getAttribute('src') || img.dataset.remoteSrc || '');
    if (kind === 'local' || kind === 'data') return;
    if (kind === 'blob') {
      const u = await fetch(src)
        .then((r) => r.blob())
        .then(
          (b) =>
            new Promise((res) => {
              const fr = new FileReader();
              fr.onload = () => res(fr.result);
              fr.onerror = () => res(null);
              fr.readAsDataURL(b);
            }),
        )
        .catch(() => null);
      if (u) img.setAttribute('src', u);
      else {
        left++;
        img.removeAttribute('src');
      }
      return;
    }
    const u = kind === 'web' && remoteAllowed(t) ? await remoteImage(src, t) : null; // the same guarded fetch and cache as the Read view
    if (u) { img.setAttribute('src', u); img.removeAttribute('data-remote-src'); img.classList.remove('remote-blocked'); }
    else { left++; img.replaceWith(link(src, img.getAttribute('alt'))); }
  });
  for (const m of tpl.content.querySelectorAll('video, audio')) {
    const srcs = [m, ...m.querySelectorAll('source, track')].flatMap((e) => [e.getAttribute('src'), e.getAttribute('data-src')]).filter(Boolean).map(exportSrcKind);
    const away = srcs.find(([k]) => k === 'web' || k === 'outside' || k === 'blob');
    if (away) { left++; m.replaceWith(link(away[1], '')); continue; }
    const [pk] = exportSrcKind(m.getAttribute('poster'));
    if (m.hasAttribute('poster') && (pk === 'web' || pk === 'outside' || pk === 'blob')) { left++; m.removeAttribute('poster'); }
  }
  await Promise.all(jobs);
  return { html: tpl.innerHTML, left };
}
// g is the folder generation taken when the export started: the grant goes only to that note, in that folder, while its tab is open
function exportedToast(t, out, left, g, text, word = false) {
  const live = () => g === remoteGen && S.tabs.includes(t) && t.text === text; // same folder, tab still open, note not replaced or changed since
  toast(left ? tr(word ? 'app.exported-remote-left-out-word' : 'app.exported-remote-left-out', { out: base(out), n: left }) : tr('app.exported-to-out', { out: base(out) }),
    left && live() ? { action: [tr('app.load-remote-images'), () => { if (live()) allowRemote(t.path); }] } : {}); // allowing them now lets the next export embed them
}
// a file: address written in a note is shown only when it points inside the open folder, and main checks the real path again
function fileUrlRel(src) {
  if (!S.workspace) return null;
  let abs; try { abs = decodeURIComponent(new URL(src).pathname); } catch { return null; }
  if (/^\/[a-z]:\//i.test(abs)) abs = abs.slice(1);
  const win = /^[a-z]:/i.test(abs), ws = S.workspace.replace(/\\/g, '/').replace(/\/+$/, '');
  const a = win ? abs.toLowerCase() : abs, w = win ? ws.toLowerCase() : ws;
  return a.startsWith(w + '/') ? abs.slice(ws.length + 1) : null;
}
/** a picture or media src as a workspace path: decoded once, relative to the open note (throws on a malformed escape) */
function mediaRel(src) { const d = dirOf(S.active || ''), r = decodeURIComponent(src).replace(/^\.\//, ''); return normalize(d ? `${d}/${r}` : r); }
function resolveImg(src) {
  if (/^(data:|blob:)/i.test(src || '')) return Promise.resolve(src); // already the picture itself (presenter and embedded slides hand data-src straight here)
  if (isRemote(src)) return remoteImage(src);
  if (/^file:/i.test(src)) { const rel = fileUrlRel(src); return rel ? folio.absUrl(rel).catch(() => null) : Promise.resolve(null); }
  const t = activeTab(); if (!t) return Promise.resolve(null);
  let rel; try { rel = mediaRel(src); } catch { return Promise.resolve(null); } // a malformed %-escape is a missing image, not an exception
  return folio.absUrl(rel).catch(() => null);
}
// the person allowed this note's web images (or all of them): forget earlier failures and redraw every view that shows images
function allowRemote(path) { if (path) remoteOK.add(path); remoteFailed.clear(); renderPreview(); if (curType() === 'md' && isRich()) rich?.refreshImages?.(); renderRemoteNotice(); } // the hidden editor may still hold another note: it reloads its pictures when it is shown
// edit view: the same notice as the preview, above the editor, while the open note has blocked web images
let remoteBlockedCount = 0; // web images the visual editor holds back in the open note
function renderRemoteNotice() {
  const t = activeTab(); let bar = $('#remote-edit-bar');
  const show = t && !remoteAllowed(t) && remoteBlockedCount > 0 && curType() === 'md';
  if (!show) { bar?.remove(); return; }
  if (!bar) {
    bar = document.createElement('div'); bar.id = 'remote-edit-bar'; bar.className = 'remote-bar remote-bar-edit'; bar.setAttribute('role', 'status');
    bar.innerHTML = '<span></span><button type="button" class="btn"></button>';
    bar.querySelector('button').onclick = () => allowRemote(activeTab()?.path);
  }
  // above the editor column: with the review pane open the scroller sits in a row (.rich-main), and the notice must not become a side column
  const scroll = $('#pane-rich .rich-scroll'); if (!scroll) return;
  const anchor = scroll.closest('.rich-main') || scroll;
  if (bar.nextElementSibling !== anchor) anchor.parentElement.insertBefore(bar, anchor);
  renderPageHead(); // keeps the header above the notice
  bar.querySelector('span').textContent = tr('app.remote-images-blocked', { n: remoteBlockedCount });
  bar.querySelector('button').textContent = tr('app.load-remote-images');
}
async function saveSetting(patch) { S.settings = await folio.setSettings(patch); }

/* ============ panes ============ */
let splitRatio = Number(localStorageGet('folio.split')) || 0.5;
function layoutPanes() {
  const ws = $('#workspace');
  const narrow = window.innerWidth < 1000;
  app.classList.toggle('narrow', narrow);
  app.classList.toggle('dock-ov', narrow && dockOvOpen()); $('#btn-outline').setAttribute('aria-pressed', String(narrow ? dockOvOpen() : app.dataset.outline === 'open')); // #507: below 1000 px the side panel floats over the page, and is remembered per document type
  rich?.review?.()?.setNarrow?.(narrow); // #540: keep the Review pane in step with the shell
  const review = app.dataset.dock === 'review';
  const outline = app.dataset.outline === 'open' && !narrow && !app.classList.contains('focus') ? (review ? 'var(--dock-w-review)' : 'var(--outline-w)') : '0';
  const v = app.dataset.modeView;
  if (curType() !== 'md') { ws.style.setProperty('--cols', v === 'split' ? `minmax(0, ${splitRatio}fr) 1px minmax(0, ${1 - splitRatio}fr)` : 'minmax(0, 1fr)'); return; }
  ws.style.setProperty('--cols', v === 'split' ? `minmax(0, ${splitRatio}fr) 1px minmax(0, ${1 - splitRatio}fr) ${outline}` : `minmax(0, 1fr) ${outline}`);
}
window.addEventListener('resize', layoutPanes);
const dockOvOpen = () => localStorageGet('folio.dock-ov.' + curType()) === '1';
function setDockOv(open, { focus = false, keepFocus = false } = {}) {
  localStorageSet('folio.dock-ov.' + curType(), open ? '1' : '0');
  if (open && app.dataset.dock === 'review') { const rv = rich?.review?.(); if (rv && !rv.open) rv.show(true); } // #540: the pane may have been parked while the window was narrow
  layoutPanes(); rich?.sync?.();
  if (open && focus) $(`#dock-tab-${app.dataset.dock || 'outline'}`)?.focus(); else if (!open && !keepFocus) $('#btn-outline').focus();
}
$('#dock-close').addEventListener('click', () => setDockOv(false));
$('#outline').addEventListener('keydown', (e) => { if (e.key === 'Escape' && app.classList.contains('dock-ov')) { e.preventDefault(); e.stopPropagation(); setDockOv(false); } });
// #540: Esc also closes the floating panel from the editor, unless something on top (a dialog, a palette, a menu) wants the key
let slashWasOpen = false; document.addEventListener('keydown', (e) => { slashWasOpen = !!document.querySelector('#slash-list'); }, true); // the editor closes its list before this handler runs
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.isComposing || slashWasOpen || !app.classList.contains('dock-ov')) return; // the editor marks its own Esc as handled, so defaultPrevented is no signal here
  if (document.querySelector('dialog[open], #palette:not([hidden]), #menu:popover-open, #slash-list')) return;
  if (!e.target.closest?.('.ProseMirror, #pane-editor')) return;
  e.preventDefault(); e.stopPropagation(); setDockOv(false, { keepFocus: true }); // typing goes on in the editor
});
/* the right dock: Outline and Review share one column (Google Docs side panel), never two */
function setDock(tab, { focus = false } = {}) {
  app.dataset.dock = tab;
  for (const b of $$('#outline .dock-tabs [role=tab]')) b.setAttribute('aria-selected', String(b.dataset.dock === tab));
  $('#dock-outline').hidden = tab !== 'outline'; $('#dock-review').hidden = tab !== 'review'; $('#dock-info').hidden = tab !== 'info';
  if (tab === 'info') { if (app.dataset.outline !== 'open') { app.dataset.outline = 'open'; $('#btn-outline').setAttribute('aria-pressed', 'true'); } renderInfo(true); }
  if (tab === 'review' && app.dataset.outline !== 'open') { app.dataset.outline = 'open'; $('#btn-outline').setAttribute('aria-pressed', 'true'); }
  if (app.classList.contains('narrow')) localStorageSet('folio.dock-ov.' + curType(), '1');
  layoutPanes(); rich?.sync?.();
  if (focus) $(`#dock-tab-${tab}`).focus();
}
$('#dock-review').addEventListener('review-toggle', (e) => {
  if (e.auto && app.dataset.dock === 'info') return; // an automatic show must not pull someone out of Info
  if (e.auto && app.classList.contains('narrow')) return; // an automatic show must not float over the page text
  if (e.detail !== (app.dataset.dock === 'review') || (e.detail && app.classList.contains('narrow') && !app.classList.contains('dock-ov'))) setDock(e.detail ? 'review' : 'outline');
});
$('#outline .dock-tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-dock]'); if (!b) return; const tab = b.dataset.dock;
  if (tab === 'review') { rich.review().show(true); if (app.dataset.dock !== 'review') setDock('review'); }
  else { rich.review().show(false); if (app.dataset.dock !== tab) setDock(tab); }
});
const DOCK_TABS = ['outline', 'review', 'info'];
$('#outline .dock-tabs').addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault();
  const i = DOCK_TABS.indexOf(app.dataset.dock); $(`#dock-tab-${DOCK_TABS[(i + (e.key === 'ArrowRight' ? 1 : DOCK_TABS.length - 1)) % DOCK_TABS.length]}`).click();
  $(`#dock-tab-${app.dataset.dock}`).focus();
});
/* Info: what the page holds and when the file changed (the file facts come from the main process, kept per page) */
const infoFile = {};
async function renderInfo(refetch) {
  if (app.dataset.dock !== 'info') return;
  const t = activeTab(), el = $('#dock-info');
  if (!t) { el.innerHTML = `<p class="info-empty">${esc(tr('info.empty'))}</p>`; return; }
  if (refetch || !(t.path in infoFile)) infoFile[t.path] = await folio.info(t.path).catch(() => null);
  if (activeTab()?.path !== t.path || app.dataset.dock !== 'info') return;
  const bl = curType() === 'md' ? await folio.backlinks(t.path).then((l) => l.length, () => 0) : 0;
  if (activeTab()?.path !== t.path || app.dataset.dock !== 'info') return;
  const rows = infoRows(curType() === 'md' ? docInfo(t.text) : { words: 0, chars: 0, minutes: 1, tasks: { done: 0, open: 0 }, bytes: new TextEncoder().encode(t.text).length }, t.path, infoFile[t.path]);
  if (bl) rows.splice(rows.findIndex(([k]) => k === tr('info.path')), 0, [tr('info.backlinks'), String(bl)]);
  const shown = curType() === 'md' ? rows : rows.filter(([k]) => [tr('info.path'), tr('info.size'), tr('info.changed'), tr('info.created')].includes(k));
  el.innerHTML = `<h2 class="side-head">${esc(tr('info.title'))}</h2><dl class="info-list">${shown.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
}
const infoSoon = debounce(() => renderInfo(false), 200);

function setView(v, { persist = true } = {}) {
  const type = curType();
  if (!viewsFor(type).some(([id]) => id === v)) { v = { edit: viewsFor(type)[0][0], visual: 'edit', code: 'split', preview: 'code' }[v] || viewsFor(type)[0][0]; if (!viewsFor(type).some(([id]) => id === v)) v = viewsFor(type)[0][0]; }
  const prev = app.dataset.modeView;
  app.dataset.modeView = v;
  editor?.setLive(false);
  const t = activeTab();
  if (type !== 'md') {
    const s = surfaceFor(type);
    if (!s) { loadSurface(type).then(() => { if (curType() === type) setView(v, { persist }); }, (e) => toast(e.message, { kind: 'error' })); return; }
    if (t && s) {
      if (prev !== 'code' && v !== prev) flushSurface(); // what the surface still holds reaches the tab before the code view takes its text
      if (v !== 'code' && prev === 'code') s.setText(t.text); if (v !== 'visual') editor.applyRemote(t.text); s.setMode?.(v);
    }
    $$('#view-switch button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.view === v)));
    layoutPanes();
    if (persist) localStorageSet('folio.view.' + type, v);
    return;
  }
  if (t && rich && editor) {
    if (v !== 'edit' && prev === 'edit') { rich.flush?.(); editor.applyRemote(t.text); } // the page's pending change reaches the tab before the other views take its text
    if (v === 'edit' && prev !== 'edit') richShow().setMarkdown(t.text);
  }
  $$('#view-switch button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.view === v)));
  layoutPanes();
  if (v !== 'edit') renderPreview();
  if (persist) saveSetting({ mode: v });
}

/* ============ workspace ============ */
/** N5 (Notion, browsers): the tabs closed in this folder, newest first, for Reopen closed tab */
const closedTabs = [];
async function loadWorkspace(dir, { restore = false } = {}) {
  if (dir !== S.workspace) resetRemote(); // grants and fetched web images never follow you into another folder, however the folder changed
  S.workspace = dir;
  folio.propTypes().then(setTypeOverrides).catch(() => setTypeOverrides({}));
  actions.clear(); nav.list = []; nav.i = -1; // file actions and history belong to one folder
  closedTabs.length = 0; // a closed tab is a path in this folder: never reopen another folder's file with the same name
  $('#workspace-name').textContent = dir.split(/[\\/]/).filter(Boolean).pop();
  chatP?.then(({ view }) => view.reset());
  applyAppMode();
  $('#tree').innerHTML = Array.from({ length: 7 }, (_, i) => `<div class="skeleton-row" style="--w:${[62, 48, 70, 40, 56, 66, 44][i]}%;--d:${i % 3 === 2 ? 1 : 0}"></div>`).join('');
  await refreshTree();
  if (restore && S.settings.openTabs?.length) {
    for (const p of S.settings.openTabs) await openFile(p, { background: true }).catch(() => {});
    const last = S.settings.lastFile && S.tabs.find((t) => t.path === S.settings.lastFile) ? S.settings.lastFile : S.tabs[0]?.path;
    if (last) activate(last); else { showNoNote(); startHome(); }
  } else if (!S.tabs.length) { showNoNote(); startHome(); }
}
/* page icons in the sidebar: front matter `icon:` read in the background after the tree, kept up to date when a page is saved */
const pageIcons = new Map(); let iconGen = 0;
async function loadPageIcons() {
  const g = ++iconGen; const pages = S.files.filter((f) => docType(f) === 'md');
  const found = await folio.pageIcons(pages).catch(() => null); if (!found || g !== iconGen) return;
  pageIcons.clear(); for (const [k, v] of Object.entries(found)) pageIcons.set(k, v);
  if (pageIcons.size) renderTree();
}
function notePageIcon(p, text) { const next = pageIconOf(text); if ((pageIcons.get(p) || null) === next) return; if (next) pageIcons.set(p, next); else pageIcons.delete(p); renderTree(); }
async function refreshTree() {
  try {
    S.tree = await folio.tree();
    S.files = flatten(S.tree); quickSoon?.();
    renderTree(); tagsStale(); remindersSoon(); loadPageIcons();
  } catch (e) {
    $('#tree').innerHTML = `<div class="side-empty">${esc(tr('app.could-not-read-folder', { message: e.message }))}<br><button class="btn" type="button" data-act="choose">${tr('app.choose-another-folder')}</button></div>`;
  }
}
/* several sidebar items at once (Notion): Ctrl/⌘-click and Shift-click pick rows; the menu then moves, trashes or sets an icon on all */
let treeAnchor = null;
function pickRow(row, range) {
  const p = row.dataset.file || row.dataset.dir;
  if (!S.treeSel.size && S.active && S.active !== p && $(`#tree [data-file="${CSS.escape(S.active)}"]`)?.offsetParent) S.treeSel.add(S.active); // the open page counts as picked, as in Finder and Notion
  if (range && treeAnchor) {
    const rows = $$('#tree .tree-row').filter((r) => r.offsetParent).map((r) => r.dataset.file || r.dataset.dir);
    const a = rows.indexOf(treeAnchor), b = rows.indexOf(p);
    if (a >= 0 && b >= 0) for (const q of rows.slice(Math.min(a, b), Math.max(a, b) + 1)) S.treeSel.add(q);
  } else { if (S.treeSel.has(p)) S.treeSel.delete(p); else S.treeSel.add(p); treeAnchor = p; }
  $('#tree').setAttribute('aria-multiselectable', String(S.treeSel.size > 0));
  renderTree(); $(`#tree [data-${row.dataset.file ? 'file' : 'dir'}="${CSS.escape(p)}"]`)?.focus();
}
/** the picked items, outermost only (a page inside a picked folder goes with the folder), with whether each is a folder */
function pickedItems() {
  const dirs = new Set(allDirs()); const all = [...S.treeSel].filter((p) => dirs.has(p) || S.files.includes(p));
  return all.filter((p) => !all.some((q) => q !== p && dirs.has(q) && p.startsWith(q + '/'))).map((p) => ({ p, isDir: dirs.has(p) }));
}
function bulkMenuItems() {
  const list = pickedItems(); const pages = list.filter((x) => !x.isDir && docType(x.p) === 'md');
  return [
    { head: tr('app.n-items-picked', { n: list.length }) },
    { label: tr('app.bulk-move'), run: () => openPalette('move', { list }) },
    ...(pages.length ? [{ label: tr('app.bulk-icon', { n: pages.length }), run: () => bulkIcon(pages.map((x) => x.p)) }] : []),
    '-',
    { label: tr('app.bulk-trash', { n: list.length }), danger: true, run: () => bulkTrash() },
  ];
}
async function saveOpenFirst(paths) {
  if (isRich()) rich.flush?.();
  for (const t of S.tabs.filter((x) => !x.dead && x.text !== x.saved && paths.some((p) => x.path === p || x.path.startsWith(p + '/')))) {
    await saveTab(t).catch(() => {}); if (t.text !== t.saved) throw new Error(tr('app.move-not-saved', { name: stem(t.path) }));
  }
}
/** move every picked item into one folder: one undo step */
async function moveMany(list, dir) {
  const todo = list.filter(({ p, isDir }) => dirOf(p) !== dir && !(isDir && (dir === p || dir.startsWith(p + '/'))));
  if (!todo.length) return;
  const done = [];
  try {
    if (isRich()) rich.flush?.();
    for (const t of S.tabs.filter((x) => !x.dead && x.text !== x.saved)) { await saveTab(t).catch(() => {}); if (t.text !== t.saved) throw new Error(tr('app.move-not-saved', { name: stem(t.path) })); } // links are rewritten in other pages too
    for (const { p } of todo) { const to = (dir ? dir + '/' : '') + base(p); await moveRaw(p, to); done.push([p, to]); }
    if (dir) S.expanded.add(dir);
    S.treeSel.clear(); renderTree();
    toast(tr('app.moved-n-items', { n: done.length }), { action: [tr('app.undo'), () => fileUndo('undo')] });
  } catch (e) { toast(e.message, { kind: 'error' }); }
  finally { // the moves that happened are one undo step, even when a later one failed
    if (done.length) { actions.push({ scope: S.workspace, label: `moved ${done.length} items`, undo: async () => { for (const [f, t] of done.slice().reverse()) await moveRaw(t, f); }, redo: async () => { for (const [f, t] of done) await moveRaw(f, t); } }); updateHistoryButtons(); }
  }
}
async function bulkTrash() {
  const list = pickedItems(); if (!list.length) return;
  if (!(await confirmSheet({ title: tr('app.bulk-trash-title', { n: list.length }), body: tr('app.you-can-undo-this-or-restore-it-from-the-system-trash'), action: tr('app.move-to-trash'), danger: true }))) return;
  const recs = [];
  try {
    for (const { p } of list) recs.push({ p, rec: await trashRaw(p) });
    S.treeSel.clear(); renderTree();
    toast(tr('app.trashed-n-items', { n: recs.length }), { action: [tr('app.undo'), () => fileUndo('undo')] });
  } catch (e) { toast(e.message, { kind: 'error' }); }
  finally { // the items that went to the Trash are one undo step (redo trashes them again), even when a later one failed
    if (recs.length) { actions.push({ scope: S.workspace, label: `moved ${recs.length} items to the Trash`, undo: async () => { for (const r of recs.slice().reverse()) await untrashRaw(r.rec); }, redo: async () => { for (const r of recs) r.rec = await trashRaw(r.p); } }); updateHistoryButtons(); }
  }
}
/** the same page icon (front matter icon:) on every picked page; only that line changes in each file. One undo step. */
function bulkIcon(paths) {
  const anchor = $(`#tree .is-picked`) || $('#tree');
  const apply = async (fn) => {
    const before = new Map();
    try {
      await saveOpenFirst(paths);
      for (const p of paths) {
        if (isLocked(p)) continue;
        const tab = tabOf(p); const text = tab ? tab.text : await folio.read(p); const next = fn(text); if (next === text) continue;
        before.set(p, text); await writePageText(p, next);
      }
      const restore = async (m) => { for (const [p, t] of m) await writePageText(p, t); };
      const after = new Map(); for (const p of before.keys()) after.set(p, tabOf(p)?.text ?? await folio.read(p));
      S.treeSel.clear(); renderTree();
      actions.push({ scope: S.workspace, label: `changed the icon of ${before.size} pages`, undo: () => restore(before), redo: () => restore(after) });
      toast(tr('app.icon-set-n', { n: before.size }), { action: [tr('app.undo'), () => fileUndo('undo')] });
      updateHistoryButtons();
    } catch (e) { toast(e.message, { kind: 'error' }); }
  };
  openEmojiPicker(anchor, { onPick: (emoji) => apply((t) => setProp(t, 'icon', emoji, 'text')), onRemove: () => apply((t) => removeProp(t, 'icon')) });
}
/** write a page's text, through its tab when it is open (so the editor shows it) */
async function writePageText(p, text) {
  const tab = tabOf(p);
  if (tab) { tab.text = text; if (S.active === p) setActiveText(text); if (!(await saveTab(tab))) throw new Error(tr('app.move-not-saved', { name: stem(p) })); }
  else await folio.write(p, text);
  if (docType(p) === 'md') notePageIcon(p, text);
}
function flatten(nodes, out = []) { for (const n of nodes) { if (n.type === 'file') out.push(n.path); else flatten(n.children, out); } return out; }

function renderTree() {
  const host = $('#tree');
  if (!S.tree.length) {
    host.innerHTML = `<div class="side-empty">${tr('app.this-folder-has-no-markdown-notes-yet')}<br><button class="btn" type="button" data-act="new">${icons.plus} New note</button></div>`;
    return;
  }
  // a page "Plan.md" and a folder "Plan" beside it are one row: the page, with the folder's contents as its sub-pages
  const rows = (list, depth) => {
    const dirs = new Map(list.filter((d) => d.type === 'dir').map((d) => [d.name.toLowerCase(), d])); const paired = new Set(); // folders by name, once per level
    const subs = list.map((n) => { const d = n.type !== 'dir' && docTypeAny(n.path) === 'md' ? dirs.get(stem(n.name).toLowerCase()) : null; if (d) paired.add(d); return d || null; });
    return list.map((n, i) => (paired.has(n) ? '' : row(n, depth, subs[i]))).join('');
  };
  const row = (n, depth, sub = null) => {
    if (n.type === 'dir') {
      const open = S.expanded.has(n.path);
      return `<div role="none"><button class="tree-row${S.treeSel.has(n.path) ? ' is-picked' : ''}" type="button" role="treeitem" data-dir="${esc(n.path)}" aria-expanded="${open}"${S.treeSel.size ? ` aria-selected="${S.treeSel.has(n.path)}"` : ''} style="--depth:${depth}" draggable="true">
        <span class="twisty">${icons.chevron}</span><span class="glyph${n.project ? ' is-project' : ''}"${n.project ? ` title="${esc(tr('app.project-label'))}"` : ''}>${n.project ? icons.project : icons.folder}</span><span class="label">${esc(n.name)}</span></button>
        <div class="tree-children" role="group" ${open ? '' : 'hidden'}>${rows(n.children, depth + 1)}</div></div>`;
    }
    if (sub) { // a page with sub-pages: the twisty opens them, the row opens the page
      const open = S.expanded.has(sub.path); const ai = S.aiEdits.has(n.path) ? '<span class="ai-tag">' + tr('app.ai') + '</span>' : '';
      return `<div role="none"><button class="tree-row${S.treeSel.has(n.path) ? ' is-picked' : ''}" type="button" role="treeitem" data-file="${esc(n.path)}" data-sub="${esc(sub.path)}" aria-expanded="${open}" aria-selected="${S.treeSel.size ? S.treeSel.has(n.path) : n.path === S.active}" style="--depth:${depth}" draggable="true" title="${esc(n.path)}">
        <span class="twisty" data-twisty>${icons.chevron}</span><span class="glyph${pageIcons.has(n.path) ? ' is-emoji' : ''}">${pageIcons.has(n.path) ? esc(pageIcons.get(n.path)) : typeIcon(docTypeAny(n.path))}</span><span class="label">${esc(stem(n.name))}</span>${ai}</button>
        <div class="tree-children" role="group" ${open ? '' : 'hidden'}>${rows(sub.children, depth + 1)}</div></div>`;
    }
    const ai = S.aiEdits.has(n.path) ? '<span class="ai-tag">' + tr('app.ai') + '</span>' : '';
    return `<button class="tree-row${S.treeSel.has(n.path) ? ' is-picked' : ''}" type="button" role="treeitem" data-file="${esc(n.path)}" aria-selected="${S.treeSel.size ? S.treeSel.has(n.path) : n.path === S.active}" style="--depth:${depth}" draggable="true" title="${esc(n.path)}">
      <span class="twisty"></span><span class="glyph${pageIcons.has(n.path) ? ' is-emoji' : ''}">${pageIcons.has(n.path) ? esc(pageIcons.get(n.path)) : typeIcon(docTypeAny(n.path))}</span><span class="label">${esc(stem(n.name))}</span>${ai}</button>`;
  };
  host.innerHTML = rows(S.tree, 0);
}

/* ============ tabs & files ============ */
const tabOf = (p) => S.tabs.find((t) => t.path === p);
const activeTab = () => tabOf(S.active);

async function openFile(p, { line, background = false } = {}) {
  if (!background && settingsOpen()) closeSettings(); // opening a page (search, palette, a link) leaves Settings
  let t = tabOf(p);
  if (!t) {
    const text = await folio.read(p);
    t = { path: p, text, saved: text, scroll: 0 };
    S.tabs.push(t);
    if (ASSET_HINT.test(text)) await checkAssets(t).catch(() => {});
  }
  if (!background) activate(p, { line });
  persistTabs();
  return t;
}
function activate(p, { line } = {}) {
  const prev = activeTab();
  if (prev && prev.path !== p) {
    writerUI?.drop(); // an AI Writer preview belongs to the page it was made for
    flushSurface();
    // the tab being left is written now: autosave waits for a pause and then saves the active tab, so edits made just
    // before switching would otherwise stay in memory until the tab is shown again or Folio closes
    if (prev.text !== prev.saved) saveTab(prev);
  }
  if (prev) {
    prev.scroll = editor.view.scrollDOM.scrollTop;
    prev.cm = editor.snapshot(); // keeps this tab's undo history for when it is shown again
    prev.rich = docType(prev.path) === 'md' && isRich() ? rich.snapshot() : null;
  }
  navRecord(p); searchWin.noteOpened(p);
  S.active = p;
  const t = activeTab();
  hideEmpty();
  const type = docType(p);
  app.dataset.doc = type; S.surfaceStatus = '';
  renderViewSwitch(type);
  const v = storedView(type);
  app.dataset.modeView = v;
  $$('#view-switch button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.view === v)));
  layoutPanes();
  // a document shown only in its visual view (a sheet, deck, board) is not loaded into the hidden text editor: parsing
  // a 3.6 MB workbook there cost ~1.4 s of the window's time; setView hands the text over when split or code is shown
  if (type !== 'md' && v === 'visual') { if (editor.view.state.doc.length) editor.setDoc(''); t.cm = null; }
  else if (t.cm && t.cm.doc.toString() === t.text) editor.restore(t.cm); else editor.setDoc(t.text);
  if (type === 'md') { if (isRich()) { if (t.rich && t.rich.md === t.text) richShow().restore(t.rich); else richShow().setMarkdown(t.text); } }
  else {
    const s = surfaceFor(type);
    if (s) { s.setText(t.text); s.setMode?.(v); }
    else { loadSurface(type).then(() => { if (S.active === p) activate(p, { line }); }, (e) => toast(e.message, { kind: 'error' })); return; }
  }
  applyLock();
  requestAnimationFrame(() => { editor.view.scrollDOM.scrollTop = t.scroll || 0; if (line) editor.scrollToLine(line, { select: true }); });
  const ai = S.aiEdits.get(p);
  if (ai && Date.now() - ai.at < 10 * 60e3) { showAiBanner(p); highlightAi(p, { fresh: false }); } else hideAiBanner();
  renderTabs(); renderTree(); renderPreview(); renderOutline(); renderStatus(); updateHistoryButtons(); renderRemoteNotice();
  saveSetting({ lastFile: p });
  if (type !== 'md') { if (v === 'code') editor.focus(); else curSurface()?.focus?.(); }
  else if (isRich()) rich.focus('start'); else if (app.dataset.modeView !== 'preview') editor.focus();
}
function renderTabs() {
  $('#tabs').innerHTML = S.tabs.map((t) => {
    const dirty = t.text !== t.saved;
    return `<div class="tab" role="tab" tabindex="0" data-tab="${esc(t.path)}" aria-selected="${t.path === S.active}" data-dirty="${dirty}" data-ai="${S.aiEdits.has(t.path)}" title="${esc(t.path)}">
      <span class="tab-label">${esc(stem(t.path))}</span>
      <span class="tab-close" aria-hidden="true" data-close="${esc(t.path)}">${icons.close}</span></div>`; // a mouse shortcut: from the keyboard a tab closes with Delete or ⌘/Ctrl+W
  }).join('');
  $('#tabs [aria-selected="true"]')?.scrollIntoView({ inline: 'nearest', block: 'nearest' }); // #506: the open document is always in view
}
async function closeTab(p = S.active) {
  const t = tabOf(p); if (!t) return;
  if (p === S.active) flushSurface();
  while (t.text !== t.saved) if (!(await saveTab(t))) return; // typing during the write saves again; a failed write keeps the tab open with its text (the toast offers Retry)
  folio.historySnapshot(t.path, t.text, 'close', false).catch(() => {});
  if (p === S.active) writerUI?.drop(); // the tab is removed before activate() runs, which would otherwise find no tab to drop the AI Writer preview of
  const i = S.tabs.indexOf(t);
  S.tabs.splice(i, 1);
  setTimeout(() => forgetTab(t), 0); // after the next tab is shown, so a surface lets go of the closed one
  { const k = closedTabs.indexOf(p); if (k >= 0) closedTabs.splice(k, 1); closedTabs.unshift(p); closedTabs.length = Math.min(closedTabs.length, 20); } // N5: Mod+Shift+T opens it again
  if (S.active === p) {
    const next = S.tabs[i] || S.tabs[i - 1];
    if (next) activate(next.path); else { S.active = null; showNoNote(); renderTabs(); renderTree(); }
  } else renderTabs();
  persistTabs();
}
function reopenClosedTab() {
  while (closedTabs.length) { const p = closedTabs.shift(); if (S.files.includes(p) && !tabOf(p)) return openFile(p).catch(() => reopenClosedTab()); } // a page moved or deleted since is skipped
  toast(tr('app.no-closed-tab'));
}
function persistTabs() { saveSetting({ openTabs: S.tabs.map((t) => t.path) }); }

/* ============ editing & saving ============ */
const autosave = debounce(() => { const t = activeTab(); if (t) saveTab(t); }, 650); // a pause in typing: what is still being typed (a cell, a label) stays open
// split view: the code pane's text reaches the surface after a pause (parsing a deck on every key is too slow), only
// while its tab is still shown (the next tab has its own text already). It is handed over at once when the surface is
// touched or flushed, so the surface never commits an edit on top of text older than the code pane's
let codeAhead = null; // the tab whose code-pane text the surface has not been given yet
const surfaceSoonT = debounce(() => flushSurfaceSoon(), 250);
function surfaceSoon(text, tab) { codeAhead = tab; surfaceSoonT(); }
function flushSurfaceSoon() { const t = codeAhead; codeAhead = null; if (t && t === activeTab() && curType() !== 'md') curSurface()?.setText(t.text); }
const previewSoon = debounce(() => { renderPreview(); renderOutline(); }, 110);
let richTab = null; // the tab whose page the page editor holds
/** the page editor, about to be given the active tab's page */
function richShow() { richTab = activeTab(); return rich; }
/** a surface that keeps documents of hidden tabs (sheets do) lets go of a closed tab's */
function forgetTab(t) { for (const sf of Object.values(surfaces)) { try { sf.forget?.(t); } catch (e) { console.error('[surface] forget', e); } } }
/** a change the page editor or a surface reports for a tab that is not the active one (see surfaceCtx onChange) */
function backgroundChange(t, text) {
  if (!S.tabs.includes(t) || t.dead || text === t.text) return; // a closed tab was flushed and saved before it closed
  t.text = text; renderTabsDirty();
  saveTab(t);
}
/** the shown editor hands over what it still holds for its document (the page editor's 220 ms pause; a surface's notes,
 *  label or cell still being typed) before the tab changes, the view changes or the tabs are saved. `keepEditing`: an
 *  explicit save, after which the person goes on typing in the same cell or text box */
function flushSurface({ keepEditing = false } = {}) {
  flushSurfaceSoon(); // the surface first takes what the code pane holds, so what it flushes lands on the newest text
  try { if (curType() !== 'md') curSurface()?.flush?.({ keepEditing }); } catch (e) { console.error('[surface] flush', e); }
  try { if (curType() === 'md' && isRich()) rich.flush?.(); } catch (e) { console.error('[rich] flush', e); }
}
function onEditorChange(text, isRemote, from = 'source') {
  const t = activeTab(); if (!t) return;
  historySoon();
  if (from === 'source' && isRich()) return; // the hidden source view only mirrors
  if (from === 'source' && curType() !== 'md' && app.dataset.modeView === 'visual') return;
  if (text === t.text) return;
  t.text = text;
  if (curType() !== 'md') {
    if (from === 'source' && app.dataset.modeView === 'split') surfaceSoon(text, t);
    if (from === 'surface' && app.dataset.modeView === 'split') editor.applyRemote(text);
  }
  if (!isRemote) { autosave(); setSaveState('edited'); }
  renderTabsDirty();
  previewSoon(); renderStatus();
}
function setActiveText(text) {
  const t = activeTab(); if (!t) return;
  t.text = text;
  editor.applyRemote(text);
  if (curType() === 'md') { if (isRich()) richShow().setMarkdown(text, { keepHistory: true }); }
  else curSurface()?.setText(text);
}
function renderTabsDirty() {
  for (const el of $$('#tabs .tab')) { const t = tabOf(el.dataset.tab); if (t) el.dataset.dirty = String(t.text !== t.saved); }
}
/** save a tab; resolves true when its text is on disk (or was already), false when the write failed (the tab keeps its text) */
/** writes of one tab run one after another, each with the tab's text at that moment, so an older write can never land after a newer one */
function saveTab(t) { return (t.saving = (t.saving || Promise.resolve()).then(() => saveTabNow(t))); }
async function saveTabNow(t) {
  if (t.text === t.saved) { t.aiNext = null; return true; }
  if (S.writesFrozen || t.dead) return false; // a tab of a folder that was closed or left is never written again
  const text = t.text, before = t.saved, ai = t.aiNext; // an accepted AI Writer change is saved as an AI edit (version history), by whichever save runs first; a failed save keeps this, so a retry stays conditional on the file still holding `before`
  try {
    await (ai ? folio.writer.accept(t.path, before, text) : folio.write(t.path, text));
    t.saved = text;
    if (ai) {
      t.aiNext = null;
      noteAiWrite(t, before, text);
    }
    if (docType(t.path) === 'md') notePageIcon(t.path, text);
    assetsAfterSave(t, before, text);
    if (app.dataset.dock === 'info') renderInfo(true);
    if (t.path === S.active) {
      setSaveState('saved');
      if (/\[\[|\{\{/.test(text)) backlinksSoon();
      if (/#|^tags?:/m.test(text)) tagsStale();
    }
    renderTabsDirty();
    return true;
  } catch (e) {
    toast(tr('app.could-not-save-path-message', { path: base(t.path), message: e.message }), { kind: 'error', action: [tr('app.retry'), () => saveTab(t)] });
    setSaveState('failed');
    return false;
  }
}
/** an AI Writer change was saved as an AI edit: light it in the margin and offer the banner, like an assistant's edit (onAiEdit) */
function noteAiWrite(t, before, after) {
  const p = t.path; const prior = S.aiEdits.get(p);
  const rec = { before: prior && Date.now() - prior.at < 10 * 60e3 ? prior.before : before, after, client: WRITER, at: Date.now(), created: false };
  rec.stats = lineChanges(rec.before, after); S.aiEdits.set(p, rec);
  if (p === S.active) { highlightAi(p, { fresh: true }); showAiBanner(p); renderPreview(); renderOutline(); }
  renderTree(); renderTabs();
}
/** save every open tab before they go away (close folder, switch folder, reload, quit); when some write fails, ask before dropping the unsaved text */
async function saveAllOrAsk() {
  flushSurface(); // a change still waiting for its pause (page editor, surfaces) reaches its tab first, so quitting or installing an update saves it
  const failed = [];
  for (const t of S.tabs.filter((x) => !x.dead)) {
    let ok = true;
    while (ok && t.text !== t.saved) ok = await saveTab(t).catch(() => false); // text typed during a write is saved too
    if (!ok) failed.push(t);
  }
  if (!failed.length) return true;
  const discard = await confirmSheet({ title: tl('app', 'Some pages could not be saved'), body: tr('app.unsaved-pages-lost', { names: failed.map((t) => stem(t.path)).join(', ') }), action: tl('app', 'Discard changes'), danger: true });
  if (discard) S.writesFrozen = true; // the pages are about to go: no later save (a Retry, an autosave) may write them, least of all into another folder
  return discard;
}
async function saveActive() { flushSurface({ keepEditing: true }); const t = activeTab(); if (t) await saveTab(t); } // ⌘S, history, a named version: with what is still being typed
let saveStateTimer;
function setSaveState(s) { $('#st-save').textContent = tr(`app.save-${s}`); clearTimeout(saveStateTimer); if (s === 'saved') saveStateTimer = setTimeout(() => ($('#st-save').textContent = ''), 1600); }

async function pasteImage(file, view) {
  const t = activeTab(); if (!t) return;
  try {
    const rel = await folio.saveImage(t.path, file.name || 'pasted.png', new Uint8Array(await file.arrayBuffer()));
    editor.insert(`![${(file.name || 'image').replace(/\.\w+$/, '')}](${encodeURI(rel)})`);
  } catch (e) { toast(tr('app.could-not-save-the-image-message', { message: e.message }), { kind: 'error' }); }
}

/* ============ preview ============ */
async function renderPreview() {
  const t = activeTab();
  const el = $('#preview');
  if (!t || app.dataset.modeView === 'edit' || curType() !== 'md') return;
  // parsed in an inert template, so no picture is requested before its address has been checked
  const tpl = document.createElement('template'); tpl.innerHTML = render(t.text);
  const blocked = [];
  const block = (img) => { img.classList.add('remote-blocked'); img.alt = img.alt || tr('app.remote-image'); };
  for (const el of tpl.content.querySelectorAll('[srcset]')) el.removeAttribute('srcset'); // a candidate list cannot be checked address by address
  for (const img of tpl.content.querySelectorAll('img')) {
    const src = img.getAttribute('src') || '';
    if (src && !/^(data:|blob:)/i.test(src)) {
      img.removeAttribute('src');
      if (isRemote(src)) {
        img.dataset.remoteSrc = src;
        if (remoteAllowed(t)) remoteImage(src).then((u) => { if (u) img.src = u; else block(img); });
        else { block(img); blocked.push(img); }
      } else resolveImg(src).then((u) => { if (u) img.src = u; });
    }
    img.loading = 'lazy'; img.decoding = 'async';
  }
  for (const m of tpl.content.querySelectorAll('video[data-src], audio[data-src]')) {
    const src = m.dataset.src;
    if (/^(data:|blob:)/i.test(src)) m.src = src;
    else if (isRemote(src) && !remoteAllowed(t)) blocked.push(m);
    else resolveImg(src).then((u) => { if (u) m.src = u; });
  }
  el.replaceChildren(tpl.content);
  applyPreviewAppearance(el, t.text);
  if (blocked.length) {
    const bar = document.createElement('div'); bar.className = 'remote-bar'; bar.setAttribute('role', 'status');
    bar.innerHTML = `<span>${esc(tr('app.remote-images-blocked', { n: blocked.length }))}</span><button type="button" class="btn">${esc(tr('app.load-remote-images'))}</button>`;
    bar.querySelector('button').onclick = () => allowRemote(t.path);
    el.prepend(bar);
  }
  for (const a of el.querySelectorAll('a[data-wikilink]')) {
    if (!resolveWiki(a.dataset.wikilink)) a.classList.add('missing');
  }
  for (const pre of el.querySelectorAll('pre:not(.mermaid-src)')) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn copy-code'; b.textContent = tr('app.copy');
    pre.appendChild(b);
  }
  for (const cb of el.querySelectorAll('.task-list-item input')) cb.removeAttribute('disabled');
  const ai = S.aiEdits.get(t.path);
  if (ai) markPreviewAi(ai);
  renderMermaid(el, S.dark);
  hydrateCharts(el, readRelative);
  hydrateRefs(el, refEnv());
  hydrateBreadcrumbs(el, t.path);
}
/* the app-wide appearance (Settings): what a page with no font, small-text or full-width line of its own looks like */
function pageDefaults() { const s = S.settings || {}; return { font: s.pageFont || '', small: s.pageSmallText === true, full: s.pageFullWidth === true }; }
/* per-page appearance in the Read view: font, small text and full width as attributes of the page, its cover, the floating contents */
let previewToc = null;
function applyPreviewAppearance(el, text) {
  const a = readAppearance(text, pageDefaults());
  for (const [k, v] of [['font', a.font], ['smallText', a.small], ['fullWidth', a.full]]) { if (v) el.dataset[k] = v === true ? 'true' : v; else delete el.dataset[k]; }
  for (const c of el.querySelectorAll('.page-cover-read')) {
    paintCover(c, a.cover, a.coverY, resolveImg);
    // Read and Split: Change and Remove on the cover (Write has its own, with Reposition). Not on a locked page or a page shown read-only
    if (!a.cover || isLocked(S.active) || curType() !== 'md' || !['preview', 'split'].includes(app.dataset.modeView)) continue;
    c.removeAttribute('aria-hidden');
    c.insertAdjacentHTML('beforeend', `<div class="page-cover-actions"><button type="button" class="page-cover-btn" data-cover-read="change">${esc(tr('cover.change'))}</button><button type="button" class="page-cover-btn" data-cover-read="remove">${esc(tr('cover.remove'))}</button></div>`);
  }
  previewToc ||= mountToc($('#pane-preview'), { root: () => $('#preview') });
  previewToc.refresh(a.toc);
}
/** change one appearance option of the open page, in whichever view shows it */
function setPageAppearance(key, value) {
  const t = activeTab(); if (!t || curType() !== 'md' || isLocked(S.active)) return;
  if (isRich()) { rich.editFm((fm) => setAppearance(fm, key, value, pageDefaults())); return; }
  const text = setAppearance(t.text, key, value, pageDefaults()); if (text === t.text) return;
  t.text = text; editor.applyRemote(text); autosave(); setSaveState('edited'); renderTabsDirty(); renderPreview(); renderStatus();
}
function openPageAppearance(anchor) {
  openAppearance(anchor, { get: () => (isRich() ? rich.getFm() : activeTab()?.text || ''), apply: setPageAppearance, locked: () => isLocked(S.active), defaults: pageDefaults });
}
/* the Read view's HTML without its controls (the cover's buttons), for export */
function previewExportHtml() { return $('#preview').innerHTML; }
/* what an export leaves out of the page's HTML: the cover band (its picture is an address of this app and its gradients
   are app styles, so the export would show an empty band) and its buttons */
function exportBody(html) { const tpl = document.createElement('template'); tpl.innerHTML = html; tpl.content.querySelectorAll('.page-cover-read[data-folio-cover], .page-cover-actions').forEach((x) => x.remove()); /* only the band Folio drew, never the page's own HTML */ return tpl.innerHTML; }
/* the cover's Change and Remove in the Read and Split views (applyPreviewAppearance draws them) */
function previewCoverAction(btn) {
  const t = activeTab(); if (!t || isLocked(S.active)) return;
  if (btn.dataset.coverRead === 'remove') { setPageAppearance('cover', ''); return; }
  openCoverPicker(btn, {
    onGradient: (n) => setPageAppearance('cover', `gradient-${n}`),
    onUpload: async () => { try { const rel = await folio.pickImage(t.path); if (rel && activeTab() === t) setPageAppearance('cover', rel); } catch (e) { toast(e.message, { kind: 'error' }); } },
    onRemove: () => setPageAppearance('cover', ''),
  });
}
/* open an attached file (relative to the page) with the system's app, or a web address in the browser */
function openMedia(src) {
  if (!src) return;
  if (/^(https?|mailto):/i.test(src)) return folio.openExternal(src);
  let rel; try { rel = mediaRel(src); } catch { return; }
  return folio.openFile(rel).catch((e) => toast(tr('app.could-not-open-rel-message', { rel: base(rel), message: e.message }), { kind: 'error' }));
}
/** Download (picture and media options): a copy of the file, saved where the person chooses */
async function downloadMedia(src) {
  if (!src || /^[a-z][\w+.-]*:/i.test(src)) return;
  let rel; try { rel = mediaRel(src); } catch { return; }
  try { const to = await folio.saveCopy(rel); if (to) toast(tr('app.media-saved', { name: base(to) })); } catch (e) { toast(tr('app.could-not-open-rel-message', { rel: base(rel), message: e.message }), { kind: 'error' }); }
}
/* [BREADCRUMB]: where this page sits in the workspace */
function breadcrumbHtml(p) {
  const parts = (p || '').split('/'); const file = parts.pop();
  const crumbs = [S.workspace ? S.workspace.split(/[\\/]/).pop() : 'Workspace', ...parts, stem(file || '')];
  return crumbs.map((c, i) => `<span class="md-crumb"${i === crumbs.length - 1 ? ' aria-current="page"' : ''}>${esc(c)}</span>`).join('<span class="md-crumb-sep" aria-hidden="true">/</span>');
}
function hydrateBreadcrumbs(el, p) { for (const n of el.querySelectorAll('.md-breadcrumb')) n.innerHTML = breadcrumbHtml(p); }
/* references between documents */
/* reference picker and "copy reference" */
function refName(path) {
  const short = path.split('/').pop().replace(/\.(md|markdown|mdx|txt)$/i, '');
  return resolveTarget(short, S.files, S.active || '') === path ? short : '/' + path;
}
function refText(kind, path, part = '', label = '') {
  const body = refName(path) + (part ? '#' + part : '');
  return kind === 'value' ? `{{${body}}}` : kind === 'embed' ? `![[${body}]]` : `[[${body}${label ? '|' + label : ''}]]`;
}
async function partsOf(path) {
  const text = tabOf(path)?.text ?? await folio.read(path).catch(() => '');
  const kind = docKind(path);
  if (kind === 'sheet') { const { parseWorkbook } = await import('./sheet-core.js'); return parseWorkbook(text).filter((b) => b.type === 'sheet').map((b) => ({ value: `${b.name}!A1`, label: tr('app.sheet-name-edit-the-cell-or-range', { name: b.name }) })); }
  if (kind === 'slides') { const { parseDeck } = await import('./slides-core.js'); return parseDeck(text).slides.map((sl, i) => ({ value: String(i + 1), label: tr('app.slide-i-title', { i: i + 1, title: sl.title ? ': ' + sl.title : '' }) })); }
  if (kind === 'board') { const { loadBoard } = await import('./board-doc.js'); return loadBoard(text).model.nodes.filter((n) => !n.implicit).map((n) => ({ value: n.id, label: `${n.label} (${n.id})` })); }
  return headings(text).map((h) => ({ value: h.text.replace(/[*_`]/g, ''), label: `${'  '.repeat(h.level - 1)}${h.text}` }));
}
function pickRef({ kind = 'link' } = {}) {
  return new Promise((resolve) => {
    const d = $('#sheet-prompt');
    const docs = S.files.filter((f) => f !== S.active);
    d.innerHTML = `<form method="dialog" class="prompt-form ref-form">
      <div class="sheet-head"><div><h2 id="prompt-title">${tr('app.insert-reference')}</h2><p>${tr('app.point-at-another-document-a-part-of-it')}</p></div></div>
      <div class="sheet-body">
        <div class="field"><label for="ref-doc">${tr('app.document')}</label><input class="input" id="ref-doc" list="ref-docs" autocomplete="off" spellcheck="false" placeholder="${tr('app.type-to-search')}"><datalist id="ref-docs">${docs.map((f) => `<option value="${esc(f)}">${esc(stem(f))}</option>`).join('')}</datalist></div>
        <div class="field"><label for="ref-part-pick">${tr('app.part')}</label><select class="rb-select" id="ref-part-pick"><option value="">${tr('app.whole-document')}</option></select>
          <input class="input" id="ref-part" spellcheck="false" placeholder="${tr('app.optional-e-g-costs-h6-or-3')}" aria-label="${tr('app.part')}"></div>
        <fieldset class="field ref-kinds"><legend>${tr('app.show-as')}</legend>
          <label><input type="radio" name="ref-kind" value="link"${kind === 'link' ? ' checked' : ''}> ${tr('app.link')}</label>
          <label><input type="radio" name="ref-kind" value="value"${kind === 'value' ? ' checked' : ''}> ${tr('app.live-value')}</label>
          <label><input type="radio" name="ref-kind" value="embed"${kind === 'embed' ? ' checked' : ''}> ${tr('app.embed')}</label></fieldset>
        <p class="ref-preview" id="ref-preview" aria-live="polite"></p>
      </div>
      <div class="sheet-foot"><button class="btn" type="button" data-cancel>${tr('app.cancel')}</button><button class="btn btn-primary" type="submit">${tr('app.insert')}</button></div></form>`;
    const docEl = $('#ref-doc', d), pick = $('#ref-part-pick', d), partEl = $('#ref-part', d), prev = $('#ref-preview', d);
    const path = () => S.files.includes(docEl.value) ? docEl.value : resolveTarget(docEl.value, S.files, S.active || '');
    const current = () => { const p = path(); if (!p) return null; return refText(d.querySelector('[name=ref-kind]:checked').value, p, partEl.value.trim()); };
    let seq = 0;
    const preview = async () => {
      const t = current(); const n = ++seq;
      if (!t) { prev.textContent = docEl.value ? tr('app.no-document-with-that-name') : ''; return; }
      prev.innerHTML = `<code>${esc(t)}</code>`;
      try { const r = await resolveRef(t.replace(/^!?\[\[|\]\]$|^\{\{|\}\}$/g, '').replace(/\|.*$/, ''), refEnv()); if (n === seq) prev.innerHTML = `<code>${esc(t)}</code> <span>shows ${esc(String(r.value).slice(0, 80))}</span>`; }
      catch (e) { if (n === seq) prev.innerHTML = `<code>${esc(t)}</code> <span class="ref-preview-err">${esc(e.message)}</span>`; }
    };
    docEl.addEventListener('change', async () => {
      const p = path(); pick.innerHTML = '<option value="">' + tr('app.whole-document') + '</option>'; partEl.value = '';
      if (p) { for (const o of await partsOf(p)) pick.insertAdjacentHTML('beforeend', `<option value="${esc(o.value)}">${esc(o.label)}</option>`); }
      preview();
    });
    docEl.addEventListener('input', preview);
    pick.addEventListener('change', () => { partEl.value = pick.value; preview(); if (docKind(path() || '') === 'sheet' && pick.value) { partEl.focus(); partEl.setSelectionRange(partEl.value.indexOf('!') + 1, partEl.value.length); } });
    partEl.addEventListener('input', preview);
    d.querySelectorAll('[name=ref-kind]').forEach((r) => r.addEventListener('change', preview));
    const done = (v) => { d.close(); resolve(v); };
    d.querySelector('form').onsubmit = (e) => { e.preventDefault(); const t = current(); if (!t) { prev.textContent = tr('app.choose-a-document-first'); docEl.focus(); return; } done(t); };
    d.querySelector('[data-cancel]').onclick = () => done(null);
    d.oncancel = () => resolve(null);
    d.showModal(); docEl.focus();
  });
}
async function insertRef(kind) {
  const t = await pickRef({ kind }); if (!t) return;
  const type = curType();
  if (type === 'md') { if (isRich()) rich.editor.chain().focus().insertContent({ type: 'text', text: t }).run(); else editor.insert(t); }
  else if (type === 'slides' && app.dataset.modeView !== 'code') curSurface()?.insertText?.(t);
  else editor.insert(t);
  toast(tr('app.reference-inserted'));
}
function copyRef(path, part, kind) { const t = refText(kind, path, part); folio.copy(t); toast(tr('app.copied-t', { t })); }
function refEnv(from = S.active) { // from: the note relative references resolve against (an export keeps the one it started with)
  return {
    files: S.files,
    from: from || '',
    read: (p) => (tabOf(p) ? Promise.resolve(tabOf(p).text) : folio.read(p)),
    renderMarkdown: (m) => render(m),
    renderSlideHtml: (deck, s) => renderSlide(deck, s, { number: false }),
    afterSlide:
      from !== S.active
        ? undefined
        : (el) => {
            for (const img of el.querySelectorAll('img[data-src]')) {
              if (S.active !== from) return;
              Promise.resolve(resolveImg(img.dataset.src)).then((u) => {
                if (u && S.active === from) img.src = u;
              });
            }
          }, // pictures only while the note they belong to is still the active one
  };
}
async function openRef(path, part = '') {
  await openFile(path);
  if (!part) return;
  const type = docType(path);
  if (SURFACES[type]) await loadSurface(type).catch(() => {}); // the first open of this type mounts its editor after loading it
  if (type === 'slides') curSurface()?.gotoSlide?.(parseInt(part, 10) - 1);
  else if (type === 'sheet') curSurface()?.gotoCell?.(part);
  else if (type === 'board') curSurface()?.gotoNode?.(part);
  else { const h = headings(activeTab().text).find((x) => x.text.replace(/[*_`]/g, '').toLowerCase() === part.toLowerCase()); if (h) editor.scrollToLine(h.line, { select: true }); }
}
events.on('click', '.ref-value[data-path], .ref-embed[data-path]', (e, el) => {
  if ((e.ctrlKey || e.metaKey || el.classList.contains('ref-embed') && e.target.closest('.ref-embed-head'))) { e.preventDefault(); e.stopPropagation(); openRef(el.dataset.path, el.dataset.part); }
}, { capture: true });
function readRelative(src, from = S.active) { if (src.startsWith('/')) return folio.read(normalize(src.slice(1))); const d = dirOf(from || ''); return folio.read(normalize(d ? `${d}/${src}` : src)); }
function normalize(p) {
  const out = [];
  for (const seg of p.split('/')) { if (seg === '..') out.pop(); else if (seg && seg !== '.') out.push(seg); }
  return out.join('/');
}
function resolveWiki(name) { return resolveTarget(parseRef(name).target, S.files, S.active || ''); }

async function createDocHere({ type, name, content }) {
  if (!S.workspace || !S.active) return null;
  const folder = dirOf(S.active), ext = type === 'md' ? '.md' : `.${type}.md`;
  let title = name, n = 1; const pathOf = (t) => (folder ? folder + '/' : '') + t + ext;
  while (S.files.includes(pathOf(title))) title = `${name} ${++n}`;
  try {
    const p = await folio.create(pathOf(title), content ? content(title) : (NEW_CONTENT[type] || NEW_CONTENT.md)(title));
    await refreshTree(); toast(tr('app.created-p-ctrl-or-click-the-link-to-op', { p: base(p) }));
    return { path: p, ref: refName(p) };
  } catch (e) { toast(e.message, { kind: 'error' }); return null; }
}

/* inline pickers in pages: [[ @ # : (page-mentions.js) */
const textOf = async (p) => tabOf(p)?.text ?? await folio.read(p).catch(() => '');
let tagCache = { at: 0, tags: [] };
const tagsStale = () => { tagCache.at = 0; tagsSoon(); };
async function tagIndex() {
  if (Date.now() - tagCache.at < 30000) return tagCache.tags;
  const counts = new Map();
  for (const f of S.files.filter((x) => /\.(md|markdown)$/i.test(x) && docKind(x) === 'page').slice(0, 2000)) {
    for (const t of extractTags(await textOf(f))) { const k = t.toLowerCase(); const c = counts.get(k) || { tag: t, count: 0, files: [] }; c.count++; c.files.push(f); counts.set(k, c); }
  }
  tagCache = { at: Date.now(), tags: [...counts.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag)) };
  return tagCache.tags;
}
/* the Tags section of the sidebar (Obsidian's tag pane): nested tags under their parent, counts, rename */
const tagsOpen = () => S.settings.showTags !== false;
async function renderTags() {
  const box = $('#tags-list'); if (!box) return;
  $('#tags-head').setAttribute('aria-expanded', String(tagsOpen())); box.hidden = !tagsOpen();
  if (!S.workspace) { box.innerHTML = ''; return; }
  const all = await tagIndex();
  if (!all.length) { box.innerHTML = '<div class="side-empty">' + tr('app.write-tag-in-a-page-or-add-tags-in-its') + '</div>'; return; }
  // parents of nested tags are listed even when no page uses them alone; they count every page under them
  const byKey = new Map(all.map((t) => [t.tag.toLowerCase(), { ...t, files: [...t.files] }]));
  for (const t of all) {
    const parts = t.tag.split('/');
    for (let i = 1; i < parts.length; i++) {
      const p = parts.slice(0, i).join('/');
      const k = p.toLowerCase();
      const e = byKey.get(k) || { tag: p, count: 0, files: [] };
      e.files = [...new Set([...e.files, ...t.files])];
      e.count = e.files.length;
      byKey.set(k, e);
    }
  }
  const sorted = [...byKey.values()].sort((a, b) => a.tag.localeCompare(b.tag, undefined, { sensitivity: 'base' }));
  const active = /^#(\S+)$/.exec($('#sidebar-search').value.trim())?.[1]?.toLowerCase();
  box.innerHTML = sorted.map((t) => { const depth = t.tag.split('/').length - 1; const name = t.tag.split('/').pop();
    return `<button type="button" class="tag-item" data-tag="${esc(t.tag)}" style="--depth:${depth}"${active === t.tag.toLowerCase() ? ' aria-current="true"' : ''}><span class="tag-name">#${esc(depth ? name : t.tag)}</span><span class="tag-count">${t.count}</span></button>`; }).join('');
}
const tagsSoon = debounce(() => renderTags(), 400);
/* the Reminders section of the sidebar (X13): every @remind of the workspace, overdue first, with Done and Dismiss.
   The list comes from the main process, which also fires them; Done and Dismiss are app state, never written in the page. */
const remindersOpen = () => S.settings.showReminders !== false;
let reminderList = [], showDoneReminders = false;
const reminderWhen = (r) => whenLabel(r, (d) => formatDay(d, { style: datePrefs.style, lang: locale() }));
async function renderReminders() {
  const sec = $('#section-reminders'), box = $('#reminders-list'); if (!sec || !box) return;
  const ws = S.workspace;
  try { reminderList = ws && folio.reminders ? await folio.reminders.list() : []; } catch { reminderList = []; }
  if (ws !== S.workspace) return; // another workspace opened while the list was pending: its answer is not ours
  sec.hidden = !reminderList.length;
  const open = remindersOpen(); $('#reminders-head').setAttribute('aria-expanded', String(open)); box.hidden = !open;
  const overdue = reminderList.filter((r) => r.state === 'overdue').length; const badge = $('#reminders-badge');
  badge.hidden = !overdue; badge.textContent = overdue ? String(overdue) : ''; $('#reminders-badge-sr').textContent = overdue ? tr('app.reminders-overdue', { n: overdue }) : ''; // a span cannot carry an aria-label: the count is read from hidden text
  const shown = reminderList.filter((r) => showDoneReminders || r.state !== 'done'); const done = reminderList.length - reminderList.filter((r) => r.state !== 'done').length;
  box.innerHTML =
    shown
      .map(
        (r) => `<div class="rem-item is-${r.state}" role="listitem" data-id="${esc(r.id)}">
      <button type="button" class="rem-open" data-open="${esc(r.rel)}" data-line="${r.line}" title="${esc(r.rel)}"><span class="rem-title">${esc(r.title || stem(r.rel))}</span><span class="rem-meta"><span class="rem-when">${esc(reminderWhen(r))}</span>${r.state === 'overdue' ? ` · <span class="rem-late">${tr('app.reminder-overdue')}</span>` : ''} · ${esc(stem(r.rel))}</span></button>
      <button type="button" class="icon-btn rem-act" data-act="${r.state === 'done' ? 'undo' : 'done'}" aria-label="${r.state === 'done' ? tr('app.reminder-not-done') : tr('app.reminder-done')}" data-tip="${r.state === 'done' ? tr('app.reminder-not-done') : tr('app.reminder-done')}" aria-pressed="${r.state === 'done'}">${icons.check}</button>
      <button type="button" class="icon-btn rem-act" data-act="dismiss" aria-label="${tr('app.reminder-dismiss')}" data-tip="${tr('app.reminder-dismiss')}">${icons.close}</button></div>`,
      )
      .join('') +
    (done
      ? `<button type="button" class="rem-more" data-act="toggle-done">${showDoneReminders ? tr('app.reminders-hide-done') : tr('app.reminders-show-done', { n: done })}</button>`
      : '');
}
const remindersSoon = debounce(() => renderReminders(), 150);
/* reminders that came due while Folio (or this folder) was closed: one toast at start. One reminder opens its note;
   several open the sidebar's Reminders section, where they are listed as overdue */
async function showMissed() {
  const list = await folio.reminders.takeMissed?.().catch(() => []) || [];
  if (!list.length) return;
  const r = list[0];
  if (list.length === 1)
    toast(tr('app.reminders-missed', { n: 1, what: r.title || stem(r.rel), when: reminderWhen(r) }), {
      action: [tr('app.open'), () => openFile(r.rel, { line: r.line })],
    });
  else
    toast(tr('app.reminders-missed', { n: list.length }), {
      action: [
        tr('app.reminders-show'),
        () => {
          if (!remindersOpen()) saveSetting({ showReminders: true }).then(renderReminders);
          if (app.dataset.sidebar !== 'open') toggleSidebar();
          $('#section-reminders')?.scrollIntoView({ block: 'nearest' });
          $('#reminders-head')?.focus();
        },
      ],
    });
  remindersSoon();
}
/* Favorites and Recent in the sidebar (N4). Favorites are app state in settings.json (per folder), never written into a page;
   Recent reads the recents store the search window shares (recents.js) and redraws when it changes. */
const favMap = () => S.settings.favorites || {};
const favList = () => (favMap()[S.workspace] || []).filter((p) => S.files.includes(p));
const isFav = (p) => favList().includes(p);
function saveFavs(list) {
  const next = { ...favMap() }; if (list.length) next[S.workspace] = list; else delete next[S.workspace];
  return saveSetting({ favorites: next }).then(() => renderQuick());
}
let favQueue = Promise.resolve();
function toggleFav(p) {
  if (!p) return; const ws = S.workspace;
  favQueue = favQueue.then(() => { if (S.workspace !== ws) return; // another folder was opened meanwhile: its favourites are not ours to change
    // one at a time, each from the settings the previous one saved: two quick stars never overwrite each other
    const on = isFav(p);
    toast(tr(on ? 'app.fav-removed' : 'app.fav-added', { name: stem(p) }));
    return saveFavs(on ? favList().filter((x) => x !== p) : [...favList(), p]);
  }).catch((e) => toast(e.message, { kind: 'error' }));
}
const quickOpen = (k) => S.settings[k] !== false;
function renderQuick() {
  renderPageHead();
  const favs = favList(); const recent = recents.list(100).filter((p) => S.files.includes(p) && !favs.includes(p)).slice(0, 5); // filtered first, so gone or starred pages leave room
  const row = (p, fav) =>
    `<div class="quick-item" role="listitem"><button type="button" class="quick-open${p === S.active ? ' is-active' : ''}" data-open="${esc(p)}" title="${esc(p)}"${p === S.active ? ' aria-current="true"' : ''}><span class="quick-title">${esc(stem(p))}</span></button>${fav ? `<button type="button" class="icon-btn quick-act" data-unfav="${esc(p)}" aria-label="${esc(tr('app.fav-remove'))}" data-tip="${esc(tr('app.fav-remove'))}">${icons.close}</button>` : ''}</div>`;
  for (const [sec, key, list, fav] of [['favorites', 'showFavorites', favs, true], ['recents', 'showRecents', recent, false]]) {
    const el = $('#section-' + sec); if (!el) continue; el.hidden = !list.length;
    const open = quickOpen(key); $(`#${sec}-head`).setAttribute('aria-expanded', String(open)); const box = $(`#${sec}-list`); box.hidden = !open;
    box.innerHTML = list.map((p) => row(p, fav)).join('');
  }
}
const quickSoon = debounce(() => renderQuick(), 100);
/* the page header (Notion's top bar): where the page sits, each folder clickable (shows it in the sidebar), and a star for
   Favorites. Above the page in the Write view; the page itself never changes. */
function renderPageHead() {
  const host = $('#pane-rich'); if (!host) return;
  let head = $('#page-head');
  if (!head) {
    head = document.createElement('nav'); head.id = 'page-head'; head.className = 'page-head'; head.setAttribute('aria-label', tr('app.page-location'));
    host.append(head); // placed below, with the anchor
    head.addEventListener('click', (e) => {
      const c = e.target.closest('[data-crumb-dir]'); if (c) return revealFolder(c.dataset.crumbDir);
      if (e.target.closest('.page-star')) toggleFav(S.active);
    });
  }
  /* above the editor column: with the review pane mounted the scroller sits in a row (.rich-main), and the header must not become a side column */
  const sc = host.querySelector('.rich-scroll');
  if (sc) {
    let anchor = sc.closest('.rich-main') || sc;
    const note = $('#remote-edit-bar');
    if (note && note.parentElement === anchor.parentElement) anchor = note;
    /* header, then the remote-images notice, then the editor */ if (head.nextElementSibling !== anchor) anchor.parentElement.insertBefore(head, anchor);
  }
  const p = S.active; const show = !!p && docType(p) === 'md';
  head.hidden = !show; if (!show) { head.replaceChildren(); return; }
  const dirs = dirOf(p) ? dirOf(p).split('/') : [];
  const crumbs = dirs.map((d, i) => `<li><button type="button" class="page-crumb" data-crumb-dir="${esc(dirs.slice(0, i + 1).join('/'))}" data-tip="${esc(tr('app.show-in-sidebar'))}">${esc(d)}</button></li>`);
  const fav = isFav(p);
  head.innerHTML = `<ol class="page-crumbs">${[`<li><button type="button" class="page-crumb" data-crumb-dir="" data-tip="${esc(tr('app.show-in-sidebar'))}">${esc(S.workspace ? S.workspace.split(/[\\/]/).filter(Boolean).pop() : '')}</button></li>`, ...crumbs, `<li><span class="page-crumb is-current" aria-current="page">${esc(stem(p))}</span></li>`].join('')}</ol>
    <button type="button" class="icon-btn page-star" aria-pressed="${fav}" aria-label="${esc(tr(fav ? 'app.fav-remove' : 'app.fav-add'))}" data-tip="${esc(tr(fav ? 'app.fav-remove' : 'app.fav-add'))}">${fav ? icons.starFilled : icons.star}</button>`;
}
/** a folder from the page header: the sidebar opens with that folder expanded, scrolled to and focused */
function revealFolder(dir) {
  if (app.dataset.sidebar !== 'open') toggleSidebar();
  if (dir) { const parts = dir.split('/'); for (let i = 1; i <= parts.length; i++) S.expanded.add(parts.slice(0, i).join('/')); localStorageSet('folio.expanded', JSON.stringify([...S.expanded])); renderTree(); }
  const row = dir ? $(`#tree [data-dir="${CSS.escape(dir)}"]`) : $('#tree .tree-row');
  row?.scrollIntoView({ block: 'nearest' }); row?.focus();
}
/* recently opened pages: one store for the search window and the sidebar's Recent list (subscribe with recents.onChange) */
const recents = createRecents({ workspace: () => S.workspace });
recents.onChange(() => quickSoon()); // opened, renamed, moved or deleted: the sidebar's Recent follows
/* Home (#495): the full-window file view; the host below is all it knows about the app */
const home = createHome($('#home'), {
  icons, typeIcon, workspace: () => (S.workspace ? S.workspace.split(/[\\/]/).filter(Boolean).pop() : ''),
  files: () => folio.list(), recents: () => recents.times(), favs: favList, toggleFav,
  open: (p) => openFile(p), newDoc: (k) => newNote('', k), gallery: () => templateGallery('new'),
  templates: async () => { const all = await templateItems(); const ids = S.settings.templateRecent || []; return ids.map((id) => all.find((t) => t.id === id)).filter(Boolean); },
  useTemplate: (t) => newPageFromTemplate(t).catch((e) => toast(e.message, { kind: 'error' })),
});
function onReminderFired(r) {
  const what = r.title || stem(r.rel);
  toast(tr('app.reminder-toast', { what, when: reminderWhen(r) }), { action: [tr('app.open'), () => openFile(r.rel, { line: r.line })] });
  remindersSoon();
}
function showTag(tag) {
  const si = $('#sidebar-search'); si.value = '#' + tag.replace(/^#/, '');
  if (app.dataset.sidebar !== 'open') toggleSidebar?.();
  runSearch(si.value); renderTags();
}
async function renameTagEverywhere(tag) {
  const to = await prompt({ title: tr('app.rename-tag-2', { tag }), label: tr('app.new-name'), value: tag, hint: tr('app.every-page-that-uses-it-is-updated-nes'), action: tr('app.rename-2') });
  const next = (to || '').trim().replace(/^#/, ''); if (!next || next === tag) return;
  if (!/^[\p{L}\p{N}_\-/]+$/u.test(next) || !/[\p{L}_]/u.test(next)) { toast(tr('app.a-tag-has-letters-numbers-or-and-at-le'), { kind: 'error' }); return; }
  const files = (await tagIndex()).filter((t) => t.tag.toLowerCase() === tag.toLowerCase() || t.tag.toLowerCase().startsWith(tag.toLowerCase() + '/')).flatMap((t) => t.files);
  let changed = 0;
  for (const f of [...new Set(files)]) {
    const t = tabOf(f); const before = t ? t.text : await folio.read(f).catch(() => null); if (before == null) continue;
    const after = renameTag(before, tag, next); if (after === before) continue;
    await folio.write(f, after); changed++;
    if (t) { if (t.text === t.saved) t.saved = after; t.text = after; if (f === S.active) { setActiveText(after); renderPreview(); renderOutline(); } }
  }
  tagCache.at = 0; await renderTags();
  if (/^#/.test($('#sidebar-search').value)) showTag(next);
  toast(changed ? `Renamed #${tag} to #${next} in ${changed} ${changed === 1 ? 'page' : 'pages'}.` : `No page uses #${tag}.`);
}
function mentionCtx() {
  if (!S.workspace || !S.active) return null;
  return {
    files: S.files, from: S.active, refName,
    headingsOf: async (p) => headings(await textOf(p)).map((h) => ({ text: h.text.replace(/[*_`]/g, ''), level: h.level })),
    blocksOf: async (p) => blockIds(await textOf(p)),
    tags: tagIndex,
    statuses: statusOptions(activeTab()?.text),
    createDoc: createDocHere,
    lang: () => locale(),
    dayLabel: (d) => formatDay(d, { style: 'relative', lang: locale() }),
  };
}
/* a day link ([[2026-11-21]]) opens that daily note in Journal/, made on first use */
async function openDailyNote(day) {
  const existing = resolveTarget(day, S.files, S.active || '');
  if (existing) return openRef(existing);
  const d = new Date(`${day}T12:00:00`);
  const t = listTemplates(S.files).find((x) => x.name.toLowerCase() === DAILY.toLowerCase());
  const text = t ? filled(await templateText(t), { title: day, now: d }).split(CURSOR).join('') : `# ${longDay(d)}\n\n`;
  const p = await folio.create(`${JOURNAL}/${day}.md`, text);
  await refreshTree(); openFile(p);
}
const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/* templates (D9): pages in Templates/ and the starters; filled with {{title}}, {{date}}… when used */
const communityText = new Map();
const templateText = async (t) => (t.path ? await textOf(t.path) : t.url ? communityText.get(t.url) ?? communityText.set(t.url, await folio.fetchTemplate(t.url)).get(t.url) : t.text);
/* a template ready to use: variables filled, its own `template:` description removed */
const filled = (raw, opts) => fillTemplate(withoutMeta(raw), opts);
/* a template with questions ({{ask:…}}) shows a short form first; null means the person cancelled */
async function askFilled(t, opts) {
  const raw = await templateText(t); const qs = askVars(withoutMeta(raw));
  if (!qs.length) return filled(raw, opts);
  const people = S.files.filter((f) => /^People\//.test(f)).map((f) => stem(f));
  const answers = await new Promise((resolve) => {
    const d = $('#sheet-prompt'); d.classList.remove('sheet-small');
    const field = (q, i) =>
      `<div class="field"><label for="ask-${i}">${esc(q.label)}</label>${q.kind === 'long' ? `<textarea class="input" id="ask-${i}" rows="3" data-q="${esc(q.label)}"></textarea>` : `<input class="input" id="ask-${i}" data-q="${esc(q.label)}" type="${q.kind === 'date' ? 'date' : 'text'}" autocomplete="off"${q.kind === 'people' ? ' list="ask-people"' : ''}>`}</div>`;
    d.innerHTML = `<form method="dialog" class="prompt-form"><div class="sheet-head"><div><h2 id="prompt-title">${esc(t.name)}</h2><p>${tr('app.a-few-details-to-fill-in-you-can-leave')}</p></div></div>
      <div class="sheet-body">${qs.map(field).join('')}<datalist id="ask-people">${people.map((n) => `<option value="${esc(n)}">`).join('')}</datalist></div>
      <div class="sheet-foot"><button class="btn" type="button" data-cancel>${tr('app.cancel')}</button><button class="btn btn-primary" type="submit">${tr('app.create')}</button></div></form>`;
    const done = (v) => { d.close(); resolve(v); };
    d.querySelector('form').onsubmit = (e) => { e.preventDefault(); done(Object.fromEntries([...d.querySelectorAll('[data-q]')].map((i) => [i.dataset.q, i.value.trim()]))); };
    d.querySelector('[data-cancel]').onclick = () => done(null); d.oncancel = () => resolve(null);
    d.showModal(); d.querySelector('[data-q]').focus();
  });
  return answers ? filled(raw, { ...opts, answers }) : null;
}
function pickTemplate({ title = tr('app.insert-template'), note = tr('app.template-note'), action = tr('app.insert') } = {}) {
  return new Promise((resolve) => {
    const d = $('#sheet-prompt'); const list = listTemplates(S.files);
    d.innerHTML = `<form method="dialog" class="prompt-form tpl-form">
      <div class="sheet-head"><div><h2 id="prompt-title">${esc(title)}</h2><p>${esc(note)} Your own templates are the pages in <b>${TEMPLATE_DIR}/</b>.</p></div></div>
      <div class="sheet-body"><fieldset class="tpl-list"><legend class="visually-hidden">${tr('app.template')}</legend>
        ${list.map((t, i) => `<label class="tpl-card"><input type="radio" name="tpl" value="${i}"${i === 0 ? ' checked' : ''}><span class="tpl-name">${esc(t.name)}</span><span class="tpl-desc">${esc(t.starter ? t.desc : t.path)}</span>${t.starter ? '<span class="tpl-badge">' + tr('app.starter') + '</span>' : ''}</label>`).join('')}
      </fieldset></div>
      <div class="sheet-foot"><button class="btn" type="button" data-edit>${tr('app.all-templates')}</button><span class="rb-spacer"></span><button class="btn" type="button" data-cancel>${tr('app.cancel')}</button><button class="btn btn-primary" type="submit">${esc(action)}</button></div></form>`;
    const done = (v) => { d.close(); resolve(v); };
    d.querySelector('form').onsubmit = (e) => { e.preventDefault(); done(list[+d.querySelector('[name=tpl]:checked').value]); };
    d.querySelector('[data-cancel]').onclick = () => done(null);
    d.querySelector('[data-edit]').onclick = () => { done(null); templateGallery('insert'); };
    d.addEventListener('dblclick', (e) => { const c = e.target.closest('.tpl-card'); if (c) { c.querySelector('input').checked = true; d.querySelector('form').requestSubmit(); } }, { once: true });
    d.oncancel = () => resolve(null);
    d.showModal(); d.querySelector('[name=tpl]:checked')?.focus();
  });
}
async function applyTemplate(t, pos = null) {
  if (!t || curType() !== 'md') return;
  if (isLocked(S.active)) { toast(tr('app.this-page-is-locked'), { kind: 'error' }); return; }
  const text = await askFilled(t, { title: stem(S.active || 'Untitled') }); if (text == null) return;
  rememberTemplate(t);
  if (isRich()) { rich.insertTemplate(text, pos); return; }
  const tab = activeTab(); const { fm, body } = splitTemplate(text);
  if (fm) { const cur = /^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(tab.text)?.[0] || ''; const merged = mergeProps(cur, fm); if (merged !== cur) editor.setDoc(merged + tab.text.slice(cur.length), { keepHistory: true }); }
  editor.insert(intoPage(body).split(CURSOR).join(''));
}
async function insertTemplateCmd() { return templateGallery(curType() === 'md' && S.active ? 'insert' : 'new'); }

/* ---------- the template gallery (Confluence, Notion) ---------- */
async function templateItems() {
  const metas = {};
  for (const f of S.files.filter((x) => x.startsWith(TEMPLATE_DIR + '/') && /\.(md|markdown)$/i.test(x))) metas[f] = templateMeta(await textOf(f));
  return listTemplates(S.files, metas);
}
function rememberTemplate(t) { if (!t?.id) return; const r = [t.id, ...(S.settings.templateRecent || []).filter((x) => x !== t.id)].slice(0, 12); saveSetting({ templateRecent: r }); }
const freeTemplatePath = (name, folder = TEMPLATE_DIR) => { const base0 = templateFileName(name); let p = `${folder}/${base0}.md`, n = 1; while (S.files.includes(p)) p = `${folder}/${base0} ${++n}.md`; return p; };
async function writeTemplate(name, text) { const p = freeTemplatePath(name); await folio.create(p, text); S.expanded.add(TEMPLATE_DIR); await refreshTree(); return p; }
async function newPageFromTemplate(t, name) {
  if (!S.workspace) return chooseFolder();
  const folder = S.active && !S.active.startsWith(TEMPLATE_DIR + '/') ? dirOf(S.active) : '';
  let title = templateFileName(name || t.name), file = (folder ? folder + '/' : '') + title + '.md', n = 1;
  while (S.files.includes(file)) file = (folder ? folder + '/' : '') + `${title} ${++n}.md`;
  title = stem(file);
  const text0 = await askFilled(t, { title }); if (text0 == null) return;
  const text = text0.split(CURSOR).join('');
  const p = await folio.create(file, text); rememberTemplate(t);
  if (folder) S.expanded.add(folder); await refreshTree(); await openFile(p);
}
async function templateGallery(mode = 'insert') {
  if (!S.workspace) return chooseFolder();
  const page = mode === 'insert' && curType() === 'md' && S.active && !S.active.startsWith(TEMPLATE_DIR + '/') ? stem(S.active) : '';
  return openGallery($('#sheet-gallery'), {
    mode: page ? 'insert' : 'new',
    page,
    icons,
    items: templateItems,
    community: async () => {
      const url = S.settings.templateGallery;
      try {
        return { items: communityItems(JSON.parse(await folio.fetchTemplate(url)), url) };
      } catch (e) {
        return { items: null, error: e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') };
      }
    },
    text: templateText,
    preview: async (raw, t) => {
      const text = filled(raw, { title: page || t.name, keepAsk: true })
        .split(CURSOR)
        .join('');
      const { body } = splitTemplate(text);
      return { text, html: render(page ? intoPage(body) : body) };
    },
    favs: S.settings.templateFavs || [],
    recent: S.settings.templateRecent || [],
    setFavs: (ids) => saveSetting({ templateFavs: ids }),
    use: async (t, { as, name }) => {
      try {
        if (as === 'here') await applyTemplate(t);
        else await newPageFromTemplate(t, name);
      } catch (e) {
        toast(e.message, { kind: 'error' });
      }
    },
    save: async (t) => {
      try {
        const raw = await templateText(t);
        const p = await writeTemplate(t.name, setMeta(raw, { description: t.desc, category: t.category, icon: t.icon, ...(t.url ? { source: t.url } : {}) }));
        toast(tr('app.saved-to-p-edit-it-there-it-is-yours-n', { p }));
        return p;
      } catch (e) {
        toast(e.message, { kind: 'error' });
        return null;
      }
    },
    edit: (t) => openFile(t.path),
    remove: async (t) => {
      if (
        !(await confirmSheet({
          title: tr('app.delete-the-template-name', { name: t.name }),
          body: tr('app.it-moves-to-the-trash-pages-made-from'),
          action: tr('app.delete'),
          danger: true,
        }))
      )
        return false;
      await folio.trash(t.path);
      await refreshTree();
      return true;
    },
    rename: async (t) => {
      const name = await prompt({ title: tr('app.rename-template'), label: tr('app.name'), value: t.name, action: tr('app.rename-2') });
      if (!name || name === t.name) return null;
      const to = `${dirOf(t.path)}/${templateFileName(name)}.md`;
      await movePath(t.path, to, false);
      return to;
    },
    setCategory: async (t) => {
      const cat = await prompt({
        title: tr('app.category'),
        label: tr('app.category'),
        value: t.category,
        hint: tr('app.for-example-meetings-planning-product'),
        action: tr('app.save'),
      });
      if (!cat) return false;
      const text = await textOf(t.path);
      await folio.write(t.path, setMeta(text, { category: cat.trim() }));
      const tab = tabOf(t.path);
      if (tab) {
        tab.text = tab.saved = setMeta(text, { category: cat.trim() });
      }
      return true;
    },
    duplicate: async (t) => writeTemplate(`${t.name} copy`, await templateText(t)),
    create: async () => {
      const p = await writeTemplate(
        'New template',
        setMeta('# {{title}}\n\n{{cursor}}\n', { description: tr('app.what-this-template-is-for'), category: 'General' }),
      );
      await openFile(p);
      toast(tr('app.a-template-is-a-page-write-it-as-you-w', { title: '{{title}}', date: '{{date}}', cursor: '{{cursor}}' }));
    },
    saveCurrent: async () => {
      const tab = activeTab();
      const p = await writeTemplate(stem(S.active), setMeta(tab.text, { description: '', category: 'General' }));
      toast(tr('app.saved-as-a-template-p', { p }));
    },
    importFiles: async () => {
      const list = await folio.importTemplateFiles();
      for (const f of list) await writeTemplate(f.name, Object.keys(templateMeta(f.text)).length ? f.text : setMeta(f.text, { category: 'Imported' }));
      if (list.length) toast(tr('app.imported-length-templates', { n: list.length }));
      return list.length;
    },
    importLink: async () => {
      const url = await prompt({
        title: tr('app.import-a-template-from-a-link'),
        label: tr('app.link-to-a-markdown-file'),
        value: 'https://',
        hint: tr('app.a-raw-md-file-for-example-from-github'),
        action: tr('app.import-2'),
      });
      if (!url || url === 'https://') return null;
      try {
        const text = await folio.fetchTemplate(url.trim());
        const name =
          templateMeta(text).name ||
          /^#\s+(.+)$/m
            .exec(withoutMeta(text))?.[1]
            ?.replace(/\{\{[^}]*\}\}/g, '')
            .trim() ||
          decodeURIComponent(
            url
              .split('/')
              .pop()
              .replace(/\.(md|markdown|txt)$/i, ''),
          ) ||
          'Imported template';
        const p = await writeTemplate(name, Object.keys(templateMeta(text)).length ? text : setMeta(text, { category: 'Imported', source: url.trim() }));
        toast(tr('app.imported-p', { p }));
        return p;
      } catch (e) {
        toast(e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), { kind: 'error' });
        return null;
      }
    },
    menu: (anchor, items) => popupMenu(anchor, items, { label: tr('app.template-actions') }),
  });
}
async function insertTemplateButton() {
  const t = await pickTemplate({ title: tr('app.template-button'), note: tr('app.a-button-in-the-page-that-inserts-this'), action: tr('app.add-button') }); if (!t) return;
  const src = buttonSource({ label: tr('app.new-tolowercase', { toLowerCase: t.name.toLowerCase() }), template: t.name });
  if (isRich()) rich.insertTemplate(src); else editor.insert(`\n${src}\n`);
}
async function runTemplateButton(b, pos) {
  const t = listTemplates(S.files).find((x) => x.name.toLowerCase() === (b.template || '').toLowerCase());
  if (!t) { toast(tr('app.no-template-called-template-templates', { template: b.template, TEMPLATE_DIR }), { kind: 'error' }); return; }
  applyTemplate(t, pos);
}
/* the card shown when you rest the pointer on a link: the start of the target, or the section it points at */
/* Peek (Notion's side peek): Shift-click a page link to read that page in a panel beside this one; Open makes it the
   current page, Escape or Close puts the panel away. Read-only: drawn like the Read view. */
let peekFor = null, peekOpener = null;
/* the open comments of the workspace (Notion's comment list): a panel beside the page, one row per unresolved thread */
async function openCommentsPanel() {
  if (!S.workspace) return;
  const list = await folio.openComments(S.files.filter((f) => docType(f) === 'md')).catch(() => []);
  let panel = $('#open-comments');
  if (!panel) {
    panel = document.createElement('aside'); panel.id = 'open-comments'; panel.className = 'peek'; panel.tabIndex = -1; panel.setAttribute('aria-label', tr('app.open-comments'));
    document.body.append(panel);
    panel.addEventListener('click', (e) => {
      const b = e.target.closest('[data-oc]');
      if (!b) return;
      if (b.dataset.oc === 'close') {
        panel.hidden = true;
        panel.__opener?.focus?.();
        return;
      }
      panel.hidden = true;
      openFile(b.dataset.oc)
        .then(() => $('#dock-tab-review')?.click())
        .catch((err) => toast(err.message, { kind: 'error' }));
    });
    panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); panel.hidden = true; panel.__opener?.focus?.(); } });
  }
  panel.innerHTML = `<div class="peek-head"><span class="peek-title">${esc(tr('app.open-comments'))} · ${list.length}</span><button type="button" class="icon-btn" data-oc="close" aria-label="${esc(tr('app.close'))}">${icons.close}</button></div>
    <div class="peek-body oc-list">${list.length ? list.map((c) => `<button type="button" class="oc-row" data-oc="${esc(c.path)}"><span class="oc-page">${esc(stem(c.path))}${c.page ? ` · ${esc(tr('app.open-comments-page'))}` : ''}</span>${c.quote ? `<span class="oc-quote">${esc(c.quote.slice(0, 80))}</span>` : ''}<span class="oc-text"><b>${esc(c.author || '')}</b> ${esc(c.text.slice(0, 160))}</span>${c.replies ? `<span class="oc-meta">${esc(tr('app.open-comments-replies', { n: c.replies }))}</span>` : ''}</button>`).join('') : `<p class="oc-none">${esc(tr('app.open-comments-none'))}</p>`}</div>`;
  panel.__opener = document.activeElement; panel.hidden = false; panel.focus(); // focus goes back there when it closes
}
async function peekPage(name) {
  const { target } = parseRef(name); const path = resolveTarget(target, S.files, S.active || '');
  if (!path || docType(path) !== 'md') return path ? openRef(path, parseRef(name).part) : null;
  let panel = $('#peek');
  if (!panel) {
    panel = document.createElement('aside'); panel.id = 'peek'; panel.className = 'peek'; panel.tabIndex = -1;
    panel.innerHTML = `<div class="peek-head"><span class="peek-title"></span><button type="button" class="btn btn-quiet" data-peek="open">${esc(tr('app.open'))}</button><button type="button" class="icon-btn" data-peek="close" aria-label="${esc(tr('app.close'))}">${icons.close}</button></div><div class="peek-body prose"></div>`;
    document.body.append(panel);
    panel.addEventListener('click', (e) => { const a = e.target.closest('[data-peek]')?.dataset.peek; if (a === 'close') closePeek(); if (a === 'open') { const p = peekFor; closePeek(); openFile(p); } });
    panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); closePeek(); } });
  }
  peekFor = path; peekOpener = document.activeElement;
  panel.setAttribute('aria-label', tr('app.peek-label', { name: stem(path) }));
  panel.querySelector('.peek-title').textContent = stem(path);
  const text = (await textOf(path)).replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').slice(0, 200000);
  if (peekFor !== path) return;
  const body = panel.querySelector('.peek-body'); body.innerHTML = render(text); hydrateBreadcrumbs(body, path);
  for (const img of body.querySelectorAll('img')) { const s = document.createElement('span'); s.className = 'peek-img'; s.textContent = img.alt || tr('app.peek-picture'); img.replaceWith(s); } // pictures are not loaded here (paths are relative to that page; web pictures need consent)
  panel.hidden = false; panel.focus();
}
function closePeek() { const p = $('#peek'); if (!p || p.hidden) return; p.hidden = true; peekFor = null; peekOpener?.focus?.(); }
async function previewHtml(name) {
  const { target, part } = parseRef(name);
  const path = resolveTarget(target, S.files, S.active || '');
  if (!path) return null;
  const kind = docKind(path);
  const title = `<p class="rich-hover-title">${esc(stem(path))}${kind === 'page' ? '' : ` <span>${esc(kind)}</span>`}</p>`;
  if (kind !== 'page') { // a sheet range, a slide or a board shows what it holds, not just its name (#501)
    try {
      const r = await resolveRef(name.replace(/\|.*$/, ''), refEnv());
      if (r.kind === 'slides' && r.size) {
        const w = 340,
          k = w / r.size[0];
        return `<div class="rich-embed-ref"><span class="ref-slide" style="width:${w}px;height:${Math.round(r.size[1] * k)}px"><span class="sl-scale" style="transform:scale(${k})">${r.html}</span></span></div>`;
      } // the slide at preview width, as in the Read view
      if (r.html) return `<div class="rich-embed-ref">${r.html}</div>`;
    } catch {
      /* the title below says what it is */
    }
    return title;
  }
  let text = (await textOf(path)).replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
  const lines = text.split('\n');
  let from = 0, to = lines.length;
  if (part.startsWith('^')) { const i = lines.findIndex((l) => l.trimEnd().endsWith(' ' + part)); if (i >= 0) { from = i; to = i + 1; } }
  else if (part) {
    const i = lines.findIndex((l) => /^#{1,6}\s/.test(l) && l.replace(/^#{1,6}\s+/, '').replace(/[*_`]/g, '').trim().toLowerCase() === part.toLowerCase());
    if (i >= 0) { const lvl = lines[i].match(/^#+/)[0].length; from = i; to = lines.findIndex((l, k) => k > i && /^#{1,6}\s/.test(l) && l.match(/^#+/)[0].length <= lvl); if (to < 0) to = lines.length; }
  }
  const snippet = lines.slice(from, Math.min(to, from + 14)).join('\n').slice(0, 700).trim();
  return snippet ? title + render(snippet) : title;
}

/* ============ outline ============ */
let currentHeads = [], outlineFolded = new Set(), outlineFor = null;
function renderOutline() {
  const t = activeTab();
  if (t?.path !== outlineFor) { outlineFolded = new Set(); outlineFor = t?.path; }
  currentHeads = t ? headings(t.text) : [];
  $('#outline-list').innerHTML = currentHeads.length
    ? currentHeads.map((h, i) => {
      const kids = currentHeads[i + 1] && currentHeads[i + 1].level > h.level;
      const hidden = currentHeads.some((p, k) => k < i && outlineFolded.has(k) && p.level < h.level && !currentHeads.slice(k + 1, i).some((q) => q.level <= p.level));
      return `<li${hidden ? ' hidden' : ''}>${kids ? `<button type="button" class="outline-fold" data-fold="${i}" aria-expanded="${!outlineFolded.has(i)}" aria-label="${esc(tr(outlineFolded.has(i) ? 'app.show-headings-under' : 'app.hide-headings-under', { text: h.text }))}">${icons.chevron}</button>` : ''}<a href="#" draggable="true" data-line="${h.line}" data-i="${i}" style="--lvl:${Math.min(h.level, 4)}" title="${tr('app.drag-to-move-this-section-alt-shift-ar')}">${esc(h.text)}</a></li>`;
    }).join('')
    : '<li class="outline-empty">' + tr('app.headings-appear-here-as-you-write-them') + '</li>';
  markOutlineCurrent();
  if (activeTab()?.path !== blPath) renderBacklinks();
}
let blSeq = 0, blPath = null;
/* Settings → Backlinks on the page: expanded | count (default) | off */
const pageBacklinkMode = () => (['expanded', 'count', 'off'].includes(S.settings.pageBacklinks) ? S.settings.pageBacklinks : 'count');
/** one row per page that links here (the dock lists every reference; the page shows pages) */
function dedupeBacklinks(bl) { const seen = new Map(); for (const b of bl) if (b.path !== S.active && !seen.has(b.path)) seen.set(b.path, { path: b.path, name: stem(b.path), line: b.line, ref: b.ref }); return [...seen.values()]; }
const backlinksSoon = debounce(() => renderBacklinks(), 600);
async function renderBacklinks() {
  const t = activeTab(); const seq = ++blSeq; if (!t) return;
  if (blPath !== t.path) rich?.setBacklinks?.(null); // the last page's list never shows on this one while the new one loads
  blPath = t.path;
  const [bl, broken, mentions] = await Promise.all([folio.backlinks(t.path).catch(() => []), folio.brokenLinks(t.path).catch(() => []), folio.unlinked(t.path).catch(() => [])]);
  if (seq !== blSeq) return;
  renderUnlinked(mentions);
  const kindLabel = { link: 'link', value: 'value', embed: 'embed' };
  $('#backlinks').innerHTML = bl.length
    ? bl
        .map(
          (b) =>
            `<li><a href="#" data-bl="${esc(b.path)}" data-bl-line="${b.line}" title="${esc(b.text)}"><span class="bl-name">${esc(stem(b.path))}</span><span class="bl-kind">${kindLabel[b.kind] || b.kind}</span><span class="bl-ref">${esc(b.ref)}</span></a></li>`,
        )
        .join('')
    : '<li class="outline-empty">' + tr('app.no-other-document-links-here-yet') + '</li>';
  const st = $('#st-links'); st.hidden = !bl.length && !broken.length;
  st.textContent = [bl.length ? `${bl.length} ${bl.length === 1 ? 'link' : 'links'} here` : '', broken.length ? `${broken.length} broken` : ''].filter(Boolean).join(' · ');
  st.onclick = () => showMenu(st, [
    ...(bl.length ? [{ head: tr('app.linked-from') }, ...bl.map((b) => ({ label: `${stem(b.path)}: ${b.ref}`, run: () => openFile(b.path, { line: b.line }) }))] : []),
    ...(broken.length ? [{ head: tr('app.broken-references-here') }, ...broken.map((b) => ({ label: tr('app.line-line-ref', { line: b.line, ref: b.ref }), run: () => openFile(t.path, { line: b.line }) }))] : []),
  ]);
  if (richTab === t) rich?.setBacklinks?.(dedupeBacklinks(bl), pageBacklinkMode());
  const box = $('#broken-links'); box.hidden = !broken.length;
  box.innerHTML = broken.length
    ? `<b>${tr('app.broken-references', { n: broken.length })}</b>${broken
        .map((b) => {
          const nm = /^\[\[([^\]|#]+)\]\]$/.exec(b.ref)?.[1]?.trim();
          return `<span class="broken-row"><a href="#" data-bl="${esc(t.path)}" data-bl-line="${b.line}">${esc(tr('app.line-line-ref', { line: b.line, ref: b.ref }))}</a>${nm && !/\.\w{2,5}$/.test(nm) ? `<button type="button" class="btn btn-quiet" data-create-page="${esc(nm)}">${tr('app.create-page')}</button>` : ''}</span>`;
        })
        .join('')}`
    : '';
}
/* unlinked mentions: the name of this page written without a link, with a one-click "Link" (Obsidian, Notion) */
function renderUnlinked(list) {
  const ul = $('#unlinked'), head = $('#unlinked-head');
  head.hidden = ul.hidden = !list.length;
  ul.innerHTML = (list.length > 1 ? `<li class="unlinked-all"><button type="button" class="btn btn-quiet" data-link-all>${esc(tr('links.linkAll', { n: list.length }))}</button></li>` : '') + list.slice(0, 50).map((m, i) => {
    const t = m.text, k = t.toLowerCase().indexOf(m.match.toLowerCase());
    const snip = k < 0 ? esc(t) : `${esc(t.slice(0, k))}<mark>${esc(t.slice(k, k + m.match.length))}</mark>${esc(t.slice(k + m.match.length))}`;
    return `<li class="unlinked-row"><a href="#" data-bl="${esc(m.path)}" data-bl-line="${m.line}" title="${esc(m.path)}"><span class="bl-name">${esc(stem(m.path))}</span><span class="bl-ref unlinked-snip">${snip}</span></a><button type="button" class="btn btn-quiet" data-link-mention="${i}" aria-label="Link this mention in ${esc(stem(m.path))}">${tr('app.link')}</button></li>`;
  }).join('');
  ul._list = list;
}
async function linkOneMention(m) {
  const tab = tabOf(m.path);
  const text = tab ? tab.text : await folio.read(m.path);
  const hit = findMentions(text, m.name).find((x) => x.start === m.start) || findMentions(text, m.name).find((x) => x.line === m.line);
  if (!hit) { toast(tr('app.that-mention-changed-refreshing')); return renderBacklinks(); }
  const next = linkMention(text, hit, m.name);
  if (tab) { tab.text = next; if (S.active === tab.path) setActiveText(next); await saveTab(tab); }
  else await folio.write(m.path, next);
  toast(tr('app.linked-name-in-path', { name: m.name, path: stem(m.path) }), { action: [tr('app.undo'), async () => { if (tab) { tab.text = text; if (S.active === tab.path) setActiveText(text); await saveTab(tab); } else await folio.write(m.path, text); renderBacklinks(); }] });
  renderBacklinks();
}
/* Link all: every mention of this page's name, in every document, one undoable step */
async function linkAllMentionsNow(list) {
  const name = list[0].name, before = new Map(); let total = 0;
  for (const path of new Set(list.map((m) => m.path))) {
    const tab = tabOf(path), text = tab ? tab.text : await folio.read(path);
    const r = linkAllMentions(text, name); if (!r.count) continue;
    before.set(path, text); total += r.count;
    if (tab) { tab.text = r.text; if (S.active === tab.path) setActiveText(r.text); await saveTab(tab); } else await folio.write(path, r.text);
  }
  const restore = async () => { for (const [path, text] of before) { const tab = tabOf(path); if (tab) { tab.text = text; if (S.active === tab.path) setActiveText(text); await saveTab(tab); } else await folio.write(path, text); } renderBacklinks(); };
  toast(tr('links.linked', { n: total, name }), { action: [tr('links.undo'), restore] });
  renderBacklinks();
}
$('#unlinked').addEventListener('click', (e) => {
  if (e.target.closest('[data-link-all]')) {
    e.preventDefault();
    return linkAllMentionsNow($('#unlinked')._list);
  }
  const b = e.target.closest('[data-link-mention]');
  if (b) {
    e.preventDefault();
    linkOneMention($('#unlinked')._list[Number(b.dataset.linkMention)]);
  }
});
$('#broken-links').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-create-page]'); if (!b) return; e.preventDefault();
  try { const p = await folio.create(b.dataset.createPage + '.md', `# ${b.dataset.createPage}\n\n`); await refreshTree(); toast(tr('app.created-p', { p })); renderBacklinks(); } catch (er) { toast(er.message, { kind: 'error' }); }
});
$('#outline-list').addEventListener('contextmenu', (e) => {
  const a = e.target.closest('a[data-i]'); if (!a || curType() !== 'md') return; e.preventDefault();
  const h = currentHeads[Number(a.dataset.i)]; const part = h.text.replace(/[*_`]/g, '');
  const i = Number(a.dataset.i);
  showMenu(null, [
    { label: tr('app.promote-one-level-up'), disabled: h.level <= 1, run: () => shiftSectionAt(i, -1) }, { label: tr('app.demote-one-level-down'), disabled: h.level >= 6, run: () => shiftSectionAt(i, 1) },
    { label: tr('app.move-section-up'), run: () => { let k = i - 1; while (k >= 0 && currentHeads[k].level > h.level) k--; if (k >= 0) moveSectionTo(i, k); } },
    { label: tr('app.move-section-to-the-end'), run: () => moveSectionTo(i, -1) },
    '-',
    { label: tr('app.copy-link-to-this-section'), run: () => copyRef(S.active, part, 'link') }, { label: tr('app.copy-embed-reference'), run: () => copyRef(S.active, part, 'embed') }], { x: e.clientX, y: e.clientY });
});
events.on('click', '[data-bl]', (e, a) => {
  e.preventDefault();
  openFile(a.dataset.bl, { line: Number(a.dataset.blLine) });
});
/* sections from the outline: drag a heading to move it with everything under it; promote and demote (Word) */
function moveSectionTo(from, before) {
  if (curType() !== 'md' || from === before) return;
  if (isRich()) { rich.moveSection(from, before); return; }
  const t = activeTab(); const h = currentHeads[from], b = before < 0 ? null : currentHeads[before];
  const next = moveSection(t.text, h.line, b ? b.line : -1); if (next !== t.text) editor.setDoc(next, { keepHistory: true });
}
function shiftSectionAt(i, delta) {
  if (curType() !== 'md') return;
  if (isRich()) { rich.shiftSection(i, delta); return; }
  const t = activeTab(); const next = shiftSection(t.text, currentHeads[i].line, delta); if (next !== t.text) editor.setDoc(next, { keepHistory: true });
}
{
  const list = $('#outline-list'); let dragI = null;
  list.addEventListener('dragstart', (e) => { const a = e.target.closest('a[data-i]'); if (!a || curType() !== 'md') return; dragI = +a.dataset.i; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', a.textContent); a.classList.add('is-dragging'); });
  const clear = () => list.querySelectorAll('.drop-before, .drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after'));
  list.addEventListener('dragover', (e) => {
    if (dragI == null) return; const a = e.target.closest('a[data-i]'); if (!a) return; e.preventDefault(); clear();
    const r = a.getBoundingClientRect(); a.classList.add(e.clientY < r.top + r.height / 2 ? 'drop-before' : 'drop-after');
  });
  list.addEventListener('dragleave', (e) => { if (!list.contains(e.relatedTarget)) clear(); });
  list.addEventListener('drop', (e) => {
    const a = e.target.closest('a[data-i]'); if (dragI == null || !a) return; e.preventDefault();
    const i = +a.dataset.i; const after = a.classList.contains('drop-after'); clear();
    // dropping after a heading puts the section after that heading's whole section
    let before = i;
    if (after) { const lvl = currentHeads[i].level; const k = currentHeads.findIndex((h, j) => j > i && h.level <= lvl); before = k < 0 ? -1 : k; }
    moveSectionTo(dragI, before); dragI = null;
  });
  list.addEventListener('dragend', () => { dragI = null; clear(); list.querySelectorAll('.is-dragging').forEach((x) => x.classList.remove('is-dragging')); });
  list.addEventListener('keydown', (e) => {
    const a = e.target.closest('a[data-i]'); if (!a || !e.altKey || !e.shiftKey) return; const i = +a.dataset.i;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); shiftSectionAt(i, e.key === 'ArrowLeft' ? -1 : 1); }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault(); const lvl = currentHeads[i].level;
      if (e.key === 'ArrowUp') { let k = i - 1; while (k >= 0 && currentHeads[k].level > lvl) k--; if (k >= 0) moveSectionTo(i, k); }
      else { const n = currentHeads.findIndex((h, j) => j > i && h.level <= lvl); if (n >= 0) { const m = currentHeads.findIndex((h, j) => j > n && h.level <= currentHeads[n].level); moveSectionTo(i, m < 0 ? -1 : m); } }
    }
    setTimeout(() => $(`#outline-list a[data-i="${Math.min(i, currentHeads.length - 1)}"]`)?.focus(), 400);
  });
  list.addEventListener('click', (e) => { const f = e.target.closest('[data-fold]'); if (!f) return; e.preventDefault(); const i = +f.dataset.fold; outlineFolded.has(i) ? outlineFolded.delete(i) : outlineFolded.add(i); renderOutline(); });
}
function markOutlineCurrent(line) {
  if (curType() !== 'md') return;
  if (isRich() && line == null) { const c = rich.currentHeading(); $$('#outline-list a').forEach((a) => a.setAttribute('aria-current', String(Number(a.dataset.i) === c))); return; }
  const l = line ?? (app.dataset.modeView === 'preview' ? previewTopLine() : editor.topLine() - 1);
  let cur = -1; currentHeads.forEach((h, i) => { if (h.line <= l + 1) cur = i; });
  $$('#outline-list a').forEach((a) => a.setAttribute('aria-current', String(Number(a.dataset.i) === cur)));
}

/* ============ scroll sync ============ */
let syncLock = 0;
function syncFromEditor() {
  if (curType() !== 'md') { if (app.dataset.modeView === 'split') curSurface()?.selectAtLine?.(S.cursor.line); return; }
  markOutlineCurrent();
  if (app.dataset.modeView !== 'split' || Date.now() < syncLock) return;
  const line = editor.topLine() - 1;
  const els = $$('#preview [data-line]');
  let target = null;
  for (const el of els) { if (Number(el.dataset.line) <= line) target = el; else break; }
  const pane = $('#pane-preview');
  syncLock = Date.now() + 80;
  if (!target || line <= 0) { pane.scrollTop = 0; return; }
  const start = Number(target.dataset.line), end = Number(target.dataset.lineEnd || start + 1);
  const frac = Math.min(1, (line - start) / Math.max(1, end - start));
  pane.scrollTop = target.offsetTop - 24 + target.offsetHeight * frac;
}
function previewTopLine() {
  const pane = $('#pane-preview'); let line = 0;
  for (const el of $$('#preview [data-line]')) { if (el.offsetTop - pane.scrollTop < 40) line = Number(el.dataset.line); else break; }
  return line;
}
$('#pane-preview').addEventListener('scroll', () => {
  markOutlineCurrent();
  if (app.dataset.modeView !== 'split' || Date.now() < syncLock) return;
  syncLock = Date.now() + 80;
  editor.scrollToLine(previewTopLine() + 1);
}, { passive: true });

/* ============ status ============ */
/* a new, empty page offers a start (Notion): a few templates, the gallery, an import */
let startEl = null;
/* sits under the last block of the page (the editor stretches to fill the sheet, so it cannot simply follow it) */
function placeStart() {
  const pm = rich.editor.view.dom, last = pm.lastElementChild, pageEl = startEl.parentElement; if (!last) return;
  startEl.style.top = `${Math.round(last.getBoundingClientRect().bottom - pageEl.getBoundingClientRect().top + 16)}px`;
}
const emptyPage = (text) => !/\S/.test(text.replace(/^---[\s\S]*?\n---[ \t]*(?:\n|$)/, '').replace(/^#{1,6}[ \t].*$/m, ''));
function updateStart() {
  const t = activeTab();
  const on = !!t && curType() === 'md' && isRich() && S.workspace && !t.path.startsWith(TEMPLATE_DIR + '/') && emptyPage(t.text);
  if (!on) { if (startEl) startEl.hidden = true; return; }
  if (!startEl) {
    startEl = document.createElement('div'); startEl.className = 'start-with'; startEl.setAttribute('role', 'group'); startEl.setAttribute('aria-label', tr('app.start-with'));
    $('#pane-rich .rich-page').append(startEl);
    startEl.addEventListener('click', (e) => {
      const b = e.target.closest('[data-start]'); if (!b) return;
      const k = b.dataset.start;
      if (k === 'empty') { rich.focus?.(); rich.editor.commands.focus('end'); }
      else if (k === 'gallery') templateGallery('insert');
      else if (k === 'import') importDocument();
      else { const tpl = listTemplates(S.files).find((x) => x.id === k); if (tpl) applyTemplate(tpl); }
    });
  }
  const all = listTemplates(S.files), recent = (S.settings.templateRecent || []);
  const byId = (id) => all.find((x) => x.id === id || x.name === id);
  const picks = []; for (const id of [...recent, ...all.filter((x) => x.source === 'mine').map((x) => x.id), 'Meeting notes', 'Project brief', 'Decision log', 'Status report']) { const x = byId(id); if (x && !picks.includes(x)) picks.push(x); if (picks.length === 4) break; }
  startEl.hidden = false; placeStart();
  const sig = picks.map((x) => x.id).join('|'); if (startEl.dataset.sig === sig) return; startEl.dataset.sig = sig;
  startEl.innerHTML = `<p class="start-title">${tr('app.start-with')}</p><div class="start-grid">
    <button type="button" class="start-card" data-start="empty">${icons.file || ''}<span class="start-name">${tr('app.empty-page')}</span><span class="start-sub">${tr('app.just-start-writing')}</span></button>
    ${picks.map((x) => `<button type="button" class="start-card" data-start="${esc(x.id)}"><span class="start-glyph" aria-hidden="true">${esc(x.icon || '📄')}</span><span class="start-name">${esc(x.name)}</span><span class="start-sub">${esc(x.desc || x.category || '')}</span></button>`).join('')}
    <button type="button" class="start-card start-more" data-start="gallery">${icons.template || icons.plus || ''}<span class="start-name">${tr('app.all-templates')}</span><span class="start-sub">${tr('app.browse-the-gallery')}</span></button>
    <button type="button" class="start-card start-more" data-start="import">${icons.upload || icons.plus || ''}<span class="start-name">${tr('app.import')}</span><span class="start-sub">${tr('app.word-or-html')}</span></button></div>`;
}
function renderStatus() {
  renderStatusInner();
  for (const id of ['#st-path', '#st-words', '#st-time', '#st-cursor']) { const el = $(id); if (el) el.hidden = !el.textContent.trim(); } // #513: an empty item is not an 8x0 stop (and an empty button has no name)
}
function renderStatusInner() {
  renderPageHead();
  updateStart();
  if (app.dataset.dock === 'info') infoSoon();
  const t = activeTab();
  if (!t) { ['#st-path', '#st-words', '#st-time', '#st-cursor'].forEach((s) => ($(s).textContent = '')); return; }
  const words = (t.text.replace(/^---[\s\S]*?---/, '').replace(/```[\s\S]*?```/g, '').match(/[\p{L}\p{N}’'-]+/gu) || []).length;
  const fmt = new Intl.NumberFormat();
  $('#st-path').textContent = t.path;
  if (curType() !== 'md') { $('#st-words').textContent = S.surfaceStatus || ''; $('#st-time').textContent = ''; $('#st-cursor').textContent = app.dataset.modeView === 'visual' ? '' : tr('app.cursor-pos', { line: S.cursor.line, col: S.cursor.col }); return; }
  $('#st-words').textContent = tr('app.words', { n: words });
  $('#st-time').textContent = tr('app.min-read', { n: Math.max(1, Math.round(words / 230)) });
  $('#st-cursor').textContent = isRich() ? '' : S.cursor.selection ? tr('app.n-selected', { n: S.cursor.selection.length }) : tr('app.cursor-pos', { line: S.cursor.line, col: S.cursor.col });
  const st = isRich() ? S.richStats : null; const zoomEl = $('#st-zoom');
  if (st) {
    $('#st-words').textContent = st.selection ? tr('app.words-of', { n: st.selection.words, total: fmt.format(st.words) }) : tr('app.words', { n: st.words });
    $('#st-time').textContent = st.selection ? tr('app.chars-selected', { n: st.selection.chars }) : `${tr('app.chars', { n: st.chars })} · ${tr('app.min-read', { n: Math.max(1, Math.round(st.words / 230)) })}`;
    zoomEl.hidden = false; $('#st-zoom-val').textContent = `${Math.round(st.zoom * 100)}%`; $('#st-zoom-val').setAttribute('aria-label', tr('app.zoom-reset', { pct: Math.round(st.zoom * 100) }));
  } else zoomEl.hidden = true;
}

/* ============ empty states ============ */
function showEmpty(html) { const e = $('#empty-state'); e.innerHTML = `<div class="empty-inner">${html}</div>`; e.hidden = false; }
function hideEmpty() { $('#empty-state').hidden = true; }
function showWelcome() {
  S.workspace = null; S.tabs.forEach(forgetTab); S.tabs = []; S.active = null; applyAppMode();
  $('#workspace-name').textContent = tr('ui.no-folder');
  $('#tree').innerHTML = '<div class="side-empty">' + tr('app.open-a-folder-to-see-its-notes-here') + '</div>';
  renderTabs(); renderStatus(); hideAiBanner();
  const recent = (S.settings.recent || []).slice(0, 5);
  showEmpty(`
    <h1>${tr('app.open-a-folder-and-start-writing')}</h1>
    <p>${tr('app.folio-edits-plain-markdown-files-on-yo')}</p>
    <div class="empty-actions">
      <button class="btn btn-primary btn-lg" type="button" data-act="choose">${tr('app.open-folder')}</button>
      <button class="btn btn-lg" type="button" data-act="ai">${tr('app.connect-an-ai')}</button>
    </div>
    ${recent.length ? `<div class="recent"><h2>${tr('app.recent-folders')}</h2><ul class="recent-list">${recent.map((d) => `<li><button type="button" data-recent="${esc(d)}"><span class="recent-name">${esc(d.split(/[\\/]/).filter(Boolean).pop())}</span><span class="recent-path">${esc(d)}</span></button></li>`).join('')}</ul></div>` : ''}`);
}
function showNoNote() {
  hideAiBanner();
  const recentNotes = recents.list(100).filter((p) => S.files.includes(p)).slice(0, 6);
  $('#preview').innerHTML = ''; editor.setDoc(''); renderOutline(); renderStatus();
  showEmpty(`
    <h1>${tr('app.pick-a-note-or-start-a-new-one')}</h1>
    <p>${tr('app.everything-saves', { key: keyLabel('Mod+P') })}</p>
    <div class="empty-actions">
      <button class="btn btn-primary btn-lg" type="button" data-act="new">${tr('app.new-note-2')}</button>
      <button class="btn btn-lg" type="button" data-act="quick-open">${tr('app.quick-open')}</button>
    </div>
    <div class="empty-actions">
      <button class="btn btn-quiet" type="button" data-act="new-sheet">${tr('app.new-sheet')}</button>
      <button class="btn btn-quiet" type="button" data-act="new-slides">${tr('app.new-slides')}</button>
      <button class="btn btn-quiet" type="button" data-act="new-board">${tr('app.new-board')}</button>
    </div>
    ${recentNotes.length ? `<div class="recent"><h2>${tr('app.recent-notes')}</h2><ul class="recent-list">${recentNotes.map((f) => `<li><button type="button" data-open-file="${esc(f)}"><span class="recent-name">${esc(stem(f))}</span><span class="recent-path">${esc(dirOf(f) || '/')}</span></button></li>`).join('')}</ul></div>` : ''}`);
}

/* ============ new / rename / move / trash ============ */
async function newNote(folder = dirOf(S.active || ''), type, fromTemplate = false) {
  if (!S.workspace) return chooseFolder();
  const res = await newDocSheet({ folder, type, fromTemplate });
  if (!res) return;
  const { name } = res; type = res.type;
  const ext = type === 'md' ? '.md' : `.${type}.md`, typed = type === 'md' ? /\.(md|markdown|mdx|txt)$/i : new RegExp(`\\.${type}\\.md$`, 'i');
  const file = (folder ? folder + '/' : '') + (typed.test(name) ? name : name + ext);
  let tpl = null;
  if (type === 'slides') { tpl = await slideTemplateGallery({ mode: 'new' }); if (tpl == null) return; }
  try {
    const title = stem(file).replace(/\.slides$/i, '');
    const mdTpl = type === 'md' && res.template ? res.template : null;
    const asked = mdTpl ? await askFilled(mdTpl, { title }) : null; if (mdTpl && asked == null) return;
    let content = mdTpl ? asked.split(CURSOR).join('') : type === 'board' && res.kind && res.kind !== 'board' ? (await import('./board-diagram-core.js')).newDiagramDoc(res.kind, stem(file).replace(/\.board$/i, '')) : (NEW_CONTENT[type] || NEW_CONTENT.md)(stem(file));
    if (tpl && tpl !== 'blank') { const T = await import('./slides-templates.js'); await ensureTemplate(tpl); content = T.newDeckFrom(tpl, title); }
    const p = await folio.create(file, content);
    if (folder) S.expanded.add(folder);
    await refreshTree(); await openFile(p);
    let rec = null;
    actions.push({ scope: S.workspace, label: `created ${base(p)}`, undo: async () => { rec = await trashRaw(p); }, redo: async () => { await untrashRaw(rec); await openFile(p); } });
    updateHistoryButtons();
    if (type === 'md' && !isRich()) editor.view.dispatch({ selection: { anchor: editor.view.state.doc.length } });
  } catch (e) { toast(e.message, { kind: 'error' }); }
}
function newDocSheet({ folder, type = 'md', fromTemplate = false }) {
  return new Promise((resolve) => {
    const d = $('#sheet-prompt');
    const types = Object.keys(TYPE_INFO).filter((t) => t === 'md' || SURFACES[t]);
    d.innerHTML = `<form method="dialog">
      <div class="sheet-head"><div><h2 id="prompt-title">${tr('app.new-document')}</h2><p>${folder ? `In ${esc(folder)}` : 'At the top of the folder'}. Every type is a Markdown file your AI can read and edit.</p></div></div>
      <div class="sheet-body">
        <fieldset class="type-pick"><legend class="visually-hidden">${tr('app.type')}</legend>
          ${types.map((t) => `<label class="type-card"><input type="radio" name="type" value="${t}" ${t === type ? 'checked' : ''}><span class="type-icon">${typeIcon(t)}</span><span class="type-name">${tr(`app.type-${t}`)}</span><span class="type-desc">${tr(`app.typedesc-${t}`)}</span></label>`).join('')}
        </fieldset>
        <div class="field" style="margin-top:var(--space-md)"><label for="prompt-input">${tr('app.name')}</label>
          <input class="input" id="prompt-input" type="text" autocomplete="off" spellcheck="false" value="Untitled" required aria-describedby="prompt-help"><span class="field-help" id="prompt-help"></span></div>
        <div class="field new-kind" style="margin-top:var(--space-sm)" hidden><label for="new-kind">${tr('diagram.board-kind')}</label>
          <select class="rb-select" id="new-kind"><option value="board">${tr('diagram.kind-visual')}</option><option value="mermaid">${tr('diagram.kind-mermaid')}</option><option value="plantuml">${tr('diagram.kind-plantuml')}</option><option value="excalidraw">${tr('diagram.kind-excalidraw')}</option></select></div>
        <div class="field new-tpl" style="margin-top:var(--space-sm)"><label for="new-template">${tr('app.template')}</label>
          <select class="rb-select" id="new-template"><option value="">${tr('app.blank-page')}</option>${listTemplates(S.files)
            .map((t, i) => `<option value="${i}">${esc(t.name)}${t.starter ? ' (starter)' : ''}</option>`)
            .join('')}</select></div>
      </div>
      <div class="sheet-foot"><button class="btn" type="button" data-cancel>${tr('app.cancel')}</button><button class="btn btn-primary" type="submit">${tr('app.create')}</button></div></form>`;
    const input = $('#prompt-input', d);
    const done = (v) => { d.close(); resolve(v); };
    d.querySelector('form').onsubmit = (e) => {
      e.preventDefault();
      const v = input.value.trim();
      if (!v || /[\\:*?"<>|]/.test(v)) { $('#prompt-help', d).textContent = tr('app.bad-name'); $('#prompt-help', d).dataset.error = 'true'; input.focus(); return; }
      const tv = $('#new-template', d).value;
      done({ name: v, type: d.querySelector('input[name=type]:checked').value, kind: $('#new-kind', d).value, template: tv === '' ? null : listTemplates(S.files)[+tv] });
    };
    d.querySelector('[data-cancel]').onclick = () => done(null);
    d.oncancel = () => resolve(null);
    const tplField = $('.new-tpl', d), kindField = $('.new-kind', d), syncTpl = () => { const ty = d.querySelector('input[name=type]:checked').value; tplField.hidden = ty !== 'md'; kindField.hidden = ty !== 'board'; };
    d.querySelectorAll('input[name=type]').forEach((r) => r.addEventListener('change', syncTpl)); syncTpl();
    if (fromTemplate) { const sel = $('#new-template', d); sel.selectedIndex = Math.min(1, sel.options.length - 1); }
    d.showModal(); input.select();
  });
}
/* slide templates: gallery, workspace copies, saving */
async function ensureTemplate(t) {
  const T = await import('./slides-templates.js'); const path = T.workspacePath(t);
  if (!S.files.includes(path)) { await folio.create(path, t.text); await refreshTree(); }
  return path;
}
/** a .pptx becomes a deck next to the open note; a .potx becomes a template in Templates/ */
async function importPowerPointFile() {
  let picked;
  try { picked = await folio.pickOffice(); } catch (e) { return toast(e.message, { kind: 'error' }); }
  if (!picked) return;
  const odf = picked.ext === 'otp' || picked.ext === 'odp';
  const asTemplate = picked.ext === 'potx' || picked.ext === 'potm' || odf; // an .odp is taken as a template: its masters and look
  const T = await import('./slides-templates.js');
  const folder = asTemplate ? T.TEMPLATE_DIR : dirOf(S.active || '');
  const safe = picked.name.replace(/[\\/:*?"<>|]/g, '-');
  let path = `${folder ? folder + '/' : ''}${safe}.slides.md`; let n = 2;
  while (S.files.includes(path)) path = `${folder ? folder + '/' : ''}${safe} ${n++}.slides.md`;
  toast(`Importing ${picked.name}…`);
  try {
    let report = [];
    const opts = { name: picked.name, saveAsset: (name, bytes) => folio.saveImage(path, name, bytes), onReport: (r) => { report = r; } };
    const text = odf ? await (await import('./slides-odf.js')).importOdf(picked.bytes.buffer, opts) : await (await import('./slides-import.js')).importPowerPoint(picked.bytes.buffer, { ...opts, template: asTemplate });
    await folio.create(path, text); await refreshTree(); await openFile(path);
    toast((asTemplate ? `${picked.name} is now a template. Find it in New from template.` : `Imported ${picked.name}.`) + (report.length ? ` Not imported: ${report.join(' ')}` : ''));
  } catch (e) { toast(`Import failed. ${e.message}`, { kind: 'error' }); }
}
async function saveTemplate(name, text) {
  const T = await import('./slides-templates.js');
  let path = `${T.TEMPLATE_DIR}/${name.replace(/[\\/:*?"<>|]/g, '-')}.slides.md`; let n = 2;
  while (S.files.includes(path)) path = `${T.TEMPLATE_DIR}/${name.replace(/[\\/:*?"<>|]/g, '-')} ${n++}.slides.md`;
  await folio.create(path, text); await refreshTree(); return path;
}
async function slideTemplateGallery({ mode = 'new' } = {}) {
  const T = await import('./slides-templates.js');
  const list = await T.listTemplates(refEnv());
  return new Promise((resolve) => {
    const d = $('#sheet-prompt'); d.classList.add('sheet-wide');
    const tags = [...new Set(list.flatMap((t) => t.tags))].sort();
    d.innerHTML = `<form method="dialog" class="tp-form">
      <div class="sheet-head"><div><h2 id="prompt-title">${mode === 'new' ? 'Choose a template' : 'Change template'}</h2><p>${mode === 'new' ? 'A template sets colours, fonts, backgrounds and slide layouts. You can change it later in Design.' : 'The deck keeps its slides and takes the colours, fonts, backgrounds and layouts of the template.'}</p></div></div>
      <div class="sheet-body">
        <div class="tp-filter"><input class="input" type="search" data-tq placeholder="Search templates" aria-label="Search templates"><select class="rb-select" data-tt aria-label="Filter by style"><option value="">All styles</option>${tags.map((x) => `<option>${esc(x)}</option>`).join('')}</select></div>
        <div class="tp-grid" role="radiogroup" aria-label="Templates">
          ${mode === 'new' ? '<label class="tp-card"><input type="radio" name="tp" value="blank"><span class="tp-prev tp-blank">Blank deck</span><span class="tp-name">Blank</span><span class="tp-desc">The plain Folio look, no template file.</span></label>' : ''}
          ${list
            .map(
              (t, i) =>
                `<label class="tp-card" data-tags="${esc(t.tags.join(','))}" data-name="${esc((t.name + ' ' + t.description).toLowerCase())}"><input type="radio" name="tp" value="${i}"${i === 0 && mode !== 'new' ? ' checked' : ''}><span class="tp-prev">${T.previewHtml(t, 200)}</span><span class="tp-name">${esc(t.name)}${t.builtin ? '' : ' <em>yours</em>'}</span><span class="tp-desc">${esc(t.description)}</span>${
                  t.variants.length
                    ? `<span class="tp-vars" aria-label="Colour variants">${[t, ...t.variants]
                        .map((v) => {
                          const tk = v.tokens || {};
                          const tok = v.tokens ? tk : Object.fromEntries(['paper', 'accent', 'ink'].map((k) => [k, parseFrontmatter(t.text).data[k] || '']));
                          return `<i style="background:${esc(tok.accent || '#888')};border-color:${esc(tok.paper || '#fff')}"></i>`;
                        })
                        .join('')}</span>`
                    : ''
                }</label>`,
            )
            .join('')}
        </div>
        <p class="fp-note">Make your own: build a deck, then Design, Save as template. Templates live in the ${T.TEMPLATE_DIR} folder. <a href="#" data-guide>How to build a template</a></p>
      </div>
      <div class="sheet-foot"><button class="btn" type="button" data-cancel>Cancel</button><button class="btn btn-primary" type="submit">${mode === 'new' ? 'Create' : 'Apply template'}</button></div></form>`;
    if (mode === 'new') d.querySelector('input[value="0"]').checked = true;
    const filter = () => { const q = d.querySelector('[data-tq]').value.trim().toLowerCase(), tg = d.querySelector('[data-tt]').value; for (const c of d.querySelectorAll('.tp-card[data-name]')) c.hidden = (q && !c.dataset.name.includes(q)) || (tg && !c.dataset.tags.split(',').includes(tg)); };
    d.querySelector('[data-tq]').addEventListener('input', filter); d.querySelector('[data-tt]').addEventListener('change', filter);
    d.querySelector('[data-guide]').addEventListener('click', (e) => { e.preventDefault(); folio.openExternal?.('https://github.com/gabrielevaudano98/folio/blob/main/docs/TEMPLATES.md'); });
    const done = (v) => { d.close(); d.classList.remove('sheet-wide'); resolve(v); };
    d.querySelector('form').onsubmit = (e) => { e.preventDefault(); const v = d.querySelector('input[name=tp]:checked')?.value; done(v == null ? null : v === 'blank' ? 'blank' : list[Number(v)]); };
    d.querySelector('[data-cancel]').onclick = () => done(null);
    d.oncancel = () => { d.classList.remove('sheet-wide'); resolve(null); };
    d.showModal();
  });
}
/** a folder becomes a project (or a plain folder again) by gaining or losing .folio/project.json; no note moves */
async function toggleProject(p, isProj) {
  try {
    if (isProj) {
      const ok = await confirmSheet({ title: tr('app.project-unconvert'), body: tr('app.project-unconvert-body'), action: tr('app.project-unconvert'), danger: true });
      if (!ok) return;
      await folio.projectRemove(p); toast(tr('app.project-unconverted'));
    } else { const r = await folio.projectCreate(p, { name: base(p) }); toast(tr('app.project-converted', { name: r.name })); }
    await refreshTree();
  } catch (e) { toast(e.message, { kind: 'error' }); }
}
/** the project's name and standing instructions, saved in its .folio/project.json */
async function projectSettings(p) {
  let cur; try { cur = await folio.projectGet(p); } catch (e) { toast(e.message, { kind: 'error' }); return; }
  if (!cur) return;
  const d = $('#sheet-prompt');
  const saved = await new Promise((resolve) => {
    d.innerHTML = `<form method="dialog" class="prompt-form">
      <div class="sheet-head"><div><h2 id="prompt-title">${esc(tr('app.project-settings'))}</h2></div></div>
      <div class="sheet-body"><div class="field"><label for="proj-name">${esc(tr('app.name'))}</label>
        <input class="input" id="proj-name" type="text" autocomplete="off" maxlength="120" value="${esc(cur.name)}" required aria-describedby="proj-name-help"><span class="field-help" id="proj-name-help"></span></div>
        <div class="field" style="margin-top:var(--space-md)"><label for="proj-instr">${esc(tr('app.project-instructions'))}</label>
        <textarea class="input project-instr" id="proj-instr" rows="6" maxlength="20000" aria-describedby="proj-help">${esc(cur.instructions)}</textarea>
        <span class="field-help" id="proj-help">${esc(tr('app.project-instructions-hint'))}</span></div></div>
      <div class="sheet-foot"><button class="btn" type="button" data-cancel>${tr('app.cancel')}</button><button class="btn btn-primary" type="submit">${esc(tr('app.save'))}</button></div></form>`;
    const done = (v) => { d.close(); resolve(v); };
    d.querySelector('form').onsubmit = (e) => {
      e.preventDefault(); const name = $('#proj-name', d).value.trim();
      if (!name) { const help = $('#proj-name-help', d); help.textContent = tr('app.bad-name'); help.dataset.error = 'true'; $('#proj-name', d).setAttribute('aria-invalid', 'true'); $('#proj-name', d).focus(); return; }
      done({ name, instructions: $('#proj-instr', d).value });
    };
    d.querySelector('[data-cancel]').onclick = () => done(null);
    d.oncancel = () => resolve(null);
    d.showModal(); $('#proj-name', d).select();
  });
  if (!saved || !saved.name) return;
  try { await folio.projectUpdate(p, saved); toast(tr('app.project-saved')); } catch (e) { toast(e.message, { kind: 'error' }); }
}
async function newFolder(parent = '') {
  const name = await prompt({ title: tr('app.new-folder-2'), label: tr('app.name'), value: '', action: tr('app.create') });
  if (!name) return;
  try {
    const p = (parent ? parent + '/' : '') + name; await folio.mkdir(p); S.expanded.add(p); await refreshTree();
    let rec = null;
    actions.push({ scope: S.workspace, label: `created folder ${name}`, undo: async () => { rec = await trashRaw(p); }, redo: async () => { await untrashRaw(rec); } });
    updateHistoryButtons();
  } catch (e) { toast(e.message, { kind: 'error' }); }
}
async function renamePath(p, isDir) {
  const name = await prompt({ title: tr(isDir ? 'app.rename-folder' : 'app.rename-note'), label: tr('app.name'), value: isDir ? base(p) : stem(p), action: tr('app.rename-2') });
  if (!name) return;
  const ext = isDir ? '' : (p.match(/(\.(slides|board|sheet))?\.\w+$/i)?.[0] || '.md');
  const to = (dirOf(p) ? dirOf(p) + '/' : '') + name + (isDir || /\.\w+$/.test(name) ? '' : ext);
  if (to === p) return;
  await movePath(p, to, isDir);
}
/** rename or move, with the links in other documents kept in step; returns how many documents changed */
async function moveRaw(from, to) {
  const r = await folio.rename(from, to);
  retargetTabs(from, to);
  await refreshTree();
  return r?.changed?.length || 0;
}
async function movePath(from, to, isDir) {
  try {
    // links and attachment paths are rewritten on disk in other pages: an open page with unsaved text would save its old paths back over them
    if (isRich()) rich.flush?.();
    for (const t of S.tabs.filter((x) => !x.dead && x.text !== x.saved)) {
      await saveTab(t).catch(() => {});
      if (t.text !== t.saved) throw new Error(tr('app.move-not-saved', { name: stem(t.path) }));
    }
    // a page with sub-pages (the folder of the same name beside it) takes them along
    const noExt = (p) => p.replace(/\.[^./]+$/, ''); const sub = !isDir && docType(from) === 'md' ? noExt(from) : null, subTo = sub && noExt(to);
    const withSub = !!sub && sub !== subTo && S.files.some((f) => f.startsWith(sub + '/'));
    if (withSub && S.files.some((f) => f.startsWith(subTo + '/'))) throw new Error(tr('app.subpages-folder-taken', { name: base(subTo) })); // never leave the sub-pages behind
    let n = await moveRaw(from, to); if (withSub) n += await moveRaw(sub, subTo);
    actions.push({
      scope: S.workspace,
      label: `${dirOf(from) === dirOf(to) ? 'renamed' : 'moved'} ${isDir ? base(from) : stem(from)}`,
      undo: async () => {
        if (withSub) await moveRaw(subTo, sub);
        return moveRaw(to, from);
      },
      redo: async () => {
        const k = await moveRaw(from, to);
        if (withSub) await moveRaw(sub, subTo);
        return k;
      },
    });
    const what = isDir ? base(from) : stem(from);
    toast(n ? tr('app.updated-links-in-n-documents', { n }) : tr(dirOf(from) === dirOf(to) ? 'app.renamed-what' : 'app.moved-what', { what }), { action: [tr('app.undo'), () => fileUndo('undo')] });
    updateHistoryButtons();
  } catch (e) { toast(e.message, { kind: 'error' }); }
}
/* X3: locked pages live in the app settings, per workspace folder (relative paths inside it), never in the .md */
const lockMap = () => { const m = S.workspace && S.settings.lockedPages?.[S.workspace]; return m && typeof m === 'object' ? m : {}; };
const isLocked = (p) => !!p && lockMap()[p] === true;
function saveLocks(map) {
  const all = {}; for (const [k, v] of Object.entries(S.settings.lockedPages || {})) if (v && typeof v === 'object' && k !== S.workspace) all[k] = v;
  if (Object.keys(map).length) all[S.workspace] = map;
  S.settings.lockedPages = all; saveSetting({ lockedPages: all });
}
let lockApplied = false;
function applyLock() {
  const on = curType() === 'md' && isLocked(S.active);
  if (rich && on !== lockApplied) rich.setLocked(on);
  lockApplied = on;
  // only when it differs: reconfiguring on every activation ended slide text editing, and setDoc() resets it to editable
  if (editor && editor.view.state.readOnly !== on) editor.setReadOnly(on);
}
function setPageLock(p, on) {
  if (!p || !S.workspace) return;
  const lp = { ...lockMap() };
  if (on) lp[p] = true; else delete lp[p];
  saveLocks(lp);
  if (p === S.active) applyLock();
  toast(tr(on ? 'app.page-locked' : 'app.page-unlocked'));
}
/** B8: open or close every toggle of the page in one undo step; with no argument it opens them all unless all are open */
function toggleAllToggles(open) {
  if (curType() !== 'md' || !isRich() || app.dataset.modeView !== 'edit') return toast(tr('app.open-a-page-in-the-write-view-first'));
  if (isLocked(S.active)) return toast(tr('app.this-page-is-locked'));
  const { open: o, closed: c } = rich.toggleCount();
  if (o + c === 0) return toast(tr('app.no-toggles-on-this-page'));
  rich.setToggles(open ?? c > 0);
}
function retargetTabs(from, to) {
  searchWin.noteMoved(from, to);
  const fl = (favMap()[S.workspace] || []);
  if (fl.some((k) => k === from || k.startsWith(from + '/'))) saveFavs(fl.map((k) => (k === from || k.startsWith(from + '/') ? to + k.slice(from.length) : k)));
  const lp = lockMap();
  if (Object.keys(lp).some((k) => k === from || k.startsWith(from + '/'))) {
    const next = {}; for (const [k, v] of Object.entries(lp)) next[k === from || k.startsWith(from + '/') ? to + k.slice(from.length) : k] = v;
    saveLocks(next);
  }
  nav.list = nav.list.map((x) => (x === from || x.startsWith(from + '/') ? to + x.slice(from.length) : x));
  for (const t of S.tabs) {
    if (t.path === from || t.path.startsWith(from + '/')) {
      const np = to + t.path.slice(from.length);
      if (S.active === t.path) S.active = np;
      t.path = np;
    }
  }
  renderTabs(); renderStatus(); persistTabs();
}
/* [PAGE ACTIONS]: duplicate, move to…, copy link (sidebar menu, ••• menu, palette) */
async function duplicatePath(p, isDir) {
  try {
    if (isRich()) rich.flush?.(); // typing still in the 220 ms debounce is in the tab's text before it is compared with the file
    for (const t of S.tabs.filter((x) => (x.path === p || x.path.startsWith(p + '/')) && x.text !== x.saved)) { // the copy has what is on screen
      await saveTab(t).catch(() => {});
      if (t.text !== t.saved) throw new Error(tr('app.duplicate-not-saved', { name: stem(t.path) }));
    }
    const r = await folio.duplicate(p, tr('app.copy-suffix'));
    if (isDir) S.expanded.add(r.to);
    await refreshTree();
    if (!isDir) await openFile(r.to);
    let rec = null;
    actions.push({ scope: S.workspace, label: `duplicated ${isDir ? base(p) : stem(p)}`,
      undo: async () => { rec = await trashRaw(r.to); if (r.assets.length) await folio.assetsRemove(r.assets, false); },
      redo: async () => { await untrashRaw(rec); if (r.assets.length) await folio.assetsRestore(r.assets); await refreshTree(); if (!isDir) await openFile(r.to); } });
    toast(tr('app.duplicated-what', { what: isDir ? base(r.to) : stem(r.to) }), { action: [tr('app.undo'), () => fileUndo('undo')] });
    updateHistoryButtons();
  } catch (e) { toast(e.message, { kind: 'error' }); }
}
/** Turn into page (Notion): the blocks become a sub-page, a page in the folder named after this one ("Plan.md" -> "Plan/Name.md",
 *  shown under it in the sidebar), named after the first heading or line; a [[Plan/Name]] link replaces them */
/** the name, link and file of a page made from blocks: the first heading or line, numbered when taken (also by `extra` files) */
function pageFromBlocks(md, extra = []) {
  const lines = md.split('\n');
  const first = lines.find((l) => l.trim()) || '';
  const head = /^#{1,6}\s+(.+)$/.exec(first.trim());
  let title = (head ? head[1] : first)
    .replace(/\[\^[^\]\s]+\]|\^\[[^\]]*\]/g, '')
    .replace(/^[>*_`~\-\s#]+/, '')
    .replace(/\[\[|\]\]|[*_`~]|!?\[([^\]]*)\]\([^)]*\)/g, (m, t) => t || '')
    .replace(/[\\/:*?"<>|#^\[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
    .replace(/[.\s]+$/, ''); // a trailing dot is not part of a file name on Windows
  if (!title) title = tr('app.untitled-page');
  const parent = stem(S.active);
  const dir = (dirOf(S.active) ? dirOf(S.active) + '/' : '') + parent;
  const taken = (n) => [...S.files, ...extra].some((f) => f.replace(/\.[^./]+$/, '').toLowerCase() === `${dir}/${n}`.toLowerCase()); // any extension: [[Plan/Name]] must find only the new page
  let name = title,
    i = 2;
  while (taken(name)) name = `${title} ${i++}`;
  return {
    name,
    link: `${parent}/${name}`,
    dir,
    file: `${dir}/${name}.md`,
    text: head ? md.replace(/\s*$/, '\n') : `# ${name}\n\n${md.replace(/\s*$/, '\n')}`,
  };
}
async function turnIntoPage(md, apply) {
  if (!S.active || !S.workspace) return;
  const { name, link, dir, file, text } = pageFromBlocks(md);
  try {
    const p = await folio.create(file, text); S.expanded.add(dir);
    if (!apply(link)) { await trashRaw(p).catch(() => {}); await refreshTree(); return toast(tr('app.turn-into-page-failed'), { kind: 'error' }); }
    await refreshTree();
    toast(tr('app.turned-into-page', { name }), { action: [tr('app.open'), () => openFile(p)] });
  } catch (e) { toast(e.message, { kind: 'error' }); }
}
/** one page per block: every file is made first; the blocks are replaced only if all of them exist and the page is unchanged */
async function turnIntoPages(mds, apply) {
  if (!S.active || !S.workspace) return;
  const made = [];
  try {
    for (const md of mds) { const pg = pageFromBlocks(md, made.map((m) => m.file)); made.push({ ...pg, path: await folio.create(pg.file, pg.text) }); S.expanded.add(pg.dir); }
    if (!apply(made.map((m) => m.link))) throw new Error(tr('app.turn-into-page-failed'));
    await refreshTree();
    toast(tr('app.turned-into-pages', { n: made.length }));
  } catch (e) {
    for (const m of made) if (m.path) await trashRaw(m.path).catch(() => {});
    await refreshTree(); toast(e.message, { kind: 'error' });
  }
}
function allDirs(nodes = S.tree || [], out = []) { for (const n of nodes) if (n.type === 'dir') { out.push(n.path); allDirs(n.children, out); } return out; }
/** Move to…: the quick switcher, listing the folders the item can go to */
function moveToPicker(p, isDir) {
  if (!p) return;
  openPalette('move', { p, isDir });
}
function copyPageLink(p) { if (p) copyRef(p, '', 'link'); }
/** move to the Trash, keeping a copy so the move can be undone; unsaved edits are saved first so they come back too */
async function trashRaw(p) {
  const open = S.tabs.filter((t) => t.path === p || t.path.startsWith(p + '/')).map((t) => t.path);
  const active = open.includes(S.active) ? S.active : null;
  for (const q of open) {
    const t = tabOf(q); if (!t || t.text === t.saved) continue;
    await saveTab(t).catch(() => {});
    if (t.text !== t.saved) throw new Error(`Could not save “${stem(q)}”, so it was not moved. Your changes are still open.`);
  }
  const { token } = await folio.trash(p);
  // a trashed page takes its lock along, so a new page at the same path opens unlocked; Undo puts the lock back
  const lp = lockMap(); const locks = Object.keys(lp).filter((k) => k === p || k.startsWith(p + '/'));
  if (locks.length) { const next = { ...lp }; for (const k of locks) delete next[k]; saveLocks(next); }
  for (const q of open) await closeTab(q);
  const recent = recents.forget(p); // a trashed page leaves Recent (search and sidebar); Undo puts it back where it was
  await refreshTree();
  return { token, open, active, locks, recent };
}
async function untrashRaw(rec) {
  await folio.untrash(rec.token);
  if (rec.locks?.length) { const next = { ...lockMap() }; for (const k of rec.locks) next[k] = true; saveLocks(next); }
  if (rec.recent) recents.restore(rec.recent);
  await refreshTree();
  for (const q of rec.open) await openFile(q, { background: true });
  if (rec.active) await openFile(rec.active);
}
async function trashPath(p, isDir) {
  const ok = await confirmSheet({ title: tr('app.move-p-to-the-trash', { p: isDir ? base(p) : stem(p) }), body: tr('app.you-can-undo-this-or-restore-it-from-the-system-trash'), action: tr('app.move-to-trash'), danger: true });
  if (!ok) return;
  try {
    let rec = await trashRaw(p);
    const name = isDir ? base(p) : stem(p);
    actions.push({ scope: S.workspace, label: `moved ${name} to the Trash`, undo: async () => { await untrashRaw(rec); }, redo: async () => { rec = await trashRaw(p); } });
    toast(`Moved “${name}” to the Trash.`, { action: ['Undo', () => fileUndo('undo')] });
    updateHistoryButtons();
  } catch (e) { toast(e.message, { kind: 'error' }); }
}
async function chooseFolder() {
  try {
    // save the open pages first: choosing a folder switches the main process to it at once, and a later save would land there
    await actions.idle(); if (!(await saveAllOrAsk())) return;
    const dir = await folio.chooseWorkspace();
    if (!dir) { S.writesFrozen = false; return; } // nothing changed: the tabs (and any unsaved text) stay as they were
    await switchWorkspace(dir, { saved: true }); // main already points at the new folder: saving again would write there
  } catch (e) { S.writesFrozen = false; toast(e.message, { kind: 'error' }); }
}
async function switchWorkspace(dir, { saved = false } = {}) {
  if (!saved) { await actions.idle(); if (!(await saveAllOrAsk())) return false; } // let a file action still running finish in the folder it started in
  for (const t of S.tabs) t.dead = true; // the old tabs go now: nothing of theirs is written any more (not even a pending Retry)
  S.tabs.forEach(forgetTab); S.tabs = []; S.active = null; S.aiEdits.clear(); S.expanded.clear(); resetRemote();
  S.writesFrozen = false;
  renderTabs();
  await folio.openWorkspace(dir);
  S.settings.workspace = dir;
  await saveSetting({ openTabs: [], lastFile: null });
  await loadWorkspace(dir);
}

/* ============ search ============ */
const runSearch = debounce(async (q) => {
  const files = $('#section-files'), res = $('#section-results');
  if (!q.trim()) { files.hidden = false; res.hidden = true; return; }
  files.hidden = true; res.hidden = false;
  if (!S.workspace) { $('#results').innerHTML = '<div class="side-empty">' + tr('app.open-a-folder-to-search-it') + '</div>'; return; }
  const tagQ = /^(?:#|tag:#?)([\p{L}\p{N}_\-/]+)$/u.exec(q.trim());
  if (tagQ) {
    const want = tagQ[1].toLowerCase(); const all = await tagIndex();
    const files = [...new Set(all.filter((t) => t.tag.toLowerCase() === want || t.tag.toLowerCase().startsWith(want + '/')).flatMap((t) => t.files))].sort((a, b) => stem(a).localeCompare(stem(b)));
    $('#results-head').textContent = files.length ? `${files.length} ${files.length === 1 ? 'page' : 'pages'} tagged #${tagQ[1]}` : `No page is tagged #${tagQ[1]}`;
    $('#results').innerHTML = files.map((f) => `<button class="result" type="button" data-file="${esc(f)}" data-line="1"><span class="result-name">${esc(stem(f))}</span>${dirOf(f) ? `<span class="result-folder">${esc(dirOf(f))}</span>` : ''}</button>`).join('');
    return;
  }
  try {
    const results = await folio.search(q, { limit: 80 });
    const total = results.reduce((n, r) => n + r.total, 0);
    $('#results-head').textContent = results.length ? `${tr('app.n-matches', { n: total })} ${tr('app.in-n-notes', { n: results.length })}` : tr('app.no-matches-head');
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    $('#results').innerHTML = results.length ? results.map((r) => `
      <button class="result" type="button" data-file="${esc(r.path)}" data-line="${r.matches[0]?.line || 1}">
        <span class="result-name">${esc(stem(r.path))}</span>
        ${dirOf(r.path) ? `<span class="result-folder">${esc(dirOf(r.path))}</span>` : ''}
        ${r.matches.slice(0, 2).map((m) => `<span class="result-line">${esc(m.text).replace(re, (x) => `<mark>${x}</mark>`)}</span>`).join('')}
      </button>`).join('') : `<div class="side-empty">${esc(tr('app.nothing-matches', { q }))}</div>`;
  } catch (e) { $('#results').innerHTML = `<div class="side-empty">${esc(tr('app.search-failed', { message: e.message }))}</div>`; }
}, 160);

/* ============ AI edits: the signature ============ */
function lineChanges(before, after) {
  const parts = diffLines(before ?? '', after ?? '');
  const changed = []; let line = 1, added = 0, removed = 0;
  for (const p of parts) {
    const n = p.count ?? p.value.split('\n').length - (p.value.endsWith('\n') ? 1 : 0);
    if (p.added) { for (let i = 0; i < n; i++) changed.push(line + i); line += n; added += n; }
    else if (p.removed) { removed += n; if (!changed.includes(line)) changed.push(line); }
    else line += n;
  }
  return { changed: [...new Set(changed)], added, removed, parts };
}
/**
 * A board with unsaved changes changed on disk (or through an assistant): the local edits are merged per shape and per
 * field onto the new file. Returns true when the tab now holds the merge; the same field changed on both sides keeps the
 * file's value and says which. Prose edited locally, or a board this Folio cannot write, is left to the usual choice.
 */
function mergeBoardTab(t, theirs, who) {
  if (docKind(t.path) !== 'board') return false;
  let r;
  try { r = mergeBoards(t.saved, t.text, theirs); } catch { return false; }
  if (r.text == null || r.readOnly) return false;
  // a conflict keeps the file's value: the draft as it was goes into the version history first, so nothing typed is lost
  if (r.conflicts.length) folio.historySnapshot(t.path, t.text, 'before-merge', true).catch(() => false);
  t.saved = theirs;
  if (t.path === S.active) { setActiveText(r.text); renderPreview(); renderOutline(); } else t.text = r.text;
  const name = stem(t.path);
  if (r.conflicts.length) toast(tr('app.board-merged-conflicts', { who, name, n: r.conflicts.length, list: r.conflicts.slice(0, 4).map((c) => `${c.id} (${c.field})`).join(', ') }), { kind: 'error' });
  else toast(tr('app.board-merged', { who, name }));
  // the merge is written at once, behind any save still running (one that took the draft before the change on disk
  // lands first, then this one writes the merge over it)
  saveTab(t).then(() => renderTabs()).catch(() => {});
  renderTabs();
  return true;
}
function onAiEdit({ path: p, before, after, client, created, orphans, aiKept = true }) {
  if (orphans?.length) { const pend = pendingAssets.get(p) || new Map(); for (const o of orphans) pend.set(o.path, o.bytes); pendingAssets.set(p, pend); clearTimeout(assetTimer); assetTimer = setTimeout(askAssetRemoval, 4000); }
  const prior = S.aiEdits.get(p);
  const rec = { before: prior && Date.now() - prior.at < 10 * 60e3 ? prior.before : before, after, client, at: Date.now(), created };
  rec.stats = lineChanges(rec.before, after);
  S.aiEdits.set(p, rec);
  const t = tabOf(p);
  if (t && t.text !== t.saved && mergeBoardTab(t, after, client)) {
    if (p === S.active) { highlightAi(p, { fresh: true }); showAiBanner(p); }
  } else if (t) {
    const userDirty = t.text !== t.saved;
    t.saved = after;
    if (userDirty && p !== S.active) {
      // a background tab has no undo: the draft is replaced only once it is safely kept as a version; until then (or if that fails) the tab keeps it
      const draft = t.text;
      folio.historySnapshot(p, draft, 'before-ai', true).catch(() => false).then((kept) => {
        // only the latest AI edit replaces the draft
        if (kept !== false && S.aiEdits.get(p)?.after === after && t.text === draft && S.active !== p && tabOf(p) === t) { t.text = after; renderTabs(); toast(tr('app.ai-replaced-draft', { client, name: stem(p) }), { action: [tr('app.open'), () => openFile(p)] }); }
        else if (kept === false) toast(tr(aiKept ? 'app.ai-draft-kept-in-tab' : 'app.ai-draft-kept-in-tab-file', { client, name: stem(p) }), { kind: 'error', action: [tr('app.open'), () => openFile(p)] });
      });
    } else if (p === S.active) { setActiveText(after); highlightAi(p, { fresh: true }); showAiBanner(p); renderPreview(); renderOutline(); if (userDirty) toast(tr('app.client-changed-this-note-while-you-had', { client, Z: keyLabel('Mod+Z') })); }
    else t.text = after;
  } else {
    toast(tr(created ? 'app.ai-created' : 'app.ai-edited', { client, name: stem(p) }), { action: [tr('app.open'), () => openFile(p)] });
  }
  if (created) refreshTree(); else renderTree();
  renderTabs();
  const dd = $('#sheet-diff'); if (dd.open && dd.dataset.path === p && !created) openDiff(p); // a new edit changes the hunks: rebuild so no button points at a stale one
}
let settleTimer;
function highlightAi(p, { fresh }) {
  const rec = S.aiEdits.get(p); if (!rec) return;
  const cur = lineChanges(rec.before, activeTab()?.text ?? rec.after);
  editor.markAiLines(cur.changed);
  clearTimeout(settleTimer);
  if (fresh) {
    const first = cur.changed[0];
    if (first) editor.scrollToLine(Math.max(1, first - 3));
    settleTimer = setTimeout(() => { editor.settleAi(); $$('#preview .ai-changed').forEach((e) => e.classList.add('settled')); }, 2600);
  } else editor.settleAi();
}
function markPreviewAi(rec) {
  const { changed } = lineChanges(rec.before, activeTab()?.text ?? rec.after);
  const set = new Set(changed.map((n) => n - 1));
  const fresh = Date.now() - rec.at < 2600;
  for (const el of $$('#preview [data-line]')) {
    if (el.matches('ul, ol, table, blockquote') && el.querySelector('[data-line]')) continue;
    if (el.matches('p') && el.closest('li[data-line]')) continue;
    const a = Number(el.dataset.line), b = Number(el.dataset.lineEnd || a + 1);
    for (let i = a; i < b; i++) if (set.has(i)) { el.classList.add('ai-changed'); if (!fresh) el.classList.add('settled'); break; }
  }
}
function showAiBanner(p) {
  const rec = S.aiEdits.get(p); if (!rec) return;
  const { added, removed } = rec.stats;
  const bits = [added && `${added} ${added === 1 ? 'line' : 'lines'} added`, removed && `${removed} removed`].filter(Boolean).join(', ');
  $('#ai-banner-text').innerHTML =
    `<strong>${esc(rec.client)}</strong> ${tr(rec.created ? 'app.ai-banner-created' : 'app.ai-banner-edited')} <span>${bits ? `(${bits})` : ''} ${tr('app.at-time', { time: new Date(rec.at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) })}</span>`;
  $('#ai-banner').hidden = false;
  $('#ai-banner-undo').textContent = tr(rec.created ? 'app.remove-note' : 'ui.undo');
}
function hideAiBanner() { $('#ai-banner').hidden = true; }
function dismissAi(p = S.active) {
  S.aiEdits.delete(p); hideAiBanner(); editor.settleAi('clear');
  $$('#preview .ai-changed').forEach((e) => e.classList.remove('ai-changed'));
  renderTree(); renderTabs();
}
async function undoAi(p = S.active) {
  const rec = S.aiEdits.get(p); if (!rec) return;
  if (rec.created) { S.aiEdits.delete(p); const t = tabOf(p); if (t) t.saved = t.text; await folio.trash(p); await closeTab(p); await refreshTree(); return; }
  try {
    await folio.write(p, rec.before);
    const t = tabOf(p);
    if (t) { t.saved = rec.before; if (p === S.active) setActiveText(rec.before); else t.text = rec.before; }
    dismissAi(p); renderPreview(); renderOutline();
    toast(tr('app.restored-p-to-how-it-was-before-client', { p: stem(p), client: rec.client }));
  } catch (e) { toast(tr('app.could-not-undo-message', { message: e.message }), { kind: 'error' }); }
}
/** the hunks the review sheet shows now, with the two texts they were computed from: a button settles a hunk only while both still hold */
let diffView = null;
function openDiff(p = S.active) {
  const rec = S.aiEdits.get(p); if (!rec) return;
  const cur = tabOf(p)?.text ?? rec.after;
  const before = rec.before ?? '';
  const { items, count } = splitHunks(before, cur);
  const d = $('#sheet-diff');
  // a rebuild (another AI edit, a reload from disk, a settled change) keeps what the reader was typing into a change that still reads the same
  const drafts = new Map();
  if (d.open && d.dataset.path === p && diffView) for (const ta of d.querySelectorAll('.diff-hunk-edit textarea')) {
    const k = diffView.keys.get(Number(ta.dataset.hunkId)); if (k) drafts.set(k, { value: ta.value, focused: document.activeElement === ta });
  }
  diffView = { path: p, before, cur, hunks: new Map(items.filter((it) => it.type === 'hunk').map((it) => [it.id, it])), keys: hunkKeys(items) };
  const row = (cls, n, sign, l) => `<div class="diff-line ${cls}"><span class="n">${n}</span><span class="s">${sign}</span><span class="t">${esc(l) || ' '}</span></div>`;
  const lines = (t) => t.replace(/\r?\n$/, '').split(/\r?\n/);
  let a = 1, b = 1; const rows = [];
  items.forEach((it, idx) => {
    if (it.type === 'same') {
      const ls = lines(it.text), last = idx === items.length - 1;
      const keep = ls.length > 7 && idx !== 0 && !last ? [...ls.slice(0, 3).map((l, i) => [l, b + i]), null, ...ls.slice(-3).map((l, i) => [l, b + ls.length - 3 + i])]
        : ls.length > 4 && (idx === 0 || last) ? (idx === 0 ? [null, ...ls.slice(-3).map((l, i) => [l, b + ls.length - 3 + i])] : [...ls.slice(0, 3).map((l, i) => [l, b + i]), null])
        : ls.map((l, i) => [l, b + i]);
      for (const k of keep) rows.push(k ? row('', k[1], '', k[0]) : '<div class="diff-gap">' + tr('app.unchanged-lines-hidden') + '</div>');
      a += ls.length; b += ls.length; return;
    }
    const del = it.old ? lines(it.old) : [], add = it.new ? lines(it.new) : [];
    const label = tr('app.hunk-label', { i: it.id + 1, n: count });
    rows.push(`<div class="diff-hunk" data-hunk="${it.id}" role="group" aria-label="${esc(label)}">`
      + del.map((l, i) => row('del', a + i, '−', l)).join('') + add.map((l, i) => row('add', b + i, '+', l)).join('')
      + `<div class="diff-hunk-actions"><button class="btn" type="button" data-hunk-act="reject" data-hunk-id="${it.id}">${tr('app.hunk-reject')}</button>`
      + `<button class="btn" type="button" data-hunk-act="edit-open" data-hunk-id="${it.id}" aria-expanded="false">${tr('app.hunk-edit')}</button>`
      + `<button class="btn" type="button" data-hunk-act="accept" data-hunk-id="${it.id}">${tr('app.hunk-accept')}</button></div></div>`);
    a += del.length; b += add.length;
  });
  const stats = lineChanges(before, cur);
  d.dataset.path = p;
  d.innerHTML = `
    <div class="sheet-head"><div><h2 id="diff-title">${esc(tr('app.changes-by', { client: rec.client }))}</h2><p>${esc(tr('app.compared-with-before', { path: p }))} · ${esc(tr('app.hunks-pending', { count, n: count }))}</p></div>
      <button class="icon-btn" type="button" data-close-sheet aria-label="${tr('app.close')}">${icons.close}</button></div>
    <div class="sheet-body"><div class="diff-summary"><span>+ ${stats.added} added</span><span>− ${stats.removed} removed</span></div><div class="diff">${rows.join('')}</div></div>
    <div class="sheet-foot"><button class="btn" type="button" data-diff="undo">${tr('app.undo-all-changes')}</button><button class="btn btn-primary" type="button" data-diff="keep">${tr('app.keep-changes')}</button></div>`;
  if (!d.open) d.showModal();
  let focus = null;
  for (const [id] of diffView.hunks) { const kept = drafts.get(diffView.keys.get(id)); if (kept) { const ta = openHunkEditor(id, kept.value); if (kept.focused || !focus) focus = ta; } }
  (focus || d.querySelector('[data-hunk-act="accept"]') || d.querySelector('[data-diff="keep"]')).focus();
}
/** show the editor for the proposed text of one change, under its lines; returns its text box */
function openHunkEditor(id, value) {
  const d = $('#sheet-diff'), box = d.querySelector(`.diff-hunk[data-hunk="${id}"]`), h = diffView?.hunks.get(id);
  if (!box || !h) return null;
  let ed = box.querySelector('.diff-hunk-edit');
  if (!ed) {
    ed = document.createElement('div'); ed.className = 'diff-hunk-edit';
    const draft = hunkDraft(h);
    ed.innerHTML = `<textarea spellcheck="false" data-hunk-id="${id}" aria-label="${esc(tr('app.hunk-edit-label', { i: id + 1 }))}" aria-describedby="diff-edit-hint-${id}" rows="${Math.min(12, Math.max(2, draft.split('\n').length + 1))}"></textarea>`
      + `<div class="diff-hunk-edit-foot"><span class="diff-hunk-edit-hint" id="diff-edit-hint-${id}">${esc(tr('app.hunk-edit-hint', { key: keyLabel('Mod+Enter') }))}</span>`
      + `<button class="btn" type="button" data-hunk-act="edit-cancel" data-hunk-id="${id}">${tr('app.cancel')}</button>`
      + `<button class="btn btn-primary" type="button" data-hunk-act="edit" data-hunk-id="${id}">${tr('app.hunk-accept-edit')}</button></div>`;
    ed.querySelector('textarea').value = value ?? draft;
    box.querySelector('.diff-hunk-actions').before(ed);
  }
  box.querySelector('[data-hunk-act="edit-open"]')?.setAttribute('aria-expanded', 'true');
  return ed.querySelector('textarea');
}
function closeHunkEditor(id) {
  const box = $(`#sheet-diff .diff-hunk[data-hunk="${id}"]`); if (!box) return;
  box.querySelector('.diff-hunk-edit')?.remove();
  const btn = box.querySelector('[data-hunk-act="edit-open"]'); btn?.setAttribute('aria-expanded', 'false'); btn?.focus();
}
/** a button of the review sheet: open or close a change's editor, or settle the change (all buttons wait while a write runs) */
function hunkAction(btn) {
  const id = Number(btn.dataset.hunkId), act = btn.dataset.hunkAct;
  if (act === 'edit-open') { if (btn.getAttribute('aria-expanded') === 'true') closeHunkEditor(id); else openHunkEditor(id)?.focus(); return; }
  if (act === 'edit-cancel') { closeHunkEditor(id); return; }
  const value = act === 'edit' ? $(`#sheet-diff .diff-hunk-edit textarea[data-hunk-id="${id}"]`)?.value : undefined;
  if (act === 'edit' && value == null) return;
  if (reviewBusy) return;
  const all = () => $$('#sheet-diff [data-hunk-act], #sheet-diff [data-diff], #sheet-diff [data-close-sheet]');
  reviewBusy = true; all().forEach((b) => (b.disabled = true));
  settleAiHunk($('#sheet-diff').dataset.path, id, act, value).finally(() => { reviewBusy = false; all().forEach((b) => (b.disabled = false)); });
}
/** a change of the review is being written: no other review action (another change, Undo all, Keep, closing) may run meanwhile */
let reviewBusy = false;
/** Accept, reject or edit one change of the AI edit on `p`. Rejecting writes the old lines back; editing writes the reader's text in the change's place. */
async function settleAiHunk(p, id, action, value) {
  const rec = S.aiEdits.get(p); if (!rec) return;
  const t = tabOf(p); const cur = t?.text ?? rec.after;
  const shown = diffView?.path === p && diffView.before === (rec.before ?? '') && diffView.cur === cur ? diffView.hunks.get(id) : null;
  // the note changed after the sheet was drawn (an AI edit or a reload landed in between): never settle a change the reader did not see
  if (!shown) { toast(tr('app.hunk-stale')); openDiff(p); return; }
  const text = action === 'edit' ? hunkEditText(shown, value ?? '', cur, rec.before) : undefined;
  const next = settleHunk(rec.before ?? '', cur, id, action, { text, expect: shown });
  if (!next) { toast(tr('app.hunk-stale')); openDiff(p); return; }
  if (next.after !== cur) {
    try {
      // a conditional write: the main process replaces the file only if it still holds what this tab last saved or loaded
      // (checked right before the atomic replace), so a change made outside Folio is never overwritten. Once written, the
      // text is kept as its own version ('review'), apart from the typing that follows.
      await folio.write(p, next.after, { expect: t ? t.saved : rec.after, reason: 'review' });
    } catch (e) {
      if (String(e?.message).includes('CHANGED_ON_DISK')) toast(tr('app.p-changed-on-disk-while-you-were-editi', { p: stem(p) }), { kind: 'error' });
      else toast(tr('app.hunk-write-failed', { p: stem(p), message: e.message }), { kind: 'error' });
      return;
    }
    if (t) { t.saved = next.after; if (p === S.active) setActiveText(next.after); else t.text = next.after; renderTabsDirty(); }
    renderPreview(); renderOutline();
  }
  rec.before = next.before; rec.after = next.after; rec.stats = lineChanges(rec.before, next.after);
  if (!rec.stats.added && !rec.stats.removed) { $('#sheet-diff').close(); dismissAi(p); return; }
  if (p === S.active) { highlightAi(p, { fresh: false }); showAiBanner(p); }
  openDiff(p);
}

/* ============ AI panel ============ */
function renderAiStatus() {
  const m = S.mcp || {};
  const el = $('#ai-status');
  const recent = m.activity?.[0];
  el.dataset.state = m.port ? 'on' : 'off';
  $('#ai-status-title').textContent = tr(m.port ? (m.allowWrite ? 'app.ai-read-edit' : 'app.ai-read-only') : 'app.ai-off');
  $('#ai-status-sub').textContent = m.error ? m.error : !m.enabled ? tr('app.ai-turn-on') : recent ? tr('app.ai-last-used', { client: recent.client }) : tr('app.ai-connect-more');
}
async function openAiSheet() {
  const d = $('#sheet-ai');
  const [conn, token] = await Promise.all([folio.connections().catch(() => null), folio.mcpToken().catch(() => '')]);
  const m = S.mcp || {};
  const logos = { claude: 'C', cursor: 'Cu', vscode: 'VS', windsurf: 'W', lmstudio: 'LM' };
  d.innerHTML = `
    <div class="sheet-head"><div><h2 id="ai-title">${tr('app.connect-your-ai')}</h2><p>${tr('app.folio-runs-an-mcp-server-on-this-compu')}</p></div>
      <button class="icon-btn" type="button" data-close-sheet aria-label="${tr('app.close')}">${icons.close}</button></div>
    <div class="sheet-body">
      <section class="group"><div class="rows">
        <div class="row"><div class="row-main"><span class="row-title">${tr('app.allow-ai-access')}</span><span class="row-sub">${m.port ? `Listening on 127.0.0.1, port ${m.port}` : m.error ? esc(m.error) : 'The server is stopped.'}</span></div>
          <label class="switch"><input type="checkbox" role="switch" data-setting="mcpEnabled" ${m.enabled ? 'checked' : ''} aria-label="${tr('app.allow-ai-access')}"></label></div>
        <div class="row"><div class="row-main"><span class="row-title">${tr('app.let-ai-edit-notes')}</span><span class="row-sub">${tr('app.off-means-assistants-can-only-read-and')}</span></div>
          <label class="switch"><input type="checkbox" role="switch" data-setting="allowWrite" ${m.allowWrite ? 'checked' : ''} aria-label="${tr('app.let-ai-edit-notes')}"></label></div>
      </div></section>

      <section class="group"><h3>${tr('app.apps-on-this-computer')}</h3><p class="group-note">${tr('app.connect-writes-folio-into-the-app-s-mc')}</p>
        <div class="rows">${
          conn
            ? conn.list
                .map(
                  (c) => `
          <div class="row"><span class="app-logo" aria-hidden="true">${logos[c.id] || c.name[0]}</span>
            <div class="row-main"><span class="row-title">${esc(c.name)}</span><span class="row-sub">${c.installed ? esc(c.restart) : tr(c.appPresent ? 'app.found-here' : 'app.not-found')}</span></div>
            <span class="row-state" data-on="${c.installed}">${c.installed ? `${icons.check} Connected` : ''}</span>
            <div class="row-actions">
              <button class="icon-btn" type="button" data-copy-snippet="${c.id}" aria-label="${esc(tr('app.copy-name-config', { name: c.name }))}" data-tip="${tr('app.copy-config')}">${icons.copy}</button>
              ${c.installed ? `<button class="btn" type="button" data-uninstall="${c.id}">${tr('app.disconnect')}</button>` : `<button class="btn" type="button" data-install="${c.id}">${tr('app.connect')}</button>`}
            </div></div>`,
                )
                .join('')
            : '<div class="row"><span class="row-sub">' + tr('app.could-not-read-the-app-configs') + '</span></div>'
        }
        </div></section>

      <section class="group"><h3>${tr('app.claude-code')}</h3><p class="group-note">${tr('app.run-this-once-in-a-terminal')}</p>
        <div class="codebox"><code id="cc-cmd">${esc(conn?.claudeCode || '')}</code><button class="icon-btn" type="button" data-copy="#cc-cmd" aria-label="${tr('app.copy-command')}">${icons.copy}</button></div></section>

      <section class="group"><h3>${tr('app.any-other-mcp-client')}</h3><p class="group-note">${tr('app.streamable-http-local-only-send-the-to')}</p>
        <div class="rows">
          <div class="row"><div class="row-main"><span class="row-title">${tr('app.url')}</span><span class="row-sub" id="mcp-url">${esc(conn?.httpUrl || 'Server stopped')}</span></div><button class="icon-btn" type="button" data-copy="#mcp-url" aria-label="${tr('app.copy-url')}">${icons.copy}</button></div>
          <div class="row"><div class="row-main"><span class="row-title">${tr('app.token')}</span><span class="row-sub" id="mcp-token" data-secret="${esc(token)}">${'•'.repeat(24)}</span></div>
            <button class="btn btn-quiet" type="button" data-reveal-token>${tr('app.show')}</button><button class="icon-btn" type="button" data-copy-token aria-label="${tr('app.copy-token')}">${icons.copy}</button><button class="btn" type="button" data-rotate>${tr('app.new-token')}</button></div>
        </div></section>

      <section class="group"><h3>${tr('app.recent-activity')}</h3><div class="rows" id="ai-activity">${activityHtml()}</div></section>
    </div>`;
  if (!d.open) { d.showModal(); d.querySelector('.sheet-body input, .sheet-body button')?.focus(); }
}
function activityHtml() {
  const a = S.mcp?.activity || [];
  if (!a.length) return '<p class="activity-empty">' + tr('app.no-assistant-has-used-folio-yet-once-c') + '</p>';
  const verbs = {
    list_notes: 'listed notes',
    read_note: 'read',
    search_notes: 'searched for',
    get_outline: 'read the outline of',
    get_open_note: 'looked at your open note',
    create_note: 'created',
    write_note: 'rewrote',
    edit_note: 'edited',
    append_to_note: 'appended to',
    move_note: 'moved',
    open_note: 'opened',
  };
  return `<ul class="activity">${a
    .slice(0, 12)
    .map(
      (x) =>
        `<li><span class="a-time">${new Date(x.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span><span class="a-client">${esc(x.client)}</span><span class="a-what">${esc(verbs[x.tool] || x.tool)} ${esc(x.path || '')}</span></li>`,
    )
    .join('')}</ul>`;
}

/* ============ settings page (settings-view.js: categories, search, Changed filter, reset; issue #159) ============ */
function openSettings(which) {
  const d = $('#settings-page'), wasOpen = !d.hidden;
  const keep = wasOpen && d.contains(document.activeElement) ? document.activeElement.id : null; // redrawn while open (a feature changed): focus stays put
  const query = wasOpen ? $('#settings-search', d)?.value || '' : '';
  const { def } = renderSettings(d, typeof which === 'string' ? which : null, {
    settings: S.settings, defaults: S.defaults, esc, icons, version: S.version, locales: LOCALES, dateStyles: DATE_STYLES, weekStarts: WEEK_STARTS,
    dateLabel: (k) => `${{ relative: tr('date.style-relative'), full: tr('date.style-full'), short: tr('date.style-short'), dmy: tr('date.style-dmy'), mdy: tr('date.style-mdy'), iso: tr('date.style-iso') }[k]} · ${formatDay(todayKey(), { style: k, lang: locale() })}`,
    backlinks: pageBacklinkMode(), mcp: S.mcp, findKey: keyLabel('Mod+F'),
  });
  if (!wasOpen) {
    settingsReturn = document.activeElement;
    d.hidden = false; app.inert = true; document.documentElement.dataset.settings = 'open'; // the rest of the window is out of reach while Settings is open
  }
  settingsUi = bindSettings(d, { def, resetAll: (keys) => resetAllSettings(keys, def), close: closeSettings });
  if (query) settingsUi.openFind(query);
  else (keep && $(`#${CSS.escape(keep)}`, d) ? $(`#${CSS.escape(keep)}`, d) : $('.settings-nav [aria-selected="true"]', d)).focus();
  paintUpdates();
  // drawn when their modules load; Settings may have been closed or redrawn by then, so each one checks its section is still there
  const live = (sel) => { const el = $(sel, d); return el?.isConnected ? el : null; };
  chatMod().then(async ({ m }) => { const el = live('#set-chat'); if (!el) return; await m.renderSettings(el, { folio, toast, confirm: confirmSheet }); el.removeAttribute('aria-busy'); if (which === 'chat') el.scrollIntoView({ block: 'start' }); }).catch((e) => toast(e.message, { kind: 'error' }));
  meeting().then((m) => { const el = live('#set-features'); if (el) return m.renderSettings(el); }).catch((e) => toast(e.message, { kind: 'error' }));
  import('./sheets-components.js').then((m) => { const el = live('#set-sheets-components'); if (el) return m.renderSheetsComponents(el, { esc, toast, confirm: confirmSheet }); }).catch((e) => toast(e.message, { kind: 'error' }));
}
let settingsReturn = null;
const settingsOpen = () => !$('#settings-page').hidden;
/** back to the notes: the window is as it was, focus where it was */
function closeSettings() {
  const d = $('#settings-page'); if (d.hidden) return;
  d.hidden = true; app.inert = false; delete document.documentElement.dataset.settings; d.innerHTML = ''; settingsUi = null;
  if (app.dataset.appMode === 'chat') chatMod().then(({ view }) => view.refresh()).catch(() => {}); // a sign-in or key saved in Settings opens the composer
  (settingsReturn?.isConnected && settingsReturn !== document.body ? settingsReturn : $('#btn-settings'))?.focus?.();
  settingsReturn = null;
}
let settingsUi = null;
/** the AI rows of Settings follow a change made from the AI sheet or the server (port, on/off) */
function syncAiToggles() {
  const d = $('#settings-page'); if (d.hidden) return;
  const m = S.mcp || {}, on = $('#set-mcp-enabled', d), w = $('#set-allow-write', d), h = $('#set-mcp-enabled-h', d);
  if (on) on.checked = !!m.enabled; if (w) w.checked = !!m.allowWrite;
  if (h) h.textContent = m.port ? tr('set.ai-listening', { port: m.port }) : tr('set.ai-stopped');
  settingsUi?.mark();
}
/** Reduce motion: the OS asks for it, or Settings → Appearance does */
const reduceMotion = () => document.documentElement.dataset.motion === 'reduce' || matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Reset all: every changed setting goes back to Folio's default in one save, then the window reloads so each one is applied
   the way it is at start (open notes are saved first, as for a language change). Notes, folders, tabs and the AI token stay. */
async function resetAllSettings(keys, def) {
  if (!keys.length) return;
  if (!(await confirmSheet({ title: tr('set.reset-all-title'), body: tr('set.reset-all-body', { n: keys.length }), action: tr('set.reset-all-btn'), danger: true }))) return;
  if (!(await saveAllOrAsk())) return;
  try {
    const patch = resetPatch(keys.filter((k) => k !== 'autoUpdate'), def);
    if (keys.includes('autoUpdate')) S.settings.autoUpdate = await folio.update.setAuto(!!def('autoUpdate'));
    await saveSetting(patch);
    if ('language' in patch) setLocale(patch.language);
    location.reload();
  } catch (e) { toast(e.message, { kind: 'error' }); }
}

/* ============ updates (GitHub releases, see docs/explanation/updates.md) ============ */
function paintUpdates() {
  const el = $('#set-updates-rows'); if (!el) return;
  const u = S.update || { phase: 'idle', mode: 'off' };
  if (u.mode === 'off') { $('#set-updates').hidden = true; return; }
  const text =
    {
      idle: tr('upd.idle'),
      none: tr('upd.none'),
      checking: tr('upd.checking'),
      available: tr('upd.available', { version: u.version || '' }),
      downloading: tr('upd.downloading', { percent: u.percent }),
      ready: tr('upd.ready', { version: u.version || '' }),
      error: tr('upd.error', { error: u.error || '' }),
    }[u.phase] || '';
  const act = u.phase === 'ready' ? `<button class="btn" type="button" data-update="install">${tr('upd.install')}</button>`
    : u.phase === 'available' ? (u.mode === 'install' ? `<button class="btn" type="button" data-update="download">${tr('upd.download')}</button>` : `<button class="btn" type="button" data-update="open">${tr('upd.open')}</button>`)
    : `<button class="btn" type="button" data-update="check" ${u.phase === 'checking' || u.phase === 'downloading' ? 'disabled' : ''}>${tr('upd.check')}</button>`;
  el.innerHTML = `
    <div class="row"><div class="row-main"><span class="row-title" role="status" aria-live="polite">${esc(text)}</span><span class="row-sub">${esc(tr(u.mode === 'install' ? 'upd.help-install' : 'upd.help-notify'))}</span></div>${act}</div>
    <div class="row" data-key="autoUpdate"><div class="row-main"><span class="row-title">${tr('upd.auto')}</span><span class="row-sub">${tr('upd.auto-help')}</span></div><button class="btn btn-quiet set-reset" type="button" data-reset="autoUpdate" aria-label="${esc(tr('set.reset-one', { name: tr('upd.auto') }))}" hidden>${esc(tr('set.reset'))}</button><label class="switch"><input type="checkbox" role="switch" data-update-auto ${S.settings.autoUpdate === true ? 'checked' : ''} aria-label="${tr('upd.auto')}"></label></div>`;
}
async function initUpdates() {
  S.update = await folio.update.state().catch(() => null);
  let told = null;
  folio.update.onState((u) => {
    S.update = u; paintUpdates();
    if (u.phase === 'available' && told !== u.version) { told = u.version; toast(tr('upd.available', { version: u.version || '' }), { action: [tr('upd.see'), () => openSettings('updates')] }); }
  });
  events.on('click', '[data-update]', async (e, b) => {
    const k = b.dataset.update;
    try { if (k === 'check') await folio.update.check(); else if (k === 'download') await folio.update.download(); else if (k === 'install') { if (await saveAllOrAsk()) await folio.update.install(); } else if (k === 'open') await folio.update.openRelease(); }
    catch (er) { toast(er.message, { kind: 'error' }); }
  });
  events.on('change', '[data-update-auto]', async (e) => {
    S.settings.autoUpdate = await folio.update.setAuto(e.target.checked);
  });
}

/* ============ chat mode (docs/explanation/chat-mode.md): Work | Chat, loaded on demand ============ */
let chatP = null;
function chatMod() {
  return (chatP ||= import('./chat.js').then((m) => ({ m, view: m.createChat({
    folio, host: $('#chat'), toast, openSettings: (which) => openSettings(typeof which === 'string' ? which : undefined),
    openNote: (p) => { setChatLayout('dock'); openFile(p).catch((e) => toast(e.message, { kind: 'error' })); },
    setLayout: setChatLayout, getLayout: () => chatLayout(), prompt: (o) => prompt({ ...o, validate: false }), confirm: confirmSheet,
  }) })));
}
const chatLayout = () => (S.settings.chatLayout === 'dock' ? 'dock' : 'full');
const appMode = () => (S.workspace && S.settings.chatModes?.[S.workspace] === 'chat' ? 'chat' : 'work');
let chatShown = { mode: 'work', ws: null };
function applyAppMode() {
  const mode = appMode(), layout = chatLayout();
  app.dataset.appMode = mode; app.dataset.chatLayout = layout;
  $('#chat').hidden = mode !== 'chat'; $('#chat').dataset.folder = S.workspace ? S.workspace.split(/[\\/]/).filter(Boolean).pop() : '';
  $$('#mode-switch button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.setMode === mode)));
  // the work surface is out of reach (not just out of sight) while the chat covers it
  for (const sel of ['#pane-rich', '#pane-editor', '#pane-preview', '#pane-surface', '#outline', '#history', '#pane-divider']) { const el = $(sel); if (el) el.inert = mode === 'chat' && layout === 'full'; }
  const entered = mode === 'chat' && (chatShown.mode !== 'chat' || chatShown.ws !== S.workspace); chatShown = { mode, ws: S.workspace };
  if (mode === 'chat') chatMod().then(({ view }) => { view.paintLayoutBtn(); if (entered) return view.show(); }).catch((e) => toast(e.message, { kind: 'error' })); // the composer takes focus on entering, not on every layout change
  layoutPanes();
}
let modeWrite = Promise.resolve();
async function setAppMode(mode) {
  if (mode === 'chat' && !S.workspace) { toast(tr('chat.open-folder-first')); return; }
  if (!S.workspace) return;
  const ws = S.workspace; modeWrite = modeWrite.then(() => saveSetting({ chatModes: { ...(S.settings.chatModes || {}), [ws]: mode } })).catch(() => {}); // one at a time, each built on the last saved map
  await modeWrite;
  applyAppMode();
}
async function setChatLayout(layout) { await saveSetting({ chatLayout: layout }); applyAppMode(); }

/** Settings → Optional features opened for one download row (live captions' speech model): scrolled to, marked and focused; nothing starts by itself */
function revealFeaturePart(part) {
  let tries = 0;
  const look = () => {
    const row = document.querySelector(`#set-features [data-part-row="${part}"]`);
    if (!row) { if (++tries < 40) setTimeout(look, 100); return; }
    for (const r of document.querySelectorAll('#set-features [data-highlight]')) delete r.dataset.highlight;
    row.dataset.highlight = 'true'; row.scrollIntoView({ block: 'center' }); row.querySelector('button')?.focus();
  };
  look();
}
/* ============ meeting recorder (optional feature, loaded on demand) ============ */
let meetingP = null;
function meeting() {
  return (meetingP ||= import('./meeting.js').then(({ createMeeting }) => createMeeting({
    $, esc, toast, confirm: confirmSheet, prompt, openSettings,
    openFile: (p) => openFile(p).catch((e) => toast(e.message, { kind: 'error' })),
    refreshTree: () => refreshTree().catch(() => {}),
    onFeature: paintRecordButton,
  })));
}
/** the sidebar's record button: one click starts, one click stops; shown only when the recorder is on and its speech model is downloaded */
function paintRecordButton(f) {
  const b = $('#btn-record'); if (!b) return;
  b.hidden = !(f?.supported && f.enabled && f.required?.ready);
  if (!b.innerHTML) { b.innerHTML = icons.mic; b.onclick = () => b.getAttribute('aria-disabled') === 'true' || meeting().then((m) => m.quickToggle()).catch((e) => toast(e.message, { kind: 'error' })); }
}
function initRecordButton() {
  folio.meeting.onState((s) => { // always listening (cheap), so the button is right even before the recorder code is loaded
    const b = $('#btn-record'); if (!b) return; const live = s?.phase === 'recording', starting = s?.phase === 'starting';
    b.dataset.recording = live; b.setAttribute('aria-disabled', starting); // the name says the action; while the engine loads there is nothing to stop yet
    const l = tr(starting ? 'mtg.starting' : live ? 'mtg.stop-recording' : 'mtg.record'); b.setAttribute('aria-label', l); b.dataset.tip = l;
  });
  folio.meeting.onAutoStart(({ title }) => meeting().then((m) => m.start({ title })).catch((e) => toast(e.message, { kind: 'error' })));
  if (S.platform === 'win32') setTimeout(() => folio.features.list().then(([f]) => paintRecordButton(f)).catch(() => {}), 1500); // after startup, so it costs nothing there
}

/* ============ link health: every broken reference in the workspace, grouped by page ============ */
async function openLinkHealth() {
  const d = $('#sheet-links');
  const broken = await folio.brokenLinks().catch(() => []);
  const byFile = new Map(); for (const b of broken) { if (!byFile.has(b.path)) byFile.set(b.path, []); byFile.get(b.path).push(b); }
  d.innerHTML = `<div class="sheet-head"><div><h2 id="links-title">${esc(tr('links.title'))}</h2><p>${esc(broken.length ? tr('links.summary', { n: broken.length, files: byFile.size }) : tr('links.none'))}</p></div><button class="icon-btn" type="button" data-close-sheet aria-label="${esc(tr('help.close'))}">${icons.close}</button></div>
    <div class="sheet-body">${[...byFile]
      .map(
        ([p, rows]) =>
          `<section class="group"><h3>${esc(stem(p))}</h3><ul class="links-list">${rows
            .map((b) => {
              const nm = /^\[\[([^\]|#]+)\]\]$/.exec(b.ref)?.[1]?.trim();
              return `<li><button type="button" class="link-open" data-open="${esc(p)}" data-line="${b.line}"><span class="bl-ref">${esc(b.ref)}</span><span class="bl-kind">${esc(tr('links.line', { n: b.line }))}</span></button>${nm ? `<button type="button" class="btn btn-quiet" data-create="${esc(nm)}">${esc(tr('links.create'))}</button>` : ''}</li>`;
            })
            .join('')}</ul></section>`,
      )
      .join('')}</div>`;
  d.onclick = async (e) => {
    const o = e.target.closest('[data-open]'); if (o) { d.close(); return openFile(o.dataset.open, { line: Number(o.dataset.line) }); }
    const c = e.target.closest('[data-create]'); if (!c) return;
    try { await folio.create(c.dataset.create + '.md', `# ${c.dataset.create}\n\n`); await refreshTree(); toast(tr('links.created', { name: c.dataset.create })); openLinkHealth(); } catch (er) { toast(er.message, { kind: 'error' }); }
  };
  if (!d.open) d.showModal();
}

/* ============ help sheet (shortcuts from the commands themselves, so it can't drift) ============ */
function openHelp(query = '') {
  const d = $('#sheet-help');
  const draw = (q) => {
    const secs = helpSections(COMMANDS, keyLabel, q);
    $('#help-body', d).innerHTML = secs.length
      ? secs
          .map(
            (s) =>
              `<section class="group" aria-labelledby="help-${s.id}"><h3 id="help-${s.id}">${esc(s.title)}</h3><dl class="help-list">${s.rows.map(([a, b]) => `<div><dt>${s.id === 'syntax' ? `<code>${esc(a)}</code>` : esc(a)}</dt><dd>${s.id === 'shortcuts' ? `<kbd>${esc(b)}</kbd>` : esc(b)}</dd></div>`).join('')}</dl></section>`,
          )
          .join('')
      : `<p class="info-empty">${esc(tr('help.none'))}</p>`;
  };
  if (!d.open) {
    d.innerHTML = `<div class="sheet-head"><div><h2 id="help-title">${esc(tr('help.title'))}</h2></div><button class="icon-btn" type="button" data-close-sheet aria-label="${esc(tr('help.close'))}">${icons.close}</button></div>
      <div class="sheet-body"><input class="input help-search" id="help-search" type="search" name="help-search" autocomplete="off" aria-label="${esc(tr('help.search'))}" placeholder="${esc(tr('help.search'))}" value="${esc(query)}"><div id="help-body"></div></div>`;
    $('#help-search', d).addEventListener('input', (e) => draw(e.target.value));
    d.showModal();
  }
  draw(query); $('#help-search', d).focus();
}

/* command titles come from the catalogue (cmd.<id>); English stays in `en`, which the dedupe below compares against */
/** the open board against its last saved version that differs from it, or against the last commit: changes drawn on the canvas */
async function showBoardChanges(since) {
  const t = activeTab();
  if (curType() !== 'board' || !t?.path) return toast(tr('app.open-a-board-first'));
  let base = null;
  try {
    if (since === 'commit') { const c = (await folio.historyGit?.(t.path).catch(() => [])) || []; if (c[0]) base = await folio.historyGitGet(t.path, c[0].hash); }
    else for (const v of (await folio.historyList(t.path)).slice(0, 30)) { const x = await folio.historyGet(t.path, v.id); if (x != null && x !== t.text) { base = x; break; } }
  } catch (e) { console.error('[board] changes', e); }
  if (base == null) return toast(tr(since === 'commit' ? 'app.board-no-commit' : 'app.board-no-version'));
  curSurface()?.showChanges?.(base, tr(since === 'commit' ? 'board.changes-since-commit' : 'board.changes-since-version'));
}
function localizeCommands() { for (const c of COMMANDS) { c.en ??= c.title; const k = c.id === 'reveal' && S.platform === 'darwin' ? 'cmd.reveal-mac' : `cmd.${c.id}`; const v = tr(k); c.title = v === k ? c.en : v; } }

/* ============ palette ============ */
/* ---------- back and forward between notes ---------- */
const nav = { list: [], i: -1, busy: false };
function navRecord(p) {
  if (nav.busy || nav.list[nav.i] === p) return;
  nav.list.length = nav.i + 1; nav.list.push(p);
  if (nav.list.length > 100) nav.list.shift();
  nav.i = nav.list.length - 1;
}
function navFind(d) { for (let j = nav.i + d; j >= 0 && j < nav.list.length; j += d) if (S.files.includes(nav.list[j])) return j; return -1; }
async function navGo(d) {
  const j = navFind(d); if (j < 0) return;
  nav.busy = true;
  try { await openFile(nav.list[j]); nav.i = j; } catch (e) { toast(e.message, { kind: 'error' }); } finally { nav.busy = false; }
  updateHistoryButtons();
}

/* ---------- undo and redo ---------- */
const actions = createActionLog(50);
/** where Undo and Redo go right now: the editor with focus, else the visible document view */
function docTarget() {
  const dom = document.activeElement?.closest?.('.cm-editor');
  const v = dom && EditorView.findFromDOM(dom);
  if (v) return { run: (d) => (d === 'undo' ? cmUndo(v) : cmRedo(v)), can: (d) => (d === 'undo' ? undoDepth(v.state) : redoDepth(v.state)) > 0 };
  const type = curType();
  if (type !== 'md' && app.dataset.modeView !== 'code') {
    const sf = curSurface();
    if (sf?.undo) return { run: (d) => sf[d](), can: (d) => (d === 'undo' ? sf.canUndo() : sf.canRedo()) };
  }
  if (type === 'md' && isRich()) return { run: (d) => rich[d](), can: (d) => (d === 'undo' ? rich.canUndo() : rich.canRedo()) };
  return { run: (d) => editor[d](), can: (d) => (d === 'undo' ? editor.canUndo() : editor.canRedo()) };
}
function editUndo(dir) {
  const a = document.activeElement;
  if (a?.matches?.('input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea')) { document.execCommand(dir); return; }
  if (a?.closest?.('#sidebar')) return fileUndo(dir); // in the file list, Undo means the last file action
  if (!S.active) return;
  docTarget().run(dir);
  updateHistoryButtons();
}
async function fileUndo(dir) {
  const op = actions.peek(dir);
  if (!op) return toast(dir === 'undo' ? 'No file action to undo.' : 'No file action to redo.');
  if (op.scope !== S.workspace) { actions.clear(); return toast('That action belongs to another folder.', { kind: 'error' }); }
  try { await actions.run(dir); toast(`${dir === 'undo' ? 'Undid' : 'Redid'}: ${op.label}.`); }
  catch (e) { toast(e.message, { kind: 'error' }); }
  await refreshTree(); updateHistoryButtons();
}
function updateHistoryButtons() {
  const t = S.active ? docTarget() : null;
  // one Undo/Redo pair: the ribbon's when the page has a ribbon, the top bar's otherwise (#518)
  const ribbonHas = [...document.querySelectorAll('.ribbon [data-cmd="undo"]')].some((b) => b.getBoundingClientRect().width > 0);
  $('#btn-undo').hidden = $('#btn-redo').hidden = ribbonHas;
  $('#btn-undo').disabled = !t || !t.can('undo');
  $('#btn-redo').disabled = !t || !t.can('redo');
  $('#btn-back').disabled = navFind(-1) < 0;
  $('#btn-forward').disabled = navFind(1) < 0;
}
const historySoon = debounce(() => updateHistoryButtons(), 60);

/** Ask your AI from inside Folio. With chat mode set up the instruction and the selected text go to the chat agent (the edit arrives as a
 *  normal chat edit: reviewable per change, undoable with Undo this step). Without it the request is queued for an outside assistant, which fetches it with get_ai_requests. */
async function askAi() {
  const t = activeTab(); if (!t) return;
  const line = S.cursor.line, ws = S.workspace; // read before the prompt: the user may switch notes (or folders) while it is open
  const selection = (S.cursor.selection || window.getSelection()?.toString() || '').trim();
  const st = await folio.chat.state().catch(() => null);
  const viaChat = askRoute(st) === 'chat';
  const fresh = { value: false };
  const text = await prompt({
    title: tr('app.ask-ai-title'),
    label: tr(selection ? 'app.ask-ai-label-selection' : 'app.ask-ai-label'),
    hint: tr(viaChat ? 'app.ask-ai-hint-chat' : 'app.ask-ai-hint'),
    action: tr('app.ask-ai-send'),
    validate: false,
    check: viaChat && st.current ? { label: tr('app.ask-ai-new-chat'), state: fresh } : null,
  });
  if (!text) return;
  if (!viaChat) {
    try { await folio.askAi({ path: t.path, instruction: text, selection, line }); toast(tr('app.ask-ai-queued'), { action: [tr('app.ask-ai-setup-chat'), () => openSettings('chat')] }); }
    catch (e) { toast(tr('app.could-not-undo-message', { message: e.message }), { kind: 'error' }); }
    return;
  }
  if (S.workspace !== ws || t.dead) return; // the folder was left while the dialog was open: nothing is saved or sent
  flushSurface({ keepEditing: true }); await saveTab(t); // the agent edits the file on disk: what is still being typed reaches it first
  if (t.text !== t.saved || S.workspace !== ws) return;
  if (appMode() !== 'chat') await setAppMode('chat');
  if (chatLayout() === 'full') await setChatLayout('dock'); // the note stays beside the chat, so the change shows where it was asked
  try { const { view } = await chatMod(); if (S.workspace !== ws) return; await view.ask({ path: t.path, instruction: text, selection, line, fresh: fresh.value, workspace: ws }); }
  catch (e) { toast(e.message, { kind: 'error' }); }
}

const COMMANDS = [
  { id: 'ask-ai', title: 'Ask AI about this note…', run: () => askAi() },
  { id: 'write-ai', title: 'AI Writer…', key: 'Mod+J', run: () => writerUI?.open() },
  { id: 'undo', title: 'Undo', key: 'Mod+Z', run: () => editUndo('undo') },
  { id: 'redo', title: 'Redo', key: 'Mod+Shift+Z', run: () => editUndo('redo') },
  { id: 'undo-file', title: 'Undo last file action', key: 'Mod+Alt+Z', run: () => fileUndo('undo') },
  { id: 'redo-file', title: 'Redo file action', key: 'Mod+Alt+Shift+Z', run: () => fileUndo('redo') },
  { id: 'nav-back', title: 'Go back', get key() { return S.platform === 'darwin' ? 'Mod+Alt+Left' : 'Alt+Left'; }, run: () => navGo(-1) },
  { id: 'nav-forward', title: 'Go forward', get key() { return S.platform === 'darwin' ? 'Mod+Alt+Right' : 'Alt+Right'; }, run: () => navGo(1) },
  { id: 'new-note', title: 'New note', key: 'Mod+N', run: () => newNote() },
  { id: 'new-from-template', title: 'New page from a template…', run: () => templateGallery('new') },
  { id: 'template-gallery', title: 'Templates: browse the gallery', run: () => templateGallery('insert') },
  { id: 'save-as-template', title: 'Save this page as a template', run: () => (curType() === 'md' && S.active ? writeTemplate(stem(S.active), setMeta(activeTab().text, { description: '', category: 'General' })).then((p) => toast(`Saved as a template: ${p}.`)) : toast('Open a page first.')) },
  { id: 'comment', title: 'Comment on the selection', key: 'Mod+Alt+M', run: () => rich.run('comment') },
  { id: 'suggest-mode', title: 'Suggesting: on or off (track changes)', run: () => rich.run('suggest') },
  { id: 'review-pane', title: 'Show or hide comments and suggestions', run: () => rich.run('reviewPane') },
  { id: 'accept-all', title: 'Accept all suggestions', run: () => rich.run('acceptAll') },
  { id: 'reject-all', title: 'Reject all suggestions', run: () => rich.run('rejectAll') },
  { id: 'lock-page', title: 'Lock or unlock this page', run: () => (curType() === 'md' && S.active ? setPageLock(S.active, !isLocked(S.active)) : toast(tr('app.open-a-page-first'))) },
  { id: 'toggle-all-toggles', title: 'Expand or collapse all toggles', key: 'Mod+Alt+Shift+T', run: () => toggleAllToggles() },
  { id: 'expand-toggles', title: 'Expand all toggles', run: () => toggleAllToggles(true) },
  { id: 'collapse-toggles', title: 'Collapse all toggles', run: () => toggleAllToggles(false) },
  { id: 'insert-template', title: 'Insert template…', key: 'Mod+Alt+T', run: () => insertTemplateCmd() },
  { id: 'template-button', title: 'Insert template button', run: () => insertTemplateButton() },
  { id: 'home', title: 'Home: all files', key: 'Mod+Alt+H', run: () => (S.workspace ? home.open() : chooseFolder()) },
  { id: 'daily-note', title: 'Open today’s daily note', key: 'Mod+Alt+D', run: () => (S.workspace ? openDailyNote(todayKey()) : chooseFolder()) },

  { id: 'new-folder', title: 'New folder', run: () => newFolder(dirOf(S.active || '')) },
  { id: 'open-folder', title: 'Open folder…', key: 'Mod+O', run: chooseFolder },
  { id: 'quick-open', title: 'Search pages…', key: 'Mod+P', run: () => openSearch() },
  { id: 'go-to-note', title: 'Go to note by name…', run: () => openSearch({ titleOnly: true }) },
  { id: 'search', title: 'Search all notes', key: 'Mod+Shift+F', run: focusSearch },
  { id: 'find', title: 'Find in note', key: 'Mod+F', run: () => (isRich() && curType() === 'md' ? rich.find(false) : editor.run('find')) },
  { id: 'replace', title: 'Find and replace in note', key: 'Mod+H', run: () => (isRich() && curType() === 'md' ? rich.find(true) : editor.run('find')) },
  { id: 'word-count', title: 'Word count', key: 'Mod+Shift+C', run: () => (isRich() ? rich.run('counts') : toast(`${$('#st-words').textContent}`)) },
  { id: 'ribbon-full', title: 'Ribbon: show the full ribbon (tabs like Word)', run: () => rich.setRibbonMode('full') },
  { id: 'ribbon-compact', title: 'Ribbon: show the simplified ribbon', run: () => rich.setRibbonMode('compact') },
  { id: 'format-painter', title: 'Format painter', key: 'Mod+Alt+C', run: () => rich.run('painter') },
  { id: 'typewriter', title: 'Typewriter scrolling', run: () => rich.run('typewriter') },
  { id: 'page-zoom-in', title: 'Page zoom in', run: () => rich.zoom(1) },
  { id: 'page-zoom-out', title: 'Page zoom out', run: () => rich.zoom(-1) },
  { id: 'page-zoom-reset', title: 'Page zoom 100%', run: () => rich.zoom(0) },
  { id: 'mode-edit', title: 'View: write or visual', key: 'Mod+1', run: () => setView(viewsFor(curType())[0][0]) },
  { id: 'mode-split', title: 'View: split', key: 'Mod+2', run: () => setView('split') },
  { id: 'mode-preview', title: 'View: read or code', key: 'Mod+3', run: () => { const v = viewsFor(curType())[2]; if (v) setView(v[0]); } },
  { id: 'toggle-sidebar', title: 'Toggle sidebar', key: 'Mod+\\', run: toggleSidebar },
  { id: 'toggle-outline', title: 'Toggle outline', key: 'Mod+Shift+O', run: toggleOutline },
  { id: 'focus', title: 'Focus mode', key: 'Mod+.', run: toggleFocus },
  { id: 'link-health', title: 'Check links in all pages…', run: () => openLinkHealth() },
  { id: 'help', title: 'Help: shortcuts and syntax', key: 'F1', run: () => openHelp() },
  { id: 'chat-mode', title: 'Chat mode', run: () => setAppMode('chat') },
  { id: 'work-mode', title: 'Work mode', run: () => setAppMode('work') },
  { id: 'ai', title: 'Connect AI assistants…', key: 'Mod+Shift+A', run: openAiSheet },
  { id: 'assets-clean', title: 'Files: clean up unused files…', run: () => openAssets() },
  { id: 'assets-ask', title: 'Files: ask before removing a file from the folder', run: () => { saveSetting({ assetRemoval: 'ask' }); toast('Folio will ask when a file is removed from a page.'); } },
  { id: 'history', title: 'Version history', key: 'Mod+Alt+Shift+H', run: () => openHistory() },
  { id: 'name-version', title: 'Name the current version…', key: 'Mod+Alt+Shift+S', run: () => nameCurrentVersion() },
  { id: 'export', title: 'Export…', key: 'Mod+Shift+E', run: () => openExport() },
  { id: 'export-docx', title: 'Export as Word…', run: () => exportAs('docx') },
  { id: 'open-comments', title: 'Open comments in this folder', run: () => openCommentsPanel() },
  { id: 'import-document', title: 'Import a document or another app’s export (Word, HTML, Markdown, Notion, Evernote, OPML)…', run: () => importDocument() },
  { id: 'paste-plain', title: 'Paste as plain text', key: 'Mod+Shift+V', run: () => pastePlain() },
  { id: 'export-html', title: 'Export as HTML…', run: () => exportAs('html') },
  { id: 'export-md', title: 'Export as portable Markdown…', run: () => exportAs('md') },
  { id: 'export-pptx', title: 'Export slides as PowerPoint…', run: () => (curType() === 'slides' ? exportAs('pptx') : toast('Open a slides document first.')) },
  { id: 'export-png', title: 'Export slides as pictures (PNG)…', run: () => (curType() === 'slides' ? exportAs('png') : toast('Open a slides document first.')) },
  { id: 'export-gif', title: 'Export slides as an animated GIF…', run: () => (curType() === 'slides' ? exportAs('gif') : toast('Open a slides document first.')) },
  { id: 'export-mp4', title: 'Export slides as a video (MP4)…', run: () => (curType() === 'slides' ? exportAs('mp4') : toast('Open a slides document first.')) },
  { id: 'export-webm', title: 'Export slides as a video (WebM)…', run: () => (curType() === 'slides' ? exportAs('webm') : toast('Open a slides document first.')) },
  { id: 'import-pptx', title: 'Import PowerPoint or template (.pptx, .potx, .potm, .otp, .odp)…', run: () => importPowerPointFile() },
  { id: 'export-handouts', title: 'Export slide handouts as PDF…', run: async () => {
    if (curType() !== 'slides') return toast('Open a slides document first.');
    const n = await prompt({ title: 'Export handouts', label: 'Slides per page', value: '3', hint: '1, 2, 3, 4, 6 or 9. Three per page adds lines for notes.', action: 'Export' });
    if (!n) return; const per = parseInt(n, 10);
    if (![1, 2, 3, 4, 6, 9].includes(per)) return toast('Choose 1, 2, 3, 4, 6 or 9 slides per page.', { kind: 'error' });
    curSurface()?.exportHandouts?.({ perPage: per });
  } },
  { id: 'board-changes-version', title: 'Show board changes since the last saved version', run: () => showBoardChanges('version') },
  { id: 'board-changes-commit', title: 'Show board changes since the last commit', run: () => showBoardChanges('commit') },
  { id: 'export-notes', title: 'Export slide notes pages as PDF…', run: () => (curType() === 'slides' ? curSurface()?.exportHandouts?.({ notes: true }) : toast('Open a slides document first.')) },
  { id: 'present', title: 'Present slides', key: 'Mod+Enter', run: () => {
    if (curType() !== 'slides') return toast('Open a slides document to present it.');
    loadSurface('slides').then(() => { if (curType() === 'slides') (curSurface() || surfaceFor('slides'))?.present(); }, (e) => toast(e.message, { kind: 'error' })); // the editor may still be loading
  } },
  { id: 'new-slides', title: 'New slides…', run: () => newNote(undefined, 'slides') },
  { id: 'export-pdf', title: 'Export as PDF…', run: () => exportAs('pdf') },
  { id: 'reveal', title: 'Show in folder', run: () => folio.reveal(S.active || '') },
  { id: 'rename', title: 'Rename note…', run: () => S.active && renamePath(S.active, false) },
  { id: 'trash', title: 'Move note to Trash', run: () => S.active && trashPath(S.active, false) },
  { id: 'duplicate', title: 'Duplicate note', run: () => S.active && duplicatePath(S.active, false) },
  { id: 'move-to', title: 'Move note to…', run: () => S.active && moveToPicker(S.active, false) },
  { id: 'copy-page-link', title: 'Copy link to note', run: () => copyPageLink(S.active) },
  { id: 'page-info', title: 'Page info', run: () => { if (S.active) setDock('info', { focus: true }); } },
  { id: 'toggle-favorite', title: 'Add to or remove from favorites', run: () => toggleFav(S.active) },
  { id: 'settings', title: 'Settings…', key: 'Mod+,', run: () => openSettings() },
  // each category of Settings straight from the palette
  { id: 'settings-general', title: 'Settings: General', run: () => openSettings('general') },
  { id: 'settings-appearance', title: 'Settings: Appearance', run: () => openSettings('appearance') },
  { id: 'settings-pages', title: 'Settings: Pages and writing', run: () => openSettings('pages') },
  { id: 'settings-dates', title: 'Settings: Dates and time', run: () => openSettings('dates') },
  { id: 'settings-ai', title: 'Settings: AI', run: () => openSettings('ai') },
  { id: 'settings-features', title: 'Settings: Optional features', run: () => openSettings('features') },
  { id: 'reopen-tab', title: 'Reopen closed tab', key: 'Mod+Shift+T', run: () => reopenClosedTab() },
  { id: 'toggle-theme', title: 'Switch between light and dark', run: () => saveSetting({ theme: S.dark ? 'light' : 'dark' }) }, // A7: Notion's Ctrl+Shift+L is Align left here, so no shortcut
  { id: 'meeting', title: 'Record a meeting… / Stop recording', run: () => meeting().then((m) => m.toggle()) },
  { id: 'bold', title: 'Format: bold', key: 'Mod+B', run: () => fmt('bold') },
  { id: 'italic', title: 'Format: italic', key: 'Mod+I', run: () => fmt('italic') },
  { id: 'underline', title: 'Format: underline', key: 'Mod+U', run: () => fmt('underline') },
  { id: 'highlight', title: 'Format: highlight', key: 'Mod+Shift+H', run: () => fmt('highlight') },
  { id: 'link', title: 'Format: link', key: 'Mod+K', run: () => fmt('link') },
  { id: 'code', title: 'Format: inline code', key: 'Mod+E', run: () => fmt('code') },
  { id: 'task', title: 'Format: checklist', key: 'Mod+L', run: () => fmt('task') },
  { id: 'quote', title: 'Format: quote', run: () => fmt('quote') },
  { id: 'h1', title: 'Format: heading 1', key: 'Mod+Alt+1', run: () => fmt('heading', 1) },
  { id: 'h2', title: 'Format: heading 2', key: 'Mod+Alt+2', run: () => fmt('heading', 2) },
  { id: 'h3', title: 'Format: heading 3', key: 'Mod+Alt+3', run: () => fmt('heading', 3) },
  { id: 'table', title: 'Insert table', run: () => (isRich() ? rich.run('table') : editor.insert('\n| Column | Column |\n| --- | --- |\n|  |  |\n')) },
  { id: 'image', title: 'Insert image…', run: () => (isRich() ? rich.run('image') : folio.pickImage(S.active).then((r) => r && editor.insert(`![image](${r})`)).catch((e) => toast(e.message, { kind: 'error' }))) },
  { id: 'mermaid', title: 'Insert diagram (Mermaid)', run: () => insertMd('\n```mermaid\nflowchart LR\n  A[Idea] --> B[Draft] --> C[Shipped]\n```\n') },
  { id: 'insert-ref', title: 'Insert reference to another document…', key: 'Mod+Shift+K', run: () => insertRef('link') },
  { id: 'insert-value', title: 'Insert live value from another document…', run: () => insertRef('value') },
  { id: 'insert-embed', title: 'Embed part of another document…', run: () => insertRef('embed') },
  { id: 'callout', title: 'Insert callout', run: () => insertMd('\n> [!NOTE]\n> \n') },
  { id: 'superscript', title: 'Format: superscript', key: 'Mod+Shift+.', run: () => pageFmt('superscript', '<sup>', '</sup>') },
  { id: 'subscript', title: 'Format: subscript', key: 'Mod+Shift+,', run: () => pageFmt('subscript', '<sub>', '</sub>') },
  { id: 'math', title: 'Insert maths (inline)', key: 'Mod+Shift+M', run: () => pageFmt('inlineMath', '$', '$') },
  { id: 'math-block', title: 'Insert maths block', run: () => (isRich() ? rich.run('blockMath') : editor.insert('\n$$\n\n$$\n')) },
  { id: 'footnote', title: 'Insert footnote', key: 'Mod+Alt+F', run: () => (isRich() ? rich.run('footnote') : editor.insert('[^1]')) },
  { id: 'hidden-comment', title: 'Format: hidden comment', run: () => pageFmt('hiddenComment', '%%', '%%') },
  { id: 'colour', title: 'Format: text colour…', run: () => (isRich() ? rich.run('colour') : pageFmt(null, '[', ']{color=red}')) },
  { id: 'align-left', title: 'Align left', key: 'Mod+Shift+L', run: () => isRich() && rich.run('alignLeft') },
  { id: 'align-center', title: 'Centre', key: 'Mod+Alt+E', run: () => isRich() && rich.run('alignCenter') },
  { id: 'align-right', title: 'Align right', key: 'Mod+Shift+R', run: () => isRich() && rich.run('alignRight') },
  { id: 'align-justify', title: 'Justify', key: 'Mod+Shift+J', run: () => isRich() && rich.run('alignJustify') },
  { id: 'close-folder', title: 'Close folder', run: async () => { if (!(await saveAllOrAsk())) return; for (const t of S.tabs) t.dead = true; S.writesFrozen = false; await folio.closeWorkspace(); S.settings.workspace = null; actions.clear(); nav.list = []; nav.i = -1; showWelcome(); } },
];
/* everything the / menu offers is in the palette too (the Write view inserts it, the source view types its Markdown) */
for (const it of INSERTS) {
  const title = `${tr(it.turn ? 'app.turn-into' : 'app.insert-colon')}: ${it.label}`;
  if (COMMANDS.some((c) => c.title.toLowerCase().replace(/…$/, '') === title.toLowerCase())) continue;
  COMMANDS.push({ id: 'ins-' + it.id, title, key: it.key, run: () => {
    if (curType() !== 'md') return toast(tr('app.this-inserts-into-pages'));
    if (isRich()) return rich.insert(it.id);
    if (it.md != null) return insertMd(it.md);
    toast(tr('app.switch-to-the-write-view-to-insert-thi'));
  } });
}
function fmt(id, n) {
  if (isRich()) { if (id === 'heading') return rich.editor.chain().focus().toggleHeading({ level: n }).run(); return rich.run(id); }
  if (id === 'heading') return editor.run('heading', n);
  return editor.run(id);
}
/* page formatting from the palette: the Write view runs the command, the source view wraps the selection */
function pageFmt(id, before, after) {
  if (isRich() && id) return rich.run(id);
  if (!isRich() && editor.wrap) return editor.wrap(before, after);
  return insertMd(before + after);
}
function insertMd(md) {
  if (isRich()) { rich.editor.chain().focus().insertContent(md, { contentType: 'markdown' }).run(); return; }
  editor.insert(md);
}
/* the search window (Ctrl+P): recent pages, titles and content, preview; Title only is the old Go to note */
const searchWin = createSearchWindow({
  workspace: () => S.workspace, files: () => S.files, isOpen: (p) => !!tabOf(p), stem, dirOf, dirs: () => allDirs(), icons,
  typeIcon: (p) => typeIcon(docTypeAny(p)), textOf, render: (m) => render(m), absUrl: (rel) => folio.absUrl(normalize(rel)),
  find: (q, o) => folio.find(q, o), creators: () => folio.historyCreators(), recents, get isMac() { return S.platform === 'darwin'; },
  open: (p, o) => openFile(p, o).catch((e) => toast(e.message, { kind: 'error' })),
  commands: (v) => { openPalette('commands'); const i = $('#palette-input'); i.value = v; updatePalette(); },
  create: async (q) => { try { const p = await folio.create(q.endsWith('.md') ? q : q + '.md', `# ${q.split('/').pop()}\n\n`); await refreshTree(); openFile(p); } catch (e) { toast(e.message, { kind: 'error' }); } },
});
function openSearch(o) { if ($('#palette') && !$('#palette').hidden) closePalette(); return searchWin.open(o); }
/* Mod+P reaches the window twice on some systems: the page's keydown and the menu's accelerator (macOS sends the key
   equivalent to the menu as well; on Windows and Linux the accelerator is not registered, see main.js). The second
   arrival within half a second is the same press: dropped, so it cannot select what was typed meanwhile. */
const quickOpenAt = { key: null, menu: null }; // null: that source has not fired (performance.now() starts near 0)
function openQuickSearch(from) {
  const now = performance.now(), other = from === 'key' ? 'menu' : 'key';
  if (quickOpenAt[other] != null && now - quickOpenAt[other] < 500) { quickOpenAt[other] = null; return; }
  quickOpenAt[from] = now; openSearch();
}
let pal = { mode: 'commands', items: [], sel: 0, opener: null };
document.addEventListener('folio:command-search', () => openPalette('commands')); // the ribbon's search-commands button
function openPalette(mode = 'commands', move = null) {
  pal = { mode, items: [], sel: 0, opener: document.activeElement, move };
  const input = $('#palette-input');
  input.value = mode === 'commands' ? '>' : '';
  input.placeholder = mode === 'move' ? (move.list ? tr('app.move-n-to', { n: move.list.length }) : tr('app.move-name-to', { name: move.isDir ? base(move.p) : stem(move.p) })) : tr(mode === 'commands' ? 'app.type-a-command' : mode === 'tabs' ? 'app.search-open-documents' : 'app.go-to-note');
  $('#palette-hint').textContent = mode === 'tabs' ? '' : mode === 'move' ? tr('app.move-to-hint') : mode === 'commands' ? 'Delete the > to search notes instead.' : 'Type > for commands.';
  $('#palette').hidden = false;
  $$('#app, .toasts').forEach((e) => (e.inert = true));
  input.focus();
  updatePalette();
}
function closePalette() { $('#palette').hidden = true; $$('#app, .toasts').forEach((e) => (e.inert = false)); pal.opener?.focus?.(); }
function updatePalette() {
  const raw = $('#palette-input').value;
  const isCmd = pal.mode !== 'move' && pal.mode !== 'tabs' && raw.startsWith('>');
  const q = isCmd ? raw.slice(1).trim() : raw.trim();
  if (pal.mode === 'move') {
    const list = pal.move.list || [pal.move]; const { p, isDir } = list[0]; const root = S.workspace ? S.workspace.split(/[\\/]/).filter(Boolean).pop() : tr('app.workspace-folder');
    const dirs = ['', ...allDirs()].filter((d) => (pal.move.list || d !== dirOf(p)) && !list.some((x) => x.isDir && (d === x.p || d.startsWith(x.p + '/'))));
    pal.items = dirs.map((d) => ({ d, label: d || root, f: q ? fuzzy(q, d || root) : { score: 0, marks: [] } })).filter((x) => x.f)
      .sort((a, b) => b.f.score - a.f.score).slice(0, 80)
      .map(({ d, label, f }) => ({ html: `${icons.folder}<span class="palette-title">${highlight(label, f.marks)}</span>${d ? '' : `<span class="palette-sub">${esc(tr('app.top-of-the-folder'))}</span>`}`,
        run: () => { if (d) S.expanded.add(d); return pal.move.list ? moveMany(list, d) : movePath(p, (d ? d + '/' : '') + base(p), isDir); } }));
  } else if (pal.mode === 'tabs') {
    pal.items = S.tabs.map((t) => ({ t, f: q ? fuzzy(q, stem(t.path)) : { score: 0, marks: [] } })).filter((x) => x.f).sort((a, b) => b.f.score - a.f.score)
      .map(({ t, f }) => ({ html: `${icons.doc}<span class="palette-title">${highlight(stem(t.path), f.marks.filter(([a]) => a < stem(t.path).length))}</span><span class="palette-sub">${esc(dirOf(t.path))}</span>`, run: () => activate(t.path) }));
  } else if (isCmd) {
    pal.items = COMMANDS.map((c) => ({ c, f: fuzzy(q, c.title) || (c.en && c.en !== c.title ? fuzzy(q, c.en) : null) })).filter((x) => x.f).sort((a, b) => b.f.score - a.f.score)
      .map(({ c, f }) => ({ html: `<span class="palette-title">${highlight(c.title, f.marks)}</span>${c.key ? `<kbd>${esc(keyLabel(c.key))}</kbd>` : ''}`, run: c.run }));
  } else {
    pal.items = S.files.map((p) => ({ p, f: fuzzy(q, stem(p)) || (q.includes('/') ? fuzzy(q, p) : null) })).filter((x) => x.f)
      .sort((a, b) => b.f.score - a.f.score || (tabOf(b.p) ? 1 : 0) - (tabOf(a.p) ? 1 : 0)).slice(0, 60)
      .map(({ p, f }) => ({ html: `${icons.doc}<span class="palette-title">${highlight(stem(p), f.marks.filter(([a]) => a < stem(p).length))}</span><span class="palette-sub">${esc(dirOf(p))}</span>`, run: () => openFile(p) }));
    if (q && !pal.items.length && S.workspace)
      pal.items.push({
        html: `${icons.plus}<span class="palette-title">${esc(tr('app.create-note-q', { q }))}</span>`,
        run: async () => {
          try {
            const p = await folio.create(q.endsWith('.md') ? q : q + '.md', `# ${q.split('/').pop()}\n\n`);
            await refreshTree();
            openFile(p);
          } catch (e) {
            toast(e.message, { kind: 'error' });
          }
        },
      });
  }
  pal.sel = Math.min(pal.sel, Math.max(0, pal.items.length - 1));
  $('#palette-list').innerHTML = pal.items.length ? pal.items.map((it, i) => `<li class="palette-item" role="option" id="pi-${i}" data-i="${i}" aria-selected="${i === pal.sel}">${it.html}</li>`).join('')
    : `<li class="palette-empty">${tr(S.workspace || isCmd ? 'app.no-matches' : 'app.open-a-folder-first')}</li>`;
  $('#palette-input').setAttribute('aria-activedescendant', pal.items.length ? `pi-${pal.sel}` : '');
}
function runPalette(i = pal.sel) { const it = pal.items[i]; if (!it) return; closePalette(); it.run(); }

/* ============ export ============ */
const EXPORT_KEY = 'folio.export';
const exportPrefs = () => {
  try {
    return {
      format: 'pdf',
      size: 'A4',
      landscape: false,
      margins: 'normal',
      pageNumbers: true,
      header: false,
      review: 'keep',
      ...JSON.parse(localStorage.getItem(EXPORT_KEY) || '{}'),
    };
  } catch {
    return { format: 'pdf', size: 'A4', landscape: false, margins: 'normal', pageNumbers: true, header: false, review: 'keep' };
  }
};
function openExport() {
  const t = activeTab(); if (!t) return toast(tr('app.open-a-note-to-export-it'));
  if (curType() !== 'md') return exportAs('pdf');
  const p = exportPrefs(); const d = $('#sheet-prompt');
  const seg = (name, opts, cur) => `<div class="segmented" role="radiogroup" aria-label="${name}">${opts.map(([v, l]) => `<button type="button" role="radio" data-${name}="${v}" aria-checked="${String(cur) === String(v)}">${l}</button>`).join('')}</div>`;
  d.classList.remove('sheet-small');
  d.innerHTML = `<form method="dialog">
    <div class="sheet-head"><div><h2 id="prompt-title">${esc(tr('app.export-title', { name: stem(t.path) }))}</h2><p>${tr('app.choose-a-format-and-how-the-pages-look')}</p></div><button class="icon-btn" type="button" data-cancel aria-label="${tr('app.close')}">${icons.close}</button></div>
    <div class="sheet-body">
      <section class="group"><h3>${tr('app.format')}</h3><div class="rows"><div class="row"><div class="row-main"><span class="row-title">${tr('app.file-type')}</span></div>${seg(
        'format',
        [
          ['pdf', 'PDF'],
          ['docx', tl('app', 'Word')],
          ['html', 'HTML'],
          ['md', tl('app', 'Markdown')],
        ],
        p.format,
      )}</div></div></section>
      <section class="group" data-pages><h3>${tr('app.pages')}</h3><div class="rows">
        <div class="row"><div class="row-main"><span class="row-title">${tr('app.paper')}</span></div>${seg(
          'size',
          [
            ['A4', 'A4'],
            ['Letter', 'Letter'],
            ['A5', 'A5'],
            ['Legal', 'Legal'],
          ],
          p.size,
        )}</div>
        <div class="row"><div class="row-main"><span class="row-title">${tr('app.orientation')}</span></div>${seg(
          'landscape',
          [
            ['false', tl('app', 'Portrait')],
            ['true', tl('app', 'Landscape')],
          ],
          p.landscape,
        )}</div>
        <div class="row"><div class="row-main"><span class="row-title">${tr('app.margins')}</span></div>${seg(
          'margins',
          [
            ['normal', tl('app', 'Normal')],
            ['narrow', tl('app', 'Narrow')],
            ['wide', tl('app', 'Wide')],
          ],
          p.margins,
        )}</div>
        <div class="row"><div class="row-main"><span class="row-title">${tr('app.page-numbers')}</span></div><label class="switch"><input type="checkbox" role="switch" name="pageNumbers" ${p.pageNumbers ? 'checked' : ''} aria-label="${tr('app.page-numbers')}"></label></div>
        <div class="row"><div class="row-main"><span class="row-title">${tr('app.title-in-the-header')}</span></div><label class="switch"><input type="checkbox" role="switch" name="header" ${p.header ? 'checked' : ''} aria-label="${tr('app.title-in-the-header')}"></label></div>
      </div></section>
      <section class="group" data-review><h3>${tr('app.suggestions-and-comments')}</h3><div class="rows"><div class="row"><div class="row-main"><span class="row-title">${tr('app.in-the-file')}</span><span class="row-sub" data-review-sub></span></div>${seg(
        'review',
        [
          ['keep', tl('app', 'Keep')],
          ['clean', tl('app', 'Final text only')],
        ],
        p.review,
      )}</div></div></section>
    </div>
    <div class="sheet-foot"><button class="btn" type="button" data-cancel>${tr('app.cancel')}</button><button class="btn btn-primary" type="submit">${tr('app.export-2')}</button></div></form>`;
  const sync = () => {
    d.querySelector('[data-pages]').hidden = !/^(pdf|docx)$/.test(p.format);
    d.querySelector('[data-review]').hidden = !/^(pdf|docx|html)$/.test(p.format) || !/\{(\+\+|--|~~|==|>>)/.test(t.text);
    d.querySelector('[data-review-sub]').textContent = tr(p.format === 'docx' ? 'app.review-docx' : 'app.review-clean');
    for (const b of d.querySelectorAll('[role=radio]')) { const k = Object.keys(b.dataset)[0]; b.setAttribute('aria-checked', String(String(p[k]) === b.dataset[k])); }
  };
  d.onclick = (e) => {
    if (e.target.closest('[data-cancel]')) return d.close();
    const b = e.target.closest('[role=radio]'); if (!b) return;
    const k = Object.keys(b.dataset)[0]; p[k] = k === 'landscape' ? b.dataset[k] === 'true' : b.dataset[k]; sync();
  };
  d.onchange = (e) => { if (e.target.name) { p[e.target.name] = e.target.checked; } };
  d.onsubmit = (e) => { e.preventDefault(); try { localStorage.setItem(EXPORT_KEY, JSON.stringify(p)); } catch { /* already gone */ } d.close(); exportAs(p.format, p); };
  sync(); d.showModal(); d.querySelector('button[type=submit]').focus();
}
const exportText = (t, o) => (o?.review === 'clean' ? cleanCm(t.text) : t.text);
/** save open pages under `dir` before something reads them from disk (folder export); throws when one cannot be saved */
async function saveDirtyUnder(dir) {
  if (isRich()) rich.flush?.(); else flushSurface(); // a board or slides surface hands its edits to the tab first
  for (const t of S.tabs.filter((x) => !x.dead && x.text !== x.saved && x.path.startsWith(dir + '/'))) { await saveTab(t).catch(() => {}); if (t.text !== t.saved) throw new Error(tr('app.move-not-saved', { name: stem(t.path) })); }
}
/** a new page at rel, or rel with " 2", " 3"… when that name is taken; returns the path written */
async function createFree(rel, content) {
  const stemRel = rel.replace(/\.md$/i, '');
  for (let i = 1; i < 10000; i++) { const p = i === 1 ? `${stemRel}.md` : `${stemRel} ${i}.md`; const made = await folio.create(p, content).catch((e) => (/already exists/i.test(e.message) ? null : Promise.reject(e))); if (made) return made; }
  throw new Error(tr('app.could-not-create-the-page'));
}
/* exports of other apps (Evernote notes, a Notion workspace): a folder named after the file, one page per note or page */
async function importMany(r) {
  const want = r.name.replace(/[\\/:*?"<>|]/g, ' ').trim() || 'Import'; let dir = null;
  const used = (d) => S.files.some((f) => f.toLowerCase() === d.toLowerCase() || f.toLowerCase().startsWith(d.toLowerCase() + '/')); // an existing folder (or file) of that name
  for (let i = 1; !dir && i < 1000; i++) { const d = i === 1 ? want : `${want} ${i}`; if (!used(d)) dir = await folio.mkdir(d).catch(() => null); } // a new folder, never merged into one there
  if (!dir) throw new Error(tr('app.could-not-create-the-page'));
  let first = null, n = 0, missed = 0;
  if (r.notes) for (const note of r.notes) {
    const { markdown } = htmlToMarkdown(note.html, { source: 'web' });
    const head = note.created ? `---\ncreated: ${note.created}\n---\n\n` : '';
    const p = await createFree(`${dir}/${note.name}.md`, `${head}# ${note.name}\n\n${markdown.trim()}\n`); first ||= p; n++;
  }
  if (r.pages) {
    const files = new Map((r.files || []).map((f) => [f.path, f.bytes]));
    for (const pg of r.pages) {
      let body = /^#\s/.test(pg.markdown) ? pg.markdown : `# ${pg.path.split('/').pop().replace(/\.md$/i, '')}\n\n${pg.markdown}`;
      const p = await createFree(`${dir}/${pg.path}`, body.endsWith('\n') ? body : body + '\n'); first ||= p; n++;
      // pictures and files the page points at go into its .asset folder, as when they are dropped on it
      const at = pg.path.split('/').slice(0, -1); let changed = false;
      for (const m of [...body.matchAll(/(!?)\[[^\]\n]*\]\(([^)\s]+)\)/g)]) {
        let rel; try { rel = decodeURI(m[2]); } catch { continue; }
        const key = [...at, ...rel.split('/')].reduce((a, s) => (s === '..' ? a.slice(0, -1) : s === '.' ? a : [...a, s]), []).join('/');
        const bytes = files.get(key); if (!bytes) continue;
        const saved = await folio.saveImage(p, key.split('/').pop(), bytes).catch(() => null); if (!saved) { missed++; continue; }
        body = body.split(`](${m[2]})`).join(`](${encodeURI(saved)})`); changed = true;
      }
      if (changed) await folio.write(p, body.endsWith('\n') ? body : body + '\n');
    }
  }
  await refreshTree(); if (first) openFile(first);
  toast(tr('app.imported-n-pages', { n, name: r.name }));
  if (missed) toast(tr('app.import-files-missed', { n: missed }), { kind: 'error' }); // the pages still point at them
}
async function importDocument() {
  try {
    const r = await folio.importDocument(); if (!r) return;
    if (r.notes || r.pages) return await importMany(r);
    if (typeof r.markdown === 'string') {
      const body = /^\s*(---\n[\s\S]*?\n---\n\s*)?#\s/.test(r.markdown) ? r.markdown : `# ${r.name}\n\n${r.markdown}`;
      const p = await createFree(`${r.name}.md`, body.endsWith('\n') ? body : body + '\n');
      await refreshTree();
      openFile(p);
      return toast(`Imported ${r.name}.`);
    }
    const { markdown, images } = htmlToMarkdown(r.html, { source: 'web' });
    const rel = `${r.name}.md`; let md = markdown;
    const target = await folio.create(rel, `# ${r.name}\n\n`).catch(() => null);
    if (!target) return toast(tr('app.could-not-create-the-page'), { kind: 'error' });
    for (const src of images) {
      try {
        const m = /^data:image\/([\w+.-]+);base64,(.*)$/is.exec(src);
        if (!m) continue;
        const bin = atob(m[2]);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const saved = await folio.saveImage(target, `image.${m[1].toLowerCase().replace('jpeg', 'jpg').replace(/\+.*/, '')}`, bytes);
        md = md.split(src).join(encodeURI(saved));
      } catch {
        /* an image that cannot be saved stays as it was */
      }
    }
    md = md.replace(/^# .*\n+/, (h) => h); // keep the document's own title if it has one
    const body = /^#\s/.test(md) ? md : `# ${r.name}\n\n${md}`;
    await folio.write(target, body + '\n');
    await refreshTree(); openFile(target);
    toast(r.messages?.length ? `Imported ${r.name}. Some Word formatting could not be kept.` : `Imported ${r.name}.`);
  } catch (e) { toast(tr('app.import-failed-message', { message: e.message }), { kind: 'error' }); }
}
async function pastePlain() {
  if (!isRich() || curType() !== 'md') return document.execCommand?.('paste');
  const at = S.active; const c = await folio.readClipboard();
  if (S.active !== at || !isRich() || curType() !== 'md') return; // the tab or the view changed while the clipboard was read: do not paste into another page or a hidden editor
  rich.insertPlain(c.text || '');
}
const dataUrlImage = (url) => new Promise((res) => { const i = new Image(); i.onload = () => res({ width: i.naturalWidth, height: i.naturalHeight }); i.onerror = () => res({ width: 0, height: 0 }); i.src = url; });
function bytesOf(url) { const m = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(url); if (!m) return null; const raw = m[2] ? atob(m[3]) : decodeURIComponent(m[3]); const b = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) b[i] = raw.charCodeAt(i); return { data: b, mime: m[1] }; }
async function exportWord(t, o) {
  const g = remoteGen, text0 = t.text; // the folder and the note this export belongs to
  const [{ toDocx }, { render: renderMd }] = [await import('./page-docx.js'), { render }];
  const text = exportText(t, o); const props = Object.fromEntries(parseProps(text).props.map((q) => [q.key, q.value]));
  const host = document.createElement('div'); host.style.cssText = 'position:fixed;left:-9999px;top:0;width:720px'; host.innerHTML = renderMd(text); document.body.appendChild(host);
  try {
    await renderMermaid(host, false); await hydrateCharts(host, readRelative);
    let left = 0;
    const bytes = await toDocx(host, {
      title: props.title || stem(t.path), author: S.settings.authorName || S.userName || 'Folio', props, page: o, reviewMarks: o?.review !== 'clean',
      async loadImage(src) {
        if (!src) return null;
        if (isRemote(src) && !remoteAllowed(t)) { left++; return null; } // not allowed for this note: the document keeps its [alt] text, nothing is fetched
        const url = isRemote(src) ? await remoteImage(src, t) : await folio.dataUrl(src, t.path); const b = url && bytesOf(url);
        if (!b) { if (isRemote(src)) left++; return null; } // allowed but not loaded (or an earlier failure): counted, so the toast offers to try again
        const type = /svg/.test(b.mime) ? null : b.mime.split('/')[1].replace('jpeg', 'jpg');
        const unusable = () => { if (isRemote(src)) { left++; dropRemote(src, url); } return null; }; // a web picture that cannot be used is counted and not kept for the next export; a local one keeps its [alt] text
        if (!/^(png|jpg|gif|bmp)$/.test(type || '')) return rasterUrl(url).catch(unusable);
        const dim = await dataUrlImage(url); if (!dim.width || !dim.height) return unusable(); // the bytes do not decode
        return { data: b.data, type, ...dim };
      },
      async rasterize(el) { const svg = el.querySelector('svg'); if (!svg) return null; const xml = new XMLSerializer().serializeToString(svg); const box = svg.getBoundingClientRect(); return rasterUrl('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml), box.width, box.height); },
    });
    const out = await folio.exportBinary(t.path, 'docx', bytes); if (out) exportedToast(t, out, left, g, text0, true);
  } finally { host.remove(); }
}
async function rasterUrl(url, w, h) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
  const W = Math.round(w || img.naturalWidth || 600), H = Math.round(h || img.naturalHeight || 400); const c = document.createElement('canvas'); c.width = W * 2; c.height = H * 2;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
  const b = bytesOf(c.toDataURL('image/png')); return { data: b.data, type: 'png', width: W, height: H };
}
async function exportAs(kind, o = null) {
  const t = activeTab(); if (!t) return toast(tr('app.open-a-note-to-export-it'));
  const g = remoteGen; // the folder this export belongs to
  if (!o && curType() === 'md' && (kind === 'pdf' || kind === 'docx')) o = exportPrefs();
  if (SURFACES[curType()]) { try { await loadSurface(curType()); } catch (e) { return toast(e.message, { kind: 'error' }); } } // its editor may still be loading
  if (kind === 'docx') { if (curType() !== 'md') return toast(tr('app.word-export-is-for-pages')); try { return await exportWord(t, o); } catch (e) { return toast(tr('app.export-failed-message', { message: e.message }), { kind: 'error' }); } }
  const s = curSurface();
  flushSurface({ keepEditing: true }); // split view: code-pane text still waiting for its pause reaches the surface
  if (t !== activeTab()) return toast(tr('app.open-a-note-to-export-it')); // the tab changed while its editor loaded: export nothing rather than mix documents
  const text0 = t.text; // the note as exported, after pending edits reached it
  if (s && app.dataset.modeView === 'code' && curType() !== 'md') s.setText(t.text); // code view: the surface holds the text from before the edits
  if ((kind === 'png' || kind === 'gif') && !s?.exportImages) return toast(tr('app.picture-export-is-for-slides')); // never the page exporter
  if ((kind === 'mp4' || kind === 'webm') && !s?.exportVideo) return toast(tr('app.video-export-is-for-slides'));
  if (kind === 'md') {
    if (curType() !== 'md') return toast(tr('app.portable-markdown-export-is-for-pages'));
    try { const out = await folio.exportBinary(t.path, 'md', new TextEncoder().encode(portableMarkdown(t.text))); if (out) toast(tr('app.exported-to-out-folio-colour-and-align', { out: base(out) })); }
    catch (e) { toast(tr('app.export-failed-message', { message: e.message }), { kind: 'error' }); }
    return;
  }
  if (s) {
    if (kind === 'pdf' && s.exportPdf) return s.exportPdf();
    if (kind === 'pptx' && s.exportPptx) return s.exportPptx();
    if ((kind === 'png' || kind === 'gif') && s.exportImages) return s.exportImages(kind);
    if ((kind === 'mp4' || kind === 'webm') && s.exportVideo) return s.exportVideo(kind);
    if (kind === 'html') return toast(tr('app.html-export-is-for-pages-use-pdf-for-t'));
  }
  const prose = stylesCss.slice(stylesCss.indexOf('/* ---------- preview prose')).split('/* ---------- palette')[0];
  const css = tokensCss + '\nbody{margin:0;font-family:var(--font-sans);color:var(--color-ink);background:var(--color-paper);-webkit-print-color-adjust:exact}' + prose + '\n.copy-code{display:none}.prose{padding:48px 24px}@media print{.prose{padding:0}}';
  const page = o && curType() === 'md' ? pageCss(o) : '';
  // the page's appearance (its own lines over the Settings defaults) styles the exported article as it does the Read view
  const ap = curType() === 'md' ? readAppearance(t.text, pageDefaults()) : {}; const apAttrs = `${ap.font ? ` data-font="${ap.font}"` : ''}${ap.small ? ' data-small-text' : ''}${ap.full ? ' data-full-width' : ''}`;
  const apCss =
    `:root{--editor-size:${Number(S.settings.fontSize) || 16}px}` +
    '.prose[data-font=serif]{--font-sans:var(--font-serif);--font-display:var(--font-serif)}.prose[data-font=mono]{--font-sans:var(--font-mono);--font-display:var(--font-mono)}.prose[data-small-text]{font-size:calc(var(--editor-size,var(--text-body))*0.875)}.prose[data-full-width]{max-width:none}';
  const print = kind === 'pdf' && o && curType() === 'md' ? { print: pdfOptions(o, stem(t.path)) } : undefined; // taken now: another tab may be active when the pictures arrive
  const media = await exportMedia(exportBody(o ? render(exportText(t, o)) : (!isRich() && previewExportHtml()) || render(t.text)), t);
  const html = exportDocument(stem(t.path), media.html, css + apCss + page, apAttrs);
  try { const out = kind === 'pdf' ? await folio.exportPdf(t.path, html, print) : await folio.exportHtml(t.path, html); if (out) exportedToast(t, out, media.left, g, text0); }
  catch (e) { toast(tr('app.export-failed-message', { message: e.message }), { kind: 'error' }); }
}

/* ============ toggles ============ */
function toggleSidebar() { const open = app.dataset.sidebar !== 'open'; app.dataset.sidebar = open ? 'open' : 'closed'; saveSetting({ sidebar: open }); }
function toggleOutline() {
  if (app.classList.contains('narrow')) return setDockOv(!app.classList.contains('dock-ov'), { focus: true });
  const open = app.dataset.outline !== 'open';
  app.dataset.outline = open ? 'open' : 'closed';
  $('#btn-outline').setAttribute('aria-pressed', String(open));
  layoutPanes();
  saveSetting({ showOutline: open });
  rich?.sync?.();
}
function toggleFocus() { app.classList.toggle('focus'); layoutPanes(); rich?.sync?.(); if (app.classList.contains('focus') && app.dataset.modeView === 'split') setView('edit', { persist: false }); }
function focusSearch() { if (app.dataset.sidebar !== 'open') toggleSidebar(); $('#sidebar-search').focus(); $('#sidebar-search').select(); }

/* ============ version history ============ */
let hist;
function initHistory() {
  hist = mountHistory($('#history'), {
    folio, icons,
    getPath: () => S.active, getText: () => activeTab()?.text ?? '',
    setText: async (text) => { setActiveText(text); await saveActive(); renderStatus(); previewSoon(); },
    isPage: () => curType() === 'md', renderMd: (t) => render(t),
    get renderBoard() { return curType() === 'board' ? (t) => revisionSvg(t, { theme: S.dark ? 'dark' : 'light' }) : null; },
    toast, ask: prompt, confirm: confirmSheet, menu: (el, items) => showMenu(el, items),
    copyAs: async (path, text, v) => {
      const dot = path.lastIndexOf('.'); const when = new Date(v.t).toISOString().slice(0, 16).replace('T', ' ');
      let target = `${path.slice(0, dot)} (${v.name || when})${path.slice(dot)}`;
      try { const p = await folio.create(target, text); await refreshTree(); hist.close(); openFile(p); toast(tr('app.made-a-copy-from-that-version')); }
      catch (e) { toast(tr('app.could-not-make-a-copy-message', { message: e.message }), { kind: 'error' }); }
    },
    opened: async (p) => { await refreshTree(); openFile(p); },
    onClose: () => { $('#workspace').removeAttribute('data-history'); },
  });
}
async function openHistory() {
  if (!S.active) return toast(tr('app.open-a-document-first'));
  if (hist.isOpen()) return hist.close();
  await saveActive(); $('#workspace').dataset.history = 'true'; await hist.open();
}
async function nameCurrentVersion() {
  const t = activeTab(); if (!t) return;
  const name = await prompt({ title: tr('app.name-this-version'), label: tr('app.name'), hint: tr('app.named-versions-are-kept-for-good'), action: tr('app.save') }); if (!name) return;
  await saveActive();
  const v = await folio.historySnapshot(t.path, t.text, 'named', true);
  const list = await folio.historyList(t.path); const id = v?.id || list[0]?.id;
  if (id) { await folio.historyName(t.path, id, name); toast(tr('app.saved-the-version-name', { name })); }
}

/* ============ small UI kit: toast, prompt, confirm, menu, tooltip ============ */

/* ---- assets: files a page uses live in a hidden .asset folder ---- */
const ASSET_HINT = /(?:\.asset|assets)\//;
const fmtSize = (b) => (b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(0)} KB` : `${(b / 1048576).toFixed(1)} MB`);
const assetName = (p) => p.split('/').pop().replace(/^[0-9a-f]{8}-(?=.)/, '');
const pendingAssets = new Map(); // note path -> Map(asset path -> bytes): removed from a page, file still on disk
let assetTimer, assetCard;
const missingWarned = new Set();
/** on open and when the window is focused again: bring back files a page needs from the asset trash, and say which are really gone */
async function checkAssets(t, { rerender = false } = {}) {
  const r = await folio.assetsHeal(t.path, t.text);
  if (r.restored?.length) { toast(tr('app.restored-length-files-this-page-uses-f', { n: r.restored.length })); if (rerender && t.path === S.active && t.text === t.saved) activate(t.path); }
  const fresh = (r.missing || []).filter((m) => !missingWarned.has(t.path + '|' + m)); // per document: the same file missing from two pages is told twice
  if (fresh.length) {
    fresh.forEach((m) => missingWarned.add(t.path + '|' + m));
    const all = r.missing; // one toast per document, whatever number of files is gone (the key keeps a second check from stacking another)
    toast(all.length === 1 ? tr('app.asset-missing-one', { name: assetName(all[0]) }) : tr('app.asset-missing-many', { n: all.length }), { kind: 'error', action: [tr('app.details'), openAssets], key: 'assets-missing:' + t.path });
  }
}
function assetsAfterSave(t, before, after) {
  if (!ASSET_HINT.test(before) && !ASSET_HINT.test(after)) return;
  folio.assetsSync(t.path, before, after).then((r) => {
    if (r.restored?.length) toast(tr('app.restored-length-files-from-the-asset-t', { n: r.restored.length }));
    const keepRefs = new Set(r.refs || []); const pend = pendingAssets.get(t.path) || new Map();
    for (const p of [...pend.keys()]) if (keepRefs.has(p)) pend.delete(p); // the picture is back (undo)
    for (const o of r.orphans || []) pend.set(o.path, o.bytes);
    pend.size ? pendingAssets.set(t.path, pend) : pendingAssets.delete(t.path);
    clearTimeout(assetTimer); if (pendingAssets.size) assetTimer = setTimeout(askAssetRemoval, 2500);
    else assetCard?.remove();
  }).catch(() => {});
}
async function askAssetRemoval() {
  const files = [...pendingAssets.values()].flatMap((m) => [...m]); if (!files.length) return;
  const paths = files.map(([p]) => p), bytes = files.reduce((s, [, b]) => s + b, 0), mode = S.settings.assetRemoval || 'ask';
  const clear = () => pendingAssets.clear();
  const run = async (permanent) => {
    const n = await folio.assetsRemove(paths, permanent); clear();
    toast(permanent ? `Deleted ${n} ${n === 1 ? 'file' : 'files'}.` : `Moved ${n} ${n === 1 ? 'file' : 'files'} to the asset trash.`, permanent ? {} : { action: [tr('app.undo'), () => folio.assetsRestore(paths).then(() => { const t = activeTab(); if (t) checkAssets(t, { rerender: true }); })] });
  };
  if (mode === 'keep') return clear();
  if (mode === 'trash' || mode === 'delete') return run(mode === 'delete');
  assetCard?.remove();
  const el = assetCard = document.createElement('div');
  el.className = 'toast asset-toast'; el.setAttribute('role', 'status');
  const what = files.length === 1 ? `“${assetName(paths[0])}”` : tr('app.n-files', { n: files.length });
  el.innerHTML = `<div class="asset-toast-body"><p>${esc(tr('app.you-removed', { what, size: fmtSize(bytes), n: files.length }))}</p>
    <label class="sf-check"><input type="checkbox" data-perm> ${tr('app.delete-permanently-skip-the-asset-tras')}</label>
    <label class="sf-check"><input type="checkbox" data-always> ${tr('app.always-do-this-don-t-ask-again')}</label>
    <div class="asset-toast-actions"><button class="btn btn-quiet" type="button" data-keep>${tr('app.keep')}</button><button class="btn" type="button" data-remove>${tr('app.remove')}</button></div></div>
    <button class="icon-btn" type="button" aria-label="${tr('app.dismiss')}">${icons.close}</button>`;
  $('#toasts').appendChild(el);
  const close = () => { el.classList.add('leaving'); setTimeout(() => { el.remove(); toastPump(); }, 280); assetCard = null; };
  el.querySelector('.icon-btn').onclick = () => { clear(); close(); };
  el.querySelector('[data-keep]').onclick = () => { if (el.querySelector('[data-always]').checked) saveSetting({ assetRemoval: 'keep' }); clear(); close(); };
  el.querySelector('[data-remove]').onclick = async () => {
    const perm = el.querySelector('[data-perm]').checked;
    if (el.querySelector('[data-always]').checked) saveSetting({ assetRemoval: perm ? 'delete' : 'trash' });
    close(); await run(perm);
  };
  el.querySelector('[data-remove]').focus({ preventScroll: true });
}
/** the asset manager: unused files, missing files, files still in an old assets/ folder */
async function openAssets() {
  const d = $('#sheet-assets'); let u;
  try { u = await folio.assetsUsage(); } catch (e) { return toast(e.message, { kind: 'error' }); }
  const sel = new Set(u.unused.map((f) => f.path));
  const render = () => {
    d.innerHTML = `<div class="sheet-head"><div><h2 id="assets-title">${tr('app.files-in-your-pages')}</h2>
      <p>${u.used.length} in use (${fmtSize(u.usedBytes)}), ${u.unused.length} unused (${fmtSize(u.unusedBytes)}). ${tr('app.usage-summary-tail', { code: '<code>.asset</code>' })}</p></div></div>
      <div class="sheet-body">
      ${u.missing.length ? `<section class="asset-section"><h3>${tr('app.missing-count', { n: u.missing.length })}</h3><ul class="asset-list">${u.missing.map((m, i) => `<li><span class="asset-name">${esc(assetName(m.path))} <span class="asset-size">${esc(tr('app.in-note-line', { note: m.note, line: m.line }))}</span></span><button class="btn btn-quiet" type="button" data-open="${i}">${tr('app.open-page')}</button></li>`).join('')}</ul></section>` : ''}
      ${u.unused.length ? `<section class="asset-section"><h3>${tr('app.unused-count', { n: u.unused.length })}</h3><ul class="asset-list">${u.unused.map((f, i) => `<li><label class="sf-check asset-name"><input type="checkbox" data-sel="${i}" ${sel.has(f.path) ? 'checked' : ''}> ${esc(assetName(f.path))}</label><span class="asset-size">${fmtSize(f.bytes)}</span></li>`).join('')}</ul></section>` : '<p>' + tr('app.no-unused-files') + '</p>'}
      ${u.legacy ? `<section class="asset-section"><h3>${tr('app.old-folders')}</h3><p>${tr('app.legacy-files', { n: u.legacy, code: '<code>assets</code>' })}</p><button class="btn" type="button" data-migrate>${tr('app.move-to-asset')}</button></section>` : ''}
      </div>
      <div class="sheet-foot"><button class="btn" type="button" data-close>${tr('app.close')}</button>
        ${u.unused.length ? `<button class="btn" type="button" data-delete ${sel.size ? '' : 'disabled'}>${tr('app.delete-permanently')}</button><button class="btn btn-primary" type="button" data-trash ${sel.size ? '' : 'disabled'}>${tr('app.move-n-to-trash', { n: sel.size })}</button>` : ''}</div>`;
    d.querySelector('[data-close]').onclick = () => d.close();
    d.querySelectorAll('[data-sel]').forEach((c) => (c.onchange = () => { const p = u.unused[Number(c.dataset.sel)].path; c.checked ? sel.add(p) : sel.delete(p); render(); d.querySelector(`[data-sel="${c.dataset.sel}"]`)?.focus(); }));
    d.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => { const m = u.missing[Number(b.dataset.open)]; d.close(); openFile(m.note, { line: m.line }).catch((e) => toast(e.message, { kind: 'error' })); }));
    const drop = async (permanent) => {
      if (permanent && !(await confirmSheet({ title: tr('app.delete-these-files-permanently'), body: tr('app.size-files-will-be-deleted-and-cannot', { n: sel.size }), action: tr('app.delete'), danger: true }))) return;
      const n = await folio.assetsRemove([...sel], permanent);
      toast(permanent ? tr('app.deleted-n-files', { n }) : tr('app.moved-n-to-asset-trash', { n })); d.close(); openAssets();
    };
    d.querySelector('[data-trash]')?.addEventListener('click', () => drop(false));
    d.querySelector('[data-delete]')?.addEventListener('click', () => drop(true));
    d.querySelector('[data-migrate]')?.addEventListener('click', async () => {
      if (!(await confirmSheet({ title: tr('app.move-files-to-asset'), body: tr('app.pages-that-point-to-assets-are-updated'), action: tr('app.move') }))) return;
      try { const r = await folio.assetsMigrate(); toast(`${tr('app.moved-n-files', { n: r.files })}, ${tr('app.updated-n-pages', { n: r.notes })}.`); d.close(); refreshTree?.(); } catch (e) { toast(e.message, { kind: 'error' }); }
    });
  };
  render(); d.showModal();
}
window.addEventListener('focus', () => { const t = activeTab(); if (t && ASSET_HINT.test(t.text)) checkAssets(t, { rerender: true }).catch(() => {}); });
/* Toasts (#508): at most TOAST_MAX on screen, the rest wait in a queue; a `key` replaces the toast already showing (or waiting) with that key;
   non-blocking errors go away after 7 s; `sticky` errors (the ones that need an answer, like a failed save) stay; hovering or focusing pauses the clock */
var TOAST_MAX = 2, TOAST_ERROR_MS = 7000, toastWaiting = [];
function toast(text, { kind = 'info', action, key = null, sticky = false } = {}) {
  (window.__folioToasts ||= []).push(text); // tests read what was said
  const spec = { text, kind, action, key, sticky: sticky || (kind === 'error' && !!action && action[0] === tr('app.retry')) };
  if (key) {
    const live = [...$('#toasts').children].find((n) => n.dataset.key === key && !n.classList.contains('leaving'));
    if (live) { live.__replace(spec); return; }
    const w = toastWaiting.findIndex((x) => x.key === key); if (w >= 0) { toastWaiting[w] = spec; return; }
  }
  toastWaiting.push(spec); toastPump();
}
function toastPump() {
  const box = $('#toasts');
  while (toastWaiting.length && [...box.children].filter((n) => !n.classList.contains('leaving')).length < TOAST_MAX) toastShow(toastWaiting.shift());
}
function toastShow(spec) {
  const el = document.createElement('div');
  el.className = 'toast'; if (spec.key) el.dataset.key = spec.key;
  let timer = null, left = 0, started = 0;
  const remove = () => { clearTimeout(timer); if (el.classList.contains('leaving')) return; el.classList.add('leaving'); setTimeout(() => { el.remove(); toastPump(); }, 280); };
  const arm = (ms) => { clearTimeout(timer); left = ms; started = Date.now(); timer = setTimeout(remove, ms); };
  const duration = () => (spec.kind === 'error' ? (spec.sticky ? 0 : TOAST_ERROR_MS) : 5000);
  const fill = () => {
    el.dataset.kind = spec.kind; el.setAttribute('role', spec.kind === 'error' ? 'alert' : 'status');
    el.innerHTML = `<p>${esc(spec.text)}</p>${spec.action ? `<button class="btn btn-quiet" type="button">${esc(spec.action[0])}</button>` : ''}<button class="icon-btn" type="button" aria-label="${tr('app.dismiss')}">${icons.close}</button>`;
    if (spec.action) el.querySelector('.btn').onclick = () => { remove(); spec.action[1](); };
    el.querySelector('.icon-btn').onclick = remove;
    clearTimeout(timer); if (duration()) arm(duration());
  };
  const pause = () => { if (!timer) return; clearTimeout(timer); timer = null; left = Math.max(1500, left - (Date.now() - started)); };
  const resume = () => { if (duration() && !el.classList.contains('leaving') && !el.matches(':hover') && !el.contains(document.activeElement)) arm(left || duration()); };
  el.addEventListener('pointerenter', pause); el.addEventListener('pointerleave', resume);
  el.addEventListener('focusin', pause); el.addEventListener('focusout', () => setTimeout(resume, 0));
  el.__replace = (next) => { // a keyed update: new text, same slot; focus and a paused clock stay as they were
    const idx = [...el.querySelectorAll('button')].indexOf(document.activeElement), held = el.matches(':hover') || idx >= 0;
    Object.assign(spec, next); fill(); if (held) pause(); if (idx >= 0) el.querySelectorAll('button')[Math.min(idx, el.querySelectorAll('button').length - 1)]?.focus();
  };
  fill();
  $('#toasts').appendChild(el);
}
function prompt({ title, label, value = '', hint = '', action = 'OK', allowEmpty = false, validate = true, check = null }) {
  return new Promise((resolve) => {
    const d = $('#sheet-prompt');
    d.innerHTML = `<form method="dialog" class="prompt-form">
      <div class="sheet-head"><div><h2 id="prompt-title">${esc(title)}</h2></div></div>
      <div class="sheet-body"><div class="field"><label for="prompt-input">${esc(label)}</label>
        <input class="input" id="prompt-input" name="name" type="text" autocomplete="off" spellcheck="false" value="${esc(value)}" ${allowEmpty ? '' : 'required'} aria-describedby="prompt-help">
        <span class="field-help" id="prompt-help">${esc(hint)}</span></div>
        ${check ? `<div class="row"><div class="row-main"><span class="row-title">${esc(check.label)}</span></div><label class="switch"><input type="checkbox" role="switch" id="prompt-check" aria-label="${esc(check.label)}"></label></div>` : ''}</div>
      <div class="sheet-foot"><button class="btn" type="button" value="cancel" data-cancel>${tr('app.cancel')}</button><button class="btn btn-primary" type="submit" value="ok">${esc(action)}</button></div></form>`;
    const input = $('#prompt-input', d);
    const done = (v) => { if (check) check.state.value = !!$('#prompt-check', d)?.checked; d.close(); resolve(v); };
    d.querySelector('form').onsubmit = (e) => {
      e.preventDefault();
      const v = input.value.trim();
      if (allowEmpty && !v) return done('');
      if (!validate && v) return done(v);
      if (!v || /[\\:*?"<>|]/.test(v) || v.split('/').some((s) => s === '..')) { $('#prompt-help', d).textContent = tr('app.bad-name'); $('#prompt-help', d).dataset.error = 'true'; input.setAttribute('aria-invalid', 'true'); input.focus(); return; }
      done(v);
    };
    d.querySelector('[data-cancel]').onclick = () => done(null);
    d.oncancel = () => resolve(null);
    d.showModal(); input.select();
  });
}
function confirmSheet({ title, body, action, danger }) {
  return new Promise((resolve) => {
    const d = $('#sheet-prompt');
    d.innerHTML = `<div class="sheet-head"><div><h2 id="prompt-title">${esc(title)}</h2><p>${esc(body)}</p></div></div>
      <div class="sheet-foot"><button class="btn" type="button" data-no>${tr('app.cancel')}</button><button class="btn ${danger ? '' : 'btn-primary'}" type="button" data-yes>${esc(action)}</button></div>`;
    const done = (v) => { d.close(); resolve(v); };
    d.querySelector('[data-no]').onclick = () => done(false);
    d.querySelector('[data-yes]').onclick = () => done(true);
    d.oncancel = () => resolve(false);
    d.showModal(); d.querySelector('[data-yes]').focus();
  });
}
function showMenu(anchor, items, at) {
  const m = $('#menu');
  m.innerHTML = items.map((it, i) => it === '-' ? '<div class="menu-sep" role="separator"></div>' : it.head ? `<div class="menu-head">${esc(it.head)}</div>`
    : `<button class="menu-item ${it.danger ? 'danger' : ''}" type="button" role="menuitem" data-mi="${i}"${it.disabled ? ' disabled aria-disabled="true"' : ''}><span class="menu-label">${esc(it.label)}</span>${it.key ? `<kbd>${esc(keyLabel(it.key))}</kbd>` : ''}</button>`).join('');
  m.onclick = (e) => { const b = e.target.closest('[data-mi]'); if (!b) return; m.hidePopover(); items[Number(b.dataset.mi)].run(); };
  /* the ARIA menu pattern: arrows, Home and End move between items, a letter jumps to the next label that starts with it, Tab closes */
  m.onkeydown = (e) => {
    const list = [...m.querySelectorAll('.menu-item:not([disabled])')]; if (!list.length) return;
    const i = list.indexOf(document.activeElement);
    const go = (k) => { e.preventDefault(); list[(k + list.length) % list.length].focus(); };
    if (e.key === 'ArrowDown') go(i + 1); else if (e.key === 'ArrowUp') go(i < 0 ? -1 : i - 1); else if (e.key === 'Home') go(0); else if (e.key === 'End') go(-1);
    else if (e.key === 'Tab') m.hidePopover();
    else if (e.key.length === 1 && /\S/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) { const k = e.key.toLowerCase(); const n = [...list.slice(i + 1), ...list.slice(0, i + 1)].find((b) => b.textContent.trim().toLowerCase().startsWith(k)); if (n) { e.preventDefault(); n.focus(); } }
  };
  m.showPopover();
  const r = at ? { left: at.x, bottom: at.y, right: at.x } : anchor.getBoundingClientRect();
  const w = m.offsetWidth, h = m.offsetHeight;
  let x = at ? at.x : Math.min(r.left, window.innerWidth - w - 8);
  if (!at && r.right > window.innerWidth - 240) x = r.right - w;
  let y = at ? at.y : r.bottom + 4;
  if (y + h > window.innerHeight - 8) y = Math.max(8, (at ? at.y : r.top) - h - 4);
  m.style.left = `${Math.max(8, x)}px`; m.style.top = `${y}px`;
  m.querySelector('.menu-item')?.focus();
}
let tipTimer;
function bindTooltips() {
  const tip = $('#tip');
  const show = (el, delay) => {
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => {
      tip.textContent = el.dataset.tip; tip.hidden = false;
      const r = el.getBoundingClientRect();
      tip.style.left = `${Math.min(window.innerWidth - tip.offsetWidth - 8, Math.max(8, r.left + r.width / 2 - tip.offsetWidth / 2))}px`;
      tip.style.top = `${r.bottom + 6}px`;
    }, delay);
  };
  const hide = () => { clearTimeout(tipTimer); tip.hidden = true; };
  events.on('pointerover', '[data-tip]', (e, el) => show(el, 850));
  events.on('pointerout', '[data-tip]', () => hide());
  document.addEventListener('focusin', (e) => { const el = e.target.closest('[data-tip]'); if (el && el.matches(':focus-visible')) show(el, 0); else hide(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  document.addEventListener('pointerdown', hide);
}

/* ============ bindings ============ */
function bindChrome() {
  // split view: touching the surface hands it the code pane's newest text first (see surfaceSoon)
  for (const ev of ['pointerdown', 'keydown', 'focusin'])
    $('#pane-surface').addEventListener(
      ev,
      () => {
        if (codeAhead) flushSurfaceSoon();
      },
      true,
    );
  bindTooltips();
  $('#btn-new').onclick = () => newNote();
  $('#btn-sidebar').onclick = toggleSidebar;
  $('#btn-home').onclick = () => (S.workspace ? home.toggle() : chooseFolder());
  $('#btn-back').onclick = () => navGo(-1);
  $('#btn-forward').onclick = () => navGo(1);
  $('#btn-undo').onclick = () => editUndo('undo');
  $('#btn-redo').onclick = () => editUndo('redo');
  // clicking these must not take the focus away from the editor they act on
  for (const id of ['#btn-back', '#btn-forward', '#btn-undo', '#btn-redo']) $(id).addEventListener('mousedown', (e) => e.preventDefault());
  document.addEventListener('focusin', historySoon);
  document.addEventListener('folio:ribbon-wired', historySoon);
  // back and forward from the keyboard win over the editors' own word-jump keys; the mouse side buttons do the same
  document.addEventListener(
    'keydown',
    (e) => {
      if (!e.altKey || e.shiftKey || (S.platform === 'darwin' ? !e.metaKey : e.ctrlKey || e.metaKey)) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (e.target.closest?.('input, textarea, select, .bd-wp, .bd-guide-hit')) return; // a board bend point or guide takes Alt+arrow as a one-pixel move
      e.preventDefault();
      e.stopPropagation();
      navGo(e.key === 'ArrowLeft' ? -1 : 1);
    },
    true,
  );
  document.addEventListener('mouseup', (e) => {
    if (e.button === 3 || e.button === 4) {
      e.preventDefault();
      navGo(e.button === 3 ? -1 : 1);
    }
  });
  $('#btn-outline').onclick = toggleOutline;
  $('#tags-head').addEventListener('click', () => {
    saveSetting({ showTags: !tagsOpen() });
    renderTags();
  });
  for (const [sec, key] of [
    ['favorites', 'showFavorites'],
    ['recents', 'showRecents'],
  ]) {
    $(`#${sec}-head`).addEventListener('click', () => {
      saveSetting({ [key]: !quickOpen(key) }).then(renderQuick);
    });
    $(`#${sec}-list`).addEventListener('click', (e) => {
      const u = e.target.closest('[data-unfav]');
      if (u) return toggleFav(u.dataset.unfav);
      const o = e.target.closest('[data-open]');
      if (o) openFile(o.dataset.open);
    });
  }
  $('#reminders-head').addEventListener('click', () => {
    saveSetting({ showReminders: !remindersOpen() });
    renderReminders();
  });
  $('#reminders-list').addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.act === 'toggle-done') {
      showDoneReminders = !showDoneReminders;
      return renderReminders();
    }
    if (b.dataset.open) return openFile(b.dataset.open, { line: Number(b.dataset.line) });
    const id = b.closest('[data-id]')?.dataset.id;
    if (!id) return;
    const state = { done: 'done', undo: null, dismiss: 'dismissed' }[b.dataset.act];
    try {
      await folio.reminders.set(id, state);
    } catch (er) {
      return toast(er.message, { kind: 'error' });
    }
    if (state === 'dismissed') toast(tr('app.reminder-dismissed'), { action: [tr('app.undo'), () => folio.reminders.set(id, null)] });
  });
  $('#tags-list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tag]');
    if (b) showTag(b.dataset.tag);
  });
  $('#tags-list').addEventListener('contextmenu', (e) => {
    const b = e.target.closest('[data-tag]');
    if (!b) return;
    e.preventDefault();
    const tag = b.dataset.tag;
    showMenu(
      null,
      [
        { label: tr('app.show-pages-tagged-tag', { tag }), run: () => showTag(tag) },
        { label: tr('app.rename-tag'), run: () => renameTagEverywhere(tag) },
        {
          label: tr('app.copy-tag'),
          run: () => {
            folio.copy('#' + tag);
            toast(tr('app.copied-tag', { tag }));
          },
        },
      ],
      { x: e.clientX, y: e.clientY },
    );
  });
  $('#st-zoom').addEventListener('click', (e) => {
    const b = e.target.closest('[data-zoom]');
    if (b && isRich()) rich.zoom(+b.dataset.zoom);
  });
  $('#st-words').addEventListener('click', () => {
    if (isRich() && curType() === 'md') rich.run('counts', $('#st-words'));
  });
  $('#ai-status').onclick = openAiSheet;
  $('#btn-settings').onclick = () => (settingsOpen() ? closeSettings() : openSettings());
  $('#mode-switch').onclick = (e) => {
    const b = e.target.closest('[data-set-mode]');
    if (b) setAppMode(b.dataset.setMode).catch((er) => toast(er.message, { kind: 'error' }));
  };
  $('#mode-switch').onkeydown = (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    const next = appMode() === 'chat' ? 'work' : 'chat';
    setAppMode(next).catch((er) => toast(er.message, { kind: 'error' }));
    $(`#mode-switch [data-set-mode="${next}"]`).focus();
  };
  $('#chat').addEventListener('folio:allow-write', async () => {
    S.mcp = await folio.mcpStatus().catch(() => S.mcp);
    renderAiStatus();
  });
  $('#chat').addEventListener('folio:tree-dirty', () => refreshTree().catch(() => {}));
  $('#view-switch').onclick = (e) => {
    const b = e.target.closest('[data-view]');
    if (b) setView(b.dataset.view);
  };
  $('#view-switch').onkeydown = (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const views = viewsFor(curType()).map(([id]) => id);
    const i = views.indexOf(app.dataset.modeView);
    const v = views[(i + (e.key === 'ArrowRight' ? 1 : views.length - 1)) % views.length];
    setView(v);
    $(`#view-switch [data-view="${v}"]`).focus();
  };
  $('#btn-tabs').onclick = () => openPalette('tabs');
  $('#btn-more').onclick = (e) =>
    showMenu(e.currentTarget, [
      ...(S.active
        ? [
            { label: tr('app.duplicate'), run: () => duplicatePath(S.active, false) },
            { label: tr('app.move-to'), run: () => moveToPicker(S.active, false) },
            { label: tr('app.copy-link'), run: () => copyPageLink(S.active) },
            { label: tr(isFav(S.active) ? 'app.fav-remove' : 'app.fav-add'), run: () => toggleFav(S.active) },
            { label: tr('app.page-info'), run: () => setDock('info', { focus: true }) },
          ]
        : []),
      ...(curType() === 'md' && S.active
        ? [
            { label: tr(isLocked(S.active) ? 'app.unlock-page' : 'app.lock-page'), run: () => setPageLock(S.active, !isLocked(S.active)) },
            { label: tr('appearance.menu'), run: () => openPageAppearance($('#btn-more')) },
            { label: tr('app.expand-or-collapse-all-toggles'), key: 'Mod+Alt+Shift+T', run: () => toggleAllToggles() },
            '-',
          ]
        : []),
      { label: tr('app.version-history'), key: 'Mod+Alt+Shift+H', run: () => openHistory() },
      { label: tr('app.export'), key: 'Mod+Shift+E', run: openExport },
      { label: tr('app.import-word-or-html'), run: importDocument },
      '-',
      { label: tr('app.focus-mode'), key: 'Mod+.', run: toggleFocus },
      { label: tr('app.command-palette'), key: 'Mod+Shift+P', run: () => openPalette('commands') },
      '-',
      { label: tr('app.connect-ai-assistants'), key: 'Mod+Shift+A', run: openAiSheet },
      { label: tr('app.settings'), key: 'Mod+,', run: () => openSettings() },
    ]);
  $('#workspace-switch').onclick = (e) =>
    showMenu(e.currentTarget, [
      ...(S.settings.recent || [])
        .filter((d) => d !== S.workspace)
        .slice(0, 5)
        .map((d) => ({ label: d.split(/[\\/]/).filter(Boolean).pop(), run: () => switchWorkspace(d).catch((er) => toast(er.message, { kind: 'error' })) })),
      ...((S.settings.recent || []).length > 1 ? ['-'] : []),
      { label: tr('app.open-folder'), key: 'Mod+O', run: chooseFolder },
      ...(S.workspace
        ? [
            { label: tr(S.platform === 'darwin' ? 'app.reveal-finder' : 'app.show-in-folder'), run: () => folio.reveal('') },
            { label: tr('app.new-folder'), run: () => newFolder('') },
          ]
        : []),
    ]);

  // sidebar tree
  const tree = $('#tree');
  tree.addEventListener('click', (e) => {
    const f = e.target.closest('[data-file]'),
      d = e.target.closest('[data-dir]');
    const row = f || d;
    if (row && (e.ctrlKey || e.metaKey || e.shiftKey)) {
      e.preventDefault();
      return pickRow(row, e.shiftKey);
    } // several pages: Ctrl/⌘ adds, Shift adds a range (Notion)
    if (S.treeSel.size) {
      S.treeSel.clear();
      renderTree();
    }
    const toggleSub = (r) => {
      const p = r.dataset.sub;
      S.expanded.has(p) ? S.expanded.delete(p) : S.expanded.add(p);
      localStorageSet('folio.expanded', JSON.stringify([...S.expanded]));
      renderTree();
      $(`[data-sub="${CSS.escape(p)}"]`)?.focus();
    };
    if (f?.dataset.sub && e.target.closest('[data-twisty]')) return toggleSub(f); // the twisty of a page with sub-pages opens them; the row opens the page
    if (f) openFile(f.dataset.file).catch((er) => toast(er.message, { kind: 'error' }));
    else if (d) {
      const p = d.dataset.dir;
      S.expanded.has(p) ? S.expanded.delete(p) : S.expanded.add(p);
      localStorageSet('folio.expanded', JSON.stringify([...S.expanded]));
      renderTree();
      $(`[data-dir="${CSS.escape(p)}"]`)?.focus();
    }
  });
  tree.addEventListener('contextmenu', (e) => {
    const f = e.target.closest('[data-file]'),
      d = e.target.closest('[data-dir]');
    e.preventDefault();
    const at = { x: e.clientX, y: e.clientY };
    const hit = (f || d) && (f ? f.dataset.file : d.dataset.dir);
    if (hit && S.treeSel.size > 1 && S.treeSel.has(hit)) return showMenu(null, bulkMenuItems(), at);
    if (hit && S.treeSel.size && !S.treeSel.has(hit)) {
      S.treeSel.clear();
      renderTree();
    }
    if (f) {
      const p = f.dataset.file;
      const sub = f.dataset.sub || (docType(p) === 'md' ? p.replace(/\.[^./]+$/, '') : null);
      showMenu(
        null,
        [
          { label: tr('app.open'), run: () => openFile(p) },
          ...(sub
            ? [
                {
                  label: tr('app.new-sub-page'),
                  run: () => {
                    S.expanded.add(sub);
                    newNote(sub);
                  },
                },
              ]
            : []),
          '-',
          { label: tr('app.duplicate'), run: () => duplicatePath(p, false) },
          { label: tr('app.move-to'), run: () => moveToPicker(p, false) },
          { label: tr('app.copy-link'), run: () => copyPageLink(p) },
          { label: tr(isFav(p) ? 'app.fav-remove' : 'app.fav-add'), run: () => toggleFav(p) },
          '-',
          { label: tr('app.rename'), run: () => renamePath(p, false) },
          ...(docType(p) === 'md' ? [{ label: tr(isLocked(p) ? 'app.unlock-page' : 'app.lock-page'), run: () => setPageLock(p, !isLocked(p)) }] : []),
          { label: tr(S.platform === 'darwin' ? 'app.reveal-finder' : 'app.show-in-folder'), run: () => folio.reveal(p) },
          { label: tr('app.copy-relative-path'), run: () => folio.copy(p) },
          '-',
          { label: tr('app.move-to-trash'), danger: true, run: () => trashPath(p, false) },
        ],
        at,
      );
    } else if (d) {
      const p = d.dataset.dir;
      showMenu(
        null,
        [
          { label: tr('app.new-note-here'), run: () => newNote(p) },
          { label: tr('app.new-folder-here'), run: () => newFolder(p) },
          '-',
          { label: tr('app.duplicate'), run: () => duplicatePath(p, true) },
          { label: tr('app.move-to'), run: () => moveToPicker(p, true) },
          '-',
          ...(d.querySelector('.glyph.is-project') ? [{ label: tr('app.project-settings'), run: () => projectSettings(p) }] : []),
          {
            label: tr(d.querySelector('.glyph.is-project') ? 'app.project-unconvert' : 'app.project-convert'),
            run: () => toggleProject(p, !!d.querySelector('.glyph.is-project')),
          },
          { label: tr('app.rename'), run: () => renamePath(p, true) },
          { label: tr(S.platform === 'darwin' ? 'app.reveal-finder' : 'app.show-in-folder'), run: () => folio.reveal(p) },
          {
            label: tr('app.export-folder'),
            run: () =>
              saveDirtyUnder(p)
                .then(() => folio.exportFolder(p))
                .then((r) => r && toast(tr('app.exported-folder', { n: r.pages })))
                .catch((err) => toast(err.message, { kind: 'error' })),
          },
          '-',
          { label: tr('app.move-to-trash'), danger: true, run: () => trashPath(p, true) },
        ],
        at,
      );
    } else if (S.workspace)
      showMenu(
        null,
        [
          { label: tr('app.new-note'), run: () => newNote('') },
          { label: tr('app.new-folder'), run: () => newFolder('') },
        ],
        at,
      );
  });
  tree.addEventListener('keydown', (e) => {
    const rows = $$('.tree-row', tree).filter((r) => r.offsetParent);
    const i = rows.indexOf(document.activeElement);
    if (i < 0) return;
    const el = rows[i];
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      rows[i + 1]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      rows[i - 1]?.focus();
    } else if (e.key === 'ArrowRight' && el.dataset.dir && !S.expanded.has(el.dataset.dir)) {
      e.preventDefault();
      el.click();
    } else if (e.key === 'ArrowLeft' && el.dataset.dir && S.expanded.has(el.dataset.dir)) {
      e.preventDefault();
      el.click();
    } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && el.dataset.sub && (e.key === 'ArrowRight') !== S.expanded.has(el.dataset.sub)) {
      e.preventDefault();
      el.querySelector('[data-twisty]').click();
    } else if (e.key === 'F2' || (e.key === 'Enter' && S.platform === 'darwin' && el.dataset.file && !e.metaKey)) {
      e.preventDefault();
      renamePath(el.dataset.file || el.dataset.dir, !!el.dataset.dir);
    } else if (e.key === 'Escape' && S.treeSel.size) {
      e.preventDefault();
      S.treeSel.clear();
      renderTree();
      el.focus();
    } else if (((e.key === 'Backspace' && (e.metaKey || e.ctrlKey)) || e.key === 'Delete') && S.treeSel.size > 1) {
      e.preventDefault();
      bulkTrash();
    } else if ((e.key === 'Backspace' && (e.metaKey || e.ctrlKey)) || e.key === 'Delete') {
      e.preventDefault();
      trashPath(el.dataset.file || el.dataset.dir, !!el.dataset.dir);
    }
  });
  // drag to move
  let dragPath = null;
  /* a folder row drops into that folder; a note row drops into the folder that holds the note (not the root) */
  // where a drop lands: a folder row, a page with sub-pages (its folder), or the folder (or sub-page parent) of the row under it
  const dropDir = (t) => {
    const row = t.closest('.tree-row');
    if (row?.dataset.sub) return row;
    if (row?.dataset.file) {
      const dir = dirOf(row.dataset.file);
      return dir ? $$('[data-dir], [data-sub]', tree).find((x) => (x.dataset.dir || x.dataset.sub) === dir) || null : null;
    }
    return t.closest('[data-dir]');
  };
  tree.addEventListener('dragstart', (e) => {
    const r = e.target.closest('.tree-row');
    dragPath = r?.dataset.file || r?.dataset.dir;
    e.dataTransfer.effectAllowed = 'copyMove';
    if (r?.dataset.file) e.dataTransfer.setData('application/x-folio-note', r.dataset.file);
  }); // the chat composer takes a dragged page as an attachment
  tree.addEventListener('dragover', (e) => {
    const d = dropDir(e.target);
    if (!dragPath) return;
    e.preventDefault();
    $$('.drop-target', tree).forEach((x) => x.classList.remove('drop-target'));
    d?.classList.add('drop-target');
  });
  tree.addEventListener('dragend', () => {
    dragPath = null;
    $$('.drop-target', tree).forEach((x) => x.classList.remove('drop-target'));
  }); // a drop elsewhere (the chat composer) or a cancelled drag never reaches the tree's drop
  tree.addEventListener('dragleave', (e) => $$('.drop-target', tree).forEach((x) => x.classList.remove('drop-target')));
  tree.addEventListener('drop', (e) => {
    e.preventDefault();
    $$('.drop-target', tree).forEach((x) => x.classList.remove('drop-target'));
    const d = dropDir(e.target);
    const to = d ? d.dataset.dir || d.dataset.sub : '';
    if (!dragPath || to === dragPath || to.startsWith(dragPath + '/') || dirOf(dragPath) === to || (d?.dataset.sub && d.dataset.file === dragPath))
      return (dragPath = null); // a page onto itself: not into its own sub-pages
    const isDir = !!tree.querySelector(`[data-dir="${CSS.escape(dragPath)}"]`);
    movePath(dragPath, (to ? to + '/' : '') + base(dragPath), isDir);
    if (to) S.expanded.add(to);
    dragPath = null;
  });
  tree.addEventListener('focusin', () => (document.documentElement.dataset.focusIn = 'sidebar'));
  tree.addEventListener('focusout', () => delete document.documentElement.dataset.focusIn);

  // sidebar search
  const si = $('#sidebar-search');
  si.addEventListener('input', () => runSearch(si.value));
  si.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      si.value = '';
      runSearch('');
      editor.focus();
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      $('#results .result')?.focus();
    }
  });
  $('#results').addEventListener('click', (e) => {
    const r = e.target.closest('[data-file]');
    if (r) openFile(r.dataset.file, { line: Number(r.dataset.line) });
  });

  // tabs
  $('#tabs').addEventListener('click', (e) => {
    const c = e.target.closest('[data-close]');
    if (c) {
      e.stopPropagation();
      return closeTab(c.dataset.close);
    }
    const t = e.target.closest('[data-tab]');
    if (t && t.dataset.tab !== S.active) activate(t.dataset.tab);
  });
  $('#tabs').addEventListener('auxclick', (e) => {
    const t = e.target.closest('[data-tab]');
    if (t && e.button === 1) closeTab(t.dataset.tab);
  });
  $('#tabs').addEventListener('keydown', (e) => {
    const t = e.target.closest('[data-tab]');
    if (!t) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      activate(t.dataset.tab);
    } else if (e.key === 'Delete') {
      e.preventDefault();
      closeTab(t.dataset.tab);
    }
  });

  // outline
  $('#outline-list').addEventListener('click', (e) => {
    const a = e.target.closest('a[data-line]');
    if (!a) return;
    e.preventDefault();
    const line = Number(a.dataset.line);
    if (isRich()) {
      rich.scrollToHeading(Number(a.dataset.i));
      return;
    }
    if (app.dataset.modeView !== 'preview') editor.scrollToLine(line + 1, { select: true });
    const h = currentHeads[Number(a.dataset.i)];
    const target = $(`#preview #${CSS.escape(slugify(h.text))}`) || $$('#preview [data-line]').find((el) => Number(el.dataset.line) === line);
    if (target && app.dataset.modeView !== 'edit') {
      syncLock = Date.now() + 400;
      $('#pane-preview').scrollTo({ top: target.offsetTop - 24, behavior: reduceMotion() ? 'auto' : 'smooth' });
    }
  });

  // preview interactions
  $('#preview').addEventListener('click', async (e) => {
    const coverBtn = e.target.closest('[data-cover-read]');
    if (coverBtn) {
      e.preventDefault();
      previewCoverAction(coverBtn);
      return;
    }
    const tg = e.target.closest('.md-tag');
    if (tg) {
      showTag(tg.textContent.replace(/^#/, ''));
      return;
    }
    const tb = e.target.closest('.template-button button');
    if (tb) {
      const box = tb.closest('[data-line]');
      const b = JSON.parse(decodeURIComponent(box.dataset.spec));
      const t = listTemplates(S.files).find((x) => x.name.toLowerCase() === (b.template || '').toLowerCase());
      if (!t) {
        toast(tr('app.no-template-called-template', { template: b.template }), { kind: 'error' });
        return;
      }
      const text0 = await askFilled(t, { title: stem(S.active) });
      if (text0 == null) return;
      const textB = text0.split(CURSOR).join('');
      const { fm, body } = splitTemplate(textB);
      const tab = activeTab();
      let text = tab.text;
      const lines = text.split('\n');
      const at = b.where === 'above' ? Number(box.dataset.line) : Number(box.dataset.lineEnd);
      lines.splice(at, 0, ...(b.where === 'above' ? [intoPage(body).trimEnd(), ''] : ['', intoPage(body).trimEnd()]));
      text = lines.join('\n');
      if (fm) {
        const cur = /^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(text)?.[0] || '';
        text = mergeProps(cur, fm) + text.slice(cur.length);
      }
      editor.applyRemote(text);
      tab.text = text;
      if (isRich()) richShow().setMarkdown(text);
      renderPreview();
      autosave();
      return;
    }
    const copy = e.target.closest('.copy-code');
    if (copy) {
      await folio.copy(copy.parentElement.querySelector('code')?.innerText || '');
      copy.textContent = tr('app.copied');
      setTimeout(() => (copy.textContent = tr('app.copy')), 1400);
      return;
    }
    const box = e.target.closest('.task-list-item input');
    if (box && isLocked(S.active)) {
      e.preventDefault();
      return;
    }
    if (box) {
      const li = box.closest('[data-line]');
      if (!li) return;
      const n = Number(li.dataset.line);
      const lines = activeTab().text.split('\n');
      lines[n] = lines[n].replace(/\[( |x|X)\]/, (m) => (m === '[ ]' ? '[x]' : '[ ]'));
      const text = lines.join('\n');
      editor.applyRemote(text);
      activeTab().text = text;
      autosave();
      return;
    }
    const a = e.target.closest('a');
    if (!a) return;
    e.preventDefault();
    if (a.dataset.wikilink) {
      const f = resolveWiki(a.dataset.wikilink);
      if (f) openRef(f, parseRef(a.dataset.wikilink).part);
      else if (
        await confirmSheet({
          title: tr('app.create-wikilink', { wikilink: a.dataset.wikilink }),
          body: tr('app.this-note-does-not-exist-yet'),
          action: tr('app.create-note'),
        })
      ) {
        const p = await folio.create(a.dataset.wikilink + '.md', `# ${a.dataset.wikilink}\n\n`);
        await refreshTree();
        openFile(p);
      }
      return;
    }
    const href = a.getAttribute('href') || '';
    if (href.startsWith('#')) {
      const id = decodeURIComponent(href.slice(1));
      const el = [...$('#preview').querySelectorAll('[id]')].find((x) => x.id === id);
      el?.scrollIntoView();
      return;
    }
    if (/^(https?|mailto):/.test(href)) return folio.openExternal(href);
    const rel = normalize((dirOf(S.active) ? dirOf(S.active) + '/' : '') + decodeURI(href.split('#')[0]));
    if (S.files.includes(rel)) openFile(rel);
    else if (href) openMedia(href);
  });

  // empty states
  events.on('click', null, (e) => {
    const b = e.target.closest('[data-act]');
    if (b) {
      const act = b.dataset.act;
      if (act === 'choose') chooseFolder();
      if (act === 'new') newNote();
      if (act === 'ai') openAiSheet();
      if (act === 'quick-open') openSearch();
      if (act === 'new-sheet' || act === 'new-slides' || act === 'new-board') newNote('', act.slice(4));
    }
    const o = e.target.closest('[data-open-file]');
    if (o) openFile(o.dataset.openFile);
    const r = e.target.closest('[data-recent]');
    if (r) switchWorkspace(r.dataset.recent).catch((er) => toast(er.message, { kind: 'error' }));
  });

  // banner
  $('#ai-banner-undo').onclick = () => undoAi();
  $('#ai-banner-review').onclick = () => openDiff();
  // in a change's editor: Mod+Enter accepts the edited text, Esc closes the editor only (not the whole review sheet, which would lose the draft)
  $('#sheet-diff').addEventListener('keydown', (e) => {
    const ta = e.target.closest?.('.diff-hunk-edit textarea');
    if (!ta || e.isComposing) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeHunkEditor(Number(ta.dataset.hunkId));
    } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      const b = $(`#sheet-diff [data-hunk-act="edit"][data-hunk-id="${ta.dataset.hunkId}"]`);
      if (b && !b.disabled) hunkAction(b);
    }
  });
  $('#sheet-diff').addEventListener('cancel', (e) => {
    if (reviewBusy || document.activeElement?.closest?.('.diff-hunk-edit')) e.preventDefault();
  });
  $('#ai-banner-close').onclick = () => dismissAi();

  // sheets: close buttons, settings, ai actions
  events.on('click', null, async (e) => {
    const close = e.target.closest('[data-close-sheet]');
    if (close && !(reviewBusy && close.closest('#sheet-diff'))) close.closest('dialog').close();
    const url = e.target.closest('[data-open-url]');
    if (url) folio.openExternal(url.dataset.openUrl);
    if (e.target.closest('[data-open-ai]')) openAiSheet(); // the AI sheet opens over Settings
    const hk = e.target.closest('[data-hunk-act]');
    if (hk) {
      if (!hk.disabled) hunkAction(hk);
      return;
    }
    const diff = e.target.closest('[data-diff]');
    if (diff) {
      if (reviewBusy) return;
      $('#sheet-diff').close();
      if (diff.dataset.diff === 'undo') undoAi();
      else dismissAi();
    }
    const inst = e.target.closest('[data-install]');
    if (inst) {
      inst.disabled = true;
      inst.textContent = tr('app.connecting');
      try {
        const r = await folio.install(inst.dataset.install);
        toast(tr('app.connected-restart', { restart: r.restart }));
      } catch (er) {
        toast(er.message, { kind: 'error' });
      }
      openAiSheet();
    }
    const un = e.target.closest('[data-uninstall]');
    if (un) {
      await folio.uninstall(un.dataset.uninstall).catch((er) => toast(er.message, { kind: 'error' }));
      openAiSheet();
    }
    const cp = e.target.closest('[data-copy]');
    if (cp) {
      await folio.copy($(cp.dataset.copy).textContent);
      flashCopied(cp);
    }
    const cs = e.target.closest('[data-copy-snippet]');
    if (cs) {
      const c = await folio.connections();
      await folio.copy(c.list.find((x) => x.id === cs.dataset.copySnippet).snippet);
      flashCopied(cs);
    }
    const ct = e.target.closest('[data-copy-token]');
    if (ct) {
      await folio.copy($('#mcp-token').dataset.secret);
      flashCopied(ct);
    }
    const rv = e.target.closest('[data-reveal-token]');
    if (rv) {
      const t = $('#mcp-token');
      const shown = rv.textContent === 'Hide';
      t.textContent = shown ? '•'.repeat(24) : t.dataset.secret;
      rv.textContent = shown ? tl('app', 'Show') : tl('app', 'Hide');
    }
    const rot = e.target.closest('[data-rotate]');
    if (rot) {
      if (await confirmSheet({ title: tr('app.make-a-new-token'), body: tr('app.clients-that-use-the-http-url-will-nee'), action: tr('app.new-token') })) {
        await folio.rotateToken();
        openAiSheet();
      }
    }
  });
  document.addEventListener('change', async (e) => {
    const el = e.target.closest('[data-setting]');
    if (!el) return;
    const k = el.dataset.setting;
    const v = el.type === 'checkbox' ? el.checked : /^(fontSize|lineWidth|uiScale)$/.test(k) ? Number(el.value) : el.value;
    if (k === 'language' && !(await saveAllOrAsk())) {
      el.value = locale();
      return;
    } // kept the old language: nothing saved, the menu shows it again
    try {
      await saveSetting({ [k]: v });
    } catch (er) {
      // the change may already hold in main (e.g. the AI connection file could not be updated): show the error, then what is really set
      toast(er.message, { kind: 'error' });
      S.settings = (await folio.init()).settings;
      if (k === 'mcpEnabled' || k === 'allowWrite') {
        S.mcp = await folio.mcpStatus();
        renderAiStatus();
        syncAiToggles();
      }
      return;
    }
    if (k === 'keepRunning') {
      const o = $('#set-open-at-login');
      if (o) o.disabled = !v;
    }
    if (k === 'fontSize' || k === 'lineWidth' || k === 'motion') applyLayoutSettings();
    if (k === 'pageFont' || k === 'pageSmallText' || k === 'pageFullWidth') {
      rich.refreshAppearance?.();
      renderPreview();
    }
    if (k === 'spellcheck') editor.setSpellcheck(v);
    if (k === 'remoteImages') allowRemote(null);
    if (k === 'dateStyle') {
      datePrefs.style = v;
      rich.refreshDecorations?.();
      renderPreview();
    }
    if (k === 'pageBacklinks') {
      blPath = null;
      renderBacklinks();
    }
    if (k === 'weekStart') datePrefs.weekStart = v; // the next calendar that opens starts on the chosen day
    if (k === 'language') {
      setLocale(v);
      location.reload();
    }
    if (k === 'mcpEnabled' || k === 'allowWrite') {
      S.mcp = await folio.mcpStatus();
      renderAiStatus();
      syncAiToggles();
    }
  });
  document.addEventListener('input', (e) => {
    if (e.target.id !== 'set-port') return;
    const n = Number(e.target.value),
      help = $('#port-help'),
      ok = Number.isInteger(n) && n >= 1024 && n <= 65535;
    help.dataset.error = String(!ok);
    help.textContent = ok ? tl('app', 'Local only, 1024 to 65535') : tl('app', 'Enter a whole number from 1024 to 65535');
    e.target.setAttribute('aria-invalid', String(!ok));
    if (ok) debouncedPort(n);
  });
  for (const d of $$('dialog.sheet'))
    d.addEventListener('click', (e) => {
      if (e.target === d) d.close();
    });

  // palette
  const pi = $('#palette-input');
  pi.addEventListener('input', () => {
    pal.sel = 0;
    updatePalette();
  });
  pi.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      pal.sel = Math.min(pal.items.length - 1, pal.sel + 1);
      updatePalette();
      $(`#pi-${pal.sel}`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      pal.sel = Math.max(0, pal.sel - 1);
      updatePalette();
      $(`#pi-${pal.sel}`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      runPalette();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closePalette();
    }
  });
  $('#palette-list').addEventListener('click', (e) => {
    const li = e.target.closest('[data-i]');
    if (li) runPalette(Number(li.dataset.i));
  });
  $('#palette').addEventListener('pointerdown', (e) => {
    if (e.target.id === 'palette') closePalette();
  });

  // resizers
  const sideW = (w) => {
    w = Math.max(200, Math.min(420, w));
    document.documentElement.style.setProperty('--sidebar-w', `${w}px`);
    localStorageSet('folio.sidebarW', w);
    $('#sidebar-resizer').setAttribute('aria-valuenow', String(Math.round(w)));
    return w;
  };
  dragResize($('#sidebar-resizer'), sideW);
  $('#sidebar-resizer').addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowLeft' ? -16 : e.key === 'ArrowRight' ? 16 : 0;
    if (!d) return;
    e.preventDefault();
    sideW(+$('#sidebar-resizer').getAttribute('aria-valuenow') + d);
  });
  dragResize($('#pane-divider'), (x) => {
    const ws = $('#workspace').getBoundingClientRect();
    const outline = $('#outline').offsetWidth;
    splitRatio = Math.max(0.22, Math.min(0.78, (x - ws.left) / (ws.width - outline)));
    localStorageSet('folio.split', splitRatio);
    layoutPanes();
  });

  // global shortcuts not owned by the menu
  document.addEventListener('keydown', (e) => {
    const m = e.metaKey || e.ctrlKey;
    if (m && e.shiftKey && e.key.toLowerCase() === 'p') {
      e.preventDefault();
      openPalette('commands');
    } else if (m && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'p') {
      e.preventDefault();
      openQuickSearch('key');
    }
    if (m && e.shiftKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      insertRef('link');
    }
    if (m && e.altKey && e.shiftKey && e.code === 'KeyT') {
      e.preventDefault();
      toggleAllToggles();
    } // B8: Notion's Ctrl+Alt+T is Insert template here
    else if (m && e.altKey && !e.shiftKey && e.code === 'KeyT' && curType() === 'md') {
      e.preventDefault();
      insertTemplateCmd();
    } // shown in the palette, was never bound
    if (
      m &&
      !e.shiftKey &&
      !e.altKey &&
      e.key.toLowerCase() === 'j' &&
      S.active &&
      curType() === 'md' &&
      appMode() === 'work' &&
      $('#palette').hidden &&
      !settingsOpen()
    ) {
      e.preventDefault();
      writerUI?.open();
    } // AI Writer
    if (m && e.key === 'Enter' && curType() === 'slides' && !searchWin.isOpen()) {
      e.preventDefault();
      curSurface()?.present();
    }
    if (e.key === 'Escape' && app.classList.contains('focus') && $('#palette').hidden) toggleFocus();
  });
}
const debouncedPort = debounce(async (n) => { await saveSetting({ mcpPort: n }); S.mcp = await folio.mcpStatus(); renderAiStatus(); syncAiToggles(); }, 700);
function flashCopied(btn) { const old = btn.innerHTML; btn.innerHTML = icons.check; setTimeout(() => (btn.innerHTML = old), 1200); }
function dragResize(handle, onMove) {
  handle.addEventListener('pointerdown', (e) => {
    e.preventDefault(); handle.setPointerCapture(e.pointerId); app.classList.add('resizing');
    const move = (ev) => onMove(ev.clientX);
    const up = () => { handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); app.classList.remove('resizing'); };
    handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', up);
  });
}

function bindIpc() {
  folio.onTreeChanged(() => { refreshTree(); backlinksSoon(); });
  if (folio.reminders) {
    folio.reminders.onChanged(remindersSoon);
    folio.reminders.onFired(onReminderFired);
    const openReminder = (r) => {
      if (r?.rel) openFile(r.rel, { line: r.line }).catch((e) => toast(e.message, { kind: 'error' }));
    };
    folio.reminders.onOpen(openReminder);
    folio.reminders.takeOpen?.().then(openReminder, () => {});
    folio.reminders.onMissed?.(showMissed);
    showMissed();
    setInterval(remindersSoon, 60000); /* overdue as time passes */
  }
  folio.onFileChanged(({ path: p, content }) => {
    tagsStale();
    if (p !== S.active) backlinksSoon();
    if (p !== S.active && /\{\{|!\[\[|```chart/.test(activeTab()?.text || '')) { renderPreview(); curSurface()?.refresh?.(); }
    const t = tabOf(p); if (!t || content === t.saved) return;
    if (t.text === t.saved) {
      t.saved = content; if (p === S.active) { setActiveText(content); renderPreview(); renderOutline(); } else t.text = content;
      const dd = $('#sheet-diff'); if (dd.open && dd.dataset.path === p && S.aiEdits.has(p)) openDiff(p); // the review shows the text as it is now
    }
    else if (mergeBoardTab(t, content, tr('app.the-file'))) { /* merged */ }
    else toast(tr('app.p-changed-on-disk-while-you-were-editi', { p: stem(p) }), { action: [tr('app.use-disk-version'), () => { t.saved = content; if (p === S.active) setActiveText(content); else t.text = content; }] });
  });
  folio.onAiEdit(onAiEdit);
  folio.onAiRequestDone(({ client, instruction, reply }) => toast(tr('app.ask-ai-done', { client, reply: reply || instruction })));
  folio.onAiMove(({ from, to, client }) => { retargetTabs(from, to); refreshTree(); toast(tr('app.client-moved-from-to-to', { client, from: stem(from), to })); });
  folio.onAiActivity((m) => { S.mcp = m; renderAiStatus(); const box = $('#ai-activity'); if (box) box.innerHTML = activityHtml(); });
  folio.onAiAsk(async ({ id, kind, payload }) => {
    if (kind === 'open-note') {
      const t = activeTab();
      folio.answer(id, t ? { path: t.path, content: t.text, unsavedChanges: t.text !== t.saved, cursorLine: S.cursor.line, selection: S.cursor.selection || null } : { path: null, message: tr('app.no-note-is-open-in-folio') });
    } else if (kind === 'show-note') {
      try { await openFile(payload.path, { line: payload.line }); folio.answer(id, true); } catch (e) { folio.answer(id, false); }
    }
  });
  folio.onMenu((id) => {
    if (id === 'quick-open') return openQuickSearch('menu');
    if (settingsOpen() && id === 'find') return settingsUi?.openFind(); // Mod+F searches Settings while it is open
    if (settingsOpen() && id !== 'palette' && !/^settings(-|$)/.test(id)) closeSettings(); // a menu command acts on the notes: leave Settings first
    const c = COMMANDS.find((x) => x.id === id);
    if (c) return c.run();
    if (id === 'save') saveActive(); if (id === 'close-tab') closeTab(); if (id === 'palette') openPalette('commands');
  });
  folio.onTheme(({ dark, accent }) => applyTheme(dark, accent));
  folio.onSwitched(async ({ file }) => {
    const ws = (await folio.init()).settings.workspace;
    if (ws !== S.workspace) { S.tabs.forEach(forgetTab); S.tabs = []; S.active = null; renderTabs(); await loadWorkspace(ws); }
    if (file) { await refreshTree(); openFile(file); }
  });
  folio.onBeforeClose(async () => {
    try {
      await globalThis.folioRecording?.finish();
    } catch {
      return folio.closeCancel?.();
    }
    /* the recording could not be saved: the window stays open (its error is shown); closing again goes on */ if (await saveAllOrAsk()) folio.closeOk();
    else folio.closeCancel?.();
  });
}

window.__folioToast = (...a) => toast(...a); // tests drive the toast queue
window.__folioErrors = [];
/** tests and automation: run a command by id, as the menu would */
window.__folioRun = (id) => (id === 'palette' ? openPalette('commands') : COMMANDS.find((x) => x.id === id)?.run()); // the palette is opened by the menu, not a command
Object.defineProperty(window, '__folioSurface', { get: () => curSurface() });
Object.defineProperty(window, '__folioEditor', { get: () => editor });
Object.defineProperty(window, '__folioTabText', { get: () => activeTab()?.text ?? '' }); // tests: the active document's text in any view
addEventListener('error', (e) => { window.__folioErrors.push(String(e.message)); console.error('[folio-error]', e.message); });
addEventListener('unhandledrejection', (e) => { window.__folioErrors.push(String(e.reason?.message || e.reason)); if (e.reason?.stack) console.error('[folio-error-stack]', e.reason.stack.split('\n').slice(0, 4).join(' | ')); console.error('[folio-error]', e.reason?.message || e.reason); });
boot().catch((e) => { document.body.insertAdjacentHTML('beforeend', `<div class="toasts"><div class="toast" data-kind="error" role="alert"><p>${esc(tr('app.could-not-start', { message: e.message }))}</p></div></div>`); console.error(e); });
