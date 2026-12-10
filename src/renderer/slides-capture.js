// Folio — Insert → Screen recording and Insert → Screenshot in slides: Folio's own picker of screens and windows, the recorder
// (MediaRecorder, WebM) with its small bar, and the still. Loaded the first time one of them is used.
// The system's picker is never shown: main.js lists the sources (capture.js), the person picks one here, and that pick arms one
// display-media grant for exactly that source (capture:arm). Nothing else in the window can start a capture.
import { t as tr } from './i18n.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const KEY = 'folio.capture.hideOwn';
const mmss = (ms) => { const s = Math.floor(ms / 1000); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');

/**
 * The picker. mode: 'record' (asks for the microphone too) or 'shot'. Resolves { id, name, mic } or null.
 * Arrow keys move over the tiles, Enter takes the highlighted one, Esc closes.
 */
export function pickSource(capture, { mode }) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog'); d.className = 'sheet sheet-wide cap-dlg';
    d.setAttribute('aria-labelledby', 'cap-title');
    const hide = (() => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } })();
    d.innerHTML = `<div class="sheet-head"><div><h2 id="cap-title">${esc(tr(mode === 'record' ? 'capture.title-record' : 'capture.title-shot'))}</h2><p>${esc(tr('capture.choose'))}</p></div></div>
      <div class="sheet-body">
        <div class="cap-note" role="status" hidden></div>
        <div class="cap-opts">
          <label class="cap-opt"><input type="checkbox" data-hide${hide ? ' checked' : ''}> ${esc(tr('capture.hide-folio'))}</label>
          ${mode === 'record' ? `<label class="cap-opt"><input type="checkbox" data-mic> ${esc(tr('capture.microphone'))}</label>` : ''}
          <button class="btn" type="button" data-refresh>${esc(tr('capture.refresh'))}</button>
        </div>
        <div class="cap-groups" data-groups></div>
      </div>
      <div class="sheet-foot"><button class="btn" type="button" data-cancel>${esc(tr('app.cancel'))}</button><button class="btn btn-primary" type="button" data-go disabled>${esc(tr(mode === 'record' ? 'capture.record' : 'capture.take'))}</button></div>`;
    document.body.appendChild(d);
    const $ = (q) => d.querySelector(q);
    const groups = $('[data-groups]'), go = $('[data-go]'), note = $('.cap-note');
    let sources = [], chosen = null, done = false;
    const finish = (v) => { if (done) return; done = true; if (d.open) d.close(); d.remove(); setTimeout(() => resolve(v), 0); };
    const tiles = () => [...groups.querySelectorAll('.cap-tile')];
    const choose = (id, focus = false) => {
      chosen = id; go.disabled = !id;
      for (const b of tiles()) { const on = b.dataset.id === id; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus(); }
      if (!id && tiles()[0]) tiles()[0].tabIndex = 0; // with nothing chosen, Tab must still reach the group
    };
    const render = () => {
      const part = (kind, title) => {
        const list = sources.filter((s) => s.kind === kind); if (!list.length) return '';
        return `<section class="cap-group"><h3>${esc(title)}</h3><div class="cap-grid" role="radiogroup" aria-label="${esc(title)}">${list.map((s) => `<button type="button" class="cap-tile" role="radio" aria-checked="false" tabindex="-1" data-id="${esc(s.id)}" title="${esc(s.name)}"><span class="cap-thumb">${s.thumb ? `<img alt="" src="${esc(s.thumb)}">` : ''}</span><span class="cap-name">${esc(s.name || tr('capture.untitled'))}</span></button>`).join('')}</div></section>`;
      };
      groups.innerHTML = part('screen', tr('capture.screens')) + part('window', tr('capture.windows')) || `<p class="cap-empty">${esc(tr('capture.none'))}</p>`;
      const first = tiles()[0]; if (first) { first.tabIndex = 0; }
      if (chosen && !sources.some((s) => s.id === chosen)) chosen = null;
      choose(chosen);
    };
    async function load() {
      groups.setAttribute('aria-busy', 'true');
      try {
        const r = await capture.sources({ hideOwn: $('[data-hide]').checked });
        sources = r.sources;
        const bad = r.permission && r.permission !== 'granted';
        note.hidden = !bad; note.textContent = bad ? tr('capture.mac-permission') : '';
      } catch (e) { sources = []; note.hidden = false; note.textContent = e.message; }
      groups.removeAttribute('aria-busy'); render();
      (tiles().find((b) => b.dataset.id === chosen) || tiles()[0])?.focus();
    }
    groups.addEventListener('click', (e) => { const b = e.target.closest('.cap-tile'); if (b) choose(b.dataset.id, true); });
    groups.addEventListener('dblclick', (e) => { const b = e.target.closest('.cap-tile'); if (b) { choose(b.dataset.id); go.click(); } });
    d.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return finish(null); }
      const b = e.target.closest?.('.cap-tile');
      if (b && ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
        e.preventDefault(); const all = tiles(); const i = all.indexOf(b);
        const cols = Math.max(1, Math.round(b.parentElement.clientWidth / b.offsetWidth)); // tiles per row
        const j = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'ArrowDown' ? i + cols : e.key === 'ArrowUp' ? i - cols : e.key === 'Home' ? 0 : all.length - 1;
        if (all[j]) choose(all[j].dataset.id, true);
      } else if (e.key === 'Enter' && b) { e.preventDefault(); choose(b.dataset.id); if (!go.disabled) go.click(); }
    });
    $('[data-hide]').addEventListener('change', (e) => { try { localStorage.setItem(KEY, e.target.checked ? '1' : '0'); } catch { /* storage unavailable */ } load(); });
    $('[data-refresh]').onclick = load;
    $('[data-cancel]').onclick = () => finish(null);
    d.addEventListener('cancel', (e) => { e.preventDefault(); finish(null); });
    go.onclick = () => { const s = sources.find((x) => x.id === chosen); if (s) finish({ id: s.id, name: s.name, mic: !!$('[data-mic]')?.checked }); };
    d.showModal(); load();
  });
}

