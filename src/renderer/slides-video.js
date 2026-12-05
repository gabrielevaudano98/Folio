// Folio — Slides → Export → Video: the sheet that asks for the resolution and shows the progress, and what the deck
// sends to the hidden video window (its slides' timing, transitions and builds, and the narration clips).
// Loaded only when a video is exported. The drawing and encoding are in video-render.js, in a window of their own.
import { parseTransition } from './slides-motion.js';
import { videoSize } from './slides-video-timeline.js';

const secs = (v) => { const m = String(v ?? '').trim().match(/^(\d*\.?\d+)\s*(ms|s)?$/); return m ? (m[2] === 'ms' ? +m[1] / 1000 : +m[1]) : null; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

let mp4Probe = null;
/** whether this computer can encode H.264 for MP4 (a hardware or system encoder; not every build of the app has one) */
export function canMakeMp4() {
  mp4Probe ||= (async () => {
    try { return typeof VideoEncoder === 'function' && (await VideoEncoder.isConfigSupported({ codec: 'avc1.640028', width: 1280, height: 720, bitrate: 4e6, framerate: 30 })).supported === true; } catch { return false; }
  })();
  return mp4Probe;
}

/** what the video window needs to know about each shown slide: its time, its transition, its builds */
export function slideInfo(deck) {
  return deck.shown.map((s) => ({
    animations: s.animations || [],
    objects: (s.objects || []).map((o) => ({ id: o.id })),
    transition: parseTransition(s.transition ?? deck.global.transition ?? 'none'),
    advance: secs(s.advance ?? deck.global.advance),
  }));
}

const bytesOf = (url) => { const bin = atob(url.slice(url.indexOf(',') + 1)); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };
/** the narration clip of each slide that has one (`::: media #narration … :::`, recorded while presenting); a clip that cannot be read is left out */
export async function narrationClips(deck, ctx, at) {
  const out = [];
  for (const [slide, s] of deck.shown.entries()) {
    const o = (s.objects || []).find((x) => x.kind === 'media' && x.id === 'narration' && x.attrs?.src);
    if (!o) continue;
    try { out.push({ slide, bytes: bytesOf(await ctx.dataUrl(o.attrs.src, at)) }); } catch { /* the slide keeps its own time and has no sound */ }
  }
  return out;
}

/** The sheet. `run({ quality, onProgress, isCanceled })` does the export; this resolves with its result (the saved path, or null when it was canceled) and rejects with its error. */
export function videoSheet({ format, deck, tr, run, cancel }) {
  const d = document.createElement('dialog');
  d.className = 'sheet sheet-small sl-video'; d.setAttribute('aria-labelledby', 'sl-video-title');
  const size = (p) => { const s = videoSize(deck.width, deck.height, p); return { w: s.width, h: s.height }; };
  const opt = (p, on) => { const { w, h } = size(p); return `<label><input type="radio" name="sl-video-q" value="${p}"${on ? ' checked' : ''}> ${esc(tr(`slides.video-${p}`, { w, h }))}</label>`; };
  d.innerHTML = `<form method="dialog" class="prompt-form">
    <div class="sheet-head"><div><h2 id="sl-video-title">${esc(tr(format === 'mp4' ? 'slides.video-title-mp4' : 'slides.video-title-webm'))}</h2><p>${esc(tr('slides.video-intro'))}</p></div></div>
    <div class="sheet-body sl-video-body">
      <fieldset class="field sl-video-opts"><legend>${esc(tr('slides.video-resolution'))}</legend>${opt(720, true)}${opt(1080, false)}</fieldset>
      <p class="sl-video-note">${esc(tr('slides.video-note'))}</p>
    </div>
    <div class="sheet-foot"><button class="btn" type="button" data-cancel>${esc(tr('app.cancel'))}</button><button class="btn btn-primary" type="submit" data-go>${esc(tr('slides.video-start'))}</button></div></form>`;
  document.body.appendChild(d);
  return new Promise((resolve, reject) => {
    let working = false, canceled = false;
    const close = (v) => { d.close(); d.remove(); resolve(v); };
    const stop = () => { if (!working) return close(null); canceled = true; d.querySelector('[data-cancel]').disabled = true; cancel(); };
    d.querySelector('[data-cancel]').onclick = stop;
    d.addEventListener('cancel', (e) => { e.preventDefault(); stop(); }); // Esc asks the same
    d.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault(); working = true;
      const quality = +d.querySelector('[name="sl-video-q"]:checked').value;
      d.querySelector('.sl-video-body').innerHTML = `<p class="sl-video-status" id="sl-video-status" role="status" aria-live="polite">${esc(tr('slides.video-preparing'))}</p><progress class="feature-progress" id="sl-video-bar" max="100" aria-labelledby="sl-video-status"></progress>`;
      d.querySelector('[data-go]').remove();
      const status = d.querySelector('#sl-video-status'), bar = d.querySelector('#sl-video-bar');
      const onProgress = ({ n, total }) => { bar.max = total; bar.value = n; status.textContent = tr(n >= total ? 'slides.video-finishing' : 'slides.video-progress', { n, total }); };
      try { close(await run({ quality, onProgress, isCanceled: () => canceled })); } catch (err) { d.close(); d.remove(); reject(err); }
    });
    d.showModal(); d.querySelector('[name="sl-video-q"]:checked').focus();
  });
}
