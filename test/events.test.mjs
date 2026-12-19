// The delegated event registry: one native listener per type, priority order, groups, 'stop', capture.
import assert from 'node:assert/strict';
import { createEvents } from '../src/renderer/events.js';

const natives = [];
const target = { addEventListener: (t, fn, cap) => natives.push({ t, fn, cap }) };
const node = (matches) => ({ closest: (sel) => (matches.includes(sel) ? { sel } : null) });
const ev = (matches) => ({ target: node(matches) });
const E = createEvents(target);

console.log('\nevents');
const log = [];
E.on('click', '.a', () => log.push('a'));
E.on('click', '.b', () => log.push('b'), { priority: 5 });
E.on('click', null, () => log.push('any'), { priority: -1 });
assert.equal(natives.length, 1); console.log('  ✓ three click handlers share one native listener');
natives[0].fn(ev(['.a', '.b']));
assert.deepEqual(log, ['b', 'a', 'any']); console.log('  ✓ priority first, then registration order; a null selector sees every event');

log.length = 0; natives[0].fn(ev([]));
assert.deepEqual(log, ['any']); console.log('  ✓ handlers whose selector does not match are skipped');

let calls = 0;
const el = { closest: (s) => { calls++; return { s }; } };
E.on('click', '.a', () => {}); natives[0].fn({ target: el });
assert.equal(calls, 2); console.log("  ✓ each selector is resolved once per event (.a is shared by two handlers)");

E.on('keydown', null, () => log.push('k1'), { group: 'panel', priority: 9 });
E.on('keydown', null, () => log.push('k2'), { group: 'panel' });
E.on('keydown', null, () => log.push('k3'));
log.length = 0; natives[1].fn(ev([]));
assert.deepEqual(log, ['k1', 'k2', 'k3']);
E.offGroup('panel'); log.length = 0; natives[1].fn(ev([]));
assert.deepEqual(log, ['k3']); console.log('  ✓ a whole group is removed at once');

E.on('keyup', null, () => { log.push('first'); return 'stop'; }, { priority: 1 });
E.on('keyup', null, () => log.push('second'));
log.length = 0; natives.at(-1).fn(ev([]));
assert.deepEqual(log, ['first']); console.log('  ✓ returning "stop" ends the dispatch');

E.on('pointerdown', null, () => {}, { capture: true });
E.on('pointerdown', null, () => {});
assert.equal(natives.filter((n) => n.t === 'pointerdown').length, 2); assert.equal(natives.find((n) => n.t === 'pointerdown').cap, true);
console.log('  ✓ capture and bubble phases get their own native listener');

const off = E.on('input', null, () => log.push('x'));
off(); log.length = 0; natives.at(-1).fn(ev([]));
assert.deepEqual(log, []); console.log('  ✓ the function returned by on() removes the handler');

E.on('wheel', null, () => log.push('w'));
E.offGroup(null); E.offGroup('');
log.length = 0; natives.at(-1).fn(ev([]));
assert.deepEqual(log, ['w']); console.log('  ✓ offGroup(null) leaves ungrouped handlers alone');
