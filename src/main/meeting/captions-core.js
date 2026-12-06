// Folio — live captions while presenting: the rules that do not need Electron. Captions reuse the meeting recorder's speech
// worker (one microphone track, short segments) and share its memory budget, so only one speech job runs at a time.

import { COMPONENTS, FEATURES } from '../features/catalog.js';

/** captions use Parakeet, never Whisper: Whisper pads every segment to 30 s (26 s of audio took 28 s to decode), Parakeet does not */
export const CAPTION_ASR = FEATURES['meeting-recorder'].captions.find((id) => COMPONENTS[id].kind === 'asr');
/** a caption appears a few seconds after the words: segments are cut at most this long (the meeting recorder's are up to 28 s); Parakeet has no padding, so short pieces cost little */
export const CAPTION_SEGMENT_SEC = 2.5;
/** a short pause already ends a caption segment (the meeting recorder waits 0.5 s) */
export const CAPTION_MIN_SILENCE_SEC = 0.3;
/** speech segments waiting to be decoded; older ones are dropped when the computer is slower than the speaker, so captions never fall far behind */
export const CAPTION_MAX_QUEUE = 2;
/** two threads whatever the processor: a presentation program runs next to it */
export const CAPTION_MAX_THREADS = 2;

/** CPU threads for the captions engine: the catalog's number, never more than CAPTION_MAX_THREADS */
export function captionThreads(base) {
  return Math.max(1, Math.min(CAPTION_MAX_THREADS, Math.floor(base) || 1));
}

/**
 * One speech job at a time. `want` is 'meeting' or 'captions'; `running` says what is running now.
 * Returns null when it may start, else why not: 'meeting-running' (a recording, including its notes, holds the models) or
 * 'captions-running' (captions already run; for captions that is not an error, the caller just reuses them).
 */
export function speechConflict(want, running = {}) {
  if (want === 'captions') return running.meeting ? 'meeting-running' : running.captions ? 'captions-running' : null;
  if (want === 'meeting') return running.captions ? 'captions-running' : null;
  return null;
}

/** why captions cannot start on this computer, or null: 'unsupported' (platform), 'not-installed' (the Parakeet model, runtime or voice detector missing) */
export function captionAvailability({ supported, installed, fake = false }) {
  if (fake) return null; // tests: a fake worker needs no model
  if (!supported) return 'unsupported';
  if (!installed) return 'not-installed';
  return null;
}
