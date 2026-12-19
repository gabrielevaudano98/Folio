// Folio — chat providers. One interface over Anthropic, OpenAI (and compatible endpoints) and Google.
//   provider.stream({ system, messages, tools, signal, onText }) -> { text, toolCalls: [{id,name,args}], stop, usage }
// Messages are neutral: { role:'user', text } | { role:'assistant', text, toolCalls } | { role:'tool', results:[{id,name,text,isError}] }.
// Pure Node (global fetch): tested against a fake server in test/chat-providers.test.mjs. The key is only ever put in a header
// of a request to the provider's own host and never appears in an error message.

/** model ids offered when OpenAI's own list cannot be read (or is empty): the person can always pick one, or type another */
export const PLAN_MODELS = ['gpt-5', 'gpt-5-mini', 'gpt-4.1', 'gpt-4.1-mini', 'o4-mini'];
/** keeps the ids a chat can use: drops embeddings, speech, images, moderation and the like */
export const chatModelIds = (ids) => [...new Set(ids.map(String))].filter((id) => /^(gpt-|o\d|chatgpt-|codex-)/i.test(id) && !/(embed|whisper|tts|transcribe|audio|realtime|image|dall|moderation|search-preview|instruct)/i.test(id)).sort();

export const PROVIDERS = {
  anthropic: { label: 'Anthropic', host: 'https://api.anthropic.com', models: ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5'], custom: false },
  openai: { label: 'OpenAI', host: 'https://api.openai.com/v1', models: [], custom: true },
  google: { label: 'Google', host: 'https://generativelanguage.googleapis.com', models: [], custom: false },
  // OpenAI-compatible services with a fixed address: the same adapter, their own key
  openrouter: { label: 'OpenRouter', host: 'https://openrouter.ai/api/v1', models: [], custom: false, wire: 'openai' },
  local: { label: 'On this computer', host: 'http://127.0.0.1', models: [], custom: false, wire: 'openai', local: true },
  // the person's ChatGPT Plus or Pro plan through OpenAI's "Sign in with ChatGPT" for open-source apps (openai-plan.js); the key is the access token
  'openai-plan': { label: 'ChatGPT plan (Plus or Pro)', host: 'https://api.openai.com/v1', models: PLAN_MODELS, custom: false, wire: 'responses', plan: true },
  xai: { label: 'xAI (Grok)', host: 'https://api.x.ai/v1', models: [], custom: false, wire: 'openai' },
};
/** Reasoning effort (#435): sent only where it is known to work with tool use and Folio's stored messages. OpenAI's own API and the ChatGPT plan
 *  take it for the o-series and gpt-5 models. Anthropic's extended thinking needs its thinking blocks sent back with every tool result and Google's
 *  needs thought signatures, which Folio does not keep, so those providers offer no effort setting. */
export const EFFORTS = ['low', 'medium', 'high'];
export const supportsEffort = (provider, model) => (provider === 'openai' || provider === 'openai-plan') && /^(o\d|gpt-5)/i.test(String(model || ''));
export const DEFAULT_MODEL = { anthropic: 'claude-sonnet-5-5', openai: '', google: '', openrouter: '', xai: '', local: '', 'openai-plan': '' };

export class ProviderError extends Error { constructor(msg, status) { super(msg); this.status = status; } }

/** the tools the model may call, grouped as one namespace (OpenAI's plan route takes function tools in namespaces) */
export const PLAN_NAMESPACE = 'folio';

/** an endpoint the person typed: https anywhere, http only for this computer (local models) */
export function checkEndpoint(url) {
  let u; try { u = new URL(url); } catch { throw new ProviderError('That address is not a valid URL.'); }
  const local = ['localhost', '127.0.0.1', '[::1]', '::1'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) throw new ProviderError('Use https, or http only for a model on this computer.');
  if (u.username || u.password) throw new ProviderError('Leave the user name and password out of the address.');
  if (u.search || u.hash) throw new ProviderError('Leave the ? and # parts out of the address.');
  return u.toString().replace(/\/+$/, '');
}

async function* sse(res, signal) {
  const dec = new TextDecoder(); let buf = '';
  for await (const chunk of res.body) {
    if (signal?.aborted) throw Object.assign(new Error('The request was stopped.'), { name: 'AbortError' });
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.search(/\r?\n\r?\n/)) >= 0) {
      const block = buf.slice(0, i); buf = buf.slice(i).replace(/^\r?\n\r?\n/, '');
      const data = block.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, '')).join('\n');
      if (data && data !== '[DONE]') { try { yield JSON.parse(data); } catch { /* a keep-alive or comment */ } }
    }
  }
}

