// Folio — what a note, deck, board or table looks like in one glance, for the cards the chat shows under a step that
// made or changed it (#426). Pure text in, a few plain lines out: nothing is rendered, fetched or run, so a card is
// always safe and fast. Pictures and PDFs get a card with no lines.
export const KINDS = ['note', 'slides', 'board', 'sheet', 'image', 'pdf', 'file'];

export const kindOf = (p) => /\.slides\.md$/i.test(p) ? 'slides' : /\.board\.md$/i.test(p) ? 'board' : /\.sheet\.md$/i.test(p) ? 'sheet'
  : /\.(md|markdown|mdx|txt)$/i.test(p) ? 'note' : /\.(png|jpe?g|gif|webp|svg)$/i.test(p) ? 'image' : /\.pdf$/i.test(p) ? 'pdf' : 'file';

const clip = (s, n = 110) => { const t = String(s).replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const plain = (s) => clip(String(s).slice(0, 600).replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^\s*(#{1,6}\s+|>\s*|[*+-]\s+|\d+[.)]\s+)+/, '').replace(/[*_`~]/g, ''));
/** front matter and hidden text (HTML comments, also over several lines, and %%…%%) left out, wherever they start */
const hide = (text, open, closes, dropOpen = false) => { // paired spans only; an unclosed opener stays as text, or (HTML comments cut by the read limit) drops the rest
  let out = '', at = 0; const next = closes.map(() => -2); // each closer's next position, searched forward only
  for (;;) {
    const i = text.indexOf(open, at); if (i < 0) return out + text.slice(at);
    let best = -1, len = 0;
    closes.forEach((c, n) => { if (next[n] !== -1 && next[n] < i + open.length) next[n] = text.indexOf(c, i + open.length); if (next[n] >= 0 && (best < 0 || next[n] < best)) { best = next[n]; len = c.length; } });
    if (best < 0) return out + (dropOpen ? text.slice(at, i) : text.slice(at));
    out += text.slice(at, i); at = best + len;
  }
};
const body = (text) => hide(String(text ?? '').replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/, ''), '<!--', ['-->', '--!>'], true).split(/\r?\n/).map((l) => hide(l, '%%', ['%%']));
const MAX = 4;

/** { kind, title, lines, count } for a document's text; `count` is the slides, rows or lines when that is useful */
export function preview(p, text) {
  const kind = kindOf(p), ls = body(text);
  if (kind === 'slides') {
    const slides = [];
    let cur = [];
    let fence = '';
    for (const l of ls) {
      const m = /^\s*(`{3,}|~{3,})/.exec(l);
      if (m) {
        if (!fence) fence = m[1][0];
        else if (m[1][0] === fence) fence = '';
      }
      if (!fence && /^(---|\*\*\*|___)\s*$/.test(l)) {
        slides.push(cur);
        cur = [];
      } else cur.push(l);
    }
    slides.push(cur);
    const live = slides.filter((s) => s.some((l) => l.trim()));
    const head = (s) => { const h = s.find((l) => /^#{1,3}\s/.test(l)); return plain(h || s.find((l) => l.trim()) || ''); };
    return { kind, title: live[0] ? head(live[0]) : '', lines: live.slice(0, MAX).map((s, i) => `${i + 1}. ${head(s)}`), count: live.length };
  }
  if (kind === 'sheet') {
    const rows = ls.filter((l) => /^\s*\|/.test(l) && !/^\s*\|[\s:|-]+\|?\s*$/.test(l));
    return { kind, title: '', lines: rows.slice(0, MAX).map((r) => clip(r.replace(/^\s*\||\|\s*$/g, '').split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, '|').trim()).join(' · '))), count: rows.length };
  }
  if (kind === 'board') {
    const f = ls.findIndex((l) => /^(`{3,}|~{3,})\s*(board|mermaid|plantuml)\b/i.test(l)); const inner = f < 0 ? ls : ls.slice(f + 1).filter((l) => !/^(`{3,}|~{3,})/.test(l));
    return { kind, title: '', lines: inner.filter((l) => l.trim()).slice(0, MAX).map((l) => clip(l)), count: inner.filter((l) => l.trim()).length };
  }
  if (kind === 'note') {
    const h = ls.find((l) => /^#{1,6}\s/.test(l));
    const rest = ls.filter((l) => l.trim() && !/^\s*([-*_])(\s*\1){2,}\s*$/.test(l) && l !== h && !/^#{1,6}\s/.test(l) && !/^(`{3,}|~{3,})/.test(l));
    return { kind, title: h ? plain(h) : '', lines: rest.map(plain).filter(Boolean).slice(0, MAX), count: ls.filter((l) => l.trim()).length };
  }
  return { kind, title: '', lines: [], count: 0 };
}
