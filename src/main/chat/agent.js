// Folio — the chat agent loop. Pure: the provider, the tool runner and the approval are arguments, so it is tested without a
// network or Electron (test/chat-agent.test.mjs).
import { add as addUsage } from './usage.js';
const SKIPPED = 'The person skipped this step. Do not retry it unless they ask.';
export const LIMITS = { steps: 24, toolResultChars: 30000, contextChars: 400000 };

const asText = (v) => (typeof v === 'string' ? v : JSON.stringify(v, null, 2) ?? '');
const clip = (s) => (s.length > LIMITS.toolResultChars ? s.slice(0, LIMITS.toolResultChars) + `\n[cut: ${s.length - LIMITS.toolResultChars} more characters. Ask for a narrower range or section.]` : s);

/** drops the oldest tool results from a copy of the messages until the text fits the budget */
export function fitContext(messages, budget = LIMITS.contextChars) {
  const shrink = (v) => (typeof v === 'string' && v.length > 500 ? v.slice(0, 200) + ' […older text removed to save space]' : v);
  const size = (m) => (m.text?.length || 0) + (m.context?.length || 0) + (m.results?.reduce((n, r) => n + r.text.length, 0) || 0) + (m.toolCalls ? JSON.stringify(m.toolCalls).length : 0);
  let total = messages.reduce((n, m) => n + size(m), 0);
  if (total <= budget) return messages;
  const out = messages.map((m) => (m.role === 'tool' ? { ...m, results: m.results.map((r) => ({ ...r })) } : m));
  for (let i = 0; i < out.length - 1 && total > budget; i++) { // note bodies the assistant wrote earlier are the other big part
    const m = out[i]; if (m.role !== 'assistant' || !m.toolCalls?.length) continue;
    const before = JSON.stringify(m.toolCalls).length;
    out[i] = { ...m, toolCalls: m.toolCalls.map((c) => ({ ...c, args: Object.fromEntries(Object.entries(c.args || {}).map(([k, v]) => [k, shrink(v)])) })) };
    total -= before - JSON.stringify(out[i].toolCalls).length;
  }
  for (const m of out) {
    if (total <= budget) break;
    if (m.role !== 'tool') continue;
    for (const r of m.results) { if (total <= budget) break; const was = r.text.length; r.text = '[older result removed to save space; read it again if needed]'; total -= was - r.text.length; }
  }
  for (let i = 0; i < out.length - 1 && total > budget; i++) { // notes attached to older messages: the newest message keeps its notes whole
    const m = out[i]; if (m.role !== 'user' || (m.context?.length || 0) <= 600) continue;
    const c = m.context.slice(0, 400) + '\n[…notes attached to this older message were removed to save space; read them again if needed]'; total -= m.context.length - c.length; out[i] = { ...m, context: c };
  }
  for (let i = 0; i < out.length - 1 && total > budget; i++) { // last resort: long older messages from the person or the model keep their start and end
    const m = out[i]; if ((m.role !== 'user' && m.role !== 'assistant') || (m.text?.length || 0) <= 4000) continue;
    const t = m.text.slice(0, 2000) + '\n[…older text removed to save space…]\n' + m.text.slice(-1000);
    total -= m.text.length - t.length; out[i] = { ...m, text: t };
  }
  return out;
}

/** a short human line for a tool step */
export function describe(name, a = {}) {
  const p = a.path || a.from || a.query || '';
  const to = a.to ? ` → ${a.to}` : '';
  return `${name.replace(/_/g, ' ')}${p ? ' ' + p : ''}${to}`;
}

/**
 * @param {object} d
 * @param {(ctx)=>object} d.provider returns a provider for this turn
 * @param {Array<{name,description,schema,write,annotations}>} d.tools
 * @param {(name,args)=>Promise<any>} d.runTool throws on error
 * @param {(tool,args,ctx)=>Promise<{decision,reason?,remember?}>} d.classify
 * @param {(req)=>Promise<'once'|'chat'|'deny'>} d.ask
 * @param {(ev)=>void} d.emit
 * @param {(conv)=>Promise<void>} d.save
 * @param {()=>boolean} d.allowWrite
 * @param {()=>boolean} [d.web] is the internet switched on (#433)
 * @param {()=>Array} [d.offered] the tools to offer the model this time (default: all of d.tools)
 * @param {(p:string)=>Promise<boolean>} d.exists
 */
