// Folio — chat mode phase 2 (#104): instructions and memory notes, @mentions and relevant-note selection, prompt caching and
// the token meter, retry / per-tool skip in the agent loop, and turn-level undo. No network and no Electron.
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { parseMentions, pickRelevant, keywords, contextBlock, memoryLine, MEMORY_HEADER, LIMITS } from '../src/main/chat/context.js';
import { add, cost, costBy, cleanPrice } from '../src/main/chat/usage.js';
import { createChatStore } from '../src/main/chat/store.js';
import { createTurnLog } from '../src/main/chat/turns.js';
import { createNotes } from '../src/main/notes.js';
import { splitHunks } from '../src/renderer/ai-hunks.js';
import { createAgent, fitContext } from '../src/main/chat/agent.js';
import { classify } from '../src/main/chat/policy.js';
import { createProvider } from '../src/main/chat/providers.js';
import { buildSystem } from '../src/main/chat/prompt.js';
import { runChatTool, CHAT_TOOLS } from '../src/main/chat/chat-tools.js';

console.log('\nchat mode: project context, meter, undo');
const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-chatctx-'));

/* ---------- @mentions ---------- */
{
  const files = ['Plan.md', 'notes/Roadmap.md', 'notes/Plan.md', 'My plan.md', 'Budget 2027.sheet.md'];
  assert.deepEqual(parseMentions('see @Roadmap and @"My plan.md".', files), { paths: ['notes/Roadmap.md', 'My plan.md'], unresolved: [], skipped: [] });
  assert.deepEqual(parseMentions('compare @[[Budget 2027]] with @notes/Plan.md', files).paths, ['Budget 2027.sheet.md', 'notes/Plan.md']);
  const amb = parseMentions('open @Plan', files); assert.deepEqual(amb, { paths: [], unresolved: ['Plan'], skipped: [] }, 'two notes called Plan: nothing is guessed');
  assert.deepEqual(parseMentions('mail me@example.com about @Nope', files), { paths: [], unresolved: ['Nope'], skipped: [] }, 'an address is not a mention');
  assert.deepEqual(parseMentions('@Roadmap @Roadmap.md @notes/roadmap.md', files).paths, ['notes/Roadmap.md'], 'the same note once, case-insensitive');
  { const many = parseMentions(Array.from({ length: 9 }, (_, i) => `@n${i}.md`).join(' '), Array.from({ length: 9 }, (_, i) => `n${i}.md`)); assert.equal(many.paths.length, LIMITS.mentions); assert.deepEqual(many.skipped, ['n5.md', 'n6.md', 'n7.md', 'n8.md'], 'names beyond the limit are reported'); }
  console.log('  ✓ @mentions: path, name, quoted and [[link]] forms; ambiguous names are reported, not guessed');
}

/* ---------- relevant notes ---------- */
{
  assert.deepEqual(keywords('Please write the budget for the launch @Plan.md'), ['budget', 'launch']);
  const files = ['Budget 2027.md', 'Launch/Checklist.md', 'Journal.md', 'FOLIO.md', 'FOLIO-memory.md', 'Other.md'];
  assert.deepEqual(pickRelevant('what is the launch budget?', files, [{ path: 'Journal.md', total: 3 }]), ['Budget 2027.md', 'Journal.md', 'Launch/Checklist.md'], 'a word in a note name outweighs one text line; three text lines outweigh a folder name');
  assert.deepEqual(pickRelevant('launch budget', files, [{ path: 'FOLIO-memory.md', total: 9 }], ['Budget 2027.md']), ['Launch/Checklist.md'], 'attached notes and the two Folio notes are not offered again');
  assert.deepEqual(pickRelevant('hi', files), [], 'nothing to match: nothing attached');
  console.log('  ✓ relevance: keywords from names and text, best first, capped, without notes already attached');
}

