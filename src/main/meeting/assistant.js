// Folio — the meeting assistant: answers a question about the live transcript through the AI provider chosen in
// Settings → AI (the person's own key; a subscription once chat mode allows one). Runs in the main process, one question
// at a time, and only when the person asks: nothing is sent on its own. The key never leaves the main process.
import { availability, buildAsk, PRESETS, MAX_TOKENS } from './assistant-core.js';

/**
 * deps: { ai: () => chat service or null (meetingAi, meetingProvider), recorder: () => ({ on, assistantOn, noticeSeen, language }),
 *         segments: () => current recording's lines or null, emit: (event) => void, ack: (providerId) => void }
 */
export function createAssistant({ ai, recorder, segments, emit, ack }) {
  let run = null, seq = 0;

  async function status() {
    const r = recorder();
    const chat = ai();
    const info = chat ? await chat.meetingAi().catch(() => null) : null;
    // the notice names the provider: one seen for another provider (or address) is not enough
    const a = availability({ recorderOn: r.on, assistantOn: r.assistantOn, ai: info });
    if (a.available && !segments()) Object.assign(a, { available: false, reason: 'idle' }); // still starting, or already saved: nothing to ask about
    return { ...a, provider: info?.label || '', noticeSeen: !!info?.id && r.noticeFor === info.id, presets: PRESETS };
  }

  async function ask({ preset, question } = {}) {
    if (run) throw new Error('Wait for the answer, or stop it.');
    const id = ++seq, ctrl = new AbortController();
    run = { id, ctrl }; // reserved before the first await, so two clicks cannot both send
    let req;
    try {
      if (preset && !PRESETS.includes(preset)) throw new Error('Unknown question.');
      const st = await status();
      if (!st.available) throw new Error('The meeting assistant is not available.');
      if (!st.noticeSeen) throw new Error('Read the note about what is sent first.');
      const lines = segments();
      if (!lines) throw new Error('No meeting is being recorded.');
      req = buildAsk({ segments: lines, preset, question, language: recorder().language || '' });
    } catch (e) { run = null; throw e; }
    emit({ id, type: 'start', preset: preset || null, lines: req.lines });
    (async () => {
      try {
        const provider = await ai().meetingProvider({ maxTokens: MAX_TOKENS });
        if (ctrl.signal.aborted) throw new Error('stopped');
        const r = await provider.stream({ system: req.system, messages: req.messages, tools: [], signal: ctrl.signal, onText: (d) => emit({ id, type: 'text', text: d }) });
        emit({ id, type: 'done', cut: r?.stop === 'length' });
      } catch (e) {
        emit(ctrl.signal.aborted ? { id, type: 'stopped' } : { id, type: 'error', message: e.message });
      } finally { if (run?.id === id) run = null; }
    })();
    return { id };
  }

  return {
    status,
    ask,
    stop() { run?.ctrl.abort(); return true; },
    async acknowledge() { const chat = ai(); const info = chat ? await chat.meetingAi().catch(() => null) : null; if (info?.id) ack(info.id); return status(); },
    busy: () => !!run,
  };
}
