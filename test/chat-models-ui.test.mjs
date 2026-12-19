// Folio — model, provider, effort and mode chosen in the chat (#431, #435): the pure rules (manual mode asks for every change, effort only
// where it is sent) and the real window with a fake provider: the selectors, what the request carries, and the two approval flows.
import http from 'node:http';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { classify } from '../src/main/chat/policy.js';
import { createProvider, supportsEffort, EFFORTS } from '../src/main/chat/providers.js';
import { workspace, runApp, errors, log, step } from './harness.mjs';

let n = 0; const ok = (m) => { n++; console.log('ok', m); };

// 1 rules
{
  const ctx = (mode) => ({ allowWrite: true, exists: async () => false, moves: 0, allowOverwrites: false, mode });
  const edit = { name: 'append_to_note', write: true }, read = { name: 'read_note' }, del = { name: 'delete_path', write: true };
  assert.equal((await classify(edit, {}, ctx('auto'))).decision, 'auto'); assert.equal((await classify(edit, {}, ctx(undefined))).decision, 'auto');
  const m = await classify(edit, {}, ctx('manual')); assert.equal(m.decision, 'ask'); assert.equal(m.remember, false, 'manual mode never remembers: every change is asked');
  const rep = { name: 'replace_section', write: true }; assert.equal((await classify(rep, {}, ctx('auto'))).remember, true); assert.equal((await classify(rep, {}, ctx('manual'))).remember, false, 'a manual approval never becomes a grant for the chat');
  assert.equal((await classify(read, {}, ctx('manual'))).decision, 'auto', 'reading needs no approval');
  assert.equal((await classify(del, {}, ctx('auto'))).decision, 'ask', 'a delete asks in automatic mode too');
  assert.equal((await classify(edit, {}, { ...ctx('manual'), allowWrite: false })).decision, 'deny', 'read-only for AI still wins');
  ok('automatic mode asks only for risky steps, manual mode for every change, read-only still denies');
}
{
  assert.deepEqual(EFFORTS, ['low', 'medium', 'high']);
  assert.ok(supportsEffort('openai', 'gpt-5-mini') && supportsEffort('openai-plan', 'o4-mini') && !supportsEffort('openai', 'gpt-4.1') && !supportsEffort('anthropic', 'gpt-5') && !supportsEffort('openrouter', 'gpt-5'));
  const bodies = [];
  const fake = async (url, init) => { bodies.push({ url, body: JSON.parse(init.body) }); return new Response('data: {"choices":[{"delta":{"content":"x"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', { status: 200 }); };
  const ask = (o) => createProvider({ fetchImpl: fake, key: 'k', ...o }).stream({ system: 's', messages: [{ role: 'user', text: 'hi' }], tools: [] });
  await ask({ provider: 'openai', model: 'gpt-5', effort: 'high' }); await ask({ provider: 'openai', model: 'gpt-4.1', effort: 'high' }); await ask({ provider: 'openai', model: 'gpt-5' });
  await ask({ provider: 'openai', model: 'gpt-5', effort: 'high', baseUrl: 'http://127.0.0.1:1/v1' });
  assert.equal(bodies[0].body.reasoning_effort, 'high'); assert.ok(!('reasoning_effort' in bodies[1].body), 'a model without it gets none'); assert.ok(!('reasoning_effort' in bodies[2].body), 'default effort sends nothing'); assert.ok(!('reasoning_effort' in bodies[3].body), 'a compatible server on another address gets none');
  const rb = []; const rfake = async (url, init) => { rb.push(JSON.parse(init.body)); return new Response('data: {"type":"response.output_text.delta","delta":"x"}\n\ndata: {"type":"response.completed","response":{"usage":{"input_tokens":1,"output_tokens":1}}}\n\n', { status: 200 }); };
  const rask = (o) => createProvider({ provider: 'openai-plan', fetchImpl: rfake, key: 'k', model: 'gpt-5', ...o }).stream({ system: 's', messages: [{ role: 'user', text: 'hi' }], tools: [] });
  await rask({ effort: 'high' }); await rask({}); await rask({ effort: 'high', model: 'gpt-4.1' });
  assert.deepEqual(rb[0].reasoning, { effort: 'high' }); assert.ok(!('reasoning' in rb[1]) && !('reasoning' in rb[2]), 'the plan sends reasoning only when chosen and supported');
  ok('effort reaches only the OpenAI models that take it');
}

// 2 the window
const seen = [];
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
    const b = JSON.parse(body), msgs = b.messages, last = msgs[msgs.length - 1];
    seen.push({ model: b.model, effort: b.reasoning_effort });
    const send = (events) => { res.writeHead(200, { 'content-type': 'text/event-stream', 'x-ratelimit-limit-tokens': '1000', 'x-ratelimit-remaining-tokens': '10', 'x-ratelimit-reset-tokens': '5m' }); for (const e of [...events, { choices: [], usage: { prompt_tokens: 10, completion_tokens: 2 } }]) res.write(`data: ${JSON.stringify(e)}\n\n`); res.end(); };
    if (last.role === 'tool') return send([{ choices: [{ delta: { content: 'Done.' }, finish_reason: 'stop' }] }]);
    if (/make/.test(last.content)) return send([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'create_note', arguments: JSON.stringify({ path: 'Idea.md', content: '# Idea\n' }) } }] }, finish_reason: 'tool_calls' }] }]);
    send([{ choices: [{ delta: { content: 'Hello' }, finish_reason: 'stop' }] }]);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const w = workspace('chat-models', 47719);
