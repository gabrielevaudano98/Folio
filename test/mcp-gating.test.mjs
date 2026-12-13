// MCP gating: without the app or without write permission, the matching tools are not offered at all; the server
// advertises the same version as package.json; every slide tool has a handler.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { buildServer, TOOLS, SERVER_INFO } from '../src/main/mcp-tools.js';
import { SLIDE_TOOLS } from '../src/main/mcp-slides.js';
import os from 'node:os';
import path from 'node:path';
import { lockedTarget, assertUnlocked, isLockedPage, readLockedPages, lockPathArgs } from '../src/main/locks.js';

let n = 0; const ok = (m) => { n++; console.log('  ✓', m); };
console.log('\nmcp gating');
const names = async (caps) => {
  const server = buildServer({ capabilities: () => caps, call: async () => 'x' });
  const [a, b] = InMemoryTransport.createLinkedPair(); const client = new Client({ name: 't', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  const list = (await client.listTools()).tools.map((t) => t.name); await client.close(); return list.sort();
};
const all = await names({ app: true, write: true });
const readOnly = await names({ app: true, write: false });
const noApp = await names({ app: false, write: true });
assert.equal(all.length, TOOLS.length);
assert.deepEqual(readOnly, TOOLS.filter((t) => !t.write).map((t) => t.name).sort());
assert(readOnly.length > 0 && readOnly.length < all.length);
for (const t of TOOLS.filter((x) => x.write)) assert(!readOnly.includes(t.name), `${t.name} is offered without write permission`);
ok('read-only access offers no tool that writes');
assert.deepEqual(noApp, TOOLS.filter((t) => !t.appOnly).map((t) => t.name).sort());
for (const t of TOOLS.filter((x) => x.appOnly)) assert(!noApp.includes(t.name), `${t.name} is offered without the app`);
ok('without the app open, the app-only tools are not offered');

assert.equal(SERVER_INFO.version, JSON.parse(fs.readFileSync('package.json', 'utf8')).version);
ok('the server reports the version in package.json');

assert(SLIDE_TOOLS.length > 0 && SLIDE_TOOLS.every((t) => TOOLS.includes(t)), 'every slide tool is registered');
const dup = TOOLS.map((t) => t.name).filter((x, i, arr) => arr.indexOf(x) !== i);
assert.deepEqual(dup, [], 'tool names are unique');
ok('slide tools are registered and tool names are unique');
const locks = { '/ws/a': { 'pages/x.md': true }, 'pages/y.md': true };
assert.equal(lockedTarget(locks, '/ws/a', 'pages/x.md'), 'pages/x.md');
assert.equal(lockedTarget(locks, '/ws/a', 'pages'), 'pages/x.md', 'moving a folder that holds a locked page is refused');
assert.equal(lockedTarget(locks, '/ws/a', 'pages/x.md.bak'), null);
assert.equal(lockedTarget(locks, '/ws/b', 'pages/x.md'), null, 'a lock in one folder does not lock the same path in another');
assert.equal(lockedTarget(locks, '/ws/a', 'pages/y.md'), null, 'an old flat entry locks nothing');
assert.equal(lockedTarget(locks, '/ws/a', null), null);
assert.equal(lockedTarget(locks, '/ws/a', 'Pages/X.md', { fold: true }), 'pages/x.md', 'case is ignored on macOS and Windows');
assert.equal(lockedTarget(locks, '/ws/a', 'Pages/X.md', { fold: false }), null);
assert.equal(isLockedPage(locks, '/ws/a', 'PAGES/x.md', { fold: true }), true); assert.equal(isLockedPage(locks, '/ws/a', 'pages', { fold: true }), false);
const fakeNotes = { resolve: (p) => '/ws/a/' + p, relOf: (abs) => abs.slice('/ws/a/'.length) };
assert.throws(() => assertUnlocked({ write: true }, { path: 'pages/x.md' }, { notes: fakeNotes, lockedPages: locks, workspace: '/ws/a' }), /locked in Folio/);
const T = (n) => TOOLS.find((t) => t.name === n); const gate = (n, args) => () => assertUnlocked(T(n), args, { notes: fakeNotes, lockedPages: locks, workspace: '/ws/a' });
assert.throws(gate('move_note', { from: 'pages', to: 'elsewhere' }), /locked/, 'moving a folder that holds a locked page is refused');
assert.throws(gate('move_note', { from: 'free.md', to: 'pages/x.md' }), /locked/, 'a move cannot land on a locked page');
assert.throws(gate('add_shape', { path: 'pages/x.md', id: 'n1' }), /locked/);
assert.doesNotThrow(gate('connect', { path: 'free.board.md', from: 'pages', to: 'pages/x.md' }), 'a board shape id that matches a locked folder is not a path');
assert.doesNotThrow(gate('rewrite_links', { path: 'deck.slides.md', from: 'pages/x.md', to: 'other.md' }), 'a link target in a deck is not the file written');
// every write tool names the file it changes in an argument the gate checks (a new tool cannot slip past the lock)
for (const t of TOOLS.filter((x) => x.write && x.name !== 'finish_ai_request')) for (const k of lockPathArgs(t)) assert(k in t.input, `${t.name}: the lock gate checks "${k}", which the tool does not take`);
assert.doesNotThrow(() => assertUnlocked({ write: false }, { path: 'pages/x.md' }, { notes: fakeNotes, lockedPages: locks, workspace: '/ws/a' }));
ok('locked pages are kept per workspace folder and refuse MCP writes to the page or its folder');
{
  // the settings file: missing = no locks yet; unreadable or corrupt = refuse (a write must not slip through unlocked)
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-locks-')); const f = path.join(d, 'settings.json');
  assert.deepEqual(readLockedPages(f), {});
  fs.writeFileSync(f, '{ not json'); assert.throws(() => readLockedPages(f));
  for (const bad of ['{ "lockedPages": null }', '{ "lockedPages": [] }', '{ "lockedPages": { "/ws": null } }', '{ "lockedPages": { "/ws": { "a.md": "yes" } } }', '[]']) { fs.writeFileSync(f, bad); assert.throws(() => readLockedPages(f), bad); }
  fs.writeFileSync(f, '{}'); assert.deepEqual(readLockedPages(f), {});
  fs.writeFileSync(f, JSON.stringify({ lockedPages: { '/ws': { 'a.md': true } } })); assert.deepEqual(readLockedPages(f), { '/ws': { 'a.md': true } });
  fs.rmSync(d, { recursive: true, force: true });
  ok('a missing settings.json means no locks; a corrupt one throws so the write is refused');
}
{
  const { PROFILES, profileFilter } = await import('../src/main/mcp-tools.js');
  const withProfile = async (profile, caps = { app: true, write: true }) => {
    const server = buildServer({ capabilities: () => caps, call: async () => 'x' }, { profile });
    const [a, b] = InMemoryTransport.createLinkedPair(); const client = new Client({ name: 't', version: '0' });
    await Promise.all([server.connect(a), client.connect(b)]);
    const list = (await client.listTools()).tools.map((t) => t.name); await client.close(); return list.sort();
  };
  assert.deepEqual(await withProfile(undefined), all); assert.deepEqual(await withProfile('full'), all);
  assert.deepEqual(await withProfile('read-only'), readOnly);
  const author = await withProfile('diagram-author');
  assert(author.includes('apply_board_ops') && author.includes('checkpoint') && author.includes('read_note'));
  assert(!author.includes('write_note') && !author.includes('get_sheet_values') && !author.includes('add_object') && !author.includes('set_cells') && [...author].every((n) => TOOLS.some((t) => t.name === n)) && author.length < all.length);
  const authorRo = await withProfile('diagram-author', { app: true, write: false });
  assert(!authorRo.includes('apply_board_ops') && authorRo.includes('get_board'), 'a profile never widens the write setting');
  assert.throws(() => profileFilter('nope'), /Unknown MCP profile "nope"/);
  assert.throws(() => profileFilter('constructor'), /Unknown MCP profile/);
  assert.deepEqual(Object.keys(PROFILES), ['full', 'read-only', 'diagram-author']);
  ok('profiles narrow the tool list, never widen it, and an unknown name is refused');
  for (const t of ['set_layer', 'set_rules', 'create_board']) assert(author.includes(t) && !readOnly.includes(t) && all.includes(t), `${t} is a board write tool: in full and diagram-author, not read-only`);
  assert(readOnly.includes('get_board_rules') && author.includes('get_board_rules'), 'get_board_rules reads only');
  const prompts = async (profile, caps = { app: true, write: true }) => {
    const server = buildServer({ capabilities: () => caps, call: async () => 'x' }, { profile });
    const [a, b] = InMemoryTransport.createLinkedPair(); const client = new Client({ name: 't', version: '0' });
    await Promise.all([server.connect(a), client.connect(b)]);
    const names = client.getServerCapabilities()?.prompts ? (await client.listPrompts()).prompts.map((p) => p.name) : []; // no capability: the server offers no prompts, and any other error fails the test
    const got = names.includes('diagram_this_repository') ? await client.getPrompt({ name: 'diagram_this_repository', arguments: { path: 'Arch.board.md' } }) : null;
    await client.close(); return { names, text: got?.messages[0].content.text };
  };
  const pr = await prompts(undefined);
  assert(pr.names.includes('diagram_this_repository') && pr.names.includes('review_architecture') && /Arch\.board\.md/.test(pr.text) && /merge|same ids/.test(pr.text), 'board prompts, with "Diagram this repository" merging by id');
  assert.equal((await prompts(undefined, { app: true, write: false })).names.length, 0, 'no prompts when the AI may not write');
  assert.equal((await prompts('read-only')).names.length, 0);
  ok('board prompts are offered with write access and name the board tools');
}
console.log(`\n${n} mcp gating checks passed`);
