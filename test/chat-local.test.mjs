// Folio — local models for the chat: the catalogue is sound and the recommendation fits the computer.
import assert from 'node:assert/strict';
import { CHAT_MODELS, isPinned, modelUrl } from '../src/main/chat/local/catalog.js';
import { plan, fit, ramBudgetGB } from '../src/main/chat/local/system.js';
import { createLocal, modelComponents, CID } from '../src/main/chat/local/service.js';
import { createInstaller } from '../src/main/features/installer.js';
import { EventEmitter } from 'node:events';
import path from 'node:path';

console.log('\nchat local models');
const GB = 1024 ** 3;
{
  assert.ok(CHAT_MODELS.length >= 12);
  assert.equal(new Set(CHAT_MODELS.map((m) => m.id)).size, CHAT_MODELS.length);
  for (const m of CHAT_MODELS) { assert.ok(m.license && m.licenseUrl.startsWith('https://') && m.file.endsWith('.gguf') && m.ramGB > 0, m.id); }
  assert.ok(CHAT_MODELS.filter((m) => m.ramGB <= 4).length >= 8, 'at least 8 run on an 8 GB computer');
  console.log('  ✓ at least 12 models, unique ids, licences listed, most fit 8 GB');
}
{
  const pinned = CHAT_MODELS.filter(isPinned);
  assert.ok(pinned.length >= 1);
  for (const m of pinned) assert.match(modelUrl(m), /^https:\/\/huggingface\.co\/.+\/resolve\/[0-9a-f]{40}\/.+\.gguf$/);
  assert.equal(isPinned({ rev: 'main', sha256: 'x', bytes: 1 }), false);
  console.log('  ✓ only fully pinned entries are offered, by immutable revision');
}
{
  const dual8 = { cores: 2, ramBytes: 8 * GB, freeRamBytes: 5 * GB, freeBytes: 50 * GB };
  const p = plan(dual8);
  assert.ok(p.budgetGB <= 8 * 0.6 + 0.01);
  assert.ok(p.models.every((m) => m.fit === 'no' || m.ramGB <= p.budgetGB));
  assert.ok(p.recommended, 'a dual core with 8 GB gets a recommendation');
  const big = { cores: 16, ramBytes: 64 * GB, freeRamBytes: 50 * GB, freeBytes: 500 * GB };
  assert.ok(plan(big).models.length >= p.models.length);
  const tiny = { cores: 2, ramBytes: 1 * GB, freeRamBytes: 0.3 * GB, freeBytes: 50 * GB };
  assert.equal(plan(tiny).recommended, null);
  assert.equal(fit({ ramGB: 2, params: '1B', bytes: 2 * GB }, { ...dual8, freeBytes: 1 * GB }), 'no');
  assert.ok(ramBudgetGB(dual8) > 0);
  console.log('  ✓ recommendation respects memory, disk and cores; nothing offered on a 1 GB computer');
}
{
  // components: only pinned models, registered without touching the shared catalogue
  const comps = modelComponents();
  assert.ok(comps[CID('qwen3-4b')] && comps[CID('qwen3-4b')].files[0].sha256.length === 64);
  const { COMPONENTS } = await import('../src/main/features/catalog.js');
  const inst = createInstaller({ root: 'components-test-root', platformKey: 'linux-x64', fetch: async () => { throw new Error('no network'); } });
  inst.register(comps); inst.register({ 'llama-server': { bogus: true } });
  assert.equal(inst.pathOf(CID('qwen3-4b')), path.join('components-test-root', CID('qwen3-4b')));
  assert.equal(COMPONENTS[CID('qwen3-4b')], undefined, 'the shared catalogue is not changed');
  assert.ok(COMPONENTS['llama-server'].platforms, 'a known id is never replaced');
  console.log('  ✓ models become installer components; the shared catalogue is untouched');
}
{
  // the service: consent, state, choose, and a server that starts, is reused, and stops
  const handlers = {}, settings = { chat: { provider: 'anthropic', models: { local: '' } } }; let saved = 0, spawned = [], ready = new Set(), installs = [];
  const installer = {
    register() {}, async status(id) { return { state: ready.has(id) ? 'ready' : 'not-installed' }; },
    async statuses(ids) { return Object.fromEntries(ids.map((id) => [id, { state: ready.has(id) ? 'ready' : 'not-installed' }])); },
    async install(ids) { installs.push(ids); ids.forEach((i) => ready.add(i)); }, cancel() {}, async uninstall(id) { ready.delete(id); }, pathOf: (id) => '/m/' + id,
  };
  const spawn = (bin, args) => { const c = new EventEmitter(); c.stderr = new EventEmitter(); c.kill = () => { c.killed = true; setImmediate(() => c.emit('exit', 0)); }; spawned.push({ bin, args, c }); return c; };
  const local = createLocal({ installer, h: (n, f) => { handlers[n] = f; }, settings, saveSettings: () => saved++, dir: () => '.', spawn, fetchImpl: async () => ({ ok: true }), exe: '', idleMs: 50 });
  const st = await handlers['chatlocal:state']();
  assert.ok(st.models.length >= 12 && st.recommended && st.runtime.state === 'not-installed');
  await assert.rejects(handlers['chatlocal:install']('qwen3-4b', false), /Confirm/);
  await assert.rejects(handlers['chatlocal:install']('nope', true), /not available/);
  assert.equal(installs.length, 0, 'nothing is downloaded without consent');
  await assert.rejects(handlers['chatlocal:choose']('qwen3-4b'), /Download this model first/);
  await handlers['chatlocal:install']('qwen3-4b', true);
  assert.deepEqual(installs[0], ['llama-server', CID('qwen3-4b')]);
  ready.add('llama-server');
  await handlers['chatlocal:choose']('qwen3-4b');
  assert.equal(settings.chat.provider, 'local'); assert.equal(settings.chat.models.local, 'qwen3-4b');
  const a = await local.ensure('qwen3-4b'), b = await local.ensure('qwen3-4b');
  assert.equal(spawned.length, 1, 'one server is reused');
  assert.match(a.baseUrl, /^http:\/\/127\.0\.0\.1:\d+\/v1$/); assert.equal(a.key, b.key);
  const args = spawned[0].args; assert.equal(args[args.indexOf('--host') + 1], '127.0.0.1'); assert.ok(args.includes('--api-key') && args.includes('--jinja'));
  await new Promise((r) => setTimeout(r, 120)); assert.ok(spawned[0].c.killed, 'an idle server stops');
  await local.ensure('qwen3-4b'); assert.equal(spawned.length, 2, 'and starts again on the next question');
  await handlers['chatlocal:remove']('qwen3-4b'); assert.ok(spawned[1].c.killed); assert.equal(settings.chat.models.local, '');
  await assert.rejects(local.ensure('qwen3-4b'), /Download this model/);
  console.log('  ✓ no download without consent; the local server starts on demand, is reused, idles out and is stopped on removal');
}
console.log('chat local models: all passed');
