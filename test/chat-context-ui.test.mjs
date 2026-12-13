// Folio — context for a conversation (#427) in the real window: chips for the open note and a picked note (removable), instructions
// for one conversation, what reaches the model, and the size of the context in the chat. Fake provider; no real model.
import http from 'node:http';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { workspace, runApp, open, errors, log, step } from './harness.mjs';

console.log('\ncontext for a conversation (in the app)');
const seen = [];
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
    const msgs = JSON.parse(body).messages;
    seen.push({ system: String(msgs[0]?.content || ''), last: String(msgs[msgs.length - 1].content) });
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const e of [{ choices: [{ delta: { content: 'Noted.' }, finish_reason: 'stop' }] }, { choices: [], usage: { prompt_tokens: 100, completion_tokens: 5 } }]) res.write(`data: ${JSON.stringify(e)}\n\n`);
    res.end();
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const w = workspace('chat-context', 47717);
fs.writeFileSync(`${w.ws}/Plan.md`, '# Plan\n\nAlpha text.\n');
fs.writeFileSync(`${w.ws}/Other.md`, '# Other\n\nBeta text.\n');
const send = (t) => step(`const i=document.querySelector('#chat-input');i.value=${JSON.stringify(t)};document.querySelector('#chat-form').requestSubmit()`, 2500);
const chips = "[...document.querySelectorAll('.chat-chip')].map((c)=>c.dataset.kind)";
const r = await runApp(w, [
  { size: [1300, 860], wait: 1200 },
  { js: `folio.chat.config({provider:'openai',model:'fake',openaiBase:'http://127.0.0.1:${port}/v1'}).then(()=>1)`, wait: 300 },
  open('Plan.md'),
  step("document.querySelector('[data-set-mode=chat]').click()", 1200),
  step("document.querySelector('#chat-plus').click()", 200),
  step("document.querySelector('[data-plus=open]').click()", 200),
  step("document.querySelector('#chat-plus').click()", 200),
  step("document.querySelector('[data-plus=note]').click()", 900),
  step("[...document.querySelectorAll('#chat-mention [role=option]')].find((o)=>o.textContent==='Other.md').click()", 300),
  step("document.querySelector('#chat-plus').click()", 200),
  step("document.querySelector('[data-plus=instr]').click()", 700),
  step("const i=document.querySelector('#prompt-input');i.value='Answer in one word.';document.querySelector('.prompt-form').requestSubmit()", 500),
  log(`({chips:${chips},input:document.querySelector('#chat-input').value})`),
  step("document.querySelector('.chat-chip[data-kind=open] .chat-chip-x').click()", 200),
  log(`${chips}`),
  send('hello'),
  log(`({chips:${chips},ctx:[...document.querySelectorAll('.chat-sys')].map((e)=>e.textContent).pop()})`),
  step("document.querySelector('#chat-plus').click()", 200),
  step("document.querySelector('[data-plus=open]').click()", 200),
  send('and now'),
  errors,
], {}, 120000);
server.close(); fs.rmSync(w.tmp, { recursive: true, force: true });
const j = r.js;
assert.deepEqual(j[0], { chips: ['open', 'note', 'instr'], input: '' }, 'chips for the open note, a picked note and the instructions; the @ typed to pick is gone');
assert.deepEqual(j[1], ['note', 'instr'], 'a chip is removed with its ×');
assert.match(seen[0].last, /<note path="Other\.md"/); assert.ok(!/<note path="Plan\.md"/.test(seen[0].last), 'only the chips left are attached');
assert.match(seen[0].system, /For this conversation only:\nAnswer in one word\./, 'the instructions of the conversation reach the model');
assert.deepEqual(j[2].chips, ['instr'], 'sent chips are used up; the instructions stay'); assert.match(j[2].ctx, /Other\.md · about \d+ tokens of context/, 'the chat says what was added and how big it is');
assert.match(seen[1].last, /<note path="Plan\.md"/, 'the open note attached with its chip'); assert.match(seen[1].system, /Answer in one word\./, 'instructions persist for the next message');
assert.deepEqual(j[3], []);
server.close();
console.log('  ✓ chips (open note, picked note, instructions), removal, what reaches the model, context size');
console.log('chat context (in the app): all passed');