async function post(fetchImpl, url, headers, body, signal, secret, seen) {
  let res;
  try { res = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal, redirect: 'error' /* a redirect would carry the key's header to another host */ }); }
  catch (e) { if (signal?.aborted) throw e; throw Object.assign(new ProviderError(`Could not reach the provider: ${e.cause?.code || e.message}`), { kind: 'network' }); }
  try { seen?.((name) => res.headers.get(name)); } catch { /* a reader that fails never stops the answer */ }
  if (!res.ok) {
    let detail = ''; try { const j = await res.json(); detail = j?.error?.message || j?.message || ''; } catch { /* not json */ }
    const hint =
      res.status === 401 || res.status === 403
        ? 'The key was refused. Check it in Settings → AI.'
        : res.status === 429
          ? 'The provider says you are over a limit. Try again in a moment.'
          : res.status === 404
            ? 'The provider does not know that model. Check the model name in Settings → AI.'
            : '';
    if (secret) detail = String(detail).split(secret).join('[key]'); // a server must not be able to hand the key back through an error
    throw new ProviderError([hint, String(detail).slice(0, 300) || `HTTP ${res.status}`].filter(Boolean).join(' '), res.status);
  }
  return res;
}

const schemaOf = (t) => t.schema;
/** Gemini accepts a subset of JSON Schema */
function geminiSchema(s) {
  if (!s || typeof s !== 'object') return s;
  if (Array.isArray(s)) return s.map(geminiSchema);
  const out = {};
  for (const k of ['type', 'description', 'enum', 'required', 'format', 'nullable']) if (s[k] !== undefined) out[k] = s[k];
  if (s.properties) out.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, geminiSchema(v)]));
  if (s.items) out.items = geminiSchema(s.items);
  if (out.type === 'object' && !out.properties) out.properties = {};
  return out;
}
/** an assistant turn with neither text nor tool calls would be rejected by the providers */
const keepable = (m) => m.role !== 'assistant' || !!m.text || !!m.toolCalls?.length;
/** what the model reads for a person's message: the notes attached to it (if any), then the words */
const userText = (m) => (m.context ? `${m.context}\n\n${m.text}` : m.text);
const dataUrl = (x) => `data:${x.mime};base64,${x.data}`;
const parseArgs = (s) => { if (!s) return {}; try { return JSON.parse(s); } catch { return { _unparsed: s }; } };

