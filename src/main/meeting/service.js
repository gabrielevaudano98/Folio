// Folio — the optional features service in the main process: component installs, the meeting recorder session,
// and the memory guard. main.js passes in what it owns (window, settings, notes, IPC helper) so this file stays testable.
import fs from 'node:fs/promises';
import fss from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { COMPONENTS, FEATURES, featureSupported, downloadBytes } from '../features/catalog.js';
import { createInstaller } from '../features/installer.js';
import { renderMeeting, fileName, lines as numberLines } from './transcript.js';
import { draftNotes } from './notes-engine.js';
import { t } from '../../renderer/i18n.js';
import { writeAtomic, writeNew } from '../atomic.js';
import { createMicWatch, createEpisodes } from './mic-watch.js';
import { asrThreads } from './threads.js';
import { speechConflict, captionAvailability, captionThreads, CAPTION_ASR, CAPTION_SEGMENT_SEC, CAPTION_MIN_SILENCE_SEC, CAPTION_MAX_QUEUE } from './captions-core.js';

const FEATURE = 'meeting-recorder';
const RATE = 16000;

/** where downloaded components live: local, never roaming or synced folders */
export function componentsRoot(app, env = process.env, platform = process.platform) {
  if (env.FOLIO_COMPONENTS_DIR) return env.FOLIO_COMPONENTS_DIR;
  if (platform === 'win32') return path.join(env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Folio', 'components');
  if (platform === 'darwin') return path.join(app.getPath('userData'), 'components');
  return path.join(env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'Folio', 'components');
}

/** samples of a 16-bit PCM wav (tests only) */
function wavPcm(buf) {
  let off = 12;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4), size = buf.readUInt32LE(off + 4);
    if (id === 'data') return buf.subarray(off + 8, off + 8 + size);
    off += 8 + size + (size & 1);
  }
  throw new Error('no data chunk');
}

