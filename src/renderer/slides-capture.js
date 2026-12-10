// Folio — Insert → Screen recording in slides: the recorder (MediaRecorder, WebM) with its small bar. Loaded the first time it is used.
// The picker is not here: it is a window owned by the main process (src/main/capture-picker.js). The person's choice is recorded in main,
// which arms one display-media grant for exactly that source; this page can only ask for the picker (`folio.capture.pick`) and then call
// getDisplayMedia, which main answers with that one source (or refuses). It cannot list sources or take a picture of one.
import { t as tr } from './i18n.js';

const mmss = (ms) => { const s = Math.floor(ms / 1000); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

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
 * Record the source the person picked in main's picker (`pick` is main's answer: { name, mic, fake }) until Stop. `save(name, bytes)` stores a file
 * in the asset folder of the note the recording began in.
 * Resolves { src, poster, width, height } (asset paths) or null when nothing was recorded; rejects with a message to show.
 * A recording that could not be saved is kept in memory (the window's close asks `folioRecording.finish()`, which tries the save again).
 */
export async function record(capture, save, pick, opts = {}) {
  // while a recording runs, closing the window stops it and waits until it is saved and (`opts.after`) put in the deck: app.js asks `folioRecording.finish()` before it closes
  // a close asked before the recorder has started is kept and applied when it does; a failed save rejects finish(), so the window stays open and the recording is not lost
  let stop = null, release, fail; const saved = new Promise((res, rej) => { release = res; fail = rej; }); saved.catch(() => {});
  const reg = { finishing: false, retry: null, finish: () => { reg.finishing = true; if (reg.retry) return reg.retry(); stop?.(); return saved; } }; globalThis.folioRecording = reg;
  let kept = false;
  try {
    const rec = await recordNow(capture, save, pick, { ...opts, onStart: (x) => { stop = x.stop; if (reg.finishing) stop(); opts.onStart?.(x); } });
    if (!rec) { release(); return null; }
    const attempt = async () => { const r = await rec.commit(); await opts.after?.(r); return r; };
    try { const r = await attempt(); release(); return r; }
    catch (e) {
      // the bytes stay in this closure: closing the window again (or the next finish) saves them again; the registry is kept until that works
      kept = true;
      let inflight = null; // one retry at a time, shared by every close that asks while it runs: the recording is saved and placed once
      reg.retry = () => (inflight ||= attempt().then((r) => { if (globalThis.folioRecording === reg) globalThis.folioRecording = null; return r; }, (e) => { inflight = null; throw e; }));
      const err = new Error(tr('capture.save-held', { message: e.message })); fail(err); throw err;
    }
  } catch (e) { if (!kept) fail(e); throw e; }
  finally { if (!kept && globalThis.folioRecording === reg) globalThis.folioRecording = null; }
}
async function recordNow(capture, save, { mic, fake }, { onStart } = {}) {
  let screen;
  try { screen = fake ? fakeStream() : await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: false }); }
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
  const name = `screen-recording-${stamp()}`; let saved = null;
  // saving is separate so a failure can be retried without recording again (the video is saved once, whatever happens next)
  const commit = async () => {
    if (!saved) {
      const src = await save(`${name}.webm`, new Uint8Array(await blob.arrayBuffer()));
      const poster = posterBlob ? await save(`${name}.png`, new Uint8Array(await posterBlob.arrayBuffer())).catch(() => null) : null;
      saved = { src, poster, width: settings.width || 16, height: settings.height || 9, micMissing, limited };
    }
    return saved;
  };
  return { commit };
}