function anthropic({ key, fetchImpl, baseUrl, model, maxTokens = 8192, seen }) {
  const host = baseUrl || PROVIDERS.anthropic.host;
  const toWire = (messages) => messages.filter(keepable).map((m) => {
    if (m.role === 'user')
      return {
        role: 'user',
        content: m.media?.length
          ? [
              ...m.media.map((x) =>
                x.kind === 'pdf'
                  ? { type: 'document', source: { type: 'base64', media_type: x.mime, data: x.data } }
                  : { type: 'image', source: { type: 'base64', media_type: x.mime, data: x.data } },
              ),
              { type: 'text', text: userText(m) },
            ]
          : userText(m),
      };
    if (m.role === 'assistant') return { role: 'assistant', content: [...(m.text ? [{ type: 'text', text: m.text }] : []), ...(m.toolCalls || []).map((c) => ({ type: 'tool_use', id: c.id, name: c.name, input: c.args || {} }))] };
    return { role: 'user', content: m.results.map((r) => ({ type: 'tool_result', tool_use_id: r.id, content: r.text, ...(r.isError ? { is_error: true } : {}) })) };
  });
  return {
    async stream({ system, messages, tools, signal, onText }) {
      // Prompt caching: the tools and the system prompt are the same on every step of a turn, and the conversation so far is the
      // same prefix on the next step, so three breakpoints (end of tools, end of system, end of the last message) let each step
      // read what the one before wrote at a fraction of the price. A prefix too short to cache is simply not cached.
      const cache = { cache_control: { type: 'ephemeral' } };
      const wireTools = tools?.length ? tools.map((t, i) => ({ name: t.name, description: t.description, input_schema: schemaOf(t), ...(i === tools.length - 1 ? cache : {}) })) : null;
      const wireMessages = toWire(messages);
      const last = wireMessages[wireMessages.length - 1];
      if (last) last.content = typeof last.content === 'string' ? [{ type: 'text', text: last.content, ...cache }] : last.content.map((b, i, a) => (i === a.length - 1 ? { ...b, ...cache } : b));
      const body = { model, max_tokens: maxTokens, stream: true, system: [{ type: 'text', text: system, ...cache }], messages: wireMessages, ...(wireTools ? { tools: wireTools } : {}) };
      const res = await post(fetchImpl, `${host}/v1/messages`, { 'x-api-key': key, 'anthropic-version': '2023-06-01' }, body, signal, key, seen);
      let text = ''; const blocks = new Map(); let stop = 'end', usage = {};
      for await (const ev of sse(res, signal)) {
        if (ev.type === 'message_start') { const u = ev.message?.usage || {}; usage.input = u.input_tokens; if (u.cache_read_input_tokens) usage.cacheRead = u.cache_read_input_tokens; if (u.cache_creation_input_tokens) usage.cacheWrite = u.cache_creation_input_tokens; }
        else if (ev.type === 'content_block_start' && ev.content_block?.type === 'tool_use') blocks.set(ev.index, { id: ev.content_block.id, name: ev.content_block.name, json: '' });
        else if (ev.type === 'content_block_delta') {
          if (ev.delta?.type === 'text_delta') { text += ev.delta.text; onText?.(ev.delta.text); }
          else if (ev.delta?.type === 'input_json_delta') { const b = blocks.get(ev.index); if (b) b.json += ev.delta.partial_json; }
        } else if (ev.type === 'message_delta') { if (ev.delta?.stop_reason) stop = ev.delta.stop_reason === 'tool_use' ? 'tools' : ev.delta.stop_reason === 'max_tokens' ? 'length' : 'end'; if (ev.usage?.output_tokens != null) usage.output = ev.usage.output_tokens; }
        else if (ev.type === 'error') throw new ProviderError(ev.error?.message || 'The provider stopped the answer.');
      }
      return { text, toolCalls: [...blocks.values()].map((b) => ({ id: b.id, name: b.name, args: parseArgs(b.json) })), stop, usage };
    },
  };
}

