// Folio — chat mode in the main process: settings, keys, conversations, the agent run and the IPC the window uses.
// The agent calls tools through the same backend as an outside MCP client, so every guard (workspace boundary, locks,
// "Let AI edit notes", version history, the live ai:edit highlight and undo) applies unchanged.
import fs from 'node:fs/promises';
import { z } from 'zod';
import { PROVIDERS, PLAN_MODELS, chatModelIds, DEFAULT_MODEL, createProvider, checkEndpoint, meetingProviderInfo, supportsEffort, EFFORTS } from './providers.js';
import { createKeyStore } from './keystore.js';
import { createChatStore, pageOf } from './store.js';
import { createAgent } from './agent.js';
import { createAttachments, check as checkFiles, kindsFor } from './attach.js';
import { kindOf, preview as artifactLines } from './artifact.js';
import { classify } from './policy.js';
import { CHAT_TOOLS, runChatTool } from './chat-tools.js';
import path from 'node:path';
import { createWeb, makeImage, saveNew } from './web.js';
import { INSTRUCTIONS_NOTE as FOLIO_MD, MEMORY_NOTE as FOLIO_MEMORY_MD } from './context.js';
import { buildSystem } from './prompt.js';
import * as projects from '../projects.js';
import * as taskStore from './tasks.js';
import { createRemotePool, cleanServer, cleanServers, REMOTE } from './remote-mcp.js';
import { INSTRUCTIONS_NOTE, MEMORY_NOTE, MEMORY_HEADER, LIMITS as CTX, parseMentions, pickRelevant, keywords, contextBlock, memoryLine, askMessage, askMentionSource, mentionSource } from './context.js';
import { createTurnLog } from './turns.js';
import { createPlanStore, createPlanAuth, newHostId, PlanError } from './openai-plan.js';
import { costBy, cleanPrice } from './usage.js';
import { fromHeaders, fromKey, tightest } from './limits.js';
import { assertUnlocked, lockedTarget } from '../locks.js';
import { createWriter } from './writer.js';
import { chatReady } from '../../renderer/chat-route.js';

export const CLIENT = 'Folio chat';

