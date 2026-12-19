// Folio — the floating meeting controller: a small always-on-top window shown while a meeting is recorded and the Folio
// window is not in front, like Notion's. It exists only during a recording (+0 MB otherwise), loads one local page with
// its own preload, and accepts IPC only from that page and only on the `widget:*` channels.
// Rules that need no Electron (placement, when to show) are in widget-core.js.
import { SIZE, placeWidget, growWidget, barOf, wantWidget } from './widget-core.js';
import { t } from '../../renderer/i18n.js';

/** the strings the controller's page shows, translated here so the page does not load the whole catalogue */
export const WIDGET_STRINGS = ['mtg.starting', 'mtg.rec-clock', 'mtg.paused-clock', 'mtg.finishing', 'mtg.loading-notes', 'mtg.writing-n', 'mtg.writing', 'mtg.saved',
  'mtg.mute', 'mtg.unmute', 'mtg.pause', 'mtg.resume-rec', 'mtg.stop', 'mtg.open-folio', 'mtg.widget-label', 'mtg.rec-on', 'mtg.rec-paused', 'mtg.mic-muted'];
/** the assistant panel's strings */
export const ASSISTANT_STRINGS = ['mtg.ask', 'mtg.ask-close', 'mtg.ask-p-summary', 'mtg.ask-p-questions', 'mtg.ask-p-missed', 'mtg.ask-p-actions', 'mtg.ask-p-explain',
  'mtg.ask-placeholder', 'mtg.ask-send', 'mtg.ask-stop', 'mtg.ask-copy', 'mtg.ask-copied', 'mtg.ask-thinking', 'mtg.ask-empty', 'mtg.ask-notice', 'mtg.ask-notice-ok',
  'mtg.ask-no-key', 'mtg.ask-local', 'mtg.ask-stopped', 'mtg.ask-label', 'mtg.ask-cut'];