function openai({ key, fetchImpl, baseUrl, model, maxTokens, effort, seen }) {
  const host = baseUrl ? checkEndpoint(baseUrl) : PROVIDERS.openai.host;
  const toWire = (system, messages) => {
    const out = [{ role: 'system', content: system }];
    for (const m of messages.filter(keepable)) {
      if (m.role === 'user')
        out.push({
          role: 'user',
          content: m.media?.length
            ? [
                { type: 'text', text: userText(m) },
                ...m.media.map((x) =>
                  x.kind === 'pdf'
                    ? { type: 'file', file: { filename: x.name, file_data: dataUrl(x) } }
                    : { type: 'image_url', image_url: { url: dataUrl(x) } },
                ),
              ]
            : userText(m),
        });
      else if (m.role === 'assistant')
        out.push({
          role: 'assistant',
          content: m.text || null,
          ...(m.toolCalls?.length
            ? { tool_calls: m.toolCalls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args || {}) } })) }
            : {}),
        });
      else for (const r of m.results) out.push({ role: 'tool', tool_call_id: r.id, content: r.isError ? `Error: ${r.text}` : r.text });
    }
    return out;
  };
  return {
    async stream({ system, messages, tools, signal, onText }) {
      // OpenAI's own API wants max_completion_tokens, which also counts a reasoning model's hidden thinking: four times the
      // answer's cap leaves room for it. Compatible services (OpenRouter, xAI, local servers) take max_tokens.
      const cap = !maxTokens ? {} : host === PROVIDERS.openai.host ? { max_completion_tokens: maxTokens * 4 } : { max_tokens: maxTokens };
      const body = {
        model,
        stream: true,
        stream_options: { include_usage: true },
        ...cap,
        ...(effort && host === PROVIDERS.openai.host && supportsEffort('openai', model) ? { reasoning_effort: effort } : {}),
        messages: toWire(system, messages),
        ...(tools?.length
          ? { tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: schemaOf(t) } })) }
          : {}),
      };
      const res = await post(fetchImpl, `${host}/chat/completions`, key ? { authorization: `Bearer ${key}` } : {}, body, signal, key, seen);
      let text = ''; const calls = new Map(); let stop = 'end', usage = {};
      for await (const ev of sse(res, signal)) {
        if (ev.error) throw new ProviderError(ev.error.message || 'The provider stopped the answer.');
        if (ev.usage) { const c = ev.usage.prompt_tokens_details?.cached_tokens || 0; usage = { input: Math.max(0, (ev.usage.prompt_tokens || 0) - c), output: ev.usage.completion_tokens, ...(c ? { cacheRead: c } : {}) }; } // prompt_tokens counts the cached ones too: input is what was not
        const ch = ev.choices?.[0]; if (!ch) continue;
        if (ch.delta?.content) { text += ch.delta.content; onText?.(ch.delta.content); }
        for (const tc of ch.delta?.tool_calls || []) {
          const c = calls.get(tc.index ?? 0) || { id: '', name: '', json: '' };
          if (tc.id) c.id = tc.id; if (tc.function?.name) c.name += tc.function.name; if (tc.function?.arguments) c.json += tc.function.arguments;
          calls.set(tc.index ?? 0, c);
        }
        if (ch.finish_reason) stop = ch.finish_reason === 'tool_calls' ? 'tools' : ch.finish_reason === 'length' ? 'length' : 'end';
      }
      const toolCalls = [...calls.values()].map((c, i) => ({ id: c.id || `call_${i}`, name: c.name, args: parseArgs(c.json) }));
      return { text, toolCalls, stop: toolCalls.length ? 'tools' : stop, usage };
    },
  };
}

/**
 * OpenAI's Responses API as the ChatGPT-plan route wants it: stateless (store:false), streamed, the history sent in `input`,
 * the system prompt as `instructions`, no max_output_tokens, function tools inside one namespace. A stream counts as an answer
 * only after response.completed; failed, incomplete and cut streams are errors (an incomplete answer is never kept).
 */
