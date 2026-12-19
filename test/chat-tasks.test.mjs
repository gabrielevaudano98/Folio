// Folio — scheduled chat tasks: the file round-trips, odd content falls back, and "due" follows the local day.
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import * as tasks from '../src/main/chat/tasks.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-tasks-'));
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('  ok', name); };
console.log('\nscheduled tasks');
await t('no file is an empty list', async () => assert.deepEqual(await tasks.load(root), []));
await t('save and load round-trip', async () => {
  const a = tasks.cleanTask({ prompt: '  Summarise yesterday’s notes  ', every: 'weekly' }), b = tasks.cleanTask({ prompt: 'Plan the day', title: 'Morning', last: 1700000000000 });
  await tasks.save(root, [a, b]);
  const raw = JSON.parse(fs.readFileSync(path.join(root, '.folio', 'tasks.json'), 'utf8'));
  assert.equal(raw.version, 1); assert.deepEqual(Object.keys(raw.tasks[0]).sort(), ['every', 'id', 'last', 'prompt', 'title']);
  assert.deepEqual(await tasks.load(root), [a, b]); assert.equal(a.every, 'weekly'); assert.equal(b.every, 'daily'); assert.equal(b.title, 'Morning');
});
await t('odd content falls back and an empty request is dropped', async () => {
  assert.equal(tasks.cleanTask({ prompt: '   ' }), null); assert.equal(tasks.cleanTask(7), null);
  const l = tasks.normalize({ tasks: [{ prompt: 'x', every: 'hourly', last: 'soon', id: 'no' }, { prompt: '' }, null, { prompt: 'y', id: 'same-same-1' }, { prompt: 'z', id: 'same-same-1' }] });
  assert.equal(l.length, 2); assert.equal(l[0].every, 'daily'); assert.equal(l[0].last, 0);
  assert.equal(l[0].id, tasks.normalize({ tasks: [{ prompt: 'x', every: 'hourly' }] })[0].id, 'an entry without a usable id keeps the same one on every load');
  fs.writeFileSync(path.join(root, '.folio', 'tasks.json'), '{nope'); assert.deepEqual(await tasks.load(root), []);
});
await t('at most 30 tasks are kept', () => assert.equal(tasks.normalize({ tasks: Array.from({ length: 40 }, (_, i) => ({ prompt: `p${i}` })) }).length, tasks.MAX_TASKS));
await t('due: new, daily by the local day, weekly after seven days', () => {
  const day = (y, m, d, h = 12) => new Date(y, m, d, h).getTime();
  const daily = { every: 'daily', last: day(2026, 11, 18, 23) }, weekly = { every: 'weekly', last: day(2026, 11, 12) };
  assert.equal(tasks.isDue({ every: 'daily', last: 0 }), true);
  assert.equal(tasks.isDue(daily, day(2026, 11, 18, 23)), false); assert.equal(tasks.isDue(daily, day(2026, 11, 19, 1)), true);
  assert.equal(tasks.isDue(weekly, day(2026, 11, 18)), false); assert.equal(tasks.isDue(weekly, day(2026, 11, 19)), true);
});
console.log(`${n} scheduled-task checks passed`);
