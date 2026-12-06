// Folio — the timeline of a slide deck exported as video. Pure (no DOM, no Electron), so it is unit tested.
//
// A deck has no clock of its own: the live show waits for clicks. A video needs one, so every slide gets a fixed
// timetable. Slide i starts when the previous one ends. Its transition plays first (the same length as in the live
// show, none for the first slide). Then its build steps play one after the other, a short beat apart, as if someone
// clicked as soon as the last one finished. The slide stays on screen for `advance:` seconds counted from the moment it
// appears (as in the live show; 3 s when it has none), or for as long as its narration clip plays, or until its builds
// are done, whichever is longest. Each slide lasts a whole number of frames, so every frame time is exact.
//
// Input, one entry per shown slide:
//   { transition: { name, duration } | null, advance: seconds | null, narration: seconds | null,
//     steps: [ [ { start, duration, loop } ] ] }   // buildSteps() of slides-motion.js: start is seconds after the step began
// Frame n shows time n / fps. frameState() says what is on screen then and whether the frame can reuse the last picture.

export const FPS = 30;
export const DEFAULT_ADVANCE = 3;   // seconds a slide stays when it has no advance:
export const STEP_LEAD = 0.3;       // seconds between a slide appearing and its first build
export const STEP_GAP = 0.4;        // seconds between one build step ending and the next starting
export const BUILD_TAIL = 0.8;      // seconds a slide stays after its last build ends
export const NARRATION_TAIL = 0.3;  // seconds of silence after a narration clip
export const MAX_SECONDS = 30 * 60; // a longer deck is refused: the file would be too big to be useful
export const MAX_SLIDES = 500;
export const MAX_NARRATION_BYTES = 512 * 1024 * 1024; // all narration clips together
export const MAX_CLIP_BYTES = 64 * 1024 * 1024;       // one narration clip (the main process refuses bigger ones too)
const MAX_SIDE = 4096, MAX_PIXELS = 1920 * 1080;
const BITS_PER_PIXEL = 0.12;        // slides are flat colour and sharp text: a modest rate keeps the edges clean

/** output size: the short side is 720 or 1080 pixels, the long side follows the deck's shape; both even, as H.264 needs */
export function videoSize(deckW, deckH, p = 720) {
  let k = (p === 1080 ? 1080 : 720) / Math.min(deckW, deckH);
  // a very long, thin deck is scaled down: no side over 4096 pixels and no more pixels than a 1920 × 1080 picture
  k = Math.min(k, MAX_SIDE / Math.max(deckW, deckH), Math.sqrt(MAX_PIXELS / (deckW * deckH)));
  const even = (v) => Math.max(2, 2 * Math.floor(v / 2 + 0.5));
  return { width: even(deckW * k), height: even(deckH * k) };
}
/** the bytes of a data: URL: base64, or percent-encoded where each %XX is one byte (never decoded as text) and any other
 *  character is its UTF-8 bytes */
export function dataUrlBytes(url) {
  const i = url.indexOf(','); const head = url.slice(0, i), body = url.slice(i + 1);
  // base64 may itself be percent-encoded (%2F, %2B, %3D)
  if (/;base64$/i.test(head)) { const bin = atob(decodeURIComponent(body).replace(/\s+/g, '')); const out = new Uint8Array(bin.length); for (let k = 0; k < bin.length; k++) out[k] = bin.charCodeAt(k); return out; }
  const out = [], utf8 = new TextEncoder();
  for (let k = 0; k < body.length;) {
    if (body[k] === '%' && /^[0-9a-f]{2}$/i.test(body.slice(k + 1, k + 3))) { out.push(parseInt(body.slice(k + 1, k + 3), 16)); k += 3; continue; }
    const cp = body.codePointAt(k), ch = String.fromCodePoint(cp);
    for (const b of utf8.encode(ch)) out.push(b);
    k += ch.length;
  }
  return Uint8Array.from(out);
}
export const videoBitrate = (w, h, fps = FPS) => Math.round(w * h * fps * BITS_PER_PIXEL);

const ceilFrames = (sec, fps) => Math.ceil(sec * fps - 1e-6);
const num = (v) => (v != null && v !== '' && Number.isFinite(+v) && +v >= 0 ? +v : null);

export function buildTimeline(slides, { fps = FPS, defaultAdvance = DEFAULT_ADVANCE } = {}) {
  const out = []; let at = 0; const audio = [];
  slides.forEach((s, i) => {
    const tName = s.transition?.name && s.transition.name !== 'none' ? s.transition.name : null;
    const tIn = i > 0 && tName ? Math.max(0, num(s.transition.duration) ?? 0.5) : 0;
    const start = at / fps;
    const steps = []; let cursor = tIn + (s.steps?.length ? STEP_LEAD : 0);
    for (const tracks of s.steps || []) {
      const span = tracks.reduce((m, t) => Math.max(m, t.start + t.duration), 0);
      steps.push({ start: start + cursor, span, tracks: tracks.map((t) => ({ start: t.start, duration: t.duration, loop: !!t.loop })) });
      cursor += span + STEP_GAP;
    }
    const builds = steps.length ? steps[steps.length - 1].start - start + steps[steps.length - 1].span + BUILD_TAIL : 0;
    const narr = num(s.narration);
    const want = Math.max(num(s.advance) ?? defaultAdvance, narr != null ? narr + NARRATION_TAIL : 0, builds, tIn);
    const frames = Math.max(1, ceilFrames(want, fps));
    out.push({ index: i, start, end: (at + frames) / fps, startFrame: at, frames, enter: start + tIn, transition: tName && i > 0 ? { name: tName, duration: tIn } : null, steps });
    if (narr != null && narr > 0) audio.push({ slide: i, start, duration: narr });
    at += frames;
  });
  return { fps, total: at / fps, frames: at, slides: out, audio };
}

/** what frame n shows. `key` is the same for frames that look alike (nothing moves), so the picture can be reused; null when something moves */
export function frameState(tl, n) {
  const t = n / tl.fps;
  let lo = 0, hi = tl.slides.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (tl.slides[mid].startFrame <= n) lo = mid; else hi = mid - 1; }
  const s = tl.slides[lo];
  const inTransition = !!s.transition && s.transition.duration > 0 && t < s.enter - 1e-9;
  let started = 0, moving = inTransition;
  s.steps.forEach((st, k) => {
    if (t >= st.start - 1e-9) started = k + 1; else return;
    for (const tr of st.tracks) if (tr.loop || t < st.start + tr.start + tr.duration - 1e-9) moving = true;
  });
  return {
    n, t, slide: s.index, started,
    transition: inTransition ? { from: s.index - 1, to: s.index, elapsed: t - s.start, duration: s.transition.duration } : null,
    key: moving ? null : `${s.index}:${started}`,
  };
}
