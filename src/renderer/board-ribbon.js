// Folio — the Board ribbon (#484): tab and group data for the shared ribbon (ribbon.js) and the bridge to the old
// toolbar, which stays in the DOM as the hidden engine (ribbon-bridge.js). The pen presets, ink colours and the two
// ink sliders are real elements of the engine that board.js moves into the Draw tab, so they keep their listeners.
import { tl } from './i18n.js';
import { B } from './ribbon.js';
import { runBridge, mirrorState } from './ribbon-bridge.js';

export const L = (s) => tl('rib', s);
const big = (cmd, label, icon, key, opts) => ({ ...B(cmd, label, icon, key, opts), big: true });
const txt = (cmd, label, icon, key, opts) => B(cmd, label, icon, key, { ...opts, text: true });

export const BRIDGE = {
  undo: { click: '[data-b="undo"]' }, redo: { click: '[data-b="redo"]' },
  'b:layout': { click: '[data-b="layout"]', menu: true },
  'b:arrange': { click: '[data-b="arrange"]', menu: true },
  'b:export': { click: '[data-b="export"]', menu: true },
  'b:image': { click: '[data-b="image"]' },
  'b:autoshape': { click: '[data-b="autoshape"]' },
  'b:pen': { click: '[data-b="pen"]', pressed: '[data-b="pen"]' },
  'b:highlighter': { click: '[data-b="highlighter"]', pressed: '[data-b="highlighter"]' },
  'b:eraser': { click: '[data-b="eraser"]', pressed: '[data-b="eraser"]' },
  'b:eraser-area': { click: '[data-b="eraser-area"]', pressed: '[data-b="eraser-area"]' },
  'b:lasso': { click: '[data-b="lasso"]', pressed: '[data-b="lasso"]' },
  'b:ink-smaller': { click: '[data-b="ink-smaller"]' }, 'b:ink-bigger': { click: '[data-b="ink-bigger"]' },
  'b:zoom-out': { click: '[data-b="zoom-out"]' }, 'b:zoom-in': { click: '[data-b="zoom-in"]' },
  'b:fit': { click: '[data-b="fit"]', text: true },
  'b:panel-lib': { click: '[data-b="panel-lib"]', pressed: '[data-b="panel-lib"]' },
  'b:panel-format': { click: '[data-b="panel-format"]', pressed: '[data-b="panel-format"]' },
  'b:minimap': { click: '[data-b="minimap"]', pressed: '[data-b="minimap"]' },
  'b:rulers': { click: '[data-b="rulers"]', pressed: '[data-b="rulers"]' },
  'b:legend': { click: '[data-b="legend"]', pressed: '[data-b="legend"]' },
  'b:present': { click: '[data-b="present"]', pressed: '[data-b="present"]' },
  'b:sketch': { click: '[data-b="sketch"]', pressed: '[data-b="sketch"]' },
  'b:ranking': { click: '[data-b="ranking"]', pressed: '[data-b="ranking"]' },
};

/** the engine elements that live in the ribbon (moved, not copied): where each goes in the Draw tab */
export const MOVED = ['[data-b="presets"]', '[data-b="ink-colors"]', '[data-b="ink-width-box"]', '[data-b="ink-opacity-box"]'];

