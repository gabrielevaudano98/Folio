// Folio — projects: a folder with .folio/project.json; convert, edit, convert back; the tree flags it; notes untouched.
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import * as projects from '../src/main/projects.js';
import { createNotes } from '../src/main/notes.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-projects-'));
fs.mkdirSync(path.join(root, 'Alpha')); fs.mkdirSync(path.join(root, 'Plain'));
fs.writeFileSync(path.join(root, 'Alpha', 'n.md'), '# n\n'); fs.writeFileSync(path.join(root, 'Plain', 'p.md'), '# p\n');
const Alpha = path.join(root, 'Alpha');
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('  ok', name); };
console.log('\nprojects');
await t('a plain folder is not a project', async () => { assert.equal(await projects.read(Alpha), null); assert.equal(await projects.isProject(Alpha), false); });
await t('convert writes .folio/project.json and keeps the notes', async () => {
  const p = await projects.create(Alpha, { name: '  Alpha plan ', instructions: 'Answer briefly.' });
  assert.equal(p.name, 'Alpha plan'); assert.equal(p.version, 1);
  const raw = JSON.parse(fs.readFileSync(path.join(Alpha, '.folio', 'project.json'), 'utf8'));
  assert.deepEqual(Object.keys(raw).sort(), ['created', 'instructions', 'name', 'version']);
  assert.deepEqual(await projects.read(Alpha), p); assert.equal(fs.readFileSync(path.join(Alpha, 'n.md'), 'utf8'), '# n\n');
  await assert.rejects(projects.create(Alpha), /already a project/);
});
await t('update changes only what is given', async () => {
  const p = await projects.update(Alpha, { instructions: 'Use Italian.' });
  assert.equal(p.instructions, 'Use Italian.'); assert.equal(p.name, 'Alpha plan');
  await assert.rejects(projects.update(path.join(root, 'Plain'), {}), /not a project/);
});
await t('a broken or odd file reads as a plain folder or falls back to defaults', async () => {
  const B = path.join(root, 'Plain'); fs.mkdirSync(path.join(B, '.folio'));
  fs.writeFileSync(path.join(B, '.folio', 'project.json'), '{nope'); assert.equal(await projects.read(B), null);
  fs.writeFileSync(path.join(B, '.folio', 'project.json'), '{"name":7,"instructions":[],"extra":1}');
  assert.deepEqual(await projects.read(B), { version: 1, name: 'Plain', instructions: '', created: 0 });
  fs.rmSync(path.join(B, '.folio'), { recursive: true });
});
await t('the tree flags projects and hides the dot folder', async () => {
  const notes = createNotes(() => root);
  const tree = await notes.tree();
  const a = tree.find((x) => x.name === 'Alpha'), b = tree.find((x) => x.name === 'Plain');
  assert.equal(a.project, true); assert.equal(b.project, undefined);
  assert.deepEqual(a.children.map((c) => c.name), ['n.md']);
});
await t('convert back removes only the project file and an empty .folio', async () => {
  await projects.remove(Alpha);
  assert.equal(fs.existsSync(path.join(Alpha, '.folio')), false); assert.equal(fs.existsSync(path.join(Alpha, 'n.md')), true);
  await assert.rejects(projects.remove(Alpha), /not a project/);
  await projects.create(Alpha); fs.writeFileSync(path.join(Alpha, '.folio', 'other.json'), '{}');
  await projects.remove(Alpha); assert.equal(fs.existsSync(path.join(Alpha, '.folio', 'other.json')), true);
});
fs.rmSync(root, { recursive: true, force: true });
console.log(`\n${n} project checks passed`);