function responses({ key, fetchImpl, baseUrl, model, effort }) {
  const host = baseUrl || PROVIDERS['openai-plan'].host;
  const toWire = (messages) => {
    const out = [];
    for (const m of messages.filter(keepable)) {
      if (m.role === 'user') out.push({ type: 'message', role: 'user', content: m.media?.length ? [{ type: 'input_text', text: userText(m) }, ...m.media.map((x) => ({ type: 'input_image', image_url: dataUrl(x) }))] : userText(m) });
      else if (m.role === 'assistant') {
        if (m.text) out.push({ type: 'message', role: 'assistant', content: m.text });
        for (const c of m.toolCalls || []) out.push({ type: 'function_call', call_id: c.id, name: c.name, namespace: PLAN_NAMESPACE, arguments: JSON.stringify(c.args || {}) });
      } else for (const r of m.results) out.push({ type: 'function_call_output', call_id: r.id, name: r.name, namespace: PLAN_NAMESPACE, output: r.isError ? `Error: ${r.text}` : r.text });
    }
    return out;
  };
  const failure = (e) => {
    const code = e?.code || '';
    if (code === 'subscription_sharing_usage_limit_exceeded') return 'The share of your ChatGPT plan that Folio may use is used up for now. Try again later, or raise the limit in ChatGPT settings.';
    if (code === 'subscription_sharing_usage_unavailable') return 'ChatGPT plan use is not available right now. Try again in a moment.';
    return String(e?.message || 'The provider stopped the answer.').slice(0, 300);
  };
  return {
    async stream({ system, messages, tools, signal, onText }) {
      const body = { model, store: false, stream: true, instructions: system, input: toWire(messages), ...(effort && supportsEffort('openai-plan', model) ? { reasoning: { effort } } : {}),
        ...(tools?.length ? { tools: [{ type: 'namespace', name: PLAN_NAMESPACE, description: 'Tools for reading and changing the notes in the open folder', tools: tools.map((t) => ({ type: 'function', name: t.name, description: t.description, parameters: schemaOf(t) })) }] } : {}) };
      const res = await post(fetchImpl, `${host}/responses`, { authorization: `Bearer ${key}` }, body, signal, key);
      let text = '', completed = false; const stop = 'end'; let usage = {}; const calls = new Map(); // by output index
      for await (const ev of sse(res, signal)) {
        if (ev.type === 'response.output_text.delta' && typeof ev.delta === 'string') { text += ev.delta; onText?.(ev.delta); }
        else if (ev.type === 'response.output_item.added' && ev.item?.type === 'function_call') calls.set(ev.output_index ?? calls.size, { id: ev.item.call_id, name: ev.item.name, json: ev.item.arguments || '' });
        else if (ev.type === 'response.function_call_arguments.delta') { const c = calls.get(ev.output_index); if (c) c.json += ev.delta || ''; }
        else if (ev.type === 'response.output_item.done' && ev.item?.type === 'function_call') calls.set(ev.output_index ?? calls.size, { id: ev.item.call_id, name: ev.item.name, json: ev.item.arguments ?? calls.get(ev.output_index)?.json ?? '' });
        else if (ev.type === 'response.completed') {
          completed = true; const u = ev.response?.usage || {}; const c = u.input_tokens_details?.cached_tokens || 0;
          usage = { input: Math.max(0, (u.input_tokens || 0) - c), output: u.output_tokens, ...(c ? { cacheRead: c } : {}) };
        } else if (ev.type === 'response.incomplete') throw new ProviderError(`OpenAI ended the answer early (${String(ev.response?.incomplete_details?.reason || 'incomplete').slice(0, 60)}). Try again, or ask for less at a time.`);
        else if (ev.type === 'response.failed') throw new ProviderError(failure(ev.response?.error));
        else if (ev.type === 'error') throw new ProviderError(failure(ev.error || ev));
      }
      if (!completed) throw new ProviderError('The answer was cut off before it finished. Try again.');
      const toolCalls = [...calls.entries()].sort((a, b) => a[0] - b[0]).map(([, c], i) => ({ id: c.id || `call_${i}`, name: c.name, args: parseArgs(c.json) }));
      return { text, toolCalls, stop: toolCalls.length ? 'tools' : stop, usage };
    },
  };
}

