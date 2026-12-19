// Folio Home screen data: tabs, kind filter, search, sort and grouping (pure functions).
import assert from 'node:assert/strict';
import { kindOf, titleOf, homeRows, groupRows, dateBucket, kindCounts } from '../src/renderer/home-core.js';

const items = [
  { path: 'Plan.md', modified: '2026-12-10T10:00:00Z' }, { path: 'Work/Budget.sheet.md', modified: '2026-12-14T10:00:00Z' },
  { path: 'Work/Pitch.slides.md', modified: '2026-12-12T10:00:00Z' }, { path: 'Ideas.board.md', modified: '2026-12-01T10:00:00Z' },
  { path: 'pic.png', modified: '2026-12-15T10:00:00Z' }, { path: 'Work/Notes.md', modified: null },
];
assert.equal(kindOf('a/B.slides.md'), 'slides'); assert.equal(kindOf('x.board.MD'), 'board'); assert.equal(kindOf('x.sheet.md'), 'sheet'); assert.equal(kindOf('x.md'), 'md');
assert.equal(titleOf('Work/Budget.sheet.md'), 'Budget'); assert.equal(titleOf('a/b.txt'), 'b');
let r = homeRows({ items, tab: 'all' });
assert.deepEqual(r.map((x) => x.path), ['Work/Budget.sheet.md', 'Work/Pitch.slides.md', 'Plan.md', 'Ideas.board.md', 'Work/Notes.md'], 'newest first, non-notes dropped, unknown date last');
assert.deepEqual(homeRows({ items, tab: 'all', sort: 'name' }).map((x) => x.title), ['Budget', 'Ideas', 'Notes', 'Pitch', 'Plan']);
assert.deepEqual(homeRows({ items, tab: 'all', kind: 'sheet' }).map((x) => x.path), ['Work/Budget.sheet.md']);
assert.deepEqual(homeRows({ items, tab: 'all', query: 'work pitch' }).map((x) => x.path), ['Work/Pitch.slides.md'], 'every word must match the path');
r = homeRows({ items, tab: 'recent', recents: { 'Plan.md': 5, 'Ideas.board.md': 9, 'gone.md': 99 } });
assert.deepEqual(r.map((x) => x.path), ['Ideas.board.md', 'Plan.md'], 'recent: by opening time, files that are gone left out');
r = homeRows({ items, tab: 'favs', favs: ['Plan.md', 'nope.md'] }); assert.deepEqual(r.map((x) => [x.path, x.fav]), [['Plan.md', true]]);
assert.deepEqual(homeRows({ items: [null, {}, { path: 5 }], tab: 'all' }), []);
const now = Date.parse('2026-12-15T12:00:00'); const day = 86400000;
assert.equal(dateBucket(now - 3600000, now), 'today'); assert.equal(dateBucket(now - day, now), 'yesterday'); assert.equal(dateBucket(now - 4 * day, now), 'week');
assert.equal(dateBucket(now - 20 * day, now), 'month'); assert.equal(dateBucket(now - 90 * day, now), 'older');
const all = homeRows({ items, tab: 'all' });
assert.deepEqual(groupRows(all, 'folder').map((g) => [g.key, g.rows.length]), [['Work', 3], ['', 2]].sort((a, b) => (a[0] === '') - (b[0] === '')), 'folders A to Z, the top folder last');
assert.deepEqual(groupRows(all, 'type').map((g) => g.key), ['md', 'slides', 'board', 'sheet']);
assert.equal(groupRows(all, 'none').length, 1); assert.deepEqual(groupRows([], 'folder'), []);
assert.deepEqual(kindCounts({ items, tab: 'all' }), { all: 5, md: 2, slides: 1, board: 1, sheet: 1 });
console.log('home core\n  ✓ tabs, kind filter, search, sort and grouping');