const once = (fn) => { let n = false; return (...a) => { if (n) return; n = true; return fn(...a); }; };
/** one frame of a stream as a PNG blob (the poster of a recording) */
async function firstFrame(stream) {
  const v = document.createElement('video'); v.muted = true; v.playsInline = true;
  const work = (async () => {
    v.srcObject = new MediaStream(stream.getVideoTracks());
    await v.play(); await new Promise((r) => (v.readyState >= 2 && v.videoWidth ? r() : v.addEventListener('loadeddata', r, { once: true })));
    await new Promise((r) => setTimeout(r, 120));
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0);
    return await new Promise((res) => c.toBlob(res, 'image/png'));
  })();
  // a source that ends before its first frame must not hold the recording back: the poster is best-effort, so give up after a few seconds
  try { return await Promise.race([work, new Promise((r) => setTimeout(() => r(null), 4000))]); } catch { return null; } finally { v.srcObject = null; }
}
export const MAX_RECORDING_BYTES = 240 * 1024 * 1024; // the asset folder takes 250 MB a file; stop a little before that, with what was recorded kept
/** the stand-in stream of the tests (FOLIO_FAKE_CAPTURE): a moving canvas */
function fakeStream() {
  const c = document.createElement('canvas'); c.width = 320; c.height = 200; const g = c.getContext('2d'); let n = 0;
  const t = setInterval(() => { g.fillStyle = `rgb(${(n * 7) % 255},120,200)`; g.fillRect(0, 0, 320, 200); n++; }, 50);
  const s = c.captureStream(20); s.getVideoTracks()[0].addEventListener('ended', () => clearInterval(t)); return s;
}

/**
 * Record the picked source until Stop. `save(name, bytes)` stores a file in the asset folder of the note the recording began in.
 * Resolves { src, poster, width, height } (asset paths) or null when nothing was recorded; rejects with a message to show.
 */