function google({ key, fetchImpl, baseUrl, model, maxTokens }) {
  const host = baseUrl || PROVIDERS.google.host;
  const toWire = (messages) => messages.filter(keepable).map((m) => {
    if (m.role === 'user') return { role: 'user', parts: [{ text: userText(m) }, ...(m.media || []).map((x) => ({ inlineData: { mimeType: x.mime, data: x.data } }))] };
    if (m.role === 'assistant') return { role: 'model', parts: [...(m.text ? [{ text: m.text }] : []), ...(m.toolCalls || []).map((c) => ({ functionCall: { name: c.name, args: c.args || {} } }))] };
    return { role: 'user', parts: m.results.map((r) => ({ functionResponse: { name: r.name, response: r.isError ? { error: r.text } : { result: r.text } } })) };
  });
  return {
    async stream({ system, messages, tools, signal, onText }) {
      const body = {
        systemInstruction: { parts: [{ text: system }] },
        contents: toWire(messages),
        ...(maxTokens ? { generationConfig: { maxOutputTokens: maxTokens } } : {}),
        ...(tools?.length
          ? { tools: [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parameters: geminiSchema(schemaOf(t)) })) }] }
          : {}),
      };
      const res = await post(fetchImpl, `${host}/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, { 'x-goog-api-key': key }, body, signal, key);
      let text = ''; const toolCalls = []; let stop = 'end', usage = {};
      for await (const ev of sse(res, signal)) {
        if (ev.error) throw new ProviderError(ev.error.message || 'The provider stopped the answer.');
        if (ev.usageMetadata) { // thinking tokens are billed as output
           const c = ev.usageMetadata.cachedContentTokenCount || 0; usage = { input: Math.max(0, (ev.usageMetadata.promptTokenCount || 0) - c), output: (ev.usageMetadata.candidatesTokenCount || 0) + (ev.usageMetadata.thoughtsTokenCount || 0), ...(c ? { cacheRead: c } : {}) }; }
        const c = ev.candidates?.[0]; if (!c) continue;
        for (const p of c.content?.parts || []) {
          if (p.text) { text += p.text; onText?.(p.text); }
          if (p.functionCall) toolCalls.push({ id: `g${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}_${toolCalls.length}`, name: p.functionCall.name, args: p.functionCall.args || {} });
        }
        if (c.finishReason === 'MAX_TOKENS') stop = 'length';
      }
      return { text, toolCalls, stop: toolCalls.length ? 'tools' : stop, usage };
    },
  };
}

/** @param {{provider:string,key:string,model:string,baseUrl?:string,fetchImpl?:typeof fetch,maxTokens?:number}} o — `maxTokens` caps the answer */
export function createProvider({ provider, key, model, baseUrl, fetchImpl = globalThis.fetch, maxTokens, effort, seen }) {
  if (!PROVIDERS[provider]) throw new ProviderError('Unknown provider.');
  if (!model) throw new ProviderError('Choose a model in Settings → AI.');
  if (!key && !(provider === 'openai' && baseUrl)) throw new ProviderError('Add an API key in Settings → AI.');
  const wire = PROVIDERS[provider].wire || provider;
  const o = { key, model, baseUrl: wire === 'openai' && provider !== 'openai' ? baseUrl || PROVIDERS[provider].host : baseUrl, fetchImpl, ...(seen ? { seen } : {}), ...(maxTokens ? { maxTokens } : {}), ...(EFFORTS.includes(effort) ? { effort } : {}) };
  return wire === 'anthropic' ? anthropic(o) : wire === 'google' ? google(o) : wire === 'responses' ? responses(o) : openai(o);
}

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]', '::1'];
/**
 * What the meeting assistant may use from chat mode's settings, without the key: the provider's name as the person should
 * read it (a custom OpenAI-compatible address shows its host), whether it runs on this computer (the local provider, or an
 * OpenAI-compatible address on localhost), and whether it can answer (a model and a key, or a custom address).
 */
export function meetingProviderInfo({ provider, model, openaiBase = '', hasKey }) {
  const info = PROVIDERS[provider];
  if (!info) return { provider: '', label: '', local: false, ready: false };
  let host = '';
  if (provider === 'openai' && openaiBase) { try { host = new URL(openaiBase).hostname; } catch { host = ''; } }
  const local = !!info.local || (!!host && LOCAL_HOSTS.includes(host));
  const label = host ? `${host} (OpenAI-compatible)` : info.label;
  const ready = !local && !!model && (!!hasKey || (provider === 'openai' && !!openaiBase));
  return { provider, label, local, ready, id: `${provider}|${host}` };
}
