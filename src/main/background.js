// Folio — reminders while the window is closed (#87). Reminders are timers in this process (reminders.js), so they can
// only fire while Folio runs. Two optional settings, both off by default:
//   keepRunning  closing the last window leaves Folio running with an icon in the tray / menu bar (Open, Quit), so a
//                reminder still shows an OS notification and its click opens the page;
//   openAtLogin  Folio starts when you sign in, without a window (only with keepRunning; packaged app only).
// When Folio is quit, nothing fires: there is no service or scheduled task outside the app (said in Settings).
// macOS already keeps the app running when its last window closes; the tray icon is the menu bar item there.

/** the login item Electron should register for these settings */
export function loginItem(settings, packaged) {
  const on = !!(packaged && settings.keepRunning && settings.openAtLogin);
  return { openAtLogin: on, openAsHidden: on, args: on ? ['--background'] : [] };
}
/** does closing the last window quit (Windows, Linux) */
export const quitsOnLastClose = (settings, isMac) => !isMac && !settings.keepRunning;
/** started at sign-in, without a window */
export const startedHidden = (argv, settings, wasOpenedAsHidden = false) => !!settings.keepRunning && (argv.includes('--background') || wasOpenedAsHidden);

export function createBackground({ app, Tray, Menu, nativeImage, iconPath, t, open, quit }) {
  let tray = null;
  return {
    /** call at start and whenever the settings change */
    apply(settings) {
      try { app.setLoginItemSettings(loginItem(settings, app.isPackaged)); } catch (e) { console.error('[folio] login item', e.message); }
      if (settings.keepRunning && !tray) {
        let img = nativeImage.createFromPath(iconPath); if (!img.isEmpty()) img = img.resize({ width: 18, height: 18 });
        tray = new Tray(img); tray.setToolTip('Folio'); tray.on('click', open);
      } else if (!settings.keepRunning && tray) { tray.destroy(); tray = null; }
      if (tray) tray.setContextMenu(Menu.buildFromTemplate([{ label: t('bg.open'), click: open }, { type: 'separator' }, { label: t('bg.quit'), click: quit }])); // again after a language change
    },
    get active() { return !!tray; },
  };
}
