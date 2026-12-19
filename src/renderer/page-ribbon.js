// Folio — the page ribbon definitions (pure data). The component that draws and wires them is ribbon.js.
//   cmd       a rich.js command (bold, alignCenter, rowAfter…)
//   ins:<id>  an item of the insert registry (inserts.js)
//   app:<id>  a command the app owns (focus mode, outline, spelling)
// Two layouts of the same commands, as in Microsoft 365: compact (one row, the default) and full (Word's tabs, plus a
// Table tab while the cursor is in a table).

import { tl } from './i18n.js';
import { buildRibbon as build, B } from './ribbon.js';
export { wireRibbon, setComboValue, ribbonMode } from './ribbon.js';
const L = (s) => tl('rib', s);

/* style gallery (Word's Styles group): a tile shows the style itself */
export const STYLE_TILES = [['p', 'Normal'], ['h1', 'Heading 1'], ['h2', 'Heading 2'], ['h3', 'Heading 3'], ['quote', 'Quote']];

/*
 * A group: { label, items } where items are columns; a column is one large button ({ big: true }) or a stack of up to
 * three rows, each row an array of buttons. A button: [cmd, label, icon, key?, { text: true } shows its label].
 */
const big = (cmd, label, icon, key, opts) => ({ ...B(cmd, label, icon, key, opts), big: true });
const txt = (cmd, label, icon, key, opts) => B(cmd, label, icon, key, { ...opts, text: true });

