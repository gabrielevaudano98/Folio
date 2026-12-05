// Folio — the meeting recorder's pure helpers shared by the recording bar (meeting.js) and the floating controller
// (meeting-widget.js): the clock that leaves out paused time, and what the short state line says. No DOM, tested in Node.

/** milliseconds recorded so far, without the time spent paused. `s`: the session the main process publishes. */
export function elapsedMs(s, now = Date.now()) {
  if (!s?.started) return 0;
  const start = new Date(s.started).getTime();
  const pausedNow = s.paused && s.pausedAt ? Math.max(0, now - new Date(s.pausedAt).getTime()) : 0;
  return Math.max(0, now - start - (s.pausedMs || 0) - pausedNow);
}

export const clock = (ms) => {
  const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

/** the i18n key and variables of the one-line state; `t` is passed so this stays free of the catalogue */
export function stateLine(s, t, now = Date.now()) {
  if (!s) return '';
  const p = s.phase, pr = s.progress;
  if (p === 'starting') return t('mtg.starting');
  if (p === 'recording') return s.paused ? t('mtg.paused-clock', { time: clock(elapsedMs(s, now)) }) : t('mtg.rec-clock', { time: clock(elapsedMs(s, now)) });
  if (p === 'transcribing') return t('mtg.finishing');
  if (p === 'notes') return pr?.step === 'loading' ? t('mtg.loading-notes') : pr?.total ? t('mtg.writing-n', { n: Math.min(pr.done + 1, pr.total), total: pr.total }) : t('mtg.writing');
  if (p === 'saved') return t('mtg.saved');
  return '';
}

/** what a screen reader is told when the state changes: like the state line, without the ticking clock */
export function announce(s, t) {
  if (s?.phase !== 'recording') return stateLine(s, t);
  return [s.paused ? t('mtg.rec-paused') : t('mtg.rec-on'), s.micMuted ? t('mtg.mic-muted') : ''].filter(Boolean).join(', ');
}

/** what the window sends to the speech engine for one 100 ms block: the block, a silent block of the same length, or nothing.
 *  Muting sends silence rather than nothing, so the microphone's timeline stays aligned with the computer sound's. */
export function gate(track, block, s) {
  if (!s || s.paused) return null;
  if (track === 'me' && s.micMuted) return new ArrayBuffer(block.byteLength);
  return block;
}
