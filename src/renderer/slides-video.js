// Folio — Slides → Export → Video: the sheet that asks for the resolution and shows the progress, and what the deck
// sends to the hidden video window (its slides' timing, transitions and builds, and the narration clips).
// Loaded only when a video is exported. The drawing and encoding are in video-render.js, in a window of their own.
import { parseTransition } from './slides-motion.js';
import { videoSize, videoBitrate, MAX_NARRATION_BYTES } from './slides-video-timeline.js';

const secs = (v) => { const m = String(v ?? '').trim().match(/^(\d*\.?\d+)\s*(ms|s)?$/); return m ? (m[2] === 'ms' ? +m[1] / 1000 : +m[1]) : null; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const probes = new Map();
const supported = (w, h) => {
  const key = `${w}x${h}`;
  if (!probes.has(key)) probes.set(key, (async () => { try { return typeof VideoEncoder === 'function' && (await VideoEncoder.isConfigSupported({ codec: 'avc1.640028', width: w, height: h, bitrate: videoBitrate(w, h), framerate: 30 })).supported === true; } catch { return false; } })());
  return probes.get(key);
};
/** which of the offered sizes this computer can encode as H.264 (a hardware or system encoder; not every build of the app has one): { 720: bool, 1080: bool } */
export async function mp4Support(deck) {
  const out = {};
  for (const p of [720, 1080]) { const { width, height } = videoSize(deck.width, deck.height, p); out[p] = await supported(width, height); }
  return out;
}
export const canMakeMp4 = async (deck) => Object.values(await mp4Support(deck)).some(Boolean);

/** what the video window needs to know about each shown slide: its time, its transition, its builds */
export function slideInfo(deck) {
  return deck.shown.map((s) => ({
    animations: s.animations || [],
    objects: (s.objects || []).map((o) => ({ id: o.id })),
    transition: parseTransition(s.transition ?? deck.global.transition ?? 'none'),
    advance: secs(s.advance ?? deck.global.advance),
  }));
}

/** the bytes of a data: URL, base64 or percent-encoded */
const bytesOf = (url) => {
  const i = url.indexOf(','); const head = url.slice(0, i), body = url.slice(i + 1);
  const bin = /;base64$/i.test(head) ? atob(body) : decodeURIComponent(body);
  const out = new Uint8Array(bin.length); for (let k = 0; k < bin.length; k++) out[k] = bin.charCodeAt(k); return out;
};
/** the narration clip of each slide that has one (`::: media #narration … :::`, recorded while presenting). `skipped` counts clips that could not be read; the total is capped (an Error says so) */
export async function narrationClips(deck, ctx, at) {
  const clips = []; let skipped = 0, total = 0;
  for (const [slide, s] of deck.shown.entries()) {
    const o = (s.objects || []).find((x) => x.kind === 'media' && x.id === 'narration' && x.attrs?.src);
    if (!o) continue;
    try {
      const bytes = bytesOf(await ctx.dataUrl(o.attrs.src, at));
      total += bytes.length;
      if (total > MAX_NARRATION_BYTES) throw Object.assign(new Error(`The narration is over ${MAX_NARRATION_BYTES / 2 ** 20} MB in all, too much to put in a video.`), { fatal: true });
      clips.push({ slide, bytes });
    } catch (e) { if (e.fatal) throw e; skipped++; }
  }
  return { clips, skipped };
}

/** The sheet. `run({ quality, onProgress, isCanceled })` does the export; this resolves with its result (the saved path, or null when it was canceled) and rejects with its error. */
export function videoSheet({ format, deck, tr, run, cancel, support = { 720: true, 1080: true } }) {
  const d = document.createElement('dialog');
  d.className = 'sheet sheet-small sl-video'; d.setAttribute('aria-labelledby', 'sl-video-title');
  const size = (p) => { const s = videoSize(deck.width, deck.height, p); return { w: s.width, h: s.height }; };
  const first = support[720] ? 720 : 1080;
  const opt = (p) => { const { w, h } = size(p); const off = !support[p]; return `<label><input type="radio" name="sl-video-q" value="${p}"${p === first ? ' checked' : ''}${off ? ' disabled' : ''}> ${esc(tr(`slides.video-${p}`, { w, h }))}${off ? ` <span class="sl-video-why">${esc(tr('slides.video-size-unavailable'))}</span>` : ''}</label>`; };
  d.innerHTML = `<form method="dialog" class="prompt-form">
    <div class="sheet-head"><div><h2 id="sl-video-title">${esc(tr(format === 'mp4' ? 'slides.video-title-mp4' : 'slides.video-title-webm'))}</h2><p>${esc(tr('slides.video-intro'))}</p></div></div>
    <div class="sheet-body sl-video-body">
      <fieldset class="field sl-video-opts"><legend>${esc(tr('slides.video-resolution'))}</legend>${opt(720)}${opt(1080)}</fieldset>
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
