// Folio — live captions while presenting. The window opens the microphone (shared with narration recording), sends 16 kHz
// audio to the meeting recorder's speech worker (started in its captions mode by the main process) and shows what comes
// back as a bar at the bottom of the show, the audience window and the presenter view. Nothing is saved or sent anywhere.
// The worker is started when captions are turned on and ended when they are turned off or the show ends.
import { t as tr } from './i18n.js';
import { createCaptionBuffer, LINE_CHARS } from './captions-core.js';
import { mic as sharedMic } from './shared-mic.js';

const NOTICE_MS = 12000;

/**
 * `openSettings()` is called when the person asks to open Settings → Optional features, where the Parakeet model is downloaded after their confirmation (the host ends the show first,
 * as the show covers the whole window). `micSource` and `api` are for tests.
 */
export function createCaptions({ openSettings, micSource = sharedMic, api = window.folio.captions, now = () => Date.now() } = {}) {
  const buffer = createCaptionBuffer();
  const bars = new Set(); // { el, ov, operator }
  const listeners = new Set();
  let phase = 'off', gen = 0, notice = null, noticeTimer = null, expiry = null;
  let held = null, ctx = null, node = null, off = [];

  const set = (p) => { phase = p; for (const fn of listeners) fn(p); };

  /* ---------- the bars ---------- */
  function attach(show, { operator = false } = {}) {
    const ov = show.overlay, doc = ov.ownerDocument;
    const el = doc.createElement('div');
    el.className = 'pr-captions'; el.dataset.show = 'false'; el.setAttribute('role', 'region'); el.setAttribute('aria-label', tr('captions.label'));
    el.innerHTML = '<p class="pr-cap-text" aria-live="polite"></p><p class="pr-cap-note" role="status"></p>';
    el.addEventListener('click', (e) => { if (e.target.closest('[data-cap=settings]')) { e.stopPropagation(); openSettings?.(); } });
    ov.appendChild(el);
    const bar = { el, ov, operator }; bars.add(bar); paint(bar);
    return () => { bars.delete(bar); el.remove(); };
  }
  function paint(bar) {
    const { el, ov, operator } = bar;
    if (!ov.isConnected) { bars.delete(bar); return; }
    const lines = buffer.lines(now());
    const text = el.querySelector('.pr-cap-text'), note = el.querySelector('.pr-cap-note');
    text.replaceChildren(...lines.map((l) => { const s = el.ownerDocument.createElement('span'); s.className = 'pr-cap-line'; s.textContent = l; return s; }));
    const key = operator && notice ? `${notice.settings ? 1 : 0}|${notice.text}` : ''; // only the person presenting sees messages, never the audience
    if (bar.noteKey !== key) { // rebuilt only when the message changes, so a focused button keeps its focus while the lines move
      const doc = el.ownerDocument, hadFocus = note.contains(doc.activeElement);
      note.replaceChildren(); bar.noteKey = key;
      if (key) {
        note.append(notice.text);
        if (notice.settings) { const b = doc.createElement('button'); b.type = 'button'; b.className = 'pr-cap-btn'; b.dataset.cap = 'settings'; b.textContent = tr('captions.open-settings'); note.append(' ', b); }
      }
      if (hadFocus) (note.querySelector('button') || ov).focus({ preventScroll: true }); // the show's keys keep working when the message goes
    }
    const w = ov.clientWidth || 1280; // the font size follows the window, so LINE_CHARS characters fit
    el.style.fontSize = `${Math.max(12, Math.min(64, Math.round(w * 0.9 / (LINE_CHARS * 0.52))))}px`;
    el.dataset.show = String(lines.length > 0 || !!(operator && notice));
  }
  function paintAll() {
    for (const bar of [...bars]) paint(bar);
    clearTimeout(expiry); expiry = null;
    const next = buffer.nextExpiry(now());
    if (next != null) expiry = setTimeout(paintAll, next + 20);
  }
  function say(text, { settings = false } = {}) {
    notice = { text, settings }; clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice = null; paintAll(); }, NOTICE_MS);
    paintAll();
  }
  const clearNotice = () => { notice = null; clearTimeout(noticeTimer); };

  /* ---------- the engine ---------- */
  async function start() {
    if (phase !== 'off') return;
    const my = ++gen; set('starting'); clearNotice(); paintAll();
    const stale = () => gen !== my;
    try {
      const st = await api.status();
      if (stale()) return;
      if (!st.available) { set('off'); return say(st.reason === 'unsupported' ? tr('captions.unsupported') : st.reason === 'meeting' ? tr('captions.err-meeting') : tr('captions.not-installed', { size: `${Math.round(st.bytes / 2 ** 20)} MB` }), { settings: st.reason === 'not-installed' }); }
      try { held = await micSource.acquire(); } catch (e) { if (stale()) return; set('off'); return say(tr('captions.mic-unavailable', { err: e.message })); } // a start already canceled keeps quiet
      if (stale()) { held.release(); held = null; return; }
      let gone = false, armed = false; // gone: the worker ended after it was ready but before the audio was connected; armed: only then does an 'off' count (an earlier one belongs to a worker stopped just before)
      off = [ // listening before the worker starts, so an early end is never missed
        api.onText(({ text }) => { buffer.push(text, now()); paintAll(); }),
        api.onState((s) => { if (s.error) say(s.error); if (s.phase === 'off') { if (phase === 'on') stop({ remote: true }); else if (armed) gone = true; } }),
      ];
      await api.start(); // the speech model loads here (seconds)
      armed = true;
      if (stale()) { api.stop().catch(() => {}); held?.release(); held = null; return; }
      ctx = new AudioContext({ sampleRate: 16000 });
      await ctx.audioWorklet.addModule('./meeting-worklet.js');
      if (stale()) { teardownAudio(); api.stop().catch(() => {}); return; }
      const sink = ctx.createGain(); sink.gain.value = 0; sink.connect(ctx.destination); // keeps the graph running without playing anything
      node = new AudioWorkletNode(ctx, 'folio-pcm16');
      node.port.onmessage = (e) => api.push(e.data);
      ctx.createMediaStreamSource(held.stream).connect(node); node.connect(sink);
      if (gone) throw new Error(tr('captions.err-died'));
      set('on');
    } catch (e) {
      if (stale()) return;
      teardownAudio(); await api.stop().catch(() => {});
      if (stale()) return; // stopped, or started again, while this cleanup waited
      set('off'); say(e.message || String(e));
    }
  }
  function teardownAudio() {
    for (const u of off) u(); off = [];
    if (node) { node.port.onmessage = null; try { node.disconnect(); } catch { /* already gone */ } node = null; }
    ctx?.close().catch(() => {}); ctx = null;
    held?.release(); held = null;
  }
  /** turns captions off and ends the speech worker at once, so its models leave memory */
  async function stop({ remote = false } = {}) {
    if (phase === 'off' && !held && !ctx) return;
    gen++; teardownAudio(); buffer.clear(); set('off'); paintAll();
    if (!remote) await api.stop().catch(() => {});
  }
  const toggle = () => (phase === 'off' ? start() : stop());

  return { start, stop, toggle, attach, say, subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); }, get phase() { return phase; } };
}
