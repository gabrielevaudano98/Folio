// Folio — main process.
import { app, BrowserWindow, ipcMain, safeStorage, dialog, shell, nativeTheme, systemPreferences, Menu, clipboard, net, screen, session, utilityProcess, MessageChannelMain, desktopCapturer, Notification, Tray, nativeImage } from 'electron';
import { Readable } from 'node:stream';
import fs from 'node:fs/promises';
import fss from 'node:fs';
import { readCapped as readFileCapped } from './read-capped.js';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { fileURLToPath, pathToFileURL } from 'node:url';
import chokidar from 'chokidar';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { tl, t, setLocale } from '../renderer/i18n.js';
import { createNotes, NOTE_EXT } from './notes.js';
import { createHistory } from './history.js';
import * as projects from './projects.js';
import { createGitLog } from './git-log.js';
import { createAssets, isAssetPath } from './assets.js';
import { createMatting } from './matting.js';
import { createPlantuml } from './plantuml.js';
import { duplicate } from './duplicate.js';
import { assertUnlocked, isLockedPage, lockedTarget } from './locks.js';
import { createReminders } from './reminders.js';
import { buildServer, runTool, TOOLS, profileFilter } from './mcp-tools.js';
import { startQa, pollQa, stopQa } from './qa.js';
import { mayUse } from './permissions.js';
import { assertPublicHost } from './netguard.js';
import { fetchBookmark } from './bookmark.js';
import { openThreads } from './critic-text.js';
import { createBackground, quitsOnLastClose, startedHidden } from './background.js';
import { opmlToMarkdown, enexNotes, notionPages } from './importers.js';
import { exportFolder } from './folder-export.js';
import { encodeGif } from './gif.js';
import { pageIconOf } from '../renderer/page-icon-of.js';
import { mayOpenWithSystem } from './open-guard.js';
import { createFeatures } from './meeting/service.js';
import { createWidget, ASSISTANT_STRINGS } from './meeting/widget.js';
import { createAssistant } from './meeting/assistant.js';
import { createSheetsEngine } from './sheets-engine.js';
import { createUpdater } from './updater.js';
import { createChat } from './chat/service.js';
import { createLocal } from './chat/local/service.js';
import { createRequests } from './ai-requests.js';
import electronUpdater from 'electron-updater';
import { writeAtomic, writeAtomicSync, writeNew, replaceableTarget, replaceWith } from './atomic.js';
import { createCapture } from './capture.js';
import { createPicker } from './capture-picker.js';
import { MAX_MODEL_BYTES } from './gltf-check.js';
import { createVideoExport } from './video-export.js';
import { exportPath } from './export-path.js';
import { applyNetworkSwitches } from './network-switches.js';
import { videoSize, videoBitrate, FPS, MAX_CLIP_BYTES, MAX_SLIDES, MAX_NARRATION_BYTES } from '../renderer/slides-video-timeline.js';
applyNetworkSwitches(app); // #529: no Chromium background traffic (component updater and friends) in a local-first app
// tests: a fake microphone and camera, granted without a prompt
if (process.env.FOLIO_FAKE_MEDIA) { app.commandLine.appendSwitch('use-fake-device-for-media-stream'); app.commandLine.appendSwitch('use-fake-ui-for-media-stream'); }
if (!app.isPackaged && process.env.FOLIO_SOFT_GL) for (const [k, v] of [['ignore-gpu-blocklist'], ['use-angle', 'swiftshader'], ['enable-unsafe-swiftshader']]) app.commandLine.appendSwitch(k, v); // tests: WebGL by software on a machine without a graphics card (the 3D viewer of slides)
if (process.env.FOLIO_FAKE_AUDIO_FILE) app.commandLine.appendSwitch('use-file-for-fake-audio-capture', process.env.FOLIO_FAKE_AUDIO_FILE); // tests: the fake microphone speaks this wav

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isMac = process.platform === 'darwin';
const isWin = process.platform === 'win32';
app.setName('Folio');
export const ATTRIBUTION = 'Based on Folio by Gabriele Vaudano (https://github.com/gabrielevaudano98/folio)';
app.setAboutPanelOptions({
  applicationName: 'Folio', applicationVersion: app.getVersion(),
  copyright: 'Copyright (C) 2026 Gabriele Vaudano. Licensed under the GNU AGPL-3.0.',
  credits: 'Based on Folio by Gabriele Vaudano\nhttps://github.com/gabrielevaudano98/folio',
  website: 'https://github.com/gabrielevaudano98/folio', authors: ['Gabriele Vaudano'],
});
if (process.env.FOLIO_USER_DATA) app.setPath('userData', process.env.FOLIO_USER_DATA);

/* ---------------- settings ---------------- */
const SETTINGS_FILE = () => path.join(app.getPath('userData'), 'settings.json');
const requests = createRequests();
const BRIDGE_FILE = () => path.join(app.getPath('userData'), 'mcp-bridge.json');
const defaults = {
  workspace: null, recent: [], lastFile: null, mode: 'edit', theme: 'system', fontSize: 16,
  lineWidth: 72, spellcheck: true, smartTypography: true, mcpEnabled: true, mcpPort: 47321, allowWrite: true, remoteImages: false,
  token: crypto.randomBytes(24).toString('hex'), showOutline: true, sidebar: true,
  language: 'en', dateStyle: 'relative', weekStart: 'auto', lockedPages: {}, reminderStates: {}, remindersSeen: {}, favorites: {}, pageFont: '', pageSmallText: false, pageFullWidth: false, autoUpdate: false,
  keepRunning: false, openAtLogin: false, pageBacklinks: 'count', uiScale: 1, motion: 'system',
  templateGallery: 'https://raw.githubusercontent.com/gabrielevaudano98/folio/main/community/templates/index.json',
};
let settings = { ...defaults };
// what Settings can put back with Reset: the person's choices only (never the token, folders, tabs or per-workspace state)
const RESETTABLE = ['language', 'keepRunning', 'openAtLogin', 'autoUpdate', 'theme', 'uiScale', 'motion', 'fontSize', 'lineWidth', 'pageFont', 'pageSmallText', 'pageFullWidth',
  'spellcheck', 'smartTypography', 'pageBacklinks', 'remoteImages', 'dateStyle', 'weekStart', 'mcpEnabled', 'allowWrite', 'mcpPort'];
/** Settings → Appearance → Interface size: the whole window's zoom, kept within 80–150 % */
const uiScale = () => { const n = Number(settings.uiScale); return Number.isFinite(n) ? Math.min(1.5, Math.max(0.8, n)) : 1; };
try { settings = { ...defaults, ...JSON.parse(fss.readFileSync(SETTINGS_FILE(), 'utf8')) }; } catch {}
// settings change often (every tab switch records the last file), so writes are batched and done off the main thread;
// quitting writes any pending change at once. It holds the MCP token (0600) and is atomic, so a crash cannot leave it half written.
let settingsTimer = null, settingsWrite = Promise.resolve(), settingsInFlight = 0, settingsDirty = false;
function saveSettings() {
  settingsDirty = true;
  clearTimeout(settingsTimer);
  settingsTimer = setTimeout(() => {
    settingsTimer = null;
    const text = JSON.stringify(settings, null, 2);
    settingsInFlight++; settingsDirty = false; // a failed write marks it dirty again, so quit retries it
    settingsWrite = settingsWrite.then(async () => {
      await fs.mkdir(path.dirname(SETTINGS_FILE()), { recursive: true });
      await writeAtomic(SETTINGS_FILE(), text, { mode: 0o600 });
      writeBridge();
    }).catch((e) => { settingsDirty = true; console.error('[folio] settings not saved:', e.message); }).finally(() => { settingsInFlight--; });
  }, 200);
}
/** at quit: once any write already started has finished (so it cannot land after this one), writes the latest settings */
function flushSettingsSync() {
  clearTimeout(settingsTimer); settingsTimer = null;
  if (!settingsDirty) return;
  settingsDirty = false;
  try { fss.mkdirSync(path.dirname(SETTINGS_FILE()), { recursive: true }); writeAtomicSync(SETTINGS_FILE(), JSON.stringify(settings, null, 2), { mode: 0o600 }); writeBridge(); }
  catch (e) { console.error('[folio] settings not saved:', e.message); }
}
const bridgeText = () => JSON.stringify({ port: mcpServerPort, token: settings.token, workspace: settings.workspace, allowWrite: settings.allowWrite, pid: process.pid }, null, 2);
/** every bridge write is synchronous, so the file always holds the state of the moment of the last call (no older
 *  snapshot can land after a newer one). strict: throw if it could not be written, for a change the AI must see. */
function writeBridge({ strict = false } = {}) {
  try { writeAtomicSync(BRIDGE_FILE(), bridgeText(), { mode: 0o600 }); } // owner-only: it holds the token (an older, wider file is replaced with 0600)
  catch (e) { if (strict) throw new Error(`The AI connection file could not be updated: ${e.message}`); }
}

const notes = createNotes(() => settings.workspace);
const history = createHistory(() => settings.workspace);
const gitLog = createGitLog(() => settings.workspace);
const assets = createAssets(notes);
// screen and window capture for slides (Insert → Screen recording, Screenshot): a pick in Folio's own picker arms one grant (capture.js). FOLIO_FAKE_CAPTURE: tests only
const capture = createCapture({ desktopCapturer, screen, systemPreferences, getWin: () => win, nativeImage, fake: !app.isPackaged && process.env.FOLIO_FAKE_CAPTURE === '1' });
// the picker is Folio's own small window, owned by main (capture-picker.js): the app page can only ask for it to open
const picker = createPicker({ BrowserWindow, ipcMain, nativeTheme, getWin: () => (liveWin() ? win : null), capture, settings,
  preloadPath: path.join(__dirname, 'capture-picker-preload.cjs'), htmlPath: path.join(__dirname, 'renderer', 'capture-picker.html') });
