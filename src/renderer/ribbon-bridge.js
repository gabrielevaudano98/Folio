// Folio — the bridge between a shared-ribbon command and the control that already owns it (Slides #481, Board #484).
// The old toolbar stays in the DOM as the hidden "engine"; a BRIDGE maps each command id to one of its controls:
//   { click: sel, menu?, pressed?, attr?, text? }   a button (menu: anchored under the ribbon button; pressed: mirrored)
//   { toggle: sel }                                  a checkbox
//   { select: sel }                                  a <select> (value mirrored both ways)
/** Runs a command on its engine control. `engine` is the (hidden) toolbar; `anchor` the ribbon button, so a menu opens
 *  under it. Returns false for an unknown command. */
export function runBridge(engine, BRIDGE, cmd, value, anchor) {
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
export function mirrorState(engine, BRIDGE, root, ribbon) {
  const off = [];
  const read = (b, el) => (b.toggle ? el.checked : el.getAttribute(b.attr || 'aria-pressed') === 'true');
  const sync = () => {
    for (const [cmd, b] of Object.entries(BRIDGE)) {
      const el = engine.querySelector(b.toggle || b.pressed || b.select || (b.text && b.click)); if (!el) continue;
      if (b.select) for (const t of root.querySelectorAll(`select[data-cmd="${cmd}"]`)) t.value = el.value;
      else if (b.toggle || b.pressed) ribbon.setState(cmd, { pressed: read(b, el) });
      if (b.text) for (const t of root.querySelectorAll(`[data-cmd="${cmd}"] .rb-zoom-val`)) t.textContent = el.textContent.trim();
    }
  };
  for (const b of Object.values(BRIDGE)) {
    const el = engine.querySelector(b.toggle || b.pressed || b.select || (b.text && b.click)); if (!el) continue;
    if (b.text) { const mo = new MutationObserver(sync); mo.observe(el, { childList: true, characterData: true, subtree: true }); off.push(() => mo.disconnect()); }
    if (b.select || b.toggle) { el.addEventListener('change', sync); off.push(() => el.removeEventListener('change', sync)); }
    else if (b.pressed) { const mo = new MutationObserver(sync); mo.observe(el, { attributes: true, attributeFilter: [b.attr || 'aria-pressed'] }); off.push(() => mo.disconnect()); }
  }
  sync();
  return { stop: () => off.forEach((f) => f()), sync };
}
