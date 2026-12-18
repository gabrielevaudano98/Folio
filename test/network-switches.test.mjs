// Folio — Chromium background networking is switched off before the app is ready (#529).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CHROMIUM_SWITCHES, applyNetworkSwitches } from '../src/main/network-switches.js';

console.log('\nnetwork switches');
const seen = []; applyNetworkSwitches({ commandLine: { appendSwitch: (k, v) => seen.push([k, v]) } });
const names = seen.map(([k]) => k);
for (const n of ['disable-component-update', 'disable-background-networking', 'disable-domain-reliability', 'disable-features']) assert(names.includes(n), n);
assert.equal(names.filter((n) => n === 'disable-features').length, 1, 'disable-features is one switch: a second call would replace the first');
assert.equal(CHROMIUM_SWITCHES.length, seen.length);
console.log('  ✓ the component updater and background networking are disabled');
const main = fs.readFileSync(new URL('../src/main/main.js', import.meta.url), 'utf8');
assert(main.indexOf('applyNetworkSwitches(app)') > 0 && main.indexOf('applyNetworkSwitches(app)') < main.indexOf('app.whenReady()'));
console.log('  ✓ they are applied before app.whenReady()');
