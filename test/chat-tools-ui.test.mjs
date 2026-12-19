// Folio — Settings → AI → Tools (#504 phase 7) in the real window: every tool is listed, switching one off keeps it out of what the
// model is offered, and a request for it anyway is refused. Fake OpenAI-compatible provider.
import http from 'node:http';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { workspace, runApp, errors, log, step } from './harness.mjs';

console.log('\nchat tools on and off (in the app)');
const offered = [];
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
    const j = JSON.parse(body); const last = j.messages[j.messages.length - 1];
    const send = (events) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const e of [...events, { choices: [], usage: { prompt_tokens: 50, completion_tokens: 2 } }]) res.write(`data: ${JSON.stringify(e)}\n\n`); res.end(); };
    if (last.role === 'tool') return send([{ choices: [{ delta: { content: 'Done.' }, finish_reason: 'stop' }] }]);
    offered.push((j.tools || []).map((t) => t.function?.name || t.name));
    send([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'create_note', arguments: JSON.stringify({ path: 'Idea.md', content: '# Idea\n' }) } }] }, finish_reason: 'tool_calls' }] }]);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const w = workspace('chat-tools', 47863);
const send = (t) => step(`const i=document.querySelector('#chat-input');i.value=${JSON.stringify(t)};document.querySelector('#chat-form').requestSubmit()`, 3500);
const r = await runApp(w, [
  { size: [1300, 860], wait: 1200 },
  { js: `folio.chat.config({provider:'openai',model:'fake',openaiBase:'http://127.0.0.1:${port}/v1'}).then(()=>1)`, wait: 300 },
  step("window.__folioRun('settings')", 1800),
  log("({rows:document.querySelectorAll('#set-chat .chat-tool').length,sum:document.querySelector('#cs-tools-sum')?.textContent})"),
  step("const b=document.querySelector('#set-chat [data-tool=create_note]');b.click()", 600),
  log("folio.chat.state().then((s)=>s.config.toolsOff)"),
  log("document.querySelector('#cs-tools-sum').textContent"),
  step("document.querySelector('#sheet-settings')?.close?.();document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))", 400),
  step("document.querySelector('[data-set-mode=chat]').click()", 1200),
  send('make a note'),
  log("[...document.querySelectorAll('.chat-step')].map((s)=>s.dataset.status)"),
  log("folio.read('Idea.md').then(()=>true,()=>false)"),
  errors,
], {}, 120000);
server.close(); fs.rmSync(w.tmp, { recursive: true, force: true });
const j = r.js;
assert.ok(j[0].rows > 20, 'every tool is listed'); assert.match(j[0].sum, /Tools on: \d+ of \d+/);
assert.deepEqual(j[1], ['create_note'], 'switching a tool off is saved');
assert.notEqual(j[2], j[0].sum, 'and the count follows');
assert.ok(offered[0].length > 10 && !offered[0].includes('create_note'), 'the model is not offered the tool that is off');
assert.deepEqual(j[3], ['error'], 'a request for it anyway is refused');
assert.equal(j[4], false, 'and nothing was created');
console.log('  ✓ tools listed, one switched off, not offered, refused');
console.log('chat tools on and off (in the app): all passed');
