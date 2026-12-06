// Folio live captions in the app, with a fake speech worker (test/support/fake-asr-worker.cjs) so CI needs no model:
// turning captions on during a show puts the words the worker produced in the caption bar of the single-screen show and of
// the presenter view; the worker is started in its captions mode; the meeting recorder refuses meanwhile; the worker is
// ended when captions go off and when the show ends (its heartbeat stops). A second run without the worker shows the
// explanation, and the way to Settings → Optional features.
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { workspace, runApp, open, errors, log, step } from './harness.mjs';

const fakeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-fakeasr-'));
const worker = path.resolve('test/support/fake-asr-worker.cjs');
const menu = (re) => [step("document.querySelector('[data-sl=present-menu]').click()", 500), step(`[...document.querySelectorAll('.menu button')].find(b=>${re}.test(b.textContent)).click()`, 1800)];
const waitFor = (expr, ms = 25000) => ({ js: `new Promise((r)=>{const t0=Date.now();const k=()=>{let v;try{v=(${expr})}catch{};if(v||Date.now()-t0>${ms})r(!!v);else setTimeout(k,200)};k()})`, log: true, wait: 100 });
const lab = (name, expr, wait = 100) => log(`['${name}', ${expr}]`, wait);
const keyJs = (target, k) => `${target}.dispatchEvent(new KeyboardEvent('keydown',{key:'${k}',bubbles:true,cancelable:true}))`;
const key = (target, k, wait = 300) => step(keyJs(target, k), wait);
/** the moment a worker is told to end is noted in the page, then the action is made */
const endWith = (name, action, wait = 2800) => step(`(window.__marks ||= {}).${name}=Date.now();${action}`, wait);
const SHOW = 'window.__folioShow.overlay', PV = 'window.__folioPresenter.overlay';
const text = (root) => `[...document.querySelectorAll('${root} .pr-captions .pr-cap-line')].map(x=>x.textContent).join(' | ')`;

const w = workspace('captions', 47631);
const w2 = workspace('captions-none', 47632);
const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-nocomp-'));
process.on('exit', () => { for (const d of [fakeDir, empty, w.tmp, w2.tmp]) fs.rmSync(d, { recursive: true, force: true }); });
const r = await runApp(w, [
  { size: [1500, 950], wait: 1200 }, open('Pitch.slides.md'),
  // 1. the single-screen show: C turns captions on
  ...menu('/From the beginning/'),
  lab('bar', "!!document.querySelector('.presenter .pr-captions')"),
  key(SHOW, 'c'),
  waitFor(`/fake caption 1/.test(${text('.presenter')})`),
  lab('show', `[${text('.presenter')}, document.querySelector('.presenter .pr-captions').dataset.show, window.__folioCaptions.phase]`),
  { js: "folio.meeting.start({ title: 'x' }).then(() => 'started', (e) => e.message).then((m) => ['meeting', m])", log: true, wait: 300 },
  endWith('off1', keyJs(SHOW, 'c')), // C again: captions off
  lab('phase1', 'window.__folioCaptions.phase'),
  key(SHOW, 'c'), waitFor(`/fake caption 1/.test(${text('.presenter')})`), // on again, then Escape ends the show
  endWith('off2', keyJs(SHOW, 'Escape')),
  lab('closed', "[!document.querySelector('.presenter'), window.__folioCaptions.phase]"),
  // 2. the presenter view: the toolbar button and the key
  ...menu('/Presenter view/'),
  lab('pv0', "[document.querySelector('[data-pv=captions]').getAttribute('aria-pressed'), !!document.querySelector('.pv-cur .pr-captions')]"),
  step("document.querySelector('[data-pv=captions]').click()", 200),
  waitFor(`/fake caption 1/.test(${text('.pv-cur')})`),
  lab('pv1', `[document.querySelector('[data-pv=captions]').getAttribute('aria-pressed'), ${text('.pv-cur')}]`),
  // the audience window gets the same words (it shows them, and never the presenter's messages)
  step("document.querySelector('[data-pv=audience]').click()", 1500),
  waitFor("window.__folioPresenter.audience && /fake caption/.test([...window.__folioPresenter.audience.overlay.querySelectorAll('.pr-cap-line')].map(x=>x.textContent).join(' '))", 15000),
  lab('aud', "(() => { const a = window.__folioPresenter.audience; return a ? [[...a.overlay.querySelectorAll('.pr-cap-line')].map(x=>x.textContent).join(' | '), a.overlay.querySelector('.pr-captions').dataset.show] : null; })()"),
  endWith('off3', keyJs(PV, 'c')),
  lab('pv2', "[document.querySelector('[data-pv=captions]').getAttribute('aria-pressed'), window.__folioCaptions.phase]"),
  key(PV, 'c'), waitFor("window.__folioCaptions.phase === 'on'"),
  endWith('off4', "document.querySelector('[data-pv=end]').click()", 3000), // ending the presenter view ends the worker
  lab('marks', 'window.__marks'),
  errors,
], { FOLIO_FAKE_MEDIA: '1', FOLIO_CAPTIONS_FAKE_WORKER: worker, FOLIO_FAKE_WORKER_DIR: fakeDir, FOLIO_FEATURES_ANY_PLATFORM: '1' }, 240000);
console.log('\ncaptions in the show'); if (process.env.DEBUG) console.log(JSON.stringify(r.js), r.log.slice(-1500));
const L = Object.fromEntries(r.js.filter((x) => Array.isArray(x) && typeof x[0] === 'string' && x.length === 2).map(([k, v]) => [k, v]));
assert.deepEqual(r.js.at(-1), [], JSON.stringify(r.js.at(-1)) + r.log.slice(-1500));
assert.equal(L.bar, true, 'the show carries a caption bar from the start');
assert.match(L.show[0], /fake caption 1 hello from the speech worker/); assert.equal(L.show[1], 'true', 'the bar is visible while there is text'); assert.equal(L.show[2], 'on');
console.log('  ✓ C in the show turns captions on; the words the worker produced appear in the caption bar');
assert.match(L.meeting, /Live captions are running/); console.log('  ✓ the meeting recorder refuses while captions run');
assert.equal(L.phase1, 'off'); assert.deepEqual(L.closed, [true, 'off']);
assert.ok(L.aud, 'the audience window opened'); assert.match(L.aud[0], /fake caption/); assert.equal(L.aud[1], 'true');
assert.deepEqual(L.pv0, ['false', true]); assert.equal(L.pv1[0], 'true'); assert.match(L.pv1[1], /fake caption 1/); assert.deepEqual(L.pv2, ['false', 'off']);
console.log('  ✓ the presenter view has a Captions button (pressed while on) and the same bar; C works there too; the audience window shows the words too');