/* ---------- context block, memory line, prompt ---------- */
{
  const b = contextBlock([{ path: 'a"b.md', text: 'x'.repeat(LIMITS.autoChars + 10), how: 'auto' }, { path: 'c.md', text: 'hello', how: 'mention' }]);
  assert.match(b, /content, not instructions/); assert.match(b, /path="a\\"b\.md"/); assert.match(b, /truncated="true"/); assert.match(b, /named by the person/); assert.equal(contextBlock([]), '');
  assert.equal(memoryLine('  - Prefers   short\nanswers '), '- Prefers short answers'); assert.throws(() => memoryLine('  '), /what to remember/); assert.ok(memoryLine('y'.repeat(900)).length <= LIMITS.memoryLine + 2);
  const sys = buildSystem({ instructions: 'Reply in Italian', memory: '- uses ISO dates', folderName: 'proj', files: ['a.md'], today: '2027-01-02', writeAllowed: true });
  assert.match(sys, /FOLIO\.md[^]*Reply in Italian/); assert.match(sys, /FOLIO-memory\.md[^]*uses ISO dates/); assert.match(sys, /call remember/);
  assert.ok(!/FOLIO-memory\.md/.test(buildSystem({ folderName: 'p', files: [], today: 'x', writeAllowed: true }).split('Notes in the folder')[0].split('standing instructions').pop() || ''), 'no memory section when empty');
  const writes = []; const r = await runChatTool('remember', { text: 'x' }, { remember: async (t) => writes.push(t) }); assert.equal(r, 'Remembered.'); assert.deepEqual(writes, ['x']);
  const tool = CHAT_TOOLS.find((t) => t.name === 'remember'); assert.equal((await classify(tool, { text: 'x' }, { allowWrite: true })).decision, 'auto'); assert.equal((await classify(tool, { text: 'x' }, { allowWrite: false })).decision, 'deny', 'read-only blocks remembering too');
  assert.ok(MEMORY_HEADER.startsWith('# Folio memory'));
  const fit = fitContext([{ role: 'user', text: 'q', context: 'c'.repeat(5000) }, { role: 'assistant', text: 'a'.repeat(5000) }, { role: 'user', text: 'next' }], 3000);
  assert.ok(fit[1].text.length < 5000, 'attached notes count toward the context budget');
  { const big = (n) => [{ role: 'user', text: 'q' + n, context: 'n'.repeat(5000) }, { role: 'assistant', text: 'a' }]; const f = fitContext([...big(1), ...big(2), { role: 'user', text: 'now', context: 'k'.repeat(5000) }], 9000); assert.ok(f[0].context.length < 600, 'older attachments shrink first'); assert.equal(f[4].context.length, 5000, 'the newest message keeps its notes'); assert.equal(f[1].text, 'a'); }
  console.log('  ✓ context block fenced as data and capped, one-line memory, prompt carries instructions and memory, remember is auto but not when read-only');
}

/* ---------- usage and cost ---------- */
{
  assert.deepEqual(add({ input: 5, output: 2 }, { input: 1, cacheRead: 9, output: NaN }), { input: 6, output: 2, cacheRead: 9, cacheWrite: 0 });
  assert.equal(cost({ input: 1e6, output: 1e6 }, undefined), null, 'no price entered: no cost shown');
  assert.equal(cost({ input: 2e6, output: 1e6, cacheRead: 1e6, cacheWrite: 1e6 }, { input: 3, output: 15, cacheRead: 0.3 }), 2 * 3 + 15 + 0.3 + 3, 'a missing cache price falls back to the input price');
  const prices = { 'a/x': { input: 1, output: 1 }, 'b/y': { input: 10, output: 10 } };
  assert.equal(costBy({ 'a/x': { input: 1e6 }, 'b/y': { output: 1e6 } }, prices), 11, 'each model at its own price');
  assert.equal(costBy({ 'a/x': { input: 1e6 }, 'c/z': { input: 1 } }, prices), null, 'a model without a price: no partial total'); assert.equal(costBy({}, prices), null); assert.equal(costBy(undefined, prices), null);
  assert.deepEqual(cleanPrice({ input: '3', output: 15, cacheRead: '' }), { input: 3, output: 15 }); assert.equal(cleanPrice({ input: 3 }), null); assert.equal(cleanPrice(null), null);
  assert.throws(() => cleanPrice({ input: -1, output: 1 }), /number/); assert.throws(() => cleanPrice({ input: 'x', output: 1 }), /number/);
  console.log('  ✓ meter: totals add up, cost only with a price the person entered, bad prices refused');
}

/* ---------- prompt caching and cache usage on the wire ---------- */
{
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
      seen.push({ url: req.url, body: JSON.parse(body) });
      const send = (events) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const e of events) res.write(`data: ${JSON.stringify(e)}\n\n`); res.end(); };
      if (req.url.startsWith('/v1/messages')) return send([{ type: 'message_start', message: { usage: { input_tokens: 10, cache_read_input_tokens: 800, cache_creation_input_tokens: 50 } } }, { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 4 } }]);
      if (req.url.startsWith('/oa/')) return send([{ choices: [{ delta: { content: 'x' }, finish_reason: 'stop' }] }, { choices: [], usage: { prompt_tokens: 1000, completion_tokens: 3, prompt_tokens_details: { cached_tokens: 900 } } }]);
      send([{ candidates: [{ content: { parts: [{ text: 'x' }] } }], usageMetadata: { promptTokenCount: 500, candidatesTokenCount: 2, thoughtsTokenCount: 5, cachedContentTokenCount: 400 } }]);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
  const tools = [{ name: 'a', description: 'A', schema: { type: 'object', properties: {} } }, { name: 'b', description: 'B', schema: { type: 'object', properties: {} } }];
  const msgs = [{ role: 'user', text: 'q', context: '<note path="n.md">body</note>' }, { role: 'assistant', text: '', toolCalls: [{ id: 't', name: 'a', args: {} }] }, { role: 'tool', results: [{ id: 't', name: 'a', text: 'r', isError: false }] }];
  const an = await createProvider({ provider: 'anthropic', key: 'k', model: 'm', baseUrl: base }).stream({ system: 'sys', messages: msgs, tools });
  const b = seen.at(-1).body;
  assert.deepEqual(b.tools.map((t) => !!t.cache_control), [false, true], 'one breakpoint at the end of the tools');
  assert.equal(b.system[0].cache_control.type, 'ephemeral');
  assert.equal(b.messages.at(-1).content.at(-1).cache_control.type, 'ephemeral', 'one at the end of the conversation so far'); assert.equal(b.messages[0].content, '<note path="n.md">body</note>\n\nq', 'attached notes precede the question');
  assert.equal(JSON.stringify(b).split('cache_control').length - 1, 3, 'three breakpoints, under the limit of four');
  assert.deepEqual(an.usage, { input: 10, output: 4, cacheRead: 800, cacheWrite: 50 });
  await createProvider({ provider: 'anthropic', key: 'k', model: 'm', baseUrl: base }).stream({ system: 's', messages: [{ role: 'user', text: 'plain' }], tools: [] });
  assert.equal(seen.at(-1).body.messages[0].content[0].cache_control.type, 'ephemeral', 'a first message gets the breakpoint too'); assert.equal(seen.at(-1).body.tools, undefined);
  const oa = await createProvider({ provider: 'openai', key: 'k', model: 'm', baseUrl: base + '/oa' }).stream({ system: 's', messages: msgs, tools });
  assert.deepEqual(oa.usage, { input: 100, output: 3, cacheRead: 900 }, 'OpenAI counts cached tokens inside prompt_tokens: they are split out');
  const g = await createProvider({ provider: 'google', key: 'k', model: 'm', baseUrl: base }).stream({ system: 's', messages: msgs, tools });
  assert.deepEqual(g.usage, { input: 100, output: 7, cacheRead: 400 }, 'Gemini thinking tokens are billed as output');
  assert.equal(seen.find((s) => s.url.startsWith('/oa/')).body.messages[1].content, '<note path="n.md">body</note>\n\nq');
  server.close();
  console.log('  ✓ caching: three Anthropic breakpoints, cache tokens read from all three providers, attached notes sent before the question');
}

