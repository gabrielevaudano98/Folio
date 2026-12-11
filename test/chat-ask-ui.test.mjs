// Ask AI on a selection (#20) on the chat agent, in the real app against a fake OpenAI-compatible server (#106).
// Chat set up: select text in a page, Ask AI with an instruction; the chat opens beside the page, the selection reaches the model as quoted data,
// the agent's edit lands as a normal chat edit and one change is rejected in the in-chat review; a second request can start a new conversation.
// Chat not set up: the request is queued for an outside assistant and the toast offers to set up the chat.
import http from 'node:http';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { workspace, runApp, open, errors, log, step } from './harness.mjs';

console.log('\nask AI on a selection (in the app)');
const seen = [];
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
    const msgs = JSON.parse(body).messages; const last = msgs[msgs.length - 1];
    const send = (events) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const e of [...events, { choices: [], usage: { prompt_tokens: 100, completion_tokens: 5 } }]) res.write(`data: ${JSON.stringify(e)}\n\n`); res.end(); };
    if (last.role === 'tool') return send([{ choices: [{ delta: { content: 'Shortened.' }, finish_reason: 'stop' }] }]);
    seen.push(last.content);
    if (/shorten/.test(last.content)) return send([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'a1', function: { name: 'edit_note', arguments: JSON.stringify({ path: 'Plan.md', edits: [{ oldText: 'Start here, with a long wordy sentence.', newText: 'Start here.' }] }) } }] }, finish_reason: 'tool_calls' }] }]);
    send([{ choices: [{ delta: { content: 'Noted.' }, finish_reason: 'stop' }] }]);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const ORIGINAL = '# Plan\n\nStart here, with a long wordy sentence.\n\nSecond paragraph stays.\n';