export const TABS = [
  { id: 'home', label: 'Home', groups: [
    { label: 'Clipboard', rank: 2, items: [big('paste', 'Paste', 'paste', 'Mod+V'), [[txt('cut', 'Cut', 'scissors', 'Mod+X')], [txt('copy', 'Copy', 'copy', 'Mod+C')]], big('painter', 'Format painter', 'brush', 'Mod+Alt+C', { pressable: true, tip: 'Copy formatting, then select text to apply it. Double-click to keep it on.' })] },
    { label: 'Font', items: [[
      [B('bold', 'Bold', 'bold', 'Mod+B'), B('italic', 'Italic', 'italic', 'Mod+I'), B('underline', 'Underline', 'underline', 'Mod+U'), B('strike', 'Strikethrough', 'strike', 'Mod+Shift+S'), B('code', 'Inline code', 'codeInline', 'Mod+E')],
      [B('superscript', 'Superscript', 'superscript', 'Mod+Shift+.'), B('subscript', 'Subscript', 'subscript', 'Mod+Shift+,'), B('highlight', 'Highlight', 'highlighter', 'Mod+Shift+H'), B('colour', 'Text colour', 'palette'), B('clear', 'Clear formatting', 'clear')],
    ]] },
    { label: 'Paragraph', items: [[
      [B('bullet', 'Bulleted list', 'listBullet', 'Mod+Shift+8'), B('ordered', 'Numbered list', 'listOrdered', 'Mod+Shift+7'), B('task', 'Checklist', 'listTask', 'Mod+L'), B('outdent', 'Decrease indent', 'outdent', 'Shift+Tab'), B('indent', 'Increase indent', 'indent', 'Tab')],
      [B('alignLeft', 'Align left', 'alignLeft', 'Mod+Shift+L'), B('alignCenter', 'Centre', 'alignCenter', 'Mod+Alt+E'), B('alignRight', 'Align right', 'alignRight', 'Mod+Shift+R'), B('alignJustify', 'Justify', 'alignJustify', 'Mod+Shift+J'), B('quote', 'Quote', 'quote')],
    ]] },
    { label: 'Styles', rank: 3, styles: true, sizes: ['large', 'popup'] },
    { label: 'Editing', rank: 1, items: [[[txt('find', 'Find', 'find', 'Mod+F')], [txt('replace', 'Replace', 'replace', 'Mod+H')], [txt('selectAll', 'Select all', 'check', 'Mod+A')]]] },
  ] },
  { id: 'insert', label: 'Insert', groups: [
    { label: 'Pages', items: [big('ins:page', 'Sub-page', 'doc'), [[txt('ins:page-break', 'Page break', 'pageBreak', 'Mod+Alt+Enter')], [txt('ins:breadcrumb', 'Breadcrumb', 'folder')], [txt('addProperty', 'Property', 'tag', null, { tip: 'A field in the page properties (front matter)' })]]] },
    { label: 'Tables', rank: 4, items: [big('tableGrid', 'Table', 'table', null, { menu: true }), [[txt('ins:database-table', 'Database', 'sheet')], [txt('ins:database-board', 'Board', 'kanban')]]] },
    { label: 'Media', rank: 3, items: [big('ins:image', 'Picture', 'image'), [[txt('ins:video', 'Video', 'video')], [txt('ins:audio', 'Audio', 'audio')], [txt('ins:pdf', 'PDF', 'pdf')]], [[txt('ins:file', 'File', 'folder')], [txt('ins:bookmark', 'Bookmark', 'globe')], [txt('ins:web-embed', 'Web embed', 'embed')]]] },
    { label: 'Blocks', rank: 2, items: [big('ins:callout', 'Callout', 'callout'), [[txt('ins:toggle', 'Toggle', 'chevron')], [txt('ins:code', 'Code', 'codeBlock')], [txt('ins:divider', 'Divider', 'divider')]], [[txt('ins:mermaid', 'Diagram', 'board')], [txt('ins:chart', 'Chart', 'chart')], [txt('ins:synced', 'Synced block', 'copy')]]] },
    { label: 'Links', rank: 5, items: [big('ins:link', 'Link to page', 'link', 'Mod+Shift+K'), [[txt('link', 'Web link', 'link', 'Mod+K')], [txt('ins:embed', 'Embed page', 'doc')], [txt('ins:value', 'Live value', 'sheet')]], [[txt('ins:today', 'Date', 'calendar')], [txt('ins:status', 'Status', 'status')], [txt('emoji', 'Emoji', 'emoji')]]] },
    { label: 'Symbols', rank: 1, items: [big('blockMath', 'Equation', 'sigma'), [[txt('inlineMath', 'Inline maths', 'sigma', 'Mod+Shift+M')], [txt('footnote', 'Footnote', 'footnote', 'Mod+Alt+F')], [txt('hiddenComment', 'Hidden note', 'commentHidden')]]] },
    { label: 'Templates', rank: 6, items: [big('app:template', 'Template', 'doc', 'Mod+Alt+T', { tip: 'Insert a page from Templates/' }), [[txt('app:template-button', 'Button', 'plus', null, { tip: 'A button that inserts a template, as in Notion' })], [txt('app:daily-note', 'Today', 'calendar', 'Mod+Alt+D')]]] },
    { label: 'More', rank: 99, items: [big('slash', 'All blocks', 'plus', '/', { tip: 'Everything you can insert, as the / menu' })] },
  ] },
  { id: 'layout', label: 'Layout', groups: [
    { label: 'Columns', items: [big('ins:columns-2', 'Two columns', 'columns'), [[txt('ins:columns-3', 'Three', 'columns')], [txt('ins:columns-4', 'Four', 'columns')], [txt('ins:columns-5', 'Five', 'columns')]]] },
    { label: 'Page', items: [big('ins:page-break', 'Break', 'pageBreak'), [[txt('width:narrow', 'Narrow page', 'width', null, { pressable: true })], [txt('width:normal', 'Normal page', 'width', null, { pressable: true })], [txt('width:wide', 'Full width', 'width', null, { pressable: true })]], [[txt('cmd:page-info', 'Page info', 'info')], [txt('cmd:lock-page', 'Lock page', 'lock')]]] },
    { label: 'Navigation', items: [big('ins:toc', 'Contents', 'outline'), [[txt('ins:breadcrumb', 'Breadcrumb', 'folder')], [txt('ins:toggle-h2', 'Toggle heading', 'chevron')]]] },
    { label: 'Indent', items: [[[txt('indent', 'Indent', 'indent', 'Tab')], [txt('outdent', 'Outdent', 'outdent', 'Shift+Tab')]]] },
  ] },
  { id: 'references', label: 'References', groups: [
    { label: 'Contents', items: [big('ins:toc', 'Table of contents', 'outline'), [[txt('ins:toggle-h2', 'Toggle heading', 'chevron')], [txt('app:outline', 'Outline', 'outline', 'Mod+Shift+O', { pressable: true })]]] },
    { label: 'Notes', items: [big('footnote', 'Footnote', 'footnote', 'Mod+Alt+F'), big('hiddenComment', 'Hidden note', 'commentHidden')] },
    { label: 'Links', rank: 1, items: [big('ins:link', 'Link to page', 'link', 'Mod+Shift+K'), big('app:link-health', 'Link health', 'check')] },
  ] },
  { id: 'review', label: 'Review', groups: [
    { label: 'Proofing', rank: 1, items: [big('app:spellcheck', 'Spelling', 'spell', null, { pressable: true }), [[txt('counts', 'Word count', 'counter', 'Mod+Shift+C')], [txt('find', 'Find', 'find', 'Mod+F')], [txt('replace', 'Replace', 'replace', 'Mod+H')]]] },
    { label: 'Comments', rank: 4, items: [big('comment', 'New comment', 'comment', 'Mod+Alt+M'), [[txt('reviewPane', 'Show comments', 'outline', null, { pressable: true })], [txt('resolveAll', 'Resolve all', 'check', null, { tip: 'Mark every comment resolved; they stay in the file' })], [txt('hiddenComment', 'Hidden note', 'commentHidden')]]] },
    { label: 'Tracking', rank: 5, items: [big('suggest', 'Suggesting', 'rename', null, { pressable: true, tip: 'What you type and delete becomes a suggestion to accept or reject ({++ ++} {-- --})' })] },
    { label: 'Changes', rank: 3, items: [big('acceptChange', 'Accept', 'check', null, { tip: 'Accept the change at the cursor and go to the next one' }), big('rejectChange', 'Reject', 'close', null, { tip: 'Reject the change at the cursor and go to the next one' }), [[txt('prevChange', 'Previous', 'arrowUp')], [txt('nextChange', 'Next', 'arrowDown')]], [[txt('acceptAll', 'Accept all', 'check')], [txt('rejectAll', 'Reject all', 'close')]]] },
    { label: 'AI', rank: 1, items: [big('cmd:ask-ai', 'Ask AI', 'spark'), big('cmd:write-ai', 'AI Writer', 'sparkles', 'Mod+J')] },
    { label: 'History', rank: 0, items: [big('cmd:history', 'Version history', 'back'), big('cmd:name-version', 'Name version', 'tag')] },
  ] },
  { id: 'view', label: 'View', groups: [
    { label: 'Modes', rank: 4, items: [[[txt('cmd:mode-edit', 'Edit', 'compose')], [txt('cmd:mode-split', 'Split', 'viewSplit')], [txt('cmd:mode-preview', 'Preview', 'viewRead')]]] },
    { label: 'Focus', items: [big('app:focus', 'Focus mode', 'focus', 'Mod+Shift+Enter', { pressable: true }), big('typewriter', 'Typewriter', 'typewriter', null, { pressable: true, tip: 'Keep the line you are typing in the middle of the window' })] },
    { label: 'Show', items: [big('app:outline', 'Outline', 'outline', 'Mod+Shift+O', { pressable: true }), big('foldAll', 'Fold all', 'chevronUp', null, { tip: 'Fold every heading' }), big('unfoldAll', 'Unfold all', 'chevronDown')] },
    { label: 'Export', rank: 0, items: [[[txt('cmd:export-docx', 'Word', 'export')], [txt('cmd:export-pdf', 'PDF', 'pdf')], [txt('cmd:export-html', 'HTML', 'globe')]], [[txt('cmd:export-md', 'Markdown', 'doc')], [txt('cmd:toggle-sidebar', 'Sidebar', 'sidebar')]]] },
    { label: 'Zoom', items: [[[B('zoomOut', 'Zoom out', 'zoomOut', 'Mod+-'), B('zoomReset', '100%', null, 'Mod+0', { label100: true }), B('zoomIn', 'Zoom in', 'zoomIn', 'Mod+=')]]] },
    { label: 'Page width', items: [[[txt('width:narrow', 'Narrow', 'width', null, { pressable: true })], [txt('width:normal', 'Normal', 'width', null, { pressable: true })], [txt('width:wide', 'Full width', 'width', null, { pressable: true })]]] },
  ] },
  { id: 'table', label: 'Table', contextual: true, groups: [
    { label: 'Rows and columns', items: [[[txt('rowBefore', 'Insert above', 'rowAbove')], [txt('rowAfter', 'Insert below', 'rowBelow')]], [[txt('colBefore', 'Insert left', 'colLeft')], [txt('colAfter', 'Insert right', 'colRight')]]] },
    { label: 'Delete', items: [[[txt('delRow', 'Row', 'rowDelete')], [txt('delCol', 'Column', 'colDelete')], [txt('delTable', 'Table', 'trash')]]] },
    { label: 'Move', items: [[[B('rowUp', 'Move row up', 'arrowUp'), B('rowDown', 'Move row down', 'arrowDown')], [B('colLeft', 'Move column left', 'arrowLeft'), B('colRight', 'Move column right', 'arrowRight')]]] },
    { label: 'Column alignment', items: [[[B('cellLeft', 'Align column left', 'alignLeft', null, { pressable: true }), B('cellCenter', 'Centre column', 'alignCenter', null, { pressable: true }), B('cellRight', 'Align column right', 'alignRight', null, { pressable: true })]]] },
    { label: 'Data', items: [big('sortAsc', 'Sort A to Z', 'sortAsc'), big('sortDesc', 'Sort Z to A', 'sortDesc'), big('tableToSheet', 'Open as sheet', 'sheet', null, { tip: 'Move this table into a sheet (formulas, charts) and embed it here' })] },
  ] },
];

