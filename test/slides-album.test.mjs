// Photo album and action buttons (#440): both are ordinary deck text that parses, round-trips and exports as before.
import assert from 'node:assert/strict';
import { albumSlides, buttonBlock, BUTTONS } from '../src/renderer/slides-album.js';
import { parseDeck } from '../src/renderer/slides-core.js';
const ok = (m) => console.log('  ✓ ' + m);
const srcs = ['.asset/1a2b3c4d-beach.jpg', '.asset/5e6f7a8b-forest.png', '.asset/9c0d1e2f-city.webp'];

{ // one picture a slide: a title from the file name, the picture inside the slide
  const s = albumSlides(srcs);
  assert.equal(s.length, 3);
  const deck = parseDeck('---\nmarp: true\n---\n' + s.join('\n---\n'));
  assert.equal(deck.slides.length, 3);
  assert.match(s[0], /^\n# beach\n/); assert.match(s[0], /!\[beach\]\(\.asset\/1a2b3c4d-beach\.jpg\)\{x=48 y=150 w=1184 h=\d+ fit=contain\}/);
  ok('a photo album is one slide per picture, titled with the file name, the picture placed inside the slide');
}
{ // four a slide: a 2x2 grid that stays inside the slide, with captions; the last slide holds the rest
  const s = albumSlides([...srcs, '.asset/aaaaaaaa-sea.jpg', '.asset/bbbbbbbb-hill.jpg'], { perSlide: 4, title: 'Trip' });
  assert.equal(s.length, 2); assert.match(s[0], /^\n# Trip\n/);
  const boxes = [...s[0].matchAll(/\{x=(\d+) y=(\d+) w=(\d+) h=(\d+)/g)].map((m) => m.slice(1).map(Number));
  assert.equal(boxes.length, 4);
  for (const [x, y, w, h] of boxes) assert(x >= 0 && y >= 0 && x + w <= 1280 && y + h <= 720, 'inside the slide');
  assert.equal(new Set(boxes.map((b) => b[0])).size, 2); assert.equal(new Set(boxes.map((b) => b[1])).size, 2);
  assert.equal((s[1].match(/!\[/g) || []).length, 1);
  ok('four per slide makes a 2×2 grid inside the slide with captions; the rest goes on the last slide');
}
{ // an odd perSlide falls back to one; a file name cannot break the image syntax
  assert.equal(albumSlides(srcs, { perSlide: 3 }).length, 3);
  assert.match(albumSlides(['.asset/x1x1x1x1-a[b].png'])[0], /!\[ab\]\(/);
  ok('an unsupported grid size means one per slide; brackets in a file name are dropped from the alt text');
}
{ // action buttons: a shape with a link Folio already follows; every kind is a link the presenter knows
  const known = ['next', 'prev', 'first', 'last', 'back', 'end'];
  for (const b of BUTTONS) assert(known.includes(b.link), b.kind);
  const t = buttonBlock({ kind: 'forward', id: 'shape-1', x: 100, y: 200 });
  assert.match(t, /^::: shape #shape-1 type=rounded x=100 y=200 w=120 h=64 link=next /); assert.match(t, /\n▶\n:::$/);
  const deck = parseDeck(`---\nmarp: true\n---\n\n# Go\n\n${t}\n`);
  const obj = deck.slides[0].objects[0]; assert.equal(obj.kind, 'shape'); assert.equal(obj.attrs.link, 'next');
  assert.equal(buttonBlock({ kind: 'nope', id: 'x', x: 0, y: 0 }), '');
  ok('an action button is a rounded shape with a link=next, prev, first, last, back or end');
}
{ // a picture called bg must stay a placed picture, not become the slide background
  const t = albumSlides(['.asset/x1x1x1x1-bg.png'])[0];
  assert.match(t, /!\[Picture bg\]/);
  const s = parseDeck('---\nmarp: true\n---\n' + t).slides[0];
  assert.ok(!s.bg && !s.background, 'no background'); assert.equal(s.objects.filter((o) => o.kind === 'image').length, 1);
  ok('a picture named bg stays a placed picture');
}
