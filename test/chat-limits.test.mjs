// Folio — the limits a provider reports for the person's key (#434): the pure readers, the headers an Anthropic or OpenAI answer
// carries, and OpenRouter's key call through the chat service, against fakes. Nothing is shown where a provider reports nothing.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { parseDuration, fromHeaders, fromKey, tightest } from '../src/main/chat/limits.js';
import { createProvider } from '../src/main/chat/providers.js';
import { createChat } from '../src/main/chat/service.js';

let n = 0; const ok = (m) => { n++; console.log('ok', m); };
const headers = (o) => (name) => o[name] ?? null;

// 1 pure readers
{
  assert.equal(parseDuration('6m0s'), 360000); assert.equal(parseDuration('1s'), 1000); assert.equal(parseDuration('20ms'), 20); assert.equal(parseDuration('1.5s'), 1500); assert.equal(parseDuration('1h2m'), 3720000);
  assert.equal(parseDuration('soon'), null); assert.equal(parseDuration(''), null); assert.equal(parseDuration(null), null);
  const now = Date.parse('2026-12-13T10:00:00Z');
  const a = fromHeaders('anthropic', headers({ 'anthropic-ratelimit-requests-limit': '50', 'anthropic-ratelimit-requests-remaining': '49', 'anthropic-ratelimit-requests-reset': '2026-12-13T10:00:30Z', 'anthropic-ratelimit-tokens-limit': '40000', 'anthropic-ratelimit-tokens-remaining': '3000', 'anthropic-ratelimit-tokens-reset': '2026-12-13T10:00:12Z' }), now);
  assert.equal(a.items.length, 2); assert.deepEqual(a.items[1], { id: 'tokens', limit: 40000, remaining: 3000, resetAt: Date.parse('2026-12-13T10:00:12Z') });
  const t = tightest(a, now); assert.equal(t.id, 'tokens'); assert.equal(t.low, true, 'under a tenth left is a warning');
  const o = fromHeaders('openai', headers({ 'x-ratelimit-limit-requests': '500', 'x-ratelimit-remaining-requests': '499', 'x-ratelimit-reset-requests': '120ms', 'x-ratelimit-limit-tokens': '200000', 'x-ratelimit-remaining-tokens': '150000', 'x-ratelimit-reset-tokens': '6m0s' }), now);
  assert.equal(o.items[1].resetAt, now + 360000); assert.equal(tightest(o, now).low, false); assert.equal(tightest(o, now).id, 'tokens');
  assert.equal(fromHeaders('anthropic', headers({}), now), null, 'no header: nothing');
  for (const p of ['google', 'xai', 'openrouter', 'local', 'openai-plan']) assert.equal(fromHeaders(p, headers({ 'x-ratelimit-limit-tokens': '10', 'x-ratelimit-remaining-tokens': '5' }), now), null, `${p} reports no limit this way`);
  assert.equal(fromHeaders('openai', headers({ 'x-ratelimit-limit-tokens': 'lots', 'x-ratelimit-remaining-tokens': '5' }), now), null, 'a number that is not one is not shown');
  assert.equal(fromKey({ data: { limit: null, limit_remaining: null, usage: 3 } }), null, 'a key with no limit shows nothing');
  const c = fromKey({ data: { limit: 10, limit_remaining: 0.5, usage: 9.5, limit_reset: 'monthly' } }); assert.equal(c.kind, 'credit'); assert.equal(tightest(c).low, true); assert.equal(c.resets, 'monthly');
  assert.equal(tightest(a, Date.parse('2026-12-13T10:00:20Z')).id, 'requests', 'a window that has refilled is left out'); assert.equal(tightest(a, Date.parse('2026-12-13T10:01:00Z')), null);
  assert.equal(fromKey({ data: { limit: 5, limit_remaining: -0.3 } }).remaining, 0, 'over the limit shows nothing left');
  assert.equal(fromKey(null), null); assert.equal(tightest(null), null);
  ok('headers and the OpenRouter key answer become limits; unknown providers and odd values show nothing');
}

