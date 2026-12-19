// Folio — dictation in the chat composer. The window opens the microphone (shared with narration and live captions), sends
// 16 kHz audio to the speech worker in its captions mode (on this computer; nothing leaves it) and hands each finished
// phrase to `onText`. The words only land in the message box: sending them is the person's own act, so a spoken request
// goes through the chat like a typed one, with the same tools and the same approvals. Tested in test/chat-dictation.test.mjs.
import { mic as sharedMic } from './shared-mic.js';

/** the default audio path: a 16 kHz worklet that posts PCM blocks to `push`; returns what stops it */
async function pipeAudio(stream, push) {
  const ctx = new AudioContext({ sampleRate: 16000 });
  try { await ctx.audioWorklet.addModule('./meeting-worklet.js'); } catch (e) { ctx.close().catch(() => {}); throw e; }
  const sink = ctx.createGain(); sink.gain.value = 0; sink.connect(ctx.destination); // keeps the graph running without playing anything
  const node = new AudioWorkletNode(ctx, 'folio-pcm16');
  node.port.onmessage = (e) => push(e.data);
  ctx.createMediaStreamSource(stream).connect(node); node.connect(sink);
  return () => { node.port.onmessage = null; try { node.disconnect(); } catch { /* already gone */ } ctx.close().catch(() => {}); };
}

/**
 * `api` is window.folio.captions; `micSource` and `pipe` are for tests. `onText(text)` gets each phrase,
 * `onPhase('off'|'starting'|'on')` the state, `onNotice({ kind, text?, bytes?, err? })` what the person should be told
 * (kind: 'unsupported' | 'meeting' | 'not-installed' | 'mic' | 'error').
 */
export function createDictation({ api = window.folio.captions, micSource = sharedMic, pipe = pipeAudio, onText, onPhase, onNotice } = {}) {
  let phase = 'off', gen = 0, held = null, unpipe = null, off = [];
  const set = (p) => { phase = p; onPhase?.(p); };
  function teardown() {
    for (const u of off) u(); off = [];
    unpipe?.(); unpipe = null;
    held?.release(); held = null;
  }
  async function start() {
    if (phase !== 'off') return;
    const my = ++gen; set('starting');
    const stale = () => gen !== my;
    try {
      const st = await api.status();
      if (stale()) return;
      if (!st.available) { set('off'); return onNotice?.({ kind: st.reason === 'unsupported' ? 'unsupported' : st.reason === 'meeting' ? 'meeting' : 'not-installed', bytes: st.bytes }); }
      try { held = await micSource.acquire(); } catch (e) { if (stale()) return; set('off'); return onNotice?.({ kind: 'mic', err: e.message }); }
      if (stale()) { held.release(); held = null; return; }
      let armed = false, gone = false;
      off = [
        api.onText(({ text }) => { const t = String(text || '').trim(); if (t) onText?.(t); }),
        api.onState((s) => { if (s.error) onNotice?.({ kind: 'error', text: s.error }); if (s.phase === 'off') { if (phase === 'on') stop({ remote: true }); else if (armed) gone = true; } }),
      ];
      await api.start(); // the speech model loads here (seconds)
      armed = true;
      if (stale()) { api.stop().catch(() => {}); teardown(); return; }
      unpipe = await pipe(held.stream, (pcm) => api.push(pcm));
      if (stale()) { teardown(); api.stop().catch(() => {}); return; }
      if (gone) throw new Error('The speech engine stopped.');
      set('on');
    } catch (e) {
      if (stale()) return;
      teardown(); await api.stop().catch(() => {});
      if (stale()) return;
      set('off'); onNotice?.({ kind: 'error', text: e.message || String(e) });
    }
  }
  /** turns dictation off and ends the speech worker at once, so its models leave memory */
  async function stop({ remote = false } = {}) {
    if (phase === 'off' && !held) return;
    gen++; teardown(); set('off');
    if (!remote) await api.stop().catch(() => {});
  }
  return { start, stop, toggle: () => (phase === 'off' ? start() : stop()), get phase() { return phase; } };
}
