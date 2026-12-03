// Folio — the floating meeting controller's pure rules (placement, when it shows) and the recording's clock, state line
// and pause/mute gate shared with the recording bar. No Electron needed.
import assert from 'node:assert/strict';
import { SIZE, PANEL_HEIGHT, placeWidget, growWidget, barOf, wantWidget } from '../src/main/meeting/widget-core.js';
import { elapsedMs, clock, stateLine, announce, gate } from '../src/renderer/meeting-core.js';

let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('  ok', name); };
const primary = { x: 0, y: 0, width: 1920, height: 1040 }, right = { x: 1920, y: 0, width: 1280, height: 984 };

console.log('\nmeeting controller');
await t('first time: bottom right of the primary display', () => {
  assert.deepEqual(placeWidget(null, SIZE, [primary, right]), { x: 1920 - SIZE.width - 16, y: 1040 - SIZE.height - 16, ...SIZE });
});
await t('a saved place is kept, and pulled inside its display', () => {
  assert.deepEqual(placeWidget({ x: 2000, y: 100 }, SIZE, [primary, right]), { x: 2000, y: 100, ...SIZE });
  const edge = placeWidget({ x: 1920 + 1280 - SIZE.width / 2 - 10, y: -5 }, SIZE, [primary, right]); // centre still on the right display
  assert.equal(edge.x, 1920 + 1280 - SIZE.width); assert.equal(edge.y, 0);
});
await t('a place on a display that is gone falls back to the primary display', () => {
  assert.deepEqual(placeWidget({ x: 4000, y: 300 }, SIZE, [primary]), placeWidget(null, SIZE, [primary]));
  assert.deepEqual(placeWidget({ x: NaN, y: 3 }, SIZE, [primary]), placeWidget(null, SIZE, [primary]));
  assert.deepEqual(placeWidget(null, SIZE, []), { x: 0, y: 0, ...SIZE });
});
await t('the panel opens below the bar, or above near the bottom; the bar never moves', () => {
  const top = { x: 100, y: 100, ...SIZE };
  let g = growWidget(top, 400, primary);
  assert.equal(g.up, false); assert.deepEqual(g.bounds, { x: 100, y: 100, width: SIZE.width, height: 400 });
  assert.deepEqual(barOf(g.bounds, g.up), { x: 100, y: 100 });
  const low = { x: 100, y: 1000 - SIZE.height, ...SIZE };
  g = growWidget(low, 400, primary);
  assert.equal(g.up, true); assert.equal(g.bounds.y + g.bounds.height, low.y + SIZE.height);
  assert.deepEqual(barOf(g.bounds, g.up), { x: 100, y: low.y });
  assert.equal(growWidget(top, 99999, primary).bounds.height, PANEL_HEIGHT.max);
  assert.equal(growWidget(top, 'x', primary).bounds.height, SIZE.height);
});
await t('shown only while recording with Folio in the background, unless turned off', () => {
  const bg = { appFocused: false, appVisible: true, appMinimized: false };
  assert.equal(wantWidget({ phase: 'recording', ...bg }), true);
  assert.equal(wantWidget({ phase: 'notes', ...bg }), true);
  assert.equal(wantWidget({ phase: 'recording', appFocused: true, appVisible: true }), false);
  assert.equal(wantWidget({ phase: 'recording', appFocused: true, appVisible: true, appMinimized: true }), true);
  assert.equal(wantWidget({ phase: 'recording', appFocused: false, appVisible: false }), true); // hidden to the tray
  assert.equal(wantWidget({ phase: 'saved', ...bg }), false);
  assert.equal(wantWidget({ phase: 'idle', ...bg }), false);
  assert.equal(wantWidget({ phase: 'recording', enabled: false, ...bg }), false);
});

console.log('\nrecording clock and gate');
const T0 = Date.parse('2026-12-04T10:00:00Z');
await t('the clock leaves out paused time, past and present', () => {
  const s = { started: new Date(T0).toISOString(), pausedMs: 30000 };
  assert.equal(elapsedMs(s, T0 + 90000), 60000);
  assert.equal(elapsedMs({ ...s, paused: true, pausedAt: new Date(T0 + 80000).toISOString() }, T0 + 90000), 50000);
  assert.equal(elapsedMs(null), 0);
  assert.equal(clock(65000), '1:05'); assert.equal(clock(3723000), '1:02:03');
});
await t('state line', () => {
  const tt = (k, v) => `${k}${v ? JSON.stringify(v) : ''}`;
  const s = { phase: 'recording', started: new Date(T0).toISOString() };
  assert.equal(stateLine(s, tt, T0 + 5000), 'mtg.rec-clock{"time":"0:05"}');
  assert.equal(stateLine({ ...s, paused: true, pausedAt: new Date(T0 + 5000).toISOString() }, tt, T0 + 9000), 'mtg.paused-clock{"time":"0:05"}');
  assert.equal(stateLine({ phase: 'notes', progress: { done: 1, total: 3 } }, tt), 'mtg.writing-n{"n":2,"total":3}');
  assert.equal(stateLine(null, tt), '');
  assert.equal(announce(s, tt), 'mtg.rec-on'); // no clock for screen readers
  assert.equal(announce({ ...s, paused: true, micMuted: true }, tt), 'mtg.rec-paused, mtg.mic-muted');
  assert.equal(announce({ phase: 'transcribing' }, tt), 'mtg.finishing');
});
await t('pause sends nothing, mute sends silence for the microphone only', () => {
  const block = new Int16Array([5, -5, 7]).buffer;
  assert.equal(gate('me', block, { phase: 'recording' }), block);
  assert.equal(gate('them', block, { paused: true }), null);
  const silent = gate('me', block, { micMuted: true });
  assert.equal(silent.byteLength, block.byteLength); assert.ok(new Int16Array(silent).every((v) => v === 0));
  assert.equal(gate('them', block, { micMuted: true }), block);
  assert.equal(gate('me', block, null), null);
});
console.log(`\n${n} meeting controller tests passed`);