const guardAsset = (rel) => { if (isAssetPath(rel)) throw new Error('The .asset folder belongs to Folio. Remove files from a page, or use Clean up unused files.'); };
/* history must never get in the way of saving */
const keep = async (rel, text, o) => { try { if (settings.workspace && !/(^|\/)\.folio\//.test(rel)) return await history.snapshot(rel, text, o); } catch (e) { console.error('history', e.message); return false; } return null; }; // false: it could not be stored (null: nothing new to store)
let win = null;
let widget = null, lastPhase = 'idle'; // the floating meeting controller (src/main/meeting/widget.js), shown while recording with Folio in the background
let chat = null; // chat mode (src/main/chat), created once the MCP backend exists
const liveWin = () => !!win && !win.isDestroyed() && !win.webContents.isDestroyed();
/* reminders (D1, X13): fired while Folio is open, and the ones missed while it was closed announced at the next start;
   Done / Dismissed and the moment up to which reminders were announced are kept here per workspace, never in the page */
/* the OS notification. FOLIO_NO_OS_NOTIFY (tests, or anyone who wants none) replaces it with a silent stand-in that the dev
   test runner can click ({ notifyClick: n }), so the click path is exercised on any system */
const shotNotes = [];
let pendingReminderOpen = null, remindersListening = false; // a notification's note waiting for a page that listens
let pendingMissed = []; // missed reminders not yet shown by the window
function osNotify(opts, onClick) {
  try {
    if (process.env.FOLIO_NO_OS_NOTIFY) { const n = new EventEmitter(); n.opts = opts; n.on('click', onClick); if (!app.isPackaged) shotNotes.push(n); return; }
    if (!Notification.isSupported()) return;
    const n = new Notification({ ...opts, silent: false }); n.on('click', onClick); n.show();
  } catch (e) { console.error('[folio] notification', e.message); }
}
/* a click on a reminder's notification brings Folio forward on that note (a closed window first opens again) */
function openFromNotification(r, fromWorkspace) {
  if (settings.workspace !== fromWorkspace) return; // another workspace is open now: r.rel would point at a different note
  // the note is opened by the page once it listens: sent now if it does, else kept until it asks (reminders:take-open)
  const go = () => { if (win.isMinimized()) win.restore(); win.show(); win.focus(); app.focus?.({ steal: true }); if (remindersListening) win.webContents.send('reminders:open', r); else pendingReminderOpen = r; };
  if (!liveWin()) { pendingReminderOpen = r; createWindow(); win.once('ready-to-show', go); return; }
  go();
}
const reminders = createReminders({
  notes, isNote: (rel) => NOTE_EXT.includes(path.extname(rel).toLowerCase()),
  states: () => (settings.workspace && settings.reminderStates?.[settings.workspace]) || {},
  setStates: (m) => { if (!settings.workspace) return; settings.reminderStates = { ...(settings.reminderStates || {}), [settings.workspace]: m }; if (!Object.keys(m).length) delete settings.reminderStates[settings.workspace]; saveSettings(); },
  seen: () => { const v = settings.workspace && settings.remindersSeen?.[settings.workspace]; return Number.isFinite(v) ? v : null; },
  setSeen: (ms) => { if (!settings.workspace) return; settings.remindersSeen = { ...(settings.remindersSeen || {}), [settings.workspace]: ms }; saveSettings(); },
  onChange: () => { if (liveWin()) win.webContents.send('reminders:changed'); },
  onFire: (r) => {
    const fromWorkspace = settings.workspace;
    try { if (liveWin()) win.webContents.send('reminders:fired', r); } catch (e) { console.error('[folio] reminder send', e.message); }
    osNotify({ title: t('rem.notify-title'), body: r.title || path.basename(r.rel).replace(/\.[^.]+$/, '') }, () => openFromNotification(r, fromWorkspace));
  },
  onMissed: (list) => {
    const fromWorkspace = settings.workspace;
    pendingMissed = list; // taken by the window when it is ready (it may still be loading at start)
    try { if (liveWin()) win.webContents.send('reminders:missed'); } catch (e) { console.error('[folio] reminder send', e.message); }
    const name = (r) => r.title || path.basename(r.rel).replace(/\.[^.]+$/, '');
    osNotify({ title: t('rem.missed-title', { n: list.length }), body: list.slice(0, 3).map(name).join(' · ') + (list.length > 3 ? ' …' : '') }, () => openFromNotification(list[0], fromWorkspace));
  },
});

/* ---------------- window ---------------- */
function themeColors() {
  const dark = nativeTheme.shouldUseDarkColors;
  return { color: dark ? '#1c1d21' : '#f4f4f6', symbolColor: dark ? '#e9e9ee' : '#26272c', height: 52 };
}
function createWindow() {
  win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 760, minHeight: 520, show: false,
    title: 'Folio',
    backgroundColor: isMac ? '#00000000' : (nativeTheme.shouldUseDarkColors ? '#1c1d21' : '#f4f4f6'),
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    trafficLightPosition: { x: 18, y: 18 },
    titleBarOverlay: isMac ? undefined : themeColors(),
    vibrancy: isMac ? 'sidebar' : undefined,
    visualEffectState: 'followWindow',
    backgroundMaterial: isWin ? 'mica' : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: settings.spellcheck,
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.on('did-finish-load', () => { if (liveWin()) win.webContents.setZoomFactor(uiScale()); });
  win.once('ready-to-show', () => win.show());
  widget?.watch(win);
  // the window owns a recording's sound: closing it (Keep running keeps the app alive) saves the recording
  win.on('closed', () => { if (features.active()) features.stop(); features.captions.stop(); }); // captions stop with the window: the speech models leave memory
  win.webContents.on('did-navigate', () => features.captions.stop()); // a reload ends the page that showed them; a navigation the lock cancels (a link opened in the browser) never commits, so captions keep running
  // mouse and trackpad back/forward: Windows app commands, macOS swipes
  win.on('app-command', (_e, c) => { if (c === 'browser-backward') win.webContents.send('menu:command', 'nav-back'); else if (c === 'browser-forward') win.webContents.send('menu:command', 'nav-forward'); });
  win.on('swipe', (_e, dir) => { if (dir === 'left') win.webContents.send('menu:command', 'nav-back'); else if (dir === 'right') win.webContents.send('menu:command', 'nav-forward'); });
  if (!app.isPackaged && process.env.FOLIO_SHOT) devShot(win);
  win.webContents.setWindowOpenHandler(({ url, frameName }) => {
    // the presenter's audience window: full screen on another display when there is one
    if (frameName === 'folio-audience' && (url === 'about:blank' || url === '')) {
      const here = screen.getDisplayMatching(win.getBounds()); const other = screen.getAllDisplays().find((d) => d.id !== here.id);
      const b = (other || here).bounds;
      return { action: 'allow', overrideBrowserWindowOptions: { x: b.x, y: b.y, width: other ? b.width : 1280, height: other ? b.height : 720, fullscreen: !!other, autoHideMenuBar: true, backgroundColor: '#000000', title: 'Folio — audience', webPreferences: { sandbox: true, contextIsolation: true } } };
    }
    if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' };
  });
  // the window never leaves the app page: any other address (a file: page would inherit the preload bridge) opens in the browser or not at all
  const here = (u) => String(u).split(/[?#]/)[0];
  const lock = (e, url) => { if (here(url) === here(win.webContents.getURL())) return; e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); };
  win.webContents.on('will-navigate', lock);
  // the page crashed (out of memory, a GPU or renderer fault): open it again rather than leave a blank window.
  // Notes are autosaved shortly after typing stops, so the last second or so of typing can be lost; tabs come back from
  // settings. A recording in progress is stopped and saved first, since its audio came from this page.
  // Up to three reloads a minute; a fourth crash stops the loop.
  const crashes = [];
  win.webContents.on('render-process-gone', (_e, d) => {
    if (d.reason === 'clean-exit' || win.isDestroyed()) return;
    console.error('[folio] window process gone:', d.reason, d.exitCode);
    if (features.active()) features.stop();
    features.captions.stop();
    const now = Date.now(); crashes.push(now); while (crashes.length && now - crashes[0] > 60000) crashes.shift();
    if (crashes.length <= 3) { win.webContents.reload(); return; }
    dialog.showMessageBox(win, { type: 'error', message: 'Folio’s window keeps closing unexpectedly.', detail: `Reason: ${d.reason}. Your notes are saved on disk, apart from anything typed in the last moment before the crash. Restart Folio, and if it happens again, report it with this reason.`, buttons: ['Quit'] }).then(() => app.quit());
  });
  win.webContents.on('will-redirect', lock);
  win.webContents.on('did-start-loading', () => { closeReady = false; remindersListening = false; }); // a reload: the new page says when it listens again
  win.on('close', (e) => {
    if (win.__forceClose || !closeReady || win.webContents.isCrashed()) return; // nobody to ask yet (or any more): just close
    e.preventDefault();
    win.webContents.send('app:before-close');
  });
}
ipcMain.on('app:close-ok', (e) => { if (fromApp(e) && win) { win.__forceClose = true; const q = quitPending; if (q) quitOk = true; win.close(); if (q) app.quit(); } });
ipcMain.on('app:close-cancel', (e) => { if (fromApp(e)) quitPending = false; });
ipcMain.on('app:close-ready', (e) => { if (fromApp(e)) closeReady = true; }); // the page listens for app:before-close from now on
/* Quit (⌘Q, the menu, the dock) first lets the page save its tabs, the same way closing the window does; the other quit steps run only once it agreed */
let quitPending = false, quitOk = false, closeReady = false;
const quitAgreed = () => quitOk || !closeReady || !win || win.isDestroyed() || win.webContents.isCrashed(); // a page that is not listening yet, or crashed, cannot answer: quit anyway (it has no unsaved tabs to lose)

nativeTheme.on('updated', () => {
  if (win && !isMac) win.setTitleBarOverlay?.(themeColors());
  win?.webContents.send('theme:changed', { dark: nativeTheme.shouldUseDarkColors, accent: accent() });
});
function accent() {
  try { const c = systemPreferences.getAccentColor?.(); return c ? '#' + c.slice(0, 6) : null; } catch { return null; }
}
if (isWin) systemPreferences.on?.('accent-color-changed', () => win?.webContents.send('theme:changed', { dark: nativeTheme.shouldUseDarkColors, accent: accent() }));

/* ---------------- workspace + watcher ---------------- */
let watcher = null;
const ownWrites = new Map(); // abs -> content we just wrote; suppresses our own echo
async function setWorkspace(dir) {
  if (dir !== settings.workspace) chat?.reset(); // opening the same folder again must not cut a running answer
  requests.clear(); // a request belongs to the folder it was written in
  // the reminders let go of the old folder before the first await: reset() starts a new generation, so a scan of the old
  // folder still running cannot announce or mark seen against the new one. The folder itself changes after the old
  // folder's work is done, as before
  if (settings.workspace !== dir) reminders.leave(); // the folder being left saw its reminders up to now
  pendingMissed = []; pendingReminderOpen = null; reminders.reset();
  await clearTrashed();
  settings.workspace = dir;
  writeBridge(); // the stdio relay must never write into the folder just left, even before the batched settings save
  if (dir) settings.recent = [dir, ...settings.recent.filter((d) => d !== dir)].slice(0, 8);
  saveSettings();
  await watcher?.close();
  watcher = null;
  if (!dir) return;
  reminders.scanAll().catch((e) => console.error('[folio] reminders', e.message));
  assets.purgeTrash().catch(() => {}); // removed files older than 30 days leave the asset trash
  watcher = chokidar.watch(dir, {
    ignoreInitial: true, depth: 12,
    ignored: (p) => /(^|[/\\])(\.|node_modules)/.test(path.relative(dir, p)),
    awaitWriteFinish: { stabilityThreshold: 120, pollInterval: 40 },
  });
  let structural = null;
  watcher.on('all', async (evt, abs) => {
    if (['add', 'unlink', 'addDir', 'unlinkDir'].includes(evt)) {
      clearTimeout(structural);
      structural = setTimeout(() => win?.webContents.send('fs:tree-changed'), 150);
    }
    if (evt === 'unlink' && NOTE_EXT.includes(path.extname(abs).toLowerCase())) reminders.update(notes.relOf(abs), null);
    if ((evt === 'change' || evt === 'add') && NOTE_EXT.includes(path.extname(abs).toLowerCase())) {
      const text = await fs.readFile(abs, 'utf8').catch(() => null);
      if (text == null) return;
      reminders.update(notes.relOf(abs), text);
      if (evt === 'add') return;
      if (ownWrites.get(abs) === text) { ownWrites.delete(abs); return; }
      win?.webContents.send('fs:file-changed', { path: notes.relOf(abs), content: text });
    }
  });
}

/* ---------------- IPC ---------------- */
// only the app's own page may call into the main process: not a subframe, not another window
const fromApp = (e) => !!win && e.sender === win.webContents && e.senderFrame === win.webContents.mainFrame;
const h = (ch, fn) => ipcMain.handle(ch, async (e, ...a) => {
  if (!fromApp(e)) return { ok: false, error: 'Not allowed from here.' };
  try { return { ok: true, value: await fn(...a) }; } catch (e) { return { ok: false, error: e.message }; }
});
h('app:init', () => ({
  settings: { ...settings, token: undefined }, platform: process.platform,
  dark: nativeTheme.shouldUseDarkColors, accent: accent(), version: app.getVersion(), scripted: !app.isPackaged && !!process.env.FOLIO_SHOT, // the dev test runner: no start screen unless a test asks for it
  mcp: mcpStatus(), defaults: Object.fromEntries(RESETTABLE.map((k) => [k, defaults[k]])),
}));
h('settings:set', async (patch) => {
  const before = { ...settings };
  const { token: _t, features: _f, ...rest } = patch || {}; // the token and optional features have their own channels
  Object.assign(settings, rest);
  if ('theme' in patch) nativeTheme.themeSource = settings.theme;
  if ('language' in patch) { setLocale(settings.language); buildMenu(); widget?.retheme(); }
  if ('keepRunning' in patch || 'openAtLogin' in patch || 'language' in patch) background.apply(settings);
  if ('uiScale' in patch && liveWin()) win.webContents.setZoomFactor(uiScale());
  saveSettings();
  // only a change of the AI connection itself restarts its server (a missing mcpPort is not a change: locking a page or
  // any other setting used to restart it, dropping the AI's connection mid-call)
  if ((patch.mcpEnabled !== undefined && patch.mcpEnabled !== before.mcpEnabled) || ('mcpPort' in patch && patch.mcpPort !== before.mcpPort)) await restartMcp();
  else if ('allowWrite' in patch || 'workspace' in patch) writeBridge({ strict: true }); // turning AI edits off holds for the stdio relay before this returns, or the change reports an error
  return { ...settings, token: undefined };
});
// optional features (meeting recorder): downloads, the recording session and its worker
const features = createFeatures({ app, net, utilityProcess, MessageChannelMain, h, getWin: () => win, settings, saveSettings, notes, workerPath: path.join(__dirname, 'meeting-asr.cjs'),
  onState: (st) => { widget?.update(st); if ((st?.phase || 'idle') !== lastPhase) { lastPhase = st?.phase || 'idle'; notifyAssistant(); } }, // the bar's Ask button follows the recording too
  assistantStatus: () => meetingAssistant.status(), onAssistantChange: () => notifyAssistant(),
  // Windows only: a notification when another app starts using the microphone, and the registry query that finds it
  notify: ({ title, body, onClick }) => { if (!Notification.isSupported()) return; const n = new Notification({ title, body, silent: true }); n.on('click', onClick); n.show(); },
  execReg: process.platform === 'win32' ? (args) => new Promise((res, rej) => execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe'), args, { windowsHide: true, timeout: 5000, maxBuffer: 1 << 20 }, (e, out) => (e ? rej(e) : res(out)))) : null });
// the meeting assistant: a question about the live transcript, answered by the provider chosen for chat mode (own key)
const meetingAssistant = createAssistant({ ai: () => chat, recorder: () => features.recorder(), segments: () => features.segments(),
  emit: (ev) => widget?.answer(ev), ack: (id) => features.acknowledgeAssistant(id) });
/** the assistant's switch, the AI provider or its key changed: the recording bar and the floating controller follow at once */
const notifyAssistant = () => meetingAssistant.status().then((st) => { widget?.send('widget:assistant', st); if (liveWin()) win.webContents.send('meeting:assistant', st); }, () => {});
widget = createWidget({ BrowserWindow, screen, ipcMain, nativeTheme, getWin: () => (liveWin() ? win : null), settings, saveSettings,
  preloadPath: path.join(__dirname, 'widget-preload.cjs'), htmlPath: path.join(__dirname, 'renderer', 'meeting-widget.html'),
  onControl: (patch) => features.control(patch), onCommand: (cmd) => (cmd === 'stop' ? features.requestStop() : false),
  assistant: meetingAssistant, strings: ASSISTANT_STRINGS });
h('meeting:assistant-open', async () => ((await meetingAssistant.status()).available ? widget.openPanel() : false));
// updates from GitHub releases: a check at startup and every six hours (Settings → Updates switches it off)
const updater = createUpdater({ app, shell, h, getWin: () => win, settings, saveSettings, autoUpdater: electronUpdater.autoUpdater });
// Folio Sheets' data engine: imports, exports, queries, scripts, Python, what-if (src/sheets/engine/worker.js)
const sheetsEngine = createSheetsEngine({ app, net, utilityProcess, dialog, shell, h, getWin: () => win, notes, enginePath: path.join(__dirname, 'sheets-engine.cjs'), wasmPath: path.join(__dirname, 'quickjs.wasm') });
h('workspace:choose', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], title: tl('dlg', 'Open a folder of notes') });
  if (r.canceled || !r.filePaths[0]) return null;
  await setWorkspace(r.filePaths[0]);
  return r.filePaths[0];
});
h('workspace:open', async (dir) => {
  if (typeof dir !== 'string' || ![settings.workspace, ...settings.recent].includes(dir)) throw new Error('Choose that folder with Open Folder first.'); // only folders the person picked
  if (!fss.existsSync(dir)) throw new Error('That folder no longer exists.');
  await setWorkspace(dir); return dir;
});
h('workspace:close', async () => { await setWorkspace(null); return true; });
h('workspace:reveal', (rel) => shell.showItemInFolder(rel ? notes.resolve(rel) : notes.root()));
h('fs:tree', () => notes.tree());
/* a bookmark's title and description, only when the person asks; an in-memory session, so no cookie of any other page is sent */
let bookmarkSession = null, chatWebSession = null;
/** fetch for the chat's internet: Electron's own fetch cancels a manual redirect, so this answers a redirect with its status and Location and lets the caller check the next address; no cookies are sent or kept */
function chatWebFetch(url, init = {}) {
  const sess = (chatWebSession ||= session.fromPartition('folio-chat-web', { cache: false }));
  return new Promise((resolve, reject) => {
    const req = net.request({ url, session: sess, method: 'GET', redirect: 'manual', credentials: 'omit', useSessionCookies: false });
    for (const [k, v] of Object.entries(init.headers || {})) req.setHeader(k, v);
    const stop = () => { req.abort(); reject(new Error('The request was stopped.')); };
    if (init.signal?.aborted) return stop();
    init.signal?.addEventListener('abort', stop, { once: true });
    req.on('redirect', (status, _method, next) => { req.abort(); resolve(new Response(null, { status, headers: { location: next } })); });
    req.on('response', (res) => {
      try {
        const headers = new Headers();
        for (const [k, v] of Object.entries(res.headers)) for (const item of Array.isArray(v) ? v : [v]) headers.append(k, String(item).replace(/[^\x20-\x7e]/g, '?'));
        const empty = [101, 204, 205, 304].includes(res.statusCode);
        resolve(new Response(empty ? null : Readable.toWeb(res), { status: res.statusCode, statusText: res.statusMessage, headers }));
      } catch (e) { req.abort(); reject(e); }
    });
    req.on('error', reject);
    req.end();
  });
}
h('bookmark:fetch', (url) => fetchBookmark(url, { fetcher: (u, o) => (bookmarkSession ||= session.fromPartition('folio-bookmarks', { cache: false })).fetch(u, o) }));
/* page icons for the sidebar (front matter `icon:`): only the first 2 KB of each page is read, a few pages at a time */
/* the open comments of the workspace (command Open comments): every unresolved thread of the given pages */
h('comments:open', async (rels) => {
  // every path is resolved now, against the folder open at the start: switching folders mid-scan cannot mix two folders
  const list = (Array.isArray(rels) ? rels : []).filter((r) => typeof r === 'string' && /\.(md|markdown|mdx)$/i.test(r)).slice(0, 5000).flatMap((rel) => { try { return [{ rel, abs: notes.resolve(rel) }]; } catch { return []; } }); const out = [];
  for (let i = 0; i < list.length; i += 16) {
    await Promise.all(list.slice(i, i + 16).map(async ({ rel, abs }) => {
      let fh; try {
        fh = await fs.open(abs, 'r'); const st = await fh.stat(); if (st.size > 4 * 1024 * 1024) return;
        const text = await fh.readFile('utf8'); if (!text.includes('{>>')) return;
        for (const t of openThreads(text)) out.push({ path: rel, ...t });
      } catch { /* unreadable: skipped */ } finally { await fh?.close().catch(() => {}); }
    }));
  }
  return out.sort((a, b) => a.path.localeCompare(b.path) || a.from - b.from);
});
h('fs:page-icons', async (rels) => {
  const out = {}; const list = (Array.isArray(rels) ? rels : []).filter((r) => typeof r === 'string' && /\.(md|markdown|mdx)$/i.test(r)).slice(0, 5000);
  for (let i = 0; i < list.length; i += 16) {
    await Promise.all(list.slice(i, i + 16).map(async (rel) => {
      let fh; try {
        fh = await fs.open(notes.resolve(rel), 'r'); const buf = Buffer.alloc(2048); const { bytesRead } = await fh.read(buf, 0, 2048, 0);
        const icon = pageIconOf(buf.toString('utf8', 0, bytesRead)); if (icon) out[rel] = icon;
      } catch {} finally { await fh?.close().catch(() => {}); }
    }));
  }
  return out;
});
h('fs:read', (rel) => notes.read(rel));
h('fs:info', async (rel) => { const st = await fs.stat(notes.resolve(rel)).catch(() => null); return st ? { size: st.size, mtimeMs: st.mtimeMs, birthtimeMs: st.birthtimeMs } : null; });
// opts.expect: write only if the file still holds exactly that text, compared by writeAtomic as its last step before the
// rename (the new text is already written and synced), so a change made outside Folio since the caller looked is not
// overwritten; throws CHANGED_ON_DISK. The window left is that read and the rename, one file-system round trip. opts.reason: keep the written
// text as its own version with that reason ('review'), after the write succeeded.
async function writeNoteFile(rel, content, opts = {}) {
  if (shotFailWrites) throw new Error('disk full (test)'); // only set by the dev test runner (FOLIO_SHOT, unpackaged)
  const abs = notes.resolve(rel, { mustBeNote: true });
  ownWrites.set(abs, content);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  try { if (!(await history.list(rel)).length) { const was = await fs.readFile(abs, 'utf8').catch(() => null); if (was != null) await keep(rel, was, { reason: 'open', force: true }); } } catch {}
  if (opts.ai && typeof opts.expect === 'string') await keep(rel, opts.expect, { reason: 'before-ai', force: true }); // an AI edit is kept with the text it replaced, as for an assistant's edit
  try { opts.recheck?.(); /* an AI edit: editing may have been turned off, or the page locked, while the history was written */ await writeAtomic(abs, content, typeof opts?.expect === 'string' ? { expect: opts.expect } : {}); }
  catch (e) { if (ownWrites.get(abs) === content) ownWrites.delete(abs); throw e; }
  const reason = opts.ai ? 'ai' : opts?.reason === 'review' ? 'review' : 'edit';
  keep(rel, content, { reason, force: reason !== 'edit', ...(opts.ai ? { by: opts.ai } : {}) });
  reminders.update(notes.relOf(abs), content); // our own writes are not echoed by the watcher
  return true;
}
h('fs:write', (rel, content, opts = {}) => writeNoteFile(rel, content, opts));
// AI Writer's Accept: the window has changed the text in its editor (one undo step) and asks for it to be saved as an AI edit.
// Refused when "Let AI edit notes" is off or the page is locked, and written only if the file still holds `before`.
h('ai:assist-accept', async (rel, before, after) => {
  if (typeof rel !== 'string' || typeof before !== 'string' || typeof after !== 'string' || after.length > 50e6) throw new Error('Bad request.');
  const abs = notes.resolve(rel, { mustBeNote: true, notRoot: true }); const r = notes.relOf(abs);
  const check = () => {
    if (!settings.allowWrite) throw new Error('Folio is set to read-only for AI. Turn on "Let AI edit notes" to let AI Writer change text.');
    const hit = lockedTarget(settings.lockedPages, settings.workspace, r); if (hit) throw new Error(`${hit} is locked in Folio. Unlock it to let AI Writer change it.`);
  };
  check();
  logActivity({ client: 'AI Writer', tool: 'write_note', path: r });
  return writeNoteFile(r, after, { expect: before, ai: 'AI Writer', recheck: check });
});
const creating = new Set(); // names being created right now: two creations of one name from the app cannot both succeed
h('fs:create', async (rel, content = '') => {
  const abs = notes.resolve(rel, { mustBeNote: true });
  if (creating.has(abs)) throw new Error('A note with that name already exists.');
  creating.add(abs); // claimed before the first await, so two creations of one name cannot both pass the check
  try {
    if (await fs.access(abs).then(() => true, () => false)) throw new Error('A note with that name already exists.');
    ownWrites.set(abs, content);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await writeAtomic(abs, content);
  } catch (e) { if (ownWrites.get(abs) === content) ownWrites.delete(abs); throw e; } finally { creating.delete(abs); }
  keep(notes.relOf(abs), content, { reason: 'created', force: true });
  return notes.relOf(abs);
});
h('fs:mkdir', async (rel) => { guardAsset(rel); await fs.mkdir(notes.resolve(rel, { notRoot: true }), { recursive: true }); return rel; });
h('fs:rename', async (from, to) => {
  guardAsset(from); guardAsset(to);
  const isDir = (await fs.stat(notes.resolve(from, { notRoot: true })).catch(() => null))?.isDirectory();
  const r = await notes.move(from, to);
  const pairs = isDir ? (await notes.allFiles()).filter((f) => f.startsWith(r.to + '/')).map((f) => [r.from + f.slice(r.to.length), f]) : [[r.from, r.to]];
  const changed = new Set();
  // a locked page keeps its old link (X3); a moved page's own links still follow it. Locks are still keyed by the old path here.
  const oldOf = (f) => (f === r.to || f.startsWith(r.to + '/') ? r.from + f.slice(r.to.length) : f);
  const lockSkip = (f, was) => !pairs.some(([, b]) => b === f) && (isLockedPage(settings.lockedPages, settings.workspace, oldOf(f)) || isLockedPage(settings.lockedPages, settings.workspace, was));
  for (const [a, b] of pairs) { history.rename(a, b).catch(() => {}); for (const c of await notes.rewriteAfterMove(a, b, (f, text) => keep(f, text, { reason: 'before-rename', force: true }), { skip: lockSkip }).catch(() => [])) changed.add(c); }
  /* a page (or a folder of pages) moved: files a page uses that did not move with it are copied into its new .asset, references follow */
  for (const [a, b] of pairs) {
    if (path.dirname(a) === path.dirname(b)) continue;
    try {
      const text = await notes.read(b); const moved = await assets.relocate(a, b, text);
      if (moved.text !== text) { await keep(b, text, { reason: 'move', force: true }); ownWrites.set(notes.resolve(b), moved.text); await writeAtomic(notes.resolve(b), moved.text); changed.add(b); }
    } catch (e) { console.error('assets relocate', e.message); }
  }
  reminders.rename(r.from, r.to);
  return { to: r.to, changed: [...changed] };
});
/* duplicate a note or a folder next to itself: new notes written atomically, the files they use copied into their own .asset */
h('fs:duplicate', async (rel, suffix) => {
  guardAsset(rel);
  return duplicate({ notes, assets, from: rel, suffix, write: async (r, text) => {
    const abs = notes.resolve(r, { mustBeNote: true });
    ownWrites.set(abs, text);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    // exclusive: a note another program or an AI created at this very name a moment ago is never replaced
    try { await writeNew(abs, text); } catch (e) { ownWrites.delete(abs); throw e.code === 'EEXIST' ? new Error('A note with that name already exists.') : e; }
    keep(notes.relOf(abs), text, { reason: 'created', force: true });
  } });
});
// A copy of every trashed item is kept in a private folder for this session so the move can be undone.
// Copies belong to the workspace they came from and are removed when it changes and when Folio quits.
const trashed = new Map();
let undoDir = null;
const undoRoot = () => path.join(app.getPath('userData'), 'undo');
async function clearTrashed() { trashed.clear(); undoDir = null; await fs.rm(undoRoot(), { recursive: true, force: true }).catch(() => {}); }
async function trashPath(rel) {
  guardAsset(rel);
  const abs = notes.resolve(rel, { notRoot: true });
  if (!undoDir) { await fs.mkdir(undoRoot(), { recursive: true, mode: 0o700 }); undoDir = await fs.mkdtemp(path.join(undoRoot(), 's-')); } // mkdtemp makes it owner-only
  const token = crypto.randomUUID(); const keep = path.join(undoDir, token);
  await fs.mkdir(keep);
  await fs.cp(abs, path.join(keep, 'item'), { recursive: true });
  if (process.env.FOLIO_FAKE_TRASH === '1' && !app.isPackaged) await fs.rm(abs, { recursive: true, force: true }); else await shell.trashItem(abs);
  trashed.set(token, { rel, keep, root: notes.root() });
  while (trashed.size > 25) { const [old, e] = trashed.entries().next().value; trashed.delete(old); fs.rm(e.keep, { recursive: true, force: true }).catch(() => {}); }
  return { token };
}
h('fs:trash', (rel) => trashPath(rel));
h('fs:untrash', async (token) => {
  const e = trashed.get(token);
  if (!e || e.root !== notes.root()) throw new Error('That item can no longer be restored from here. Look in the system Trash.');
  const abs = notes.resolve(e.rel);
  if (await fs.access(abs).then(() => true, () => false)) throw new Error('Something with that name already exists.');
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.cp(path.join(e.keep, 'item'), abs, { recursive: true, force: false, errorOnExist: true }); // never overwrite something created meanwhile
  return e.rel;
});
h('fs:search', (q, opts) => notes.search(q, opts));
h('fs:find', (q, opts) => notes.find(q, opts));
h('reminders:list', () => reminders.list());
h('reminders:take-missed', () => { const l = pendingMissed; pendingMissed = []; return l; });
h('reminders:take-open', () => { remindersListening = true; const r = pendingReminderOpen; pendingReminderOpen = null; return r; }); // the page listens from now on
h('reminders:set', (id, state) => { if (typeof id !== 'string' || ![null, 'done', 'dismissed'].includes(state ?? null)) throw new Error('Not a reminder state.'); reminders.setState(id, state ?? null); return true; });
/* projects: a folder with .folio/project.json (docs/FORMATS.md, Projects) */
h('project:get', (rel) => projects.read(notes.resolve(rel || '.')));
h('project:create', (rel, opts) => projects.create(notes.resolve(rel || '.'), opts));
h('project:update', (rel, patch) => projects.update(notes.resolve(rel || '.'), patch));
h('project:remove', (rel) => projects.remove(notes.resolve(rel || '.')));
/* version history */
h('history:list', (rel) => history.list(rel));
h('history:get', (rel, id) => history.get(rel, id));
h('history:snapshot', (rel, text, reason, force) => keep(rel, text, { reason: reason || 'edit', force: !!force }));
h('history:name', (rel, id, label, note) => history.name(rel, id, label, note));
h('history:git', (rel) => gitLog.list(notes.relOf(notes.resolve(rel))));
h('history:git-get', (rel, hash) => gitLog.show(notes.relOf(notes.resolve(rel)), hash));
h('history:deleted', () => history.deleted());
h('history:clear', (rel) => history.clear(rel));
h('history:usage', () => history.usage());
h('history:creators', () => history.creators());
h('app:user-name', () => { try { const n = os.userInfo().username || ''; return n.charAt(0).toUpperCase() + n.slice(1); } catch { return ''; } });
h('fs:backlinks', (rel) => notes.backlinks(rel));
h('fs:unlinked', (rel) => notes.unlinkedMentions(rel));
h('fs:broken-links', (rel) => notes.brokenLinks(rel));
h('fs:list', () => notes.list({ limit: 5000 }));
h('fs:save-image', (noteRel, name, bytes) => assets.save(noteRel, name, bytes));
h('fs:pick-image', async (noteRel) => {
  if (!app.isPackaged && process.env.FOLIO_PICK_IMAGE) return assets.importFile(noteRel, process.env.FOLIO_PICK_IMAGE); // tests: stands in for the dialog
  const r = await dialog.showOpenDialog(win, { title: tl('dlg', 'Insert image'), properties: ['openFile'], filters: [{ name: tl('dlg', 'Images'), extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  return assets.importFile(noteRel, r.filePaths[0]);
});
h('fs:pick-images', async (noteRel) => { // several pictures at once (Insert → Photo album), at most 60, in the order chosen
  if (!app.isPackaged && process.env.FOLIO_PICK_IMAGE) return Promise.all(process.env.FOLIO_PICK_IMAGE.split('|').map((f) => assets.importFile(noteRel, f))); // tests: stands in for the dialog
  const r = await dialog.showOpenDialog(win, { title: tl('dlg', 'Insert image'), properties: ['openFile', 'multiSelections'], filters: [{ name: tl('dlg', 'Images'), extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif'] }] });
  if (r.canceled || !r.filePaths.length) return [];
  if (r.filePaths.length > 60) throw new Error('Choose up to 60 pictures at a time.');
  const out = []; for (const f of r.filePaths) out.push(await assets.importFile(noteRel, f)); return out;
});
/** a PowerPoint file or template to import: its name and bytes (FOLIO_IMPORT_FILE stands in for the dialog in tests) */
h('qa:start', (title) => startQa(String(title || '').slice(0, 80)));
h('qa:poll', () => pollQa());
h('qa:stop', () => stopQa());
let importN = 0;
h('fs:pick-office', async () => {
  const dev = !app.isPackaged && process.env.FOLIO_IMPORT_FILE;
  const r = dev ? { filePaths: [process.env.FOLIO_IMPORT_FILE.split('|')[importN++ % process.env.FOLIO_IMPORT_FILE.split('|').length]] } : await dialog.showOpenDialog(win, { title: tl('dlg', 'Import PowerPoint'), properties: ['openFile'], filters: [{ name: 'PowerPoint', extensions: ['pptx', 'potx', 'potm', 'otp', 'odp'] }] });
  if (r.canceled || !r.filePaths?.[0]) return null;
  const file = r.filePaths[0];
  if (!/\.(pptx|potx|potm|otp|odp)$/i.test(file)) throw new Error('Choose a .pptx, .potx, .potm, .otp or .odp file.');
  const bytes = await readFileCapped(file, 300 * 1024 * 1024, 'This file is too large to import (over 300 MB).'); // one handle: the limit holds for what is read
  return { name: path.basename(file).replace(/\.(pptx|potx|potm|otp|odp)$/i, ''), ext: path.extname(file).slice(1).toLowerCase(), bytes: new Uint8Array(bytes) }; // an owned copy: a small Buffer can be a view on Node's shared pool
});
h('fs:pick-media', async (noteRel, kind) => {
  const FILTERS = {
    font: [{ name: tl('dlg', 'Fonts'), extensions: ['woff2', 'woff', 'ttf', 'otf'] }],
    video: [{ name: tl('dlg', 'Video'), extensions: ['mp4', 'webm', 'mov', 'm4v'] }],
    audio: [{ name: tl('dlg', 'Audio'), extensions: ['mp3', 'm4a', 'wav', 'ogg', 'aac', 'flac'] }],
    pdf: [{ name: 'PDF', extensions: ['pdf'] }],
    file: [],
  };
  const TITLES = { font: tl('dlg', 'Add a font file'), video: tl('dlg', 'Insert a video'), audio: tl('dlg', 'Insert audio'), pdf: tl('dlg', 'Insert a PDF'), file: tl('dlg', 'Attach a file') };
  const r = await dialog.showOpenDialog(win, { title: TITLES[kind] || tl('dlg', 'Insert video or audio'), properties: ['openFile'], filters: FILTERS[kind] ?? [{ name: tl('dlg', 'Video and audio'), extensions: ['mp4', 'webm', 'mov', 'm4v', 'mp3', 'm4a', 'wav', 'ogg', 'aac', 'flac'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  return assets.importFile(noteRel, r.filePaths[0]);
});
h('fs:pick-model', async (noteRel) => {
  // a .glb, or a .gltf with everything inside it; checked before anything is copied into the asset folder
  const dev = !app.isPackaged && process.env.FOLIO_PICK_MODEL;
  const r = dev ? { filePaths: [process.env.FOLIO_PICK_MODEL] } : await dialog.showOpenDialog(win, { title: tl('dlg', 'Insert a 3D model'), properties: ['openFile'], filters: [{ name: tl('dlg', '3D models'), extensions: ['glb', 'gltf'] }] });
  if (r.canceled || !r.filePaths?.[0]) return null;
  // one open handle: the size, the bytes that are checked and the bytes that are saved are the same file (no check-then-use gap)
  const file = r.filePaths[0]; const fh = await fs.open(file, 'r'); let bytes;
  try {
    const st = await fh.stat();
    if (!st.isFile()) throw new Error(t('model.not-a-file'));
    if (st.size > MAX_MODEL_BYTES) throw new Error(t('model.err-too-big'));
    bytes = await fh.readFile();
  } finally { await fh.close(); }
  // main only checks type, size and path; the content check (JSON of up to 60 MB) runs in the window, which then saves the bytes
  if (!/\.(glb|gltf)$/i.test(file)) throw new Error(t('model.err-ext'));
  if (!bytes.length) throw new Error(t('model.err-empty'));
  return { name: path.basename(file), bytes: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) };
});
/* screen and window capture. The app page can only ask main to open the picker; main lists the sources for the picker window alone,
   records the choice, and answers: for a screenshot the saved asset, for a recording a one-shot grant for the chosen source (capture.js) */
h('capture:pick', async (mode, noteRel) => {
  if (mode !== 'shot' && mode !== 'record') throw new Error('Unknown capture mode.');
  const note = mode === 'shot' ? String(noteRel) : null;
  if (note) notes.resolve(note); // the note must be a real path inside the folder, before anything is shown
  const ws = settings.workspace; // the folder that was open when the picker opened: the picture is saved there or nowhere
  const pick = await picker.open({ mode });
  if (!pick) return null;
  if (settings.workspace !== ws) throw new Error(t('capture.workspace-changed-pick'));
  if (mode === 'shot') {
    await new Promise((r) => setTimeout(r, 350)); // the picker is gone from the screen before the picture is taken
    const png = await capture.still(pick.id);
    if (settings.workspace !== ws) throw new Error(t('capture.workspace-changed-pick')); // another folder was opened meanwhile: nothing is written into it
    return { src: await assets.save(note, `screenshot-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`, png) };
  }
  const armed = capture.arm(pick.id); // the next display-media request from the app window gets exactly this source, once
  return { name: pick.name, mic: pick.mic, fake: !!armed.fake };
});
h('capture:disarm', () => capture.disarm());
/* assets: files a page lost, files a page needs, unused and missing files, migration from assets/ */
/* property types chosen per name, kept beside the history: <workspace>/.folio/property-types.json */
const typesFile = () => path.join(notes.root(), '.folio', 'property-types.json');
h('props:types', async () => { try { return JSON.parse(await fs.readFile(typesFile(), 'utf8')); } catch { return {}; } });
h('props:set-type', async (key, type) => {
  if (typeof key !== 'string' || !/^[A-Za-z_][\w .-]{0,40}$/.test(key) || !['text', 'number', 'checkbox', 'date', 'datetime', 'list', 'tags', 'link'].includes(type)) throw new Error('Not a property type.');
  let cur = {}; try { cur = JSON.parse(await fs.readFile(typesFile(), 'utf8')); } catch {}
  cur[key.toLowerCase()] = type; await fs.mkdir(path.dirname(typesFile()), { recursive: true }); await writeAtomic(typesFile(), JSON.stringify(cur, null, 1)); return cur;
});
h('assets:sync', async (noteRel, before, after) => ({ ...(await assets.heal(noteRel, after)), orphans: await assets.orphans(noteRel, before, after), refs: [...assets.refsOf(noteRel, after)] }));
h('assets:restore', async (paths) => { let n = 0; for (const p of paths.slice(0, 500)) if (await assets.restore(p).catch(() => false)) n++; return n; });
h('assets:heal', (noteRel, text) => assets.heal(noteRel, text));
h('assets:remove', async (paths, permanent, { onlyUnused = true } = {}) => { const list = paths.slice(0, 500); const busy = onlyUnused ? await assets.stillUsed(list) : new Set(); let n = 0; for (const p of list) if (!busy.has(p) && await assets.remove(p, { permanent: !!permanent }).catch(() => false)) n++; return n; });
h('assets:usage', () => assets.usage());
h('assets:migrate', () => assets.migrateLegacy({ onBefore: (f, t) => keep(f, t, { reason: 'assets', force: true }) }));
h('assets:reveal', (assetRel) => { const abs = notes.resolve(assetRel, { allowAsset: true }); shell.showItemInFolder(abs); });
h('fs:abs-url', (rel) => pathToFileURL(notes.resolve(rel, { allowAsset: true })).href); // percent-encoded, so a literal %2e in a name is never decoded into a dot by the page
h('shell:open', (url) => { if (/^(https?|mailto):/.test(url)) shell.openExternal(url); });
/* open a file of the workspace (an attached PDF, a document) with the system's app */
/* templates (D9): the community gallery and links to Markdown files. Text only, 1 MB at most, HTTPS (or this machine) */
const TEMPLATE_MAX = 1024 * 1024;
h('templates:fetch', async (url) => {
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 12000);
  try {
    // every address, the first and each redirect, must be https on the public internet; only the link the person gave may be http on this machine, a redirect never may; so a link cannot reach the local network
    let target = new URL(String(url)), res;
    for (let hop = 0; ; hop++) {
      if (hop > 5) throw new Error('Too many redirects.');
      const local = hop === 0 && target.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(target.hostname);
      if (target.protocol !== 'https:' && !local) throw new Error('Only https:// links can be downloaded.');
      if (!local) await assertPublicHost(target.hostname);
      res = await net.fetch(target.href, { signal: ctl.signal, redirect: 'manual' });
      const next = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
      if (!next) break;
      target = new URL(next, target);
    }
    if (!res.ok) throw new Error(`The server answered ${res.status}.`);
    const type = res.headers.get('content-type') || '';
    if (/^(image|video|audio|application\/(pdf|zip|octet-stream))/i.test(type)) throw new Error('That link is not a text file.');
    if (Number(res.headers.get('content-length')) > TEMPLATE_MAX) throw new Error('That file is larger than 1 MB.');
    const chunks = []; let size = 0; const reader = res.body?.getReader(); if (!reader) return ''; // an empty answer is an empty template
    for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > TEMPLATE_MAX) { ctl.abort(); throw new Error('That file is larger than 1 MB.'); } chunks.push(value); }
    return Buffer.concat(chunks).toString('utf8');
  } catch (e) { throw new Error(e.name === 'AbortError' ? 'The download took too long.' : e.message); } finally { clearTimeout(timer); }
});
h('templates:import-files', async () => {
  const r = await dialog.showOpenDialog(win, { title: tl('dlg', 'Import templates'), properties: ['openFile', 'multiSelections'], filters: [{ name: tl('dlg', 'Markdown'), extensions: ['md', 'markdown', 'txt'] }] });
  if (r.canceled) return [];
  const out = [];
  for (const f of r.filePaths.slice(0, 50)) { const buf = await readFileCapped(f, TEMPLATE_MAX, 'too big').catch((e) => (e.message === 'too big' ? null : Promise.reject(e))); if (!buf) continue; out.push({ name: path.basename(f).replace(/\.(md|markdown|txt)$/i, ''), text: buf.toString('utf8') }); } // a file over the limit is skipped, as before
  return out;
});
/* Download in a picture's or media file's options: a copy of a workspace file, where the person chooses (FOLIO_EXPORT_DIR in tests) */
h('fs:save-copy', async (rel) => {
  const abs = notes.resolve(rel, { allowAsset: true }); if (!(await fs.stat(abs)).isFile()) throw new Error('That is not a file.');
  const name = path.basename(abs).replace(/^[0-9a-f]{8}-(?=.)/, '');
  const r = !app.isPackaged && process.env.FOLIO_EXPORT_DIR ? { filePath: path.join(process.env.FOLIO_EXPORT_DIR, name) } : await dialog.showSaveDialog(win, { defaultPath: name });
  if (r.canceled || !r.filePath) return null;
  const out = path.extname(name) ? await exportPath(r.filePath, path.extname(name).slice(1)) : !path.extname(r.filePath) ? r.filePath : (() => { throw new Error('This file has no extension; save the copy without one.'); })();
  await fs.copyFile(abs, out); return out;
});
h('shell:open-file', async (rel) => { const abs = notes.resolve(rel, { allowAsset: true }); if (!mayOpenWithSystem(abs)) throw new Error('Folio opens documents and media only, not programs or scripts.'); if (!(await fs.stat(abs)).isFile()) throw new Error('That is not a file.'); const err = await shell.openPath(abs); if (err) throw new Error(err); return true; });
h('clipboard:write', (text) => clipboard.writeText(text));
h('clipboard:read', async () => ({ text: await clipboard.readText(), html: typeof clipboard.readHTML === 'function' ? clipboard.readHTML() : '' })); // Electron 45: readText is async, readHTML is gone
/* Word and HTML documents become pages: Word is read here with mammoth, the renderer turns the HTML into Markdown. Exports
   of other apps too (importers.js): WorkFlowy .opml, Evernote .enex, Notion .zip, Dropbox Paper and Quip .md */
h('import:document', async () => {
  const pick = !app.isPackaged && process.env.FOLIO_IMPORT_FILE ? { filePaths: [process.env.FOLIO_IMPORT_FILE] } : await dialog.showOpenDialog(win, { title: tl('dlg', 'Import a document'), properties: ['openFile'], filters: [{ name: tl('dlg', 'Documents'), extensions: ['docx', 'html', 'htm', 'md', 'markdown', 'opml', 'enex', 'zip'] }] });
  const f = pick.filePaths?.[0]; if (pick.canceled || !f) return null;
  // one handle: the size is checked and the bytes read from the same open file (no check-then-read by path)
  const fh = await fs.open(f, 'r'); let buf;
  try { const st = await fh.stat(); if (!st.isFile()) throw new Error('That is not a file.'); const max = /\.zip$/i.test(f) ? 300 : 60; if (st.size > max * 1024 * 1024) throw new Error(`That file is larger than ${max} MB.`); /* a Notion zip: up to 300 MB, as unpacked */ buf = await fh.readFile(); } finally { await fh.close(); }
  const text = () => buf.toString('utf8');
  const name = path.basename(f).replace(/\.(docx|html?|md|markdown|opml|enex|zip)$/i, '');
  if (/\.html?$/i.test(f)) return { name, html: text(), messages: [] };
  if (/\.(md|markdown)$/i.test(f)) return { name, markdown: text(), messages: [] };
  if (/\.opml$/i.test(f)) return { ...opmlToMarkdown(text()), messages: [] };
  if (/\.enex$/i.test(f)) return { name, notes: enexNotes(text()), messages: [] };
  if (/\.zip$/i.test(f)) { const { default: JSZip } = await import('jszip'); return { name, ...(await notionPages(await JSZip.loadAsync(buf))), messages: [] }; }
  const { default: mammoth } = await import('mammoth');
  const r = await mammoth.convertToHtml({ buffer: buf }, {
    styleMap: ["p[style-name='Title'] => h1:fresh", "p[style-name='Subtitle'] => p > em:fresh", "p[style-name='Quote'] => blockquote > p:fresh", "p[style-name='Intense Quote'] => blockquote > p:fresh", "r[style-name='Code'] => code", "p[style-name='Code'] => pre:separator('\\n')", 'highlight => mark'],
    convertImage: mammoth.images.imgElement((img) => img.read('base64').then((b) => ({ src: `data:${img.contentType};base64,${b}` }))),
  });
  return { name, html: r.value, messages: r.messages.filter((m) => m.type === 'warning').slice(0, 5).map((m) => m.message) };
});

/* a folder and its sub-pages as plain Markdown files with an index.md (folder-export.js), into a new folder the person picks */
h('export:folder', async (rel) => {
  const abs = notes.resolve(rel, { notRoot: true }); if (!(await fs.stat(abs)).isDirectory()) throw new Error('That is not a folder.');
  const name = path.basename(abs);
  const parent = !app.isPackaged && process.env.FOLIO_EXPORT_DIR ? process.env.FOLIO_EXPORT_DIR : (await dialog.showOpenDialog(win, { title: tl('dlg', 'Export folder'), properties: ['openDirectory', 'createDirectory'] })).filePaths?.[0];
  if (!parent) return null;
  const [parentAbs, realAbs] = await Promise.all([fs.realpath(parent), fs.realpath(abs)]); // links followed: a link into the folder is inside it
  if (parentAbs === realAbs || parentAbs.startsWith(realAbs + path.sep)) throw new Error('Pick a folder outside the one you export.');
  let dest = null; // a new folder, made here and now: "Name", else "Name 2"… (mkdir fails on one that exists, so no check-then-create)
  for (let i = 1; !dest && i < 1000; i++) { const d = path.join(parentAbs, i === 1 ? name : `${name} ${i}`); try { await fs.mkdir(d); dest = d; } catch (e) { if (e.code !== 'EEXIST') throw e; } }
  if (!dest) throw new Error('Could not make the export folder.');
  const n = await exportFolder(abs, dest, name);
  if (!process.env.FOLIO_EXPORT_DIR) shell.showItemInFolder(path.join(dest, 'index.md'));
  return { dest, pages: n };
});
h('export:html', async (rel, html) => {
  const htmlName = rel.replace(/\.\w+$/, '.html').split('/').pop();
  const r = !app.isPackaged && process.env.FOLIO_EXPORT_DIR ? { filePath: path.join(process.env.FOLIO_EXPORT_DIR, htmlName) } : await dialog.showSaveDialog(win, { defaultPath: htmlName, filters: [{ name: 'HTML', extensions: ['html'] }] }); // tests: no dialog, as for PDF
  if (r.canceled || !r.filePath) return null;
  const out = await exportPath(r.filePath, 'html');
  await fs.writeFile(out, html, 'utf8'); if (!process.env.FOLIO_EXPORT_DIR) shell.showItemInFolder(out); return out;
});
h('export:binary', async (rel, ext, bytes) => {
  // one extension (excalidraw) or a double one whose last part the save dialog filters by (drawio.svg)
  if (!/^[a-z0-9]{1,10}(\.[a-z0-9]{1,4})?$/i.test(ext || '')) throw new Error('Unsupported file type.');
  const base = rel.split('/').pop().replace(/(\.(slides|board|sheet))?\.\w+$/, '');
  const r = !app.isPackaged && process.env.FOLIO_EXPORT_DIR ? { filePath: path.join(process.env.FOLIO_EXPORT_DIR, `${base}.${ext}`) } : await dialog.showSaveDialog(win, { defaultPath: `${base}.${ext}`, filters: [{ name: ext.toUpperCase(), extensions: [ext.split('.').pop()] }] });
  if (r.canceled || !r.filePath) return null;
  const out = await exportPath(r.filePath, ext);
  await fs.writeFile(out, Buffer.from(bytes)); if (!process.env.FOLIO_EXPORT_DIR) shell.showItemInFolder(out); return out;
});
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.avif': 'image/avif', '.bmp': 'image/bmp', '.ico': 'image/x-icon', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.aac': 'audio/aac', '.flac': 'audio/flac', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf' };
const MAX_REMOTE = 30 * 1024 * 1024;
const TEST_LOOPBACK = !app.isPackaged && process.env.FOLIO_TEST_LOOPBACK === '1'; // tests only: lets the allowed path be checked against a local server; never in a packaged app
async function readCapped(res, max) {
  const reader = res.body?.getReader(); if (!reader) return Buffer.alloc(0);
  const parts = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel().catch(() => {}); throw new Error('That file is too large to embed.'); }
    parts.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
  }
  return Buffer.concat(parts, size);
}
h('fs:data-url', async (src, noteRel) => {
  if (/^data:/i.test(src)) return 'data:' + src.slice(5); // schemes are case-insensitive; hand back one spelling
  if (/^https?:\/\//i.test(src)) {
    // a note can name any address: no private network (checked by name and by what it resolves to), only images, audio, video, fonts and glTF models, bounded in size and time
    const { net } = await import('electron');
    // follow redirects by hand so every hop is checked before it is requested
    let url = src, res; const signal = AbortSignal.timeout(20000); // one deadline for the whole download, redirects included
    for (let hop = 0; ; hop++) {
      if (hop > 5) throw new Error('Too many redirects.');
      const host = new URL(url).hostname;
      if (!(TEST_LOOPBACK && host === '127.0.0.1')) await assertPublicHost(host);
      res = await net.fetch(url, { redirect: 'manual', signal });
      const next = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
      if (!next) break;
      url = new URL(next, url).href; if (!/^https?:\/\//.test(url)) throw new Error('That address is not a web address.');
    }
    if (!res.ok) throw new Error(`Image download failed (${res.status})`);
    const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const isModel = /^model\/gltf(-binary|\+json)$/.test(type); // a 3D model in a slide (Insert → 3D model's `src`): the same guard and size limit
    if (!isModel && !/^(image|audio|video|font)\//.test(type)) throw new Error('That address is not an image or media file.');
    if (Number(res.headers.get('content-length')) > MAX_REMOTE) throw new Error('That file is too large to embed.'); // the same 30 MB limit for models (below the 60 MB of a local one)
    const buf = await readCapped(res, MAX_REMOTE); // read in pieces: a server that sends no length cannot make Folio hold more than the limit
    return `data:${type};base64,${buf.toString('base64')}`;
  }
  // local files: only inside the open folder, and only media types, so a note cannot pull in files like ~/.ssh/id_rsa
  const rel = decodeURI(src).replace(/^\.\//, '');
  const abs = src.startsWith('file://') ? notes.contain(fileURLToPath(src), { allowAsset: true }) : notes.resolve(path.posix.join(path.posix.dirname(noteRel || ''), rel), { allowAsset: true });
  const mime = MIME[path.extname(abs).toLowerCase()];
  if (!mime) throw new Error('Only images, audio, video and fonts can be embedded.');
  if (/^model\//.test(mime) && (await fs.stat(abs)).size > MAX_MODEL_BYTES) throw new Error(t('model.err-too-big')); // a deck cannot make the window hold a huge model
  const buf = await fs.readFile(abs);
  return `data:${mime};base64,${buf.toString('base64')}`;
});
// the hidden print window gets its own in-memory session that refuses every request that is not a local file or embedded
// data, so no PDF export (pages, slides, boards, sheets) calls out, whatever the HTML holds (#380)
let printSessionCache = null;
function printSession() {
  if (printSessionCache) return printSessionCache;
  printSessionCache = session.fromPartition('folio-print', { cache: false });
  const local = (url) => { try { const u = new URL(url); return /^(data|blob):$/.test(u.protocol) || (u.protocol === 'file:' && (!u.hostname || u.hostname.toLowerCase() === 'localhost')); } catch { return false; } }; // file://host/… is a network share
  printSessionCache.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !local(d.url) }));
  printSessionCache.setPermissionRequestHandler((_wc, _p, cb) => cb(false)); printSessionCache.setPermissionCheckHandler(() => false); // a print page needs no permission
  return printSessionCache;
}
h('export:pdf', async (rel, html, opts = {}) => {
  const suffix = /^[a-z-]{1,20}$/.test(opts.suffix || '') ? ` ${opts.suffix}` : '';
  const pdfName = rel.replace(/(\.(slides|board|sheet))?\.\w+$/, `${suffix}.pdf`).split('/').pop();
  const r = !app.isPackaged && process.env.FOLIO_EXPORT_DIR ? { filePath: path.join(process.env.FOLIO_EXPORT_DIR, pdfName) } : await dialog.showSaveDialog(win, { defaultPath: pdfName, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (r.canceled || !r.filePath) return null;
  const out = await exportPath(r.filePath, 'pdf');
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-export-')); // owner-only, so nobody can plant a link where the file goes
  const tmp = path.join(tmpDir, 'export.html');
  await fs.writeFile(tmp, html, 'utf8');
  const pw = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false, session: printSession() } });
  let pdf;
  try {
    await pw.loadFile(tmp);
    pdf = await pw.webContents.printToPDF(opts.print ? opts.print : opts.cssPage ? { printBackground: true, preferCSSPageSize: true, margins: { marginType: 'none' } } : { printBackground: true, pageSize: 'A4', margins: { marginType: 'default' } });
  } finally { pw.destroy(); if (!process.env.FOLIO_KEEP_HTML) fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {}); }
  await fs.writeFile(out, pdf); if (!process.env.FOLIO_EXPORT_DIR) shell.showItemInFolder(out); return out;
});

/* slides as pictures: one PNG per slide in a new folder, or an animated GIF. The deck is drawn off screen at its own size
   with scripts off, one slide shown at a time; nothing is downloaded. Video is the next handler. */
h('export:slides', async (rel, html, opts = {}) => {
  const MAX = 500, int = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, Math.round(+v))) : d);
  const W = int(opts.width, 64, 4096, 1280), H = int(opts.height, 64, 4096, 720), count = int(opts.count, 0, Infinity, 0);
  if (!count) throw new Error('This deck has no shown slides to export.');
  if (count > MAX) throw new Error(`This deck shows ${count} slides; pictures and GIFs export at most ${MAX}. Hide some slides or export to PDF.`);
  const gif = opts.format === 'gif';
  // the name comes from the deck's own file, checked against the open folder (a name like ..\x cannot leave the chosen folder)
  const stem = path.basename(notes.resolve(String(rel ?? ''))).replace(/(\.slides)?\.\w+$/, '') || 'Slides';
  const dev = !app.isPackaged && process.env.FOLIO_EXPORT_DIR;
  let target;
  if (gif) {
    const r = dev ? { filePath: path.join(dev, `${stem}.gif`) } : await dialog.showSaveDialog(win, { defaultPath: `${stem}.gif`, filters: [{ name: 'GIF', extensions: ['gif'] }] });
    if (r.canceled || !r.filePath) return null; target = await exportPath(r.filePath, 'gif');
  } else {
    const r = dev ? { filePaths: [dev] } : await dialog.showOpenDialog(win, { title: tl('dlg', 'Export pictures'), properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths?.[0]) return null;
    for (let n = 1; ; n++) { // a new folder, never into an existing one
      const dir = path.join(r.filePaths[0], n === 1 ? `${stem} slides` : `${stem} slides ${n}`);
      try { await fs.mkdir(dir); target = dir; break; } catch (e) { if (e.code !== 'EEXIST' || n > 999) throw e; }
    }
  }
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-export-'));
  const tmp = path.join(tmpDir, 'export.html');
  await fs.writeFile(tmp, html, 'utf8');
  const pw = new BrowserWindow({ show: false, width: W, height: H, useContentSize: true, webPreferences: { sandbox: true, javascript: false, offscreen: true } });
  /* scripts are off, so document.fonts cannot be asked: wait until the page stops repainting (a font swap repaints), at most 1.5 s */
  const settled = () => new Promise((res) => {
    let quiet = null; const cap = setTimeout(done, 1500);
    function done() { clearTimeout(cap); clearTimeout(quiet); pw.webContents.off('paint', onPaint); res(); }
    function onPaint() { clearTimeout(quiet); quiet = setTimeout(done, 100); }
    pw.webContents.on('paint', onPaint); pw.webContents.invalidate();
  });
  /** slide i drawn alone; each picture is written or encoded at once, so only one full-size capture is held at a time */
  const shot = async (i) => {
    const key = await pw.webContents.insertCSS(`html,body{margin:0!important;overflow:hidden!important}body>section.slide{display:none!important}body>section.slide:nth-of-type(${i + 1}){display:block!important;margin:0!important}`);
    await settled();
    try { return await pw.webContents.capturePage({ x: 0, y: 0, width: W, height: H }); } finally { await pw.webContents.removeInsertedCSS(key); }
  };
  try {
    await pw.loadFile(tmp);
    pw.setContentSize(W, H);
    if (!gif) {
      const pad = Math.max(2, String(count).length);
      for (let i = 0; i < count; i++) await fs.writeFile(path.join(target, `${stem} ${String(i + 1).padStart(pad, '0')}.png`), (await shot(i)).toPNG(), { flag: 'wx' });
    } else {
      const scale = Math.min(1, 960 / W); const gw = Math.round(W * scale), gh = Math.round(H * scale); // GIFs stay small: at most 960 wide
      const delays = Array.isArray(opts.delays) ? opts.delays : [];
      async function* frames() {
        for (let i = 0; i < count; i++) { const img = await shot(i); yield { pixels: (scale < 1 ? img.resize({ width: gw, height: gh, quality: 'good' }) : img).toBitmap(), delay: Math.min(655, Math.max(0.02, delays[i] != null && Number.isFinite(+delays[i]) ? +delays[i] : 3)) }; } // advance: 0s is the shortest frame, not 3 s
      }
      await writeAtomic(target, await encodeGif({ width: gw, height: gh, frames: frames(), bgra: true, onFrame: () => new Promise((res) => setImmediate(res)) }));
    }
  } finally { pw.destroy(); fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {}); }
  if (!dev) shell.showItemInFolder(target);
  return target;
});

/* slides as video: MP4 or WebM, drawn frame by frame and encoded with WebCodecs in a hidden window of its own (video-export.js,
   renderer/video-render.js); nothing is downloaded. The file is written once, at the end, so a canceled export leaves nothing. */
let videoJob = null, videoCancelPending = false; // a Cancel that arrives while no job runs yet (the save dialog is open)
const videoExport = createVideoExport({ BrowserWindow, ipcMain, preloadPath: path.join(__dirname, 'video-preload.cjs'), htmlPath: path.join(__dirname, 'renderer', 'video-render.html') });
h('export:video', async (rel, html, opts = {}) => {
  const num = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d);
  const W = Math.round(num(opts.width, 64, 4096, 1280)), H = Math.round(num(opts.height, 64, 4096, 720)), count = Math.round(num(opts.count, 0, Infinity, 0));
  if (!count || !Array.isArray(opts.slides) || opts.slides.length !== count) throw new Error('This deck has no shown slides to export.');
  if (count > MAX_SLIDES) throw new Error(`This deck shows ${count} slides; video exports at most ${MAX_SLIDES}. Hide some slides or export to PDF.`);
  const format = opts.format === 'mp4' ? 'mp4' : opts.format === 'webm' ? 'webm' : null;
  if (!format) throw new Error('Choose MP4 or WebM.');
  if (videoJob || videoExport.busy()) throw new Error('A video is already being made. Wait for it, or cancel it.');
  videoCancelPending = false;
  const stem = path.basename(notes.resolve(String(rel ?? ''))).replace(/(\.slides)?\.\w+$/, '') || 'Slides'; // checked against the open folder, as for pictures
  const dev = !app.isPackaged && process.env.FOLIO_EXPORT_DIR;
  let target;
  if (dev) target = path.join(dev, `${stem}.${format}`);
  else {
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(path.dirname(notes.resolve(String(rel ?? ''))), `${stem}.${format}`), filters: [{ name: tl('dlg', 'Video'), extensions: [format] }] });
    if (r.canceled || !r.filePath) return null; target = await replaceableTarget(await exportPath(r.filePath, format)); // a link writes to its target; read-only is refused before any work
  }
  if (videoCancelPending) { videoCancelPending = false; return null; } // Cancel was pressed while the dialog was open
  const size = videoSize(W, H, opts.quality === 1080 ? 1080 : 720);
  const bytes = (v) => (v instanceof Uint8Array && v.length && v.length <= MAX_CLIP_BYTES ? v : null); // the window already refuses bigger clips with a message
  const clips = (Array.isArray(opts.narration) ? opts.narration : []).flatMap((c) => (Number.isInteger(c?.slide) && c.slide >= 0 && c.slide < count && bytes(c.bytes) ? [{ slide: c.slide, bytes: c.bytes }] : []));
  if (clips.reduce((n, c) => n + c.bytes.length, 0) > MAX_NARRATION_BYTES) throw new Error(`The narration is over ${MAX_NARRATION_BYTES / 2 ** 20} MB in all, too much to put in a video.`);
  const payload = {
    html: String(html), width: W, height: H, size, outWidth: size.width, outHeight: size.height, fps: FPS, format, bitrate: videoBitrate(size.width, size.height),
    slides: opts.slides.map((s) => ({ animations: Array.isArray(s?.animations) ? s.animations : [], objects: (Array.isArray(s?.objects) ? s.objects : []).map((o) => ({ id: String(o?.id ?? '') })), transition: { name: String(s?.transition?.name || 'none'), duration: num(s?.transition?.duration, 0, 10, 0.5) }, advance: s?.advance == null ? null : num(s.advance, 0, 3600, 3) })),
    narration: clips,
  };
  const job = { canceled: false }; videoJob = job; // active until the file is in place, so Cancel works up to the last step
  const host = win; const hostGone = () => { job.canceled = true; videoExport.cancel(); };
  host?.once('closed', hostGone); // the window that asked is gone: nobody wants the video
  let tmp;
  try {
    tmp = await videoExport.run(payload, {
      target,
      onProgress: (n, total) => { if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) { try { win.webContents.send('export:video-progress', { n, total }); } catch { /* closing */ } } },
    });
    if (job.canceled) { await fs.rm(tmp, { force: true }).catch(() => {}); return null; }
    if (dev) { // a test run never replaces a file: the next free name
      for (let n = 1; ; n++) {
        const file = n === 1 ? target : target.replace(/(\.\w+)$/, ` ${n}$1`);
        try { await fs.link(tmp, file); target = file; break; } catch (e) { if (e.code !== 'EEXIST' || n > 999) throw e; }
      }
      await fs.rm(tmp, { force: true });
    } else await replaceWith(target, tmp, { canceled: () => job.canceled }); // the save dialog already asked before replacing a file; mode kept, read-only refused
  } catch (e) { if (tmp) await fs.rm(tmp, { force: true }).catch(() => {}); if (e.code === 'CANCELED' || job.canceled) return null; throw e; }
  finally { host?.removeListener('closed', hostGone); if (videoJob === job) videoJob = null; videoCancelPending = false; }
  if (!dev) shell.showItemInFolder(target);
  return target;
});
h('export:video-cancel', () => { if (videoJob) videoJob.canceled = true; else videoCancelPending = true; videoExport.cancel(); return true; });

/* ---------------- renderer round-trips for app-only tools ---------------- */
const pending = new Map();
function askRenderer(kind, payload, timeout = 4000) {
  return new Promise((resolve, reject) => {
    if (!win) return reject(new Error('Folio has no open window.'));
    const id = crypto.randomUUID();
    const t = setTimeout(() => { pending.delete(id); reject(new Error('Folio did not answer in time.')); }, timeout);
    pending.set(id, (v) => { clearTimeout(t); resolve(v); });
    win.webContents.send('ai:ask', { id, kind, payload });
  });
}
ipcMain.on('ai:answer', (e, { id, value }) => { if (fromApp(e)) pending.get(id)?.(value); });

/* ---------------- MCP ---------------- */
let httpServer = null, mcpServerPort = null, mcpError = null;
const activity = []; // recent AI calls, shown in the AI panel

function mcpStatus() {
  return { enabled: settings.mcpEnabled, port: mcpServerPort, error: mcpError, url: mcpServerPort ? `http://127.0.0.1:${mcpServerPort}/mcp` : null, allowWrite: settings.allowWrite, activity: activity.slice(0, 30) };
}
function logActivity(entry) {
  activity.unshift({ ...entry, at: Date.now() });
  activity.length = Math.min(activity.length, 60);
  win?.webContents.send('ai:activity', mcpStatus());
}

const appBackend = {
  capabilities: () => ({ app: true, write: settings.allowWrite }),
  async call(name, args, ctx) {
    const tool = TOOLS.find((t) => t.name === name);
    if (!tool) throw new Error(`Unknown tool ${name}`);
    if (tool.write && !settings.allowWrite) throw new Error('Folio is set to read-only for AI assistants. The user can allow edits in Folio → AI.');
    if (!settings.workspace) throw new Error('No folder is open in Folio. Ask the user to open one.');
    assertUnlocked(tool, args, { notes, lockedPages: settings.lockedPages, workspace: settings.workspace }); // X3: a locked page takes no AI edit and is not moved
    logActivity({ client: ctx.client, tool: name, path: args.path || args.from || args.query || '' });
    return runTool(notes, name, args, {
      history, client: ctx.client, expect: ctx?.expect, isLocked: (rel) => isLockedPage(settings.lockedPages, settings.workspace, rel),
      onWrite: async (r) => {
        if (r.before != null) await keep(r.path, r.before, { reason: 'before-ai', force: true });
        const aiKept = (await keep(r.path, r.after, { by: ctx.client || 'AI', reason: 'ai', force: true })) !== false;
        ownWrites.set(notes.resolve(r.path), r.after);
        const orphans = r.before != null ? await assets.orphans(r.path, r.before, r.after).catch(() => []) : [];
        win?.webContents.send('ai:edit', { ...r, client: ctx.client, orphans, aiKept });
      },
      onMove: async (r) => win?.webContents.send('ai:move', { ...r, client: ctx.client }),
      sheets: (method, payload, notePath) => sheetsEngine.callFor(method, payload, { note: notes.relOf(notes.resolve(notePath)) }),
      requests: { pending: () => requests.pending(), finish: (id, reply) => { const r = requests.finish(id, reply); win?.webContents.send('ai:request-done', { ...r, client: ctx.client }); return r; } },
      openNote: () => askRenderer('open-note'),
      showNote: (a) => { win?.show(); win?.focus(); return askRenderer('show-note', a); },
    });
  },
};

// local models for the chat: download with consent and a llama.cpp server on this computer (shares the notes feature's installer)
const chatLocal = createLocal({ installer: features.installer, h, settings, saveSettings, dir: () => app.getPath('userData') });
// slides: remove a picture's background; the model downloads only after the person confirms (src/main/matting.js)
createMatting({ installer: features.installer, h, utilityProcess, workerPath: path.join(__dirname, 'matting-worker.cjs') });
// boards: PlantUML diagrams; the renderer downloads only after the person confirms (src/main/plantuml.js)
createPlantuml({ installer: features.installer, h });
// chat mode: an AI chat bound to the open folder; runs the same tools as an outside MCP client, behind approvals
chat = createChat({
  onConfig: () => notifyAssistant(), recording: () => features.active(),
  webFetcher: chatWebFetch, // the chat's internet: its own session, no cookies of the app
  local: chatLocal, h, getWin: () => win, settings, saveSettings, notes, backend: appBackend, TOOLS, safeStorage, guardAsset,
  keyFile: () => path.join(app.getPath('userData'), 'ai-keys.json'), planFile: () => path.join(app.getPath('userData'), 'ai-plan.json'),
  openExternal: (url) => { if (/^https:\/\/auth\.openai\.com\//.test(url)) shell.openExternal(url); }, // the sign-in page of OpenAI, nothing else
  mkdir: async (rel) => { guardAsset(rel); await fs.mkdir(notes.resolve(rel, { notRoot: true }), { recursive: true }); },
  trash: async (rel) => { // the chat deletes notes and folders, never other kinds of file
    const st = await fs.stat(notes.resolve(rel, { notRoot: true })).catch(() => null);
    if (!st) throw new Error('That path does not exist.');
    if (!st.isDirectory() && !NOTE_EXT.includes(path.extname(rel).toLowerCase())) throw new Error('Only notes and folders can be deleted from the chat.');
    return trashPath(rel);
  }, askOpenNote: () => askRenderer('open-note', null, 800),
});

function tokenOk(header) {
  const a = Buffer.from(String(header || '')), b = Buffer.from(`Bearer ${settings.token}`);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function allowedHost(req) {
  const host = (req.headers.host || '').split(':')[0];
  if (!['127.0.0.1', 'localhost'].includes(host)) return false;
  const origin = req.headers.origin;
  return !origin || /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin);
}
async function readBody(req) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 8e6) throw new Error('Body too large'); chunks.push(c); }
  const s = Buffer.concat(chunks).toString('utf8');
  return s ? JSON.parse(s) : undefined;
}
function startMcp() {
  return new Promise((resolve) => {
    if (!settings.mcpEnabled) { mcpServerPort = null; writeBridge(); win?.webContents.send('ai:activity', mcpStatus()); return resolve(); }
    httpServer = http.createServer(async (req, res) => {
      const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
      try {
        if (!allowedHost(req)) return send(403, { error: 'Forbidden host or origin' });
        const url = new URL(req.url, 'http://127.0.0.1');
        if (url.pathname === '/health') return send(200, { ok: true, app: 'folio' });
        if (!tokenOk(req.headers.authorization)) return send(401, { error: 'Missing or wrong token. Copy it from Folio → AI.' });
        if (url.pathname === '/api/tool' && req.method === 'POST') {
          const { name, args, client } = await readBody(req);
          try { return send(200, { ok: true, value: await appBackend.call(name, args || {}, { client: client || 'AI assistant' }) }); }
          catch (e) { return send(200, { ok: false, error: e.message }); }
        }
        if (url.pathname === '/mcp') {
          if (req.method !== 'POST') return send(405, { error: 'Stateless server: POST only' });
          const body = await readBody(req);
          const label = String(req.headers['x-folio-client'] || '') || null;
          const profile = url.searchParams.get('profile') || undefined;
          try { profileFilter(profile); } catch (e) { return send(400, { error: e.message }); }
          const server = buildServer(appBackend, { clientLabel: () => label, profile });
          const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
          res.on('close', () => { transport.close(); server.close(); });
          await server.connect(transport);
          return transport.handleRequest(req, res, body);
        }
        send(404, { error: 'Not found' });
      } catch (e) { if (!res.headersSent) send(500, { error: e.message }); }
    });
    httpServer.on('error', (e) => {
      mcpError = e.code === 'EADDRINUSE' ? `Port ${settings.mcpPort} is taken by another app.` : e.message;
      mcpServerPort = null; writeBridge(); win?.webContents.send('ai:activity', mcpStatus()); resolve();
    });
    httpServer.listen(settings.mcpPort, '127.0.0.1', () => {
      mcpError = null; mcpServerPort = httpServer.address().port; writeBridge(); win?.webContents.send('ai:activity', mcpStatus()); resolve();
    });
  });
}
async function restartMcp() {
  if (httpServer) await new Promise((r) => httpServer.close(() => r()));
  httpServer = null; mcpServerPort = null;
  await startMcp();
}
h('mcp:status', () => mcpStatus());
h('mcp:token', () => settings.token);
h('ai:ask', (r) => ({ ...requests.add(r), pending: requests.count() }));
h('mcp:rotate-token', () => { settings.token = crypto.randomBytes(24).toString('hex'); saveSettings(); return settings.token; });

/* ---------------- connections to AI clients ---------------- */
function stdioScript() {
  return path.join(__dirname, 'mcp-stdio.mjs').replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
}
function stdioEntry() {
  // Windows: a GUI exe gets no stdin from its parent, so the bridge runs as Node there (the RunAsNode fuse stays on, see build/afterPack.cjs)
  if (isWin) return { command: process.execPath, args: [stdioScript(), '--bridge', BRIDGE_FILE()], env: { ELECTRON_RUN_AS_NODE: '1' } };
  return { command: process.execPath, args: [...(app.isPackaged ? [] : [app.getAppPath()]), '--mcp-stdio', '--bridge', BRIDGE_FILE()] };
}
const home = os.homedir();
const appData = isMac ? path.join(home, 'Library', 'Application Support') : (process.env.APPDATA || path.join(home, 'AppData', 'Roaming'));
const TARGETS = {
  claude: { name: 'Claude Desktop', file: path.join(appData, 'Claude', 'claude_desktop_config.json'), key: 'mcpServers', shape: (e) => e, restart: 'Quit and reopen Claude Desktop.' },
  cursor: { name: 'Cursor', file: path.join(home, '.cursor', 'mcp.json'), key: 'mcpServers', shape: (e) => e, restart: 'Cursor picks it up in Settings → MCP.' },
  vscode: { name: 'VS Code (Copilot)', file: path.join(appData, 'Code', 'User', 'mcp.json'), key: 'servers', shape: (e) => ({ type: 'stdio', ...e }), restart: 'Start it from the MCP view in VS Code.' },
  windsurf: { name: 'Windsurf', file: path.join(home, '.codeium', 'windsurf', 'mcp_config.json'), key: 'mcpServers', shape: (e) => e, restart: 'Refresh in Windsurf → Cascade → MCP.' },
  lmstudio: { name: 'LM Studio', file: path.join(home, '.lmstudio', 'mcp.json'), key: 'mcpServers', shape: (e) => e, restart: 'LM Studio reloads mcp.json on save.' },
};
function quote(s) { if (isWin) return /[\s"]/.test(s) ? `"${s.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"` : s; return /^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`; } // POSIX: single quotes, so $() and backticks in a path stay text
async function readJson(file) {
  try { const t = await fs.readFile(file, 'utf8'); return t.trim() ? JSON.parse(t) : {}; }
  catch (e) { if (e.code === 'ENOENT') return {}; throw new Error(`Could not read ${file}: ${e.message}`); }
}
h('connections:list', async () => {
  const entry = stdioEntry();
  const list = [];
  for (const [id, t] of Object.entries(TARGETS)) {
    // a pre-1.2.3 entry (no --mcp-stdio) still works but shows Connect, which rewrites it
    let installed = false, appPresent = fss.existsSync(path.dirname(t.file));
    try { const cur = (await readJson(t.file))?.[t.key]?.folio; installed = !!cur && Array.isArray(cur.args) && (cur.args.includes('--mcp-stdio') || (isWin && cur.args.some((a) => /[\\/]mcp-stdio\.mjs$/.test(a)) && cur.env?.ELECTRON_RUN_AS_NODE === '1')); } catch {}
    list.push({ id, name: t.name, file: t.file, installed, appPresent, restart: tl('dlg', t.restart), snippet: JSON.stringify({ [t.key]: { folio: t.shape(entry) } }, null, 2) });
  }
  const cli = `claude mcp add folio --scope user${entry.env ? ' -e ELECTRON_RUN_AS_NODE=1' : ''} -- ${[entry.command, ...entry.args].map(quote).join(' ')}`;
  return { list, claudeCode: cli, httpUrl: mcpServerPort ? `http://127.0.0.1:${mcpServerPort}/mcp` : null };
});
h('connections:install', async (id) => {
  const t = TARGETS[id]; if (!t) throw new Error('Unknown app');
  const cfg = await readJson(t.file);
  if (fss.existsSync(t.file)) await fs.copyFile(t.file, t.file + '.folio-backup');
  cfg[t.key] = { ...(cfg[t.key] || {}), folio: t.shape(stdioEntry()) };
  await fs.mkdir(path.dirname(t.file), { recursive: true });
  await writeAtomic(t.file, JSON.stringify(cfg, null, 2));
  return { file: t.file, restart: tl('dlg', t.restart) };
});
h('connections:remove', async (id) => {
  const t = TARGETS[id]; const cfg = await readJson(t.file);
  if (cfg[t.key]?.folio) { delete cfg[t.key].folio; await writeAtomic(t.file, JSON.stringify(cfg, null, 2)); }
  return true;
});

/* ---------------- menu ---------------- */
function buildMenu() {
  const cmd = (id) => () => win?.webContents.send('menu:command', id);
  const template = [
    ...(isMac ? [{ label: 'Folio', submenu: [{ role: 'about' }, { type: 'separator' }, { label: tl('menu', 'Settings…'), accelerator: 'Cmd+,', click: cmd('settings') }, { type: 'separator' }, { role: 'services' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] }] : []),
    { label: tl('menu', 'File'), submenu: [
      { label: tl('menu', 'New Note'), accelerator: 'CmdOrCtrl+N', click: cmd('new-note') },
      { label: tl('menu', 'Open Folder…'), accelerator: 'CmdOrCtrl+O', click: cmd('open-folder') },
      // the window binds Mod+P itself; on Windows and Linux the menu only shows it (no second, system-wide binding). On macOS
      // the menu keeps its key equivalent and the window drops a duplicate arrival (openQuickSearch in app.js)
      { label: tl('menu', 'Quick Open…'), accelerator: 'CmdOrCtrl+P', registerAccelerator: isMac, click: cmd('quick-open') },
      { type: 'separator' },
      { label: tl('menu', 'Save'), accelerator: 'CmdOrCtrl+S', click: cmd('save') },
      { label: tl('menu', 'Close Tab'), accelerator: 'CmdOrCtrl+W', click: cmd('close-tab') },
      { label: tl('menu', 'Reopen Closed Tab'), accelerator: 'CmdOrCtrl+Shift+T', click: cmd('reopen-tab') },
      { type: 'separator' },
      { label: tl('menu', 'Import Word or HTML…'), click: cmd('import-document') },
      { label: tl('menu', 'Import PowerPoint…'), click: cmd('import-pptx') },
      { type: 'separator' },
      { label: tl('menu', 'Export…'), accelerator: 'CmdOrCtrl+Shift+E', click: cmd('export') },
      { label: tl('menu', 'Export as PDF…'), click: cmd('export-pdf') },
      { label: tl('menu', 'Export as Word…'), click: cmd('export-docx') },
      { label: tl('menu', 'Export as HTML…'), click: cmd('export-html') },
      { label: tl('menu', 'Export as Portable Markdown…'), click: cmd('export-md') },
      { label: tl('menu', 'Export Slides as PowerPoint…'), click: cmd('export-pptx') },
      { label: tl('menu', 'Export Handouts…'), click: cmd('export-handouts') },
      { label: tl('menu', 'Export Notes Pages…'), click: cmd('export-notes') },
      ...(isMac ? [] : [{ type: 'separator' }, { label: tl('menu', 'Settings…'), accelerator: 'Ctrl+,', click: cmd('settings') }, { role: 'quit' }]),
    ] },
    { label: tl('menu', 'Edit'), submenu: [
      { label: tl('menu', 'Undo'), accelerator: 'CmdOrCtrl+Z', click: cmd('undo') },
      { label: tl('menu', 'Redo'), accelerator: isMac ? 'Cmd+Shift+Z' : 'Ctrl+Shift+Z', click: cmd('redo') },
      ...(isMac ? [] : [{ label: tl('menu', 'Redo'), accelerator: 'Ctrl+Y', visible: false, click: cmd('redo') }]),
      { label: tl('menu', 'Undo File Action'), accelerator: 'CmdOrCtrl+Alt+Z', click: cmd('undo-file') },
      { label: tl('menu', 'Redo File Action'), accelerator: 'CmdOrCtrl+Alt+Shift+Z', click: cmd('redo-file') },
      { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { label: tl('menu', 'Paste as Plain Text'), accelerator: 'CmdOrCtrl+Shift+V', click: cmd('paste-plain') }, { role: 'selectAll' }, { type: 'separator' },
      { label: tl('menu', 'Find in Note'), accelerator: 'CmdOrCtrl+F', click: cmd('find') },
      { label: tl('menu', 'Find and Replace…'), accelerator: process.platform === 'darwin' ? 'Cmd+Alt+H' : 'Ctrl+H', click: cmd('replace') },
      { label: tl('menu', 'Search All Notes'), accelerator: 'CmdOrCtrl+Shift+F', click: cmd('search') }] },
    { label: tl('menu', 'Format'), submenu: [
      { label: tl('menu', 'Bold'), accelerator: 'CmdOrCtrl+B', click: cmd('bold') },
      { label: tl('menu', 'Italic'), accelerator: 'CmdOrCtrl+I', click: cmd('italic') },
      { label: tl('menu', 'Link'), accelerator: 'CmdOrCtrl+K', click: cmd('link') },
      { label: tl('menu', 'Inline Code'), accelerator: 'CmdOrCtrl+E', click: cmd('code') },
      { label: tl('menu', 'Task'), accelerator: 'CmdOrCtrl+L', click: cmd('task') }] },
    { label: tl('menu', 'Go'), submenu: [
      { label: tl('menu', 'Back'), accelerator: isMac ? 'Cmd+Alt+Left' : 'Alt+Left', click: cmd('nav-back') },
      { label: tl('menu', 'Forward'), accelerator: isMac ? 'Cmd+Alt+Right' : 'Alt+Right', click: cmd('nav-forward') },
      { type: 'separator' },
      { label: tl('menu', 'Go to Note…'), click: cmd('quick-open') }] },
    { label: tl('menu', 'View'), submenu: [
      { label: tl('menu', 'Editor'), accelerator: 'CmdOrCtrl+1', click: cmd('mode-edit') },
      { label: tl('menu', 'Split'), accelerator: 'CmdOrCtrl+2', click: cmd('mode-split') },
      { label: tl('menu', 'Preview'), accelerator: 'CmdOrCtrl+3', click: cmd('mode-preview') },
      { type: 'separator' },
      { label: tl('menu', 'Toggle Sidebar'), accelerator: 'CmdOrCtrl+\\', click: cmd('toggle-sidebar') },
      { label: tl('menu', 'Toggle Outline'), accelerator: 'CmdOrCtrl+Shift+O', click: cmd('toggle-outline') },
      { label: tl('menu', 'Focus Mode'), accelerator: 'CmdOrCtrl+.', click: cmd('focus') },
      { label: tl('menu', 'Command Palette…'), accelerator: 'CmdOrCtrl+Shift+P', click: cmd('palette') },
      { type: 'separator' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { role: 'togglefullscreen' },
      ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }])] },
    { label: tl('menu', 'AI'), submenu: [{ label: tl('menu', 'Connect AI Assistants…'), accelerator: 'CmdOrCtrl+Shift+A', click: cmd('ai') }] },
    { role: 'windowMenu' },
    { role: 'help', submenu: [
      { label: tl('menu', 'Shortcuts and Syntax'), accelerator: 'F1', click: cmd('help') },
      { label: tl('menu', 'About Folio'), click: () => app.showAboutPanel() },
      { label: tl('menu', 'Source code and license'), click: () => shell.openExternal('https://github.com/gabrielevaudano98/folio') },
      { label: tl('menu', 'Report a problem'), click: () => shell.openExternal('https://github.com/gabrielevaudano98/folio/issues/new/choose') },
      { label: tl('menu', 'Building slide templates'), click: () => shell.openExternal('https://github.com/gabrielevaudano98/folio/blob/main/docs/TEMPLATES.md') },
      { label: tl('menu', 'File formats'), click: () => shell.openExternal('https://github.com/gabrielevaudano98/folio/blob/main/docs/FORMATS.md') },
    ] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/* ---------------- lifecycle ---------------- */
let pendingOpen = null;
app.on('open-file', (e, file) => { e.preventDefault(); pendingOpen = file; if (win) openPath(file); });
async function openPath(file) {
  const st = await fs.stat(file).catch(() => null);
  if (!st) return;
  if (st.isDirectory()) { await setWorkspace(file); win?.webContents.send('workspace:switched', { file: null }); return; }
  if (!settings.workspace || !path.resolve(file).startsWith(path.resolve(settings.workspace) + path.sep)) await setWorkspace(path.dirname(file));
  win?.webContents.send('workspace:switched', { file: notes.relOf(file) });
}
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', (_e, argv) => {
  const f = argv.slice(1).find((a) => !a.startsWith('-') && fss.existsSync(a));
  if (!liveWin()) { createWindow(); if (f) win.webContents.once('did-finish-load', () => openPath(f)); return; } // Keep running: no window yet
  if (f) openPath(f);
  if (win.isMinimized()) win.restore(); win.show(); win.focus();
});
/** the app page may use the microphone (narration) and nothing else; no page may attach a webview */
function lockDownSession() {
  const ok = (wc, permission, mediaTypes) => (permission === 'display-capture' ? wc === win?.webContents && (features.allowLoopback(win.webContents.mainFrame) || capture.isArmed(win.webContents.mainFrame)) : mayUse(permission, wc === win?.webContents, mediaTypes));
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => cb(ok(wc, permission, details?.mediaTypes)));
  session.defaultSession.setPermissionCheckHandler((wc, permission, _origin, details) => ok(wc, permission, details?.mediaType ? [details.mediaType] : []));
  app.on('web-contents-created', (_e, contents) => contents.on('will-attach-webview', (e) => e.preventDefault()));
  // screen capture is granted only to the meeting recorder (the computer's sound, Windows loopback, while it records) and to the one source a person picked for a slide recording (capture.js)
  session.defaultSession.setDisplayMediaRequestHandler((request, cb) => {
    // a pick made in Folio's picker (Insert → Screen recording) comes first, even while a meeting is recording: it gets exactly the source the person chose, once, and no system sound
    if (capture.isArmed(request.frame)) {
      const id = capture.take(request.frame); if (!id) return cb({});
      return desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 } }).then((s) => { const src = s.find((x) => x.id === id); cb(src ? { video: src } : {}); }, () => cb({}));
    }
    // otherwise only the meeting recorder may capture (its loopback path is unchanged); anything else is refused
    if (!features.allowLoopback(request.frame)) return cb({});
    desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } }).then((s) => cb(s[0] ? { video: s[0], audio: 'loopback' } : {}), () => cb({}));
  });
}
/* reminders while the window is closed: optional tray icon and start at sign-in (background.js) */
const background = createBackground({ app, Tray, Menu, nativeImage, iconPath: path.join(__dirname, 'tray.png'), t,
  open: () => { if (liveWin()) { win.show(); win.focus(); } else createWindow(); }, quit: () => app.quit() });
