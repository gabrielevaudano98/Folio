// Folio — running a model on this computer for the chat: what fits, download with consent, and the llama.cpp server.
// The runtime and the download machinery are the notes feature's (ADR 0005): pinned, checked, resumable.
// The server listens on 127.0.0.1 only, on a random port, behind a random key, and stops after ten idle minutes or when the model changes.
import { spawn as nodeSpawn } from 'node:child_process';
import net from 'node:net';
import crypto from 'node:crypto';
import path from 'node:path';
import { CHAT_MODELS, isPinned, modelUrl } from './catalog.js';
import { readFacts, plan } from './system.js';

export const CID = (id) => `chat-${id}`;
const IDLE_MS = 10 * 60 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res, rej) => { const s = net.createServer(); s.on('error', rej); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); }); });

/** catalogue entries as installer components (kind 'llm'); only pinned ones can be installed */
export function modelComponents(models = CHAT_MODELS) {
  return Object.fromEntries(models.filter(isPinned).map((m) => [CID(m.id), {
    kind: 'llm', engine: 'llamacpp', name: m.name, version: m.rev.slice(0, 12), license: m.license, licenseUrl: m.licenseUrl,
    attribution: `${m.name}. GGUF files from ${m.repo} on Hugging Face.`, peakRamMB: m.ramGB * 1024, contextTokens: 8192, threads: 4,
    files: [{ name: 'model.gguf', url: modelUrl(m), sha256: m.sha256, bytes: m.bytes }],
  }]));
}

export function createLocal({ installer, h, settings, saveSettings, dir, osImpl, spawn = nodeSpawn, fetchImpl = globalThis.fetch, exe = process.platform === 'win32' ? '.exe' : '', models = CHAT_MODELS, idleMs = IDLE_MS }) {
  installer.register(modelComponents(models));
  const byId = (id) => models.find((m) => m.id === id && isPinned(m));
  let server = null; // { id, base, key, child, exited, timer }
  let starting = null;

  const facts = () => readFacts(dir(), osImpl);
  async function state() {
    const f = await facts(), p = plan(f, models);
    const st = await installer.statuses([...p.models.map((m) => CID(m.id)), 'llama-server']);
    return {
      facts: { cores: f.cores, ramGB: Math.round(f.ramBytes / 2 ** 30 * 10) / 10, freeDiskGB: f.freeBytes == null ? null : Math.round(f.freeBytes / 2 ** 30), cpu: f.cpu },
      budgetGB: p.budgetGB, recommended: p.recommended, chosen: settings.chat?.models?.local || '', running: server?.id || null,
      runtime: { state: st['llama-server'].state },
      models: p.models.map((m) => ({ id: m.id, name: m.name, family: m.family, params: m.params, license: m.license, licenseUrl: m.licenseUrl, note: m.note, tools: m.tools, ramGB: m.ramGB, bytes: m.bytes, fit: m.fit, state: st[CID(m.id)].state, done: st[CID(m.id)].done })),
    };
  }

  /** consent is the person's explicit yes to this download: the app never fetches a model on its own */
  async function install(id, consent) {
    const m = byId(id); if (!m) throw new Error('That model is not available.');
    if (consent !== true) throw new Error('Confirm the download first.');
    try { await installer.install(['llama-server', CID(m.id)]); } catch (e) { if (!e.cancelled) throw e; }
    return state();
  }
  async function remove(id) {
    const m = byId(id); if (!m) throw new Error('That model is not available.');
    if (server?.id === m.id) await stop();
    await installer.uninstall(CID(m.id));
    if (settings.chat.models.local === m.id) { settings.chat.models.local = ''; saveSettings(); }
    return state();
  }
  async function choose(id) {
    const m = byId(id); if (!m) throw new Error('That model is not available.');
    if ((await installer.status(CID(m.id))).state !== 'ready') throw new Error('Download this model first.');
    if (server && server.id !== m.id) await stop();
    settings.chat.provider = 'local'; settings.chat.models.local = m.id; saveSettings();
    return state();
  }

  async function stop() {
    const s = server; server = null; if (!s) return;
    clearTimeout(s.timer);
    if (s.exited === null) { s.child.kill(); for (let i = 0; i < 20 && s.exited === null; i++) await sleep(50); }
  }

  /** starts the server for a model if it is not running; resolves to the address and key the chat provider uses */
  async function ensure(id) {
    const m = byId(id); if (!m) throw new Error('Choose a model on this computer in Settings → AI.');
    if (server && server.id === m.id && server.exited === null) { arm(); return { baseUrl: server.base + '/v1', key: server.key }; }
    if (starting) return starting;
    starting = (async () => {
      await stop();
      if ((await installer.status(CID(m.id))).state !== 'ready' || (await installer.status('llama-server')).state !== 'ready') throw new Error('Download this model in Settings → AI first.');
      const f = await facts();
      const port = await freePort(), key = crypto.randomBytes(16).toString('hex');
      const threads = Math.max(1, Math.min(8, f.cores - (f.cores > 2 ? 1 : 0)));
      const args = ['-m', path.join(installer.pathOf(CID(m.id)), 'model.gguf'), '--host', '127.0.0.1', '--port', String(port), '--api-key', key, '-c', '8192', '-np', '1', '-t', String(threads), '--no-webui', '--jinja', '--log-disable'];
      const child = spawn(path.join(installer.pathOf('llama-server'), 'bin', 'llama-server' + exe), args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
      const s = { id: m.id, base: `http://127.0.0.1:${port}`, key, child, exited: null, timer: null, err: '' };
      child.stderr?.on('data', (d) => { s.err = (s.err + d).slice(-2000); });
      child.on('error', (e) => { s.exited = -1; s.err = e.message; });
      child.on('exit', (c) => { s.exited = c ?? -1; if (server === s) server = null; });
      for (let i = 0; ; i++) {
        if (s.exited !== null) throw new Error(`The local model stopped (${s.exited}). ${s.err.split('\n').filter(Boolean).pop() || ''}`.trim());
        try { if ((await fetchImpl(`${s.base}/health`)).ok) break; } catch { /* still loading */ }
        if (i > 360) { child.kill(); throw new Error('The local model did not start within three minutes. Try a smaller one.'); }
        await sleep(500);
      }
      server = s; arm();
      return { baseUrl: s.base + '/v1', key: s.key };
    })().finally(() => { starting = null; });
    return starting;
  }
  function arm() { clearTimeout(server.timer); server.timer = setTimeout(() => { stop().catch(() => {}); }, idleMs); server.timer.unref?.(); }

  h('chatlocal:state', state);
  h('chatlocal:install', (id, consent) => install(String(id), consent));
  h('chatlocal:cancel', async () => { installer.cancel(); return true; });
  h('chatlocal:remove', (id) => remove(String(id)));
  h('chatlocal:choose', (id) => choose(String(id)));

  return { ensure, stop, state, touch: () => { if (server) arm(); } };
}