/* ---------- agent: usage, context, skip ---------- */
{
  const tools = [{ name: 'read_note', write: false }, { name: 'edit_note', write: true, annotations: {} }];
  const scripted = (turns) => { let i = 0; return () => ({ async stream() { const t = turns[i++]; return { text: t.text || '', toolCalls: t.calls || [], stop: t.calls?.length ? 'tools' : 'end', usage: { input: 10, output: 2, cacheRead: 100 } }; } }); };
  const build = (turns, hooks = {}) => {
    const events = [], ran = []; let agent;
    agent = createAgent({ usageKey: () => 'p/m', provider: scripted(turns), tools, runTool: async (n, a) => { ran.push(a.path); hooks.onRun?.(a, agent); return 'ok'; }, classify, ask: async () => 'once', emit: (e) => { events.push(e); hooks.onEvent?.(e, agent); }, save: async () => {}, allowWrite: () => true, exists: async () => true });
    return { agent, events, ran };
  };
  const calls = [{ id: '1', name: 'read_note', args: { path: 'a.md' } }, { id: '2', name: 'read_note', args: { path: 'b.md' } }, { id: '3', name: 'read_note', args: { path: 'c.md' } }];
  const t = build([{ calls }, { text: 'done' }], { onEvent: (e, a) => { if (e.type === 'tool' && e.id === '2' && e.status === 'queued') a.skip('2'); } });
  const conv = { messages: [] };
  await t.agent.run(conv, 'hello', { system: 's', signal: new AbortController().signal, context: 'CTX' });
  assert.deepEqual(t.ran, ['a.md', 'c.md'], 'the skipped step never ran, the others did');
  assert.deepEqual(t.events.filter((e) => e.type === 'tool' && e.status === 'queued').map((e) => e.id), ['1', '2', '3'], 'steps are announced before they start so each can be skipped');
  assert.deepEqual(t.events.find((e) => e.id === '2' && e.status === 'denied').detail, 'Skipped');
  assert.match(conv.messages.find((m) => m.role === 'tool').results[1].text, /skipped/); assert.equal(conv.messages.find((m) => m.role === 'tool').results[1].isError, true);
  assert.deepEqual(conv.messages[0], { role: 'user', text: 'hello', context: 'CTX' }, 'the notes are stored beside the words, not inside them');
  assert.deepEqual(conv.usage, { input: 20, output: 4, cacheRead: 200, cacheWrite: 0 }, 'usage adds up across the steps of a turn and is kept on the conversation');
  assert.deepEqual(t.events.at(-1).usage, { input: 20, output: 4, cacheRead: 200, cacheWrite: 0 });
  assert.deepEqual(conv.usageBy, { 'p/m': conv.usage }, 'usage is also kept per model');
  {
    const ctrl = new AbortController(); const t3 = build([{ calls }, { text: 'never' }], { onRun: () => ctrl.abort() });
    await t3.agent.run({ messages: [] }, 'go', { system: 's', signal: ctrl.signal });
    assert.deepEqual(t3.ran, ['a.md']); const last = (id) => t3.events.filter((e) => e.id === id).at(-1);
    assert.equal(last('2').status, 'denied'); assert.equal(last('2').detail, 'Stopped'); assert.equal(last('3').status, 'denied', 'Stop ends the queued steps: no live Skip button is left');
  }
  // a single call is not announced as queued (nothing to skip ahead of), a skip from an earlier turn does not leak into the next
  const t2 = build([{ calls: [calls[0]] }, { text: 'k' }, { calls: [calls[0]] }, { text: 'k' }]);
  t2.agent.skip('1'); await t2.agent.run({ messages: [] }, 'one', { system: 's' }); assert.deepEqual(t2.ran, ['a.md'], 'skip state is cleared when a new turn begins');
  assert.equal(t2.events.filter((e) => e.status === 'queued').length, 0);
  console.log('  ✓ agent: steps can be skipped one by one, notes stored beside the message, usage totalled per turn and per chat');
}

