// Folio — chat mode in the real app, against a fake OpenAI-compatible server: switch to Chat, ask for a note, see the step,
// the note on disk, the live AI-edit path, an approval card for a delete (declined: the note stays), and the minimised layout.
import http from 'node:http';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { workspace, runApp, errors, log } from './harness.mjs';

console.log('\nchat mode (in the app)');
const w = workspace('chat', 47611);
let asked = 0, toolBack = '';
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
    const msgs = JSON.parse(body).messages; const last = msgs[msgs.length - 1];
    const send = (events) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const e of [...events, { choices: [], usage: { prompt_tokens: 1000, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 600 } } }]) res.write(`data: ${JSON.stringify(e)}\n\n`); res.end(); };
    const call = (name, args) => send([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c' + msgs.length, function: { name, arguments: JSON.stringify(args) } }] }, finish_reason: 'tool_calls' }] }]);
    if (last.role === 'tool') return (/Edited Plan/.test(last.content) || (toolBack = JSON.stringify(last))), send([{ choices: [{ delta: { content: 'All **done**.' }, finish_reason: 'stop' }] }]);
    if (/propose/.test(last.content)) return call('propose_plan', { steps: [{ title: 'Merge A and B' }, { title: 'Delete C', detail: 'old' }, { title: 'Rename D' }] });
    if (/rework/.test(last.content)) return call('edit_note', { path: 'Plan.md', edits: [{ oldText: '# Plan', newText: '# Plan v2' }, { oldText: 'Start here.', newText: 'Start here, now.' }] });
    const made = /make (\S+\.md)/.exec(last.content); if (made) return call('create_note', { path: made[1], content: '# Idea\n' });
    if (/summarise/.test(last.content)) return send([{ choices: [{ delta: { content: (last.content.includes('<note path="Plan.md"') ? 'ctx:yes' : 'ctx:no') + ':' + ++asked }, finish_reason: 'stop' }] }]);
    if (/create/.test(last.content)) return call('create_note', { path: 'Plan.md', content: '# Plan\n\nStart here.\n' });
    if (/delete/.test(last.content)) return call('delete_path', { path: 'Plan.md', reason: 'You asked' });
    send([{ choices: [{ delta: { content: 'Hello' }, finish_reason: 'stop' }] }]);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const stringifyForJsCode = (value) =>
  JSON.stringify(value).replace(/[<>/\u2028\u2029]/g, (ch) => ({
    '<': '\\u003C',
    '>': '\\u003E',
    '/': '\\u002F',
    '\u2028': '\\u2028',
    '\u2029': '\\u2029',
  }[ch]));
const ask = (text) => ({ js: `(()=>{const i=document.querySelector('#chat-input');i.value=${stringifyForJsCode(text)};document.querySelector('#chat-form').requestSubmit();return 1})()`, wait: 2500 });
const r = await runApp(w, [
  { size: [1300, 860], wait: 1200 },
  { js: "window.__ai=[];folio.onAiEdit((e)=>__ai.push([e.path,e.client]));1", wait: 100 },
  { js: `folio.chat.config({provider:'openai',model:'fake',openaiBase:'http://127.0.0.1:${port}/v1'}).then(()=>1)`, wait: 300 },
  { js: "document.querySelector('[data-set-mode=chat]').click();1", wait: 1200 },
  log("({mode:document.querySelector('#app').dataset.appMode,layout:document.querySelector('#app').dataset.chatLayout,visible:!document.querySelector('#chat').hidden,w:Math.round(document.querySelector('#chat').getBoundingClientRect().width),checked:document.querySelector('[data-set-mode=chat]').getAttribute('aria-checked'),empty:!!document.querySelector('.chat-empty'),input:!document.querySelector('#chat-input').disabled})"),
  ask('please create a plan note'),
  log("({art:[...document.querySelectorAll('.chat-artifact')].map(a=>[a.dataset.kind,a.dataset.state,a.querySelector('.chat-artifact-name').textContent,a.querySelector('.chat-artifact-sub').textContent,a.querySelector('.chat-artifact-prev').textContent,a.querySelector('[data-open]').dataset.open,!!a.querySelector('button')]),steps:[...document.querySelectorAll('.chat-step')].map(s=>[s.dataset.status,s.querySelector('.chat-step-line').textContent.replace(/^[^:]*: /,'')]),ai:document.querySelector('.chat-ai')?.textContent.trim(),busy:document.querySelector('#chat').dataset.busy})"),
  log("folio.read('Plan.md')"),
  ask('now delete it'),
  log("({card:!!document.querySelector('.chat-approve'),title:document.querySelector('.chat-approve-title')?.textContent,target:document.querySelector('.chat-approve-target')?.textContent,btns:[...document.querySelectorAll('.chat-approve [data-answer]')].map(b=>b.dataset.answer),focus:document.activeElement?.dataset?.answer,status:document.querySelector('.chat-step[data-status=waiting]')?.dataset.status})"),
  { js: "document.querySelector('.chat-approve [data-answer=deny]').click();1", wait: 2500 },
  log("({card:!!document.querySelector('.chat-approve'),steps:[...document.querySelectorAll('.chat-step')].map(s=>s.dataset.status),busy:document.querySelector('#chat').dataset.busy})"),
  log("folio.read('Plan.md').then(()=>'still there',()=>'gone')"),
  { js: "document.querySelector('#chat-layout').click();1", wait: 900 },
  log("({layout:document.querySelector('#app').dataset.chatLayout,w:Math.round(document.querySelector('#chat').getBoundingClientRect().width),right:Math.round(document.querySelector('#workspace').getBoundingClientRect().right-document.querySelector('#chat').getBoundingClientRect().left)})"),
  log("folio.chat.list({}).then(s=>({convs:s.items.length}))"),
  log('window.__ai'),
  errors,
  // project context: meter with a price, undo this step, @ suggestions and attached notes, retry, edit and send again
  { js: "folio.chat.config({price:{input:1,output:2}}).then(()=>1)", wait: 200 },
  ask('make Idea.md'),
  log("({row:[...document.querySelectorAll('.chat-changed')].pop()?.textContent,meter:document.querySelector('#chat-meter').textContent,title:document.querySelector('#chat-meter').title,hidden:document.querySelector('#chat-meter').hidden})"),
  log("folio.read('Idea.md').then(()=>'there',()=>'gone')"),
  { js: "[...document.querySelectorAll('[data-undo-turn]')].pop().click();1", wait: 1500 },
  log("folio.read('Idea.md').then(()=>'there',()=>'gone')"),
  log("({rows:document.querySelectorAll('.chat-changed').length})"),
  { js: "(()=>{const i=document.querySelector('#chat-input');i.focus();i.value='read @Pla';i.setSelectionRange(9,9);i.dispatchEvent(new Event('input',{bubbles:true}));return 1})()", wait: 700 },
  log("({open:!document.querySelector('#chat-mention').hidden,opts:[...document.querySelectorAll('#chat-mention [role=option]')].map(o=>o.textContent)})"),
  { js: "document.querySelector('#chat-input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));1", wait: 200 },
  log("({value:document.querySelector('#chat-input').value,open:!document.querySelector('#chat-mention').hidden})"),
  ask('summarise @Plan.md please'),
  log("({ai:[...document.querySelectorAll('.chat-ai')].pop().textContent.trim(),ctx:[...document.querySelectorAll('.chat-sys')].map(e=>e.textContent).pop(),users:document.querySelectorAll('.chat-user').length})"),
  { js: "document.querySelector('[data-retry]').click();1", wait: 2500 },
  log("({ai:[...document.querySelectorAll('.chat-ai')].pop().textContent.trim(),users:document.querySelectorAll('.chat-user').length,retry:document.querySelectorAll('[data-retry]').length})"),
  { js: "[...document.querySelectorAll('[data-edit]')].pop().click();1", wait: 300 },
  { js: "(()=>{document.querySelector('.chat-edit').value='hello again';document.querySelector('[data-edit-send]').click();return 1})()", wait: 2500 },
  log("({users:[...document.querySelectorAll('.chat-user')].map(u=>u.dataset.text).slice(-2),ai:[...document.querySelectorAll('.chat-ai')].pop().textContent.trim()})"),
  ask('propose a reorganisation'),
  log("({card:!!document.querySelector('.chat-plan'),steps:[...document.querySelectorAll('.chat-plan [data-step]')].map(c=>[c.checked,c.nextElementSibling.textContent]),focus:document.activeElement?.dataset?.plan})"),
  { js: "document.querySelector('.chat-plan [data-step=\"1\"]').click();document.querySelector('.chat-plan [data-plan=go]').click();1", wait: 2500 },
  log("({card:!!document.querySelector('.chat-plan'),steps:[...document.querySelectorAll('.chat-step')].map(s=>s.dataset.status).slice(-1),busy:document.querySelector('#chat').dataset.busy})"),
  // per-change review inside the chat: two changes in one note, reject one, accept the other
  ask('rework the plan'),
  { js: "[...document.querySelectorAll('[data-review-turn]')].pop().click();1", wait: 600 },
  log("({open:[...document.querySelectorAll('[data-review-turn]')].pop().getAttribute('aria-expanded'),file:document.querySelector('.chat-review-file [data-open]')?.textContent,hunks:document.querySelectorAll('.chat-review .diff-hunk').length,added:[...document.querySelectorAll('.chat-review .diff-line.add .t')].map(e=>e.textContent)})"),
  { js: "document.querySelector('.chat-review [data-review-act=reject]').click();1", wait: 900 },
  log("folio.read('Plan.md')"),
  log("({hunks:document.querySelectorAll('.chat-review .diff-hunk').length,row:!!document.querySelector('.chat-review')?.previousElementSibling?.matches('.chat-changed')})"),
  { js: "document.querySelector('.chat-review [data-review-act=accept]').click();1", wait: 900 },
  log("folio.read('Plan.md')"),
  log("({panel:document.querySelector('.chat-review')?.textContent.trim(),btns:document.querySelectorAll('.chat-review [data-review-act]').length,focus:document.activeElement?.hasAttribute('data-review-turn')?'review':document.activeElement?.id})"),
  errors,
], {}, 180000);
server.close(); fs.rmSync(w.tmp, { recursive: true, force: true });
const j = r.js; const at = (i) => j[i];
assert.deepEqual(at(0), { mode: 'chat', layout: 'full', visible: true, w: at(0).w, checked: 'true', empty: true, input: true }); assert.ok(at(0).w > 900, 'full layout fills the window');
assert.deepEqual(at(1).steps, [['done', 'create note Plan.md']]);
assert.deepEqual(at(1).art, [['note', 'created', 'Plan.md', 'Page · Created', 'Start here.', 'Plan.md', true]], 'a card with the name, type, state and first lines, that opens the note'); assert.equal(at(1).ai, 'All done.'); assert.equal(at(1).busy, 'false');
assert.match(at(2), /Start here/);
assert.equal(at(3).card, true); assert.equal(at(3).title, 'Move to the Trash'); assert.equal(at(3).target, 'Plan.md'); assert.deepEqual(at(3).btns, ['once', 'deny']); assert.equal(at(3).focus, 'deny');
assert.equal(at(4).card, false); assert.ok(at(4).steps.includes('denied')); assert.equal(at(4).busy, 'false'); assert.equal(at(5), 'still there');
assert.equal(at(6).layout, 'dock'); assert.ok(at(6).w >= 370 && at(6).w <= 390, 'minimised: a side panel'); assert.ok(Math.abs(at(6).right - at(6).w) <= 2, 'the editor area ends where the chat begins');
assert.equal(at(7).convs, 1); assert.deepEqual(at(8), [['Plan.md', 'Folio chat']], 'the live AI-edit event arrived'); assert.deepEqual(at(9), [], 'no errors in the window');
{
  assert.equal(at(19).card, true); assert.deepEqual(at(19).steps, [[true, 'Merge A and B'], [true, 'Delete C'], [true, 'Rename D']]); assert.equal(at(19).focus, 'no', 'a stray Enter declines');
  assert.equal(at(20).card, false); assert.deepEqual(at(20).steps, ['done']); assert.equal(at(20).busy, 'false');
  assert.match(toolBack, /approved 2 of 3 steps: 1\. Merge A and B; 3\. Rename D/, 'the model was told which steps the person ticked');
  const n = j.length - 1;
  assert.match(at(10).row, /Changed|1 note/); assert.match(at(10).meter, /in · .* out/); assert.match(at(10).meter, /cost 0\.\d+/, 'a price was entered, so the cost shows'); assert.match(at(10).title, /Read from cache: [1-9]/); assert.equal(at(10).hidden, false);
  assert.equal(at(11), 'there'); assert.equal(at(12), 'gone', 'Undo this step removed the note the turn created'); assert.equal(at(13).rows, 1, 'only the first turn (Plan.md) still has its Undo row');
  assert.equal(at(14).open, true); assert.deepEqual(at(14).opts, ['Plan.md']); assert.deepEqual(at(15), { value: 'read @Plan.md ', open: false });
  assert.match(at(16).ai, /^ctx:yes:\d+$/, 'the note named with @ reached the model'); assert.match(at(16).ctx, /Plan\.md/);
  assert.match(at(17).ai, /^ctx:yes:\d+$/); assert.notEqual(at(17).ai, at(16).ai, 'Retry asked the model again'); assert.equal(at(17).users, at(16).users, 'Retry replaces the answer, it does not add a message'); assert.equal(at(17).retry, 1);
  assert.deepEqual(at(18).users.at(-1), 'hello again'); assert.equal(at(18).ai, 'Hello', 'Edit and send again cut the conversation back and asked anew');
  assert.deepEqual(at(n), [], 'no errors in the window after the second part');
  console.log('  ✓ meter with a price, Undo this step, @ suggestions and attached notes, Retry, Edit and send again');
}
{
  const m = j.length - 6; // the review block: open, reject, accept
  assert.deepEqual(at(m), { open: 'true', file: 'Plan.md', hunks: 2, added: ['# Plan v2', 'Start here, now.'] }, 'two changes are shown, one per hunk');
  assert.equal(at(m + 1), '# Plan\n\nStart here, now.\n', 'rejecting the first change put its old line back and left the other change alone');
  assert.equal(at(m + 2).hunks, 1); assert.equal(at(m + 2).row, true, 'the reviewed step still has its row');
  assert.equal(at(m + 3), '# Plan\n\nStart here, now.\n', 'accepting writes nothing');
  assert.equal(at(m + 4).btns, 0); assert.match(at(m + 4).panel, /settled/i, 'nothing is left to review'); assert.equal(at(m + 4).focus, 'review', 'focus stays on the step\'s Review button, which is still there');
  assert.deepEqual(at(m + 5), [], 'no errors in the window after the review');
  console.log('  ✓ per-change review in the chat: reject one change, accept the other');
}
console.log('  ✓ switch to Chat, create a note from the chat, delete asks and declining keeps it, minimise to a side panel');
console.log('chat mode (in the app): all passed');
