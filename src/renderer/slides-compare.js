// Compare two decks slide by slide (#443): the other deck is a file or a version from history. Pure, so it is tested without a screen.
import { parseFrontmatter, splitSlides } from './slides-core.js';

const norm = (s) => String(s).split('\n').map((l) => l.replace(/\s+$/, '')).filter((l, i, a) => l || (a[i - 1] && a[i - 1] !== '')).join('\n').trim();
const titleOf = (s) => ((/^\s*#{1,6}\s+(.+)$/m.exec(s) || [])[1] || '').replace(/[*_`]/g, '').trim();
const words = (s) => new Set(String(s).toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || []);
const similar = (a, b) => { const A = words(a), B = words(b); if (!A.size && !B.size) return String(a).trim() === String(b).trim() ? 1 : 0; let n = 0; for (const w of A) if (B.has(w)) n++; return n / (A.size + B.size - n); };
/** what changed between two versions of one slide: lines gone and lines new, in order */
export function lineChanges(from, to) { // lines in order: a line that only moved counts as gone from one place and new in the other
  const A = String(from).split('\n').filter((l) => l.trim()), B = String(to).split('\n').filter((l) => l.trim());
  let p = 0; while (p < A.length && p < B.length && A[p] === B[p]) p++; // shared head and tail cost nothing, so a one-line edit in a long slide stays cheap
  let q = 0; while (q < A.length - p && q < B.length - p && A[A.length - 1 - q] === B[B.length - 1 - q]) q++;
  const X = A.slice(p, A.length - q), Y = B.slice(p, B.length - q), n = X.length, m = Y.length;
  const removed = [], added = [];
  if (n * m > 1e6) { // very large rewrite: count lines instead of building the table
    const c = new Map(); for (const l of Y) c.set(l, (c.get(l) || 0) + 1);
    for (const l of X) { if (c.get(l) > 0) c.set(l, c.get(l) - 1); else removed.push(l); }
    const d = new Map(); for (const l of X) d.set(l, (d.get(l) || 0) + 1);
    for (const l of Y) { if (d.get(l) > 0) d.set(l, d.get(l) - 1); else added.push(l); }
    return { removed, added };
  }
  const L = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = X[i] === Y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  let i = 0, j = 0;
  while (i < n && j < m) { if (X[i] === Y[j]) { i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) removed.push(X[i++]); else added.push(Y[j++]); }
  while (i < n) removed.push(X[i++]); while (j < m) added.push(Y[j++]);
  return { removed, added };
}
const slidesOf = (text) => splitSlides(parseFrontmatter(String(text ?? '')).body).map(norm);

/** rows for `then` (the other deck: older version or another file) against `now` (the open deck), in the order of `now` with removed slides where they stood.
 *  status: same | changed | moved | added (only in now) | removed (only in then) */
export function compareDecks(thenText, nowText) {
  const A = slidesOf(thenText), B = slidesOf(nowText); const n = A.length, m = B.length;
  // longest common subsequence of identical slides keeps the order; everything between two anchors is paired by title or likeness
  const L = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const rows = []; let i = 0, j = 0;
  const gap = (i2, j2) => {
    const ra = []; for (let k = i; k < i2; k++) ra.push(k); const rb = []; for (let k = j; k < j2; k++) rb.push(k);
    const used = new Set();
    for (const b of rb) {
      let best = -1, score = 0;
      for (const a of ra) { if (used.has(a)) continue; const s = titleOf(A[a]) && titleOf(A[a]) === titleOf(B[b]) ? 0.6 + 0.4 * similar(A[a], B[b]) : similar(A[a], B[b]); if (s > score) { score = s; best = a; } }
      if (best >= 0 && score >= 0.5) { used.add(best); rows.push({ status: 'changed', a: best, b, ...lineChanges(A[best], B[b]) }); } else rows.push({ status: 'added', a: null, b });
    }
    for (const a of ra) if (!used.has(a)) rows.push({ status: 'removed', a, b: null });
  };
  while (i < n && j < m) {
    if (L[i][j] === 0) break; // no identical slide left to anchor on: what remains is paired as one gap
    if (A[i] === B[j]) { rows.push({ status: 'same', a: i, b: j }); i++; j++; continue; }
    // the next identical pair along the LCS path ends this gap
    let i2 = i, j2 = j; while (i2 < n && j2 < m && A[i2] !== B[j2]) { if (L[i2 + 1][j2] >= L[i2][j2 + 1]) i2++; else j2++; }
    gap(i2, j2); i = i2; j = j2;
  }
  gap(n, m);
  // a slide that only moved: identical text removed in one place and added in another
  for (const r of rows) if (r.status === 'removed') { const o = rows.find((x) => x.status === 'added' && B[x.b] === A[r.a]); if (o) { o.status = 'moved'; o.a = r.a; r.status = 'gone'; } }
  const out = rows.filter((r) => r.status !== 'gone').map((r) => ({ ...r, aTitle: r.a != null ? titleOf(A[r.a]) : '', bTitle: r.b != null ? titleOf(B[r.b]) : '' }));
  const count = (s) => out.filter((r) => r.status === s).length;
  return { rows: out, same: count('same'), changed: count('changed'), moved: count('moved'), added: count('added'), removed: count('removed'), identical: out.every((r) => r.status === 'same') };
}
