// AI Writer in the real app against a fake OpenAI-compatible server: Accept (page editor and code view), Discard, Try again,
// Explain, a stale Accept, "Let AI edit notes" off, a locked page, and chat not set up.
import http from 'node:http';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { workspace, runApp, open, errors, log, step } from './harness.mjs';
import { lit } from './lit.mjs';

console.log('\nAI Writer (in the app)');
const bodies = [];
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
    const j = JSON.parse(body); bodies.push(j);
    const last = j.messages[j.messages.length - 1].content; const sys = j.messages[0].content;
    const text = /Task: explain/.test(sys) ? 'It tells you to begin.' : /wordy/.test((/The text to work on:\n`+\n([^\n]*)/.exec(last) || [])[1] || '') ? 'Start here.' : 'Second one.';
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const e of [{ choices: [{ delta: { content: text }, finish_reason: 'stop' }] }, { choices: [], usage: { prompt_tokens: 10, completion_tokens: 3 } }]) res.write(`data: ${JSON.stringify(e)}\n\n`);
    res.end();
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const ORIGINAL = '# Plan\n\nStart here, with a long wordy sentence.\n\nSecond paragraph stays.\n\nThird paragraph here.\n';
const selectPara = (text) => ({ js: `(()=>{const p=[...document.querySelectorAll('.rich-prose p')].find((x)=>x.textContent.startsWith(${lit(text)}));document.querySelector('.rich-prose').focus();const r=document.createRange();r.selectNodeContents(p);const s=getSelection();s.removeAllRanges();s.addRange(r);return 1})()`, wait: 300 });
const pickMenu = (label) => step(`[...document.querySelectorAll('#menu .menu-item')].find((b)=>b.textContent.trim()===${lit(label)}).click()`, 1500);
const panel = "(()=>{const p=document.querySelector('.writer-panel');return p?{state:p.dataset.state,add:[...p.querySelectorAll('.writer-line.add .t')].map((x)=>x.textContent),del:[...p.querySelectorAll('.writer-line.del .t')].map((x)=>x.textContent),status:p.querySelector('.writer-status').textContent,focus:document.activeElement===p.querySelector('.writer-accept')}:null})()";
const tabText = '(window.__folioTabText)';

const w = workspace('write-ai', 47731);
fs.writeFileSync(`${w.ws}/Plan.md`, ORIGINAL);
const r = await runApp(w, [
  { size: [1300, 860], wait: 1200 },
  { js: `folio.chat.config({provider:'openai',model:'fake',openaiBase:'http://127.0.0.1:${port}/v1'}).then(()=>1)`, wait: 300 },
  open('Plan.md'),
  selectPara('Start here'),
  log("({bubble:!!document.querySelector('.bubble [data-cmd=writeAi]')})"),
  step("window.__folioRun('write-ai')", 600),
  log("[...document.querySelectorAll('#menu .menu-item')].map((b)=>b.textContent.trim()+(b.disabled?'!':''))"),
  pickMenu('Rewrite'),
  log(panel), log("folio.read('Plan.md')"),
  // Accept
  step("document.querySelector('.writer-accept').click()", 1800),
  log("({panel:!!document.querySelector('.writer-panel'),text:" + tabText + ",banner:document.querySelector('#ai-banner-text')?.textContent,hidden:document.querySelector('#ai-banner').hidden})"),
  log("folio.read('Plan.md')"),
  log("folio.historyList('Plan.md').then((v)=>v.slice(0,3).map((x)=>[x.reason,x.by]))"),
  // one undo step
  step("window.__folioRun('undo')", 1500), log(tabText),
  // Discard with Esc, and Try again
  selectPara('Second paragraph'),
  step("window.__folioRun('write-ai')", 600), pickMenu('Rewrite'),
  step("document.querySelector('.writer-retry').click()", 1500), log(panel),
  step("document.querySelector('.writer-panel').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))", 500),
  log("({panel:!!document.querySelector('.writer-panel'),text:" + tabText + "})"),
  // Explain: a popover, no write
  selectPara('Second paragraph'),
  step("window.__folioRun('write-ai')", 600), pickMenu('Explain'),
  log("({pop:document.querySelector('.writer-pop')?.textContent,panel:!!document.querySelector('.writer-panel'),text:" + tabText + "})"),
  step("document.querySelector('.writer-pop').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))", 400),
  log("!!document.querySelector('.writer-pop')"),
  // a stale Accept: the text changed while the preview was open
  selectPara('Third paragraph'),
  step("window.__folioRun('write-ai')", 600), pickMenu('Rewrite'),
  step("{const ed=document.querySelector('.rich-prose').editor;let at=0;ed.state.doc.descendants((n,pos)=>{if(n.isTextblock&&n.textContent.startsWith('Third'))at=pos+2});ed.view.dispatch(ed.state.tr.insertText('Z',at))}", 400),
  step("document.querySelector('.writer-accept').click()", 1500),
  log("({panel:!!document.querySelector('.writer-panel'),toast:document.querySelector('.toast p')?.textContent,text:" + tabText + "})"),
  // the code view
  step("document.querySelector('#view-switch [data-view=split]').click()", 1200),
  step("{const v=window.__folioEditor.view;const i=v.state.doc.toString().indexOf('Second paragraph');v.focus();v.dispatch({selection:{anchor:i,head:i+'Second paragraph stays.'.length}})}", 300),
  step("window.__folioRun('write-ai')", 600), pickMenu('Rewrite'),
  log(panel),
  step("document.querySelector('.writer-accept').click()", 1800),
  log("({panel:!!document.querySelector('.writer-panel'),text:" + tabText + "})"),
  log("folio.read('Plan.md')"),
  step("document.querySelector('#view-switch [data-view=edit]').click()", 1200),
  // "Let AI edit notes" off: write actions are disabled, Explain works, no request goes out
  { js: "folio.setSettings({allowWrite:false}).then(()=>1)", wait: 300 },
  selectPara('Start here'),
  step("window.__folioRun('write-ai')", 700),
  log("[...document.querySelectorAll('#menu .menu-item, #menu .menu-head')].map((b)=>b.textContent.trim().slice(0,30)+(b.disabled?'!':''))"),
  pickMenu('Explain'), log("document.querySelector('.writer-pop')?.textContent"),
  step("document.querySelector('.writer-pop').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))", 300),
  { js: "folio.setSettings({allowWrite:true}).then(()=>1)", wait: 300 },
  // a locked page
  step("window.__folioRun('lock-page')", 600),
  step("window.__folioRun('write-ai')", 700),
  log("[...document.querySelectorAll('#menu .menu-item')].map((b)=>b.textContent.trim()+(b.disabled?'!':''))"),
  errors,
], {}, 240000);
server.close(); fs.rmSync(w.tmp, { recursive: true, force: true });
const j = r.js;
assert.deepEqual(j[0], { bubble: true }, 'the selection bubble has the AI Writer button');
assert.ok(j[1].includes('Rewrite') && j[1].includes('Explain') && j[1].includes('Translate…') && j[1].includes('Continue writing'), 'the menu lists the actions');
assert.deepEqual([j[2].state, j[2].add, j[2].del, j[2].focus], ['ready', ['Start here.'], ['Start here, with a long wordy sentence.'], true], 'a preview with the change marked, Accept focused');
assert.equal(j[3], ORIGINAL, 'nothing is written before Accept');
assert.equal(bodies[0].tools, undefined, 'no tools are sent'); assert.equal(bodies[0].messages.length, 2, 'a system prompt and one message: no conversation');
assert.ok(bodies[0].messages[1].content.includes('Start here, with a long wordy sentence.')); assert.ok(bodies[0].messages[1].content.length < 3500, 'only the chosen text, the title and a little context');
assert.equal(j[4].panel, false); assert.equal(j[4].text, '# Plan\n\nStart here.\n\nSecond paragraph stays.\n\nThird paragraph here.\n', 'Accept writes the answer');
assert.match(j[4].banner, /AI Writer/); assert.equal(j[4].hidden, false, 'the AI banner is shown');
assert.equal(j[5], j[4].text, 'saved through the normal path');
assert.equal(j[6][0][0], 'ai'); assert.equal(j[6][0][1], 'AI Writer', 'version history records an AI edit');
assert.equal(j[7], ORIGINAL, 'Accept is one undo step');
assert.equal(j[8].state, 'ready'); assert.ok(bodies.length >= 4, 'Try again sent a second request');
assert.deepEqual(j[9], { panel: false, text: ORIGINAL }, 'Esc discards and writes nothing');
assert.match(j[10].pop, /It tells you to begin/); assert.equal(j[10].panel, false); assert.equal(j[10].text, ORIGINAL, 'Explain shows text and writes nothing');
assert.equal(j[11], false, 'Esc closes the popover');
assert.equal(j[12].panel, false); assert.match(j[12].toast, /nothing was written/); assert.match(j[12].text, /TZhird paragraph here\./, 'only the typed letter changed: the stale answer was not written');
assert.equal(j[13].state, 'ready'); assert.deepEqual(j[13].add, ['Second one.'], 'the code view shows the preview too');
assert.equal(j[14].panel, false); assert.match(j[14].text, /\nSecond one\.\n/); assert.match(j[15], /\nSecond one\.\n/, 'the code view writes through the same save path');
assert.ok(j[16].some((s) => /^Explain$/.test(s)) && j[16].filter((s) => s.endsWith('!')).length >= 6, 'with editing off the write actions are disabled'); assert.match(j[17], /It tells you to begin/);
assert.ok(j[18].filter((s) => s.endsWith('!')).length >= 6 && j[18].includes('Explain'), 'a locked page: write actions are disabled, Explain stays');
const sent = bodies.length; assert.ok(sent >= 6, `requests: ${sent}`);
assert.deepEqual(j[19], [], 'no errors in the window');
console.log('  ok bubble, menu, preview, Accept (one undo step, AI edit in history), Discard, Try again, Explain, stale Accept, code view, editing off, locked page');

// chat not set up: the button leads to Settings
const w2 = workspace('write-ai-off', 47732);
fs.writeFileSync(`${w2.ws}/Plan.md`, ORIGINAL);
const r2 = await runApp(w2, [
  { size: [1300, 860], wait: 1200 }, open('Plan.md'), selectPara('Start here'),
  step("window.__folioRun('write-ai')", 800),
  log("({menu:!!document.querySelector('#menu .menu-item')&&document.querySelector('#menu').matches(':popover-open'),toast:document.querySelector('.toast p')?.textContent,action:document.querySelector('.toast .btn')?.textContent})"),
  step("document.querySelector('.toast .btn').click()", 800),
  log("!document.querySelector('#settings-page').hidden"),
  errors,
], {}, 120000);
fs.rmSync(w2.tmp, { recursive: true, force: true });
assert.match(r2.js[0].toast, /Set up the chat/); assert.equal(r2.js[0].action, 'Set up chat'); assert.equal(r2.js[1], true, 'the toast opens Settings');
assert.deepEqual(r2.js[2], []);
console.log('  ok chat not set up leads to Settings');
console.log('AI Writer (in the app): all passed');
