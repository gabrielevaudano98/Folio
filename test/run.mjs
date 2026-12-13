// Runs every Folio test. Format tests are bundled because the cores import CSS-free browser modules.
//
// Sharding (CI): FOLIO_SHARD=2/4 runs every 4th step starting at the 2nd, so four machines share the suite.
// Steps are dealt out round-robin, which mixes the slow UI tests with the fast ones. FOLIO_SHARD unset runs all.
// FOLIO_LIST=1 prints the steps of the selected shard and exits.
import * as esbuild from 'esbuild';
import { execFileSync } from 'node:child_process';

const display = process.env.FOLIO_SKIP_UI !== '1' && (process.platform !== 'linux' || process.env.DISPLAY);
const enabled = { always: true, ui: display, visual: display && process.platform === 'linux' };

// [file, optional argument, kind]. Kinds: always, ui (needs a display), visual (Linux with a display).
const KINDS = ['always', 'ui', 'visual'];
const RAW = [
  ['dist/test/formats.test.mjs'],
  ['dist/test/board-corpus.test.mjs'],
  ['dist/test/sheets.test.mjs'],
  ['dist/test/fql.test.mjs'],
  ['dist/test/sheets-engine.test.mjs'],
  ['test/sheets-formula-cache.test.mjs'],
  ['test/sheets-charts.test.mjs'],
  ['test/sheets-preview.test.mjs'],
  ['test/pagetools.test.mjs'],
  ['test/ai-requests.test.mjs'],
  ['test/board-sheet-tools.test.mjs'],
  ['test/folio-cli.test.mjs'],
  ['test/ai-hunks.test.mjs'],
  ['test/mcp.test.mjs'],
  ['dist/test/mcp-gating.test.mjs'],
  ['test/history.test.mjs'],
  ['test/assets.test.mjs'],
  ['test/duplicate.test.mjs'],
  ['test/i18n.test.mjs'],
  ['test/sheets-i18n.test.mjs'],
  ['test/dates.test.mjs'],
  ['test/bookmark.test.mjs'],
  ['test/gif.test.mjs'],
  ['test/gltf-check.test.mjs'],
  ['test/capture.test.mjs'],
  ['test/capture-picker.test.mjs'],
  ['test/video-timeline.test.mjs'],
  ['test/slides-targets.test.mjs'],
  ['test/video-export.test.mjs'],
  ['test/importers.test.mjs'],
  ['test/background.test.mjs'],
  ['test/search.test.mjs'],
  ['test/reminders.test.mjs'],
  ['test/git-log.test.mjs'],
  ['test/security.test.mjs'],
  ['scripts/docs-reference.mjs', '--check'],
  ['test/docs-map.test.mjs'],
  ['test/atomic.test.mjs'],
  ['test/export-path.test.mjs'],
  ['test/tokens.test.mjs'],
  ['test/features.test.mjs'],
  ['test/updater.test.mjs'],
  ['test/mic-watch.test.mjs'],
  ['test/meeting-widget.test.mjs'],
  ['test/meeting-assistant.test.mjs'],
  ['test/threads.test.mjs'],
  ['test/captions.test.mjs'],
  ['test/chat.test.mjs'],
  ['test/chat-context.test.mjs'],
  ['test/chat-ask.test.mjs'],
  ['test/write-ai.test.mjs'],
  ['test/chat-plan.test.mjs'],
  ['test/chat-local.test.mjs'],
  ['test/matting.test.mjs'],
  ['test/meeting.test.mjs'],
  ['test/stdio-binary.test.mjs', 'ui'],
  ['test/canvas.test.mjs', 'ui'],
  ['test/arrange.test.mjs', 'ui'],
  ['test/text.test.mjs', 'ui'],
  ['test/slide-links.test.mjs', 'ui'],
  ['test/presenter.test.mjs', 'ui'],
  ['test/captions-ui.test.mjs', 'ui'],
  ['test/a11y-canvas.test.mjs', 'ui'],
  ['test/a11y-board-sheet.test.mjs', 'ui'],
  ['test/board-draw.test.mjs', 'ui'],
  ['test/board-waypoints.test.mjs', 'ui'],
  ['test/board-guides-keys.test.mjs', 'ui'],
  ['test/board-pages.test.mjs', 'ui'],
  ['test/perf-budget.test.mjs', 'ui'],
  ['test/perf.test.mjs', 'ui'],
  ['test/visual.test.mjs', 'visual'],
  ['test/sync.test.mjs', 'ui'],
  ['test/sheets-ui.test.mjs', 'ui'],
  ['test/sheets-components-ui.test.mjs', 'ui'],
  ['test/sheets-tab-switch.test.mjs', 'ui'],
  ['test/sheets-value-cache.test.mjs'],
  ['test/sheets-tabs.test.mjs', 'ui'],
  ['test/insert.test.mjs', 'ui'],
  ['test/format.test.mjs', 'ui'],
  ['test/design.test.mjs', 'ui'],
  ['test/manage.test.mjs', 'ui'],
  ['test/chat-ui.test.mjs', 'ui'],
  ['test/chat-ask-ui.test.mjs', 'ui'],
  ['test/write-ai-ui.test.mjs', 'ui'],
  ['test/tab-switch-save.test.mjs', 'ui'],
  ['test/ai-review-ui.test.mjs', 'ui'],
  ['test/pages.test.mjs', 'ui'],
  ['test/assets-ui.test.mjs', 'ui'],
  ['test/chips-ui.test.mjs', 'ui'],
  ['test/dates-ui.test.mjs', 'ui'],
  ['test/reminders-ui.test.mjs', 'ui'],
  ['test/reminders-missed-ui.test.mjs', 'ui'],
  ['test/favorites-ui.test.mjs', 'ui'],
  ['test/settings-ui.test.mjs', 'ui'],
  ['test/turn-into-page-ui.test.mjs', 'ui'],
  ['test/nest-ui.test.mjs', 'ui'],
  ['test/media-options-ui.test.mjs', 'ui'],
  ['test/slides-export-ui.test.mjs', 'ui'],
  ['test/slides-3d-ui.test.mjs', 'ui'],
  ['test/slides-capture-ui.test.mjs', 'ui'],
  ['test/slides-video-ui.test.mjs', 'ui'],
  ['test/page-head-ui.test.mjs', 'ui'],
  ['test/bulk-ui.test.mjs', 'ui'],
  ['test/import-ui.test.mjs', 'ui'],
  ['test/file-drop-ui.test.mjs', 'ui'],
  ['test/blocks-ui.test.mjs', 'ui'],
  ['test/appearance-ui.test.mjs', 'ui'],
  ['test/appearance-defaults-ui.test.mjs', 'ui'],
  ['test/turn-ui.test.mjs', 'ui'],
  ['test/lock-ui.test.mjs', 'ui'],
  ['test/mcp-lock-app.test.mjs', 'ui'],
  ['test/toggle-title-ui.test.mjs', 'ui'],
  ['test/search-filters-ui.test.mjs', 'ui'],
  ['test/tables-ui.test.mjs', 'ui'],
  ['test/embed-ui.test.mjs', 'ui'],
  ['test/review-ui.test.mjs', 'ui'],
  ['test/comments-ui.test.mjs', 'ui'],
  ['test/a11y-ui.test.mjs', 'ui'],
  ['test/help-ui.test.mjs', 'ui'],
  ['test/reactions-ui.test.mjs', 'ui'],
  ['test/git-history-ui.test.mjs', 'ui'],
  ['test/smartart.test.mjs', 'ui'],
  ['test/templates.test.mjs', 'ui'],
  ['test/interop.test.mjs', 'ui'],
  ['test/charts-ui.test.mjs', 'ui'],
  ['test/charts-pptx.test.mjs', 'ui'],
  ['test/motion.test.mjs', 'ui'],
  ['test/builds.test.mjs', 'ui'],
  ['test/rulers.test.mjs', 'ui'],
  ['test/wordart.test.mjs', 'ui'],
  ['test/links.test.mjs', 'ui'],
  ['test/undo.test.mjs', 'ui'],
  ['test/save-fail-ui.test.mjs', 'ui'],
  ['test/security-app.test.mjs', 'ui'],
  ['test/remote-images.test.mjs', 'ui'],
  ['test/export-remote.test.mjs', 'ui'],
  ['test/page-actions-ui.test.mjs', 'ui'],
  ['test/quickwins-ui.test.mjs', 'ui'],
  ['test/search-ui.test.mjs', 'ui'],
  ['test/smoke.test.mjs', 'ui'],
];
// ['file', 'kind'] and ['file', 'argument', 'kind'] both work; every step becomes [file, argument | undefined, kind]
const STEPS = RAW.map(([f, a, k]) => (k === undefined && KINDS.includes(a) && a !== 'always' ? [f, undefined, a] : [f, a, k ?? 'always']));

