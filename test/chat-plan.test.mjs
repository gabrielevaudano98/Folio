// Folio — chat mode with a ChatGPT plan (#105): the sign-in (PKCE, loopback callback, registration, refresh), the encrypted token
// store and the Responses API adapter, against fakes. No network, no Electron. The real OpenAI service has not been tried.
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { PLAN, authorizeUrl, newPkce, newHostId, signIn, refresh, createPlanStore, createPlanAuth } from '../src/main/chat/openai-plan.js';
import { createProvider, PROVIDERS, PLAN_NAMESPACE, PLAN_MODELS, chatModelIds } from '../src/main/chat/providers.js';
import { createChat } from '../src/main/chat/service.js';

console.log('\nchat mode: ChatGPT plan');
const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-plan-'));
const get = (url) => new Promise((res, rej) => http.get(url, (r) => { r.resume(); r.on('end', () => res(r.statusCode)); }).on('error', rej));
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });

/* ---------- pure pieces ---------- */
{
  const { verifier, challenge } = newPkce(); assert.match(verifier, /^[A-Za-z0-9_-]{43}$/);
  const { createHash } = await import('node:crypto'); assert.equal(challenge, createHash('sha256').update(verifier).digest('base64url'), 'S256 challenge');
  assert.match(newHostId(), /^urn:uuid:[0-9a-f-]{36}$/); assert.notEqual(newHostId(), newHostId());
  const first = new URL(authorizeUrl({ clientId: PLAN.registration, redirectUri: 'http://127.0.0.1:9/auth/callback', state: 's', nonce: 'n', challenge: 'c', hostId: 'urn:uuid:x', nameHint: 'Folio' }));
  assert.equal(first.origin + first.pathname, PLAN.authorize);
  assert.deepEqual(Object.fromEntries(first.searchParams), { client_id: 'dynamic_agent_client', redirect_uri: 'http://127.0.0.1:9/auth/callback', response_type: 'code', scope: PLAN.scopes, resource: 'https://api.openai.com/v1', state: 's', nonce: 'n', code_challenge: 'c', code_challenge_method: 'S256', ext_agent_host_id: 'urn:uuid:x', agent_name_hint: 'Folio' });
  const again = new URL(authorizeUrl({ clientId: 'oaiapp_1', redirectUri: 'http://127.0.0.1:9/auth/callback', state: 's', nonce: 'n', challenge: 'c', hostId: 'urn:uuid:x', nameHint: 'Folio' }));
  assert.equal(again.searchParams.get('client_id'), 'oaiapp_1'); assert.equal(again.searchParams.has('agent_name_hint'), false, 'the name hint is only sent when registering');
  assert.ok(PLAN.scopes.split(' ').includes('chatgpt.tokens.use.direct') && PLAN.scopes.includes('offline_access'));
  assert.equal(PROVIDERS['openai-plan'].plan, true); assert.equal(PROVIDERS['openai-plan'].host, 'https://api.openai.com/v1', 'the public Responses API, never chatgpt.com backend-api');
  console.log('  ✓ PKCE S256, authorize URL (registration entry point first, saved client id later), the public API host');
}

