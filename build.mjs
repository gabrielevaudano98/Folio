import * as esbuild from 'esbuild';
import fs from 'node:fs';
const watch = process.argv.includes('--watch');
fs.rmSync('dist', { recursive: true, force: true });
fs.mkdirSync('dist/renderer', { recursive: true });
fs.copyFileSync('src/renderer/index.html', 'dist/renderer/index.html');
fs.copyFileSync('src/main/preload.cjs', 'dist/preload.cjs');
fs.copyFileSync('build/icon.png', 'dist/tray.png'); // the tray icon of Keep running for reminders (background.js)
fs.copyFileSync('src/renderer/meeting-worklet.js', 'dist/renderer/meeting-worklet.js');
fs.copyFileSync('src/renderer/meeting-widget.html', 'dist/renderer/meeting-widget.html'); // the floating meeting controller's page
fs.copyFileSync('src/main/meeting/widget-preload.cjs', 'dist/widget-preload.cjs');
fs.copyFileSync('src/renderer/capture-picker.html', 'dist/renderer/capture-picker.html'); // the capture picker's page (a window of its own, owned by main)
fs.copyFileSync('src/main/capture-picker-preload.cjs', 'dist/capture-picker-preload.cjs');
fs.copyFileSync('src/renderer/video-render.html', 'dist/renderer/video-render.html'); // the hidden window that draws and encodes a deck as video
fs.copyFileSync('src/main/video-preload.cjs', 'dist/video-preload.cjs');
// Excalidraw's own fonts, read from dist/renderer/excalidraw/fonts at run time (EXCALIDRAW_ASSET_PATH, board-excalidraw.js); the large CJK face is left out
fs.cpSync('node_modules/@excalidraw/excalidraw/dist/prod/fonts', 'dist/renderer/excalidraw/fonts', { recursive: true, filter: (src) => !/[\\/]Xiaolai([\\/]|$)/.test(src) });
fs.copyFileSync('node_modules/@jitl/quickjs-wasmfile-release-sync/dist/emscripten-module.wasm', 'dist/quickjs.wasm'); // Folio Sheets' script sandbox
// `jquery` → jquery-lite.cjs: pivottable's computations need its helpers, not a DOM (src/sheets/core/jquery-lite.cjs)
const common = { alias: { jquery: './src/sheets/core/jquery-lite.cjs' }, bundle: true, minify: !watch && !process.env.FOLIO_NOMINIFY, sourcemap: watch, logLevel: 'info', legalComments: 'none' };
const banner = { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" };
await Promise.all([
  esbuild.build({ ...common, entryPoints: ['src/main/boot.js'], outfile: 'dist/main.mjs', platform: 'node', format: 'esm', target: 'node22', external: ['electron', 'fsevents'], banner, loader: { '.md': 'text' } }),
  esbuild.build({ ...common, entryPoints: ['src/main/dev-shot.js'], outfile: 'dist/dev-shot.mjs', platform: 'node', format: 'esm', target: 'node22', external: ['electron'] }),
  esbuild.build({ ...common, entryPoints: ['src/main/meeting/asr-worker.js'], outfile: 'dist/meeting-asr.cjs', platform: 'node', format: 'cjs', target: 'node22' }),
  esbuild.build({ ...common, entryPoints: ['src/sheets/engine/worker.js'], outfile: 'dist/sheets-engine.cjs', platform: 'node', format: 'cjs', target: 'node22', loader: { '.md': 'text' }, define: { 'import.meta.url': '__importMetaUrl' }, banner: { js: "const __importMetaUrl = require('node:url').pathToFileURL(__filename).href;" } }),
  esbuild.build({ ...common, entryPoints: ['src/main/matting-worker.js'], outfile: 'dist/matting-worker.cjs', platform: 'node', format: 'cjs', target: 'node22' }),
  esbuild.build({ ...common, entryPoints: { 'sheets-formula-worker': 'src/sheets/ui/formula-worker.js' }, outdir: 'dist/renderer', platform: 'browser', format: 'iife', target: 'chrome130' }), // Folio Sheets' formula engine off the window's thread
  esbuild.build({ ...common, entryPoints: { 'sheets-univer': 'src/sheets/ui/sheets.css' }, outdir: 'dist/renderer', loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file', '.svg': 'dataurl', '.png': 'dataurl', '.gif': 'dataurl' }, assetNames: 'fonts/[name]-[hash]', legalComments: 'inline' }),
  esbuild.build({ ...common, entryPoints: { excalidraw: 'node_modules/@excalidraw/excalidraw/dist/prod/index.css' }, outdir: 'dist/renderer', loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file' }, assetNames: 'fonts/[name]-[hash]', legalComments: 'inline' }), // the Excalidraw editor's stylesheet (a file of its own, loaded with the editor)
  esbuild.build({ ...common, entryPoints: ['src/sheets/cli.js'], outfile: 'dist/folio-sheets.mjs', platform: 'node', format: 'esm', target: 'node22', banner, external: ['puppeteer-core'], loader: { '.md': 'text' } }),
  esbuild.build({ ...common, entryPoints: ['src/mcp/stdio.js'], outfile: 'dist/mcp-stdio.mjs', platform: 'node', format: 'esm', target: 'node22', banner, loader: { '.md': 'text' } }),
  esbuild.build({ ...common, entryPoints: ['src/renderer/app.js'], outdir: 'dist/renderer', platform: 'browser', format: 'esm', splitting: true, target: 'chrome130', loader: { '.css': 'text', '.md': 'text' }, chunkNames: 'chunks/[name]-[hash]', define: { 'process.env.NODE_ENV': '"production"', 'process.env.IS_PREACT': '"false"' } }),
  esbuild.build({ ...common, entryPoints: { 'video-render': 'src/renderer/video-render.js' }, outdir: 'dist/renderer', platform: 'browser', format: 'iife', target: 'chrome130' }), // read only by the video export's window, never by the app
  esbuild.build({ ...common, entryPoints: { 'meeting-widget': 'src/renderer/meeting-widget.js' }, outdir: 'dist/renderer', platform: 'browser', format: 'iife', target: 'chrome130' }),
  esbuild.build({ ...common, entryPoints: { 'meeting-widget': 'src/renderer/meeting-widget.css' }, outdir: 'dist/renderer', legalComments: 'inline' }),
  esbuild.build({ ...common, entryPoints: { 'capture-picker': 'src/renderer/capture-picker.js' }, outdir: 'dist/renderer', platform: 'browser', format: 'iife', target: 'chrome130' }),
  esbuild.build({ ...common, entryPoints: { 'capture-picker': 'src/renderer/capture-picker.css' }, outdir: 'dist/renderer', legalComments: 'inline' }),
  esbuild.build({ ...common, entryPoints: { app: 'src/renderer/styles.css' }, outdir: 'dist/renderer', loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file' }, assetNames: 'fonts/[name]-[hash]', legalComments: 'inline' }),
]);
