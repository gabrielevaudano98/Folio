// Folio — the Slides ribbon (#481): pure data for the shared component (ribbon.js) plus the bridge that runs each
// command on the control that already owns it. The old toolbar stays in the DOM as the "engine" (visually hidden), so
// no command, listener or test hook is lost; the ribbon only presents them as PowerPoint does, grouped on tabs.
//   click    a button of the engine toolbar                           { click: '[data-sl="add"]' }
//   toggle   a checkbox of the engine toolbar (pressed state mirrored) { toggle: '[data-sl-grid]' }
//   select   a <select> of the engine toolbar (value mirrored)         { select: '[data-sl-theme]' }
//   focus    a text field that stays one real input, moved into the ribbon
import { tl } from './i18n.js';
import { B } from './ribbon.js';

export const L = (s) => tl('rib', s);
const big = (cmd, label, icon, key, opts) => ({ ...B(cmd, label, icon, key, opts), big: true });
const txt = (cmd, label, icon, key, opts) => B(cmd, label, icon, key, { ...opts, text: true });

/* command → how the engine runs it */
export const BRIDGE = {
  'sl:add': { click: '[data-sl="add"]', menu: true },
  'sl:box': { click: '[data-sl="box"]' },
  'sl:insert': { click: '[data-sl="insert"]', menu: true },
  'sl:arrange': { click: '[data-sl="arrange"]', menu: true },
  'sl:paint': { click: '[data-sl="paint"]', pressed: '[data-sl="paint"]' },
  'sl:paint-anim': { click: '[data-sl="paint-anim"]', pressed: '[data-sl="paint-anim"]' },
  'sl:review': { click: '[data-sl="review"]', menu: true },
  'sl:export': { click: '[data-sl="export"]', menu: true },
  'sl:present': { click: '[data-sl="present"]' },
  'sl:present-menu': { click: '[data-sl="present-menu"]', menu: true },
  undo: { click: '[data-sl="undo"]' },
  redo: { click: '[data-sl="redo"]' },
  'sl:view-normal': { click: '[data-slv="normal"]', pressed: '[data-slv="normal"]', attr: 'aria-checked' },
  'sl:view-sorter': { click: '[data-slv="sorter"]', pressed: '[data-slv="sorter"]', attr: 'aria-checked' },
  'sl:view-outline': { click: '[data-slv="outline"]', pressed: '[data-slv="outline"]', attr: 'aria-checked' },
  'sl:ideas': { toggle: '[data-sl-ideas]' },
  'sl:anim': { toggle: '[data-sl-anim]' },
  'sl:design': { toggle: '[data-sl-design]' },
  'sl:format': { toggle: '[data-sl-format]' },
  'sl:layers': { toggle: '[data-sl-layers]' },
  'sl:grid': { toggle: '[data-sl-grid]' },
  'sl:rulers': { toggle: '[data-sl-rulers]' },
  'sl:paginate': { toggle: '[data-sl-paginate]' },
  'sl:layout': { select: '[data-sl-layout]' },
  'sl:theme': { select: '[data-sl-theme]' },
  'sl:size': { select: '[data-sl-size]' },
};