export async function record(capture, save, pick, opts = {}) {
  // while a recording runs, closing the window stops it and waits until it is saved and (`opts.after`) put in the deck: app.js asks `folioRecording.finish()` before it closes
  // a close asked before the recorder has started is kept and applied when it does; a failed save rejects finish(), so the window stays open and the recording is not lost
  let stop = null, release, fail; const saved = new Promise((res, rej) => { release = res; fail = rej; }); saved.catch(() => {});
  const reg = { finishing: false, finish: () => { reg.finishing = true; stop?.(); return saved; } }; globalThis.folioRecording = reg;
  try {
    const r = await recordNow(capture, save, pick, { ...opts, onStart: (x) => { stop = x.stop; if (reg.finishing) stop(); opts.onStart?.(x); } });
    await opts.after?.(r); release(); return r;
  } catch (e) { fail(e); throw e; }
  finally { if (globalThis.folioRecording === reg) globalThis.folioRecording = null; }
}
async function recordNow(capture, save, { id, mic }, { onStart } = {}) {
  const armed = await capture.arm(id);
  let screen;
  try { screen = armed.fake ? fakeStream() : await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: false }); }
  catch (e) { capture.disarm().catch(() => {}); throw new Error(tr('capture.start-failed')); }
  let micStream = null, micMissing = false;
  if (mic) { try { micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch { micMissing = true; } }
  const tracks = [...screen.getVideoTracks(), ...(micStream ? micStream.getAudioTracks() : [])];
  const stream = new MediaStream(tracks);
  const type = (micStream ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'] : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']).find((m) => MediaRecorder.isTypeSupported(m)) || '';
  let bar = null, clock = 0, rec = null; const chunks = []; let bytes = 0, limited = false;
  const cleanup = () => { clearInterval(clock); bar?.remove(); for (const s of [screen, micStream]) s?.getTracks().forEach((x) => x.stop()); };
  let posterBlob, settings, stopped, stop;
  try {
  rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 4_000_000 });
  rec.ondataavailable = (e) => { if (e.data?.size) { chunks.push(e.data); bytes += e.data.size; if (bytes >= MAX_RECORDING_BYTES && !limited) { limited = true; stop(); } } };
  settings = screen.getVideoTracks()[0].getSettings?.() || {};
  posterBlob = await firstFrame(screen);

  if (screen.getVideoTracks()[0]?.readyState === 'ended') return null; // the source ended while the first frame was taken: nothing to record (the microphone is released below)
  bar = document.createElement('div'); bar.className = 'cap-bar'; bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', tr('capture.recording'));
  bar.innerHTML = `<span class="cap-dot" aria-hidden="true"></span><span class="cap-label">${esc(tr('capture.recording'))}</span><span class="cap-time" aria-hidden="true">00:00</span><button type="button" class="btn btn-primary" data-stop>${esc(tr('capture.stop'))}</button>`;
  document.body.appendChild(bar);
  const t0 = Date.now(); clock = setInterval(() => { bar.querySelector('.cap-time').textContent = mmss(Date.now() - t0); }, 500);
  stopped = new Promise((res) => { rec.onstop = res; });
  stop = once(() => { try { if (rec.state !== 'inactive') rec.stop(); } catch { /* already stopped */ } });
  bar.querySelector('[data-stop]').onclick = stop;
  screen.getVideoTracks()[0].addEventListener('ended', stop); // the system's own "stop sharing"
  bar.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); stop(); } });
  rec.start(1000); bar.querySelector('[data-stop]').focus();
  onStart?.({ micMissing, stop });
  await stopped;
  } finally { cleanup(); } // also when the recorder could not start: the screen and microphone are released, the bar and clock removed
  const blob = new Blob(chunks, { type: 'video/webm' });
  if (!blob.size) return null;
  const name = `screen-recording-${stamp()}`;
  const src = await save(`${name}.webm`, new Uint8Array(await blob.arrayBuffer()));
  const poster = posterBlob ? await save(`${name}.png`, new Uint8Array(await posterBlob.arrayBuffer())).catch(() => null) : null;
  return { src, poster, width: settings.width || 16, height: settings.height || 9, micMissing, limited };
}
