// Folio Sheets — Univer in the window. Univer draws the grid, the formula bar, the sheet bar, menus and panels;
// Folio draws the ribbon around it (ribbon.js), so Univer's own header and toolbar are off.
// The theme is read from Folio's design tokens at start, so the grid follows tokens.css (grey, chroma 0) and dark mode.
import { tuneFormulaCache } from '../core/formula-cache.js';
import { enableIncrementalRecalc } from '../core/formula-incremental.js';
import { Univer, LocaleType, mergeLocales, UniverInstanceType, ICommandService, IContextService } from '@univerjs/core';
import { defaultTheme } from '@univerjs/themes';
import { UniverRenderEnginePlugin, IRenderManagerService } from '@univerjs/engine-render';
import { UniverFormulaEnginePlugin } from '@univerjs/engine-formula';
import { UniverUIPlugin } from '@univerjs/ui';
import { UniverDocsPlugin } from '@univerjs/docs';
import { UniverDocsUIPlugin } from '@univerjs/docs-ui';
import { UniverSheetsPlugin } from '@univerjs/sheets';
import { UniverSheetsUIPlugin } from '@univerjs/sheets-ui';
import { UniverSheetsFormulaPlugin } from '@univerjs/sheets-formula';
import { UniverSheetsFormulaUIPlugin } from '@univerjs/sheets-formula-ui';
import { UniverSheetsNumfmtPlugin } from '@univerjs/sheets-numfmt';
import { UniverSheetsNumfmtUIPlugin } from '@univerjs/sheets-numfmt-ui';
import { UniverDataValidationPlugin } from '@univerjs/data-validation';
import { UniverSheetsDataValidationPlugin } from '@univerjs/sheets-data-validation';
import { UniverSheetsDataValidationUIPlugin } from '@univerjs/sheets-data-validation-ui';
import { UniverSheetsFilterPlugin } from '@univerjs/sheets-filter';
import { UniverSheetsFilterUIPlugin } from '@univerjs/sheets-filter-ui';
import { UniverSheetsSortPlugin } from '@univerjs/sheets-sort';
import { UniverSheetsSortUIPlugin } from '@univerjs/sheets-sort-ui';
import { UniverSheetsConditionalFormattingPlugin } from '@univerjs/sheets-conditional-formatting';
import { UniverSheetsConditionalFormattingUIPlugin } from '@univerjs/sheets-conditional-formatting-ui';
import { UniverSheetsNotePlugin } from '@univerjs/sheets-note';
import { UniverSheetsNoteUIPlugin } from '@univerjs/sheets-note-ui';
import { UniverSheetsTablePlugin } from '@univerjs/sheets-table';
import { UniverSheetsTableUIPlugin } from '@univerjs/sheets-table-ui';
import { UniverSheetsHyperLinkPlugin } from '@univerjs/sheets-hyper-link';
import { UniverSheetsHyperLinkUIPlugin } from '@univerjs/sheets-hyper-link-ui';
import { UniverFindReplacePlugin } from '@univerjs/find-replace';
import { UniverSheetsFindReplacePlugin } from '@univerjs/sheets-find-replace';
import { UniverDrawingPlugin } from '@univerjs/drawing';
import { UniverDrawingUIPlugin } from '@univerjs/drawing-ui';
import { UniverSheetsDrawingPlugin } from '@univerjs/sheets-drawing';
import { UniverSheetsDrawingUIPlugin } from '@univerjs/sheets-drawing-ui';
import { FUniver } from '@univerjs/core/facade';
import { UniverRPCMainThreadPlugin } from '@univerjs/rpc';
import '@univerjs/ui/facade';
import '@univerjs/sheets/facade';
import '@univerjs/sheets-ui/facade';
import '@univerjs/engine-formula/facade';
import '@univerjs/sheets-formula/facade';
import '@univerjs/sheets-numfmt/facade';
import '@univerjs/sheets-data-validation/facade';
import '@univerjs/sheets-filter/facade';
import '@univerjs/sheets-conditional-formatting/facade';
import '@univerjs/sheets-note/facade';
import '@univerjs/sheets-table/facade';
import '@univerjs/sheets-find-replace/facade';
import '@univerjs/sheets-drawing-ui/facade';
import '@univerjs/sheets-hyper-link-ui/facade';
import enDesign from '@univerjs/design/locale/en-US'; import itDesign from '@univerjs/design/locale/it-IT';
import enUI from '@univerjs/ui/locale/en-US'; import itUI from '@univerjs/ui/locale/it-IT';
import enDocsUI from '@univerjs/docs-ui/locale/en-US'; import itDocsUI from '@univerjs/docs-ui/locale/it-IT';
import enSheets from '@univerjs/sheets/locale/en-US'; import itSheets from '@univerjs/sheets/locale/it-IT';
import enSheetsUI from '@univerjs/sheets-ui/locale/en-US'; import itSheetsUI from '@univerjs/sheets-ui/locale/it-IT';
import enFormula from '@univerjs/sheets-formula/locale/en-US'; import itFormula from '@univerjs/sheets-formula/locale/it-IT';
import enFormulaUI from '@univerjs/sheets-formula-ui/locale/en-US'; import itFormulaUI from '@univerjs/sheets-formula-ui/locale/it-IT';
import enEngineFormula from '@univerjs/engine-formula/locale/en-US'; import itEngineFormula from '@univerjs/engine-formula/locale/it-IT';
import enNumfmt from '@univerjs/sheets-numfmt-ui/locale/en-US'; import itNumfmt from '@univerjs/sheets-numfmt-ui/locale/it-IT';
import enDV from '@univerjs/data-validation/locale/en-US'; import itDV from '@univerjs/data-validation/locale/it-IT';
import enSDV from '@univerjs/sheets-data-validation/locale/en-US'; import itSDV from '@univerjs/sheets-data-validation/locale/it-IT';
import enSDVUI from '@univerjs/sheets-data-validation-ui/locale/en-US'; import itSDVUI from '@univerjs/sheets-data-validation-ui/locale/it-IT';
import enFilter from '@univerjs/sheets-filter/locale/en-US'; import itFilter from '@univerjs/sheets-filter/locale/it-IT';
import enFilterUI from '@univerjs/sheets-filter-ui/locale/en-US'; import itFilterUI from '@univerjs/sheets-filter-ui/locale/it-IT';
import enSortUI from '@univerjs/sheets-sort-ui/locale/en-US'; import itSortUI from '@univerjs/sheets-sort-ui/locale/it-IT';
import enCF from '@univerjs/sheets-conditional-formatting/locale/en-US'; import itCF from '@univerjs/sheets-conditional-formatting/locale/it-IT';
import enCFUI from '@univerjs/sheets-conditional-formatting-ui/locale/en-US'; import itCFUI from '@univerjs/sheets-conditional-formatting-ui/locale/it-IT';
import enNote from '@univerjs/sheets-note/locale/en-US'; import itNote from '@univerjs/sheets-note/locale/it-IT';
import enNoteUI from '@univerjs/sheets-note-ui/locale/en-US'; import itNoteUI from '@univerjs/sheets-note-ui/locale/it-IT';
import enTable from '@univerjs/sheets-table/locale/en-US'; import itTable from '@univerjs/sheets-table/locale/it-IT';
import enTableUI from '@univerjs/sheets-table-ui/locale/en-US'; import itTableUI from '@univerjs/sheets-table-ui/locale/it-IT';
import enLink from '@univerjs/sheets-hyper-link/locale/en-US'; import itLink from '@univerjs/sheets-hyper-link/locale/it-IT';
import enLinkUI from '@univerjs/sheets-hyper-link-ui/locale/en-US'; import itLinkUI from '@univerjs/sheets-hyper-link-ui/locale/it-IT';
import enFind from '@univerjs/find-replace/locale/en-US'; import itFind from '@univerjs/find-replace/locale/it-IT';
import enDrawingUI from '@univerjs/drawing-ui/locale/en-US'; import itDrawingUI from '@univerjs/drawing-ui/locale/it-IT';
import enSDrawingUI from '@univerjs/sheets-drawing-ui/locale/en-US'; import itSDrawingUI from '@univerjs/sheets-drawing-ui/locale/it-IT';