// 2 the headers reach the reader, an error answer or a missing reader changes nothing
{
  const sse = 'data: {"choices":[{"delta":{"content":"x"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
  const mk = (h, status = 200) => async () => new Response(status === 200 ? sse : '{"error":{"message":"no"}}', { status, headers: { 'content-type': status === 200 ? 'text/event-stream' : 'application/json', ...h } });
  let seen = null; const call = (fetchImpl, extra = {}) => createProvider({ provider: 'openai', model: 'gpt-4.1', key: 'k', fetchImpl, ...extra }).stream({ system: 's', messages: [{ role: 'user', text: 'hi' }], tools: [] });
  await call(mk({ 'x-ratelimit-limit-tokens': '1000', 'x-ratelimit-remaining-tokens': '10', 'x-ratelimit-reset-tokens': '1s' }), { seen: (get) => { seen = fromHeaders('openai', get); } });
  assert.equal(seen.items[0].remaining, 10);
  seen = null; await assert.rejects(call(mk({ 'x-ratelimit-limit-tokens': '1000', 'x-ratelimit-remaining-tokens': '0', 'x-ratelimit-reset-tokens': '9s' }, 429), { seen: (get) => { seen = fromHeaders('openai', get); } })); assert.equal(seen.items[0].remaining, 0, 'a refused answer still says when the window refills');
  await call(mk({}), { seen: () => { throw new Error('reader failed'); } }); // a failing reader never stops the answer
  await call(mk({}));
  ok('the provider hands the headers to the reader; a failing reader or none changes nothing');
}

// 3 the service: OpenRouter's key call, once a minute, dropped when the key has no limit; nothing for providers that report nothing
{
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-limits-'));
  let calls = 0, mode = 'ok', answer = { data: { limit: 20, limit_remaining: 15, usage: 5, limit_reset: null } }, auth = '';
  const fetchImpl = async (url, init) => { calls++; assert.equal(url, 'https://openrouter.ai/api/v1/key'); auth = init.headers.authorization; if (mode === 'down') throw new Error('offline'); if (mode === 'refused') return new Response('{}', { status: 401 }); return new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json' } }); };
  const hs = {}; const settings = { workspace: tmp, chat: { provider: 'openrouter', models: { openrouter: 'm/x' } } };
  createChat({ h: (nm, f) => { hs[nm] = f; }, getWin: () => null, settings, saveSettings() {}, notes: {}, backend: {}, TOOLS: [], keyFile: () => path.join(tmp, 'k.json'), planFile: () => path.join(tmp, 'p.json'), openExternal() {}, safeStorage: { isEncryptionAvailable: () => true, getSelectedStorageBackend: () => 'gnome_libsecret', encryptString: (x) => Buffer.from(x), decryptString: (b) => b.toString() }, fetchImpl });
  let st = await hs['chat:state'](); assert.equal(st.limit, null, 'no key: nothing'); assert.equal(calls, 0, 'and no call is made');
  await hs['chat:key-set']('openrouter', 'sk-or-test-key');
  st = await hs['chat:state']();
  assert.equal(calls, 1); assert.equal(auth, 'Bearer sk-or-test-key'); assert.equal(st.limit.kind, 'credit'); assert.equal(st.limit.remaining, 15); assert.equal(st.limit.limit, 20); assert.equal(st.limit.low, false);
  assert.ok(!JSON.stringify(st.limit).includes('sk-or'), 'the key never appears in what the window gets');
  await hs['chat:state'](); assert.equal(calls, 1, 'at most one call a minute');
  answer = { data: { limit: null, limit_remaining: null } }; await hs['chat:key-set']('openrouter', 'sk-or-other'); st = await hs['chat:state']();
  assert.equal(calls, 2, 'a new key is asked about at once'); assert.equal(auth, 'Bearer sk-or-other'); assert.equal(st.limit, null, 'a key with no limit shows nothing, and the old key\'s credit is gone');
  await Promise.all([hs['chat:state'](), hs['chat:state']()]); assert.equal(calls, 2, 'at most one call a minute, shared');
  // a failing or refused call shows nothing and never throws
  answer = { data: { limit: 5, limit_remaining: 4 } };
  await hs['chat:key-set']('openrouter', 'sk-or-third'); st = await hs['chat:state'](); assert.equal(st.limit.remaining, 4);
  for (const m of ['down', 'refused']) { mode = m; await hs['chat:key-set']('openrouter', `sk-or-${m}`); st = await hs['chat:state'](); assert.equal(st.limit, null, `${m}: nothing is shown`); }
  await fs.rm(tmp, { recursive: true, force: true });
  ok('OpenRouter credit: read with the key, once a minute, nothing without a key');
}
console.log(`\nchat limits: ${n} checks passed`);
