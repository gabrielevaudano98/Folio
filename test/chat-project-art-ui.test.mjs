// Folio — what a project has produced (#504 phase 5) in the real window: the + menu of a conversation bound to a project lists the
// documents that project's earlier conversations made or changed and that still exist; a click opens one. Nothing extra is stored: the
// list is read from the saved steps. A conversation seeded on disk stands in for earlier work.
import fs from 'node:fs';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { workspace, runApp, errors, log, step } from './harness.mjs';

console.log('\nproject artifacts (in the app)');
const w = workspace('chat-project-art', 47867);
fs.mkdirSync(`${w.ws}/Alpha/.folio`, { recursive: true });
fs.writeFileSync(`${w.ws}/Alpha/.folio/project.json`, JSON.stringify({ version: 1, name: 'Alpha', instructions: '', created: Date.now() }));
fs.writeFileSync(`${w.ws}/Alpha/Made.md`, '# Made\n'); fs.writeFileSync(`${w.ws}/Alpha/Other.md`, '# Other\n');
fs.mkdirSync(`${w.ws}/.folio/chat`, { recursive: true });
const call = (id, name, args) => ({ id, name, args });
const conv = (project, calls, failed = []) => ({ id: crypto.randomUUID(), title: 'Earlier', created: Date.now(), updated: Date.now(), project, messages: [
  { role: 'user', text: 'make things' }, { role: 'assistant', text: 'Done.', toolCalls: calls }, { role: 'tool', results: failed.map((id) => ({ id, name: 'edit_note', text: 'Skipped', isError: true })) }] });
for (const c of [
  conv('Alpha', [call('1', 'create_note', { path: 'Alpha/Made.md', content: '#' }), call('2', 'create_note', { path: 'Alpha/Gone.md', content: '#' }), call('3', 'read_note', { path: 'Alpha/Other.md' }), call('5', 'edit_note', { path: 'Alpha/Other.md', find: 'a', replace: 'b' })], ['5']),
  conv('', [call('4', 'create_note', { path: 'Alpha/Other.md', content: '#' })]),
]) fs.writeFileSync(`${w.ws}/.folio/chat/${c.id}.json`, JSON.stringify(c));
const r = await runApp(w, [
  { size: [1300, 860], wait: 1200 },
  step("document.querySelector('[data-set-mode=chat]').click()", 1200),
  step("document.querySelector('#chat-plus').click()", 500),
  log("document.querySelector('#chat-plus-artifacts').hidden"),
  step("document.querySelector('[data-plus=project]').click()", 300),
  step("document.querySelector('#chat-plus').click()", 700),
  log("[...document.querySelectorAll('[data-plus=art-open]')].map((b)=>b.dataset.path)"),
  log("folio.chat.projectArtifacts('Plain').then((l)=>l.length)"),
  errors,
], {}, 120000);
fs.rmSync(w.tmp, { recursive: true, force: true });
const j = r.js;
assert.equal(j[0], true, 'no project, no list');
assert.deepEqual(j[1], ['Alpha/Made.md'], 'only what this project made, and still exists');
assert.equal(j[2], 0, 'a folder that is not a project has none');
console.log('  ✓ artifacts of a project listed from its saved steps');
console.log('project artifacts (in the app): all passed');
