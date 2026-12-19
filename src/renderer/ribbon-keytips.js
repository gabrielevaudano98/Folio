// Folio — KeyTips for the shared ribbon (docs/RIBBON-STUDY.md 3.9, #480). Alt pressed and released alone shows a badge
// on every tab; the letter of a tab selects it and shows one badge per control; a control's letter runs it. Esc or
// Backspace goes up a level (then hides), a click, a blur or another key hides them. `assignKeyTips` is pure.

/** Office's letters for the tabs the editors use; a tab may carry its own `keytip` and contextual tabs are J + a letter */
export const TAB_KEYS = { home: 'H', insert: 'N', design: 'G', layout: 'P', references: 'S', formulas: 'M', data: 'A', review: 'R', view: 'W', transitions: 'K', animations: 'A', present: 'S', draw: 'D', automate: 'X' };

const norm = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ');
/**
 * items: [{ id, label, keytip? }] -> Map id -> tip. An explicit `keytip` wins; then the first letter of the label, the
 * first letter of its second word, then the other letters (consonants first); then two letters. Unique in the list;
 * J, Y and Z never start a command tip (`reserved`).
 */
export function assignKeyTips(items, { reserved = 'JYZ' } = {}) {
  const out = new Map(), used = new Set();
  for (const it of items) if (it.keytip && !used.has(it.keytip.toUpperCase())) { out.set(it.id, it.keytip.toUpperCase()); used.add(it.keytip.toUpperCase()); }
  for (const it of items) {
    if (out.has(it.id)) continue;
    const words = norm(it.label).split(/\s+/).filter(Boolean); const letters = words.join('').split('');
    const cons = letters.filter((c) => !'AEIOU'.includes(c)); const rest = [...cons, ...letters];
    const single = [words[0]?.[0], words[1]?.[0], ...rest].filter((c) => c && !reserved.includes(c));
    let tip = single.find((c) => !used.has(c));
    if (!tip) { const a = words[0]?.[0] || 'X'; tip = rest.map((c) => a + c).find((t) => !used.has(t)) || `${a}${out.size}`; }
    out.set(it.id, tip); used.add(tip);
  }
  return out;
}

const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform || '');

/** wires KeyTips on one ribbon element. `api`: { tabs(): [{ id, label, keytip?, el }], select(id), controls(): [{ id, label, el }], focusDocument } */
export function wireKeyTips(ribbon, api, { allowMac = false } = {}) {
  let active = null; // { level: 'tabs' | 'controls', map: Map(tip -> el), typed: '' }
  let layer = null; let altOnly = false;
  const visible = () => ribbon.getClientRects().length > 0 && (api.visible ? api.visible() : true);
  const clear = () => { layer?.remove(); layer = null; };
  const show = (entries, level) => {
    clear(); layer = document.createElement('div'); layer.className = 'rb-keytips'; layer.setAttribute('aria-hidden', 'true');
    const tips = assignKeyTips(entries); const map = new Map();
    for (const e of entries) {
      const tip = tips.get(e.id); map.set(tip, e);
      const r = e.el.getBoundingClientRect(); if (!r.width && !r.height) continue;
      const b = document.createElement('span'); b.className = 'rb-keytip'; b.textContent = tip; b.dataset.tip = tip;
      b.style.left = `${Math.round(r.left + r.width / 2)}px`; b.style.top = `${Math.round(r.bottom - 4)}px`; layer.append(b);
    }
    document.body.append(layer); active = { level, map, typed: '' };
  };
  const hide = () => { clear(); active = null; document.removeEventListener('mousedown', hide, true); };
  const open = () => {
    show(api.tabs().map((t) => ({ ...t, keytip: t.keytip || TAB_KEYS[t.id] })), 'tabs');
    document.addEventListener('mousedown', hide, true);
  };
  const pick = (e) => {
    const k = e.key;
    if (k === 'Escape' || k === 'Backspace') { e.preventDefault(); e.stopPropagation(); if (active.level === 'controls') open(); else { hide(); api.focusDocument?.(); } return; }
    if (k.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) { hide(); return; }
    e.preventDefault(); e.stopPropagation();
    const typed = active.typed + k.toUpperCase();
    const hits = [...active.map].filter(([t]) => t.startsWith(typed));
    if (!hits.length) return; // a letter that names nothing: keep waiting
    const exact = active.map.get(typed);
    if (!exact) { active.typed = typed; for (const b of layer.children) b.style.opacity = b.dataset.tip.startsWith(typed) ? '' : '0.25'; return; }
    if (active.level === 'tabs') {
      const id = exact.id; api.select(id);
      requestAnimationFrame(() => { const cs = api.controls(); if (cs.length) show(cs, 'controls'); else hide(); });
    } else { const el = exact.el; hide(); el.click?.(); }
  };
  const down = (e) => {
    if (e.key === 'Alt') { if (!e.repeat) altOnly = !e.ctrlKey && !e.metaKey && !e.shiftKey; return; }
    if (active) { pick(e); return; }
    altOnly = false;
  };
  const up = (e) => {
    if (e.key !== 'Alt') return;
    const go = altOnly; altOnly = false;
    if (!go || (isMac() && !allowMac) || !visible()) return;
    if (active) hide(); else { e.preventDefault(); open(); }
  };
  document.addEventListener('keydown', down, true); document.addEventListener('keyup', up, true);
  window.addEventListener('blur', hide);
  return { open, hide, get active() { return !!active; }, destroy() { hide(); document.removeEventListener('keydown', down, true); document.removeEventListener('keyup', up, true); window.removeEventListener('blur', hide); } };
}
