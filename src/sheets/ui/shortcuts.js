// Folio Sheets — Excel keyboard shortcuts Univer does not ship. Univer already handles Ctrl+C/X/V/Z/Y, B/I/U, A, the arrows and
// Ctrl+arrow, F2, Enter, Tab and Esc; these are the ones it lacks. `shortcutFor` is pure (tested); `bindShortcuts` attaches it to the grid.
/** the action for a key press on the grid, or null. `mod`: Ctrl on Windows and Linux, Cmd on macOS */
export function shortcutFor(e, mac = false) {
  const mod = mac ? e.metaKey : e.ctrlKey;
  if (mod && !e.altKey && !e.shiftKey && e.code === 'KeyT') return 'table'; // Excel: Ctrl+T (Ctrl+L is the app's checklist accelerator)
  // the typed character, not the key's place: on an Italian keyboard ; is Shift+comma, : is Shift+full stop and = is Shift+0
  const k = e.key;
  if (mod && !e.altKey && (k === ';' || (k !== ':' && e.code === 'Semicolon' && !e.shiftKey))) return 'date'; // Ctrl+;
  if (mod && !e.altKey && (k === ':' || (k !== ';' && e.code === 'Semicolon' && e.shiftKey))) return 'time'; // Ctrl+: (Ctrl+Shift+;)
  if (e.altKey && !mod && (k === '=' || (!e.shiftKey && e.code === 'Equal'))) return 'autosum'; // Alt+= (Alt changes the character on a Mac: the key's place is the fallback)
  return null;
}
// a contenteditable that is not Univer's own cell editor (the sheet tab being renamed) keeps its keys
const inOtherEditable = (t) => { const ce = t.closest?.('[contenteditable]:not([contenteditable="false"])'); return !!ce && !ce.closest('[data-u-comp="editor"]'); };
const pad = (n) => String(n).padStart(2, '0');
export const todayText = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const nowText = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** run the shortcuts on `gridEl` while no cell is being edited (a cell editor keeps its own keys) */
export function bindShortcuts(gridEl, { run, isEditing, activeCell, autoSum, onUse, mac = false }) {
  const on = (e) => {
    if (e.isComposing || !gridEl.contains(e.target) || e.target.closest?.('input, textarea, select') || inOtherEditable(e.target) || isEditing()) return; // the address box and other inputs keep their keys
    const a = shortcutFor(e, mac); if (!a) return;
    e.preventDefault(); e.stopImmediatePropagation(); onUse?.();
    if (a === 'table') run('x:asTable');
    else if (a === 'autosum') autoSum('SUM');
    else activeCell()?.setValue(a === 'date' ? todayText() : nowText()); // the active cell only, as Excel does
  };
  // on the window, in the capture phase: Univer's own key handling (it owns Alt+= and stops the event) must not get there first
  window.addEventListener('keydown', on, true);
  return () => window.removeEventListener('keydown', on, true);
}