export function createAgent(d) {
  const byName = new Map(d.tools.map((t) => [t.name, t]));
  const skipped = new Set(); // tool calls the person cancelled one by one (Skip on a step that has not started)
  return {
    /** cancels one tool call of the turn that is running and has not started yet (or is waiting for approval) */
    skip(id) { skipped.add(String(id)); },
    /** runs one user turn on a conversation; resolves when the model is done, stopped or failed.
     *  `context`: notes attached to the message, kept beside the text so the window shows only what the person typed */
    async run(conv, userText, { system, signal, context = '', files = [] }) {
      skipped.clear();
      conv.messages.push({ role: 'user', text: userText, ...(context ? { context } : {}), ...(files.length ? { files } : {}) });
      let moves = 0, usage = addUsage();
      const aborted = new Promise((r) => signal?.addEventListener('abort', () => r('abort'), { once: true }));
      try {
        for (let step = 0; step < LIMITS.steps; step++) {
          if (signal?.aborted) break;
          const r = await d.provider({}).stream({ system, messages: d.media ? await d.media(conv, fitContext(conv.messages)) : fitContext(conv.messages), tools: d.offered ? d.offered() : d.tools, signal, onText: (delta) => d.emit({ type: 'text', delta }) });
          usage = addUsage(usage, r.usage); conv.usage = addUsage(conv.usage, r.usage);
          const key = d.usageKey?.() || ''; conv.usageBy = { ...conv.usageBy, [key]: addUsage(conv.usageBy?.[key], r.usage) }; // kept per model: each has its own price
          conv.messages.push({ role: 'assistant', text: r.text, toolCalls: r.toolCalls });
          await d.save(conv);
          if (!r.toolCalls.length) { if (r.stop === 'length') d.emit({ type: 'notice', message: 'The answer was cut because it reached the length limit. Ask it to continue.' }); d.emit({ type: 'done', usage }); return; }
          const results = [];
          if (r.toolCalls.length > 1) for (const c of r.toolCalls) d.emit({ type: 'tool', id: c.id, name: c.name, args: c.args, line: describe(c.name, c.args), status: 'queued' }); // so each can be skipped before it starts
          const planCall = r.toolCalls.find((x) => x.name === 'propose_plan'); // a plan goes first and alone: the rest of its batch is not run
          for (const c of r.toolCalls) {
            const res = (text, isError = false) => ({ id: c.id, name: c.name, text: clip(text), isError });
            const base = { type: 'tool', id: c.id, name: c.name, args: c.args, line: describe(c.name, c.args) };
            const tool = byName.get(c.name) || d.extra?.(c.name); // extra: tools that come and go, those of remote servers
            if (signal?.aborted) { d.emit({ ...base, status: 'denied', detail: 'Stopped' }); results.push(res('Stopped by the person.', true)); continue; } // a queued step must not keep a live Skip button
            if (skipped.has(c.id)) { d.emit({ ...base, status: 'denied', detail: 'Skipped' }); results.push(res(SKIPPED, true)); continue; }
            if (planCall && c !== planCall) { d.emit({ ...base, status: 'denied', detail: 'Waiting for the plan' }); results.push(res('Not run: a plan was proposed in the same turn. Wait for the answer, then call the tools for the approved steps in your next turn.', true)); continue; }
            if (!tool) { d.emit({ ...base, status: 'error', detail: 'Unknown tool' }); results.push(res(`Unknown tool ${c.name}.`, true)); continue; }
            if (c.args?._unparsed) { d.emit({ ...base, status: 'error', detail: 'Bad arguments' }); results.push(res('The arguments were not valid JSON. Call the tool again.', true)); continue; }
            if (c.name === 'propose_plan') { // not a file change: the person ticks the steps they approve, and the model is told which
              const steps = Array.isArray(c.args?.steps) ? c.args.steps.slice(0, 20).map((x) => ({ title: String(x?.title ?? '').slice(0, 200), detail: x?.detail ? String(x.detail).slice(0, 400) : undefined })).filter((x) => x.title) : [];
              if (!steps.length) { d.emit({ ...base, status: 'error', detail: 'No steps' }); results.push(res('The plan had no steps. Call propose_plan again with a list of steps.', true)); continue; }
              d.emit({ ...base, status: 'waiting', detail: 'Review the plan' });
              const answer = await Promise.race([d.ask({ id: c.id, name: c.name, args: { steps }, reason: 'Review the plan', remember: false, plan: true }), aborted]);
              if (answer === 'abort') { results.push(res('Stopped by the person.', true)); continue; }
              const picked = Array.isArray(answer) ? [...new Set(answer.filter((i) => Number.isInteger(i) && i >= 0 && i < steps.length))].sort((a, b) => a - b) : [];
              if (!picked.length) { d.emit({ ...base, status: 'denied', detail: 'You declined' }); results.push(res('The person declined the plan. Do nothing from it; ask what they want instead.', true)); continue; }
              const out = `The person approved ${picked.length} of ${steps.length} steps: ${picked.map((i) => `${i + 1}. ${steps[i].title}`).join('; ')}.${
                picked.length < steps.length
                  ? ` Not approved, so leave alone: ${steps
                      .map((x, i) => (picked.includes(i) ? '' : `${i + 1}. ${x.title}`))
                      .filter(Boolean)
                      .join('; ')}.`
                  : ''
              } Do only the approved steps.`;
              d.emit({ ...base, status: 'done', detail: `${picked.length} of ${steps.length} steps approved` }); results.push(res(out)); continue;
            }
            const verdict = await d.classify(tool, c.args, { allowWrite: d.allowWrite(), exists: d.exists, moves, allowOverwrites: !!conv.grants?.overwrites, mode: conv.select?.mode, web: !!d.web?.(), webGranted: !!conv.grants?.web, grants: conv.grants });
            if (verdict.decision === 'deny') { d.emit({ ...base, status: 'denied', detail: verdict.reason }); results.push(res(`Not allowed: ${verdict.reason}`, true)); continue; }
            if (verdict.decision === 'ask') {
              d.emit({ ...base, status: 'waiting', detail: verdict.reason });
              const answer = await Promise.race([d.ask({ id: c.id, name: c.name, args: c.args, reason: verdict.reason, remember: !!verdict.remember, grant: verdict.grant }), aborted]);
              if (answer === 'abort') { results.push(res('Stopped by the person.', true)); continue; }
              if (answer === 'deny') { d.emit({ ...base, status: 'denied', detail: 'You declined' }); results.push(res('The person declined this step. Do not retry it; ask what they want instead.', true)); continue; }
              if (answer === 'chat' && verdict.remember) conv.grants = { ...conv.grants, [verdict.grant || 'overwrites']: true };
            }
            if (skipped.has(c.id)) { d.emit({ ...base, status: 'denied', detail: 'Skipped' }); results.push(res(SKIPPED, true)); continue; }
            if (signal?.aborted) { results.push(res('Stopped by the person.', true)); continue; } // Stop may have arrived while the step was being judged
            try {
              d.emit({ ...base, status: 'run' });
              const out = asText(await d.runTool(c.name, c.args || {}, c.id, { create: !!verdict.create }));
              if (c.name === 'move_note') moves++;
              d.emit({ ...base, status: 'done', detail: out.slice(0, 200) });
              results.push(res(out));
            } catch (e) { d.emit({ ...base, status: 'error', detail: e.message }); results.push(res(e.message || String(e), true)); }
          }
          conv.messages.push({ role: 'tool', results });
          await d.save(conv);
        }
        d.emit(signal?.aborted ? { type: 'done', usage, stopped: true } : { type: 'notice', message: `Stopped after ${LIMITS.steps} steps. Say "continue" to go on.` });
        if (!signal?.aborted) d.emit({ type: 'done', usage });
      } catch (e) {
        if (signal?.aborted) { d.emit({ type: 'done', usage, stopped: true }); return; }
        d.emit({ type: 'error', message: e.message || String(e), ...(e.status ? { status: e.status } : {}), ...(e.kind ? { kind: e.kind } : {}) });
      } finally {
        repair(conv); await d.save(conv).catch(() => {});
      }
    },
  };
}

/** a conversation must end with something a provider accepts: every tool call answered */
export function repair(conv) {
  const last = conv.messages[conv.messages.length - 1];
  if (last?.role === 'assistant' && last.toolCalls?.length) conv.messages.push({ role: 'tool', results: last.toolCalls.map((c) => ({ id: c.id, name: c.name, text: 'Stopped before this ran.', isError: true })) });
}