export function createChat({ h, getWin, settings, saveSettings, notes, backend, TOOLS, keyFile, planFile, openExternal, safeStorage, mkdir, trash, guardAsset, askOpenNote, fetchImpl, webFetcher, web: webTest, remote: remoteTest, local, onConfig = null, recording = () => false }) {
  settings.chat = { provider: 'anthropic', models: { ...DEFAULT_MODEL }, openaiBase: '', web: false, ...(settings.chat || {}) };
  settings.chat.models = { ...DEFAULT_MODEL, ...settings.chat.models };
  settings.chat.prices = { ...(settings.chat.prices || {}) }; // price per million tokens, entered by the person, keyed "provider/model"
  const keys = createKeyStore({ file: keyFile, safeStorage });
  // the ChatGPT plan: sign-in through the person's browser, tokens in the OS keychain (openai-plan.js)
  const plan = createPlanAuth({
    store: createPlanStore({ file: planFile, safeStorage }),
    fetchImpl: fetchImpl || globalThis.fetch,
    openExternal,
    hostId: () => {
      if (!settings.chat.planHostId) {
        settings.chat.planHostId = newHostId();
        saveSettings();
      }
      return settings.chat.planHostId;
    },
  });
  const store = createChatStore(() => settings.workspace);
  const send = (convId, ev) => {
    try {
      getWin()?.webContents.send('chat:event', { convId, ...ev });
    } catch {
      /* window gone */
    }
  };

  const all = [...TOOLS, ...CHAT_TOOLS];
  const webOn = () => !!settings.chat.web && !run?.readOnly; // the internet is off until the person turns it on
  const wire = all.map((t) => ({
    name: t.name,
    description: t.description,
    write: t.write,
    annotations: t.annotations,
    schema: (({ $schema, ...s }) => s)(z.toJSONSchema(z.object(t.input || {}))),
    network: !!t.network,
  }));
  const remote = remoteTest || createRemotePool({ token: (id) => keys.get(mcpKey(id)) }); // remote MCP servers (#504 phase 7): https only, asked for every call
  const servers = () => cleanServers(settings.chat.mcpServers);
  const saveServers = (list) => {
    settings.chat.mcpServers = list;
    saveSettings();
  };
  const mcpKey = (id) => `mcp:${id}`; // a server's token lives in the same encrypted key store as the API keys
  const mcpView = async () => {
    const k = await keys.status();
    return servers().map((s) => ({ ...s, ...remote.status(s.id), token: !!k[mcpKey(s.id)]?.has }));
  };
  const remoteOffered = () =>
    run?.readOnly
      ? []
      : remote
          .tools()
          .map((t) => ({
            name: t.name,
            description: t.description,
            schema: t.schema,
            write: t.write,
            remoteTool: true,
            server: t.server,
            serverName: t.serverName,
            remote: t.remote,
          }));
  /** tools the person switched off in Settings → AI: never offered, and refused if a model asks for one anyway (#504 phase 7) */
  const toolsOff = () => new Set(Array.isArray(settings.chat.toolsOff) ? settings.chat.toolsOff : []);
  /** the names of tools that exist (built in, or a remote tool's wire name), deduplicated: what a saved or sent list may hold */
  const cleanOff = (a) =>
    [
      ...new Set(
        (Array.isArray(a) ? a : []).filter(
          (n) => typeof n === 'string' && (all.some((t) => t.name === n) || /^mcp__[a-f0-9]{8}__[A-Za-z0-9_-]{1,50}$/.test(n)),
        ),
      ),
    ].slice(0, 500);
  /** off in Settings, or off for this conversation only */
  const offNow = () => {
    const off = toolsOff();
    for (const n of run?.convOff || []) off.add(n);
    return off;
  };
  const offered = () => {
    const off = offNow();
    return [...(webOn() ? wire : wire.filter((t) => !t.network)), ...remoteOffered()].filter((t) => !off.has(t.name));
  }; // tools for the internet are not even offered while it is off

  const preview = (a) => Object.fromEntries(Object.entries(a || {}).map(([k, v]) => [k, typeof v === 'string' && v.length > 300 ? v.slice(0, 300) + '…' : v]));
  let cur = null,
    run = null;
  const approvals = new Map(),
    plans = new Set(); // plans: the ids whose answer is a list of steps
  const dropApprovals = () => {
    for (const r of approvals.values()) r('deny');
    approvals.clear();
    plans.clear();
  };
  const unrecorded = new Map(); // conversation id -> last turn whose changes could not be recorded: Retry and Edit stay blocked at or before it
  const readOrNull = async (p) => {
    try {
      notes.resolve(p);
      return await notes.read(p);
    } catch {
      return null;
    }
  };
  const modelKey = () => `${settings.chat.provider}/${settings.chat.models[settings.chat.provider]}`;
  const priceOf = () => settings.chat.prices[modelKey()];
  /** what each provider last said about the limits of the person's key (#434): in memory only, numbers and a time, never a key */
  const limits = new Map();
  let creditAt = 0,
    creditGen = 0,
    creditFlight = null;
  const limitOf = (p) => {
    const l = limits.get(p);
    const t = l && tightest(l);
    return t ? { ...t, provider: p, kind: l.kind, resets: l.resets || null, at: l.at } : null;
  };
  const seenGen = new Map(); // per provider: a late answer made with the old key or server is not noted
  const forget = (p) => {
    limits.delete(p);
    seenGen.set(p, (seenGen.get(p) || 0) + 1);
    if (p === 'openrouter') {
      creditGen++;
      creditAt = 0;
      creditFlight = null;
    }
  }; // another key or server: what was said before is not about it
  const noteHeaders = (p) =>
    p === 'anthropic' || (p === 'openai' && (!settings.chat.openaiBase || settings.chat.openaiBase === PROVIDERS.openai.host))
      ? ((g) => (get) => {
          const l = fromHeaders(p, get);
          if (l && g === (seenGen.get(p) || 0)) limits.set(p, { ...l, at: Date.now() });
        })(seenGen.get(p) || 0)
      : undefined;
  /** OpenRouter's one call for a key (at most one a minute, callers share it); the answer is dropped when the key has no limit or was replaced meanwhile */
  function refreshCredit() {
    if (creditFlight) return creditFlight;
    if (Date.now() - creditAt < 60000) return Promise.resolve();
    const gen = creditGen;
    creditAt = Date.now();
    const flight = (creditFlight = (async () => {
      try {
        const key = await keys.get('openrouter');
        if (!key) {
          if (gen === creditGen) limits.delete('openrouter');
          return;
        }
        const res = await (fetchImpl || globalThis.fetch)(`${PROVIDERS.openrouter.host}/key`, {
          headers: { authorization: `Bearer ${key}`, accept: 'application/json' },
          signal: AbortSignal.timeout(8000),
          redirect: 'error',
        });
        const l = res.ok ? fromKey(await res.json().catch(() => null)) : null;
        if (gen !== creditGen) return;
        if (l) limits.set('openrouter', { ...l, at: Date.now() });
        else limits.delete('openrouter');
      } catch {
        if (gen === creditGen) limits.delete('openrouter'); /* not reachable now: nothing is shown */
      }
    })().finally(() => {
      if (creditFlight === flight) creditFlight = null;
    }));
    return creditFlight;
  }
  const meter = (c) => ({
    limit: limitOf(c?.select?.provider || settings.chat.provider),
    total: c?.usage || null,
    cost: costBy(c?.usageBy, settings.chat.prices),
  }); // priced per model; null when any model used has no price // total: tokens used by the whole chat; cost: only with a price the person entered
  const isDir = async (p) => {
    try {
      return (await fs.stat(notes.resolve(p))).isDirectory();
    } catch {
      return false;
    }
  };
  const exists = async (p) => {
    try {
      notes.resolve(p);
      return !!(await notes.read(p).then(
        () => true,
        () => false,
      ));
    } catch {
      return false;
    }
  };
  const readOrMissing = async (p) => {
    let abs;
    try {
      abs = notes.resolve(p);
    } catch {
      return null;
    }
    try {
      return await notes.read(p);
    } catch (e) {
      if (
        await fs.stat(abs).then(
          (st) => st.isDirectory(),
          (er) => er?.code === 'ENOENT',
        )
      )
        return null;
      throw e;
    }
  }; // a folder or a missing path is not a note (capture then takes its folder branch) // the undo record must tell a missing note from one it could not read
  const turns = createTurnLog({ dir: () => store.folder(), read: readOrMissing, isDir });

  /** every note a write step may change: its own paths, the notes that link to a note being moved, the memory note */
  async function touched(name, args) {
    const out = [args?.path, args?.from, args?.to].filter((p) => typeof p === 'string' && p);
    if (name === 'remember') out.push(MEMORY_NOTE);
    if (name === 'move_note' && args?.from) out.push(...(await notes.backlinks(args.from).catch(() => [])).map((b) => b.path));
    return [...new Set(out)];
  }
  /** one line into FOLIO-memory.md through the same backend as any other write (history, lock, highlight) */
  async function remember(text) {
    const line = memoryLine(text);
    const have = await readOrNull(MEMORY_NOTE);
    if (have == null) return backend.call('create_note', { path: MEMORY_NOTE, content: MEMORY_HEADER + line + '\n' }, { client: CLIENT });
    return backend.call('append_to_note', { path: MEMORY_NOTE, content: (have.endsWith('\n') ? '' : '\n') + line + '\n' }, { client: CLIENT });
  }

  /** the internet for the chat (#433): the person switched it on and approved this step; files are created inside the folder only, never replacing one */
  const webSvc = webTest || createWeb({ fetcher: webFetcher || ((u, o) => globalThis.fetch(u, o)) });
  const newFile = (rel) => {
    // the folder's own instruction and memory notes are never written from the internet: they steer every later chat
    const abs = notes.resolve(rel, { notRoot: true }),
      name = path.basename(abs); // by name at any depth: a link to the folder cannot reach the root note
    if ([FOLIO_MD, FOLIO_MEMORY_MD].some((n) => n.toLowerCase() === name.toLowerCase()))
      throw new Error(`${name} is the folder's own note for the chat and is not written from the internet.`);
    return abs;
  };
  /** run just before the write: the chat, the folder, the permission to edit and the place are still what the person approved */
  const sameRun = (rel) => {
    const r = run,
      root = r?.root,
      abs = newFile(rel);
    return () => {
      if (!r || run !== r || r.ctrl.signal.aborted || settings.workspace !== root)
        throw new Error('The folder or the chat changed while the file was coming, so nothing was saved.');
      if (!settings.allowWrite) throw new Error('Folio is set to read-only for AI, so nothing was saved.');
      assertUnlocked({ write: true }, { path: rel }, { notes, lockedPages: settings.lockedPages, workspace: settings.workspace });
      if (newFile(rel) !== abs) throw new Error('The place for the file changed while it was coming, so nothing was saved.');
    };
  };
  const webTools = {
    search: (q) => webSvc.search(q, { signal: run?.ctrl?.signal }),
    page: (u) => webSvc.fetchPage(u, { signal: run?.ctrl?.signal }),
    download: (url, rel) => {
      const still = sameRun(rel);
      return webSvc.download(url, newFile(rel), still, { signal: run?.ctrl?.signal });
    },
    image: async (prompt, rel) => {
      if (!/\.png$/i.test(String(rel))) throw new Error('Save the image as a .png file.');
      const still = sameRun(rel);
      const abs = newFile(rel);
      const key = await keys.get('openai');
      const other = () => settings.chat.openaiBase && settings.chat.openaiBase.replace(/\/+$/, '') !== 'https://api.openai.com/v1'; // the key of another server never goes to OpenAI
      if (other())
        throw new Error('The OpenAI key is used for another server in Settings → AI, so it is not sent to OpenAI for images. Clear that server address first.');
      const bytes = await makeImage({ prompt, key, fetchImpl: fetchImpl || globalThis.fetch, signal: run?.ctrl?.signal });
      await saveNew(abs, bytes, still);
      return { bytes: bytes.length };
    },
  };

  async function runTool(name, args, callId, opts = {}) {
    if (run?.root !== settings.workspace) throw new Error('The folder changed while the chat was working, so this step was not run.');
    const off = offNow();
    if (off.has(name) || (opts.create && name === 'write_note' && off.has('create_note')))
      throw new Error('This tool is switched off (in Settings → AI, or for this chat), so it was not run.');
    if (name.startsWith('mcp__')) {
      if (run.readOnly) throw new Error('A scheduled task only reads: it cannot use a remote server.');
      return remote.call(name, args);
    }
    if (opts.create && name === 'write_note') name = 'create_note'; // judged as a new note: never replaces one that appeared meanwhile
    const chatTool = CHAT_TOOLS.find((t) => t.name === name);
    const def = chatTool || TOOLS.find((t) => t.name === name);
    if (def?.write && !def.network && run.turn) await run.turn.capture(await touched(name, args)); // the text a note had before this turn changed it, for Undo this turn
    if (!chatTool) return backend.call(name, args, { client: CLIENT });
    if (!settings.workspace) throw new Error('No folder is open in Folio.');
    if (chatTool.network && !webOn()) throw new Error('The internet is off. The person can turn it on from the + menu of the chat.');
    if (chatTool.write && run.readOnly) throw new Error('A scheduled task only reads: it cannot change files.');
    if (chatTool.write && !settings.allowWrite) throw new Error('Folio is set to read-only for AI. Turn on "Let AI edit notes" to let the chat change files.');
    assertUnlocked(chatTool, args, { notes, lockedPages: settings.lockedPages, workspace: settings.workspace });
    if (name !== 'remember' && chatTool.write) guardAsset(args.path);
    return runChatTool(name, args, {
      mkdir,
      trash,
      remember,
      web: webTools,
      onTrashed: (rel, token) => send(cur?.id, { type: 'trashed', id: callId, path: rel, token }),
    });
  }

  const media = createAttachments(() => store.folder());
  const accepts = (p) => kindsFor(p, { customServer: p === 'openai' && !!settings.chat.openaiBase && settings.chat.openaiBase !== PROVIDERS.openai.host });
  const agent = createAgent({
    media: (conv, msgs) => media.load(conv.id, msgs, run?.accept || []),
    provider: () => run.provider,
    tools: wire,
    extra: (n) => (run?.readOnly ? null : remote.find(n)),
    runTool,
    classify,
    ask: (req) =>
      new Promise((resolve) => {
        approvals.set(req.id, resolve);
        if (req.plan) plans.add(req.id);
        send(cur.id, { type: 'approval', ...req, args: preview(req.args) });
      }),
    emit: (ev) => {
      send(
        cur?.id,
        ev.type === 'done'
          ? { ...ev, ...meter(cur) }
          : ev.type === 'error'
            ? { ...ev, provider: PROVIDERS[String(run?.key || '').split('/')[0]]?.label || '' }
            : ev,
      );
      if (ev.type === 'done' && (cur?.select?.provider || settings.chat.provider) === 'openrouter') {
        const id = cur?.id;
        refreshCredit().then(() => {
          if (cur?.id === id) send(id, { type: 'limit', limit: limitOf('openrouter') });
        });
      }
    },
    save: (c) => store.save(c),
    allowWrite: () => !!settings.allowWrite && !run?.readOnly,
    web: webOn,
    offered,
    exists,
    isDir,
    usageKey: () => run?.key || modelKey(),
  });

  async function providerNow(key, p = settings.chat.provider, { maxTokens, model: pick, effort } = {}) {
    // p is the provider the key was read for: a provider switched meanwhile never receives another's key
    if (PROVIDERS[p].local) {
      // a model on this computer: the server is started on first use
      const model = pick || settings.chat.models.local;
      if (!local || !model) throw new Error('Choose a model on this computer in Settings → AI.');
      const { baseUrl, key: k } = await local.ensure(model);
      return createProvider({ provider: p, key: k, model, baseUrl, fetchImpl, maxTokens });
    }
    if (PROVIDERS[p].plan) {
      // the access token lasts an hour: read it again for every request, so a long turn (or one waiting for approval) never uses an expired one
      const model = pick || settings.chat.models[p];
      if (!model) throw new Error('Choose a model in Settings → AI.');
      return { stream: async (a) => createProvider({ provider: p, key: await plan.token(), model, fetchImpl, effort }).stream(a) };
    }
    return createProvider({
      provider: p,
      key,
      model: pick || settings.chat.models[p],
      baseUrl: p === 'openai' && settings.chat.openaiBase ? settings.chat.openaiBase : undefined,
      fetchImpl,
      maxTokens,
      effort,
      seen: noteHeaders(p),
    });
  }
  async function needKey(p = settings.chat.provider) {
    if (PROVIDERS[p].local) return '';
    if (PROVIDERS[p].plan) return plan.token(); // renewed when about to expire
    const key = await keys.get(p);
    if (!key && !(p === 'openai' && settings.chat.openaiBase)) throw new Error(`Add your ${PROVIDERS[p].label} API key in Settings → AI.`);
    return key || '';
  }

  /** the providers the chat can use right now: a key (or a custom address) was added, a plan is signed in, or a model on this computer is chosen */
  async function usableNow() {
    const k = await keys.status(),
      out = {};
    for (const [id, info] of Object.entries(PROVIDERS))
      out[id] = info.local
        ? !!(local && settings.chat.models.local)
        : info.plan
          ? !!(await plan.signedIn()) && !!settings.chat.models[id]
          : !!settings.chat.models[id] && (!!k[id]?.has || (id === 'openai' && !!settings.chat.openaiBase)); // a model is needed too
    return out;
  }
  /** what the composer may choose for a conversation: provider, model, effort, mode (#431, #435); anything else is refused */
  function cleanSelect(o) {
    if (!o || typeof o !== 'object') return {};
    const out = {};
    if (o.provider !== undefined) {
      if (!Object.hasOwn(PROVIDERS, o.provider)) throw new Error('Unknown provider.');
      out.provider = o.provider;
    }
    if (o.model !== undefined)
      out.model = String(o.model || '')
        .trim()
        .slice(0, 120);
    if (o.effort !== undefined) {
      if (o.effort !== '' && !EFFORTS.includes(o.effort)) throw new Error('Unknown effort.');
      out.effort = o.effort;
    }
    if (o.mode !== undefined) {
      if (o.mode !== 'auto' && o.mode !== 'manual') throw new Error('Unknown mode.');
      out.mode = o.mode;
    }
    return out;
  }
  const page = async (opts) => {
    // each conversation carries the project's current name (a folder that is no longer a project shows none), and the search finds it
    const all = await store.list(),
      names = new Map();
    for (const c of all) if (c.project && !names.has(c.project)) names.set(c.project, (await projectOf(c.project))?.name || '');
    return pageOf(
      all.map((c) => (c.project ? { ...c, projectName: names.get(c.project), text: `${c.text}\n${(names.get(c.project) || '').toLowerCase()}` } : c)),
      opts,
    );
  };
  const state = async () => (
    settings.chat.provider === 'openrouter' && (await Promise.race([refreshCredit(), new Promise((r) => setTimeout(r, 1500))])),
    {
      // the settings never wait long for it
      providers: Object.fromEntries(
        Object.entries(PROVIDERS).map(([id, p]) => [
          id,
          { label: p.label, models: p.models, custom: p.custom, local: !!p.local, plan: !!p.plan, attach: accepts(id) },
        ]),
      ),
      config: settings.chat,
      price: priceOf() || null,
      keys: Object.fromEntries(Object.entries(await keys.status()).filter(([k]) => !k.startsWith('mcp:'))),
      plan: { signedIn: await plan.signedIn(), secure: plan.available() },
      keychain: keys.available(),
      allowWrite: !!settings.allowWrite,
      tools: [
        ...all.map((t) => ({ name: t.name, title: t.title || t.name, write: !!t.write, network: !!t.network })),
        ...remote.tools().map((t) => ({ name: t.name, title: t.title, write: t.write, network: true, remote: true })),
      ],
      usable: await usableNow(),
      effort: { providers: ['openai', 'openai-plan'], pattern: '^(o\\d|gpt-5)' }, // which providers the person can choose in the chat, and where an effort setting applies
      limit: limitOf(settings.chat.provider),
      busy: !!run,
      current: cur ? { id: cur.id, title: cur.title } : null,
    }
  );
  h('chat:state', state);
  h('chat:config', async (patch = {}) => {
    const c = settings.chat;
    // check everything first, then change: a refused address must not leave a half-applied setting
    if (patch.provider !== undefined && !Object.hasOwn(PROVIDERS, patch.provider)) throw new Error('Unknown provider.');
    if (patch.price !== undefined) cleanPrice(patch.price);
    const base = patch.openaiBase !== undefined ? (patch.openaiBase ? checkEndpoint(patch.openaiBase) : '') : undefined;
    if (patch.provider !== undefined) c.provider = patch.provider;
    if (patch.model !== undefined) c.models[patch.provider || c.provider] = String(patch.model).trim().slice(0, 120);
    if (base !== undefined) {
      if (base !== c.openaiBase) forget('openai');
      c.openaiBase = base;
    }
    if (patch.web !== undefined) c.web = !!patch.web;
    if (patch.toolsOff !== undefined) c.toolsOff = cleanOff(patch.toolsOff);
    if (patch.price !== undefined) {
      const key = `${c.provider}/${c.models[patch.provider || c.provider]}`;
      const pr = cleanPrice(patch.price);
      if (pr) c.prices[key] = pr;
      else delete c.prices[key];
    }
    saveSettings();
    onConfig?.();
    return state();
  });
  h('chat:key-set', async (provider, key) => {
    if (!Object.hasOwn(PROVIDERS, provider) || PROVIDERS[provider].local || PROVIDERS[provider].plan) throw new Error('Unknown provider.');
    await keys.set(provider, key);
    forget(provider);
    onConfig?.();
    return state();
  });
  h('chat:key-remove', async (provider) => {
    if (!Object.hasOwn(PROVIDERS, provider)) throw new Error('Unknown provider.');
    await keys.remove(provider);
    forget(provider);
    onConfig?.();
    return state();
  });
  h('chat:plan-signin', async () => {
    try {
      await plan.signIn();
    } catch (e) {
      throw e instanceof PlanError ? e : new Error(`Sign-in failed: ${e.message}`);
    }
    onConfig?.();
    return state();
  });
  h('chat:plan-cancel', async () => {
    plan.cancelSignIn();
    return true;
  });
  h('chat:plan-signout', async () => {
    await plan.signOut();
    onConfig?.();
    return state();
  });
  /** the models this ChatGPT account may use, from OpenAI's own list; never empty: when the list cannot be read, the known ids come back with the reason */
  h('chat:plan-models', async () => {
    const fallback = (error) => ({ models: PLAN_MODELS, fallback: true, error });
    let token;
    try {
      token = await plan.token();
    } catch (e) {
      return fallback(e.message);
    }
    let res;
    try {
      res = await (fetchImpl || globalThis.fetch)('https://api.openai.com/v1/models', { headers: { authorization: `Bearer ${token}` }, redirect: 'error' });
    } catch (e) {
      return fallback(`Could not reach OpenAI: ${e.cause?.code || e.message}`);
    }
    if (!res.ok) {
      const j = await res.json().catch(() => null);
      const why = typeof j?.error?.message === 'string' ? `: ${j.error.message.split(token).join('[token]').slice(0, 160)}` : '';
      return fallback(`OpenAI did not give the list of models (HTTP ${res.status})${why}`);
    }
    const j = await res.json().catch(() => null);
    const models = chatModelIds((Array.isArray(j?.data) ? j.data : []).map((m) => m?.id).filter(Boolean)).slice(0, 200);
    return models.length ? { models, fallback: false, error: '' } : fallback('OpenAI’s list had no chat models for this account.');
  });
  h('chat:key-test', async () => {
    const pr = settings.chat.provider;
    const r = await (
      await providerNow(await needKey(pr), pr)
    ).stream({ system: 'Reply with the single word: ok', messages: [{ role: 'user', text: 'ping' }], tools: [] });
    return { ok: true, text: r.text.slice(0, 40) };
  });

  const view = async (c) => ({
    id: c.id,
    title: c.title,
    instructions: c.instructions || '',
    toolsOff: cleanOff(c.toolsOff),
    project: await projectView(c.project),
    select: c.select || null,
    messages: c.messages,
    grants: c.grants,
    ...meter(c),
    changes: await turns.counts(c.id).catch(() => ({})),
  });
  h('chat:new', async () => {
    if (run) throw new Error('Wait for the answer to finish, or stop it.');
    cur = null;
    return state();
  });
  h('chat:open', async (id) => {
    if (run) throw new Error('Wait for the answer to finish, or stop it.');
    const c = await store.load(id);
    if (!c) throw new Error('That conversation could not be read.');
    cur = c;
    return view(c);
  });
  h('chat:list', (p) => page(p));
  /** rename, pin or archive: the stored file changes, and so does the open copy, whose next save would otherwise undo it */
  const mark = async (id, patch) => {
    if (run && cur?.id === id) throw new Error('Stop the answer first.');
    const c = await store.patch(id, patch);
    if (cur?.id === id) {
      for (const k of ['pinned', 'archived']) {
        if (c[k]) cur[k] = true;
        else delete cur[k];
      }
      cur.title = c.title;
    }
    return state();
  };
  h('chat:rename', (id, title) => {
    if (typeof title !== 'string' || !title.trim()) throw new Error('Give the conversation a name.');
    return mark(id, { title });
  });
  h('chat:pin', (id, on) => mark(id, { pinned: on === true }));
  h('chat:archive', (id, on) => mark(id, { archived: on === true }));
  /** a new conversation made of this one up to the end of the turn that starts at user message `index` (Branch from here); the open one is left as it is */
  h('chat:fork', async (index) => {
    if (run) throw new Error('Wait for the answer to finish, or stop it.');
    if (!cur) throw new Error('There is no conversation open.');
    const src = cur,
      m = Number.isInteger(index) ? src.messages[index] : null;
    if (!m || m.role !== 'user') throw new Error('A branch starts from one of your messages.');
    const next = src.messages.findIndex((x, i) => i > index && x.role === 'user'),
      end = next < 0 ? src.messages.length : next;
    const c = store.create();
    c.title = src.title || '';
    c.messages = structuredClone(src.messages.slice(0, end));
    for (const k of ['select', 'instructions', 'project', 'toolsOff']) if (src[k]) c[k] = structuredClone(src[k]);
    await media.copy(
      src.id,
      c.id,
      c.messages.flatMap((x) => (x.role === 'user' && Array.isArray(x.files) ? x.files : [])),
    );
    await store.save(c);
    cur = c;
    return view(c);
  });
  h('chat:current', async () => (cur ? view(cur) : null));
  h('chat:delete', async (id) => {
    if (run && cur?.id === id) throw new Error('Stop the answer first.');
    await store.remove(id);
    if (cur?.id === id) cur = null;
    return state();
  });

  const CONV_INSTRUCTIONS = 2000;
  /** the project a conversation is bound to ({path, name, instructions}), or null when it has none or the folder is no longer a project */
  async function projectOf(rel) {
    if (typeof rel !== 'string' || !rel) return null;
    try {
      const p = await projects.read(notes.resolve(rel));
      return p ? { path: rel, name: p.name, instructions: p.instructions } : null;
    } catch {
      return null;
    }
  }
  const projectView = async (rel) => {
    const p = await projectOf(rel);
    return p ? { path: p.path, name: p.name } : null;
  };
  /** every project folder of the workspace, for the composer's menu */
  async function projectList() {
    const found = [];
    const walk = (nodes) => {
      for (const n of nodes)
        if (n.type === 'dir') {
          if (n.project) found.push(n.path);
          walk(n.children);
        }
    };
    walk(await notes.tree().catch(() => []));
    return (await Promise.all(found.slice(0, 200).map(projectView))).filter(Boolean); // the configured name, as the conversation shows it
  }
  /** the notes attached to a message: the ones named with @, then the ones Folio judges relevant. Reading never throws. */
  async function attachments(text, list) {
    const files = list.map((f) => f.path);
    const { paths, unresolved, skipped } = parseMentions(text, files);
    let auto = [];
    if (keywords(text).length) {
      const hits = files.length <= 1500 ? await notes.search(keywords(text).join('|'), { regex: true, limit: 40 }).catch(() => []) : [];
      auto = pickRelevant(text, files, hits, paths);
    }
    const items = [];
    for (const [how, ps] of [
      ['mention', paths],
      ['auto', auto],
    ])
      for (const p of ps) {
        const t = await readOrNull(p);
        if (t != null) items.push({ path: p, text: t, how });
      }
    return { items, unresolved, skipped };
  }

  /** one turn: reserves the chat, builds the context, runs the agent. `before` runs once the turn is certain to start (resend cuts the conversation there). */
  async function startTurn(
    text,
    {
      before,
      announce = false,
      also = [],
      mentions = mentionSource(text),
      instructions,
      toolsOff: convTools,
      project,
      select,
      fresh = false,
      files = [],
      keep = [],
      readOnly = false,
      title = '',
    } = {},
  ) {
    if (run) throw new Error('Still answering. Stop it first.');
    if (!settings.workspace) throw new Error('Open a folder first: the chat works on one folder.');
    const ctrl = new AbortController();
    run = { ctrl, root: settings.workspace, provider: null, turn: null, readOnly }; // reserved before any await, so two sends cannot both start
    let provider,
      want = {},
      p,
      model;
    try {
      want = { ...(fresh ? {} : cur?.select || {}), ...cleanSelect(select) }; // this conversation's own choice, else the default of Settings
      p = want.provider || settings.chat.provider;
      model = want.model || settings.chat.models[p];
      const effort = supportsEffort(p, model) ? want.effort || undefined : undefined;
      if (!(await usableNow())[p]) throw new Error(`${PROVIDERS[p].label} is not set up. Add its key or model in Settings → AI, or choose another provider.`);
      provider = await providerNow(await needKey(p), p, { model, effort });
      run.key = `${p}/${model}`;
      run.accept = accepts(p);
      files = checkFiles(files, run.accept); // refused here, before anything is sent or saved
    } catch (e) {
      run = null;
      throw e;
    }
    let system,
      context = '',
      unresolved = [],
      skipped = [],
      items = [],
      index,
      conv;
    try {
      await before?.();
      if (!readOnly && servers().some((s) => s.enabled)) await remote.ensure(servers()); // bounded: a server that does not answer is skipped
      conv = cur = cur || store.create();
      index = conv.messages.length;
      if (title && !conv.title) conv.title = title; // a task names its conversation before anything is announced
      if (select) {
        if (want.model && !want.provider) want.provider = p;
        if (want.provider && !want.model) want.model = model;
        conv.select = want;
      } // a pinned model keeps its provider (and the reverse) when the default of Settings changes later
      if (typeof instructions === 'string') {
        const t = instructions.trim().slice(0, CONV_INSTRUCTIONS);
        if (t) conv.instructions = t;
        else delete conv.instructions;
      } // for this conversation only; saved with it
      if (Array.isArray(convTools)) {
        const t = cleanOff(convTools);
        if (t.length) conv.toolsOff = t;
        else delete conv.toolsOff;
      } // tools off for this conversation only; saved with it
      run.convOff = new Set(cleanOff(conv.toolsOff));
      if (typeof project === 'string') {
        if (!project) delete conv.project;
        else if (await projectOf(project)) conv.project = project;
        else throw new Error('That folder is not a project. Convert it from the folder menu first.');
      } // saved with the conversation
      const proj = await projectOf(conv.project);
      const list = await notes.list({ limit: 2001 }).catch(() => []); // the whole list resolves @ names; the prompt shows the newest 300
      const [open, instr, mem, att] = await Promise.all([
        askOpenNote().catch(() => null),
        readOrNull(INSTRUCTIONS_NOTE),
        readOrNull(MEMORY_NOTE),
        attachments(mentions, list),
      ]);
      items = att.items;
      for (const p of also)
        if (!items.some((i) => i.path === p)) {
          const t = await readOrNull(p);
          if (t != null) items.unshift({ path: p, text: t, how: 'mention' });
        } // a note named by the app is attached whatever the size of the folder
      unresolved = att.unresolved.filter((n) => !also.includes(n));
      skipped = att.skipped;
      context = contextBlock(items);
      system = buildSystem({
        instructions:
          (instr ?? String(settings.chatInstructions?.[settings.workspace] || '')).slice(0, CTX.instructionChars) +
          (proj
            ? `\n\nThis conversation belongs to the project ${JSON.stringify(proj.name)} (the folder ${JSON.stringify(proj.path)}); prefer its notes.${proj.instructions ? ` Project instructions:\n${proj.instructions.slice(0, CTX.instructionChars)}` : ''}`
            : '') +
          (conv.instructions ? `\n\nFor this conversation only:\n${conv.instructions}` : ''),
        memory: (mem || '').slice(0, CTX.memoryChars),
        folderName: settings.workspace.split(/[\\/]/).pop(),
        files: list.slice(0, 300).map((f) => f.path),
        more: list.length > 300,
        open: open?.path || '',
        today: new Date().toISOString().slice(0, 10),
        writeAllowed: !!settings.allowWrite && !readOnly,
      });
    } catch (e) {
      run = null;
      throw e;
    }
    if (ctrl.signal.aborted || cur !== conv || run.root !== settings.workspace) {
      run = null;
      throw new Error('The folder changed before the chat started, so nothing was sent.');
    } // reset() aborts and drops the conversation while the context loads
    let refs;
    try {
      refs = [...keep, ...(await media.save(conv.id, files))];
    } catch (e) {
      run = null;
      throw new Error(`The files could not be saved: ${e.message}`);
    }
    if (ctrl.signal.aborted || cur !== conv || run.root !== settings.workspace) {
      run = null;
      throw new Error('The folder changed before the chat started, so nothing was sent.');
    } // the saving above took time
    run.provider = provider;
    run.turn = turns.begin(conv.id, index);
    const turn = run.turn,
      root = run.root;
    send(conv.id, { type: 'start', title: conv.title, ...(announce ? { text, index } : {}) });
    if (items.length || unresolved.length || skipped.length)
      send(conv.id, { type: 'context', notes: items.map((i) => ({ path: i.path, how: i.how })), unresolved, skipped, tokens: Math.ceil(context.length / 4) });
    agent
      .run(conv, text, { system, signal: ctrl.signal, context, files: refs })
      .catch((e) =>
        send(conv.id, {
          type: 'error',
          message: e.message,
          ...(e.status ? { status: e.status } : {}),
          ...(e.kind ? { kind: e.kind } : {}),
          provider: PROVIDERS[String(run?.key || '').split('/')[0]]?.label || '',
        }),
      )
      .then(async () => {
        if (root !== settings.workspace) return;
        let files;
        try {
          files = await turn.commit();
        } catch (e) {
          unrecorded.set(conv.id, Math.max(unrecorded.get(conv.id) ?? -1, index));
          send(conv.id, {
            type: 'notice',
            message: `Folio could not record what this step changed (${e.message}), so it cannot be undone or sent again. Check the notes in version history.`,
          });
          return;
        }
        if (files.length) send(conv.id, { type: 'changed', index, files });
      })
      .finally(() => {
        dropApprovals();
        run = null;
        send(conv.id, { type: 'idle', title: conv.title });
      });
    return { id: conv.id, index };
  }
  /** what the composer attached with its chips: notes of the folder by path (at most five) and the open note; they are read like @ mentions */
  async function chips(o) {
    const out = (Array.isArray(o.attach) ? o.attach : [])
      .slice(0, CTX.mentions)
      .filter((x) => {
        if (typeof x !== 'string' || !x || x.length >= 500) return false;
        try {
          notes.resolve(x, { mustBeNote: true, notRoot: true });
          return true;
        } catch {
          return false;
        }
      })
      .slice(0, CTX.mentions); // notes of this folder only
    if (o.openNote === true) {
      const open = await askOpenNote().catch(() => null);
      if (open?.path && !out.includes(open.path)) out.push(open.path);
    }
    return out.slice(0, CTX.mentions);
  }
  h('chat:projects', () => projectList());
  /** the documents this project's conversations made or changed that still exist, newest first (#504 phase 5): read from the saved steps, nothing extra is stored */
  h('chat:project-artifacts', async (rel) => {
    if (typeof rel !== 'string' || !rel || !(await projectOf(rel))) return [];
    const MADE =
      /^(create|write|edit|append|update|insert|replace|move|rename|apply|set|add|import|patch|fill|rewrite|clone|duplicate|generate|download|restore)_/;
    const mine = (await store.list())
        .filter((s) => s.project === rel)
        .sort((a, b) => b.updated - a.updated)
        .slice(0, 30),
      seen = new Set(),
      out = [];
    for (const s of mine) {
      const c = await store.load(s.id);
      if (!c) continue;
      const failed = new Set(
        c.messages.flatMap((m) => (m.role === 'tool' && Array.isArray(m.results) ? m.results.filter((r) => r.isError).map((r) => r.id) : [])),
      ); // a refused, skipped or failed step made nothing
      for (const m of [...c.messages].reverse())
        for (const t of [...(m.toolCalls || [])].reverse()) {
          const p = t.name === 'move_note' ? t.args?.to : t.args?.path;
          if (typeof p !== 'string' || !MADE.test(t.name || '') || t.name === 'create_folder' || !/\.[A-Za-z0-9]+$/.test(p) || seen.has(p) || failed.has(t.id))
            continue;
          seen.add(p);
          if (await exists(p)) out.push({ path: p, name: p.split('/').pop(), at: s.updated });
          if (out.length >= 12) return out;
        }
    }
    return out;
  });

  /** remote MCP servers (Settings → AI): added after the person confirms, each one on or off; nothing starts on this computer */
  h('chat:mcp', async () => {
    await remote.ensure(servers());
    return mcpView();
  });
  h('chat:mcp-add', async (o) => {
    const list = servers();
    if (list.length >= REMOTE.servers) throw new Error(`At most ${REMOTE.servers} servers.`);
    const c = cleanServer(o);
    if (list.some((s) => s.url === c.url)) throw new Error('That server is already in the list.');
    saveServers([...list, c]);
    await remote.connect(c).catch(() => {});
    return mcpView();
  });
  h('chat:mcp-toggle', async (id, on) => {
    const list = servers(),
      s = list.find((x) => x.id === id);
    if (!s) throw new Error('That server is not in the list.');
    s.enabled = on === true;
    saveServers(list);
    if (s.enabled) await remote.connect(s).catch(() => {});
    else await remote.close(id);
    return mcpView();
  });
  h('chat:mcp-refresh', async (id) => {
    const s = servers().find((x) => x.id === id);
    if (!s) throw new Error('That server is not in the list.');
    if (s.enabled) await remote.connect(s).catch(() => {});
    return mcpView();
  });
  /** a bearer token for one server (the key of its API): kept encrypted by the system, never sent to the window again; empty removes it */
  h('chat:mcp-token', async (id, token) => {
    const s = servers().find((x) => x.id === id);
    if (!s) throw new Error('That server is not in the list.');
    if (typeof token !== 'string') throw new Error('Paste the token first.');
    if (token.trim()) await keys.set(mcpKey(id), token, { max: 4096 });
    else await keys.remove(mcpKey(id));
    if (s.enabled) await remote.connect(s).catch(() => {});
    return mcpView();
  });
  h('chat:mcp-remove', async (id) => {
    await remote.close(id);
    await keys.remove(mcpKey(id)).catch(() => {});
    saveServers(servers().filter((s) => s.id !== id));
    if (Array.isArray(settings.chat.toolsOff)) {
      settings.chat.toolsOff = settings.chat.toolsOff.filter((n) => !n.startsWith(`mcp__${id}__`));
      saveSettings();
    }
    return mcpView();
  });

  /** scheduled tasks (#504 phase 6): listed with whether each is due; a run is started by the person and is read-only */
  const needRoot = () => {
    if (!settings.workspace) throw new Error('Open a folder first: the chat works on one folder.');
    return settings.workspace;
  };
  const taskView = (t) => ({ id: t.id, title: t.title, prompt: t.prompt, every: t.every, last: t.last, due: taskStore.isDue(t) });
  h('chat:tasks', async () => (settings.workspace ? (await taskStore.load(settings.workspace)).map(taskView) : []));
  h('chat:task-save', async (o = {}) => {
    const root = needRoot();
    const list = await taskStore.load(root);
    const c = taskStore.cleanTask(o);
    if (!c) throw new Error('Write what the task should ask.');
    const i = list.findIndex((t) => t.id === o?.id);
    if (i >= 0) list[i] = { ...c, id: list[i].id, last: list[i].last };
    else if (list.length >= taskStore.MAX_TASKS) throw new Error(`At most ${taskStore.MAX_TASKS} scheduled tasks.`);
    else list.push({ ...c, last: 0 });
    await taskStore.save(root, list);
    return (await taskStore.load(root)).map(taskView);
  });
  h('chat:task-remove', async (id) => {
    const root = needRoot();
    await taskStore.save(
      root,
      (await taskStore.load(root)).filter((t) => t.id !== id),
    );
    return (await taskStore.load(root)).map(taskView);
  });
  /** starts one task now in a new conversation, with no way to change files or use the internet */
  h('chat:task-run', async (id) => {
    const root = needRoot();
    const t = (await taskStore.load(root)).find((x) => x.id === id);
    if (!t) throw new Error('That task no longer exists.');
    const r = await startTurn(t.prompt, {
      announce: true,
      fresh: true,
      readOnly: true,
      title: t.title,
      before: async () => {
        cur = null;
      },
    });
    const now = await taskStore.load(root);
    const i = now.findIndex((x) => x.id === id);
    if (i >= 0) {
      now[i].last = Date.now();
      await taskStore.save(root, now).catch(() => {});
    }
    return r;
  });
  h('chat:send', async (text, o = {}) => {
    text = String(text || '').trim();
    if (!text) throw new Error('Write a message first.');
    o = o && typeof o === 'object' ? o : {};
    const root = settings.workspace,
      also = await chips(o);
    if (root !== settings.workspace) throw new Error('The folder changed before the chat started, so nothing was sent.');
    return startTurn(text, {
      also,
      files: o.files,
      select: o.select,
      instructions: typeof o.instructions === 'string' ? o.instructions : undefined,
      toolsOff: Array.isArray(o.toolsOff) ? o.toolsOff : undefined,
      project: typeof o.project === 'string' ? o.project : undefined,
    });
  });

  /** "Ask AI" on a selection: the same agent, in the current conversation or a new one. Refused up front when the note is locked or editing is off,
   *  so no model call is spent on a step that every write would refuse. One run at a time: startTurn refuses a second. */
  h('chat:ask', async (p = {}) => {
    const instruction = String(p.instruction || '').trim();
    if (!instruction) throw new Error('Write a request first.');
    if (typeof p.path !== 'string' || !p.path) throw new Error('Open a note first.');
    if (!settings.workspace) throw new Error('Open a folder first: the chat works on one folder.');
    if (typeof p.workspace === 'string' && p.workspace !== settings.workspace) throw new Error('The folder changed, so the request was not sent.');
    let rel;
    try {
      rel = notes.relOf(notes.resolve(p.path, { mustBeNote: true, notRoot: true }));
    } catch (e) {
      throw new Error(`That note cannot be used: ${e.message}`);
    }
    if (!settings.allowWrite) throw new Error('Folio is set to read-only for AI. Turn on "Let AI edit notes" to let the chat change files.');
    const hit = lockedTarget(settings.lockedPages, settings.workspace, rel);
    if (hit) throw new Error(`${hit} is locked in Folio. Unlock it from the page menu to let the chat edit it.`);
    const text = askMessage({
      path: rel,
      instruction,
      selection: typeof p.selection === 'string' ? p.selection : '',
      line: Number.isInteger(p.line) ? p.line : null,
    });
    return startTurn(text, {
      announce: true,
      fresh: !!p.fresh,
      select: p.select,
      toolsOff: Array.isArray(p.toolsOff) ? p.toolsOff : undefined,
      also: [rel],
      mentions: askMentionSource({ path: rel, instruction }),
      before: async () => {
        if (p.fresh) cur = null;
      },
    });
  });

  /** puts back every note the given turns changed (the caller has checked that no answer is running, or that it is the resend that reserved the chat) */
  async function undoTurns(indexes) {
    const root = settings.workspace,
      pin = turns.pin();
    const same = () => {
      if (settings.workspace !== root) throw new Error('The folder changed, so nothing more was put back.');
    };
    if (!settings.allowWrite) throw new Error('Folio is set to read-only for AI. Turn on "Let AI edit notes" to undo a turn.');
    const del = CHAT_TOOLS.find((t) => t.name === 'delete_path');
    return turns.undo(
      cur.id,
      indexes,
      {
        put: async (p, content, exists) => {
          same();
          return backend.call(exists ? 'write_note' : 'create_note', { path: p, content }, { client: CLIENT });
        },
        drop: async (p) => {
          same();
          assertUnlocked(del, { path: p }, { notes, lockedPages: settings.lockedPages, workspace: settings.workspace });
          guardAsset(p);
          await trash(p);
        },
      },
      pin,
    );
  }
  h('chat:undo-turn', async (index) => {
    if (!cur) throw new Error('There is no conversation open.');
    if (!Number.isInteger(index)) throw new Error('Bad turn.');
    if (run) throw new Error('Wait for the answer to finish, or stop it.');
    run = { ctrl: new AbortController(), root: settings.workspace, provider: null, turn: null }; // no answer starts while notes are being put back
    try {
      const r = await undoTurns([index]);
      return { ...r, changes: await turns.counts(cur.id) };
    } finally {
      run = null;
    }
  });
  /** a few plain lines of a document a step made or changed, for its card in the chat (see artifact.js); pictures and PDFs have none */
  h('chat:preview', async (p) => {
    if (typeof p !== 'string' || !p) throw new Error('Bad path.');
    const kind = kindOf(p);
    if (!['note', 'slides', 'board', 'sheet'].includes(kind)) return { kind, title: '', lines: [], count: 0 };
    try {
      const fh = await fs.open(notes.resolve(p), 'r');
      let text; // the first 60 KB only, never the whole file
      try {
        const buf = Buffer.alloc(60000),
          { bytesRead } = await fh.read(buf, 0, buf.length, 0);
        text = buf.subarray(0, bytesRead).toString('utf8');
      } finally {
        await fh.close();
      }
      return artifactLines(p, text);
    } catch {
      return { kind, title: '', lines: [], count: 0, missing: true };
    }
  });
  /** the notes a step edited, to review change by change (see turns.review) */
  h('chat:review', async (index) => {
    if (!cur) throw new Error('There is no conversation open.');
    if (!Number.isInteger(index)) throw new Error('Bad turn.');
    return turns.review(cur.id, index);
  });
  /** accept or reject one change of a note the step edited: the same write path as Undo this step, one change at a time */
  h('chat:review-settle', async (index, p, id, action, expect) => {
    if (!cur) throw new Error('There is no conversation open.');
    if (!Number.isInteger(index) || !Number.isInteger(id) || typeof p !== 'string' || !['accept', 'reject'].includes(action)) throw new Error('Bad change.');
    if (!expect || typeof expect.old !== 'string' || typeof expect.new !== 'string') throw new Error('Bad change.');
    if (run) throw new Error('Wait for the answer to finish, or stop it.');
    if (action === 'reject' && !settings.allowWrite) throw new Error('Folio is set to read-only for AI. Turn on "Let AI edit notes" to reject a change.');
    run = { ctrl: new AbortController(), root: settings.workspace, provider: null, turn: null }; // no answer starts while a change is written
    const root = settings.workspace,
      conv = cur; // a change is settled only in the folder and conversation where the review began
    const check = () => {
      if (settings.workspace !== root || cur !== conv) throw new Error('The folder or conversation changed, so nothing was settled.');
    };
    try {
      const pin = turns.pin(); // inside the try: if it throws, the chat is released again
      notes.resolve(p);
      const r = await turns.settle(
        conv.id,
        index,
        p,
        id,
        action,
        { expect: { old: expect.old, new: expect.new } },
        {
          check,
          put: async (rel, content, was) => {
            check();
            return backend.call('write_note', { path: rel, content }, { client: CLIENT, expect: was });
          }, // only if the note still holds the text the review was computed from
        },
        pin,
      );
      return { ...r, changes: await turns.counts(conv.id, pin) };
    } finally {
      run = null;
    }
  });
  /** Retry (no text) or edit and resend (new text) from the person's message at `index`: the conversation is cut back to before it.
   *  Refused while a cut turn's changes are still in the notes: the person undoes them first, so nothing is applied twice. */
  h('chat:resend', async (index, text, o = {}) => {
    if (!cur) throw new Error('There is no conversation open.');
    const m = Number.isInteger(index) ? cur.messages[index] : null;
    if (!m || m.role !== 'user') throw new Error('That message cannot be sent again.');
    const next = String(text ?? m.text).trim();
    if (!next) throw new Error('Write a message first.');
    const conv = cur;
    return startTurn(next, {
      before: async () => {
        if (unrecorded.get(conv.id) >= index)
          throw new Error(
            'Folio could not record what a later step changed, so this cannot be sent again without risking the same change twice. Ask in a new message instead.',
          );
        if ((await turns.since(conv.id, index)).length)
          throw new Error('This step changed notes. Choose "Undo this step" first, then send again, so nothing is applied twice.');
        conv.messages.length = index;
      },
      keep: m.files || [],
      select: o && typeof o === 'object' ? o.select : undefined,
      toolsOff: Array.isArray(o?.toolsOff) ? o.toolsOff : undefined,
      project: o && typeof o.project === 'string' ? o.project : undefined,
    });
  });
  h('chat:skip', async (id) => {
    agent.skip(id);
    const r = approvals.get(id);
    if (r) {
      approvals.delete(id);
      plans.delete(id);
      r('deny');
    }
    return true;
  });
  /** notes that match what the person has typed after @, for the composer's suggestions */
  h('chat:mentions', async (prefix) => {
    if (!settings.workspace) return [];
    const q = String(prefix || '')
      .toLowerCase()
      .slice(0, 100);
    const files = (await notes.list({ limit: 2000 }).catch(() => [])).map((f) => f.path);
    const base = (f) => f.split('/').pop().toLowerCase();
    return files
      .filter((f) => f.toLowerCase().includes(q))
      .sort((a, b) => base(b).startsWith(q) - base(a).startsWith(q) || a.length - b.length)
      .slice(0, 8);
  });
  h('chat:stop', async () => {
    run?.ctrl.abort();
    dropApprovals();
    return true;
  });
  h('chat:approve', async (id, answer) => {
    const r = approvals.get(id);
    if (!r) return false;
    approvals.delete(id);
    const plan = plans.delete(id);
    r(plan && Array.isArray(answer) ? answer.filter(Number.isInteger) : !plan && ['once', 'chat', 'deny'].includes(answer) ? answer : 'deny');
    return true;
  });

  /** the meeting assistant (src/main/meeting/assistant.js) uses the provider chosen here; it never starts a model on this computer */
  async function meetingAi() {
    const p = settings.chat.provider;
    const hasKey = PROVIDERS[p] && !PROVIDERS[p].local ? !!(await keys.get(p).catch(() => null)) : false;
    return meetingProviderInfo({ provider: p, model: settings.chat.models[p], openaiBase: settings.chat.openaiBase, hasKey });
  }
  async function meetingProvider({ maxTokens } = {}) {
    const p = settings.chat.provider;
    if (!PROVIDERS[p] || PROVIDERS[p].plan || (await meetingAi()).local) throw new Error('Choose a provider with your own API key in Settings → AI.'); // a plan is for the chat the person is in, not for background use
    return createProvider({
      provider: p,
      key: await needKey(p),
      model: settings.chat.models[p],
      baseUrl: p === 'openai' && settings.chat.openaiBase ? settings.chat.openaiBase : undefined,
      fetchImpl,
      maxTokens,
    });
  }

  /** AI Writer (writer.js): one completion with no tools, on the provider and model chosen for chat mode (a key, the ChatGPT plan, a local model or a custom address) */
  const writer = createWriter({
    h,
    send: (ev) => {
      try {
        getWin()?.webContents.send('ai:assist-event', ev);
      } catch {
        /* window gone */
      }
    },
    settings,
    notes,
    recording,
    ready: async () => chatReady(await state()),
    ai: {
      info: meetingAi,
      provider: async ({ maxTokens }) => {
        const p = settings.chat.provider;
        return providerNow(await needKey(p), p, { maxTokens });
      },
    },
  });

  return {
    reset() {
      run?.ctrl.abort();
      writer.abort();
      cur = null;
    },
    state,
    meetingAi,
    meetingProvider,
  };
}
