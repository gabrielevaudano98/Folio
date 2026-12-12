// Exports follow the Read view's rule for web images (#380): nothing is fetched unless the person allowed it for the note,
// allowed pictures are embedded, others keep only their link, and the exported files cannot call out on their own.
import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http';
import { workspace, runApp, open, step, log, errors } from './harness.mjs';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');
const hits = new Map(); const hit = (k) => hits.get(k) || 0;
const server = http.createServer((q, s) => {
  hits.set(q.url, hit(q.url) + 1);
  s.writeHead(200, { 'content-type': 'image/png', 'content-length': PNG.length }); s.end(PNG);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const note = `# Trip\n\n![tracker](${base}/pixel.png)\n\n<p style="background-image:URL(${base}/bg.png)">styled</p>\n\n<img alt="set" srcset="${base}/set.png 1x">\n\n<img alt="share" src="//fileserver/share/pic.png">\n\nText.\n`;
const preview = step("document.querySelector('#view-switch [data-view=\"preview\"]').click()", 900);
const edit = step("document.querySelector('#view-switch [data-view=\"edit\"]').click()", 1500); // exports from the editor render the page afresh (the Read view has already resolved local and candidate-list pictures)
const exportAll = [step("window.__folioRun('export-pdf')", 3000), step("window.__folioRun('export-html')", 1500), step("window.__folioRun('export-docx')", 3000)];
const toasts = log("(window.__folioToasts || []).slice(-3)", 300);
const docxHasPicture = (file) => fs.readFileSync(file).includes(Buffer.from('word/media/'));
console.log('\nexports and web images');

// 1. not allowed: no export contacts the server, the HTML keeps only the link and carries a policy, Word keeps the alt text
{
  const w = workspace('export-remote', 47604);
  fs.writeFileSync(path.join(w.ws, 'Trip.md'), note);
  const r = await runApp(w, [{ size: [1300, 800], wait: 1200 }, open('Trip.md'), preview, edit, ...exportAll, toasts, errors], { FOLIO_TEST_LOOPBACK: '1' });
  const [said, errs] = r.js.slice(-2);
  assert.equal([...hits.values()].reduce((a, b) => a + b, 0), 0, `an export contacted the image server: ${JSON.stringify([...hits])}`); console.log('  ✓ PDF, HTML and Word exports fetch no web image the person has not allowed');
  const html = fs.readFileSync(path.join(w.out, 'Trip.html'), 'utf8');
  assert(!new RegExp(`\\ssrc="${base}|url\\(${base}`).test(html), 'a web address is still a picture source in the HTML');
  assert.match(html, new RegExp(`<a href="${base}/pixel.png" class="remote-omitted">tracker \\(${base}/pixel.png\\)</a>`)); console.log('  ✓ the exported HTML keeps the picture as a link, not as a source');
  assert.match(html, /http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' data: file:/); console.log('  ✓ the exported HTML carries a policy that only allows embedded or local pictures');
  assert(fs.existsSync(path.join(w.out, 'Trip.pdf')) && fs.existsSync(path.join(w.out, 'Trip.docx')), fs.readdirSync(w.out).join());
  assert(!docxHasPicture(path.join(w.out, 'Trip.docx')), 'Word embedded a picture it was not allowed to fetch');
  assert.match(html, /<a href="\/\/fileserver\/share\/pic.png" class="remote-omitted">share/); assert.match(html, new RegExp(`<a href="${base}/set.png" class="remote-omitted">set`)); console.log('  ✓ a network-share address and a picture given only as a candidate list are left out as links too');
  assert.deepEqual(said.map((t) => (t.match(/(One|\d+) pictures?(?: or media files?)? from outside/) || [])[1]), ['3', '3', 'One'], JSON.stringify(said)); assert.match(said[2], /its description is kept/); // Word keeps the alt text, not a link console.log('  ✓ each export says how many pictures were left out');
  assert.deepEqual(errs, [], JSON.stringify(errs));
}

// 2. allowed for the note: the picture is fetched once through the guard and embedded everywhere; the print window still refuses the styled background
{
  hits.clear();
  const w = workspace('export-remote-ok', 47605);
  fs.writeFileSync(path.join(w.ws, 'Trip.md'), note);
  const r = await runApp(w, [{ size: [1300, 800], wait: 1200 }, open('Trip.md'), preview,
    step("document.querySelector('#preview .remote-bar button').click()", 2500), edit, ...exportAll,
    step(`folio.exportPdf('Raw.md', '<!doctype html><img src="${base}/direct.png"><div style="background:url(${base}/bg.png)">x</div>', {})`, 3000), // HTML that skipped the renderer's checks (as a surface could send)
    toasts, errors], { FOLIO_TEST_LOOPBACK: '1' });
  const [said, errs] = r.js.slice(-2);
  assert.equal(hit('/pixel.png'), 1, JSON.stringify([...hits])); console.log('  ✓ an allowed picture is downloaded once, through the main process, and reused by every export');
  assert.equal(hit('/bg.png') + hit('/direct.png'), 0, JSON.stringify([...hits])); assert(fs.existsSync(path.join(w.out, 'Raw.pdf')), fs.readdirSync(w.out).join()); console.log('  ✓ the PDF print window itself refuses web requests, even for HTML that skipped those checks');
  const html = fs.readFileSync(path.join(w.out, 'Trip.html'), 'utf8');
  assert.match(html, /<img [^>]*src="data:image\/png;base64,/); assert(!new RegExp(`\\ssrcset="[^"]*${base}|\\ssrc="${base}|url\\(${base}`, 'i').test(html), 'a web address is still a source in the HTML'); console.log('  ✓ the exported HTML embeds the allowed pictures and keeps no web address as a source or candidate');
  assert(docxHasPicture(path.join(w.out, 'Trip.docx')), 'Word did not embed the allowed picture'); console.log('  ✓ Word embeds the allowed picture');
  assert.equal(hit('/set.png'), 1, JSON.stringify([...hits])); assert.match(html, /<a href="\/\/fileserver\/share\/pic.png" class="remote-omitted">/); console.log('  ✓ a candidate-list picture is embedded once allowed; a network share is never fetched');
  assert.deepEqual(said.map((t) => (t.match(/(One|\d+) pictures?(?: or media files?)? from outside/) || [])[1]), ['One', 'One', undefined], JSON.stringify(said)); // the network share in PDF and HTML; Word drops it as before
  assert.deepEqual(errs, [], JSON.stringify(errs));
}
server.close();