const EN = [enDesign, enUI, enDocsUI, enSheets, enSheetsUI, enFormula, enFormulaUI, enEngineFormula, enNumfmt, enDV, enSDV, enSDVUI, enFilter, enFilterUI, enSortUI, enCF, enCFUI, enNote, enNoteUI, enTable, enTableUI, enLink, enLinkUI, enFind, enDrawingUI, enSDrawingUI];
const IT = [itDesign, itUI, itDocsUI, itSheets, itSheetsUI, itFormula, itFormulaUI, itEngineFormula, itNumfmt, itDV, itSDV, itSDVUI, itFilter, itFilterUI, itSortUI, itCF, itCFUI, itNote, itNoteUI, itTable, itTableUI, itLink, itLinkUI, itFind, itDrawingUI, itSDrawingUI];

/* ---------- theme from tokens.css ---------- */
const probe = (() => { let c; return () => (c ||= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })); })();
/** any CSS colour (oklch, color-mix…) → #rrggbb, painted over the paper colour */
export function cssHex(color, over = '#ffffff') {
  const g = probe(); g.clearRect(0, 0, 1, 1); g.fillStyle = over; g.fillRect(0, 0, 1, 1); g.fillStyle = color; g.fillRect(0, 0, 1, 1);
  const [r, gg, b] = g.getImageData(0, 0, 1, 1).data; return '#' + [r, gg, b].map((x) => x.toString(16).padStart(2, '0')).join('');
}
const tok = (name, el = document.documentElement) => getComputedStyle(el).getPropertyValue(name).trim();
/** Univer theme with only greys: primary is ink, the neutral scale is Folio's paper → ink ramp */
export function folioTheme(dark) {
  const L = (l) => `oklch(${l}% 0 0)`;
  const scale = (steps) => Object.fromEntries(Object.entries(steps).map(([k, l]) => [k, cssHex(L(l))]));
  const gray = dark
    ? scale({ 0: 100, 50: 96, 100: 90, 200: 82, 300: 66, 400: 54, 500: 42, 600: 32, 700: 26, 800: 22, 900: 19, 1000: 0 })
    : scale({ 0: 100, 50: 98.2, 100: 95.6, 200: 92.4, 300: 81, 400: 61, 500: 48, 600: 38, 700: 29, 800: 24, 900: 21, 1000: 0 });
  const primary = scale(dark ? { 50: 26, 100: 30, 200: 36, 300: 46, 400: 62, 500: 78, 600: 86, 700: 92, 800: 95, 900: 98 } : { 50: 96.5, 100: 93, 200: 88, 300: 78, 400: 58, 500: 38, 600: 28, 700: 21, 800: 18, 900: 14 });
  return { ...defaultTheme, primary, gray, blue: primary, jiqing: primary, indigo: primary };
}

