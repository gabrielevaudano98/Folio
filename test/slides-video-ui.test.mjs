// Slides → Export → Video (WebM, and MP4 where this computer can encode H.264): a two-slide deck with a fade between
// them is drawn frame by frame in the hidden video window and written next to the others. Checks the file's magic, its
// duration from the container, and, when ffmpeg is installed, the colour of a frame in each slide; then a canceled
// export leaves nothing. Electron under xvfb.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import electron from 'electron';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { videoSize, videoBitrate } from '../src/renderer/slides-video-timeline.js';
// the menu's rule: MP4 is offered when either size encodes, probed with the app's own bitrate (Deck is 1280 × 720)
const probe = (p) => { const { width, height } = videoSize(1280, 720, p); return `VideoEncoder.isConfigSupported({ codec: 'avc1.640028', width: ${width}, height: ${height}, bitrate: ${videoBitrate(width, height)}, framerate: 30 }).then((r) => r.supported === true, () => false)`; };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-slides-video-'));
const ws = path.join(tmp, 'ws'), ud = path.join(tmp, 'ud'), out = path.join(tmp, 'out');
for (const d of [ws, ud, out]) fs.mkdirSync(d);
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ workspace: ws, openTabs: [], mcpPort: 47692 }));
// slide 1 red for 1 s; slide 2 blue for 1 s, arriving by a half-second fade; so about 2 s in all
const deck = '---\nmarp: true\n---\n\n<!-- _backgroundColor: #ff0000 -->\n<!-- advance: 1s -->\n\n# Red\n\n---\n\n<!-- _backgroundColor: #0000ff -->\n<!-- advance: 1s -->\n<!-- transition: fade 0.5s -->\n\n# Blue\n';
fs.writeFileSync(path.join(ws, 'Deck.slides.md'), deck);
// a second deck: slide 1 has 2.5 s of narration (a 440 Hz tone, a WAV written here) and an advance of only 1 s; slide 2 builds its text in
const rate = 16000, tone = Buffer.alloc(44 + 2 * rate * 2.5);
tone.write('RIFF', 0); tone.writeUInt32LE(tone.length - 8, 4); tone.write('WAVEfmt ', 8); tone.writeUInt32LE(16, 16); tone.writeUInt16LE(1, 20); tone.writeUInt16LE(1, 22); tone.writeUInt32LE(rate, 24); tone.writeUInt32LE(rate * 2, 28); tone.writeUInt16LE(2, 32); tone.writeUInt16LE(16, 34); tone.write('data', 36); tone.writeUInt32LE(tone.length - 44, 40);
for (let i = 0; i < rate * 2.5; i++) tone.writeInt16LE(Math.round(8000 * Math.sin((2 * Math.PI * 440 * i) / rate)), 44 + 2 * i);
fs.writeFileSync(path.join(ws, 'tone.wav'), tone);
// a third deck: three slides, each arriving by a fade, so the middle one fades in too
fs.writeFileSync(path.join(ws, 'Three.slides.md'), '---\nmarp: true\n---\n\n' + [['ff0000', 'One'], ['00ff00', 'Two'], ['0000ff', 'Three']].map(([c, t], i) => `<!-- _backgroundColor: #${c} -->\n<!-- advance: 1s -->\n${i ? '<!-- transition: fade 0.5s -->\n' : ''}\n# ${t}\n`).join('\n---\n\n'));
fs.writeFileSync(path.join(ws, 'Voice.slides.md'), '---\nmarp: true\n---\n\n<!-- _backgroundColor: #ff0000 -->\n<!-- advance: 1s -->\n\n# Spoken\n\n::: media #narration x=1100 y=600 w=56 h=56 src=tone.wav autoplay=true :::\n\n---\n\n<!-- _backgroundColor: #00ff00 -->\n<!-- advance: 1s -->\n<!-- transition: push-left 0.5s -->\n<!-- animate: body fade-in click -->\n\n# Built\n\nSome text that builds in.\n');
const go = "document.querySelector('.sl-video [data-go]').click();1";
// resolves when the sheet is gone (the export ended), and says whether the done toast is up (the third item is the toasts' text, so a failure shows its real error)
const finished = "new Promise((res) => { const t = setInterval(() => { if (document.querySelector('.sl-video')) return; clearInterval(t); setTimeout(() => res((() => { const last = [...document.querySelectorAll('.toast')].at(-1)?.textContent.trim() || ''; return [false, last.includes('exported as a video'), last]; })()), 150); }, 100); })";
const steps = [
  { size: [1400, 900], wait: 1200 },
  { js: "document.querySelector('[data-file=\"Deck.slides.md\"]').click();1", wait: 2200 },
  { js: "window.__folioRun('export-webm');1", wait: 600 },
  { js: "[!!document.querySelector('.sl-video'), document.querySelector('.sl-video h2')?.textContent, [...document.querySelectorAll('.sl-video [name=\"sl-video-q\"]')].map((r) => r.checked)]", log: true, wait: 100 },
  { js: go, wait: 100 },
  { js: finished, log: true, wait: 100 },
  { js: `Promise.all([${probe(720)}, ${probe(1080)}])`, log: true, wait: 100 },
  { js: "window.__folioRun('export-mp4');1", wait: 800 },
  { js: "document.querySelector('.sl-video [value=\"1080\"]') ? (document.querySelector('.sl-video [value=\"1080\"]').click(), 1) : 0", wait: 100 },
  { js: "document.querySelector('.sl-video [data-go]') ? (document.querySelector('.sl-video [data-go]').click(), 1) : 0", wait: 100 },
  { js: finished, log: true, wait: 100 },
  { js: "window.__folioRun('export-webm');1", wait: 600 },
  { js: go, wait: 50 },
  { js: "new Promise((res) => { const end = Date.now() + 30000, t = setInterval(() => { if (document.querySelector('#sl-video-status')?.textContent.startsWith('Frame') || Date.now() > end) { clearInterval(t); res(1); } }, 20); })", wait: 0 },
  { js: "document.querySelector('.sl-video [data-cancel]').click();1", wait: 4000 },
  { js: "!!document.querySelector('.sl-video')", log: true, wait: 100 },
  { js: "document.querySelector('[data-file=\"Voice.slides.md\"]').click();1", wait: 2000 },
  { js: "window.__folioRun('export-webm');1", wait: 600 },
  { js: go, wait: 100 },
  { js: finished, log: true, wait: 100 },
  { js: "document.querySelector('[data-file=\"Three.slides.md\"]').click();1", wait: 2000 },
  { js: "window.__folioRun('export-webm');1", wait: 600 },
  { js: go, wait: 100 },
  { js: finished, log: true, wait: 100 },
  { js: "Promise.all(['../x.slides.md', '..\\\\x.slides.md'].map((p) => window.folio.exportVideo(p, '<section class=slide></section>', { format: 'webm', count: 1, slides: [{}] }).then((r) => 'ok ' + r, () => 'refused')))", log: true, wait: 4000 },
  { js: "window.folio.exportVideo('Deck.slides.md', '<p></p>', { format: 'webm', count: 0, slides: [] }).then(() => 'exported', (e) => String(e.message || e))", log: true, wait: 300 },
  { js: "window.folio.exportVideo('Deck.slides.md', '<p></p>', { format: 'avi', count: 1, slides: [{}] }).then(() => 'exported', (e) => String(e.message || e))", log: true, wait: 300 },
  { js: "document.querySelector('[data-sl=\"export\"]').click();1", wait: 700 },
  { js: "[...document.querySelectorAll('#menu .menu-item')].map((b) => [b.textContent.trim(), b.disabled])", log: true, wait: 100 },
  { js: "document.querySelector('#menu').hidePopover();window.__folioRun('export-mp4');1", wait: 800 },
  { js: "[!!document.querySelector('.sl-video'), document.body.textContent.includes('needs an H.264 encoder')]", log: true, wait: 100 },
  { js: "document.querySelector('.sl-video [data-cancel]')?.click();1", wait: 200 },
  { js: 'window.__folioErrors||[]', log: true, wait: 100 },
];
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
const stepsFile = path.join(tmp, 'steps.json'); fs.writeFileSync(stepsFile, JSON.stringify(steps));
const child = spawn(electron, ['.', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { env: { ...process.env, FOLIO_USER_DATA: ud, FOLIO_SHOT: stepsFile, FOLIO_EXPORT_DIR: out, FOLIO_NO_OS_NOTIFY: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; child.stdout.on('data', (d) => (log += d)); child.stderr.on('data', (d) => (log += d));
const timer = setTimeout(() => child.kill(), 240000);

/** EBML: the children of the element starting at `at` (ids kept with their marker bits, sizes decoded) */
function ebml(buf, at, end) {
  const out = [];
  while (at < end) {
    let n = 1; while (n <= 4 && !(buf[at] & (0x80 >> (n - 1)))) n++;
    const id = buf.readUIntBE(at, n); at += n;
    let m = 1; while (m <= 8 && !(buf[at] & (0x80 >> (m - 1)))) m++;
    let size = buf[at] & (0xff >> m); for (let i = 1; i < m; i++) size = size * 256 + buf[at + i]; at += m;
    out.push({ id, start: at, end: Math.min(end, at + size) }); at += size;
  }
  return out;
}
function webmInfo(buf) {
  const top = ebml(buf, 0, buf.length); const seg = top.find((e) => e.id === 0x18538067);
  const kids = ebml(buf, seg.start, seg.end); const info = kids.find((e) => e.id === 0x1549a966); const tracks = kids.find((e) => e.id === 0x1654ae6b);
  const ik = ebml(buf, info.start, info.end); const scale = buf.readUIntBE(ik.find((e) => e.id === 0x2ad7b1).start, ik.find((e) => e.id === 0x2ad7b1).end - ik.find((e) => e.id === 0x2ad7b1).start);
  const d = ik.find((e) => e.id === 0x4489); const dur = d.end - d.start === 4 ? buf.readFloatBE(d.start) : buf.readDoubleBE(d.start);
  const codecs = ebml(buf, tracks.start, tracks.end).flatMap((t) => ebml(buf, t.start, t.end).filter((e) => e.id === 0x86).map((e) => buf.toString('latin1', e.start, e.end)));
  return { seconds: (dur * scale) / 1e9, codecs, magic: top[0].id };
}
function mp4Info(buf) {
  assert.equal(buf.toString('latin1', 4, 8), 'ftyp', 'an MP4 starts with ftyp');
  const at = buf.indexOf('mvhd'); assert(at > 0, 'an MP4 has a moov/mvhd');
  const v = buf[at + 4]; const base = at + 4 + 4 + (v === 1 ? 16 : 8);
  return { seconds: buf.readUInt32BE(base + 4) / buf.readUInt32BE(base) };
}
/** one frame as PNG at `t` seconds (ffmpeg, when installed) */
const frameAt = (file, t) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', '-'], { maxBuffer: 1 << 26 }); return r.status === 0 && r.stdout.length ? PNG.sync.read(r.stdout) : null; };
const px = (p, x, y) => { const i = 4 * (p.width * y + x); return [p.data[i], p.data[i + 1], p.data[i + 2]]; };
const near = (c, want, tol = 28) => c.every((v, i) => Math.abs(v - want[i]) <= tol);

child.on('close', () => {
  clearTimeout(timer);
  const logs = log.split('\n').filter((l) => l.startsWith('js ')).map((l) => JSON.parse(l.slice(3)));
  console.log('\nslides export (video)');
  assert.deepEqual(logs.at(-1), [], log.slice(-3000));
  assert.equal(fs.readdirSync(out).filter((f) => f.endsWith('.folio-part')).length, 0, 'no temporary file is left behind');
  assert.deepEqual(logs[0], [true, 'Export as a WebM video', [true, false]], 'the sheet opens with 720p chosen');
  assert.deepEqual(logs[1].slice(0, 2), [false, true], `the sheet closes and a toast says the video is done: ${logs[1][2]}`);
  const [mp4At720, mp4At1080] = logs[2], mp4 = mp4At720 || mp4At1080; if (mp4) assert.deepEqual(logs[3].slice(0, 2), [false, true], `the MP4 export ends with the success toast, not an error: ${logs[3][2]}`);
  const files = fs.readdirSync(out).sort();
  assert.deepEqual(files, mp4 ? ['Deck.mp4', 'Deck.webm', 'Three.webm', 'Voice.webm'] : ['Deck.webm', 'Three.webm', 'Voice.webm'], `a canceled export leaves nothing; files: ${files} ${log.slice(-2500)}`);
  assert.equal(logs[4], false, 'canceling closes the sheet'); assert.deepEqual(logs[5].slice(0, 2), [false, true], logs[5][2]); assert.deepEqual(logs[6].slice(0, 2), [false, true], logs[6][2]);
  assert.equal(logs[7][0], 'refused', 'a path outside the open folder is refused'); assert(logs[7][1] === 'refused' || path.dirname(logs[7][1].slice(3)) === out);
  assert.match(logs[8], /no shown slides/); assert.match(logs[9], /Choose MP4 or WebM/);
  const menu = logs.at(-3), palette = logs.at(-2);
  const item = menu.find(([t]) => /Video \(MP4\)/.test(t)); assert(item, `the menu offers MP4: ${JSON.stringify(menu)}`);
  assert.equal(menu.find(([t]) => /Video \(WebM\)/.test(t))?.[1], false, 'WebM is always offered');
  if (mp4) { assert.equal(item[1], false, 'MP4 is enabled where H.264 encodes'); assert.deepEqual(palette, [true, false]); }
  else { assert.equal(item[1], true, 'MP4 is disabled where H.264 does not encode'); assert.match(item[0], /not available on this computer/, 'and says why'); assert.deepEqual(palette, [false, true], 'the palette command gives the reason instead of starting'); }
  console.log('  ✓ the sheet opens on 720p, closes when done, and cancel closes it and writes nothing; the file name goes through the open-folder check');

  const webm = fs.readFileSync(path.join(out, 'Deck.webm')); const w = webmInfo(webm);
  assert.equal(webm.readUInt32BE(0), 0x1a45dfa3, 'a WebM starts with the EBML magic'); assert(webm.length > 1000);
  assert(w.codecs.some((c) => /^V_VP[89]$/.test(c)), `a VP8 or VP9 track: ${w.codecs}`);
  assert(Math.abs(w.seconds - 2) < 0.2, `about 2 s long: ${w.seconds}`);
  console.log(`  ✓ WebM: EBML magic, ${w.codecs.join(', ')}, ${w.seconds.toFixed(2)} s (a 1 s slide, then a 1 s slide that fades in), ${(webm.length / 1024).toFixed(0)} KB`);

  const ff = spawnSync('ffmpeg', ['-version']).status === 0;
  if (!ff) console.log('  - frame colours not checked: ffmpeg is not installed here');
  else {
    const a = frameAt(path.join(out, 'Deck.webm'), 0.5), b = frameAt(path.join(out, 'Deck.webm'), 1.75), mid = frameAt(path.join(out, 'Deck.webm'), 1.07);
    assert(a && b && mid, 'ffmpeg decoded the frames'); assert.deepEqual([a.width, a.height], [1280, 720]);
    assert(near(px(a, 5, 5), [255, 0, 0]), `slide 1 is red: ${px(a, 5, 5)}`); assert(near(px(b, 5, 5), [0, 0, 255]), `slide 2 is blue: ${px(b, 5, 5)}`);
    const m = px(mid, 5, 5); assert(m[0] > 30 && m[2] > 30, `early in the fade the two slides are mixed (the fade eases out, so later it is nearly blue): ${m}`);
    console.log('  ✓ decoded frames: red, then a mix early in the fade, then blue');
  }

  const voice = fs.readFileSync(path.join(out, 'Voice.webm')); const v = webmInfo(voice);
  // 2.5 s of narration (+0.3 s of silence) on slide 1; slide 2: its build (0.5 s transition, 0.3 s lead, 0.5 s effect, 0.8 s tail) needs 2.1 s, more than its 1 s advance
  assert(Math.abs(v.seconds - (2.8 + 2.1)) < 0.25, `narration stretches slide 1 and the build slide 2: ${v.seconds}`);
  assert(v.codecs.includes('A_OPUS'), `an Opus audio track: ${v.codecs}`);
  console.log(`  ✓ narration: ${v.codecs.join(', ')}, ${v.seconds.toFixed(2)} s (the 2.5 s clip held slide 1; slide 2 waited for its build)`);
  if (ff) {
    const r = spawnSync('ffmpeg', ['-hide_banner', '-i', path.join(out, 'Voice.webm'), '-af', 'volumedetect', '-vn', '-f', 'null', '-'], { encoding: 'utf8' });
    const mean = +(/mean_volume: (-?[\d.]+) dB/.exec(r.stderr)?.[1] ?? -91); assert(mean > -40, `the narration is audible: ${mean} dB`);
    const q1 = spawnSync('ffmpeg', ['-hide_banner', '-ss', '1.5', '-t', '1', '-i', path.join(out, 'Voice.webm'), '-af', 'volumedetect', '-vn', '-f', 'null', '-'], { encoding: 'utf8' });
    assert(+(/max_volume: (-?[\d.]+) dB/.exec(q1.stderr)?.[1] ?? -91) > -30, 'the tone is still playing at 1.5-2.5 s, after the slide\'s own 1 s');
    const built = frameAt(path.join(out, 'Voice.webm'), 3.5), later = frameAt(path.join(out, 'Voice.webm'), 4.3);
    assert(near(px(built, 5, 5), [0, 255, 0], 40) && near(px(later, 5, 5), [0, 255, 0], 40), 'the green slide is on screen after its push');
    console.log('  ✓ the tone is in the audio at 1.5-2.5 s, past the slide\'s own advance');
    const ink = (f) => { let n = 0; for (let y = 60; y < 240; y++) for (let x = 60; x < 480; x++) { const c = px(f, x, y); if (c[0] < 90 && c[1] < 120 && c[2] < 90) n++; } return n; };
    const before = frameAt(path.join(out, 'Voice.webm'), 3.4), after = frameAt(path.join(out, 'Voice.webm'), 4.8);
    assert.equal(ink(before), 0, 'the text of slide 2 is hidden until its build'); assert(ink(after) > 1000, 'and shown once the build has played');
    console.log('  ✓ the build: the slide\'s text appears only after its step, as in the live show');
  }

  if (ff) {
    const f = frameAt(path.join(out, 'Three.webm'), 1.07); const c = px(f, 5, 5);
    assert(c[0] > 30 && c[1] > 30, `the middle slide fades in too (red going, green coming): ${c}`);
    assert(near(px(frameAt(path.join(out, 'Three.webm'), 1.8), 5, 5), [0, 255, 0]), 'then it is green until its own fade');
    console.log('  ✓ three slides: the middle one fades in as well as out');
  }

  if (!mp4) console.log('  - MP4 not checked: this computer cannot encode H.264 (the menu offers it only where it can)');
  else {
    const m = fs.readFileSync(path.join(out, 'Deck.mp4')); const i = mp4Info(m);
    assert(Math.abs(i.seconds - 2) < 0.2, `about 2 s long: ${i.seconds}`); assert(m.includes(Buffer.from('avc1')), 'an H.264 track');
    if (ff) { const f = frameAt(path.join(out, 'Deck.mp4'), 0.5); assert.deepEqual([f.width, f.height], mp4At1080 ? [1920, 1080] : [1280, 720], mp4At1080 ? '1080p chosen' : '1080p is not offered here: 720p'); assert(near(px(f, 5, 5), [255, 0, 0])); }
    console.log(`  ✓ MP4 (${mp4At1080 ? '1080p' : '720p'}): ftyp, avc1, ${i.seconds.toFixed(2)} s`);
  }
});
