// Folio — live captions while presenting: the line buffer behind the caption bar. Pure (no DOM, no clock of its own),
// so the wrapping and the fade-out are tested without a window.

/** a caption line stays this long after its words arrived (a few seconds of silence, then the bar fades out) */
export const HIDE_AFTER_MS = 5000;
/** characters per caption line; the bar's font size is chosen so this many fit the window (slides-captions.js) */
export const LINE_CHARS = 64;

/** `text` cut at spaces into lines of at most `max` characters; a word longer than that stands alone */
export function wrapCaption(text, max = LINE_CHARS) {
  const out = []; let line = '';
  for (const word of String(text ?? '').split(/\s+/).filter(Boolean)) {
    if (line && line.length + 1 + word.length > max) { out.push(line); line = word; } else line = line ? `${line} ${word}` : word;
  }
  if (line) out.push(line);
  return out;
}

/**
 * The last `maxLines` caption lines, each with the time it arrived. `now` is always passed in: `push(text, now)`,
 * `lines(now)` (only those still on screen) and `nextExpiry(now)` (milliseconds until the next line leaves, or null).
 */
export function createCaptionBuffer({ maxLines = 2, maxChars = LINE_CHARS, hideAfterMs = HIDE_AFTER_MS } = {}) {
  let kept = []; // { text, at }
  return {
    push(text, now) {
      for (const line of wrapCaption(text, maxChars)) kept.push({ text: line, at: now });
      if (kept.length > maxLines) kept = kept.slice(-maxLines);
    },
    lines(now) { return kept.filter((l) => now - l.at < hideAfterMs).map((l) => l.text); },
    nextExpiry(now) {
      const live = kept.filter((l) => now - l.at < hideAfterMs);
      return live.length ? Math.max(0, Math.min(...live.map((l) => l.at + hideAfterMs)) - now) : null;
    },
    clear() { kept = []; },
  };
}