/* ---------- sign-in against a fake OpenAI ---------- */
const calls = [];
const fakeFetch = (reply) => async (url, init) => { const form = Object.fromEntries(new URLSearchParams(init.body)); calls.push({ url, form, redirect: init.redirect }); return reply(form, url); };
const okToken = (extra = {}) => ({ access_token: 'AT-1', refresh_token: 'RT-1', expires_in: 3600, scope: 'openid offline_access resource.invoke chatgpt.tokens.use.direct', ...extra });
const browser = (cb) => (url) => { const u = new URL(url); setTimeout(() => cb({ u, redirect: u.searchParams.get('redirect_uri'), state: u.searchParams.get('state') }), 5); };
{
  let opened;
  const t = await signIn({
    fetchImpl: fakeFetch(() => json(okToken())), hostId: 'urn:uuid:h', now: () => 1_000_000,
    openExternal: browser(async ({ u, redirect, state }) => {
      opened = u;
      assert.equal(await get(`${redirect}?code=stray&state=WRONG`), 200, 'a callback with the wrong state is ignored, the real one can still come');
      assert.equal(await get(redirect.replace('/auth/callback', '/elsewhere')), 404);
      const raw = await new Promise((res) => { const c = net.connect(Number(new URL(redirect).port), '127.0.0.1', () => c.write(`GET http://[ HTTP/1.1\r\nHost: 127.0.0.1:${new URL(redirect).port}\r\nConnection: close\r\n\r\n`)); let d = ''; c.on('data', (x) => (d += x)); c.on('end', () => res(d)); c.on('error', () => res(d)); });
      assert.match(raw, /^HTTP\/1\.1 400/, 'a malformed request line is answered 400 and the listener keeps running');
      await get(`${redirect}?code=CODE1&state=${state}&client_id=oaiapp_new`);
    }),
  });
  assert.match(opened.searchParams.get('redirect_uri'), /^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/, 'loopback on 127.0.0.1, never localhost');
  assert.equal(opened.searchParams.get('client_id'), 'dynamic_agent_client');
  const c = calls.at(-1); assert.equal(c.url, PLAN.token); assert.equal(c.redirect, 'error');
  assert.deepEqual({ ...c.form, code_verifier: !!c.form.code_verifier }, { grant_type: 'authorization_code', client_id: 'oaiapp_new', code: 'CODE1', code_verifier: true, redirect_uri: opened.searchParams.get('redirect_uri'), resource: 'https://api.openai.com/v1' }, 'no client secret; the issued client id is used, not the registration one');
  assert.deepEqual(t, { access: 'AT-1', refresh: 'RT-1', expiresAt: 1_000_000 + 3600_000, clientId: 'oaiapp_new' });
  // listener is closed afterwards
  await assert.rejects(get(opened.searchParams.get('redirect_uri')), /ECONNREFUSED/);
  console.log('  ✓ sign-in: stray and wrong-state callbacks ignored, issued client id kept, token request has no secret, listener closed');
}
{
  const run = (reply, cb, o = {}) => signIn({ fetchImpl: fakeFetch(reply), hostId: 'urn:uuid:h', openExternal: browser(cb), ...o });
  await assert.rejects(run(() => json(okToken()), ({ redirect, state }) => get(`${redirect}?error=access_denied&state=${state}`)), /did not allow/);
  await assert.rejects(run(() => json(okToken({ scope: 'openid profile' })), ({ redirect, state }) => get(`${redirect}?code=c&state=${state}&client_id=oaiapp_x`)), /plan use was not switched on/, 'an ID token alone does not allow plan use');
  await assert.rejects(run(() => json({ error: 'invalid_grant', error_description: 'leaks AT-SECRET' }, 400), ({ redirect, state }) => get(`${redirect}?code=c&state=${state}&client_id=oaiapp_x`)), (e) => /expired/.test(e.message) && !/SECRET/.test(e.message));
  await assert.rejects(run(() => json(okToken()), ({ redirect, state }) => get(`${redirect}?code=c&state=${state}`)), /did not register/, 'a first sign-in without an issued client id is refused');
  await assert.rejects(run(() => json(okToken()), () => {}, { waitMs: 60 }), /took too long/);
  await assert.rejects(signIn({ fetchImpl: fakeFetch(() => json(okToken())), hostId: 'h', openExternal: () => { throw new Error('no browser'); } }), /no browser/);
  const ok = await run(() => json(okToken()), ({ redirect, state }) => get(`${redirect}?code=c&state=${state}`), { clientId: 'oaiapp_saved' });
  assert.equal(ok.clientId, 'oaiapp_saved'); assert.equal(calls.at(-1).form.client_id, 'oaiapp_saved', 'later sign-ins reuse the saved client id');
  // a callback for another registration is refused; the same one is fine
  await assert.rejects(run(() => json(okToken()), ({ redirect, state }) => get(`${redirect}?code=c&state=${state}&client_id=oaiapp_OTHER`), { clientId: 'oaiapp_saved' }), /different registration/);
  assert.equal((await run(() => json(okToken()), ({ redirect, state }) => get(`${redirect}?code=c&state=${state}&client_id=oaiapp_saved`), { clientId: 'oaiapp_saved' })).clientId, 'oaiapp_saved');
  // a person can cancel a sign-in that waits for the browser
  { const pre = new AbortController(); pre.abort(); let opened = false; await assert.rejects(signIn({ fetchImpl: fakeFetch(() => json(okToken())), hostId: 'h', signal: pre.signal, openExternal: () => { opened = true; } }), /cancelled/); assert.equal(opened, false, 'a sign-in cancelled before it began never opens the browser'); }
  { const ac = new AbortController(); setTimeout(() => ac.abort(), 30); await assert.rejects(run(() => json(okToken()), () => {}, { signal: ac.signal }), /cancelled/); }
  console.log('  ✓ sign-in refusals: denied, plan not switched on, expired code (no token echoed), no client id, timeout, no browser');
}

