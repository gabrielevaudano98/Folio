// Folio — AI Writer in the main process: one completion, no tools, through the provider chosen for chat mode.
// Only the chosen text, the note's title and a little context reach the model (renderer/write-ai.js decides what and how
// much; this file checks it again). Nothing is stored. One request at a time, stopped by `ai:assist-stop`.
import { normalizeRequest, buildPrompt, refusal, LIMITS } from '../../renderer/write-ai.js';
import { lockedTarget } from '../locks.js';

const REFUSALS = {
  setup: 'Set up the chat in Settings → AI first.',
  off: 'Folio is set to read-only for AI. Turn on "Let AI edit notes" to let AI Writer change text.',
  locked: 'This page is locked. Unlock it to let AI Writer change it.',
  recording: 'A meeting is being recorded, so a model on this computer is not used now. Pick a provider with an API key, or try again after the recording.',
};

/**
 * The policy for an AI Writer write (Accept), as a function to call right before the bytes go to disk (writeAtomic's `guard`).
 * It remembers the folder it was made for: if another folder has been opened since, it refuses, so a note of the old folder is
 * never judged against (or saved under) the locks of the new one. Throws the message to show; synchronous on purpose.
 */
export function aiWriteGuard(settings, rel) {
  const root = settings.workspace;
  return () => {
    if (settings.workspace !== root) throw new Error('The folder changed, so nothing was written.');
    if (!settings.allowWrite) throw new Error('Folio is set to read-only for AI. Turn on "Let AI edit notes" to let AI Writer change text.');
    const hit = lockedTarget(settings.lockedPages, root, rel); if (hit) throw new Error(`${hit} is locked in Folio. Unlock it to let AI Writer change it.`);
  };
}

/**
 * deps: { h, send(event), settings, notes, ai: { provider({maxTokens}), info() -> {local} }, recording(): boolean }
 * Channels: `ai:assist` starts a request ({ id, path, workspace, request }) and answers at once; the answer streams as
 * `ai:assist-event` ({ id, type: 'text' | 'done' | 'error' | 'stopped' }); `ai:assist-stop` ({ id }) aborts it.
 */
export function createWriter({ h, send, settings, notes, ai, recording, ready = async () => true }) {
  const pinOf = () => ai.pin?.();
  let run = null;

  h('ai:assist', async (p) => {
    if (run) throw new Error('AI Writer is already working. Stop it first.');
    if (!p || typeof p !== 'object') throw new Error('Bad request.');
    const id = p.id;
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Bad request.');
    const ctrl = new AbortController(); run = { id, ctrl, root: settings.workspace }; // reserved before any await: two requests cannot both start
    try {
      if (!settings.workspace) throw new Error('Open a folder first.');
      if (typeof p.workspace === 'string' && p.workspace !== settings.workspace) throw new Error('The folder changed, so nothing was sent.');
      if (typeof p.path !== 'string' || !p.path || p.path.length > LIMITS.path) throw new Error('Open a note first.');
      let rel; try { rel = notes.relOf(notes.resolve(p.path, { mustBeNote: true, notRoot: true })); } catch (e) { throw new Error(`That note cannot be used: ${e.message}`); }
      const req = normalizeRequest(p.request);
      const pin = pinOf(); // read once, before any await: the info, the readiness check and the provider all use this one
      const info = await ai.info(pin);
      const why = refusal({ action: req.action, allowWrite: !!settings.allowWrite, locked: !!lockedTarget(settings.lockedPages, settings.workspace, rel), ready: !!(await ready(pin)), local: !!info?.local, recording: !!recording() });
      if (why) throw new Error(REFUSALS[why]);
      const prompt = buildPrompt(req);
      const provider = await ai.provider({ maxTokens: prompt.maxTokens }, pin); // throws the same "add your key" messages as the chat
      if (ctrl.signal.aborted) throw new Error('stopped');
      if (settings.workspace !== run.root) throw new Error('The folder changed, so nothing was sent.');
      if (info?.local && recording()) throw new Error(REFUSALS.recording); // a recording may have started while a local model was loading
      stream(id, ctrl, provider, prompt);
    } catch (e) { run = null; throw e; }
    return { id };
  });

  function stream(id, ctrl, provider, prompt) {
    const root = run.root; let out = '', cut = false;
    const live = () => !ctrl.signal.aborted && settings.workspace === root;
    (async () => {
      try {
        const r = await provider.stream({
          system: prompt.system, messages: [{ role: 'user', text: prompt.user }], tools: [], signal: ctrl.signal,
          onText: (d) => {
            if (!live() || cut) return;
            out += d;
            if (out.length > prompt.cap) { out = out.slice(0, prompt.cap); cut = true; send({ id, type: 'text', text: '' }); ctrl.abort(); return; }
            send({ id, type: 'text', text: d });
          },
        });
        if (r?.stop === 'length' || r?.complete === false) cut = true; // an answer that ended without the provider's closing event may be truncated: it can be read, not accepted
        if (!live() && !cut) throw Object.assign(new Error('stopped'), { name: 'AbortError' });
        send({ id, type: 'done', text: out, cut });
      } catch (e) {
        if (cut) send({ id, type: 'done', text: out, cut: true }); // stopped by the output bound: what came is kept, marked as cut
        else send(ctrl.signal.aborted || settings.workspace !== root ? { id, type: 'stopped' } : { id, type: 'error', message: e.message });
      } finally { if (run?.id === id) run = null; }
    })();
  }

  h('ai:assist-stop', async (id) => { if (run && (id == null || run.id === id)) run.ctrl.abort(); return true; });
  return { abort() { run?.ctrl.abort(); }, busy: () => !!run };
}
