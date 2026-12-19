// Folio — the floating meeting controller's page (its own small window, see src/main/meeting/widget.js).
// Shows the clock and state of the recording and its basic commands. Its strings come translated from the main process,
// so the page does not load the whole catalogue; its only door to the app is `window.folioWidget` (widget-preload.cjs).
import { stateLine, announce } from './meeting-core.js';
import { icons } from './icons.js';
import { esc } from '../shared/escape.js';

const api = window.folioWidget;
const $ = (id) => document.getElementById(id);
let strings = {}, state = null, shownError = null, errorUntil = 0; // a warning (no sound, an engine error) shows for 8 s in place of the clock
const t = (k, v = {}) => String(strings[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => (v[n] ?? ''));

function label(btn, text) { btn.setAttribute('aria-label', text); btn.title = text; }
function paint() {
  const live = state?.phase === 'recording';
  if (state?.error && state.error !== shownError) { shownError = state.error; errorUntil = Date.now() + 8000; }
  const err = Date.now() < errorUntil ? shownError : '';
  const l = $('mw-label'); l.textContent = err || stateLine(state, t); l.dataset.error = String(!!err); l.title = err;
  const said = err || announce(state, t); if ($('mw-status').textContent !== said) $('mw-status').textContent = said;
  $('mw-dot').dataset.live = String(live && !state.paused);
  const mute = $('mw-mute'), pause = $('mw-pause'), stop = $('mw-stop');
  mute.innerHTML = state?.micMuted ? icons.micOff : icons.mic; mute.setAttribute('aria-pressed', String(!!state?.micMuted));
  label(mute, state?.micMuted ? t('mtg.unmute') : t('mtg.mute'));
  pause.innerHTML = state?.paused ? icons.play : icons.pause; pause.setAttribute('aria-pressed', String(!!state?.paused));
  label(pause, state?.paused ? t('mtg.resume-rec') : t('mtg.pause'));
  for (const b of [mute, pause, stop]) b.disabled = !live;
}
function theme(o) {
  if (o.strings) strings = o.strings;
  document.documentElement.dataset.mode = o.dark ? 'dark' : 'light';
  document.documentElement.lang = o.language || 'en';
  $('mw-bar').setAttribute('aria-label', t('mtg.widget-label'));
  $('mw-stop').innerHTML = icons.recStop; label($('mw-stop'), t('mtg.stop'));
  $('mw-open').innerHTML = icons.openApp; label($('mw-open'), t('mtg.open-folio'));
  paint(); paintAssistant();
}
const act = (p) => p.catch(() => {}); // the main process shows errors in the app; the controller only follows the state

$('mw-mute').addEventListener('click', () => act(api.control({ micMuted: !state?.micMuted })));
$('mw-pause').addEventListener('click', () => act(api.control({ paused: !state?.paused })));
$('mw-stop').addEventListener('click', () => act(api.command('stop')));
$('mw-open').addEventListener('click', () => act(api.command('open')));

/* ---------- the assistant (only when Settings and an AI provider allow it) ---------- */
const PANEL = 420;
let ai = null, current = null, answer = '', panelOpen = false, chips = '';
const PRESET_KEY = { summary: 'mtg.ask-p-summary', questions: 'mtg.ask-p-questions', missed: 'mtg.ask-p-missed', actions: 'mtg.ask-p-actions', explain: 'mtg.ask-p-explain' };
function paintAssistant() {
  const askBtn = $('mw-ask');
  askBtn.hidden = !ai?.available; askBtn.innerHTML = icons.spark; label(askBtn, t('mtg.ask')); askBtn.setAttribute('aria-expanded', String(panelOpen));
  if (!ai?.available && panelOpen) setPanel(false);
  $('mw-title').textContent = t('mtg.ask-label');
  $('mw-close').innerHTML = icons.close; label($('mw-close'), t('mtg.ask-close'));
  const notice = !ai?.noticeSeen;
  $('mw-notice').hidden = !notice; $('mw-notice-text').textContent = t('mtg.ask-notice', { provider: ai?.provider || '' }); $('mw-notice-ok').textContent = t('mtg.ask-notice-ok');
  const busy = !!current;
  $('mw-presets').hidden = notice; $('mw-ask-form').hidden = notice; $('mw-answer').hidden = notice;
  const want = (ai?.presets || []).join() + '|' + document.documentElement.lang; // built again only when the list or the language changes, so a focused chip keeps the focus
  if (want !== chips) { chips = want; $('mw-presets').innerHTML = (ai?.presets || []).map((p) => `<button class="mw-chip" type="button" data-preset="${p}">${esc(t(PRESET_KEY[p] || p))}</button>`).join(''); }
  for (const b of $('mw-presets').querySelectorAll('button')) b.disabled = busy;
  $('mw-presets').setAttribute('aria-label', t('mtg.ask-label'));
  $('mw-q').placeholder = t('mtg.ask-placeholder'); $('mw-q').setAttribute('aria-label', t('mtg.ask-placeholder'));
  $('mw-send').textContent = t('mtg.ask-send'); $('mw-send').disabled = busy;
  $('mw-copy').textContent = t('mtg.ask-copy'); $('mw-ask-stop').textContent = t('mtg.ask-stop');
  $('mw-ask-stop').hidden = !busy; $('mw-copy').hidden = busy || !answer;
  $('mw-answer-actions').hidden = !busy && !answer;
  const a = $('mw-answer');
  a.dataset.empty = String(!answer && !busy);
  a.textContent = answer || (busy ? t('mtg.ask-thinking') : t('mtg.ask-empty'));
}
async function setPanel(on) {
  panelOpen = on;
  $('mw-panel').hidden = !on; $('mw').dataset.open = String(on);
  await act(api.resize(on ? PANEL : 0));
  paintAssistant();
  if (on) ($('mw-notice').hidden ? $('mw-q') : $('mw-notice-ok')).focus();
  else $('mw-ask').focus(); // the focus was inside the panel that just closed
}
async function ask(q) {
  if (current) return;
  answer = ''; current = -1; paintAssistant(); // held until the main process gives the question its id
  $('mw-ask-status').textContent = t('mtg.ask-thinking');
  try { const { id } = await api.ask(q); if (current === -1) current = id; } catch (e) { current = null; answer = e.message; $('mw-ask-status').textContent = e.message; } // the answer may be over before the id arrives
  paintAssistant();
}
$('mw-ask').addEventListener('click', async () => { if (!panelOpen) ai = await api.assistant().catch(() => ai); setPanel(!panelOpen); });
$('mw-close').addEventListener('click', () => setPanel(false));
$('mw-notice-ok').addEventListener('click', async () => { ai = await api.ack().catch(() => ai); paintAssistant(); $('mw-q').focus(); });
$('mw-presets').addEventListener('click', (e) => { const b = e.target.closest('[data-preset]'); if (b) ask({ preset: b.dataset.preset }); });
$('mw-ask-form').addEventListener('submit', (e) => { e.preventDefault(); const q = $('mw-q').value.trim(); if (!q) return; $('mw-q').value = ''; ask({ question: q }); });
$('mw-ask-stop').addEventListener('click', () => act(api.askStop()));
$('mw-copy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(answer); $('mw-copy').textContent = t('mtg.ask-copied'); } catch { /* the clipboard may be refused */ } });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && panelOpen) setPanel(false); });
api.onAnswer((ev) => {
  if (ev.type === 'start') { current = ev.id; answer = ''; }
  else if (ev.id !== current) return;
  else if (ev.type === 'text') answer += ev.text;
  else if (ev.type === 'done') { current = null; if (ev.cut) answer += `\n\n${t('mtg.ask-cut')}`; $('mw-ask-status').textContent = answer; } // read once, whole, not token by token
  else if (ev.type === 'stopped') { current = null; answer = answer ? `${answer}\n\n${t('mtg.ask-stopped')}` : t('mtg.ask-stopped'); $('mw-ask-status').textContent = t('mtg.ask-stopped'); }
  else if (ev.type === 'error') { current = null; answer = ev.message; $('mw-ask-status').textContent = ev.message; }
  paintAssistant();
  const a = $('mw-answer'); a.scrollTop = a.scrollHeight;
});
api.onAssistant((st) => { ai = st; paintAssistant(); });
api.onOpenPanel(async () => { ai = await api.assistant().catch(() => ai); if (ai?.available) setPanel(true); });

api.onState((s) => { state = s; paint(); });
api.onTheme(theme);
api.onLayout(({ up, open }) => { $('mw').dataset.up = String(!!up); $('mw').dataset.open = String(!!open); });
setInterval(paint, 1000); // the clock

api.init().then((o) => { state = o.state; theme(o); }).catch(() => {});
