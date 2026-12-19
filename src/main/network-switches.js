// Chromium background network traffic Folio does not need (#529). The app is local-first: at rest it should open no
// connection of its own. These switches must be set before app.whenReady().
// Not touched on purpose: spell-check dictionary downloads (Windows/Linux fetch them from Google hosts when spell-check is on, a user setting).
export const CHROMIUM_SWITCHES = [
  ['disable-component-update'],            // the component updater (redirector.gvt1.com)
  ['disable-background-networking'],       // update checks, safe-browsing lists, field trials and other background fetches
  ['disable-domain-reliability'],          // reliability beacons to Google
  ['disable-features', 'OptimizationHints,MediaRouter,Translate'], // model downloads, Cast discovery, translate prompts
];

export function applyNetworkSwitches(app) {
  for (const [name, value] of CHROMIUM_SWITCHES) { if (value === undefined) app.commandLine.appendSwitch(name); else app.commandLine.appendSwitch(name, value); }
}