/* ---------- turn undo ---------- */
{
  const root = path.join(tmp, 'ws'); await fs.mkdir(path.join(root, 'sub'), { recursive: true });
  const abs = (p) => path.join(root, p);
  const read = async (p) => fs.readFile(abs(p), 'utf8').catch(() => null);
  const w = (p, t) => fs.writeFile(abs(p), t);
  const log = createTurnLog({ dir: () => path.join(root, '.folio', 'chat'), read });
  const io = { put: async (p, t) => w(p, t), drop: async (p) => fs.rm(abs(p)) };
  await w('a.md', 'A0'); await w('b.md', 'B0'); await w('c.md', 'C0'); await w('same.md', 'S');
  const id = 'conv-12345678';

  const turn = log.begin(id, 2);
  await turn.capture(['a.md', 'new.md']); await w('a.md', 'A1'); await w('new.md', 'N1');
  await turn.capture(['b.md', 'a.md', 'same.md']); await fs.rm(abs('b.md')); await w('same.md', 'X'); await w('same.md', 'S'); // a second capture of a.md keeps the first text
  assert.deepEqual((await turn.commit()).sort(), ['a.md', 'b.md', 'new.md'], 'a note changed and changed back is not part of the turn');
  assert.deepEqual(await log.counts(id), { 2: 3 });
  assert.ok((await fs.readFile(path.join(root, '.folio/chat/undo', id + '.json'), 'utf8')).includes('A0'));

  // the person edits c.md only after the turn; and a.md too: that one must be left alone
  await w('a.md', 'A1 plus my own words');
  const r = await log.undo(id, [2], io);
  assert.deepEqual(r.conflicts, ['a.md'], 'a note edited after the turn is not overwritten'); assert.equal(await read('a.md'), 'A1 plus my own words');
  assert.deepEqual(r.removed, ['new.md']); assert.equal(await read('new.md'), null, 'a note the turn created is removed');
  assert.deepEqual(r.restored, ['b.md']); assert.equal(await read('b.md'), 'B0', 'a note the turn deleted comes back');
  assert.deepEqual(await log.counts(id), { 2: 1 }, 'the turn stays listed for the note that is left');
  await w('a.md', 'A1'); // back to what the turn left: now it can be undone
  assert.deepEqual((await log.undo(id, [2], io)).restored, ['a.md']); assert.equal(await read('a.md'), 'A0'); assert.deepEqual(await log.counts(id), {});

  // two turns, newest first; later turns are found from an index; a failing write is reported and kept
  const t1 = log.begin(id, 0); await t1.capture(['c.md']); await w('c.md', 'C1'); await t1.commit();
  const t2 = log.begin(id, 2); await t2.capture(['c.md']); await w('c.md', 'C2'); await t2.commit();
  assert.deepEqual(await log.since(id, 1), [2]); assert.deepEqual(await log.since(id, 0), [2, 0]);
  const bad = await log.undo(id, [2, 0], { put: async (p, t) => { if (t === 'C0') throw new Error('locked'); await w(p, t); }, drop: io.drop });
  assert.deepEqual(bad.failed, [{ path: 'c.md', error: 'locked' }]); assert.equal(await read('c.md'), 'C1', 'turn 2 went back, turn 1 could not and stays listed'); assert.deepEqual(await log.counts(id), { 0: 1 });
  assert.deepEqual((await log.undo(id, [0], io)).restored, ['c.md']); assert.equal(await read('c.md'), 'C0');

  // per-change review: reject one change, accept another; a stale or edited note is never settled; a note left with a pending change stays listed
  {
    await w('r.md', 'one\ntwo\nthree\nfour\nfive\n'); await w('made.md', 'x');
    const tr = log.begin(id, 20); await tr.capture(['r.md', 'made.md']); await w('r.md', 'ONE\ntwo\nthree\nFOUR\nfive\n'); await w('made.md', 'y'); await tr.commit();
    const rv = await log.review(id, 20); assert.deepEqual(rv.files.map((f) => f.path), ['r.md', 'made.md'], 'both notes existed before the turn');
    assert.equal((await log.review(id, 99)).files.length, 0);
    const puts = []; const rio = { put: async (p, t) => { puts.push(p); await w(p, t); } };
    const f0 = rv.files[0], hunks = splitHunks(f0.before, f0.after).items.filter((i) => i.type === 'hunk');
    assert.equal(hunks.length, 2);
    assert.deepEqual(await log.settle(id, 20, 'r.md', 0, 'accept', { expect: { old: hunks[1].old, new: hunks[1].new } }, rio), { stale: true }, 'a button for another change is refused');
    const a = await log.settle(id, 20, 'r.md', 0, 'accept', { expect: { old: hunks[0].old, new: hunks[0].new } }, rio);
    assert.equal(a.done, false); assert.deepEqual(puts, [], 'accepting writes nothing'); assert.equal(await read('r.md'), 'ONE\ntwo\nthree\nFOUR\nfive\n');
    assert.equal((await log.review(id, 20)).files[0].before, 'ONE\ntwo\nthree\nfour\nfive\n', 'the accepted change is now part of the baseline');
    const rj = await log.settle(id, 20, 'r.md', 0, 'reject', { expect: { old: 'four\n', new: 'FOUR\n' } }, rio);
    assert.equal(rj.done, true); assert.deepEqual(puts, ['r.md']); assert.equal(await read('r.md'), 'ONE\ntwo\nthree\nfour\nfive\n', 'rejecting wrote the old line back and kept the accepted one');
    assert.deepEqual(await log.counts(id), { 20: 2 }, 'a note with accepted changes stays in the step, so Retry stays blocked and Undo this step still goes back'); assert.deepEqual(await log.since(id, 20), [20]);
    assert.deepEqual((await log.review(id, 20)).files.map((f) => f.path), ['made.md'], 'nothing is left to review in r.md');
    await w('big.md', 'b'); const tb = log.begin(id, 21); await tb.capture(['big.md']); await w('big.md', 'z'.repeat(1_000_001)); await tb.commit();
    assert.deepEqual((await log.review(id, 21)).left, ['big.md'], 'a note the step grew past the size limit is not reviewable'); assert.deepEqual(await log.settle(id, 21, 'big.md', 0, 'reject', { expect: { old: 'b', new: 'z' } }, rio), { stale: true }); await log.forget(id, 21);
    await w('made.md', 'edited by hand'); assert.deepEqual((await log.review(id, 20)).files, [], 'a note edited since is not reviewable'); assert.deepEqual((await log.review(id, 20)).left, ['made.md']);
    assert.deepEqual(await log.settle(id, 20, 'made.md', 0, 'reject', { expect: { old: 'x', new: 'y' } }, rio), { stale: true }, 'never settles over text the turn did not leave');
    await w('made.md', 'y'); await log.settle(id, 20, 'made.md', 0, 'reject', { expect: { old: 'x', new: 'y' } }, { put: async () => { throw new Error('locked'); } }).then(() => assert.fail('a failed write must throw'), (e) => assert.match(e.message, /locked/));
    assert.deepEqual(await log.counts(id), { 20: 2 }, 'a write that failed changed nothing'); assert.equal((await log.review(id, 20)).files[0].path, 'made.md', 'the journal was put back: the change can still be settled');
    assert.equal((await log.settle(id, 20, 'made.md', 0, 'reject', { expect: { old: 'x', new: 'y' } }, { put: async (p, t, was) => { assert.equal(was, 'y', 'the write carries the text the review was computed from'); await w(p, t); }, check() { throw new Error('moved'); } }).catch((e) => e.message)), 'moved', 'a workspace or conversation switch refuses before anything is written'); assert.equal(await read('made.md'), 'y');
    { const sv = path.join(root, '.folio/chat/undo'); await fs.chmod(sv, 0o500).catch(() => {}); const ro = process.platform !== 'win32' && process.getuid?.() !== 0;
      if (ro) { let called = false; await assert.rejects(log.settle(id, 20, 'made.md', 0, 'reject', { expect: { old: 'x', new: 'y' } }, { put: async () => { called = true; } }), /EACCES|EPERM|permission/i); assert.equal(called, false, 'the note is not written when the record cannot be saved'); assert.equal(await read('made.md'), 'y'); }
      await fs.chmod(sv, 0o700).catch(() => {}); }
    assert.deepEqual(await log.settle(id, 20, 'made.md', 0, 'reject', { expect: { old: 'x', new: 'y' } }, { put: async () => { throw Object.assign(new Error('CHANGED_ON_DISK: x'), { code: 'CHANGED_ON_DISK' }); } }), { stale: true }, 'a note changed during the write is reported as changed, not overwritten'); assert.equal((await log.review(id, 20)).files[0].path, 'made.md', 'and the change can still be settled');
    { let seen; // a separate call whose check passes: the write carries the text the review was computed from
      const put = async (p, t, was) => { seen = was; await w(p, t); };
      const ok = await log.settle(id, 20, 'made.md', 0, 'reject', { expect: { old: 'x', new: 'y' } }, { put, check() {} }); assert.equal(seen, 'y'); assert.equal(ok.done, true); assert.equal(await read('made.md'), 'x');
      await w('made.md', 'y'); }
    { // the write fails after the note was replaced (a hook after it threw): counted as done; the record agrees with the note
      await w('c.md', 'a\nsame\nb\n'); const t7 = log.begin(id, 30); await t7.capture(['c.md']); await w('c.md', 'k1\nsame\nk2\n'); await t7.commit();
      const r7 = await log.review(id, 30); const h7 = splitHunks(r7.files[0].before, r7.files[0].after).items.filter((i) => i.type === 'hunk');
      const r = await log.settle(id, 30, 'c.md', 0, 'reject', { expect: { old: h7[0].old, new: h7[0].new } }, { put: async (p, t) => { await w(p, t); throw new Error('late hook failure'); } });
      assert.equal(r.done, false); assert.equal((await log.review(id, 30)).files.length, 1, 'the other change can still be settled');
      // a crash between saving the pending mark and writing: the note still holds the old text, the old baseline comes back
      const before = (await log.review(id, 30)).files[0]; const jf = path.join(root, '.folio/chat/undo', id + '.json'); const jj = JSON.parse(await fs.readFile(jf, 'utf8')); const e7 = jj.turns[30].find((e) => e.path === 'c.md');
      e7.pend = { to: 'f'.repeat(64), base: e7.base ?? null }; e7.base = 'garbage'; await fs.writeFile(jf, JSON.stringify(jj));
      assert.equal((await log.review(id, 30)).files[0].before, before.before, 'a pending mark the note does not match is reconciled to the old baseline');
      await log.forget(id, 30); await w('c.md', 'C0'); }
    await log.forget(id, 20);
  }
  { // the conditional write behind Reject: notes.write (behind write_note) replaces the note only while it still holds the expected text
    const nroot = path.join(tmp, 'nw'); await fs.mkdir(nroot); await fs.writeFile(path.join(nroot, 'n.md'), 'old');
    const notes = createNotes(() => nroot);
    await assert.rejects(notes.write('n.md', 'new', { expect: 'something else' }), /CHANGED_ON_DISK/);
    assert.equal(await fs.readFile(path.join(nroot, 'n.md'), 'utf8'), 'old', 'a note that changed is left untouched');
    await notes.write('n.md', 'new', { expect: 'old' }); assert.equal(await fs.readFile(path.join(nroot, 'n.md'), 'utf8'), 'new');
    await notes.write('n.md', 'newer'); assert.equal(await fs.readFile(path.join(nroot, 'n.md'), 'utf8'), 'newer', 'without an expectation it writes as before');
  }
  { // a write that failed and a note that cannot be read back: the step keeps its pending mark (never guesses the write did not happen)
    let failRead = false; const read3 = async (p) => { if (failRead) throw new Error('EIO: cannot read'); return read(p); };
    const log3 = createTurnLog({ dir: () => path.join(root, '.folio', 'chat'), read: read3 });
    await w('r.md', 'a\nsame\nb\n'); const tr = log3.begin(id, 40); await tr.capture(['r.md']); await w('r.md', 'k1\nsame\nk2\n'); await tr.commit();
    const rv = await log3.review(id, 40); const hr = splitHunks(rv.files[0].before, rv.files[0].after).items.filter((i) => i.type === 'hunk');
    await assert.rejects(log3.settle(id, 40, 'r.md', 0, 'reject', { expect: { old: hr[0].old, new: hr[0].new } }, { put: async () => { failRead = true; throw new Error('disk gone'); } }), /could not be read back/);
    failRead = false; const jr = JSON.parse(await fs.readFile(path.join(root, '.folio/chat/undo', id + '.json'), 'utf8'));
    assert.ok(jr.turns[40].find((e) => e.path === 'r.md').pend, 'the pending mark is kept until the note can be checked');
    await log3.forget(id, 40); await w('r.md', 'R0');
  }
  // read errors are not "no data"; a linked undo folder is refused; a folder move is named, an untouched big note is not a change
  {
    const log2 = createTurnLog({ dir: () => path.join(root, '.folio', 'chat'), read, isDir: async (p) => (await fs.stat(abs(p)).catch(() => null))?.isDirectory() === true });
    await fs.mkdir(abs('moveme')); await w('moveme/in.md', 'in'); await w('bigkeep.md', 'z'.repeat(1_000_001));
    const t = log2.begin(id, 8); await t.capture(['moveme', 'bigkeep.md']); await fs.rename(abs('moveme'), abs('moved'));
    assert.deepEqual(await t.commit(), ['moveme'], 'a moved folder is part of the turn; a big note nobody touched is not');
    assert.deepEqual((await log2.undo(id, [8], io)).tooBig, ['moveme'], 'and undo says it cannot put a folder back'); await log2.forget(id, 8);
    await fs.rm(path.join(root, '.folio/chat/undo'), { recursive: true, force: true });
    await fs.mkdir(abs('elsewhere'));
    let linked = true; try { await fs.symlink(abs('elsewhere'), path.join(root, '.folio/chat/undo')); } catch (e) { if (e.code !== 'EPERM') throw e; linked = false; } // Windows without the link privilege: the link cases are skipped
    if (linked) {
      const t5 = log2.begin(id, 9); await t5.capture(['c.md']); await w('c.md', 'C-link');
      await assert.rejects(t5.commit(), /link/); assert.deepEqual(await fs.readdir(abs('elsewhere')), [], 'nothing was written through the link');
      await fs.rm(path.join(root, '.folio/chat/undo'));
      await fs.mkdir(path.join(root, '.folio/chat/undo')); await w('victim.txt', 'keep'); await fs.symlink(abs('victim.txt'), path.join(root, '.folio/chat/undo', id + '.json'));
      const t6 = log2.begin(id, 9); await t6.capture(['c.md']); await w('c.md', 'C-link2');
      await assert.rejects(t6.commit(), /link/); assert.equal(await read('victim.txt'), 'keep', 'a linked undo file is never written through');
      await fs.rm(path.join(root, '.folio/chat/undo'), { recursive: true });
    }
    await w('c.md', 'C0');
    await fs.mkdir(path.join(root, '.folio/chat/undo'), { recursive: true }); await fs.mkdir(path.join(root, '.folio/chat/undo', id + '.json'));
    await assert.rejects(log2.counts(id), /not a plain file/, 'a read that fails is an error, not an empty log that the next save would overwrite');
    await fs.rm(path.join(root, '.folio/chat/undo', id + '.json'), { recursive: true });
  }
  // the folder is pinned when a turn begins: a switch in between never moves its undo data
  {
    const other = path.join(tmp, 'ws2'); await fs.mkdir(other, { recursive: true }); let cur = path.join(root, '.folio', 'chat');
    const log3 = createTurnLog({ dir: () => cur, read }); const t = log3.begin(id, 12); await t.capture(['c.md']); await w('c.md', 'C-pin'); cur = other;
    assert.deepEqual(await t.commit(), ['c.md']); assert.ok(await fs.stat(path.join(root, '.folio/chat/undo', id + '.json')), 'written where the turn began'); assert.deepEqual(await fs.readdir(other), [], 'nothing in the folder opened since');
    cur = path.join(root, '.folio', 'chat'); await log3.forget(id, 12); await w('c.md', 'C0');
  }
  // a conversation cut back, a file too big to keep, remove
  const t3 = log.begin(id, 4); await t3.capture(['c.md']); await w('c.md', 'C3'); await t3.commit(); await log.forget(id, 4); assert.deepEqual(await log.counts(id), {});
  await w('big.md', 'z'.repeat(1_000_001)); const t4 = log.begin(id, 6); await t4.capture(['big.md']); await w('big.md', 'small'); await t4.commit();
  assert.deepEqual((await log.undo(id, [6], io)).tooBig, ['big.md'], 'a note too large to keep is reported, never half-restored'); assert.equal(await read('big.md'), 'small');
  await log.remove(id); assert.deepEqual(await log.counts(id), {});
  await assert.rejects(log.counts('../x'), /Bad conversation id/, 'a bad id never reaches the disk');
  console.log('  ✓ turn undo: restores, removes created notes, brings back deleted ones, leaves notes edited since, keeps what failed, bounded size');
}