const w = workspace('chat-ask', 47711);
fs.writeFileSync(`${w.ws}/Plan.md`, ORIGINAL);
const stringifyForJsCode = (value) => JSON.stringify(value).replace(/[<>/\u2028\u2029]/g, (ch) => ({ '<': '\\u003C', '>': '\\u003E', '/': '\\u002F', '\u2028': '\\u2028', '\u2029': '\\u2029' }[ch]));
const selectPara = (text) => `(()=>{const p=[...document.querySelectorAll('.rich-prose p')].find((x)=>x.textContent.startsWith(${stringifyForJsCode(text)}));document.querySelector('.rich-prose').focus();const r=document.createRange();r.selectNodeContents(p);const s=getSelection();s.removeAllRanges();s.addRange(r);return 1})()`;
const dlg = (instruction, fresh) => step(`const i=document.querySelector('#prompt-input');i.value=${stringifyForJsCode(instruction)};${fresh ? "document.querySelector('#prompt-check').click();" : ''}document.querySelector('.prompt-form').requestSubmit()`, 3000);
const r = await runApp(w, [
  { size: [1300, 860], wait: 1200 },
  { js: `folio.chat.config({provider:'openai',model:'fake',openaiBase:'http://127.0.0.1:${port}/v1'}).then(()=>1)`, wait: 300 },
  open('Plan.md'),
  { js: selectPara('Start here'), wait: 300 },
  step("window.__folioRun('ask-ai')", 700),
  log("({open:document.querySelector('#sheet-prompt').open,label:document.querySelector('#sheet-prompt label[for=prompt-input]')?.textContent,hint:document.querySelector('#prompt-help')?.textContent,check:!!document.querySelector('#prompt-check')})"),
  dlg('please shorten this'),
  log("({mode:document.querySelector('#app').dataset.appMode,layout:document.querySelector('#app').dataset.chatLayout,user:document.querySelector('.chat-user')?.dataset.text,steps:[...document.querySelectorAll('.chat-step')].map((s)=>s.dataset.status),ai:document.querySelector('.chat-ai')?.textContent.trim(),busy:document.querySelector('#chat').dataset.busy,rows:document.querySelectorAll('.chat-changed').length})"),
  log("folio.read('Plan.md')"),
  { js: "document.querySelector('[data-review-turn]').click();1", wait: 700 },
  log("({hunks:document.querySelectorAll('.chat-review .diff-hunk').length,added:[...document.querySelectorAll('.chat-review .diff-line.add .t')].map((e)=>e.textContent)})"),
  { js: "document.querySelector('.chat-review [data-review-act=reject]').click();1", wait: 1000 },
  log("folio.read('Plan.md')"),
  // a second request: this time in a new conversation (the switch is offered because a conversation is open)
  { js: selectPara('Second paragraph'), wait: 300 },
  step("window.__folioRun('ask-ai')", 700),
  log("({check:!!document.querySelector('#prompt-check')})"),
  dlg('just note it', true),
  log("folio.chat.state().then((s)=>({convs:s.conversations.length}))"),
  log("({users:[...document.querySelectorAll('.chat-user')].map((u)=>u.dataset.text)})"),
  errors,
], {}, 180000);
server.close(); fs.rmSync(w.tmp, { recursive: true, force: true });
const j = r.js;
assert.deepEqual(j[0], { open: true, label: 'What should your assistant do with the selected text?', hint: j[0].hint, check: false });
assert.match(j[0].hint, /chat assistant edits the note/i, 'the chat variant of the hint is shown');
assert.equal(j[1].mode, 'chat'); assert.equal(j[1].layout, 'dock', 'the note stays beside the chat');
assert.match(j[1].user, /^please shorten this\n\nThis is about the text I selected in @"Plan\.md"/); assert.match(j[1].user, /```\nStart here, with a long wordy sentence\.\n```$/, 'the selection is quoted as data');
assert.deepEqual(j[1].steps, ['done']); assert.equal(j[1].ai, 'Shortened.'); assert.equal(j[1].busy, 'false'); assert.equal(j[1].rows, 1, 'the step shows its changed-notes row');
assert.match(seen[0], /Start here, with a long wordy sentence\./);
assert.equal(j[2], '# Plan\n\nStart here.\n\nSecond paragraph stays.\n', 'the edit landed as a normal chat edit');
assert.deepEqual(j[3], { hunks: 1, added: ['Start here.'] }, 'the in-chat review lists the change');
assert.equal(j[4], ORIGINAL, 'rejecting the change in the review put the old sentence back');
assert.deepEqual(j[5], { check: true }, 'a conversation is open, so a new one can be asked for');
assert.equal(j[6].convs, 2, 'the second request went to a new conversation');
assert.deepEqual(j[7].users.length, 1, 'only the new conversation is shown');
assert.equal(seen.length, 2, 'the second request reached the model'); assert.match(seen[1], /just note it\n\nThis is about the text I selected/); assert.match(seen[1], /```\nSecond paragraph stays\.\n```$/);
assert.deepEqual(j[8], [], 'no errors in the window');
console.log('  ✓ chat set up: the selection goes to the chat agent, the edit lands and one change is rejected in the review, a new conversation on request');

// chat not set up: the request is queued for an outside assistant and the toast offers to set up the chat
const w2 = workspace('chat-ask-off', 47712);
fs.writeFileSync(`${w2.ws}/Plan.md`, ORIGINAL);
const r2 = await runApp(w2, [
  { size: [1300, 860], wait: 1200 },
  open('Plan.md'),
  { js: selectPara('Start here'), wait: 300 },
  step("window.__folioRun('ask-ai')", 700),
  log("({hint:document.querySelector('#prompt-help')?.textContent,check:!!document.querySelector('#prompt-check')})"),
  dlg('please shorten this'),
  log("({mode:document.querySelector('#app').dataset.appMode,toast:document.querySelector('.toast p')?.textContent,action:document.querySelector('.toast .btn')?.textContent,chatUsers:document.querySelectorAll('.chat-user').length})"),
  errors,
], {}, 120000);
fs.rmSync(w2.tmp, { recursive: true, force: true });
const k = r2.js;
assert.match(k[0].hint, /check my Folio requests/); assert.equal(k[0].check, false);
assert.equal(k[1].mode, 'work', 'chat mode is not entered'); assert.match(k[1].toast, /check my Folio requests/); assert.equal(k[1].action, 'Set up chat'); assert.equal(k[1].chatUsers, 0);
assert.deepEqual(k[2], []);
console.log('  ✓ chat not set up: queued for an outside assistant, with an offer to set up the chat');
console.log('ask AI on a selection (in the app): all passed');