export function createWidget({ BrowserWindow, screen, ipcMain, nativeTheme, getWin, settings, saveSettings, preloadPath, htmlPath, platform = process.platform, onControl, onCommand, assistant = null, strings = [] }) {
  let w = null, state = null, up = false, open = false, timer = null;
  let pinned = false, pinFresh = false; // opened from the app's recording bar: stays on screen with its panel even while Folio is in front, until the panel closes
  let bar = null; // where the bar is on screen; the window around it is taller while the panel is open
  const enabled = () => settings.features?.['meeting-recorder']?.floatingControls !== false;
  const areas = () => { const p = screen.getPrimaryDisplay(); return [p, ...screen.getAllDisplays().filter((d) => d.id !== p.id)].map((d) => d.workArea); };
  const areaOf = (b) => screen.getDisplayMatching(b)?.workArea;
  const send = (ch, data) => { if (w && !w.isDestroyed()) w.webContents.send(ch, data); };
  const theme = () => ({ dark: nativeTheme.shouldUseDarkColors, language: settings.language || 'en', platform, strings: Object.fromEntries([...WIDGET_STRINGS, ...strings].map((k) => [k, t(k)])) });

  function create() {
    const b = placeWidget(settings.meetingWidget, SIZE, areas());
    bar = { x: b.x, y: b.y, width: SIZE.width, height: SIZE.height };
    w = new BrowserWindow({
      ...b, show: false, frame: false, transparent: true, resizable: false, movable: true, minimizable: false, maximizable: false,
      fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false, title: 'Folio — meeting', backgroundColor: '#00000000',
      ...(platform === 'darwin' ? { type: 'panel' } : {}),
      webPreferences: { preload: preloadPath, contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: false },
    });
    w.setAlwaysOnTop(true, 'floating');
    if (platform === 'darwin') w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    w.loadFile(htmlPath);
    // the page never leaves its file and opens nothing
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.webContents.on('will-redirect', (e) => e.preventDefault());
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('render-process-gone', () => { const old = w; w = null; try { old.destroy(); } catch { /* already gone */ } sync(); });
    w.on('moved', () => {
      if (!w) return;
      bar = { ...bar, ...barOf(w.getBounds(), open && up, SIZE.height) };
      settings.meetingWidget = { x: bar.x, y: bar.y }; saveSettings();
    });
    w.on('closed', () => { w = null; open = false; up = false; });
    w.once('ready-to-show', () => sync());
    w.webContents.once('did-finish-load', pushAssistant);
  }
  function destroy() { clearTimeout(timer); timer = null; if (w && !w.isDestroyed()) w.destroy(); w = null; open = false; up = false; }

  function syncNow() {
    timer = null;
    const app = getWin();
    if (!app) return destroy(); // no Folio window: nothing to come back to
    const active = !!state && ['starting', 'recording', 'transcribing', 'notes'].includes(state.phase);
    if (!active) return destroy();
    if (!enabled() && !pinned) return destroy(); // turned off in Settings, unless the app asked for the assistant's panel
    const want = pinned || wantWidget({ phase: state.phase, enabled: true, appFocused: !!app?.isFocused(), appVisible: !!app?.isVisible(), appMinimized: !!app?.isMinimized() });
    if (!w) { if (want) create(); return; }
    if (want && !w.isVisible() && !w.webContents.isLoading()) w.showInactive(); // never takes the focus from the app the person is using
    else if (!want && w.isVisible()) { if (open) resize(SIZE.height); w.hide(); }
    if (pinFresh && w.isVisible() && !w.webContents.isLoading()) { pinFresh = false; w.focus(); send('widget:open-panel', true); } // typing a question needs the focus
  }
  function sync() { if (!timer) timer = setTimeout(syncNow, 120); }

  function resize(height) {
    if (!w || !bar) return;
    const g = growWidget(bar, height, areaOf(bar));
    open = g.bounds.height > SIZE.height; up = open && g.up;
    if (!open && pinned) { pinned = false; sync(); } // the panel opened from the app closed: back to the usual rule
    w.setBounds(g.bounds);
    send('widget:layout', { up, open });
    return { up, open };
  }

  /* ---------- IPC from the controller's page only ---------- */
  const mine = (e) => !!w && !w.isDestroyed() && e.sender === w.webContents && e.senderFrame === w.webContents.mainFrame;
  const handle = (name, fn) => ipcMain.handle(`widget:${name}`, async (e, ...a) => {
    if (!mine(e)) return { ok: false, error: 'Not allowed from here.' };
    try { return { ok: true, value: await fn(...a) }; } catch (er) { return { ok: false, error: er.message }; }
  });
  handle('init', () => ({ ...theme(), state }));
  handle('control', (patch) => onControl(patch));
  handle('command', (cmd) => {
    if (cmd === 'open') { const app = getWin(); if (app) { if (app.isMinimized()) app.restore(); app.show(); app.focus(); } return true; }
    if (cmd === 'stop') return onCommand('stop');
    throw new Error('Unknown command.');
  });
  handle('resize', (height) => resize(height));
  if (assistant) {
    handle('assistant', () => assistant.status());
    handle('ask', (q) => assistant.ask(q));
    handle('ask-stop', () => assistant.stop());
    handle('ack', () => assistant.acknowledge());
  }
  const pushAssistant = () => { if (assistant && w) assistant.status().then((st) => send('widget:assistant', st), () => {}); };

  nativeTheme.on('updated', () => send('widget:theme', theme()));

  return {
    /** the session the main process publishes changed */
    update(s) {
      const was = state?.phase; state = s && s.phase !== 'idle' ? s : null;
      if (!state) { pinned = false; pinFresh = false; assistant?.stop(); } // the next recording starts without the panel
      send('widget:state', state); if (state?.phase !== was) pushAssistant(); sync();
    },
    /** the app's recording bar asked for the assistant: show the controller with its panel open, even over Folio */
    openPanel() { if (!state) return false; pinned = true; pinFresh = true; sync(); return true; },
    /** answers stream to the controller's panel */
    answer: (ev) => send('widget:answer', ev),
    /** the assistant's setting or the AI provider changed */
    refreshAssistant: pushAssistant,
    /** the Folio window gained or lost the focus, was minimised, hidden or shown */
    sync,
    send,
    /** watch a Folio window: called once for each window the app creates */
    watch(app) { for (const ev of ['focus', 'blur', 'minimize', 'restore', 'show', 'hide']) app.on(ev, sync); app.on('closed', () => destroy()); }, // the window closed: nothing to bring back, the recording's audio went with it
    destroy,
    /** the language changed: send the strings again */
    retheme: () => send('widget:theme', theme()),
    isOpen: () => !!w,
  };
}
