// Folio — the Home screen's data (pure, no DOM): which files to list, in which tab, filtered, sorted and grouped.
// The window (home.js) draws it; app.js feeds it the folder's files, the recents store and the favourites.
export const KINDS = ['md', 'slides', 'board', 'sheet'];
export const TABS = ['recent', 'favs', 'all'];
export const GROUPS = ['none', 'folder', 'date', 'type'];
const NOTE = /\.(md|markdown|mdx|txt)$/i;

/** the kind of a file: Doc (md), Slides, Board or Sheet, from its name alone */
export const kindOf = (p) => { const m = /\.(slides|board|sheet)\.md$/i.exec(p || ''); return m ? m[1].toLowerCase() : 'md'; };
export const dirOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
export const titleOf = (p) => p.split('/').pop().replace(/\.(slides|board|sheet)\.md$/i, '').replace(/\.(md|markdown|mdx|txt)$/i, '');

/**
 * items: [{ path, modified (ISO string or null) }] (the folder's files), recents: { path: openedMs }, favs: [path].
 * Returns the rows of one tab, after the kind filter and the search: [{ path, title, dir, kind, time, fav }].
 * Recent is ordered by when the file was opened, the others by when it was changed (newest first), or by name.
 */
export function homeRows({ items = [], recents = {}, favs = [], tab = 'recent', kind = 'all', query = '', sort = 'date' } = {}) {
  const favSet = new Set(favs); const q = String(query).toLowerCase().split(/\s+/).filter(Boolean);
  const rows = [];
  for (const it of items) {
    const p = it?.path; if (typeof p !== 'string' || !NOTE.test(p)) continue;
    if (tab === 'recent' && !(p in recents)) continue;
    if (tab === 'favs' && !favSet.has(p)) continue;
    const k = kindOf(p); if (kind !== 'all' && k !== kind) continue;
    const hay = p.toLowerCase(); if (!q.every((w) => hay.includes(w))) continue;
    const mod = Date.parse(it.modified); const time = tab === 'recent' ? recents[p] : Number.isFinite(mod) ? mod : 0;
    rows.push({ path: p, title: titleOf(p), dir: dirOf(p), kind: k, time, fav: favSet.has(p) });
  }
  const byName = (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' }) || a.path.localeCompare(b.path);
  rows.sort(sort === 'name' ? byName : (a, b) => b.time - a.time || byName(a, b));
  return rows;
}

/** the date bucket of a time: today, yesterday, week (last 7 days), month (last 30 days) or older */
export function dateBucket(t, now = Date.now()) {
  const d0 = new Date(now); d0.setHours(0, 0, 0, 0); const day = 86400000; const start = d0.getTime();
  if (t >= start) return 'today'; if (t >= start - day) return 'yesterday'; if (t >= start - 6 * day) return 'week'; if (t >= start - 29 * day) return 'month'; return 'older';
}

/** rows → [{ key, rows }] by 'none' (one group), 'folder', 'date' (buckets, in order) or 'type'; row order inside a group is kept */
export function groupRows(rows, by = 'none', now = Date.now()) {
  if (by === 'none' || !GROUPS.includes(by)) return rows.length ? [{ key: '', rows }] : [];
  const keyOf = by === 'folder' ? (r) => r.dir : by === 'type' ? (r) => r.kind : (r) => dateBucket(r.time, now);
  const map = new Map(); for (const r of rows) { const k = keyOf(r); if (!map.has(k)) map.set(k, []); map.get(k).push(r); }
  const order = by === 'date' ? ['today', 'yesterday', 'week', 'month', 'older'] : by === 'type' ? KINDS : null;
  const keys = [...map.keys()]; if (order) keys.sort((a, b) => order.indexOf(a) - order.indexOf(b)); else keys.sort((a, b) => (a === '') - (b === '') || a.localeCompare(b, undefined, { numeric: true }));
  return keys.map((key) => ({ key, rows: map.get(key) }));
}

/** how many files of each kind a tab holds before the kind filter (for the chips' counts) */
export function kindCounts(args) { const out = { all: 0, md: 0, slides: 0, board: 0, sheet: 0 }; for (const r of homeRows({ ...args, kind: 'all' })) { out.all++; out[r.kind]++; } return out; }
