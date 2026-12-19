// Folio — remote MCP servers in Settings → AI (#504 phase 7) in the real window: an http address is refused, an https address
// on this computer is added but never contacted (Folio only reaches public addresses), a server can be switched off and removed.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { workspace, runApp, errors, log, step } from './harness.mjs';

console.log('\nremote MCP servers in Settings (in the app)');
const w = workspace('chat-mcp', 47865);
const add = (name, url) => step(`document.querySelector('#cs-mcp-name').value=${JSON.stringify(name)};document.querySelector('#cs-mcp-url').value=${JSON.stringify(url)};document.querySelector('#cs-mcp-add').click()`, 700);
const yes = step("document.querySelector('#sheet-prompt [data-yes]').click()", 1500);
const rows = "[...document.querySelectorAll('#set-chat .chat-server .row-sub')].map((t)=>t.textContent)";
const r = await runApp(w, [
  { size: [1300, 860], wait: 1200 },
  step("window.__folioRun('settings')", 2000),
  log("document.querySelectorAll('#set-chat .chat-server').length"),
  add('Bad', 'http://example.com/mcp'), yes,
  log("document.querySelector('#cs-mcp-status').textContent"),
  add('Local', 'https://localhost/mcp'), yes,
  log(rows),
  log("folio.chat.state().then((s)=>s.config.mcpServers.map((x)=>[x.name,x.url,x.enabled]))"),
  step("document.querySelector('#set-tab-ai').click()", 400),
  step("document.querySelector('#set-chat [data-mcp-token-open]').click();const q=document.querySelector('[data-mcp-token]');window.__ae=[document.activeElement===q,q.offsetParent!==null,getComputedStyle(q.closest('form')).display,document.hasFocus()].join()", 300),
  log("({open:!document.querySelector('.chat-server-token').hidden,type:document.querySelector('[data-mcp-token]').type,expanded:document.querySelector('[data-mcp-token-open]').getAttribute('aria-expanded'),focus:window.__ae})"),
  step("const i=document.querySelector('[data-mcp-token]');i.value='abc123-secret';document.querySelector('.chat-server-token').requestSubmit()", 1200),
  log("({shown:document.body.textContent.includes('abc123-secret')||[...document.querySelectorAll('input')].some((i)=>i.value.includes('abc123-secret'))})"),
  log("Promise.all([folio.chat.state(),folio.chat.mcp()]).then((r)=>JSON.stringify(r).includes('abc123-secret'))"),
  step("document.querySelector('#set-chat [data-mcp-on]').click()", 800),
  log(rows),
  step("document.querySelector('#set-chat [data-mcp-del]').click()", 800),
  log("document.querySelectorAll('#set-chat .chat-server').length"),
  log("folio.chat.state().then((s)=>s.config.mcpServers.length)"),
  errors,
], {}, 120000);
fs.rmSync(w.tmp, { recursive: true, force: true });
const j = r.js;
assert.equal(j[0], 0, 'no server at first');
assert.match(j[1], /https/, 'an http address is refused with the reason');
assert.equal(j[2].length, 1); assert.match(j[2][0], /localhost/); assert.match(j[2][0], /private/i, 'a private address is never contacted, and the row says so');
assert.deepEqual(j[3], [['Local', 'https://localhost/mcp', true]], 'the server is saved');
assert.equal(j[4].open, true); assert.equal(j[4].type, 'password', 'the token is typed into a hidden field'); assert.equal(j[4].expanded, 'true'); assert.match(j[4].focus, /^true,true/, 'the field is focused');
assert.equal(j[5].shown, false, 'the token is never written in the page'); assert.equal(j[6], false, 'and never comes back from the main process');
assert.match(j[7][0], /off/i, 'switching it off is shown');
assert.equal(j[8], 0, 'removing it empties the list'); assert.equal(j[9], 0);
console.log('  ✓ http refused, private address not contacted, off, remove');
console.log('remote MCP servers in Settings (in the app): all passed');
