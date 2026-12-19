// Folio — tools for one conversation (#504 phase 7) in the real window: switching a tool off in the + menu keeps it out of what the model is
// offered in that conversation only, is saved with it, and does not touch Settings. Fake OpenAI-compatible provider.
import http from 'node:http';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { workspace, runApp, errors, log, step } from './harness.mjs';

console.log('\nchat tools for one conversation (in the app)');
const offered = [];
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
    const j = JSON.parse(body); const last = j.messages[j.messages.length - 1];
    offered.push((j.tools || []).map((t) => t.function?.name || t.name));
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const e of [{ choices: [{ delta: { content: last.role === 'tool' ? 'Done.' : 'Hello.' }, finish_reason: 'stop' }] }, { choices: [], usage: { prompt_tokens: 50, completion_tokens: 2 } }]) res.write(`data: ${JSON.stringify(e)}\n\n`);
    res.end();
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const w = workspace('chat-ctools', 47866);
const send = (t) => step(`const i=document.querySelector('#chat-input');i.value=${JSON.stringify(t)};document.querySelector('#chat-form').requestSubmit()`, 3000);
const r = await runApp(w, [
  { size: [1300, 860], wait: 1200 },
  { js: `folio.chat.config({provider:'openai',model:'fake',openaiBase:'http://127.0.0.1:${port}/v1'}).then(()=>1)`, wait: 300 },
  step("document.querySelector('[data-set-mode=chat]').click()", 1200),
  step("document.querySelector('#chat-plus').click()", 400),
  log("document.querySelector('#chat-plus-tools-sum').textContent"),
  step("document.querySelector('#chat-plus-tools').open=true", 200),
  step("document.querySelector('[data-ctool=create_note]').click()", 300),
  log("document.querySelector('#chat-plus-tools-sum').textContent"),
  send('hi'),
  log("folio.chat.current().then((c)=>c&&c.toolsOff)"),
  step("document.querySelector('#chat-new').click()", 800),
  step("document.querySelector('#chat-plus').click()", 300),
  log("document.querySelector('#chat-plus-tools-sum').textContent"),
  log("folio.chat.state().then((s)=>(s.config.toolsOff||[]))"),
  errors,
], {}, 120000);
server.close(); fs.rmSync(w.tmp, { recursive: true, force: true });
const j = r.js;
assert.match(j[0], /all on|tutti/i); assert.match(j[1], /1/);
assert.ok(offered[0].length > 10 && !offered[0].includes('create_note'), 'the model is not offered the tool that is off for this chat');
assert.deepEqual(j[2], ['create_note'], 'saved with the conversation');
assert.match(j[3], /all on|tutti/i, 'a new conversation starts with every tool on');
assert.deepEqual(j[4], [], 'Settings is untouched');
console.log('  ✓ one tool off for this chat, not offered, Settings untouched');
console.log('chat tools for one conversation (in the app): all passed');