const send = (t, wait = 2500) => step(`const i=document.querySelector('#chat-input');i.value=${JSON.stringify(t)};document.querySelector('#chat-form').requestSubmit()`, wait);
const pick = (k, v) => step(`if(document.querySelector('#chat-pick-menu').hidden)document.querySelector('#chat-pick').click();document.querySelector('#chat-pick-menu [data-sel=${k}][data-value="${v}"]').click()`, 200);
const sels = "(()=>{const m=document.querySelector('#chat-pick-menu');const was=m.hidden;if(was)document.querySelector('#chat-pick').click();const g=(k)=>[...m.querySelectorAll('[data-sel='+k+']')];const out=['provider','model','effort','mode'].filter((k)=>g(k).length).map((k)=>[k,g(k).map((b)=>b.dataset.value),(g(k).find((b)=>b.getAttribute('aria-checked')==='true')||{dataset:{value:''}}).dataset.value]);if(was)document.querySelector('#chat-pick').click();return out})()";
const r = await runApp(w, [
  { size: [1300, 860], wait: 1200 },
  { js: `folio.chat.config({provider:'openai',model:'gpt-5',openaiBase:'http://127.0.0.1:${port}/v1'}).then(()=>1)`, wait: 300 },
  step("document.querySelector('[data-set-mode=chat]').click()", 1200),
  log(`${sels}`),
  pick('mode', 'manual'),
  send('hello'),
  log("({ai:[...document.querySelectorAll('.chat-ai')].pop()?.textContent.trim(),model:document.querySelector('#chat-model').textContent})"),
  send('make Idea.md', 1500),
  log("({card:!!document.querySelector('.chat-approve'),title:document.querySelector('.chat-approve-title')?.textContent,remember:[...document.querySelectorAll('.chat-approve [data-answer]')].map((b)=>b.dataset.answer)})"),
  log("folio.read('Idea.md').then(()=>'there',()=>'gone')"),
  step("document.querySelector('.chat-approve [data-answer=once]').click()", 2500),
  log("folio.read('Idea.md').then(()=>'there',()=>'gone')"),
  log(`(()=>{const o=${sels};return {mode:o.find((x)=>x[0]==='mode')[2],effort:o.some((x)=>x[0]==='effort')}})()`),
  step("document.querySelector('#chat-new').click()", 800),
  log(`${sels}`),
  step("document.querySelector('#chat-plus').click()", 200),
  log("document.querySelector('#chat-plus-web').textContent"),
  step("document.querySelector('#chat-plus-web').click()", 600),
  log("folio.chat.state().then((s) => s.config.web)"),
  step("document.querySelector('#chat-plus').click()", 200),
  log("document.querySelector('#chat-plus-web').getAttribute('aria-checked') + ' ' + document.querySelector('#chat-plus-web').textContent"),
  errors,
  log("({there:!!document.querySelector('#chat-limit'),hidden:document.querySelector('#chat-limit')?.hidden})"),
], {}, 150000);
server.close(); fs.rmSync(w.tmp, { recursive: true, force: true });
const j = r.js;
assert.deepEqual(j[0].map((x) => x[0]), ['provider', 'model', 'mode'], 'no effort on a custom OpenAI address, which would ignore it'); assert.deepEqual(j[0][0][1], ['openai'], 'only providers that are set up'); assert.ok(j[0][1][1].includes('gpt-5')); assert.equal(j[0][2][2], 'auto', 'automatic is the default');
assert.equal(j[1].ai, 'Hello'); assert.match(j[1].model, /gpt-5/);
assert.deepEqual(seen[0], { model: 'gpt-5', effort: undefined }, 'the chosen model is used; a server on a custom address is not sent an effort it may not know');
assert.equal(j[2].card, true, 'manual mode asks before creating a note'); assert.deepEqual(j[2].remember, ['once', 'deny'], 'a manual approval cannot be remembered for the chat'); assert.equal(j[3], 'gone'); assert.equal(j[4], 'there', 'approving runs it');
assert.deepEqual(j[5], { mode: 'manual', effort: false }, 'the choice stays with the conversation');
assert.deepEqual(j[6].map((x) => x[0]), ['provider', 'model', 'mode']); assert.equal(j[6][2][2], 'auto', 'a new chat starts from the defaults');
assert.match(j[7], /Internet: off/, 'the internet is off until the person turns it on'); assert.equal(j[8], true, 'the menu item turns it on'); assert.match(j[9], /^true Internet: on/); assert.deepEqual(j[10], [], 'no errors in the window');
assert.deepEqual(j[11], { there: true, hidden: true }, 'a server on a custom address reports no limits: nothing is shown');
ok('selectors in the chat: only usable providers, effort where it applies, manual mode asks, the choice stays per conversation, the internet switch');
console.log(`\n${n} chat models checks passed`);
