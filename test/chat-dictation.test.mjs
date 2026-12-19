// Folio — dictation in the chat composer: phrases reach the callback, the worker and the microphone are released on
// stop, and a missing model, a recording meeting or a missing microphone are said, not swallowed. Fake engine; no audio.
import assert from 'node:assert/strict';
import { createDictation } from '../src/renderer/chat-dictation.js';

let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('  ok', name); };
const rig = (status = { available: true }, { micFails = false } = {}) => {
  const log = { texts: [], phases: [], notices: [], calls: [], pushed: [] };
  let textCb = null, stateCb = null;
  const api = {
    status: async () => status, start: async () => { log.calls.push('start'); }, stop: async () => { log.calls.push('stop'); },
    push: (p) => log.pushed.push(p), onText: (cb) => { textCb = cb; return () => { textCb = null; }; }, onState: (cb) => { stateCb = cb; return () => { stateCb = null; }; },
  };
  let users = 0;
  const micSource = { acquire: async () => { if (micFails) throw new Error('denied'); users++; return { stream: {}, release: () => { users--; } }; } };
  const pipe = async (stream, push) => { push(new ArrayBuffer(2)); return () => log.calls.push('unpipe'); };
  const d = createDictation({ api, micSource, pipe, onText: (x) => log.texts.push(x), onPhase: (p) => log.phases.push(p), onNotice: (x) => log.notices.push(x) });
  return { d, log, emit: (text) => textCb?.({ text }), state: (s) => stateCb?.(s), users: () => users };
};

console.log('\nchat dictation');
await t('phrases reach the callback, audio is pushed, stop releases everything', async () => {
  const r = rig(); await r.d.start();
  assert.equal(r.d.phase, 'on'); assert.deepEqual(r.log.phases, ['starting', 'on']); assert.equal(r.log.pushed.length, 1); assert.equal(r.users(), 1);
  r.emit('  apri il piano  '); r.emit('   '); assert.deepEqual(r.log.texts, ['apri il piano'], 'trimmed, and silence is dropped');
  await r.d.stop(); assert.equal(r.d.phase, 'off'); assert.equal(r.users(), 0); assert.ok(r.log.calls.includes('unpipe') && r.log.calls.includes('stop'));
  r.emit('late'); assert.deepEqual(r.log.texts, ['apri il piano'], 'nothing arrives after stop');
});
await t('a missing model, a recording meeting and an unsupported system are told', async () => {
  for (const [status, kind] of [[{ available: false, reason: 'missing', bytes: 5 }, 'not-installed'], [{ available: false, reason: 'meeting' }, 'meeting'], [{ available: false, reason: 'unsupported' }, 'unsupported']]) {
    const r = rig(status); await r.d.start(); assert.equal(r.d.phase, 'off'); assert.equal(r.log.notices[0].kind, kind); assert.ok(!r.log.calls.includes('start'), 'the worker is not started');
  }
});
await t('a refused microphone is told and nothing is left running', async () => {
  const r = rig({ available: true }, { micFails: true }); await r.d.start();
  assert.equal(r.d.phase, 'off'); assert.deepEqual(r.log.notices, [{ kind: 'mic', err: 'denied' }]); assert.ok(!r.log.calls.includes('start'));
});
await t('the engine ending by itself turns dictation off and frees the microphone', async () => {
  const r = rig(); await r.d.start(); r.state({ phase: 'off' });
  await new Promise((x) => setTimeout(x, 5)); assert.equal(r.d.phase, 'off'); assert.equal(r.users(), 0);
});
await t('stopping while it starts leaves nothing behind', async () => {
  const r = rig(); const p = r.d.start(); await r.d.stop(); await p;
  assert.equal(r.d.phase, 'off'); assert.equal(r.users(), 0);
});
console.log(`\n${n} dictation checks passed`);