app.whenReady().then(async () => {
  if (process.platform === 'win32') app.setAppUserModelId('com.folio.markdown'); // notifications carry the app's name
  lockDownSession();
  try { fss.chmodSync(SETTINGS_FILE(), 0o600); } catch {} // settings from before 1.2.2 were readable by other users
  fss.rmSync(undoRoot(), { recursive: true, force: true }); // leftovers from a crashed session
  nativeTheme.themeSource = settings.theme;
  setLocale(settings.language);
  buildMenu();
  if (settings.workspace && fss.existsSync(settings.workspace)) await setWorkspace(settings.workspace);
  else settings.workspace = null;
  await startMcp();
  background.apply(settings);
  const hidden = startedHidden(process.argv, settings, isMac && app.getLoginItemSettings().wasOpenedAsHidden); // started at sign-in: no window, reminders only
  if (!hidden) createWindow();
  updater.schedule();
  const argFile = process.argv.slice(app.isPackaged ? 1 : 2).find((a) => !a.startsWith('-') && fss.existsSync(a));
  if (win && (pendingOpen || argFile)) win.webContents.once('did-finish-load', () => openPath(pendingOpen || argFile));
  app.on('activate', () => { if (!liveWin()) createWindow(); }); // the floating meeting controller is a window too, but not the app's
});
app.on('window-all-closed', () => { if (quitsOnLastClose(settings, isMac)) app.quit(); }); // Keep running for reminders: Folio stays in the tray
app.on('before-quit', (e) => { if (quitAgreed()) return; e.preventDefault(); quitPending = true; win.webContents.send('app:before-close'); });
app.on('before-quit', (e) => { // a recording is saved before the app quits; a notes engine still running is stopped
  if (!quitAgreed()) return;
  chatLocal.stop().catch(() => {}); // the model server never outlives the app
  if (!features.active()) { features.abortNotes(); return; }
  e.preventDefault(); features.stop().finally(() => app.quit());
});
app.on('before-quit', (e) => {
  if (!quitAgreed()) return; // the page saves (or asks) first
  if (settingsInFlight) { e.preventDefault(); settingsWrite.finally(() => app.quit()); return; } // let it land first, then flush
  reminders.leave(); flushSettingsSync(); fss.rmSync(undoRoot(), { recursive: true, force: true }); if (win) win.__forceClose = true; try { const b = JSON.parse(fss.readFileSync(BRIDGE_FILE(), 'utf8')); b.port = null; writeAtomicSync(BRIDGE_FILE(), JSON.stringify(b, null, 2), { mode: 0o600 }); } catch {} });

