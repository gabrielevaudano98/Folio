// Folio — the artifact panel of the chat (#504, phase 4): a card opens its note beside the conversation, saved versions
// can be read, "Open in Folio" hands the note to the editor, and the panel closes when the chat is docked.
import http from 'node:http';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { workspace, runApp, errors, log, step } from './harness.mjs';

console.log('\nchat artifact panel (in the app)');
let n = 0; const ok = (m) => { n++; console.log('ok', m); };
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
    const msgs = JSON.parse(body).messages; const last = msgs[msgs.length - 1];
    const send = (events) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const e of [...events, { choices: [], usage: { prompt_tokens: 10, completion_tokens: 2 } }]) res.write(`data: ${JSON.stringify(e)}\n\n`); res.end(); };
    if (last.role === 'tool') return send([{ choices: [{ delta: { content: 'Done.' }, finish_reason: 'stop' }] }]);
    send([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'create_note', arguments: JSON.stringify({ path: 'Idea.md', content: '# Idea\n\nA **bold** thought.\n' }) } }] }, finish_reason: 'tool_calls' }] }]);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const w = workspace('chat-panel', 47733);
const panel = "({hidden:document.querySelector('.chat-panel').hidden,flag:document.querySelector('#chat').dataset.panel||'',name:document.querySelector('#chat-panel-name').textContent,bold:!!document.querySelector('#chat-panel-body strong'),text:document.querySelector('#chat-panel-body').textContent.trim().slice(0,40),versions:document.querySelector('#chat-panel-ver').options.length,layout:document.querySelector('#app').dataset.chatLayout})";
const r = await runApp(w, [
  { size: [1300, 860], wait: 1200 },
  { js: `folio.chat.config({provider:'openai',model:'fake',openaiBase:'http://127.0.0.1:${port}/v1'}).then(()=>1)`, wait: 300 },
  step("document.querySelector('[data-set-mode=chat]').click()", 1200),
  step("const i=document.querySelector('#chat-input');i.value='make a note';document.querySelector('#chat-form').requestSubmit()", 3000),
  step("document.querySelector('.chat-artifact-open').click()", 900),
  log(panel),
  { js: "folio.historySnapshot('Idea.md','# Older\\n\\nfirst draft\\n','edit',true).then(()=>1)", wait: 300 },
  step("document.querySelector('.chat-artifact-open').click()", 900),
  step("const s=document.querySelector('#chat-panel-ver');s.value=s.options[1].value;s.dispatchEvent(new Event('change',{bubbles:true}))", 700),
  log(panel),
  step("document.querySelector('#chat-panel-open').click()", 1200),
  log(panel),
  errors,
], {}, 120000);
server.close(); fs.rmSync(w.tmp, { recursive: true, force: true });
const j = r.js;
assert.equal(j[0].hidden, false); assert.equal(j[0].flag, 'true'); assert.equal(j[0].name, 'Idea.md'); assert.equal(j[0].bold, true, 'a note is drawn as Markdown'); assert.equal(j[0].layout, 'full', 'the chat keeps the whole window; the note is beside it');
ok('a card opens its note beside the conversation, drawn as Markdown');
assert.ok(j[1].versions >= 2, JSON.stringify(j[1])); assert.match(j[1].text, /Older/); assert.equal(j[1].bold, false);
ok('a saved version can be read from the list');
assert.equal(j[2].layout, 'dock', 'Open in Folio hands the note to the editor, beside the docked chat'); assert.equal(j[2].hidden, true, 'the panel closes when the chat is docked');
ok('Open in Folio docks the chat and closes the panel');
assert.deepEqual(j[3], [], 'no errors in the window');
console.log(`\n${n} chat panel checks passed`);
