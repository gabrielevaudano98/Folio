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
    const work = (/The text to work on:\n`+\n([^\n]*)/.exec(last) || [])[1] || '';
    const text = /Task: explain/.test(sys) ? (/LONGEXPLAIN/.test(last) ? Array.from({ length: 80 }, (_, i) => `Line ${i} of a long explanation.`).join('\n') : 'It tells you to begin.') : /Task: continue/.test(sys) ? 'Continued.' : /^alpha/.test(work) ? 'A1\n\nB1' : /wordy/.test((/The text to work on:\n`+\n([^\n]*)/.exec(last) || [])[1] || '') ? 'Start here.' : 'Second one.';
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
fs.rmSync(w.tmp, { recursive: true, force: true });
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

// review follow-up: the AI mark of a failed save, the anchor, a partial selection across paragraphs, a closed tab, the Explain popover
const ORIGINAL3 = '# Plan\n\nStart here, with a long wordy sentence.\n\nKeep alpha\n\nbeta keep\n\nAnchor para.\n\nOther.\n' + 'Filler paragraph.\n\n'.repeat(40) + 'LONGEXPLAIN target paragraph at the end.\n';
const w3 = workspace('write-ai-review', 47733);
fs.writeFileSync(`${w3.ws}/Plan.md`, ORIGINAL3); fs.writeFileSync(`${w3.ws}/Other.md`, '# Other\n\nSome text here.\n');
const edRun = (body) => step(`const ed=document.querySelector('.rich-prose').editor;const find=(t)=>{let at=-1;ed.state.doc.descendants((n,pos)=>{if(at<0&&n.isTextblock&&n.textContent.startsWith(t))at=pos});return at};${body}`, 400);
const r3 = await runApp(w3, [
  { size: [1300, 860], wait: 1200 },
  { js: `folio.chat.config({provider:'openai',model:'fake',openaiBase:'http://127.0.0.1:${port}/v1'}).then(()=>1)`, wait: 300 },
  open('Plan.md'),
  // a failed AI save: the person's later typing is an ordinary save, even with "Let AI edit notes" off now
  selectPara('Start here'), step("window.__folioRun('write-ai')", 600), pickMenu('Rewrite'),
  { failWrites: true, wait: 100 },
  step("document.querySelector('.writer-accept').click()", 1800),
  log("({text:" + tabText + ".slice(0,40),toast:(window.__folioToasts||[]).slice(-1)[0]})"),
  { failWrites: false, wait: 100 },
  { js: "folio.setSettings({allowWrite:false}).then(()=>1)", wait: 300 },
  edRun("ed.view.dispatch(ed.state.tr.insertText('Q',find('Start here')+1))"),
  { js: '0', wait: 1500 },
  log("folio.read('Plan.md').then((t)=>t.split('\\n')[2])"),
  log("({toasts:(window.__folioToasts||[]).length,dirty:document.querySelector('#tabs .tab[data-dirty=\"true\"]')!==null})"),
  { js: "folio.setSettings({allowWrite:true}).then(()=>1)", wait: 300 },
  // a partial selection across two paragraphs: the unselected 'Keep ' and ' keep' stay
  edRun("const a=find('Keep alpha')+1+'Keep '.length,b=find('beta keep')+1+'beta'.length;ed.commands.focus();ed.commands.setTextSelection({from:a,to:b})"),
  step("window.__folioRun('write-ai')", 600), pickMenu('Rewrite'),
  log(panel),
  step("document.querySelector('.writer-accept').click()", 1800),
  log("(()=>{const t=" + tabText + ";return t.slice(t.indexOf('Keep'),t.indexOf('Anchor'))})()"),
  // Continue goes after its paragraph even when a paragraph is inserted right before it while the preview is open
  edRun("ed.commands.focus();ed.commands.setTextSelection(find('Anchor para.')+3)"),
  step("window.__folioRun('write-ai')", 600), pickMenu('Continue writing'),
  edRun("ed.commands.insertContentAt(find('Anchor para.'),{type:'paragraph',content:[{type:'text',text:'New first.'}]})"),
  step("document.querySelector('.writer-accept').click()", 1800),
  log("(()=>{const t=" + tabText + ";return t.slice(t.indexOf('New first.'),t.indexOf('Other.'))})()"),
  // Explain near the bottom of the window stays inside it as the answer grows
  edRun("const p=[...document.querySelectorAll('.rich-prose p')].find((x)=>x.textContent.startsWith('LONGEXPLAIN'));p.scrollIntoView({block:'end'});ed.commands.setTextSelection({from:find('LONGEXPLAIN')+1,to:find('LONGEXPLAIN')+12})"),
  step("window.__folioRun('write-ai')", 600), pickMenu('Explain'),
  { js: '0', wait: 1500 },
  log("(()=>{const p=document.querySelector('.writer-pop');const r=p.getBoundingClientRect();const b=p.querySelector('.writer-body');return {top:r.top>=0,bottom:r.bottom<=innerHeight,scrolls:b.scrollHeight>b.clientHeight,close:p.querySelector('.writer-discard').getBoundingClientRect().bottom<=innerHeight}})()"),
  step("document.querySelector('.writer-pop').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))", 300),
  // closing the active tab while a preview is open leaves nothing behind: the next request works
  selectPara('QStart here'), step("window.__folioRun('write-ai')", 600), pickMenu('Rewrite'),
  step("document.querySelector('#tabs .tab-close[data-close=\"Plan.md\"]').click()", 1200),
  log("({panel:!!document.querySelector('.writer-panel')})"),
  open('Plan.md'), selectPara('QStart here'), step("window.__folioRun('write-ai')", 700), pickMenu('Rewrite'),
  log(panel),
  errors,
], {}, 300000);
server.close(); fs.rmSync(w3.tmp, { recursive: true, force: true });
const k = r3.js; if (process.env.DEBUG_UI) console.log(JSON.stringify(k, null, 1));
assert.match(k[0].text, /Start here\./, 'the accepted answer is in the editor although the save failed'); assert.match(k[0].toast, /disk full/);
assert.equal(k[1], 'QStart here.', 'the later typing was saved, with the answer, by an ordinary save');
assert.equal(k[2].dirty, false, 'with editing off, the person\'s own typing is still saved: it is no AI edit');
assert.equal(k[3].state, 'ready'); assert.match(k[4], /^Keep A1\n\nB1 keep$/m, 'the unselected start of the first paragraph and the unselected end of the last stay');
assert.match(k[5], /^New first\.\n\nAnchor para\.\n\nContinued\.\n\n$/, 'the continuation follows the paragraph it was made for');
assert.deepEqual(k[6], { top: true, bottom: true, scrolls: true, close: true }, 'the Explain popover stays inside the window and its body scrolls');
assert.equal(k[7].panel, false, 'no preview stays behind a closed tab'); assert.equal(k[8].state, 'ready', 'a new request works after the tab was closed');
assert.deepEqual(k[9], [], 'no errors in the window');
console.log('  ok failed AI save, partial selection, anchor, popover in the window, closed tab');
console.log('AI Writer (in the app): all passed');