/** start Univer in `container`; returns { univer, api, commands, dispose } */
/**
 * `worker`: compute formulas in a Web Worker (formula-worker.js) so a large workbook never blocks the window. Falls back
 * to the window's thread when a worker cannot start. `udf(name, args)` answers custom functions asked by the worker.
 */
export function startUniver(container, { lang = 'en', dark = false, worker: useWorker = false, udf = null, onWorkerFailed = null, incremental = true } = {}) {
  const locale = lang === 'it' ? LocaleType.IT_IT : LocaleType.EN_US;
  const univer = new Univer({
    theme: folioTheme(dark), darkMode: dark, locale,
    locales: { [LocaleType.EN_US]: mergeLocales(...EN), [LocaleType.IT_IT]: mergeLocales(...IT) },
  });
  const fontFamily = tok('--font-sans');
  let worker = null, port = null, heartbeat = 0, lastPong = 0;
  if (useWorker) {
    try {
      worker = new Worker(new URL('sheets-formula-worker.js', document.baseURI), { name: 'folio-formulas' });
      // a worker that cannot load reports it later, not here: formulas would then never compute, so say so
      worker.addEventListener('error', (e) => { console.error('[sheets] formula worker failed', e.message || e); onWorkerFailed?.(e); }, { once: true });
      const ch = new MessageChannel(); port = ch.port1;
      worker.postMessage({ folio: 'udf-port', incremental }, [ch.port2]);
      port.onmessage = async (m) => {
        const d = m.data || {};
        if (d.op === 'call') { let value; try { value = udf ? await udf(d.name, d.args) : '#NAME?'; } catch (e) { value = `#ERROR: ${e.message}`; } port.postMessage({ id: d.id, value }); }
        else if (d.op === 'registered' || d.op === 'baseline') { pending.get(d.id)?.(d.baseline); pending.delete(d.id); }
        else if (d.op === 'stats') { pending.get(d.id)?.(d.stats); pending.delete(d.id); }
        else if (d.op === 'pong') lastPong = Date.now();
      };
      // a worker killed later (out of memory, a crash) sends no error event: formulas would silently stop updating.
      // It answers a ping between calculations; two minutes without an answer is far beyond any recalculation measured (3 s at 50k rows)
      lastPong = Date.now();
      heartbeat = setInterval(() => {
        if (Date.now() - lastPong > 120_000) { clearInterval(heartbeat); console.error('[sheets] formula worker stopped answering'); onWorkerFailed?.(new Error('no answer')); return; }
        try { port.postMessage({ op: 'ping' }); } catch { /* closed */ }
      }, 5000);
    } catch (e) { console.error('[sheets] formula worker', e); worker = null; port = null; }
  }
  const pending = new Map(); let reqId = 0;
  const off = worker ? { notExecuteFormula: true } : undefined;
  if (worker) univer.registerPlugin(UniverRPCMainThreadPlugin, { workerURL: worker });
  univer.registerPlugin(UniverRenderEnginePlugin);
  univer.registerPlugin(UniverFormulaEnginePlugin, off);
  univer.registerPlugin(UniverUIPlugin, { container, header: true, toolbar: false, footer: true, contextMenu: true, disableAutoFocus: true, customFontFamily: [{ value: fontFamily, label: 'System', category: 'sans-serif' }] });
  univer.registerPlugin(UniverDocsPlugin);
  univer.registerPlugin(UniverDocsUIPlugin);
  univer.registerPlugin(UniverSheetsPlugin, off);
  univer.registerPlugin(UniverSheetsUIPlugin, { formulaBar: true, footer: { sheetBar: true, statisticBar: true, menus: true, zoomSlider: true } });
  univer.registerPlugin(UniverSheetsFormulaPlugin, off);
  univer.registerPlugin(UniverSheetsFormulaUIPlugin);
  univer.registerPlugin(UniverSheetsNumfmtPlugin);
  univer.registerPlugin(UniverSheetsNumfmtUIPlugin);
  univer.registerPlugin(UniverDataValidationPlugin);
  univer.registerPlugin(UniverSheetsDataValidationPlugin);
  univer.registerPlugin(UniverSheetsDataValidationUIPlugin);
  univer.registerPlugin(UniverSheetsFilterPlugin);
  univer.registerPlugin(UniverSheetsFilterUIPlugin);
  univer.registerPlugin(UniverSheetsSortPlugin);
  univer.registerPlugin(UniverSheetsSortUIPlugin);
  univer.registerPlugin(UniverSheetsConditionalFormattingPlugin);
  univer.registerPlugin(UniverSheetsConditionalFormattingUIPlugin);
  univer.registerPlugin(UniverSheetsNotePlugin);
  univer.registerPlugin(UniverSheetsNoteUIPlugin);
  univer.registerPlugin(UniverSheetsTablePlugin);
  univer.registerPlugin(UniverSheetsTableUIPlugin);
  univer.registerPlugin(UniverSheetsHyperLinkPlugin);
  univer.registerPlugin(UniverSheetsHyperLinkUIPlugin);
  univer.registerPlugin(UniverFindReplacePlugin);
  univer.registerPlugin(UniverSheetsFindReplacePlugin);
  univer.registerPlugin(UniverDrawingPlugin);
  univer.registerPlugin(UniverDrawingUIPlugin);
  univer.registerPlugin(UniverSheetsDrawingPlugin);
  univer.registerPlugin(UniverSheetsDrawingUIPlugin);
  // used only when formulas run on this thread (no worker); they cost nothing otherwise (core/formula-cache.js, core/formula-incremental.js)
  if (!worker) { tuneFormulaCache(univer); if (incremental) enableIncrementalRecalc(univer); }
  const api = FUniver.newAPI(univer);
  const commands = univer.__getInjector().get(ICommandService);
  // `disableAutoFocus` keeps the grid from taking the focus when the sheet opens, but Univer also reads it as "never start a
  // cell edit from typing": a character typed on a selected cell was lost until a double click. The first click or key in
  // the grid lifts it, so typing replaces the cell (and F2, Enter, Esc, Tab work as in Excel) from then on.
  const ctx = univer.__getInjector().get(IContextService);
  const release = () => { try { ctx.setContextValue('DISABLE_AUTO_FOCUS', false); } catch { /* disposed */ } container.removeEventListener('pointerdown', release, true); container.removeEventListener('keydown', release, true); };
  container.addEventListener('pointerdown', release, true); container.addEventListener('keydown', release, true);
  return {
    univer, api, commands,
    /** lift the "no typing to edit" flag now (the first Folio shortcut does it too: it stops the event before the container sees it) */
    releaseAutoFocus: release,
    /** true when formulas are computed in the worker */
    worker: !!worker,
    /** make custom functions known to the worker; resolves once they are registered there */
    /** the save baseline of a file's text, computed in the worker (null without a worker or when it fails) */
    workerBaseline(text) { if (!port) return Promise.resolve(null); const id = ++reqId; return new Promise((res) => { pending.set(id, res); port.postMessage({ op: 'baseline', id, text }); }); },
    /** how the worker's recalculations went: { fast, full, why } (core/formula-incremental.js), null without a worker */
    workerStats() { if (!port) return Promise.resolve(null); const id = ++reqId; return new Promise((res) => { pending.set(id, res); port.postMessage({ op: 'stats', id }); setTimeout(() => res(null), 3000); }); },
    registerWorkerFunctions(names) { if (!port || !names.length) return Promise.resolve(); const id = ++reqId; return new Promise((res) => { pending.set(id, res); port.postMessage({ op: 'register', id, names }); setTimeout(res, 3000); }); },
    /** measure the canvas again and redraw it: a canvas sized while hidden, or left behind by a window, ribbon or display change, draws an empty hatched zone (#496) */
    remeasure(unitId, { dpr = false } = {}) {
      try {
        const r = univer.__getInjector().get(IRenderManagerService).getRenderUnitById(unitId);
        if (!r) return false;
        if (dpr) r.engine.dprChange?.();
        r.engine.resize(); r.mainComponent?.makeDirty?.(true); r.scene?.makeDirty?.(true); return true;
      } catch { return false; }
    },
    open(data) { return univer.createUnit(UniverInstanceType.UNIVER_SHEET, data); },
    close(unitId) { api.disposeUnit?.(unitId); },
    setDark(on) { api.toggleDarkMode?.(on); univer.setTheme?.(folioTheme(on)); },
    dispose() { container.removeEventListener('pointerdown', release, true); container.removeEventListener('keydown', release, true); clearInterval(heartbeat); univer.dispose(); worker?.terminate(); port?.close(); },
  };
}
