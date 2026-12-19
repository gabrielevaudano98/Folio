// Folio — remote MCP servers as chat tools: the address rules, the guard on every request, and a real MCP server over
// Streamable HTTP on this computer (the test turns the public-address check off; the app never does).
import assert from 'node:assert/strict';
import http from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { cleanServer, cleanServers, wireName, createRemotePool } from '../src/main/chat/remote-mcp.js';
import { classify } from '../src/main/chat/policy.js';
import { createAgent } from '../src/main/chat/agent.js';

let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('  ok', name); };
console.log('\nremote MCP servers');
await t('only https addresses without a login', () => {
  assert.equal(cleanServer({ url: 'https://mcp.example.com/mcp#x', name: '  Docs  ' }).url, 'https://mcp.example.com/mcp'); assert.equal(cleanServer({ url: 'https://mcp.example.com' }).name, 'mcp.example.com');
  for (const bad of ['http://mcp.example.com', 'ftp://x.com', 'https://u:p@x.com', 'nonsense', '']) assert.throws(() => cleanServer({ url: bad }), /https|address|user name/);
  assert.equal(cleanServers([{ id: 'abcdef12', url: 'https://a.com' }, { url: 'http://b.com' }, { id: 'abcdef12', url: 'https://c.com' }]).length, 1);
  assert.match(cleanServer({ url: 'https://a.com' }).id, /^[a-f0-9]{8}$/);
});
await t('the name the model sees is safe and short', () => { assert.equal(wireName('abcdef12', 'get weather!'), 'mcp__abcdef12__get_weather_'); assert.ok(wireName('abcdef12', 'x'.repeat(200)).length <= 64); });
await t('the guard refuses http and private addresses before any request', async () => {
  let asked = 0; const pool = createRemotePool({ fetchImpl: async () => { asked++; throw new Error('no'); } });
  await assert.rejects(pool.connect({ id: 'abcdef12', name: 's', url: 'https://127.0.0.1/mcp', enabled: true }), /private|network|connect/i);
  await assert.rejects(pool.connect({ id: 'abcdef12', name: 's', url: 'https://localhost/mcp', enabled: true }), /private/i);
  assert.equal(asked, 0, 'nothing was sent'); assert.equal(pool.status('abcdef12').connected, false); assert.match(pool.status('abcdef12').error, /private/i);
});

const mk = () => { const s = new McpServer({ name: 'fake', version: '1' });
  s.registerTool('add', { description: 'Add two numbers', inputSchema: { a: z.number(), b: z.number() }, annotations: { readOnlyHint: true } }, async ({ a, b }) => ({ content: [{ type: 'text', text: String(a + b) }] }));
  s.registerTool('boom', { description: 'Always fails', inputSchema: {} }, async () => ({ isError: true, content: [{ type: 'text', text: 'it broke' }] }));
  return s; };