const [shard, shards] = (process.env.FOLIO_SHARD || '1/1').split('/').map(Number);
if (!(Number.isInteger(shard) && Number.isInteger(shards) && shards >= 1 && shard >= 1 && shard <= shards)) throw new Error(`FOLIO_SHARD must look like 2/4, got ${process.env.FOLIO_SHARD}`);
const mine = STEPS.map((s, i) => [s, i]).filter(([, i]) => i % shards === shard - 1).map(([s]) => s);
if (process.env.FOLIO_LIST === '1') { for (const [f, a = '', k = ''] of mine) console.log(f, a, k); process.exit(0); }

const run = (f, ...args) => execFileSync(process.execPath, [f, ...args], { stdio: 'inherit' });
if (mine.some(([f]) => f.startsWith('dist/test/'))) {
  await esbuild.build({ entryPoints: ['test/formats.test.mjs', 'test/board-corpus.test.mjs', 'test/mcp-gating.test.mjs', 'test/sheets.test.mjs', 'test/fql.test.mjs', 'test/sheets-engine.test.mjs'], alias: { jquery: './src/sheets/core/jquery-lite.cjs' }, bundle: true, platform: 'node', format: 'esm', outdir: 'dist/test', outExtension: { '.js': '.mjs' }, logLevel: 'error', loader: { '.md': 'text' }, banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" } });
}
if (shards > 1) console.log(`shard ${shard}/${shards}: ${mine.length} of ${STEPS.length} steps`);
let skipped = 0;
for (const [f, a, kind = 'always'] of mine) {
  if (!enabled[kind]) { skipped++; continue; }
  run(f, ...(a ? [a] : []));
}
if (skipped) console.log(`\n${skipped} UI test(s) skipped (no display; run under xvfb-run)`);
