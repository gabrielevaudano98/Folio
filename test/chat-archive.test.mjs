// Folio — the conversation archive (#425): summaries and paging from files on disk, search, pin / rename / archive without
// touching the last-activity time, and the real window: pages, search, tabs, drafts kept per conversation.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createChatStore, pageOf } from '../src/main/chat/store.js';
import { workspace, runApp, errors } from './harness.mjs';

let n = 0; const ok = (m) => { n++; console.log('ok', m); };
const conv = (i, extra = {}) => ({ id: `conv-${String(i).padStart(4, '0')}`, title: `Chat number ${i}`, created: 1000 + i, updated: 1000 + i, grants: {}, messages: [{ role: 'user', text: `question ${i} about ${i % 2 ? 'apples' : 'pears'}` }, { role: 'assistant', text: `answer ${i}` }], ...extra });

// 1 the store and paging
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-archive-'));
const dir = path.join(root, '.folio', 'chat'); await fs.mkdir(dir, { recursive: true });
for (let i = 1; i <= 70; i++) await fs.writeFile(path.join(dir, `conv-${String(i).padStart(4, '0')}.json`), JSON.stringify(conv(i)));
await fs.writeFile(path.join(dir, 'broken.json'), '{nope');
const store = createChatStore(() => root);
const all = await store.list();
assert.equal(all.length, 70, 'a damaged file is skipped');
assert.equal(all[0].id, 'conv-0070'); assert.match(all[0].preview, /answer 70/); assert.equal(all[0].count, 2);
let p = pageOf(all, { limit: 30 }); assert.equal(p.items.length, 30); assert.equal(p.total, 70); assert.ok(!('text' in p.items[0]), 'the search text stays in the main process');
assert.equal(pageOf(all, { offset: 60, limit: 30 }).items.length, 10);
assert.equal(pageOf(all, { q: 'APPLES' }).total, 35, 'search looks in the messages, any case');
assert.equal(pageOf(all, { q: 'number 7' }).total, 2, 'and in titles');
ok('the archive lists 70 conversations in pages, skips a damaged file, searches titles and text');
await fs.writeFile(path.join(dir, 'conv-0071.json'), JSON.stringify(conv(71, { project: 'Clients/Zeta' })));
const withProject = await store.list();
assert.equal(withProject.find((c) => c.id === 'conv-0071').project, 'Clients/Zeta', 'the summary carries the project of a conversation');
assert.equal(withProject.find((c) => c.id === 'conv-0001').project, '');
assert.equal(pageOf(withProject, { q: 'zeta' }).total, 1, 'and a search finds a conversation by its project');
await fs.rm(path.join(dir, 'conv-0071.json'));
ok('a conversation bound to a project shows it in the archive and is found by it');

// 2 pin, rename, archive keep the activity time and survive a re-read
const before = (await store.list()).find((c) => c.id === 'conv-0005').updated;
await store.patch('conv-0005', { pinned: true }); await store.patch('conv-0006', { archived: true }); await store.patch('conv-0007', { title: '  Renamed   chat ' });
const after = await store.list();
assert.equal(after.find((c) => c.id === 'conv-0005').updated, before); assert.equal(after.find((c) => c.id === 'conv-0007').title, 'Renamed chat');
p = pageOf(after, {}); assert.equal(p.items[0].id, 'conv-0005', 'pinned first'); assert.equal(p.total, 69); assert.equal(p.archivedCount, 1);
assert.deepEqual(pageOf(after, { archived: true }).items.map((c) => c.id), ['conv-0006']);
await store.patch('conv-0006', { archived: false }); await store.patch('conv-0005', { pinned: false });
const raw = JSON.parse(await fs.readFile(path.join(dir, 'conv-0005.json'), 'utf8')); assert.ok(!('pinned' in raw) && raw.messages.length === 2, 'readable file, flags removed when off');
assert.equal((await store.load('conv-0006')).archived, undefined);
ok('pin, rename and archive change the file but not its last activity; the rest of the conversation is untouched');

// overlapping changes to one conversation both stay
await Promise.all([store.patch('conv-0006', { pinned: true }), store.patch('conv-0006', { archived: true })]);
{ const c = JSON.parse(await fs.readFile(path.join(dir, 'conv-0006.json'), 'utf8')); assert.ok(c.pinned && c.archived); ok('pin and archive at the same time both stay'); }
// a conversation file that is a link is never rewritten
{
  const outside = path.join(root, 'outside.json'); await fs.writeFile(outside, JSON.stringify(conv(99)));
  let linked = true; try { await fs.symlink(outside, path.join(dir, 'conv-0099.json')); } catch (e) { if (e.code !== 'EPERM') throw e; linked = false; }
  if (linked) { await assert.rejects(store.patch('conv-0099', { pinned: true }), /link/); assert.ok(!('pinned' in JSON.parse(await fs.readFile(outside, 'utf8')))); ok('a linked conversation file is not changed'); }
  await fs.rm(path.join(dir, 'conv-0099.json'), { force: true });
}