/* ---------- refresh and the store ---------- */
{
  const t = await refresh({ fetchImpl: fakeFetch(() => json(okToken({ access_token: 'AT-2', refresh_token: 'RT-2' }))), tokens: { access: 'AT-1', refresh: 'RT-1', clientId: 'oaiapp_a' }, now: () => 5 });
  assert.deepEqual(calls.at(-1).form, { grant_type: 'refresh_token', refresh_token: 'RT-1', client_id: 'oaiapp_a', resource: 'https://api.openai.com/v1' }, 'the saved client id, no scope');
  assert.deepEqual(t, { access: 'AT-2', refresh: 'RT-2', expiresAt: 5 + 3600_000, clientId: 'oaiapp_a' }, 'the replacement refresh token is kept');
  { // signing out keeps the issued client id and removes only the tokens; terminal refresh codes sign out; other failures do not
    const f = path.join(tmp, 'keep', 'p.json'); const st = createPlanStore({ file: () => f, safeStorage: { isEncryptionAvailable: () => true, getSelectedStorageBackend: () => 'x', encryptString: (x) => Buffer.from(x), decryptString: (b) => b.toString() } });
    await st.save({ access: 'A', refresh: 'R', expiresAt: 0, clientId: 'oaiapp_keep' }); await st.clear();
    assert.deepEqual(await st.load(), { clientId: 'oaiapp_keep' }); assert.ok(!(await fs.readFile(f, 'utf8')).includes('A'), 'no token left');
    for (const code of ['invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired', 'refresh_token_invalidated', 'refresh_token_reused']) {
      await st.save({ access: 'A', refresh: 'R', expiresAt: 0, clientId: 'oaiapp_keep' });
      const au = createPlanAuth({ store: st, fetchImpl: fakeFetch(() => json({ error: code }, 400)), openExternal: () => {}, hostId: () => 'h', now: () => 1e12 });
      await assert.rejects(au.token(), /expired/); assert.equal(await au.signedIn(), false, code); assert.equal((await st.load()).clientId, 'oaiapp_keep');
    }
    await st.save({ access: 'A', refresh: 'R', expiresAt: 0, clientId: 'c' });
    const net = createPlanAuth({ store: st, fetchImpl: async () => { throw new Error('offline'); }, openExternal: () => {}, hostId: () => 'h', now: () => 1e12 });
    await assert.rejects(net.token(), /Could not reach/); assert.equal(await net.signedIn(), true, 'a network failure keeps the person signed in');
    await assert.rejects(net.token(), /Could not reach/, 'and the next request tries again (the slot was freed)');
    { // clear() when the client-id-preserving save fails: the token file is removed anyway
      const bad = { isEncryptionAvailable: () => true, getSelectedStorageBackend: () => 'x', encryptString: (x) => Buffer.from(x), decryptString: (b) => b.toString() };
      const f3 = path.join(tmp, 'keep', 'p3.json'); const st3 = createPlanStore({ file: () => f3, safeStorage: bad });
      await st3.save({ access: 'A', refresh: 'R', expiresAt: 0, clientId: 'c' });
      bad.encryptString = () => { throw new Error('keychain locked'); };
      await st3.clear(); assert.equal(await fs.stat(f3).catch(() => null), null, 'the tokens are gone even though the id could not be kept');
      assert.equal(await createPlanAuth({ store: st3, fetchImpl: fakeFetch(() => json({})), openExternal: () => {}, hostId: () => 'h' }).signedIn(), false);
    }
    // another renewal that finished first is used, not repeated
    let n2 = 0; const st2 = createPlanStore({ file: () => path.join(tmp, 'keep', 'p2.json'), safeStorage: { isEncryptionAvailable: () => true, getSelectedStorageBackend: () => 'x', encryptString: (x) => Buffer.from(x), decryptString: (b) => b.toString() } });
    await st2.save({ access: 'OLD', refresh: 'R', expiresAt: 0, clientId: 'c' });
    const a2 = createPlanAuth({ store: st2, fetchImpl: fakeFetch(() => { n2++; return json(okToken()); }), openExternal: () => {}, hostId: () => 'h', now: () => 5 });
    const origLoad = st2.load.bind(st2); let first = true; st2.load = async () => { const t = await origLoad(); if (first) { first = false; await st2.save({ access: 'FRESH', refresh: 'R2', expiresAt: 1e12, clientId: 'c' }); } return t; }; // the token is renewed by someone else right after the first read
    assert.equal(await a2.token(), 'FRESH'); assert.equal(n2, 0, 'the renewal re-reads the store and finds a fresh token');
  }
  // a renewal need not repeat the scope, but one that names scopes without the plan scope is refused
  assert.equal((await refresh({ fetchImpl: fakeFetch(() => json(okToken({ scope: undefined }))), tokens: { refresh: 'R', clientId: 'c' } })).access, 'AT-1');
  await assert.rejects(refresh({ fetchImpl: fakeFetch(() => json(okToken({ scope: 'openid' }))), tokens: { refresh: 'R', clientId: 'c' } }), /not switched on/);
  const keep = await refresh({ fetchImpl: fakeFetch(() => json(okToken({ refresh_token: undefined }))), tokens: { refresh: 'RT-OLD', clientId: 'c' } }); assert.equal(keep.refresh, 'RT-OLD');
  await assert.rejects(refresh({ fetchImpl: fakeFetch(() => json({})), tokens: null }), /Sign in/);

  const fake = (ok = true, backend = 'gnome_libsecret') => ({ isEncryptionAvailable: () => ok, getSelectedStorageBackend: () => backend, encryptString: (s) => Buffer.from('enc:' + [...s].reverse().join('')), decryptString: (b) => [...b.toString().slice(4)].reverse().join('') });
  const file = path.join(tmp, 'data', 'ai-plan.json'); const store = createPlanStore({ file: () => file, safeStorage: fake() });
  assert.equal(await store.load(), null);
  await store.save({ access: 'AT-SECRET-1', refresh: 'RT-SECRET-1', expiresAt: 1, clientId: 'c' });
  const raw = await fs.readFile(file, 'utf8'); assert.ok(!raw.includes('SECRET') && !raw.includes('AT-'), 'tokens are not in the file as text');
  if (process.platform !== 'win32') assert.equal((await fs.stat(file)).mode & 0o777, 0o600);
  assert.equal((await store.load()).access, 'AT-SECRET-1');
  await assert.rejects(createPlanStore({ file: () => file, safeStorage: fake(false) }).save({}), /secure place/); await assert.rejects(createPlanStore({ file: () => file, safeStorage: fake(true, 'basic_text') }).save({}), /secure place/);
  await fs.writeFile(file, '{ not json'); assert.equal(await store.load(), null, 'a damaged file means signed out'); await store.clear(); assert.equal(await store.load(), null);

  // the auth: valid token as is, renewed once when about to expire (even for concurrent requests), signed out when the grant is gone
  let clock = 0; let n = 0; await store.save({ access: 'A0', refresh: 'R0', expiresAt: 10 * 60_000, clientId: 'oaiapp_a' });
  const auth = createPlanAuth({ store, fetchImpl: fakeFetch(async () => { n++; await new Promise((r) => setTimeout(r, 20)); return json(okToken({ access_token: 'A' + n, refresh_token: 'R' + n })); }), openExternal: () => {}, hostId: () => 'h', now: () => clock });
  assert.equal(await auth.token(), 'A0'); assert.equal(n, 0, 'far from expiry: no request');
  clock = 9 * 60_000; const both = await Promise.all([auth.token(), auth.token()]); assert.deepEqual(both, ['A1', 'A1']); assert.equal(n, 1, 'two requests at once renew once');
  assert.equal((await store.load()).refresh, 'R1');
  clock = 1e9; const bad = createPlanAuth({ store, fetchImpl: fakeFetch(() => json({ error: 'invalid_grant' }, 400)), openExternal: () => {}, hostId: () => 'h', now: () => clock });
  await assert.rejects(bad.token(), /expired/); assert.equal(await bad.signedIn(), false, 'a lost grant signs the person out'); await assert.rejects(bad.token(), /Sign in with ChatGPT/);
  await auth.signOut(); assert.equal(await auth.signedIn(), false);
  // sign-out wins over a renewal that is already running ...
  await store.save({ access: 'OLD', refresh: 'R', expiresAt: 0, clientId: 'c' });
  let release; const slow = createPlanAuth({ store, fetchImpl: fakeFetch(() => new Promise((r) => { release = () => r(json(okToken({ access_token: 'LATE' }))); })), openExternal: () => {}, hostId: () => 'h', now: () => 1e12 });
  const pending = slow.token(); const pendingOk = assert.rejects(pending, /signed out/); await new Promise((r) => setTimeout(r, 20)); await slow.signOut(); release();
  await pendingOk; assert.equal((await store.load())?.access, undefined, 'the late renewal did not put the tokens back'); assert.equal(await slow.signedIn(), false);
  // ... and over a sign-in that is waiting for the browser
  const waiting = createPlanAuth({ store, fetchImpl: fakeFetch(() => json(okToken())), openExternal: () => {}, hostId: () => 'h', waitMs: 5000 });
  const si = waiting.signIn(); const siOk = assert.rejects(si, /cancelled/); await new Promise((r) => setTimeout(r, 30)); await waiting.signOut(); await siOk; assert.equal((await store.load())?.access, undefined);
  const si2 = waiting.signIn(); const si2Ok = assert.rejects(si2, /cancelled/); await new Promise((r) => setTimeout(r, 30)); waiting.cancelSignIn(); await si2Ok;
  // a sign-in that completes after sign-out began is not saved
  let go; const fin = createPlanAuth({ store, fetchImpl: fakeFetch(() => new Promise((r) => { go = () => r(json(okToken())); })), openExternal: browser(({ redirect, state }) => get(`${redirect}?code=c&state=${state}`)), hostId: () => 'h' });
  const si3 = fin.signIn(); const si3Ok = assert.rejects(si3, /cancelled/); await new Promise((r) => setTimeout(r, 60)); await fin.signOut(); go(); await si3Ok; assert.equal((await store.load())?.access, undefined, 'a sign-in finishing after sign-out saves nothing');
  console.log('  ✓ refresh keeps the replacement token, store is encrypted and owner-only, one renewal at a time, a lost grant signs out');
}