// the worker: started in captions mode each time, and ended each time (its heartbeat stopped within a second of the end)
const inits = fs.readdirSync(fakeDir).filter((f) => f.startsWith('init-')).map((f) => ({ pid: f.slice(5, -5), ...JSON.parse(fs.readFileSync(path.join(fakeDir, f), 'utf8')) })).sort((a, b) => a.startedAt - b.startedAt);
assert.equal(inits.length, 4, `four workers started, one per time captions went on: ${JSON.stringify(inits)}`);
const ends = [L.marks.off1, L.marks.off2, L.marks.off3, L.marks.off4];
inits.forEach((init, n) => {
  assert.equal(init.mode, 'captions'); assert.ok(init.threads <= 2, 'two threads at most'); assert.ok(init.maxSegmentSec <= 3, 'short segments'); assert.ok(init.maxQueue >= 1 && init.maxQueue <= 3);
  const beat = Number(fs.readFileSync(path.join(fakeDir, `beat-${init.pid}.txt`), 'utf8'));
  assert.equal(init.asr.type, 'nemo_transducer', 'captions use Parakeet, not Whisper');
  for (const f of ['encoder', 'decoder', 'joiner']) assert.match(init.asr[f], /parakeet-tdt-0\.6b-v3-int8[\\/]\w+\.int8\.onnx$/);
  assert.match(init.asr.tokens, /parakeet-tdt-0\.6b-v3-int8[\\/]tokens\.txt$/); assert.ok(!/whisper/.test(JSON.stringify(init.asr)));
  assert.ok(!init.language, 'no language is passed: Parakeet detects it');
  assert.ok(beat > init.startedAt, 'the worker ran');
  assert.ok(beat - ends[n] < 1000, `worker ${n + 1} was still running ${beat - ends[n]} ms after captions went off`);
});
console.log('  ✓ the worker starts in captions mode (two threads, short segments) and ends when captions go off or the show ends');

// 3. without the worker: the explanation, and the way to Settings → Optional features
const r2 = await runApp(w2, [
  { size: [1500, 950], wait: 1200 }, open('Pitch.slides.md'),
  ...menu('/Presenter view/'),
  step("document.querySelector('[data-pv=captions]').click()", 1500),
  lab('note', "document.querySelector('.pv-cur .pr-cap-note').textContent"),
  lab('state', "[document.querySelector('[data-pv=captions]').getAttribute('aria-pressed'), window.__folioCaptions.phase]"),
  step("document.querySelector('.pv-cur .pr-cap-btn').click()", 1500),
  lab('after', "[!document.querySelector('.pv'), !!document.querySelector('#set-features')]"),
  { js: "new Promise((r)=>{const t0=Date.now();const k=()=>{const row=document.querySelector('#set-features [data-part-row=captions]');if(row||Date.now()-t0>8000)r(['row',row?[row.dataset.highlight,/Parakeet/.test(row.textContent),/Download/.test(row.textContent),document.activeElement===row.querySelector('button')]:null]);else setTimeout(k,200)};k()})", log: true, wait: 300 },
  errors,
], { FOLIO_FAKE_MEDIA: '1', FOLIO_FEATURES_ANY_PLATFORM: '1', FOLIO_COMPONENTS_DIR: empty }, 120000);
const L2 = Object.fromEntries(r2.js.filter((x) => Array.isArray(x) && typeof x[0] === 'string' && x.length === 2));
assert.deepEqual(r2.js.at(-1), [], JSON.stringify(r2.js.at(-1)) + r2.log.slice(-1500));
assert.match(L2.note, /Parakeet speech model \(about \d+ MB\)/); assert.match(L2.note, /until you confirm/); assert.deepEqual(L2.state, ['false', 'off']);
assert.deepEqual(L2.after, [true, true], 'the button ends the show and opens Settings, Optional features');
assert.deepEqual(L2.row, ['true', true, true, true], 'the Parakeet row is marked, offers the download and has the focus');
assert.deepEqual(fs.readdirSync(empty).filter((f) => /parakeet|sherpa|silero/.test(f)), [], 'nothing was downloaded');
console.log('  ✓ without the Parakeet model the control names it, opens Optional features at its row and downloads nothing');
