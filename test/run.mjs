// Runs every Folio test. Format tests are bundled because the cores import CSS-free browser modules.
//
// Sharding (CI): FOLIO_SHARD=2/12 runs the 2nd of 12 parts. Steps are packed by their measured duration
// (test/timings.json, longest first onto the least loaded part), so every part takes about the same time.
// A step missing from test/timings.json gets a default estimate; `node scripts/test-timings.mjs` refreshes the file
// from a CI run. FOLIO_SHARD unset runs all. FOLIO_LIST=1 prints the steps of the selected shard and exits (run it under xvfb-run to see the UI steps CI packs).
//
// Lanes: FOLIO_JOBS=2 runs two steps at a time. On Linux each step then gets its own network namespace (so two
// tests can use the same port) and each lane its own Xvfb display; without `unshare` it falls back to one at a time.
// Steps in EXCLUSIVE measure timings, so they run alone, before the others.
import * as esbuild from 'esbuild';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';

const display = process.env.FOLIO_SKIP_UI !== '1' && (process.platform !== 'linux' || process.env.DISPLAY);
const enabled = { always: true, ui: display, visual: display && process.platform === 'linux' };

// [file, optional argument, kind]. Kinds: always, ui (needs a display), visual (Linux with a display).
const KINDS = ['always', 'ui', 'visual'];
const RAW = [
  ['dist/test/formats.test.mjs'],
  ['dist/test/slides-template-import.test.mjs'],
  ['dist/test/board-corpus.test.mjs'],
  ['dist/test/board-layout.test.mjs'],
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
  ['test/projects.test.mjs'],
  ['test/chat-dictation.test.mjs'],
  ['test/chat-project-ui.test.mjs', 'ui'],
  ['test/chat-tasks.test.mjs'],
  ['test/chat-tasks-ui.test.mjs', 'ui'],
  ['test/chat-tools-ui.test.mjs', 'ui'],
  ['test/chat-ctools-ui.test.mjs', 'ui'],
  ['test/chat-project-art-ui.test.mjs', 'ui'],
  ['test/chat-branch-ui.test.mjs', 'ui'],
  ['test/chat-remote-mcp.test.mjs'],
  ['test/chat-mcp-ui.test.mjs', 'ui'],
  ['test/project-ui.test.mjs', 'ui'],
  ['test/assets.test.mjs'],
  ['test/duplicate.test.mjs'],
  ['test/i18n.test.mjs'],
  ['test/sheets-i18n.test.mjs'],
  ['test/dates.test.mjs'],
  ['test/bookmark.test.mjs'],
  ['test/gif.test.mjs'],
  ['test/escape.test.mjs'],
  ['test/innerhtml-safe.test.mjs'],
  ['test/gltf-check.test.mjs'],
  ['test/dead-exports.test.mjs'],
  ['test/capture.test.mjs'],
  ['test/capture-picker.test.mjs'],
  ['test/video-timeline.test.mjs'],
  ['test/slides-targets.test.mjs'],
  ['test/target-size.test.mjs'],
  ['test/no-silent-catch.test.mjs'],
  ['test/home-empty.test.mjs', 'ui'],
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
  ['test/events.test.mjs'],
  ['test/long-lines.test.mjs'],
  ['test/export-path.test.mjs'],
  ['test/network-switches.test.mjs'],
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
  ['test/slides-compress.test.mjs'],
  ['test/slides-painter.test.mjs'],
  ['test/slides-painter-ui.test.mjs', 'ui'],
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
  ['test/layout-bounds.test.mjs', 'ui'],
  ['test/board-draw.test.mjs', 'ui'],
  ['test/board-ink.test.mjs', 'ui'],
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
  ['test/sheets-grid-bounds.test.mjs', 'ui'],
  ['test/sheets-contextual-tabs.test.mjs', 'ui'],
  ['test/sheets-value-cache.test.mjs'],
  ['test/sheets-tabs.test.mjs', 'ui'],
  ['test/sheets-keys.test.mjs', 'ui'],
  ['test/board-diagram-core.test.mjs'],
  ['test/board-convert.test.mjs'],
  ['test/board-plantuml.test.mjs'],
  ['test/chat-artifact.test.mjs'],
  ['test/chat-archive.test.mjs', 'ui'],
  ['test/board-diagram.test.mjs', 'ui'],
  ['test/board-excalidraw.test.mjs', 'ui'],
  ['test/insert.test.mjs', 'ui'],
  ['test/format.test.mjs', 'ui'],
  ['test/design.test.mjs', 'ui'],
  ['test/manage.test.mjs', 'ui'],
  ['test/chat-ui.test.mjs', 'ui'],
  ['test/chat-errors.test.mjs', 'ui'],
  ['test/chat-ask-ui.test.mjs', 'ui'],
  ['test/chat-context-ui.test.mjs', 'ui'],
  ['test/chat-models-ui.test.mjs', 'ui'],
  ['test/chat-panel-ui.test.mjs', 'ui'],
  ['test/chat-attach-ui.test.mjs', 'ui'],
  ['test/chat-web.test.mjs'],
  ['test/chat-limits.test.mjs'],
  ['test/chat-attach.test.mjs'],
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
  ['test/home-ui.test.mjs', 'ui'],
  ['test/home-core.test.mjs'],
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
  ['test/shell-narrow-ui.test.mjs', 'ui'],
  ['test/find-keys-ui.test.mjs', 'ui'],
  ['test/toast-stack-ui.test.mjs', 'ui'],
  ['test/board-narrow-ui.test.mjs', 'ui'],
  ['test/help-ui.test.mjs', 'ui'],
  ['test/reactions-ui.test.mjs', 'ui'],
  ['test/git-history-ui.test.mjs', 'ui'],
  ['test/smartart.test.mjs', 'ui'],
  ['test/templates.test.mjs', 'ui'],
  ['test/interop.test.mjs', 'ui'],
  ['test/charts-ui.test.mjs', 'ui'],
  ['test/charts-pptx.test.mjs', 'ui'],
  ['test/slides-fidelity.test.mjs', 'ui'],
  ['test/slides-visual-ui.test.mjs', 'ui'],
  ['test/ribbon-tabs-ui.test.mjs', 'ui'],
  ['test/ribbon.test.mjs'],
  ['test/ribbon-ui.test.mjs', 'ui'],
  ['test/motion.test.mjs', 'ui'],
  ['test/slides-tables.test.mjs'],
  ['test/slides-album.test.mjs'],
  ['test/slides-album-ui.test.mjs', 'ui'],
  ['test/slides-ink.test.mjs'],
  ['test/slides-ink-ui.test.mjs', 'ui'],
  ['test/slides-compare.test.mjs'],
  ['test/slides-compare-ui.test.mjs', 'ui'],
  ['test/slides-fonts.test.mjs'],
  ['test/slides-fonts-ui.test.mjs', 'ui'],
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
  ['test/search-board-preview.test.mjs', 'ui'],
  ['test/embed-preview.test.mjs', 'ui'],
  ['test/smoke.test.mjs', 'ui'],
];
// ['file', 'kind'] and ['file', 'argument', 'kind'] both work; every step becomes [file, argument | undefined, kind]
const STEPS = RAW.map(([f, a, k]) => (k === undefined && KINDS.includes(a) && a !== 'always' ? [f, undefined, a] : [f, a, k ?? 'always']));