/* ---------- the Responses API adapter ---------- */
{
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
      const b = JSON.parse(body); seen.push({ url: req.url, auth: req.headers.authorization, body: b });
      const send = (events, end = true) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const e of events) res.write(`data: ${JSON.stringify(e)}\n\n`); if (end) res.end(); else res.destroy(); };
      const mode = req.headers['x-mode'] || b.instructions;
      if (mode === 'tools') return send([
        { type: 'response.output_text.delta', delta: 'Let me ' }, { type: 'response.output_text.delta', delta: 'look.' },
        { type: 'response.output_item.added', output_index: 1, item: { type: 'function_call', call_id: 'call_a', name: 'read_note', namespace: 'folio', arguments: '' } },
        { type: 'response.function_call_arguments.delta', output_index: 1, delta: '{"path":' }, { type: 'response.function_call_arguments.delta', output_index: 1, delta: '"a.md"}' },
        { type: 'response.output_item.done', output_index: 1, item: { type: 'function_call', call_id: 'call_a', name: 'read_note', arguments: '{"path":"a.md"}' } },
        { type: 'response.completed', response: { usage: { input_tokens: 900, output_tokens: 12, input_tokens_details: { cached_tokens: 600 } } } }]);
      if (req.url.startsWith('/bad/')) { res.writeHead(401, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: { message: `refused token ${req.headers.authorization}` } })); } // echoes the token back
      if (mode === 'limit') return send([{ type: 'response.failed', response: { error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'raw text' } } }]);
      if (mode === 'cut') return send([{ type: 'response.output_text.delta', delta: 'half' }]); // the stream ends with no response.completed
      if (mode === 'incomplete') return send([{ type: 'response.output_text.delta', delta: 'long' }, { type: 'response.incomplete', response: { incomplete_details: { reason: 'max_output_tokens' } } }]);
      send([{ type: 'response.output_text.delta', delta: 'hi' }, { type: 'response.completed', response: { usage: { input_tokens: 5, output_tokens: 1 } } }]);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
  const p = createProvider({ provider: 'openai-plan', key: 'AT-LIVE', model: 'gpt-x', baseUrl: base });
  const tools = [{ name: 'read_note', description: 'Read', schema: { type: 'object', properties: { path: { type: 'string' } } } }, { name: 'edit_note', description: 'Edit', schema: { type: 'object', properties: {} } }];
  const history = [{ role: 'user', text: 'q', context: '<note path="n.md">x</note>' }, { role: 'assistant', text: 'ok', toolCalls: [{ id: 'c1', name: 'read_note', args: { path: 'n.md' } }] }, { role: 'tool', results: [{ id: 'c1', name: 'read_note', text: 'body', isError: false }, { id: 'c2', name: 'x', text: 'bad', isError: true }] }];
  const deltas = []; const r = await p.stream({ system: 'tools', messages: history, tools, onText: (d) => deltas.push(d) });
  assert.equal(r.text, 'Let me look.'); assert.deepEqual(deltas, ['Let me ', 'look.']); assert.equal(r.stop, 'tools');
  assert.deepEqual(r.toolCalls, [{ id: 'call_a', name: 'read_note', args: { path: 'a.md' } }]); assert.deepEqual(r.usage, { input: 300, output: 12, cacheRead: 600 }, 'cached tokens are split out of the input');
  const s = seen.at(-1); assert.equal(s.url, '/responses'); assert.equal(s.auth, 'Bearer AT-LIVE');
  assert.equal(s.body.store, false); assert.equal(s.body.stream, true); assert.equal(s.body.instructions, 'tools'); assert.equal('max_output_tokens' in s.body, false); assert.equal('previous_response_id' in s.body, false); assert.equal('temperature' in s.body, false);
  assert.ok(!s.body.input.some((i) => i.role === 'system'), 'no system item: the prompt is `instructions`');
  assert.deepEqual(s.body.input, [
    { type: 'message', role: 'user', content: '<note path="n.md">x</note>\n\nq' }, { type: 'message', role: 'assistant', content: 'ok' },
    { type: 'function_call', call_id: 'c1', name: 'read_note', namespace: PLAN_NAMESPACE, arguments: '{"path":"n.md"}' },
    { type: 'function_call_output', call_id: 'c1', name: 'read_note', namespace: PLAN_NAMESPACE, output: 'body' }, { type: 'function_call_output', call_id: 'c2', name: 'x', namespace: PLAN_NAMESPACE, output: 'Error: bad' }]);
  assert.equal(s.body.tools.length, 1); assert.equal(s.body.tools[0].type, 'namespace'); assert.deepEqual(s.body.tools[0].tools.map((t) => [t.type, t.name]), [['function', 'read_note'], ['function', 'edit_note']], 'function tools grouped in one namespace');
  await assert.rejects(p.stream({ system: 'limit', messages: history, tools }), /share of your ChatGPT plan/);
  await assert.rejects(p.stream({ system: 'cut', messages: history, tools }), /cut off/);
  await assert.rejects(p.stream({ system: 'incomplete', messages: history, tools }), /ended the answer early \(max_output_tokens\)/, 'an incomplete answer is never kept as if it were whole');
  assert.equal((await p.stream({ system: 'plain', messages: [{ role: 'user', text: 'q' }], tools: [] })).text, 'hi'); assert.equal('tools' in seen.at(-1).body, false);
  const e = await createProvider({ provider: 'openai-plan', key: 'AT-SECRET', model: 'm', baseUrl: base + '/bad' }).stream({ system: 'plain', messages: history, tools }).catch((x) => x);
  assert.ok(e instanceof Error && /refused token/.test(e.message) && e.status === 401, 'the error branch ran');
  assert.ok(!e.message.includes('AT-SECRET'), 'a server cannot hand the token back through an error');
  server.close();
  console.log('  ✓ Responses adapter: stateless and streamed, system as instructions, tools in one namespace, calls assembled, failures and cut streams are errors');
}

