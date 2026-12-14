// Merged cells and cell fill in slide tables (#439): `<` joins left, `^` joins up, `{fill=…}` fills; anything else stays text.
import assert from 'node:assert/strict';
import MarkdownIt from 'markdown-it';
import { tablesPlugin } from '../src/renderer/slides-tables.js';
const md = new MarkdownIt().use(tablesPlugin);
const ok = (m) => console.log('  ✓ ' + m);
const cells = (h) => [...h.matchAll(/<t[dh]\b([^>]*)>([\s\S]*?)<\/t[dh]>/g)].map((m) => ({ a: m[1], t: m[2] }));

{ // colspan: the header spans two columns, the joined cell leaves the row
  const h = md.render('| Region | 2025 | < |\n|---|---|---|\n| North | 4 | 5 |');
  const c = cells(h);
  assert.equal(c.length, 5); assert.match(c[1].a, /colspan="2"/); assert.equal(c[1].t, '2025');
  ok('a cell that is only `<` joins the one on its left (colspan)');
}
{ // rowspan, and a 2x2 block
  const h = md.render('| A | B | C |\n|---|---|---|\n| big | < | x |\n| ^ | ^ | y |');
  const c = cells(h);
  assert.equal(c.length, 3 + 2 + 1); assert.match(c[3].a, /colspan="2"/); assert.match(c[3].a, /rowspan="2"/); assert.equal(c[3].t, 'big');
  ok('`^` joins the cell above; a block merges both ways');
}
{ // fill: a hex colour and a palette name; text keeps its other formatting; alignment style survives
  const h = md.render('| A | B |\n|:-:|---|\n| **hi** {fill=#e8f0ff} | ok {fill=green} |');
  const c = cells(h);
  assert.match(c[2].a, /background:#e8f0ff/); assert.match(c[2].a, /text-align:center/); assert.equal(c[2].t, '<strong>hi</strong>');
  assert.match(c[3].a, /background:var\(--content-green-bg\)/); assert.equal(c[3].t, 'ok');
  ok('`{fill=…}` at the end of a cell fills it (hex or palette), other styles stay');
}
{ // nothing is lost: a stray `<` on the first column, `^` on the first row, a bad fill all stay text
  const h = md.render('| ^ | x |\n|---|---|\n| < | y {fill=nope} |');
  const c = cells(h);
  assert.equal(c.length, 4); assert.equal(c[0].t, '^'); assert.equal(c[2].t, '&lt;'); assert.equal(c[3].t, 'y {fill=nope}');
  assert(!c.some((x) => /span|background/.test(x.a)));
  ok('a `<` in the first column, a `^` in the first row and a bad fill stay ordinary text');
}
{ // a span must be a whole rectangle: `A <` over `B ^` is not one, so nothing merges and every marker stays text
  const h = md.render('| A | < |\n|---|---|\n| B | ^ |');
  const c = cells(h);
  assert.equal(c.length, 4); assert(!c.some((x) => /span/.test(x.a)));
  assert.equal(c[1].t, '&lt;'); assert.equal(c[3].t, '^');
  ok('markers that would overlap another cell stay ordinary text');
}
{ // the table text is untouched: the deck joins back to the exact same bytes
  const { splitSlides, joinDeck, parseFrontmatter } = await import('../src/renderer/slides-core.js');
  const text = '---\nmarp: true\n---\n\n# T\n\n::: box #t x=1 y=2 w=300 h=100\n| Region | 2025 | < |\n|---|---|---|\n| N {fill=#e8f0ff} | ^ | ^ |\n:::\n';
  const fm = parseFrontmatter(text); assert.equal(joinDeck(fm.raw, splitSlides(fm.body)), text);
  const h = md.render('| Region | 2025 | < |\n|---|---|---|\n| N {fill=#e8f0ff} | ^ | ^ |'); assert.match(h, /colspan="2"/); assert.match(h, /rowspan="2"/); // the case really holds a merged span
  ok('a deck with merged cells and fills joins back to the same bytes');
}
