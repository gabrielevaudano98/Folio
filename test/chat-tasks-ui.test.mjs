// Folio — a scheduled chat task (#504 phase 6) in the real window: it is listed as due in the + menu, starting it opens a new
// conversation, a file change the model asks for is refused (the run is read-only), and the task is no longer due afterwards.
import http from 'node:http';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { workspace, runApp, errors, log, step } from './harness.mjs';

console.log('\nscheduled task (in the app)');
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
    const msgs = JSON.parse(body).messages; const last = msgs[msgs.length - 1];
    const send = (events) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const e of [...events, { choices: [], usage: { prompt_tokens: 50, completion_tokens: 2 } }]) res.write(`data: ${JSON.stringify(e)}\n\n`); res.end(); };
    if (last.role === 'tool') return send([{ choices: [{ delta: { content: 'Done.' }, finish_reason: 'stop' }] }]);
    if (/write an idea/.test(last.content)) return send([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'create_note', arguments: JSON.stringify({ path: 'Idea.md', content: '# Idea\n' }) } }] }, finish_reason: 'tool_calls' }] }]);
    send([{ choices: [{ delta: { content: 'Ok.' }, finish_reason: 'stop' }] }]);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const w = workspace('chat-tasks', 47862);
const exists = "folio.read('Idea.md').then(()=>true,()=>false)";
const r = await runApp(w, [
  { size: [1300, 860], wait: 1200 },
  { js: `folio.chat.config({provider:'openai',model:'fake',openaiBase:'http://127.0.0.1:${port}/v1'}).then(()=>1)`, wait: 300 },
  { js: "folio.chat.taskSave({title:'Idea of the day',prompt:'write an idea note',every:'daily'}).then((l)=>l.map((t)=>[t.title,t.every,t.due]))", wait: 300 },
  step("document.querySelector('[data-set-mode=chat]').click()", 1200),
  step("document.querySelector('#chat-plus').click()", 600),
  log("[...document.querySelectorAll('#chat-plus-tasks [data-plus=task-run]')].map((b)=>b.textContent.replace(/\\s+/g,' ').trim())"),
  step("document.querySelector('#chat-plus-tasks [data-plus=task-run]').click()", 3500),
  log(exists),
  log("[...document.querySelectorAll('.chat-step')].map((s)=>s.dataset.status)"),
  log("folio.chat.tasks().then((l)=>l.map((t)=>t.due))"),
  log("folio.chat.list({}).then((s)=>s.items.map((c)=>c.title))"),
  errors,
], {}, 120000);
server.close(); fs.rmSync(w.tmp, { recursive: true, force: true });
const j = r.js;
assert.equal(j[0].length, 1); assert.match(j[0][0], /Idea of the day/); assert.match(j[0][0], /due/, 'the saved task is listed as due');
assert.equal(j[1], false, 'the read-only run did not create the note');
assert.deepEqual(j[2], ['denied'], 'the file change was refused');
assert.deepEqual(j[3], [false], 'the task is not due after it started');
assert.deepEqual(j[4], ['Idea of the day'], 'the answer is an ordinary conversation named after the task');
console.log('  ✓ due in the menu, read-only run, no longer due, conversation named after the task');
console.log('scheduled task (in the app): all passed');
