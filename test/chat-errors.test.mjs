// Folio — chat polish in the real app: the error card (401, 429, 500, network, context), answer actions, code copy,
// tables, the last line above the composer, one focus frame and a Work/Chat switch that does not move.
import http from 'node:http';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { workspace, runApp, errors, log } from './harness.mjs';

console.log('\nchat polish (in the app)');
const w = workspace('chaterr', 47612);
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
    const last = JSON.parse(body).messages.at(-1).content || '';
    const fail = (code, message) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message } })); };
    if (/e401/.test(last)) return fail(401, 'bad key');
    if (/e429/.test(last)) return fail(429, 'slow down');
    if (/e500/.test(last)) return fail(500, 'boom');
    if (/econtext/.test(last)) return fail(400, 'maximum context length is 8192 tokens');
    const text = /LONGREPLY/.test(last) ? Array.from({ length: 40 }, (_, i) => `Line ${i}`).join('\n\n') + '\n\nEND' : 'Here:\n\n```js\nlet a = 1;\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n';
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const e of [{ choices: [{ delta: { content: text }, finish_reason: 'stop' }] }, { choices: [], usage: { prompt_tokens: 10, completion_tokens: 5 } }]) res.write(`data: ${JSON.stringify(e)}\n\n`);
    res.end();
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const js = (v) => JSON.stringify(v).replace(/[<>/\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const ask = (text) => ({ js: `(()=>{const i=document.querySelector('#chat-input');i.value=${js(text)};document.querySelector('#chat-form').requestSubmit();return 1})()`, wait: 2000 });
const card = log("(()=>{const c=[...document.querySelectorAll('.chat-errcard')].pop();return c&&{kind:c.dataset.kind,status:c.dataset.status,title:c.querySelector('.chat-errcard-title').textContent,detail:c.querySelector('.chat-errcard-detail pre').textContent,btns:[...c.querySelectorAll('[data-err]')].map(b=>b.dataset.err),icon:!!c.querySelector('svg'),role:c.getAttribute('role')}})()");
const switchX = "Math.round(document.querySelector('#mode-switch').getBoundingClientRect().x)";
const r = await runApp(w, [
  { size: [1300, 860], wait: 1200 },
  log(switchX),
  { js: `folio.chat.config({provider:'openai',model:'fake',openaiBase:'http://127.0.0.1:${port}/v1'}).then(()=>1)`, wait: 300 },
  { js: "document.querySelector('[data-set-mode=chat]').click();1", wait: 1200 },
  log(switchX),
  log("({st:getComputedStyle(document.querySelector('#st-time')).visibility,focusBorder:getComputedStyle(document.querySelector('#chat-input')).outlineStyle})"),
  ask('e401'), card,
  ask('e429'), card,
  ask('e500'), card,
  ask('econtext'), card,
  { js: "document.querySelector('.chat-errcard [data-err=model]').click();1", wait: 200 },
  log("document.activeElement?.id||'none'"),
  { js: `folio.chat.config({openaiBase:'http://127.0.0.1:1/v1'}).then(()=>1)`, wait: 300 },
  ask('enet'), card,
  { js: `folio.chat.config({openaiBase:'http://127.0.0.1:${port}/v1'}).then(()=>1)`, wait: 300 },
  ask('LONGREPLY'),
  log("(()=>{const l=document.querySelector('#chat-log'),last=[...l.querySelectorAll('.chat-ai')].pop(),f=document.querySelector('#chat-form').getBoundingClientRect(),s=document.querySelector('#chat-scroll').getBoundingClientRect();return {bottom:Math.round(last.getBoundingClientRect().bottom),scrollBottom:Math.round(s.bottom),composerTop:Math.round(f.top),actions:!!last.nextElementSibling?.matches('.chat-ai-actions'),h:document.querySelector('#chat').style.getPropertyValue('--chat-composer-h')}})()"),
  { js: "document.querySelector('#chat-scroll').scrollTop=0;1", wait: 300 },
  ask('give a code table'),
  log("({code:document.querySelectorAll('.chat-ai .chat-code-copy').length,table:getComputedStyle(document.querySelector('.chat-ai table')).overflowX,th:getComputedStyle(document.querySelector('.chat-ai th')).fontWeight,jump:!document.querySelector('#chat-jump').hidden,acts:document.querySelectorAll('.chat-ai-actions [data-ai-act]').length})"),
  { js: "document.querySelector('#chat-jump').click();1", wait: 300 },
  log("({jump:document.querySelector('#chat-jump').hidden,acts:[...document.querySelectorAll('.chat-ai-actions')].pop().querySelectorAll('[data-ai-act]').length})"),
  { js: "document.querySelector('.chat-code-copy').click();1", wait: 200 },
  log("document.querySelector('.chat-code-copy').dataset.done||'no'"),
  { js: "[...document.querySelectorAll('[data-ai-act=md]')].pop().click();1", wait: 200 },
  log("[...document.querySelectorAll('[data-ai-act=md]')].pop().textContent"),
  { js: "document.querySelector('[data-set-mode=work]').click();1", wait: 800 },
  log(switchX),
  errors,
], {}, 180000);
server.close(); fs.rmSync(w.tmp, { recursive: true, force: true });
const j = r.js; const at = (i) => j[i];
assert.equal(at(0), at(1), 'the Work/Chat switch does not move between modes');
assert.equal(at(2).st, 'hidden', 'the document selection count is not shown over Chat'); assert.equal(at(2).focusBorder, 'none', 'the textarea has no focus outline of its own');
assert.equal(at(3).kind, 'auth'); assert.equal(at(3).status, '401'); assert.match(at(3).title, /401/); assert.deepEqual(at(3).btns, ['retry', 'model', 'settings']); assert.equal(at(3).icon, true); assert.equal(at(3).role, 'alert');
assert.equal(at(4).kind, 'rate'); assert.match(at(4).title, /429/); assert.deepEqual(at(4).btns, ['retry', 'model']);
assert.equal(at(5).kind, 'generic'); assert.match(at(5).title, /500/); assert.match(at(5).detail, /boom/);
assert.equal(at(6).kind, 'context');
assert.equal(at(7), 'chat-pick-q', 'Change model opens the model picker with its search focused');
assert.equal(at(8).kind, 'network');
const l = at(9); assert.ok(l.bottom <= l.composerTop && l.bottom <= l.scrollBottom, 'the last line is fully above the composer'); assert.equal(l.actions, true); assert.match(l.h, /px$/);
const k = at(10); assert.ok(k.code >= 1, 'a Copy button on the code block'); assert.equal(k.table, 'auto'); assert.ok(Number(k.th) >= 600); assert.equal(k.jump, true, 'scrolled up while something new arrived: the New messages button');
assert.equal(at(11).jump, true); assert.ok(at(11).acts >= 3);
assert.equal(at(12), 'true', 'Copied feedback on the code button'); assert.match(at(13), /Copied|Copiato/);
assert.equal(at(14), at(0), 'the switch is back where it started');
assert.deepEqual(at(j.length - 1), [], 'no errors in the window');
console.log('  ✓ error card per cause, answer actions, code copy, jump to newest, one focus frame, fixed mode switch');
console.log('chat polish (in the app): all passed');