/* ---------- the model list: the real list, filtered; never empty, always with the reason (#105) ---------- */
{
  assert.deepEqual(chatModelIds(['text-embedding-3-small', 'gpt-5', 'whisper-1', 'o4-mini', 'gpt-4o-mini-tts', 'dall-e-3', 'gpt-5', 'omni-moderation-latest', 'gpt-image-1']), ['gpt-5', 'o4-mini']);
  assert.deepEqual(PROVIDERS['openai-plan'].models, PLAN_MODELS); assert.ok(PLAN_MODELS.length >= 3, 'the select always has choices');
  const store = createPlanStore({ file: () => path.join(tmp, 'plan-models.json'), safeStorage: { isEncryptionAvailable: () => true, getSelectedStorageBackend: () => 'gnome_libsecret', encryptString: (x) => Buffer.from(x), decryptString: (b) => b.toString() } });
  await store.save({ access: 'AT', refresh: 'RT', clientId: 'c', expiresAt: Date.now() + 3_600_000 });
  const run = async (reply) => {
    const hs = {}; const settings = { workspace: tmp, chat: {} };
    createChat({ h: (n, f) => { hs[n] = f; }, getWin: () => null, settings, saveSettings() {}, notes: {}, backend: {}, TOOLS: [], keyFile: () => path.join(tmp, 'k.json'), planFile: () => path.join(tmp, 'plan-models.json'), openExternal() {}, safeStorage: { isEncryptionAvailable: () => true, getSelectedStorageBackend: () => 'gnome_libsecret', encryptString: (x) => Buffer.from(x), decryptString: (b) => b.toString() }, fetchImpl: async (url) => { if (url.endsWith('/models')) return reply(); throw new Error('no network in tests'); } });
    return hs['chat:plan-models']();
  };
  const ok = await run(() => json({ data: [{ id: 'gpt-5' }, { id: 'text-embedding-3-large' }, { id: 'o4-mini' }] }));
  assert.deepEqual(ok, { models: ['gpt-5', 'o4-mini'], fallback: false, error: '' });
  const denied = await run(() => json({ error: { message: 'Missing scopes: api.model.read' } }, 403));
  assert.equal(denied.fallback, true); assert.deepEqual(denied.models, PLAN_MODELS); assert.match(denied.error, /HTTP 403.*Missing scopes/);
  const empty = await run(() => json({ data: [{ id: 'whisper-1' }] })); assert.equal(empty.fallback, true); assert.match(empty.error, /no chat models/);
  const down = await run(() => { throw new Error('offline'); }); assert.equal(down.fallback, true); assert.match(down.error, /offline/);
  console.log('  ✓ plan models: filtered real list; a refused, empty or unreachable list gives the known ids with the real reason');
}

await fs.rm(tmp, { recursive: true, force: true });
console.log('chat mode: ChatGPT plan: all passed');