/** `selects` gives the options of each engine select, read from the DOM once: { 'sl:theme': [[value, label], …] } */
export const tabs = (selects) => [
  { id: 'home', label: 'Home', groups: [
    { label: 'Clipboard', rank: 2, items: [big('sl:paint', 'Format painter', 'brush', null, { pressable: true, tip: 'Copy the format of an object, then click another to apply it' }), [[txt('sl:paint-anim', 'Animation painter', 'brush', null, { pressable: true })]]] },
    { label: 'Slides', rank: 5, items: [big('sl:add', 'New slide', 'plus', null, { menu: true }), [[txt('sl:box', 'Text box', 'doc')], [B('sl:layout', 'Layout', null, null, { select: selects['sl:layout'], wide: true })]]] },
    { label: 'Drawing', rank: 3, items: [big('sl:insert', 'Shapes and more', 'star', null, { menu: true }), big('sl:arrange', 'Arrange', 'grid', null, { menu: true })] },
    { label: 'Editing', rank: 1, items: [big('sl:review', 'Find and review', 'find', null, { menu: true })] },
  ] },
  { id: 'insert', label: 'Insert', groups: [
    { label: 'Slides', items: [big('sl:add', 'New slide', 'plus', null, { menu: true })] },
    { label: 'Objects', items: [big('sl:insert', 'Insert', 'image', null, { menu: true, tip: 'Shapes, lines, images, tables, charts, icons, media' }), big('sl:box', 'Text box', 'doc')] },
    { label: 'Numbering', rank: 1, items: [big('sl:paginate', 'Slide numbers', 'counter', null, { pressable: true })] },
  ] },
  { id: 'design', label: 'Design', groups: [
    { label: 'Themes', items: [[[B('sl:theme', 'Theme', null, null, { select: selects['sl:theme'], wide: true })]]] },
    { label: 'Customise', items: [[[B('sl:size', 'Slide size', null, null, { select: selects['sl:size'], wide: true })]]] },
    { label: 'Designer', rank: 1, items: [big('sl:design', 'Design', 'sparkles', null, { pressable: true }), big('sl:ideas', 'Ideas', 'bulb', null, { pressable: true })] },
  ] },
  { id: 'animations', label: 'Animations', groups: [
    { label: 'Animation', items: [big('sl:anim', 'Animation pane', 'play', null, { pressable: true })] },
    { label: 'Advanced', rank: 1, items: [big('sl:paint-anim', 'Animation painter', 'brush', null, { pressable: true })] },
  ] },
  { id: 'review', label: 'Review', groups: [
    { label: 'Review', items: [big('sl:review', 'Find, comments, accessibility', 'comment', null, { menu: true })] },
  ] },
  { id: 'present', label: 'Slide Show', groups: [
    { label: 'Start', items: [big('sl:present', 'From this slide', 'play'), big('sl:present-menu', 'More ways to present', 'chevronDown', null, { menu: true })] },
    { label: 'Export', rank: 1, items: [big('sl:export', 'Export', 'export', null, { menu: true })] },
  ] },
  { id: 'view', label: 'View', groups: [
    { label: 'Views', items: [[[txt('sl:view-normal', 'Normal', 'slides', null, { pressable: true })], [txt('sl:view-sorter', 'Sorter', 'grid', null, { pressable: true })], [txt('sl:view-outline', 'Outline', 'outline', null, { pressable: true })]]] },
    { label: 'Show', rank: 1, items: [[[txt('sl:format', 'Format pane', 'sidebar', null, { pressable: true })], [txt('sl:layers', 'Selection pane', 'embed', null, { pressable: true })]], [[txt('sl:grid', 'Grid', 'grid', null, { pressable: true })], [txt('sl:rulers', 'Rulers', 'width', null, { pressable: true })]]] },
  ] },
];

export const COMPACT = [[B('sl:add', 'New slide', 'plus', null, { menu: true }), B('sl:box', 'Text box', 'doc'), B('sl:insert', 'Insert', 'image', null, { menu: true }), B('sl:arrange', 'Arrange', 'grid', null, { menu: true }), B('sl:paint', 'Format painter', 'brush', null, { pressable: true })], [B('sl:review', 'Review', 'comment', null, { menu: true }), B('sl:export', 'Export', 'export', null, { menu: true }), B('sl:present', 'Present', 'play')]];

/** Runs a command on its engine control. `engine` is the (hidden) toolbar; `anchor` the ribbon button, so a menu opens
 *  under it. Returns false for an unknown command. */
export function runBridge(engine, cmd, value, anchor) {
  const b = BRIDGE[cmd]; if (!b) return false;
  if (b.select) { const s = engine.querySelector(b.select); if (!s || value == null) return !!s; s.value = value; s.dispatchEvent(new Event('change', { bubbles: true })); return true; }
  const el = engine.querySelector(b.toggle || b.click); if (!el) return false;
  if (b.menu && anchor) { // the old code anchors its menu to the clicked element: lay that element over the ribbon button
    const r = anchor.getBoundingClientRect(); const was = el.style.cssText;
    el.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;margin:0;padding:0`;
    el.click(); setTimeout(() => { el.style.cssText = was; }, 400); // some handlers read the anchor after an await
    return true;
  }
  el.click(); return true;
}

/** Mirrors the engine's state (toggles, selects, painter) onto the ribbon. Returns `{ stop, sync }`: `sync` re-reads
 *  every control (after a render or a panel build: the engine sets values without a change event). */
export function mirrorState(engine, root, ribbon) {
  const off = [];
  const read = (b, el) => (b.toggle ? el.checked : el.getAttribute(b.attr || 'aria-pressed') === 'true');
  const sync = () => {
    for (const [cmd, b] of Object.entries(BRIDGE)) {
      const el = engine.querySelector(b.toggle || b.pressed || b.select); if (!el) continue;
      if (b.select) for (const t of root.querySelectorAll(`select[data-cmd="${cmd}"]`)) t.value = el.value;
      else if (b.toggle || b.pressed) ribbon.setState(cmd, { pressed: read(b, el) });
    }
  };
  for (const b of Object.values(BRIDGE)) {
    const el = engine.querySelector(b.toggle || b.pressed || b.select); if (!el) continue;
    if (b.select || b.toggle) { el.addEventListener('change', sync); off.push(() => el.removeEventListener('change', sync)); }
    else if (b.pressed) { const mo = new MutationObserver(sync); mo.observe(el, { attributes: true, attributeFilter: [b.attr || 'aria-pressed'] }); off.push(() => mo.disconnect()); }
  }
  sync();
  return { stop: () => off.forEach((f) => f()), sync };
}