export function createFeatures({ app, net, utilityProcess, MessageChannelMain, h, getWin, settings, saveSettings, notes, workerPath, notify = null, execReg = null, detect = {}, platform = process.platform, env = process.env, onState = null, assistantStatus = null, onAssistantChange = null }) {
  const platformKey = `${process.platform}-${process.arch}`;
  const root = componentsRoot(app, env);
  const workDir = path.join(root, '..', 'meetings');
  const send = (ch, data) => getWin()?.webContents.send(ch, data);
  const sendState = (data) => { send('meeting:state', data); onState?.(data); }; // the window and the floating controller follow the same state
  const installer = createInstaller({
    root, platformKey,
    fetch: (url, o) => net.fetch(url, { ...o, bypassCustomProtocolHandlers: true }),
    onProgress: (p) => send('features:progress', p),
    freeBytes: async (dir) => { const s = await fs.statfs(dir); return Number(s.bavail) * Number(s.bsize); },
  });
  installer.cleanup().catch(() => {});

  const state = () => { settings.features ||= {}; return (settings.features[FEATURE] ||= { enabled: false, noticeSeen: false, autoNotes: true }); };

  /* ---------- feature list for the Settings view ---------- */
  async function unsaved() {
    const out = [];
    for (const f of await fs.readdir(workDir).catch(() => [])) {
      if (!f.endsWith('.jsonl') || (session && f === path.basename(session.workFile))) continue;
      const meta = await readWork(path.join(workDir, f)).catch(() => null);
      if (meta) out.push({ id: f.slice(0, -6), title: meta.meta.title, started: meta.meta.started, segments: meta.segments.length });
    }
    return out;
  }
  async function describe() {
    const f = FEATURES[FEATURE], st = state();
    const ids = [...f.required, ...f.notes];
    const s = await installer.statuses(ids);
    const cs = await installer.statuses(f.captions);
    const comp = (id, from = s) => ({ id, kind: COMPONENTS[id].kind, name: COMPONENTS[id].name, license: COMPONENTS[id].license, licenseUrl: COMPONENTS[id].licenseUrl, attribution: COMPONENTS[id].attribution, ...from[id] });
    return [{
      id: FEATURE, name: f.name, description: f.description,
      supported: featureSupported(FEATURE, process.platform, platformKey, env),
      enabled: !!st.enabled, noticeSeen: !!st.noticeSeen, autoNotes: st.autoNotes !== false, language: st.language || '',
      detectSupported: detectSupported(), detectCalls: st.detectCalls === true, floatingControls: st.floatingControls !== false,
      assistant: { on: st.assistant === true, ...(assistantStatus ? await assistantStatus().catch(() => ({})) : {}) },
      required: { ready: f.required.every((id) => s[id].state === 'ready'), bytes: downloadBytes(f.required, platformKey), components: f.required.map((id) => comp(id)) },
      captions: { ready: f.captions.every((id) => cs[id].state === 'ready'), bytes: downloadBytes(f.captions, platformKey), components: f.captions.map((id) => comp(id, cs)) },
      notes: { ready: f.notes.every((id) => s[id].state === 'ready'), bytes: downloadBytes(f.notes, platformKey), components: f.notes.map((id) => comp(id)) },
      busy: installer.busy(), session: session ? publicSession() : null, unsaved: await unsaved(),
    }];
  }
  const part = (which) => { const f = FEATURES[FEATURE]; if (which === 'required') return f.required; if (which === 'notes') return f.notes; if (which === 'captions') return f.captions; throw new Error('Unknown part.'); };
  const check = (id) => { if (id !== FEATURE) throw new Error('Unknown feature.'); };

  h('features:list', () => describe());
  h('features:set', async (id, patch) => {
    check(id);
    const st = state();
    if (typeof patch?.enabled === 'boolean') st.enabled = patch.enabled;
    if (typeof patch?.autoNotes === 'boolean') st.autoNotes = patch.autoNotes;
    if (typeof patch?.detectCalls === 'boolean') st.detectCalls = patch.detectCalls;
    if (typeof patch?.floatingControls === 'boolean') st.floatingControls = patch.floatingControls;
    if (typeof patch?.assistant === 'boolean') { st.assistant = patch.assistant; onAssistantChange?.(); }
    if (patch?.noticeSeen === true) st.noticeSeen = true;
    if (typeof patch?.language === 'string' && ['', 'it', 'en'].includes(patch.language)) st.language = patch.language; // '' = detect
    saveSettings();
    syncWatch();
    return describe();
  });
  h('features:install', async (id, which) => {
    check(id);
    if (!featureSupported(FEATURE, process.platform, platformKey, env)) throw new Error(t('mtg.err-unsupported'));
    try { await installer.install(part(which)); } catch (e) { if (!e.cancelled) throw e; }
    send('features:progress', {});
    return describe();
  });
  h('features:cancel', () => { installer.cancel(); return true; });
  h('features:uninstall', async (id, which) => {
    check(id);
    if (session) throw new Error(t('mtg.err-stop-first'));
    if (captions) throw new Error(t('captions.err-uninstall'));
    // removing the captions model leaves the runtime and the voice detector: the recorder uses them too
    for (const c of which === 'captions' ? [CAPTION_ASR] : part(which)) await installer.uninstall(c);
    syncWatch();
    return describe();
  });

  let session = null;
  /* ---------- offering to record when a call starts (Windows, off until the person turns it on) ---------- */
  const detectSupported = () => platform === 'win32' && !!execReg && !!notify; // `detect`: timings, tests only
  const watch = detectSupported() ? createMicWatch({
    exec: execReg, isBusy: () => !!session, own: [path.basename(process.execPath), app.getName?.()].filter(Boolean),
    onCall: ({ app: who }) => offer(who), intervalMs: detect.intervalMs, episodes: createEpisodes(detect),
  }) : null;
  const wanted = () => !!watch && !!state().enabled && state().detectCalls === true;
  function syncWatch() { if (!watch) return; if (wanted()) watch.start(); else watch.stop(); }
  async function offer(who) {
    if (session || !wanted()) return;
    const folderOpen = () => { try { notes.root(); return true; } catch { return false; } }; // no folder: a recording could not be saved, so nothing to offer
    if (!folderOpen()) return;
    const ready = detect.ready ? await detect.ready() : (await describe())[0].required.ready;
    if (!ready || session || !wanted() || !folderOpen()) return; // nothing to record with yet, or the person's situation changed while we checked
    notify({
      title: t('mtg.detect-title', { app: who }), body: t('mtg.detect-body'),
      onClick: () => { const w = getWin(); if (!w) return; if (w.isMinimized()) w.restore(); w.show(); w.focus(); send('meeting:auto-start', { title: t('mtg.auto-title', { app: who }) }); },
    });
  }
  syncWatch();

  /* ---------- the recording session ---------- */
  const publicSession = () => ({ id: session.id, title: session.title, phase: session.phase, started: session.started.toISOString(), path: session.path || null, error: session.error || null, progress: session.progress || null, segments: session.segments.length,
    paused: !!session.pausedAt, pausedAt: session.pausedAt ? new Date(session.pausedAt).toISOString() : null, pausedMs: session.pausedMs || 0, micMuted: !!session.micMuted });
  /** recording time so far without the pauses (the 'no sound' warning counts only this) */
  const activeMs = () => (session?.recordingAt ? Date.now() - session.recordingAt - (session.pausedMs || 0) - (session.pausedAt ? Date.now() - session.pausedAt : 0) : 0);
  /** pause, resume, mute or unmute the microphone; the window that captures the audio applies it (meeting-core.js gate) */
  function control(patch = {}) {
    if (!session || session.phase !== 'recording') throw new Error(t('mtg.err-nothing'));
    if (typeof patch.paused === 'boolean' && patch.paused !== !!session.pausedAt) {
      if (patch.paused) session.pausedAt = Date.now();
      else { session.pausedMs = (session.pausedMs || 0) + (Date.now() - session.pausedAt); session.pausedAt = null; }
    }
    if (typeof patch.micMuted === 'boolean') session.micMuted = patch.micMuted;
    sendState(publicSession());
    return publicSession();
  }
  const phase = (p, extra = {}) => { if (!session) return; Object.assign(session, { phase: p }, extra); sendState(publicSession()); };

  async function readWork(file) {
    const rows = (await fs.readFile(file, 'utf8')).split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    const meta = rows.find((r) => r.type === 'meta');
    if (!meta) throw new Error('not a meeting file');
    return { meta, segments: rows.filter((r) => r.type === 'segment') };
  }
  /** writes the note into the workspace with a name that does not overwrite anything */
  async function writeNote(rel, text) {
    await fs.mkdir(path.dirname(notes.resolve(rel, { mustBeNote: true })), { recursive: true });
    for (let i = 1; ; i++) { // writeNew never replaces a file, so a name taken at the same moment just moves to the next
      const abs = notes.resolve(i === 1 ? rel : rel.replace(/\.md$/, ` ${i}.md`), { mustBeNote: true });
      try { await writeNew(abs, text); return notes.relOf(abs); } catch (e) { if (e.code !== 'EEXIST') throw e; } // on failure the work file still holds the transcript
    }
  }

  function memoryGuard() {
    const budget = FEATURES[FEATURE].budget;
    const guard = setInterval(() => {
      if (!session) return clearInterval(guard);
      let total = 0, worker = 0;
      for (const m of app.getAppMetrics()) {
        const kb = m.memory.privateBytes ?? m.memory.workingSetSize; total += kb;
        if (m.pid === session.workerPid) worker = kb;
      }
      const mb = (kb) => Math.round(kb / 1024);
      session.peak.worker = Math.max(session.peak.worker, mb(worker)); session.peak.app = Math.max(session.peak.app, mb(total));
      if (session.phase === 'recording' && (mb(worker) > budget.workerMB || mb(total) > budget.appMB)) {
        send('meeting:stop-request', { reason: t('mtg.err-over-budget', { used: mb(total), limit: budget.appMB }) });
      }
    }, 5000);
    guard.unref();
  }

  async function start({ title } = {}) {
    if (session) throw new Error(t('mtg.err-running'));
    if (speechConflict('meeting', { captions: !!captions })) throw new Error(t('captions.err-running'));
    if (!state().enabled) throw new Error(t('mtg.err-enable'));
    notes.root(); // throws when no folder is open
    const d = await describe();
    if (!d[0].supported) throw new Error(t('mtg.err-unavailable'));
    if (!d[0].required.ready) throw new Error(t('mtg.err-download'));
    const id = `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    const started = new Date();
    const asrId = FEATURES[FEATURE].required.find((c) => COMPONENTS[c].kind === 'asr');
    const asr = COMPONENTS[asrId], dir = (c) => installer.pathOf(c);
    await fs.mkdir(workDir, { recursive: true });
    const workFile = path.join(workDir, `${id}.jsonl`);
    const clean = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Meeting'; // the file name already carries the date and time
    await fs.writeFile(workFile, JSON.stringify({ type: 'meta', id, title: clean, started: started.toISOString(), asr: asrId }) + '\n');
    // no await between this check and the assignment below: captions and a recording cannot both pass it
    if (session || speechConflict('meeting', { captions: !!captions })) { await fs.rm(workFile, { force: true }); throw new Error(t(session ? 'mtg.err-running' : 'captions.err-running')); }
    session = { id, title: clean, started, workFile, asrId, segments: [], phase: 'starting', peak: { worker: 0, app: 0 }, ready: null };
    sendState(publicSession());
    const worker = utilityProcess.fork(workerPath, [], { serviceName: 'Folio meeting transcription', stdio: 'pipe' });
    session.worker = worker;
    let stderr = ''; worker.stderr?.on('data', (b) => { stderr = (stderr + b).slice(-2000); });
    const ready = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(t('mtg.err-engine-late'))), 90000);
      worker.on('message', (m) => {
        if (m.type === 'ready') { clearTimeout(timer); session.loadMs = m.loadMs; resolve(); }
        else if (m.type === 'segment' && session) {
          const seg = { type: 'segment', id: m.id, track: m.track, t0: m.t0, t1: m.t1, text: m.text };
          session.segments.push(seg); fss.appendFile(workFile, JSON.stringify(seg) + '\n', () => {});
          send('meeting:segment', seg);
        } else if (m.type === 'stats' && session) {
          session.queueSec = m.queueSec;
          // no sound has reached the speech engine 12 s into the recording (nothing at all, or only digital silence from a
          // muted or wrong input): say so now, not with an empty note at the end
          if (session.phase === 'recording' && !m.signalSec && !session.silentWarned && !session.pausedAt && activeMs() > 12000) {
            session.silentWarned = true;
            sendState({ ...publicSession(), error: t('mtg.err-no-sound') });
          }
        }
        else if (m.type === 'done' && session) session.done?.(m);
        else if (m.type === 'error') { if (m.fatal) { clearTimeout(timer); reject(new Error(m.error)); } else sendState({ ...publicSession(), error: m.error }); }
      });
      worker.on('exit', (code) => {
        clearTimeout(timer);
        if (!session || session.worker !== worker) return;
        session.workerExited = code;
        if (session.phase === 'recording' || session.phase === 'starting') {
          reject(new Error(t('mtg.err-engine-died', { code, detail: stderr.trim().split('\n').pop() || '' }).trim()));
          send('meeting:stop-request', { reason: t('mtg.err-engine-died-saved') });
        }
        session.done?.(null);
      });
    });
    worker.on('spawn', () => {
      session.workerPid = worker.pid;
      const { port1, port2 } = new MessageChannelMain();
      worker.postMessage({ type: 'init', sherpaDir: dir('sherpa-runtime'), vad: path.join(dir('silero-vad'), 'silero_vad.onnx'),
        asr: { type: asr.modelType, encoder: path.join(dir(asrId), 'encoder.int8.onnx'), decoder: path.join(dir(asrId), 'decoder.int8.onnx'), joiner: path.join(dir(asrId), 'joiner.int8.onnx'), tokens: path.join(dir(asrId), 'tokens.txt'), maxTokensPerSecond: asr.maxTokensPerSecond },
        language: state().language || '', threads: asrThreads(asr.threads, os.availableParallelism?.() || os.cpus().length), maxSegmentSec: asr.maxSegmentSec }, [port1]);
      session.port = port2;
    });
    try { await ready; } catch (e) { const s = session; session = null; try { s.worker.kill(); } catch { /* already gone */ } await fs.rm(workFile, { force: true }); sendState(null); throw e; }
    getWin()?.webContents.postMessage('meeting:port', { id }, [session.port]);
    session.port = null;
    phase('recording'); session.recordingAt = Date.now();
    memoryGuard();
    if (env.FOLIO_MEETING_FAKE_WAV) feedWav(env.FOLIO_MEETING_FAKE_WAV, env.FOLIO_MEETING_FAKE_TRACK || 'them');
    return publicSession();
  }

  function feedWav(file, track) { // tests: a recording without a sound card
    const pcm = wavPcm(fss.readFileSync(file));
    for (let i = 0; i < pcm.length; i += RATE * 2) { // one second per message
      const b = pcm.subarray(i, Math.min(pcm.length, i + RATE * 2)); const ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
      session.worker.postMessage({ type: 'feed', track, pcm: ab });
    }
  }

  /** stops the recording, writes the transcript at once, then the notes when their model is installed */
  let stopping = null; // the stop in progress: a second caller (quit, a window crash) waits for the same save
  function stop() {
    if (stopping) return stopping;
    stopping = stopNow().finally(() => { stopping = null; });
    return stopping;
  }
  async function stopNow() {
    if (!session) throw new Error(t('mtg.err-nothing'));
    if (session.phase !== 'recording' && session.phase !== 'starting') return publicSession();
    const s = session;
    if (s.pausedAt) { s.pausedMs = (s.pausedMs || 0) + (Date.now() - s.pausedAt); s.pausedAt = null; }
    phase('transcribing');
    const done = new Promise((resolve) => { s.done = resolve; });
    let result = null;
    if (s.workerExited === undefined) {
      s.worker.postMessage({ type: 'stop' });
      const wait = Math.max(60000, (s.queueSec || 0) * 4000);
      result = await Promise.race([done, new Promise((r) => setTimeout(() => r(null), wait))]);
    }
    try { s.worker.kill(); } catch { /* already gone */ }
    const durationSec = (Date.now() - s.started.getTime() - (s.pausedMs || 0)) / 1000; // recorded time: pauses left out, like the clock
    const audio = Math.max(result?.audioSec?.me || 0, result?.audioSec?.them || 0);
    const base = { title: s.title, started: s.started, durationSec, asrModel: s.asrId, segments: s.segments,
      stats: { workerPeakMB: s.peak.worker || null, appPeakMB: s.peak.app || null, speed: result?.decodeSec && audio ? +(result.decodeSec / audio).toFixed(3) : null } };
    try {
      s.path = await writeNote(fileName(s.started, s.title), renderMeeting(base));
      await fs.rm(s.workFile, { force: true });
      phase('saved', { path: s.path, audioSec: result?.audioSec });
    } catch (e) { phase('failed', { error: t('mtg.err-save', { err: e.message }) }); session = null; throw e; }
    const out = publicSession();
    const d = (await describe())[0];
    const finish = () => { if (session === s) { session = null; sendState({ ...out, phase: 'idle' }); } };
    if (d.notes.ready && d.autoNotes && s.segments.length) { // the notes come later: the transcript is already saved
      writeNotesFor(s, base).catch((e) => phase('saved', { error: t('mtg.err-notes', { err: e.message }) })).finally(() => setTimeout(finish, 1500));
    } else finish();
    return out;
  }

  async function writeNotesFor(s, base) {
    const llmId = FEATURES[FEATURE].notes.find((c) => COMPONENTS[c].kind === 'llm'), llm = COMPONENTS[llmId];
    const ext = process.platform === 'win32' ? '.exe' : '';
    phase('notes', { progress: { step: 'loading' } });
    const L = numberLines(s.segments);
    s.notesAbort = new AbortController();
    const { notes: drafted } = await draftNotes({
      serverBin: path.join(installer.pathOf('llama-server'), 'bin', 'llama-server' + ext), modelPath: path.join(installer.pathOf(llmId), 'model.gguf'),
      lines: L, threads: Math.max(2, Math.min(llm.threads, (os.availableParallelism?.() || 4) - 1)), contextTokens: llm.contextTokens,
      onProgress: (p) => phase('notes', { progress: p }), signal: s.notesAbort.signal,
    });
    const fresh = renderMeeting({ ...base, notesModel: llmId, notes: drafted });
    const abs = notes.resolve(s.path, { mustBeNote: true });
    const current = await fs.readFile(abs, 'utf8').catch(() => null);
    const ours = renderMeeting(base);
    let text = fresh;
    if (current !== null && current !== ours) { // the person edited the note meanwhile: add the notes above the transcript, keep their text
      const block = fresh.slice(fresh.indexOf('## Notes'), fresh.indexOf('## Transcript'));
      const at = current.indexOf('## Transcript');
      text = at >= 0 ? current.slice(0, at) + block + current.slice(at) : current.trimEnd() + '\n\n' + block;
    }
    await writeAtomic(abs, text);
    phase('saved', { progress: null });
  }

  /** a recording whose app closed before it was saved: write its transcript now */
  async function recover(workId) {
    if (!/^[a-z0-9-]+$/.test(String(workId))) throw new Error(t('mtg.err-unknown-recording'));
    const file = path.join(workDir, `${workId}.jsonl`);
    const { meta, segments } = await readWork(file);
    const last = segments.reduce((m, x) => Math.max(m, x.t1 || 0), 0);
    const p = await writeNote(fileName(new Date(meta.started), meta.title), renderMeeting({ title: meta.title, started: new Date(meta.started), durationSec: last, asrModel: meta.asr, segments }));
    await fs.rm(file, { force: true });
    return p;
  }


  /* ---------- live captions while presenting: the same speech worker, one microphone track, nothing saved ---------- */
  let captions = null; // { worker, pid, phase: 'starting' | 'on', port }
  const fakeCaptions = env.FOLIO_CAPTIONS_FAKE_WORKER || ''; // tests: a stand-in worker, so CI needs no model
  const captionsPublic = (extra = {}) => ({ phase: captions ? captions.phase : 'off', ...extra });
  const captionsSend = (extra) => { try { send('captions:state', captionsPublic(extra)); } catch { /* the window may be gone */ } }; // the window may be gone (closing it stops captions)
  /** whether captions can start now, and if not, why: 'unsupported', 'not-installed' or 'meeting' */
  async function captionsStatus() {
    const f = FEATURES[FEATURE];
    const supported = featureSupported(FEATURE, process.platform, platformKey, env);
    const installed = supported && !fakeCaptions ? Object.values(await installer.statuses(f.captions)).every((x) => x.state === 'ready') : false;
    const why = captionAvailability({ supported, installed, fake: !!fakeCaptions }) || (speechConflict('captions', { meeting: !!session }) === 'meeting-running' ? 'meeting' : null);
    return { available: !why, reason: why, on: captions?.phase === 'on', model: COMPONENTS[CAPTION_ASR].name, bytes: downloadBytes([CAPTION_ASR], platformKey) };
  }
  async function captionsStart() {
    const why = speechConflict('captions', { meeting: !!session, captions: !!captions });
    if (why === 'meeting-running') throw new Error(t('captions.err-meeting'));
    if (why === 'captions-running') return captionsPublic();
    const mine = captions = { worker: null, pid: 0, phase: 'starting', port: null }; // claimed before the first await: a second start finds it
    try {
      const status = await captionsStatus();
      if (captions !== mine) throw new Error(t('captions.err-died')); // stopped while the status was read: no worker is started
      if (status.reason === 'unsupported') throw new Error(t('captions.unsupported'));
      if (status.reason === 'not-installed') throw new Error(t('captions.not-installed', { size: `${Math.round(status.bytes / 2 ** 20)} MB` }));
      if (status.reason === 'meeting' || session) throw new Error(t('captions.err-meeting'));
      captionsSend();
      const asrId = CAPTION_ASR; // Parakeet, whatever the meeting recorder uses: Whisper is never loaded for captions
      const asr = COMPONENTS[asrId], dir = (c) => installer.pathOf(c);
      const worker = utilityProcess.fork(fakeCaptions || workerPath, [], { serviceName: 'Folio live captions', stdio: 'pipe' });
      mine.worker = worker;
      let stderr = ''; worker.stderr?.on('data', (b) => { stderr = (stderr + b).slice(-2000); });
      const ready = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(t('mtg.err-engine-late'))), 90000);
        worker.on('message', (m) => {
          if (captions !== mine) return;
          if (m.type === 'ready') { clearTimeout(timer); resolve(); }
          else if (m.type === 'segment') send('captions:text', { text: m.text, t1: m.t1 });
          else if (m.type === 'error') { if (m.fatal) { clearTimeout(timer); reject(new Error(m.error)); } else captionsSend({ error: m.error }); }
        });
        worker.on('exit', (code) => {
          clearTimeout(timer);
          reject(new Error(t('mtg.err-engine-died', { code, detail: stderr.trim().split('\n').pop() || '' }).trim())); // also when captions were stopped meanwhile: the start must not wait for ever
          if (captions !== mine) return;
          captions = null;
          captionsSend({ error: t('captions.err-died') });
        });
      });
      worker.on('spawn', () => {
        mine.pid = worker.pid;
        const { port1, port2 } = new MessageChannelMain();
        worker.postMessage({ type: 'init', mode: 'captions', sherpaDir: dir('sherpa-runtime'), vad: path.join(dir('silero-vad'), 'silero_vad.onnx'),
          asr: { type: asr.modelType, encoder: path.join(dir(asrId), 'encoder.int8.onnx'), decoder: path.join(dir(asrId), 'decoder.int8.onnx'), joiner: path.join(dir(asrId), 'joiner.int8.onnx'), tokens: path.join(dir(asrId), 'tokens.txt'), maxTokensPerSecond: asr.maxTokensPerSecond },
          threads: captionThreads(asr.threads), maxSegmentSec: CAPTION_SEGMENT_SEC, minSilence: CAPTION_MIN_SILENCE_SEC, maxQueue: CAPTION_MAX_QUEUE }, [port1]);
        mine.port = port2;
      });
      await ready;
      if (captions !== mine) throw new Error(t('captions.err-died'));
      getWin()?.webContents.postMessage('captions:port', {}, [mine.port]);
      mine.port = null; mine.phase = 'on';
      captionsGuard(mine);
      captionsSend();
      return captionsPublic();
    } catch (e) {
      if (captions === mine) captions = null;
      try { mine.worker?.kill(); } catch { /* already gone */ }
      try { mine.port?.close(); } catch { /* already gone */ }
      captionsSend();
      throw e;
    }
  }
  /** the models leave memory at once: the worker is ended, not asked to finish */
  function captionsStop() {
    if (!captions) return false;
    const c = captions; captions = null;
    try { c.worker?.kill(); } catch { /* already gone */ }
    try { c.port?.close(); } catch { /* already gone */ }
    captionsSend();
    return true;
  }
  function captionsGuard(mine) { // the same memory budget as a recording
    const budget = FEATURES[FEATURE].budget;
    const guard = setInterval(() => {
      if (captions !== mine) return clearInterval(guard);
      const m = app.getAppMetrics().find((x) => x.pid === mine.pid);
      const mb = m ? Math.round((m.memory.privateBytes ?? m.memory.workingSetSize) / 1024) : 0;
      if (mb > budget.workerMB) { captionsStop(); captionsSend({ error: t('mtg.err-over-budget', { used: mb, limit: budget.workerMB }) }); clearInterval(guard); }
    }, 5000);
    guard.unref();
  }
  h('captions:status', () => captionsStatus());
  h('captions:start', () => captionsStart());
  h('captions:stop', () => captionsStop());

  h('meeting:start', (o) => start(o));
  h('meeting:stop', () => stop());
  h('meeting:status', () => (session ? publicSession() : null));
  h('meeting:control', (patch) => control(patch));
  h('meeting:recover', (id) => recover(id));
  h('meeting:discard', async (workId) => { if (!/^[a-z0-9-]+$/.test(String(workId))) throw new Error(t('mtg.err-unknown-recording')); await fs.rm(path.join(workDir, `${workId}.jsonl`), { force: true }); return true; });

  /** waits for notes still being written, so quitting does not cut them off (at most 3 minutes) */
  async function settle() { for (let i = 0; session && i < 360; i++) await new Promise((r) => setTimeout(r, 500)); }

  return {
    installer,
    /** live captions: running or not, and the stop that main.js calls when the window goes */
    captions: { active: () => !!captions, stop: captionsStop },
    /** the display-media handler asks this: system sound is only given to the app page while it is starting a recording */
    allowLoopback: (frame) => !!session && (session.phase === 'starting' || session.phase === 'recording') && frame === getWin()?.webContents.mainFrame,
    active: () => !!session && ['starting', 'recording', 'transcribing'].includes(session.phase),
    stop: () => (session ? stop().catch(() => {}) : Promise.resolve()),
    control,
    /** the floating controller asks the window to stop: the window owns the audio, so it tears it down and saves */
    requestStop: () => { if (!session || session.phase !== 'recording') return false; send('meeting:command', 'stop'); return true; },
    /** what the meeting assistant needs to know of the recorder's settings */
    recorder: () => { const st = state(); return { on: !!st.enabled, assistantOn: st.assistant === true, noticeFor: st.assistantNoticeFor || '', language: st.language || '' }; },
    acknowledgeAssistant: (providerId) => { state().assistantNoticeFor = String(providerId).slice(0, 300); saveSettings(); },
    /** the lines transcribed so far in the recording under way, or null */
    segments: () => (session && ['recording', 'transcribing'].includes(session.phase) ? session.segments.slice() : null),
    /** the session as the window sees it, or null */
    current: () => (session ? publicSession() : null),
    settle,
    /** stops a notes engine still running (the app is quitting); the transcript is already saved */
    abortNotes: () => session?.notesAbort?.abort(),
  };
}
