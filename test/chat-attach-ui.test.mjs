// Folio — attached files in the real chat (#457): a PNG is attached through the file picker, a kind the model cannot read is refused,
// and the OpenAI-compatible server receives the image next to the words. Fake server; no network.
import http from 'node:http';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { workspace, runApp, errors, log } from './harness.mjs';

console.log('\nattached files in the chat (in the app)');
const w = workspace('chat-attach', 47612);
let got = null;
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
    const msgs = JSON.parse(body).messages; got = msgs[msgs.length - 1];
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const e of [{ choices: [{ delta: { content: 'I see it.' }, finish_reason: 'stop' }] }, { choices: [], usage: { prompt_tokens: 10, completion_tokens: 2, prompt_tokens_details: {} } }]) res.write(`data: ${JSON.stringify(e)}\n\n`);
    res.end('data: [DONE]\n\n');
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const pick = `(()=>{const d=new DataTransfer();d.items.add(new File([Uint8Array.from(atob('${PNG}'),c=>c.charCodeAt(0))],'dot.png',{type:'image/png'}));d.items.add(new File([new Uint8Array(4)],'song.mp3',{type:'audio/mpeg'}));const f=document.querySelector('#chat-file');f.files=d.files;f.dispatchEvent(new Event('change'));return 1})()`;
const r = await runApp(w, [
  { size: [1300, 860], wait: 1200 },
  { js: `folio.chat.config({provider:'openai',model:'fake',openaiBase:'http://127.0.0.1:${port}/v1'}).then(()=>1)`, wait: 300 },
  { js: "document.querySelector('[data-set-mode=chat]').click();1", wait: 1200 },
  { js: "document.querySelector('#chat-plus').click();1", wait: 200 },
  log("({item:!document.querySelector('#chat-plus-file').hidden})"),
  { js: pick, wait: 400 },
  log("({chips:[...document.querySelectorAll('.chat-chip[data-kind=file] .chat-chip-name')].map(x=>x.textContent),thumb:document.querySelectorAll('.chat-chip-thumb').length,menu:!document.querySelector('#chat-plus-file').hidden||'hidden-until-open'})"),
  { js: "(()=>{const i=document.querySelector('#chat-input');i.value='what is in this picture?';document.querySelector('#chat-form').requestSubmit();return 1})()", wait: 2500 },
  log("({user:document.querySelector('.chat-user .chat-user-file')?.textContent,chipsLeft:document.querySelectorAll('.chat-chip[data-kind=file]').length,typed:document.querySelector('#chat-input').value,reply:document.querySelector('.chat-msg:not(.chat-user)')?.textContent.trim()})"),
  errors,
], {}, 120000);
server.close(); fs.rmSync(w.tmp, { recursive: true, force: true });
const at = (i) => r.js[i];
assert.deepEqual(at(0), { item: true }, 'the + menu offers Attach files for a model that reads images');
assert.deepEqual(at(1).chips, ['dot.png'], 'the picture is attached; the audio file is refused for this model'); assert.equal(at(1).thumb, 1, 'an image shows a small preview');
assert.equal(at(2).user, 'dot.png'); assert.equal(at(2).chipsLeft, 0, 'the chips are cleared once sent'); assert.match(at(2).reply, /I see it/); assert.equal(at(2).typed, '', 'the message box is empty after sending');
assert.ok(Array.isArray(got.content), 'the server got parts, not a string'); assert.equal(got.content[0].type, 'text'); assert.match(got.content[0].text, /what is in this picture/);
assert.match(got.content[1].image_url.url, /^data:image\/png;base64,iVBOR/, 'the image went with the words');
assert.deepEqual(at(3), [], 'no errors in the window');
console.log('  ✓ attach a picture, refuse an audio file, send both words and image, see the file name in the chat');
console.log('attached files in the chat: all passed');
