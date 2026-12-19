// Folio — a conversation bound to a project (#504 phase 5) in the real window: the + menu lists the project folders, the
// chosen project becomes a chip, and its instructions reach the model; removing the chip drops them. Fake provider.
import http from 'node:http';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { workspace, runApp, errors, log, step } from './harness.mjs';

console.log('\nproject in a conversation (in the app)');
const seen = []; const lasts = [];
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
    const msgs = JSON.parse(body).messages; seen.push(String(msgs[0]?.content || '')); lasts.push(String(msgs[msgs.length - 1].content));
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const e of [{ choices: [{ delta: { content: 'Ok.' }, finish_reason: 'stop' }] }, { choices: [], usage: { prompt_tokens: 50, completion_tokens: 2 } }]) res.write(`data: ${JSON.stringify(e)}\n\n`);
    res.end();
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const w = workspace('chat-project', 47860);
fs.mkdirSync(`${w.ws}/Alpha`); fs.writeFileSync(`${w.ws}/Alpha/Plan.md`, '# Plan\n'); fs.mkdirSync(`${w.ws}/Plain`); fs.writeFileSync(`${w.ws}/Plain/P.md`, '# P\n');
const send = (t) => step(`const i=document.querySelector('#chat-input');i.value=${JSON.stringify(t)};document.querySelector('#chat-form').requestSubmit()`, 2500);
const chips = "[...document.querySelectorAll('.chat-chip')].map((c)=>c.dataset.kind)";
const r = await runApp(w, [
  { size: [1300, 860], wait: 1200 },
  { js: `folio.chat.config({provider:'openai',model:'fake',openaiBase:'http://127.0.0.1:${port}/v1'}).then(()=>1)`, wait: 300 },
  { js: "folio.projectCreate('Alpha', { name: 'Alpha plan', instructions: 'Always answer in Latin.' }).then(()=>1)", wait: 300 },
  step("document.querySelector('[data-set-mode=chat]').click()", 1200),
  step("document.querySelector('#chat-plus').click()", 600),
  log("[...document.querySelectorAll('[data-plus=project]')].map((b)=>b.dataset.path)"),
  step("document.querySelector('[data-plus=project]').click()", 300),
  log(chips),
  step("const dt=new DataTransfer();dt.setData('application/x-folio-note','Alpha/Plan.md');document.querySelector('#chat-form').dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}))", 300),
  log(chips),
  send('hello'),
  step("document.querySelector('.chat-chip[data-kind=project] .chat-chip-x').click()", 200),
  log(chips),
  send('again'),
  step("document.querySelector('#chat-mic').click()", 1200),
  log("({pressed: document.querySelector('#chat-mic').getAttribute('aria-pressed'), toast: /Parakeet/.test(document.body.textContent)})"),
  errors,
], {}, 120000);
server.close(); fs.rmSync(w.tmp, { recursive: true, force: true });
const j = r.js;
assert.deepEqual(j[0], ['Alpha'], 'only project folders are offered');
assert.deepEqual(j[1], ['project'], 'the chosen project is a chip');
assert.deepEqual(j[2], ['note', 'project'], 'a page dragged onto the composer becomes a note chip');
assert.match(lasts[0], /<note path="Alpha\/Plan\.md"/, 'and is attached to the message');
assert.match(seen[0], /project "Alpha plan"[^]*Always answer in Latin\./, 'the project instructions reach the model');
assert.deepEqual(j[3], [], 'the chip is removed with its ×');
assert.ok(!/Always answer in Latin/.test(seen[1]), 'without the chip the next message has no project instructions');
assert.equal(j[4].pressed, 'false', 'dictation does not turn on where the speech model cannot run'); assert.ok(j[4].toast, 'and the person is told why');
console.log('  ✓ project menu, chip, instructions in the prompt, removal');
console.log('project in a conversation (in the app): all passed');
