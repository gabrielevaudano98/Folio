// One rule for find (#514): Ctrl/Cmd+F finds in the document, Ctrl/Cmd+Shift+F is "Search all notes" in every document type.
// The menu accelerator only fires when the page leaves the key alone, so no surface may cancel Ctrl+Shift+F; the board opens
// its own find box on Ctrl+F only.
import assert from 'node:assert/strict';
import { workspace, runApp, open, log, step, errors } from './harness.mjs';

const w = workspace('find-keys', 47655);
// a Ctrl+Shift+F on what has focus (or the surface itself): was it left alone (not cancelled)?
const probe = (surf) => log(`(() => { const t = document.querySelector('${surf}') ; const el = document.activeElement && t.contains(document.activeElement) ? document.activeElement : (t.querySelector('[tabindex]:not([tabindex="-1"]), canvas, .ProseMirror, textarea') || t); el.focus?.(); const e = new KeyboardEvent('keydown', { key: 'F', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }); el.dispatchEvent(e); return !e.defaultPrevented; })()`);
const r = await runApp(w, [{ size: [1400, 900], wait: 1200 },
  open('System.board.md'), step("document.querySelector('.surface-board .bd-canvas').focus()", 200), probe('.surface-board'), // 0
  log("(() => { const c = document.querySelector('.surface-board .bd-canvas'); const e = new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true }); c.dispatchEvent(e); return [e.defaultPrevented, !document.querySelector('.surface-board .bd-find').hidden]; })()"), // 1
  open('Pitch.slides.md'), probe('.surface-slides'), // 2
  open('Budget.sheet.md'), { js: '1', wait: 1500 }, probe('.surface-sheet'), // 3
  open('Roadmap.md'), probe('#pane-rich'), // 4
  errors]);
const j = r.js; assert.equal(j.length, 6, r.log.slice(-1200));
assert.equal(j[0], true); assert.deepEqual(j[1], [true, true]);
console.log('  ✓ board: Ctrl+F opens "Find on board", Ctrl+Shift+F is left to Search all notes');
assert.equal(j[2], true); assert.equal(j[3], true); assert.equal(j[4], true);
console.log('  ✓ slides, sheets and pages leave Ctrl+Shift+F to Search all notes');
assert.deepEqual(j[5], []);
