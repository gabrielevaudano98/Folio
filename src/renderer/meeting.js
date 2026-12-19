// Folio — meeting recorder in the window: the Settings section, audio capture and the recording bar.
// Loaded on demand (opening Settings or starting a recording), so it costs nothing at startup.
// Capture: the microphone ('me') and the computer's sound ('them', Windows loopback) go through one AudioContext at
// 16 kHz into an AudioWorklet, which posts 100 ms Int16 blocks; they travel on a MessagePort straight to the worker.

import { t as tr, tl } from './i18n.js';
import { stateLine, announce, gate } from './meeting-core.js';
import { icons } from './icons.js';

const GB = (n) => `${(n / 2 ** 30).toFixed(n >= 2 ** 30 ? 1 : 2)} GB`;
/** why the assistant, switched on, cannot answer yet (no key, or a local model) */
const aiNote = (a) => (!a?.on ? '' : a.reason === 'local' ? ` ${tr('mtg.ask-local')}` : a.reason === 'no-key' || a.reason === 'no-provider' ? ` ${tr('mtg.ask-no-key')}` : '');
const pct = (d, t) => (t ? Math.min(100, Math.floor((d / t) * 100)) : 0);

export function createMeeting(ui) {
  const { esc, toast, confirm, prompt, openFile, refreshTree, openSettings } = ui;
  const setFeature = (f) => { feature = f; ui.onFeature?.(f); }; // the sidebar's record button follows what Settings changes
  let feature = null, host = null, progress = {}, rec = null, bar = null, state = null;

  /* ---------------- Settings section ---------------- */
  const group = (part) => feature?.[part];
  function partState(part) {
    const g = group(part); if (!g) return { label: '', busy: false };
    const live = g.components.map((c) => ({ ...c, ...(progress[c.id] || {}) }));
    const done = live.reduce((n, c) => n + (c.state === 'ready' ? c.total : c.done || 0), 0), total = live.reduce((n, c) => n + c.total, 0);
    const err = live.find((c) => c.error)?.error;
    const working = live.find((c) => ['queued', 'downloading', 'verifying', 'unpacking'].includes(c.state));
    if (live.every((c) => c.state === 'ready')) return { ready: true, label: tr('mtg.ready', { size: GB(g.bytes) }) };
    if (working) return { busy: true, done, total, label: working.state === 'verifying' ? tr('mtg.checking') : working.state === 'unpacking' ? tr('mtg.installing') : tr('mtg.downloading', { pct: pct(done, total), size: GB(total) }) };
    if (live.some((c) => c.state === 'corrupt' || c.state === 'outdated')) return { label: tr('mtg.redo'), repair: true };
    const partial = live.some((c) => c.state === 'partial');
    return { label: err ? tr('mtg.stopped', { err }) : partial ? tr('mtg.paused', { pct: pct(done, total), size: GB(total) }) : tr('mtg.not-downloaded', { size: GB(total) }), error: !!err, partial };
  }
  function partRow(part, title, sub) {
    const s = partState(part), id = `fp-${part}`;
    const btn = s.ready ? `<button class="btn" type="button" data-feat="remove" data-part="${part}">${tr('mtg.remove')}</button>`
      : s.busy ? `<button class="btn" type="button" data-feat="cancel">${tr('mtg.cancel')}</button>`
        : `<button class="btn ${part === 'required' ? 'btn-primary' : ''}" type="button" data-feat="install" data-part="${part}" ${feature.busy ? 'disabled' : ''}>${s.partial ? tr('mtg.resume') : s.repair ? tr('mtg.download-again') : tr('mtg.download')}</button>`;
    return `<div class="row feature-part" data-part-row="${part}">
      <div class="row-main"><span class="row-title">${esc(title)}</span><span class="row-sub" id="${id}" ${s.error ? 'data-error="true"' : ''}>${esc(sub)} · ${esc(s.label)}</span>
        ${s.busy ? `<progress class="feature-progress" max="100" value="${pct(s.done, s.total)}" aria-labelledby="${id}"></progress>` : ''}</div>${btn}</div>`;
  }
  function sectionHtml() {
    const f = feature;
    if (!f.supported) return `<h3>${tr('app.optional-features')}</h3><div class="rows"><div class="row"><div class="row-main"><span class="row-title">${esc(tl('mtg', f.name))}</span><span class="row-sub">${tr('mtg.windows-only')}</span></div></div></div>`;
    const req = partState('required');
    const unsaved = f.unsaved.map((u) => `<div class="row"><div class="row-main"><span class="row-title">${tr('mtg.unsaved', { title: esc(u.title) })}</span><span class="row-sub">${tr('mtg.unsaved-sub', { n: u.segments, when: esc(new Date(u.started).toLocaleString()) })}</span></div>
      <button class="btn" type="button" data-feat="discard" data-work="${esc(u.id)}">${tr('mtg.discard')}</button><button class="btn btn-primary" type="button" data-feat="recover" data-work="${esc(u.id)}">${tr('mtg.save-transcript')}</button></div>`).join('');
    const lic = [...new Map([...f.required.components, ...f.captions.components, ...f.notes.components].map((c) => [c.id, c])).values()]
      .map(
        (c) =>
          `<li><strong>${esc(c.name)}</strong> · ${esc(c.license)} · ${esc(c.attribution)} <button class="btn btn-quiet" type="button" data-open-url="${esc(c.licenseUrl)}">${tr('mtg.license')}</button></li>`,
      )
      .join('');
    return `<h3>${tr('app.optional-features')}</h3>
      <p class="group-note">${tr('mtg.group-note')}</p>
      <div class="rows">
        <div class="row"><div class="row-main"><span class="row-title" id="feat-meeting-title">${esc(tl('mtg', f.name))}</span><span class="row-sub">${esc(tl('mtg', f.description))}</span></div>
          <label class="switch"><input type="checkbox" role="switch" data-feat="enable" aria-labelledby="feat-meeting-title" ${f.enabled ? 'checked' : ''}></label></div>
        ${partRow('captions', tr('captions.model'), tr('captions.model-sub'))}
        ${f.enabled ? partRow('required', tr('mtg.speech-model'), tr('mtg.needed')) : ''}
        ${f.enabled ? partRow('notes', tr('mtg.notes-model'), tr('mtg.notes-optional')) : ''}
        ${f.enabled && f.notes.ready ? `<div class="row"><div class="row-main"><span class="row-title" id="feat-auto">${tr('mtg.auto-notes')}</span><span class="row-sub">${tr('mtg.auto-notes-sub')}</span></div><label class="switch"><input type="checkbox" role="switch" data-feat="auto" aria-labelledby="feat-auto" ${f.autoNotes ? 'checked' : ''}></label></div>` : ''}
        ${
          f.enabled
            ? `<div class="row"><div class="row-main"><label class="row-title" for="feat-lang">${tr('mtg.language')}</label><span class="row-sub">${tr('mtg.language-sub')}</span></div>
          <select class="select" id="feat-lang" data-feat="lang">${[
            ['', tr('mtg.detect')],
            ['it', 'Italiano'],
            ['en', 'English'],
          ]
            .map(([v, l]) => `<option value="${v}" ${f.language === v ? 'selected' : ''}>${l}</option>`)
            .join('')}</select></div>`
            : ''
        }
        ${f.enabled && req.ready ? `<div class="row"><div class="row-main"><span class="row-title" id="feat-float">${tr('mtg.float')}</span><span class="row-sub">${tr('mtg.float-sub')}</span></div><label class="switch"><input type="checkbox" role="switch" data-feat="float" aria-labelledby="feat-float" ${f.floatingControls ? 'checked' : ''}></label></div>` : ''}
        ${f.enabled && req.ready ? `<div class="row"><div class="row-main"><span class="row-title" id="feat-assist">${tr('mtg.assistant')}</span><span class="row-sub">${tr('mtg.assistant-sub')}${aiNote(f.assistant)}</span></div><label class="switch"><input type="checkbox" role="switch" data-feat="assist" aria-labelledby="feat-assist" ${f.assistant?.on ? 'checked' : ''}></label></div>` : ''}
        ${f.enabled && req.ready && f.detectSupported ? `<div class="row"><div class="row-main"><span class="row-title" id="feat-detect">${tr('mtg.detect-calls')}</span><span class="row-sub">${tr('mtg.detect-calls-sub')}</span></div><label class="switch"><input type="checkbox" role="switch" data-feat="detect" aria-labelledby="feat-detect" ${f.detectCalls ? 'checked' : ''}></label></div>` : ''}
        ${unsaved}
        ${f.enabled && req.ready ? `<div class="row"><div class="row-main"><span class="row-title">${tr('mtg.record')}</span><span class="row-sub">${tr('mtg.record-sub')}</span></div><button class="btn btn-primary" type="button" data-feat="start" ${f.session ? 'disabled' : ''}>${f.session ? tr('mtg.recording-btn') : tr('mtg.start')}</button></div>` : ''}
      </div>
      ${f.enabled ? `<details class="feature-licenses"><summary>${tr('mtg.licenses')}</summary><ul>${lic}</ul></details>` : ''}`;
  }
  const paint = () => { if (host?.isConnected && feature) { const focus = document.activeElement?.dataset?.feat; host.innerHTML = sectionHtml(); host.removeAttribute('aria-busy'); if (focus) host.querySelector(`[data-feat="${focus}"]`)?.focus(); } };
  async function refresh() { setFeature((await folio.features.list())[0]); paint(); return feature; }

  async function onClick(e) {
    const b = e.target.closest('[data-feat]'); if (!b || b.type === 'checkbox') return;
    const a = b.dataset.feat;
    try {
      if (a === 'install') { b.disabled = true; progress = {}; const p = folio.features.install('meeting-recorder', b.dataset.part); setTimeout(refresh, 50); setFeature((await p)[0]); progress = {}; paint(); }
      else if (a === 'cancel') await folio.features.cancel();
      else if (a === 'remove') { if (await confirm({ title: tr('mtg.remove-title'), body: tr('mtg.remove-body'), action: tr('mtg.remove'), danger: true })) { await folio.features.uninstall('meeting-recorder', b.dataset.part); openSettings('features'); } }
      else if (a === 'recover') { const p = await folio.meeting.recover(b.dataset.work); await refreshTree(); toast(tr('mtg.transcript-saved'), { action: [tr('mtg.open'), () => openFile(p)] }); await refresh(); }
      else if (a === 'discard') { if (await confirm({ title: tr('mtg.discard-title'), body: tr('mtg.discard-body'), action: tr('mtg.discard'), danger: true })) { await folio.meeting.discard(b.dataset.work); } openSettings('features'); }
      else if (a === 'start') { b.closest('dialog')?.close(); start(); }
    } catch (er) { toast(er.message, { kind: 'error' }); refresh(); }
  }
  async function onChange(e) {
    const el = e.target.closest('[data-feat]'); if (!el) return;
    try {
      if (el.dataset.feat === 'enable') { setFeature((await folio.features.set('meeting-recorder', { enabled: el.checked }))[0]); paint(); }
      if (el.dataset.feat === 'auto') { setFeature((await folio.features.set('meeting-recorder', { autoNotes: el.checked }))[0]); }
      if (el.dataset.feat === 'assist') { setFeature((await folio.features.set('meeting-recorder', { assistant: el.checked }))[0]); paint(); }
      if (el.dataset.feat === 'float') { setFeature((await folio.features.set('meeting-recorder', { floatingControls: el.checked }))[0]); }
      if (el.dataset.feat === 'detect') { setFeature((await folio.features.set('meeting-recorder', { detectCalls: el.checked }))[0]); }
      if (el.dataset.feat === 'lang') { setFeature((await folio.features.set('meeting-recorder', { language: el.value }))[0]); }
    } catch (er) { toast(er.message, { kind: 'error' }); }
  }
  folio.features.onProgress((p) => { progress = p || {}; if (!Object.keys(progress).length) return refresh(); if (!host?.isConnected) return; for (const part of ['captions', 'required', 'notes']) {
    const row = host.querySelector(`[data-part-row="${part}"]`); if (!row || !group(part)) continue;
    const s = partState(part); const sub = row.querySelector('.row-sub'); const bar = row.querySelector('progress');
    if (s.busy && !bar) { paint(); return; }
    if (bar) bar.value = pct(s.done, s.total);
    if (sub) sub.textContent = `${part === 'captions' ? tr('captions.model-sub') : part === 'required' ? tr('mtg.needed') : tr('mtg.notes-optional')} · ${s.label}`;
  } });

  async function renderSettings(el) {
    host = el;
    el.addEventListener('click', onClick); el.addEventListener('change', onChange);
    await refresh();
  }

  /* ---------------- capture ---------------- */
  async function connect(track, stream) {
    if (!rec) { for (const t of stream.getTracks()) t.stop(); return; } // stopped while the device was being opened: release it
    const src = rec.ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(rec.ctx, 'folio-pcm16');
    node.port.onmessage = (e) => { rec.last[track] = performance.now(); const b = gate(track, e.data, state); if (b) folio.meeting.push(track, b); }; // paused: nothing; mic muted: silence
    src.connect(node); node.connect(rec.sink);
    for (const t of stream.getAudioTracks()) t.onended = () => rec && reacquire(track);
    rec.inputs[track] = { stream, src, node };
  }
  function disconnect(track) {
    const i = rec?.inputs[track]; if (!i) return;
    for (const t of i.stream.getTracks()) { t.onended = null; t.stop(); }
    try { i.src.disconnect(); i.node.disconnect(); i.node.port.onmessage = null; } catch { /* already gone */ }
    delete rec.inputs[track];
  }
  const getMic = () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  async function getSystem() {
    const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    for (const t of s.getVideoTracks()) t.stop(); // only the sound is used; the picture is dropped at once
    if (!s.getAudioTracks().length) throw new Error('No computer sound was given.');
    return s;
  }
  /** a stream that stops delivering audio (a headset unplugged, a device switched) is opened again */
  async function reacquire(track) {
    if (!rec || rec.busy[track]) return;
    rec.busy[track] = true;
    try { disconnect(track); await connect(track, track === 'me' ? await getMic() : await getSystem()); rec.last[track] = performance.now(); toast(track === 'me' ? tr('mtg.mic-back') : tr('mtg.sound-back')); }
    catch { rec.lost[track] = true; } finally { if (rec) rec.busy[track] = false; }
  }
  function watchdog() {
    const now = performance.now();
    for (const track of Object.keys(rec.inputs)) if (now - (rec.last[track] || rec.t0) > 3000 && now - (rec.tried[track] || 0) > 10000) { rec.tried[track] = now; reacquire(track); }
    paintBar();
  }

  /* ---------------- recording bar ---------------- */
  // The bar is built once and then only its text and attributes change, so a focused button keeps the focus while the
  // clock ticks. The clock is not a live region; a separate status line announces changes of state only.
  function paintBar() {
    if (!state || state.phase === 'idle') { bar?.remove(); bar = null; return; }
    if (!bar) {
      bar = document.createElement('div'); bar.className = 'meeting-bar'; bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', tr('mtg.bar-label'));
      bar.innerHTML = `<span class="meeting-dot" aria-hidden="true"></span><span class="meeting-label"></span><span class="visually-hidden" role="status" data-meeting-status></span>
        <span class="meeting-warn" data-meeting-muted hidden>${tr('mtg.mic-muted')}</span><span class="meeting-warn" data-meeting-nosound hidden>${tr('mtg.no-sound')}</span>
        <button class="icon-btn" type="button" data-meeting-ask hidden aria-label="${tr('mtg.ask')}" data-tip="${tr('mtg.ask')}">${icons.spark}</button>
        <button class="icon-btn" type="button" data-meeting-mute hidden></button><button class="icon-btn" type="button" data-meeting-pause hidden></button>
        <button class="btn" type="button" data-meeting-stop hidden>${tr('mtg.stop')}</button>`;
      document.body.appendChild(bar);
      bar.addEventListener('click', (e) => {
        if (e.target.closest('[data-meeting-stop]')) stop();
        else if (e.target.closest('[data-meeting-pause]')) control({ paused: !state?.paused });
        else if (e.target.closest('[data-meeting-mute]')) control({ micMuted: !state?.micMuted });
        else if (e.target.closest('[data-meeting-ask]')) folio.meeting.openAssistant().catch((er) => toast(er.message, { kind: 'error' }));
      });
    }
    const live = state.phase === 'recording', q = (sel) => bar.querySelector(sel);
    q('.meeting-dot').dataset.live = String(live && !state.paused);
    const text = stateLine(state, tr); if (q('.meeting-label').textContent !== text) q('.meeting-label').textContent = text;
    const said = announce(state, tr); if (q('[data-meeting-status]').textContent !== said) q('[data-meeting-status]').textContent = said;
    q('[data-meeting-muted]').hidden = !(live && state.micMuted);
    q('[data-meeting-nosound]').hidden = !rec?.lost?.them;
    const toggle = (b, on, icon, onLabel, offLabel) => {
      b.hidden = !live; const l = on ? onLabel : offLabel;
      if (b.getAttribute('aria-label') === l) return;
      b.innerHTML = icon; b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-label', l); b.dataset.tip = l;
    };
    toggle(q('[data-meeting-mute]'), !!state.micMuted, state.micMuted ? icons.micOff : icons.mic, tr('mtg.unmute'), tr('mtg.mute'));
    toggle(q('[data-meeting-pause]'), !!state.paused, state.paused ? icons.play : icons.pause, tr('mtg.resume-rec'), tr('mtg.pause'));
    q('[data-meeting-stop]').hidden = !live;
    q('[data-meeting-ask]').hidden = !(live && feature?.assistant?.available);
  }
  let lastError = null;
  folio.meeting.onState((s) => {
    state = s; paintBar(); if (host?.isConnected) refresh();
    if (!s || s.phase === 'idle' || s.phase === 'starting') lastError = null; // each recording shows its own errors
    if (s?.error && s.error !== lastError) { lastError = s.error; toast(s.error, { kind: 'error' }); }
    if (s?.phase === 'idle' && s.path && state?.progress !== undefined) refreshTree();
  });
  folio.meeting.onStopRequest(({ reason }) => { toast(reason, { kind: 'error' }); stop(); });
  folio.meeting.onCommand((cmd) => { if (cmd === 'stop') stop(); }); // Stop pressed on the floating controller
  folio.meeting.onAssistant((st) => { if (!feature) return; feature = { ...feature, assistant: { ...feature.assistant, ...st } }; paintBar(); paint(); }); // provider, key or switch changed
  async function control(patch) { try { state = await folio.meeting.control(patch); paintBar(); } catch (e) { toast(e.message, { kind: 'error' }); } }

  let stops = 0; // counts Stops: a start still opening devices gives up when one came in meanwhile
  let starting = false; // set before the first await: two quick clicks (or a click and a notification) must not start two sessions, the second would stop the first
  async function start(o = {}) {
    if (rec || starting) return;
    starting = true;
    try { await startNow(o); } finally { starting = false; }
  }
  /** `title` given (a call the app noticed) or `quick` (the sidebar button): no question about the title, the note can be renamed after */
  async function startNow({ title: given, quick } = {}) {
    try {
      const f = await refresh();
      if (f.session) return toast(tr('mtg.still-saving'));
      if (!f.supported || !f.enabled || !f.required.ready) { toast(tr('mtg.turn-on')); return openSettings('features'); }
      if (!f.noticeSeen) {
        const ok = await confirm({ title: tr('mtg.notice-title'), body: tr('mtg.notice-body'), action: tr('mtg.understand') });
        if (!ok) return;
        await folio.features.set('meeting-recorder', { noticeSeen: true });
      }
      const title = quick || typeof given === 'string' ? given || '' : await prompt({ title: tr('mtg.record'), label: tr('mtg.title'), value: '', hint: tr('mtg.title-hint'), action: tr('mtg.start'), allowEmpty: true, validate: false });
      if (title === null) return;
      state = { phase: 'starting', started: new Date().toISOString() }; paintBar();
      await folio.meeting.start({ title });
      for (let i = 0; i < 40 && !folio.meeting.ready(); i++) await new Promise((r) => setTimeout(r, 50));
      const mine = stops;
      const ctx = new AudioContext({ sampleRate: 16000 });
      await ctx.audioWorklet.addModule('./meeting-worklet.js');
      if (stops !== mine) { ctx.close().catch(() => {}); return; } // stopped (from the floating controls) while starting
      const sink = ctx.createGain(); sink.gain.value = 0; sink.connect(ctx.destination); // keeps the graph running without playing anything
      rec = { ctx, sink, inputs: {}, last: {}, busy: {}, tried: {}, lost: {}, t0: performance.now() };
      try { await connect('me', await getMic()); } catch (e) { throw new Error(tr('mtg.mic-unavailable', { err: e.message })); }
      try { await connect('them', await getSystem()); } catch { rec.lost.them = true; toast(tr('mtg.sound-unavailable'), { kind: 'error' }); }
      if (!rec) return; // stopped while the devices were opening; connect() released them
      rec.timer = setInterval(watchdog, 1000);
    } catch (e) {
      toast(e.message, { kind: 'error' });
      teardown();
      await folio.meeting.stop().catch(() => {});
      state = null; paintBar();
    }
  }
  function teardown() {
    if (!rec) return;
    clearInterval(rec.timer);
    for (const t of Object.keys(rec.inputs)) disconnect(t);
    rec.ctx.close().catch(() => {});
    rec = null;
  }
  async function stop() {
    if (!rec && state?.phase !== 'recording') return;
    stops++;
    teardown();
    try {
      const r = await folio.meeting.stop();
      await refreshTree();
      if (r?.path) toast(tr('mtg.meeting-saved'), { action: [tr('mtg.open'), () => openFile(r.path)] });
    } catch (e) { toast(e.message, { kind: 'error' }); }
  }
  return { renderSettings, start, stop, toggle: () => (rec ? stop() : start()), quickToggle: () => (state?.phase === 'starting' ? undefined : rec || state?.phase === 'recording' ? stop() : start({ quick: true })), recording: () => !!rec };
}
