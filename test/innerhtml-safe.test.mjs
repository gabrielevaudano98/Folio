// A new unescaped ${…} in innerHTML / insertAdjacentHTML must not slip in (#556).
// scripts/unsafe-html.mjs flags every interpolation it cannot prove safe (escaped, numeric, an icon,
// or a map/join of those). Most of the remaining ones are strings that a helper builds and escapes itself,
// which a static scan cannot see. BASELINE is the reviewed count per file: it may only go down.
// When you lower a count by escaping or rewriting, lower the number here too.
import assert from 'node:assert/strict';
import { unsafeHtml } from '../scripts/unsafe-html.mjs';

const BASELINE = {
  'src/renderer/app.js': 57,
  'src/renderer/board-diagram.js': 1,
  'src/renderer/board.js': 58,
  'src/renderer/capture-picker.js': 1,
  'src/renderer/chat-panel.js': 1,
  'src/renderer/chat.js': 32,
  'src/renderer/history-view.js': 11,
  'src/renderer/home.js': 7,
  'src/renderer/markdown.js': 2,
  'src/renderer/meeting-widget.js': 1,
  'src/renderer/meeting.js': 2,
  'src/renderer/page-appearance-ui.js': 3,
  'src/renderer/page-blocks.js': 1,
  'src/renderer/page-date-ui.js': 4,
  'src/renderer/page-find.js': 3,
  'src/renderer/page-icon.js': 2,
  'src/renderer/page-paste.js': 2,
  'src/renderer/page-props-ui.js': 3,
  'src/renderer/page-review.js': 6,
  'src/renderer/page-table.js': 5,
  'src/renderer/page-ui.js': 7,
  'src/renderer/refs.js': 4,
  'src/renderer/rich-code.js': 3,
  'src/renderer/rich-parts.js': 10,
  'src/renderer/rich.js': 22,
  'src/renderer/search-window.js': 3,
  'src/renderer/settings-view.js': 2,
  'src/renderer/sheets-components.js': 2,
  'src/renderer/slides-anim-pane.js': 3,
  'src/renderer/slides-icons.js': 1,
  'src/renderer/slides-merge.js': 1,
  'src/renderer/slides-model-ui.js': 2,
  'src/renderer/slides-present.js': 1,
  'src/renderer/slides-presenter.js': 5,
  'src/renderer/slides-rulers.js': 4,
  'src/renderer/slides-video.js': 2,
  'src/renderer/slides.js': 44,
  'src/renderer/template-gallery.js': 12,
  'src/renderer/video-render.js': 1,
  'src/sheets/ui/panels/kit.js': 2,
  'src/sheets/ui/surface.js': 1,
};

const now = {};
for (const x of unsafeHtml()) (now[x.file] ||= []).push(x);
const bad = [];
for (const [file, list] of Object.entries(now)) {
  const allowed = BASELINE[file] || 0;
  if (list.length > allowed) bad.push(`${file}: ${list.length} unescaped interpolations, ${allowed} allowed\n` + list.map((x) => `    line ${x.line}: ${x.expr}`).join('\n'));
}
assert.deepEqual(bad, [], 'wrap new interpolations in esc(), or build them with a helper that escapes:\n' + bad.join('\n'));
const stale = Object.keys(BASELINE).filter((f) => (now[f]?.length || 0) < BASELINE[f]);
assert.deepEqual(stale, [], 'lower BASELINE for: ' + stale.join(', '));
console.log('  ✓ no new unescaped interpolation reaches innerHTML (' + Object.values(now).reduce((a, l) => a + l.length, 0) + ' reviewed)');