export const tabs = () => [
  { id: 'home', label: 'Home', groups: [
    { label: 'Arrange', rank: 2, items: [big('b:arrange', 'Arrange', 'grid', null, { menu: true, tip: 'Align, distribute, order, lock, layers, pages' })] },
    { label: 'Layout', rank: 3, items: [big('b:layout', 'Auto-layout', 'columns', null, { menu: true })] },
    { label: 'Share', rank: 1, items: [big('b:export', 'Export', 'export', null, { menu: true })] },
  ] },
  { id: 'insert', label: 'Insert', groups: [
    { label: 'Shapes', items: [big('b:panel-lib', 'Shapes', 'board', null, { pressable: true, tip: 'Show the shape library' })] },
    { label: 'Elements', rank: 1, items: [big('b:connect', 'Connector', 'link', null, { tip: 'Connect the selected shape to another one' }), big('add:text', 'Text', 'typewriter', null, { tip: 'Add a text box to the board' }), big('add:note', 'Note', 'callout', null, { tip: 'Add a sticky note to the board' }), big('add:table', 'Data table', 'table', null, { tip: 'Add a data table (entity) to the board' })] },
    { label: 'Media', rank: 2, items: [big('b:image', 'Picture', 'image')] },
    { label: 'Ink', rank: 3, items: [big('b:autoshape', 'Ink to shape', 'brush')] },
  ] },
  { id: 'layout', label: 'Layout', groups: [
    { label: 'Align', items: [[[txt('align:left', 'Align left', 'alignLeft'), txt('align:center', 'Align center', 'alignCenter'), txt('align:right', 'Align right', 'alignRight')], [txt('align:top', 'Align top', 'arrowUp'), txt('align:middle', 'Align middle', 'status'), txt('align:bottom', 'Align bottom', 'arrowDown')], [txt('align:hdist', 'Distribute horizontally', 'width'), txt('align:vdist', 'Distribute vertically', 'columns')]]] },
    { label: 'Direction', rank: 1, items: [[[txt('lay:LR', 'Left to right', 'arrowDown')], [txt('lay:TB', 'Top to bottom', 'arrowDown')], [txt('b:layout', 'Auto-layout', 'columns', null, { menu: true })]]] },
    { label: 'Order', rank: 2, items: [[[txt('z:1', 'To front', 'arrowUp')], [txt('z:-1', 'To back', 'arrowDown')]]] },
  ] },
  { id: 'draw', label: 'Draw', groups: [
    { label: 'Tools', items: [big('b:pen', 'Pen', 'compose', null, { pressable: true }), big('b:highlighter', 'Highlighter', 'highlighter', null, { pressable: true }), big('b:eraser', 'Eraser', 'close', null, { pressable: true }), [[txt('b:eraser-area', 'Area eraser', 'close', null, { pressable: true })], [txt('b:lasso', 'Lasso', 'focus', null, { pressable: true })]]] },
    { label: 'Pen', rank: 1, items: [[[txt('b:ink-smaller', 'Thinner', 'minus')], [txt('b:ink-bigger', 'Thicker', 'plus')], [txt('b:autoshape', 'Ink to shape', 'brush')]]] },
  ] },
  { id: 'review', label: 'Review', groups: [
    { label: 'Changes', items: [big('cmd:board-changes-version', 'Since saved version', 'back', null, { tip: 'Show what changed on the board since the last saved version' }), big('cmd:board-changes-commit', 'Since last commit', 'check', null, { tip: 'Show what changed on the board since the last commit' })] },
    { label: 'Check', rank: 2, items: [big('b:check', 'Check board', 'check', null, { tip: 'Look for broken structure, overlaps, crossing connectors and low contrast' })] },
    { label: 'History', rank: 1, items: [big('cmd:history', 'Version history', 'back'), big('cmd:name-version', 'Name version', 'tag')] },
  ] },
  { id: 'view', label: 'View', groups: [
    { label: 'Zoom', items: [[[B('b:zoom-out', 'Zoom out', 'zoomOut'), B('b:fit', 'Fit to screen', null, null, { label100: true }), B('b:zoom-in', 'Zoom in', 'zoomIn')]]] },
    { label: 'Show', rank: 2, items: [[[txt('b:panel-format', 'Format pane', 'sidebar', null, { pressable: true })], [txt('b:minimap', 'Minimap', 'embed', null, { pressable: true })], [txt('b:rulers', 'Rulers', 'width', null, { pressable: true })]], [[txt('b:legend', 'Legend', 'status', null, { pressable: true })], [txt('b:sketch', 'Sketch look', 'compose', null, { pressable: true, tip: 'Draw shapes and connectors with a hand-drawn look (this view and exports only)' })], [txt('b:ranking', 'Ranking', 'sortDesc', null, { pressable: true, tip: 'Show the shapes with votes, most votes first' })]]] },
    { label: 'Present', rank: 1, items: [big('b:present', 'Present', 'play', null, { pressable: true })] },
  ] },
];

export const COMPACT = [[B('b:arrange', 'Arrange', 'grid', null, { menu: true }), B('b:layout', 'Auto-layout', 'columns', null, { menu: true }), B('b:pen', 'Pen', 'compose', null, { pressable: true }), B('b:image', 'Picture', 'image')], [B('b:export', 'Export', 'export', null, { menu: true }), B('b:present', 'Present', 'play', null, { pressable: true })]];

export const run = (engine, cmd, value, anchor) => runBridge(engine, BRIDGE, cmd, value, anchor);
export const mirror = (engine, root, ribbon) => mirrorState(engine, BRIDGE, root, ribbon);