/* dev only: scripted screenshots for visual QA */
let shotFailWrites = false; // the dev test runner can make every page write fail, to test what the app does then
async function devShot(w) {
  const steps = JSON.parse(fss.readFileSync(process.env.FOLIO_SHOT, 'utf8'));
  w.webContents.on('console-message', (e) => { const msg = e.message; if (/error|fail/i.test(String(msg))) console.log('console:', msg); });
  w.webContents.once('did-finish-load', async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    console.log('perf', JSON.stringify({ loadedMs: Math.round(process.uptime() * 1000) })); // process start to page loaded
    await wait(1500);
    for (const s of steps) {
      if (s.size) w.setContentSize(s.size[0], s.size[1]);
      if ('failWrites' in s) shotFailWrites = !!s.failWrites;
      if (s.quit) app.quit(); // the same path as ⌘Q or the Quit menu item
      if (s.menu) w.webContents.send('menu:command', s.menu); // what a menu item (or its accelerator) sends
      if (s.notifications) console.log('js', JSON.stringify(shotNotes.map((n) => n.opts))); // the notifications shown (FOLIO_NO_OS_NOTIFY)
      if ('notifyClick' in s) { if (s.blur) { w.blur(); w.minimize(); } shotNotes.at(s.notifyClick)?.emit('click'); }
      if (s.dark !== undefined) nativeTheme.themeSource = s.dark ? 'dark' : 'light';
      if (s.picker) { const pc = picker.contents(); try { const v = pc ? await pc.executeJavaScript(s.picker) : null; if (s.log) console.log('js', JSON.stringify(v)); } catch (e) { if (/disposed|destroyed/i.test(e.message)) { if (s.log) console.log('js', 'null'); } else console.error('[folio-error] shot picker js', e.message); } } // (a choice closes the window under the script) drives the capture picker's own page (dev tests only); logs null when no picker is open
      if (s.click || s.keys) { // real mouse clicks and key presses through the debugger protocol (tests)
        const d = w.webContents.debugger; const mine = !d.isAttached(); if (mine) d.attach('1.3'); // a profile step may own the session: leave it attached
        try {
        const MOD = { alt: 1, control: process.platform === 'darwin' ? 4 : 2, meta: 4, shift: 8 }; // 'Control' in a step is the shortcut key: Command on macOS
        if (s.click) { const [x, y, n = 1] = s.click; for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await d.sendCommand('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : n }); }
        for (const k of s.keys || []) { // 'a', 'Enter', 'Control+t', 'Shift+Tab'
          const parts = String(k).split('+'); const key = parts.pop() || '+'; const mods = parts.map((m) => m.toLowerCase()); const modifiers = mods.reduce((n, m) => n | (MOD[m] || 0), 0);
          const text = key.length === 1 && !mods.some((m) => m === 'control' || m === 'meta' || m === 'alt') ? key : key === 'Enter' ? '\r' : undefined;
          const code = key.length === 1 ? (/[a-z]/i.test(key) ? `Key${key.toUpperCase()}` : /\d/.test(key) ? `Digit${key}` : ({ ';': 'Semicolon', ':': 'Semicolon', '=': 'Equal', '-': 'Minus' }[key] || '')) : key;
          const vk = key.length === 1 ? ({ ';': 186, ':': 186, '=': 187, '-': 189 }[key] || key.toUpperCase().charCodeAt(0)) : ({ Enter: 13, Tab: 9, Escape: 27, Backspace: 8, Delete: 46, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, F2: 113, F4: 115 }[key] || 0);
          const base = { modifiers, key, code, windowsVirtualKeyCode: vk };
          await d.sendCommand('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...base, text });
          await d.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', ...base }); await wait(60);
        }
        } finally { if (mine) { try { d.detach(); } catch { /* already gone */ } } } // a later profile step attaches it again
      }
      if (s.js) { try { const v = await w.webContents.executeJavaScript(s.js); if (s.log) console.log('js', JSON.stringify(v)); } catch (e) { console.error('[folio-error] shot js', e.message); } }
      if (s.metrics) { // memory of every process, in MB (private bytes on Windows and macOS, working set on Linux)
        const m = app.getAppMetrics().map((x) => ({ type: x.type, mb: Math.round((x.memory.privateBytes ?? x.memory.workingSetSize) / 1024), cpu: Math.round(x.cpu.percentCPUUsage) }));
        console.log('js', JSON.stringify({ metrics: m, totalMB: m.reduce((n, x) => n + x.mb, 0) }));
      }
      if (s.diskRemove) fss.rmSync(s.diskRemove, { recursive: true, force: true }); // (tests)
      if (s.diskWrite) fss.writeFileSync(s.diskWrite.path, s.diskWrite.text); // another program writes a file (tests)
      // wait, in the main process, for a file the test writes: the steps never run ahead of the test, even when a script
      // in the page fails or the page reloads (a wait inside executeJavaScript would end with the page)
      if (s.waitFile) { const end = Date.now() + (s.waitMs || 120000); while (!fss.existsSync(s.waitFile) && Date.now() < end) await wait(150); console.log('js', JSON.stringify(fss.existsSync(s.waitFile))); }
      if (s.profile === 'start') { w.webContents.debugger.attach('1.3'); await w.webContents.debugger.sendCommand('Profiler.enable'); await w.webContents.debugger.sendCommand('Profiler.setSamplingInterval', { interval: 200 }); await w.webContents.debugger.sendCommand('Profiler.start'); }
      if (s.profile === 'stop') { const { profile } = await w.webContents.debugger.sendCommand('Profiler.stop'); w.webContents.debugger.detach(); fss.writeFileSync(s.profileOut, JSON.stringify(profile)); console.log('profile', s.profileOut); }
      if (s.tool) { try { const v = await appBackend.call(s.tool.name, s.tool.args, { client: s.tool.client || 'Claude Desktop' }); if (s.log) console.log('js', JSON.stringify(v ?? null)); } catch (e) { console.error('shot tool', e.message); if (s.log) console.log('js', JSON.stringify(`ERR ${e.message}`)); } }
      // `until`: poll a page expression and go on as soon as it is truthy, `wait` being then only the most to wait (tests
      // that wait on conditions instead of fixed times run as fast as the machine allows and still pass when it is slow)
      if (s.until) {
        const end = Date.now() + (s.wait ?? 10000); let ok = false;
        while (!ok && Date.now() < end) { try { ok = !!(await w.webContents.executeJavaScript(s.until)); } catch { /* page busy or reloading: try again */ } if (!ok) await wait(40); }
        if (!ok) console.error('[folio-error] shot until timed out:', s.until.slice(0, 160));
        if (s.settle) await wait(s.settle);
      } else await wait(s.wait ?? 700);
      if (s.out) { const img = await w.webContents.capturePage(); fss.writeFileSync(s.out, img.toPNG()); console.log('shot', s.out); }
    }
    app.exit(0);
  });
}