// perf and visual measure; reminders-ui keeps the CPU busy enough to make a neighbour's fixed waits fail (seen twice
// with turn-into-page-ui).
const EXCLUSIVE = new Set(['test/perf-budget.test.mjs', 'test/perf.test.mjs', 'test/visual.test.mjs', 'test/reminders-ui.test.mjs']);
const keyOf = ([f, a]) => (a ? `${f} ${a}` : f);
const TIMINGS = (() => { try { return JSON.parse(fs.readFileSync(new URL('./timings.json', import.meta.url), 'utf8')); } catch { return {}; } })();
const estimate = (s) => TIMINGS[keyOf(s)] ?? (s[2] === 'always' ? 5 : 30);

const [shard, shards] = (process.env.FOLIO_SHARD || '1/1').split('/').map(Number);
if (!(Number.isInteger(shard) && Number.isInteger(shards) && shards >= 1 && shard >= 1 && shard <= shards)) throw new Error(`FOLIO_SHARD must look like 2/4, got ${process.env.FOLIO_SHARD}`);
let jobs = Math.max(1, Number(process.env.FOLIO_JOBS) || 1);

// Longest first onto the least loaded shard. An exclusive step holds the whole machine, so it weighs `jobs` times more.
// Deterministic: every shard computes the same packing from the same list and timings.
const weight = (s) => estimate(s) * (EXCLUSIVE.has(s[0]) ? jobs : 1);
const runnable = STEPS.filter((s) => enabled[s[2]]);
const load = Array(shards).fill(0), parts = Array.from({ length: shards }, () => []);
for (const s of [...runnable].sort((a, b) => weight(b) - weight(a) || keyOf(a).localeCompare(keyOf(b)))) {
  const p = load.indexOf(Math.min(...load)); load[p] += weight(s); parts[p].push(s);
}
const mine = parts[shard - 1];
if (process.env.FOLIO_LIST === '1') { for (const s of mine) console.log(keyOf(s), s[2], `~${estimate(s)}s`); console.log(`~${Math.round(load[shard - 1] / jobs)}s with ${jobs} lane(s)`); process.exit(0); }

