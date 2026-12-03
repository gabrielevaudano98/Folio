// Folio — the floating meeting controller's page (its own small window, see src/main/meeting/widget.js).
// Shows the clock and state of the recording and its basic commands. Its strings come translated from the main process,
// so the page does not load the whole catalogue; its only door to the app is `window.folioWidget` (widget-preload.cjs).
import { stateLine, announce } from './meeting-core.js';
import { icons } from './icons.js';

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
  paint();
}
const act = (p) => p.catch(() => {}); // the main process shows errors in the app; the controller only follows the state

$('mw-mute').addEventListener('click', () => act(api.control({ micMuted: !state?.micMuted })));
$('mw-pause').addEventListener('click', () => act(api.control({ paused: !state?.paused })));
$('mw-stop').addEventListener('click', () => act(api.command('stop')));
$('mw-open').addEventListener('click', () => act(api.command('open')));

api.onState((s) => { state = s; paint(); });
api.onTheme(theme);
api.onLayout(({ up, open }) => { $('mw').dataset.up = String(!!up); $('mw').dataset.open = String(!!open); });
setInterval(paint, 1000); // the clock

api.init().then((o) => { state = o.state; theme(o); }).catch(() => {});