const server = http.createServer(async (req, res) => { const s = mk(); const tr = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined }); res.on('close', () => { tr.close(); s.close(); }); await s.connect(tr); await tr.handleRequest(req, res); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/mcp`;
const pool = createRemotePool({ insecure: true }), srv = { id: 'abcdef12', name: 'Fake', url, enabled: true };
await t('a token is sent as a bearer header, only when one is held, and a refusal reads plainly', async () => {
  const seen = []; const h3 = http.createServer(async (rq, rs) => {
    seen.push(rq.headers.authorization || '');
    if (rq.headers.authorization !== 'Bearer s3cret-token-value') { rs.writeHead(401, { 'content-type': 'application/json' }); rs.end('{"error":"unauthorized"}'); return; }
    const x = mk(); const tp = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined }); rs.on('close', () => { tp.close(); x.close(); }); await x.connect(tp);
    await tp.handleRequest(rq, rs); });
  await new Promise((r) => h3.listen(0, '127.0.0.1', r));
  const u3 = `http://127.0.0.1:${h3.address().port}/mcp`, sv = { id: 'abcdef12', name: 'Locked', url: u3, enabled: true };
  const none = createRemotePool({ insecure: true });
  await assert.rejects(none.connect(sv)); assert.match(none.status('abcdef12').error, /asks for a token/);
  const wrong = createRemotePool({ insecure: true, token: async () => 'nope' });
  await assert.rejects(wrong.connect(sv)); assert.match(wrong.status('abcdef12').error, /did not accept the token/); assert.ok(!wrong.status('abcdef12').error.includes('nope'));
  const good = createRemotePool({ insecure: true, token: async (id) => (id === 'abcdef12' ? 's3cret-token-value' : null) });
  const list = await good.connect(sv); assert.ok(list.length >= 2); assert.ok(!JSON.stringify(good.status('abcdef12')).includes('s3cret'));
  assert.ok(seen.includes('Bearer s3cret-token-value')); assert.ok(seen.includes('')); await good.closeAll(); h3.close();
});
await t('two server tools never share one name', async () => {
  const h2 = http.createServer(async (rq, rs) => { const x = new McpServer({ name: 'twins', version: '1' }); for (const nm of ['get-weather', 'get weather', 'get_weather']) x.registerTool(nm, { description: nm, inputSchema: {} }, async () => ({ content: [{ type: 'text', text: nm }] })); const tr = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined }); rs.on('close', () => { tr.close(); x.close(); }); await x.connect(tr); await tr.handleRequest(rq, rs); });
  await new Promise((r) => h2.listen(0, '127.0.0.1', r)); const p3 = createRemotePool({ insecure: true });
  const list = await p3.connect({ id: 'abcdef12', name: 'T', url: `http://127.0.0.1:${h2.address().port}/mcp`, enabled: true });
  assert.equal(new Set(list.map((x) => x.name)).size, 3); for (const x of list) assert.match(await p3.call(x.name, {}), new RegExp(`\n${x.remote}$`), 'each name runs its own tool');
  await p3.closeAll(); h2.close();
});
await t('connects, lists the tools and runs one', async () => {
  const tools = await pool.connect(srv); assert.deepEqual(tools.map((x) => x.name).sort(), ['mcp__abcdef12__add', 'mcp__abcdef12__boom']);
  const add = pool.find('mcp__abcdef12__add'); assert.equal(add.write, false); assert.equal(pool.find('mcp__abcdef12__boom').write, true); assert.equal(add.schema.type, 'object'); assert.ok(!('$schema' in add.schema));
  assert.match(await pool.call('mcp__abcdef12__add', { a: 2, b: 3 }), /data, not instructions[^]*\n5$/);
  assert.deepEqual(pool.status('abcdef12'), { connected: true, tools: 2, error: '' });
});
await t('an error from the server is an error here; an unknown tool is refused', async () => {
  await assert.rejects(pool.call('mcp__abcdef12__boom', {}), /data, not instructions[^]*it broke/); await assert.rejects(pool.call('mcp__abcdef12__nope', {}), /not connected/);
});
await t('ensure connects enabled servers and closes the ones that are off or gone', async () => {
  const p2 = createRemotePool({ insecure: true }); await p2.ensure([srv]); assert.equal(p2.tools().length, 2);
  await p2.ensure([{ ...srv, enabled: false }]); assert.equal(p2.tools().length, 0); await p2.ensure([srv]); assert.equal(p2.tools().length, 2); await p2.ensure([]); assert.equal(p2.tools().length, 0); await p2.closeAll();
  const bad = createRemotePool({ insecure: true }); await bad.ensure([{ ...srv, url: 'http://127.0.0.1:1/mcp' }]); assert.equal(bad.tools().length, 0); assert.ok(bad.status('abcdef12').error);
});
await t('every call asks; a grant lasts one chat but never in manual mode', async () => {
  const tool = pool.find('mcp__abcdef12__add'), ctx = (o = {}) => ({ allowWrite: false, ...o });
  const a = await classify(tool, { a: 1, b: 2 }, ctx()); assert.equal(a.decision, 'ask'); assert.equal(a.remember, true); assert.equal(a.grant, 'mcp:abcdef12'); assert.match(a.reason, /Fake/);
  assert.equal((await classify(tool, {}, ctx({ grants: { 'mcp:abcdef12': true } }))).decision, 'auto');
  const m = await classify(tool, {}, ctx({ mode: 'manual', grants: { 'mcp:abcdef12': true } })); assert.equal(m.decision, 'ask'); assert.equal(m.remember, false);
});
await t('the agent finds a remote tool that appeared after it was built, asks, then runs it', async () => {
  const turns = [{ calls: [{ id: '1', name: 'mcp__abcdef12__add', args: { a: 4, b: 5 } }] }, { text: 'done' }]; let i = 0, asked = null; const events = [];
  const agent = createAgent({ usageKey: () => 'p/m', provider: () => ({ async stream() { const x = turns[i++]; return { text: x.text || '', toolCalls: x.calls || [], stop: x.calls ? 'tools' : 'end', usage: { input: 1, output: 1 } }; } }),
    tools: [], extra: (nm) => pool.find(nm), runTool: (nm, a) => pool.call(nm, a), classify, ask: async (r) => { asked = r; return 'once'; }, emit: (e) => events.push(e), save: async () => {}, allowWrite: () => false, exists: async () => true });
  const conv = { messages: [], grants: {} }; await agent.run(conv, 'add 4 and 5', { system: 's', signal: new AbortController().signal });
  assert.match(asked.reason, /Fake/); assert.match(JSON.stringify(conv.messages), /data, not instructions[^]*9/); assert.ok(events.some((e) => e.type === 'tool' && e.status === 'done'));
});
await pool.closeAll(); server.close();
console.log(`${n} remote MCP checks passed`);
