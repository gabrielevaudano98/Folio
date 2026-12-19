// Folio — Branch from here (#504 phase 8) in the real window: after two questions, branching from the first answer opens a new
// conversation with only the first turn; the original keeps both. Fake OpenAI-compatible provider.
import http from 'node:http';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { workspace, runApp, errors, log, step } from './harness.mjs';

console.log('\nbranch a conversation (in the app)');
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
    const msgs = JSON.parse(body).messages; const last = String(msgs[msgs.length - 1].content);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const e of [{ choices: [{ delta: { content: `Answer to ${last}.` }, finish_reason: 'stop' }] }, { choices: [], usage: { prompt_tokens: 50, completion_tokens: 2 } }]) res.write(`data: ${JSON.stringify(e)}\n\n`);
    res.end();
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const w = workspace('chat-branch', 47864);
const send = (t) => step(`const i=document.querySelector('#chat-input');i.value=${JSON.stringify(t)};document.querySelector('#chat-form').requestSubmit()`, 2500);
const shape = "folio.chat.current().then((c)=>({id:c.id,roles:c.messages.map((m)=>m.role),texts:c.messages.filter((m)=>m.role==='user').map((m)=>m.text)}))";
const r = await runApp(w, [
  { size: [1300, 860], wait: 1200 },
  { js: `folio.chat.config({provider:'openai',model:'fake',openaiBase:'http://127.0.0.1:${port}/v1'}).then(()=>1)`, wait: 300 },
  step("document.querySelector('[data-set-mode=chat]').click()", 1200),
  send('first'),
  send('second'),
  log(shape),
  step("document.querySelectorAll('[data-ai-act=branch]')[0].click()", 1500),
  log(shape),
  log("document.querySelectorAll('.chat-user').length"),
  log("folio.chat.list({}).then((s)=>s.items.length)"),
  errors,
], {}, 120000);
server.close(); fs.rmSync(w.tmp, { recursive: true, force: true });
const j = r.js;
assert.deepEqual(j[0].texts, ['first', 'second'], 'the original has both questions');
assert.deepEqual(j[1].texts, ['first'], 'the branch has only the first turn'); assert.notEqual(j[1].id, j[0].id, 'and is a new conversation');
assert.deepEqual(j[1].roles, j[0].roles.slice(0, j[1].roles.length), 'with the same messages');
assert.equal(j[2], 1, 'the window shows the branch');
assert.equal(j[3], 2, 'both conversations are kept');
console.log('  ✓ branch from the first answer: new conversation with that turn, original unchanged');
console.log('branch a conversation (in the app): all passed');