if (mine.some(([f]) => f.startsWith('dist/test/'))) {
  await esbuild.build({ entryPoints: ['test/formats.test.mjs', 'test/slides-template-import.test.mjs', 'test/board-corpus.test.mjs', 'test/board-layout.test.mjs', 'test/mcp-gating.test.mjs', 'test/sheets.test.mjs', 'test/fql.test.mjs', 'test/sheets-engine.test.mjs'], alias: { jquery: './src/sheets/core/jquery-lite.cjs' }, bundle: true, platform: 'node', format: 'esm', outdir: 'dist/test', outExtension: { '.js': '.mjs' }, logLevel: 'error', loader: { '.md': 'text' }, banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" } });
}
const skipped = STEPS.length - runnable.length;
if (shards > 1) console.log(`shard ${shard}/${shards}: ${mine.length} of ${runnable.length} steps, ~${Math.round(load[shard - 1] / jobs)}s estimated with ${jobs} lane(s)`);

// Isolation for parallel lanes (Linux): a user + network namespace per step, its own loopback, so fixed ports never clash.
let isolate = false;
if (jobs > 1) {
  isolate = process.platform === 'linux' && spawnSync('unshare', ['-rn', 'sh', '-c', 'ip link set lo up'], { stdio: 'ignore' }).status === 0;
  if (!isolate) { console.log('FOLIO_JOBS ignored: parallel steps need Linux with `unshare -rn` and `ip`, so steps run one at a time'); jobs = 1; }
}
// Electron fetches its binary on first use; do it here, outside the namespaces, which have no network.
if (isolate && enabled.ui) execFileSync(process.execPath, ['-e', "require('electron')"], { stdio: 'inherit' });
// One Xvfb per lane, so windows of different tests never share focus or a screen. `-displayfd` lets Xvfb pick a free
// display and print its number once it is accepting connections, so lanes never collide with another X server.
const servers = [];
const displays = [];
function startXvfb() {
  return new Promise((resolve, reject) => {
    const x = spawn('Xvfb', ['-displayfd', '1', '-screen', '0', '1280x1024x24', '-nolisten', 'tcp'], { stdio: ['ignore', 'pipe', 'ignore'] });
    servers.push(x);
    let out = '';
    const timer = setTimeout(() => reject(new Error('Xvfb did not report a display within 10 s')), 10000);
    x.stdout.on('data', (b) => { out += b; if (out.includes('\n')) { clearTimeout(timer); resolve(`:${out.trim()}`); } });
    x.on('error', (e) => { clearTimeout(timer); reject(e); });
    x.on('exit', (code) => { clearTimeout(timer); reject(new Error(`Xvfb exited (${code}) before reporting a display`)); });
  });
}
if (jobs > 1 && enabled.ui && process.platform === 'linux') {
  for (let l = 0; l < jobs; l++) displays.push(await startXvfb());
}
const stopServers = () => { for (const s of servers) s.kill(); };
process.on('exit', stopServers);

const timings = {};
const failed = [];
function runStep(s, lane) {
  const [f, a] = s, args = [f, ...(a ? [a] : [])];
  const env = { ...process.env, ...(displays[lane] ? { DISPLAY: displays[lane] } : {}) };
  // Inside the namespace the system D-Bus cannot authenticate the mapped root user and Electron waits for its reply
  // timeout at start-up, which made fixed-wait UI tests fail: point both buses nowhere, so they fail at once.
  if (isolate) Object.assign(env, { DBUS_SESSION_BUS_ADDRESS: 'disabled:', DBUS_SYSTEM_BUS_ADDRESS: 'unix:path=/nonexistent/folio-test-bus' });
  const [cmd, argv] = isolate ? ['unshare', ['-rn', 'sh', '-c', 'ip link set lo up && exec "$@"', 'sh', process.execPath, ...args]] : [process.execPath, args];
  const t0 = Date.now();
  return new Promise((resolve) => {
    const child = spawn(cmd, argv, { env, stdio: jobs > 1 ? ['ignore', 'pipe', 'pipe'] : 'inherit' });
    let out = '';
    if (jobs > 1) { child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (out += d)); }
    child.on('close', (code, signal) => {
      const secs = (Date.now() - t0) / 1000; timings[keyOf(s)] = Math.round(secs * 10) / 10;
      const ok = code === 0;
      if (!ok) failed.push(keyOf(s));
      if (jobs > 1) process.stdout.write(`\n── ${keyOf(s)} (${secs.toFixed(1)} s${ok ? '' : `, FAILED ${signal || code}`})\n${out}`);
      else if (!ok) console.log(`\n${keyOf(s)} FAILED (${signal || code})`);
      resolve();
    });
  });
}
const t0 = Date.now();
const exclusive = mine.filter(([f]) => EXCLUSIVE.has(f)), rest = mine.filter(([f]) => !EXCLUSIVE.has(f));
for (const s of exclusive) await runStep(s, 0);
const queue = [...rest].sort((a, b) => estimate(b) - estimate(a));
await Promise.all(Array.from({ length: Math.min(jobs, queue.length) }, async (_, lane) => { while (queue.length) await runStep(queue.shift(), lane); }));
stopServers();

console.log(`\nFOLIO_TIMINGS ${JSON.stringify(timings)}`);
console.log(`${mine.length - failed.length} of ${mine.length} steps passed in ${((Date.now() - t0) / 1000).toFixed(1)} s${shards > 1 ? ` (shard ${shard}/${shards})` : ''}`);
if (skipped) console.log(`${skipped} UI test(s) skipped (no display; run under xvfb-run)`);
if (failed.length) { console.log(`failed: ${failed.join(', ')}`); process.exit(1); }