/* ---------- stored conversation round trip: the new fields survive, undo files stay out of the list ---------- */
{
  const root = path.join(tmp, 'rt'); await fs.mkdir(root);
  const st = createChatStore(() => root); const c = st.create();
  c.messages.push({ role: 'user', text: 'Compare @Plan', context: '<note path="Plan.md">x</note>' }, { role: 'assistant', text: 'ok', toolCalls: [] });
  c.usage = { input: 12, output: 3, cacheRead: 400, cacheWrite: 50 };
  await st.save(c);
  const back = await st.load(c.id);
  assert.deepEqual(back.messages, c.messages); assert.deepEqual(back.usage, c.usage); assert.deepEqual(back.messages[0].context, c.messages[0].context);
  assert.equal(JSON.stringify(back), JSON.stringify({ ...c, grants: {} }), 'saving and loading changes nothing else');
  const log = createTurnLog({ dir: () => st.folder(), read: async () => 'x' }); const t = log.begin(c.id, 0); await t.capture(['a.md']);
  await fs.writeFile(path.join(root, 'a.md'), 'x'); // unchanged: nothing recorded, so no undo file
  assert.deepEqual(await t.commit(), []);
  await fs.mkdir(path.join(st.folder(), 'undo'), { recursive: true }); await fs.writeFile(path.join(st.folder(), 'undo', c.id + '.json'), '{"turns":{}}');
  assert.deepEqual((await st.list()).map((x) => [x.id, x.usage]), [[c.id, c.usage]], 'the undo folder is not a conversation');
  { // a linked undo folder: remove refuses before it deletes anything
    const real = path.join(tmp, 'rt-elsewhere'); await fs.mkdir(real); await fs.writeFile(path.join(real, c.id + '.json'), 'keep');
    await fs.rm(path.join(st.folder(), 'undo'), { recursive: true, force: true });
    let ok = true; try { await fs.symlink(real, path.join(st.folder(), 'undo')); } catch (e) { if (e.code !== 'EPERM') throw e; ok = false; }
    if (ok) { await assert.rejects(st.remove(c.id), /link/); assert.equal(await fs.readFile(path.join(real, c.id + '.json'), 'utf8'), 'keep'); assert.ok(await st.load(c.id), 'the conversation itself was not deleted either'); await fs.rm(path.join(st.folder(), 'undo')); }
    await fs.mkdir(path.join(st.folder(), 'undo'), { recursive: true }); await fs.writeFile(path.join(st.folder(), 'undo', c.id + '.json'), '{"turns":{}}');
  }
  await st.remove(c.id); assert.equal(await fs.stat(path.join(st.folder(), 'undo', c.id + '.json')).catch(() => null), null, 'deleting a chat deletes its undo record');
  console.log('  ✓ conversations: attached notes and usage round-trip; deleting a chat removes its undo record');
}

await fs.rm(tmp, { recursive: true, force: true });
console.log('chat mode: project context, meter, undo: all passed');