/* the one-row layout: what people use every few minutes, the rest behind Insert and the full ribbon */
export const COMPACT = [
  [B('undo', 'Undo', 'undo', 'Mod+Z'), B('redo', 'Redo', 'redo', 'Mod+Shift+Z')],
  'style',
  [B('bold', 'Bold', 'bold', 'Mod+B'), B('italic', 'Italic', 'italic', 'Mod+I'), B('underline', 'Underline', 'underline', 'Mod+U'), B('strike', 'Strikethrough', 'strike', 'Mod+Shift+S'), B('highlight', 'Highlight', 'highlighter', 'Mod+Shift+H'), B('colour', 'Text colour', 'palette'), B('link', 'Link', 'link', 'Mod+K')],
  [B('bullet', 'Bulleted list', 'listBullet'), B('ordered', 'Numbered list', 'listOrdered'), B('task', 'Checklist', 'listTask', 'Mod+L'), B('align', 'Alignment', 'alignLeft', null, { menu: true })],
  [txt('insertMenu', 'Insert', 'plus', null, { menu: true }), B('comment', 'Comment', 'comment', 'Mod+Alt+M'), B('suggest', 'Suggesting', 'rename', null, { pressable: true })],
  'table',
];
/* the Insert menu of the compact ribbon: the common blocks, then everything (the / menu) */
export const COMPACT_INSERTS = ['table', 'image', 'callout', 'toggle', 'columns-2', 'code', 'math-block', 'divider', 'link', 'today', 'page'];

/** the Pages ribbon markup: the shared component with Pages' tabs, one-row layout and style tiles */
export const buildRibbon = (o) => build({ tabs: TABS, compact: COMPACT, styleTiles: STYLE_TILES, label: L, ...o });