// day groups of the sidebar
{ const { groupOf } = await import('../src/renderer/chat-groups.js');
  { const now = new Date(2026, 11, 19, 15).getTime(), at = (d, h = 12) => new Date(2026, 11, 19 - d, h).getTime();
    assert.equal(groupOf({ updated: at(0, 1) }, now), 'today'); assert.equal(groupOf({ updated: at(1, 23) }, now), 'yesterday'); assert.equal(groupOf({ updated: at(5) }, now), 'week');
    assert.equal(groupOf({ updated: at(6) }, now), 'week'); assert.equal(groupOf({ updated: at(7) }, now), 'week'); assert.equal(groupOf({ updated: at(20) }, now), 'month'); assert.equal(groupOf({ updated: at(40) }, now), 'older'); assert.equal(groupOf({ updated: at(0), pinned: true }, now), 'pinned'); ok('sidebar groups: pinned, today, yesterday, 7 days, 30 days, older'); } }

// 3 the window
const w = workspace('chat-archive', 47397);
fsSync.mkdirSync(path.join(w.ws, '.folio', 'chat'), { recursive: true });
for (let i = 1; i <= 70; i++) fsSync.writeFileSync(path.join(w.ws, '.folio', 'chat', `conv-${String(i).padStart(4, '0')}.json`), JSON.stringify(conv(i)));
const log = (expr, wait = 300) => ({ js: `(()=>{try{const v=(()=>{${expr}})();return v===undefined?null:v}catch(e){return 'ERR '+e.message}})()`, log: true, wait });
const click = (sel, wait = 600) => ({ js: `document.querySelector(${JSON.stringify(sel)}).click();1`, wait });
const rows = "document.querySelectorAll('.chat-archive-row').length";
const steps = [{ wait: 2500 },
  { js: "document.querySelector('[data-set-mode=chat]').click();1", wait: 1500 },
  { js: "window.__side=!!document.querySelector('.chat-side-list');1", wait: 100 },
  log("return [!!document.querySelector('.chat-side-list'), document.querySelector('#chat').dataset.side, document.querySelector('#chat-history').hidden, [...document.querySelectorAll('.chat-side-group')].map(g=>g.dataset.group)]"),
  log(`return [${rows}, !document.querySelector('.chat-archive-more').hidden, document.querySelector('.chat-archive-row .chat-archive-title').textContent]`),
  click('.chat-archive-more'), log(`return ${rows}`), click('.chat-archive-more'), log(`return [${rows}, document.querySelector('.chat-archive-more').hidden]`),
  { js: "(()=>{const q=document.querySelector('#chat-q');q.value='apples';q.dispatchEvent(new Event('input',{bubbles:true}));return 1})()", wait: 900 },
  log(`return ${rows}`),
  { js: "folio.chat.pin('conv-0001', true).then(()=>1)", wait: 300 }, { js: "folio.chat.archive('conv-0003', true).then(()=>1)", wait: 300 },
  click('[data-tab=archived]', 900), log("return [...document.querySelectorAll('.chat-archive-row')].map(r=>r.dataset.id)"),
  // a draft is kept per conversation: type here, open another, come back
  { js: "(()=>{const q=document.querySelector('#chat-q');q.value='';q.dispatchEvent(new Event('input',{bubbles:true}));return 1})()", wait: 500 },
  click('[data-tab=active]', 900),
  { js: "document.querySelector('.chat-archive-row[data-id=conv-0070] [data-conv]').click();1", wait: 1200 },
  { js: "(()=>{const i=document.querySelector('#chat-input');i.value='my draft in two';i.dispatchEvent(new Event('input',{bubbles:true}));return 1})()", wait: 200 },
  { js: "document.querySelector('.chat-archive-row[data-id=conv-0069] [data-conv]').click();1", wait: 1200 },
  log("return [document.querySelector('#chat-input').value, document.querySelectorAll('.chat-user').length]"),
  { js: "document.querySelector('.chat-archive-row[data-id=conv-0070] [data-conv]').click();1", wait: 1200 },
  log("return document.querySelector('#chat-input').value"),
  errors,
];
const r = await runApp(w, steps);
const [side, first, afterMore, last, found, archivedIds, draft69, draft70, errs] = r.js;
assert.deepEqual(side, [true, 'true', true, ['older']], JSON.stringify(side)); ok('full-screen chat shows the conversation sidebar with day groups, and the popover button is hidden');
assert.deepEqual(first.slice(0, 2), [30, true], r.log.slice(-800)); assert.equal(afterMore, 60); assert.deepEqual(last, [70, true]); ok('the window shows the archive in pages of 30 with "show more"');
assert.equal(found, 30); ok('search narrows the list (35 matches, first page of 30)');
assert.deepEqual(archivedIds, ['conv-0003'], JSON.stringify(archivedIds)); ok('archived conversations are on their own tab');
assert.deepEqual(draft69, ['', 1]); assert.equal(draft70, 'my draft in two'); ok('switching conversations keeps each draft');
assert.deepEqual(errs, []); ok('no errors in the window');
console.log(`\n${n} chat archive checks passed`);
