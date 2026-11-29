// Reminders while the window is closed (src/main/background.js): off by default; Keep running leaves Folio in the tray when
// the last window closes (Windows, Linux); Start at sign-in registers a hidden login item only with Keep running, only
// for the packaged app. Electron is a stand-in here.
import assert from 'node:assert/strict';
import { loginItem, quitsOnLastClose, startedHidden, createBackground } from '../src/main/background.js';

let n = 0; const ok = (m) => { n++; console.log('  ✓', m); };
console.log('\nbackground');
assert.equal(quitsOnLastClose({}, false), true); assert.equal(quitsOnLastClose({ keepRunning: true }, false), false); assert.equal(quitsOnLastClose({}, true), false);
ok('closing the last window quits on Windows and Linux unless Keep running is on (macOS keeps running anyway)');
assert.deepEqual(loginItem({ openAtLogin: true }, true), { openAtLogin: false, openAsHidden: false, args: [] });
assert.deepEqual(loginItem({ keepRunning: true, openAtLogin: true }, false), { openAtLogin: false, openAsHidden: false, args: [] });
assert.deepEqual(loginItem({ keepRunning: true, openAtLogin: true }, true), { openAtLogin: true, openAsHidden: true, args: ['--background'] });
assert.equal(startedHidden(['folio', '--background'], { keepRunning: true }), true); assert.equal(startedHidden(['folio', '--background'], {}), false); assert.equal(startedHidden(['folio'], { keepRunning: true }), false);
ok('Start at sign-in only with Keep running, only packaged; started that way, no window opens');
const log = []; class Tray { constructor() { log.push('tray'); } setToolTip() {} setContextMenu(m) { this.m = m; } on(e, f) { this.click = f; } destroy() { log.push('destroy'); } }
const app = { isPackaged: true, setLoginItemSettings: (s) => log.push(['login', s.openAtLogin]) };
const nativeImage = { createFromPath: () => ({ isEmpty: () => true }) };
const Menu = { buildFromTemplate: (items) => items };
let opened = 0, quit = 0;
const bg = createBackground({ app, Tray, Menu, nativeImage, iconPath: 'x.png', t: (k) => k, open: () => opened++, quit: () => quit++ });
bg.apply({}); assert.equal(bg.active, false);
bg.apply({ keepRunning: true }); assert.equal(bg.active, true); bg.apply({ keepRunning: true, openAtLogin: true }); assert.equal(log.filter((x) => x === 'tray').length, 1);
bg.apply({}); assert.equal(bg.active, false);
assert.deepEqual(log, [['login', false], ['login', false], 'tray', ['login', true], ['login', false], 'destroy']);
ok('the tray icon appears with Keep running and goes when it is switched off; the login item follows the settings');
console.log(`${n} background checks passed`);
