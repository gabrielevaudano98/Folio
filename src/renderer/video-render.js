// Folio — the page behind Slides → Export → Video (MP4, WebM). It runs in its own hidden window (a separate process), so
// the app window and the main process stay free while a deck is drawn frame by frame and encoded.
//
// Nothing here is real time. The deck is laid out once; every slide's builds and transitions are Web Animations that
// stay paused, and for frame n the page sets their clocks to n / 30 s, waits for the picture to be painted, asks the main
// process for a snapshot of this window (the only thing that can read pixels back in Electron) and hands it to the video
// encoder (WebCodecs, through mediabunny, which also writes the MP4 or WebM file). Narration clips are decoded, laid at
// their slide's start, mixed and encoded as one audio track. When nothing moves, the last snapshot is reused.
// The timetable is slides-video-timeline.js. The bridge (`folioVideo`) is video-preload.cjs.
import { Output, Mp4OutputFormat, WebMOutputFormat, VideoSampleSource, AudioBufferSource, VideoSample, StreamTarget, canEncodeVideo, canEncodeAudio } from 'mediabunny';
import { buildSteps, keyframes, transitionFrames, withFragments } from './slides-motion.js';
import { fragmentsIn, targetsOf } from './slides-targets.js';
import { buildTimeline, frameState, MAX_SECONDS } from './slides-video-timeline.js';

const EASE = 'cubic-bezier(.2,.7,.2,1)'; // as the live show (slides-present.js)
const SAMPLE_RATE = 48000, MIX_CHUNK = 20; // narration is mixed 20 s at a time, so a long deck never holds one huge buffer
const bridge = window.folioVideo;
const nextPaint = () => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));

async function run(job) {
  const stage = document.getElementById('stage');
  const W = job.width, H = job.height, outH = job.outHeight, outW = job.outWidth;
  stage.style.cssText = `position:absolute;left:0;top:0;width:${W}px;height:${H}px;transform-origin:0 0;transform:scale(${outW / W},${outH / H})`;
  // the deck arrives as the same page the PNG export draws: its styles go into this page, its slides onto the stage
  const doc = new DOMParser().parseFromString(job.html, 'text/html'); // a parsed copy runs nothing
  const css = document.createElement('style'); css.textContent = [...doc.querySelectorAll('style')].map((s) => s.textContent).join('\n'); document.head.appendChild(css);
  stage.innerHTML = doc.body.innerHTML;
  for (const m of stage.querySelectorAll('.sl-media-el')) (m.closest('.sl-obj') || m).remove(); // audio and video players have nothing to show here (an empty black box); only narration is heard, mixed below
  const sections = [...stage.querySelectorAll(':scope > section.slide')];
  if (sections.length !== job.slides.length) throw new Error('The slides could not be laid out for the video.');
  // each slide gets a layer of its own, so a transition can move the slide itself (the layer only stacks and hides)
  const layers = sections.map((sec) => {
    const layer = document.createElement('div');
    layer.style.cssText = `position:absolute;left:0;top:0;width:${W}px;height:${H}px;overflow:hidden;visibility:hidden`;
    sec.replaceWith(layer); layer.appendChild(sec); return layer;
  });
  if (document.fonts?.ready) await document.fonts.ready;
  await Promise.all([...stage.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));

  // narration: decoded here, so the length of each clip can set how long its slide stays
  const decoder = new OfflineAudioContext(1, 1, SAMPLE_RATE);
  const clips = []; // { slide, buffer }
  let spoken = 0;
  for (const c of job.narration || []) {
    let buffer = null;
    try { buffer = await decoder.decodeAudioData(c.bytes.slice(0).buffer); } catch { /* a clip that does not decode is skipped: the slide keeps its own time */ }
    if (!buffer) continue;
    spoken += buffer.duration;
    if (spoken > MAX_SECONDS) throw new Error(`The narration alone is over ${MAX_SECONDS / 60} minutes, longer than a video Folio makes.`); // stop before decoding the rest
    clips.push({ slide: c.slide, buffer });
  }

  // builds: every animated element gets its Web Animations, paused; the timetable needs only their times
  const motion = job.slides.map((slide, j) => {
    const sec = sections[j];
    const anims = withFragments(slide.animations, fragmentsIn(sec, slide).length);
    const steps = buildSteps(anims, (a) => targetsOf(sec, slide, a).length);
    const players = steps.map((step) => {
      const list = [];
      for (const { anim, start } of step) {
        const els = targetsOf(sec, slide, anim); const picked = anim.part != null ? [els[anim.part]].filter(Boolean) : els;
        for (const el of picked) {
          const box = { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight, W, H };
          // every step's animations exist from the start (the live show makes them at the click), so they must not show before their time:
          // an entrance is held at its first picture until it starts and stays at its last (that is how the element looks anyway); an emphasis applies only while it runs
          const a = el.animate(keyframes(anim, box), {
            duration: anim.duration * 1000,
            delay: start * 1000,
            iterations: anim.repeat,
            easing: anim.kind === 'emphasis' ? 'ease-in-out' : EASE,
            fill: anim.kind === 'entrance' ? 'both' : anim.kind === 'path' || anim.kind === 'exit' ? 'forwards' : 'none',
          });
          a.pause(); list.push(a);
        }
      }
      return list;
    });
    const spans = steps.map((step) => step.map(({ anim, start }) => ({ start, duration: anim.duration * (anim.repeat === Infinity ? 1 : anim.repeat), loop: anim.repeat === Infinity })));
    return { players, spans };
  });
  // transitions: the slide leaving and the one arriving, also paused
  const moves = job.slides.map((slide, j) => {
    if (j === 0 || !slide.transition || slide.transition.name === 'none') return null;
    const [outF, inF] = transitionFrames(slide.transition.name, W, H); const ms = slide.transition.duration * 1000;
    const out = sections[j - 1].animate(outF, { duration: ms, easing: EASE, fill: 'forwards' });
    const inn = sections[j].animate(inF, { duration: ms, easing: EASE, fill: 'backwards' });
    // the leaving slide's animation is idle (before its start) until its own transition, or it would sit above this slide's own arrival
    out.pause(); inn.pause(); out.currentTime = -1; inn.currentTime = ms; return { out, inn, ms };
  });

  const tl = buildTimeline(job.slides.map((s, j) => ({ transition: s.transition, advance: s.advance, narration: clips.find((c) => c.slide === j)?.buffer.duration ?? null, steps: motion[j].spans })), { fps: job.fps });
  if (tl.total > MAX_SECONDS) throw new Error(`This deck would make a video of ${Math.round(tl.total / 60)} minutes; the longest Folio makes is ${MAX_SECONDS / 60}.`);

  // the file: video track, and one audio track when any slide has narration
  const mp4 = job.format === 'mp4';
  const probe = { width: outW, height: outH, frameRate: job.fps, bitrate: job.bitrate }; // the very config the encoder gets below: a size-only probe can pass where this bitrate does not
  let vcodec;
  if (mp4) { if (await canEncodeVideo('avc', probe)) vcodec = 'avc'; else throw new Error('This computer cannot make MP4 video. Choose WebM.'); }
  else vcodec = (await canEncodeVideo('vp9', probe)) ? 'vp9' : (await canEncodeVideo('vp8', probe)) ? 'vp8' : null;
  if (!vcodec) throw new Error('This computer cannot make video files.');
  const channels = clips.some((c) => c.buffer.numberOfChannels > 1) ? 2 : 1;
  let acodec = null;
  if (clips.length) {
    const opts = { numberOfChannels: channels, sampleRate: SAMPLE_RATE, bitrate: 96000 };
    acodec = mp4 && (await canEncodeAudio('aac', opts)) ? 'aac' : (await canEncodeAudio('opus', opts)) ? 'opus' : null; // Opus is the one every Folio build can write; AAC only where the system offers it
    if (!acodec) throw new Error('This computer cannot encode the narration.');
  }
  // the file goes to the main process piece by piece (positioned writes into a temporary file), never whole into memory;
  // an MP4 keeps its index at the end (fastStart false), which needs only those writes
  const target = new StreamTarget(new WritableStream({ write: (chunk) => bridge.write(chunk.position, chunk.data) }), { chunked: true, chunkSize: 8 * 1024 * 1024 });
  const output = new Output({ format: mp4 ? new Mp4OutputFormat({ fastStart: false }) : new WebMOutputFormat(), target });
  const video = new VideoSampleSource({ codec: vcodec, bitrate: job.bitrate, keyFrameInterval: 2 });
  output.addVideoTrack(video, { frameRate: job.fps });
  const audio = acodec ? new AudioBufferSource({ codec: acodec, bitrate: 96000 }) : null;
  if (audio) output.addAudioTrack(audio);
  await output.start();

  // what is on screen at time t: slides stacked, builds and the transition set to their clock
  const show = (st) => {
    const shown = new Set([st.slide]); if (st.transition) shown.add(st.transition.from);
    // the arriving slide is on top, except for uncover, where the leaving slide slides away over it
    const outOnTop = !!st.transition && /^uncover/.test(tl.slides[st.slide].transition?.name || '');
    layers.forEach((l, j) => { const on = shown.has(j); l.style.visibility = on ? 'visible' : 'hidden'; l.style.zIndex = on ? String((j === st.slide) !== outOnTop ? 2 : 1) : ''; });
    for (const j of shown) tl.slides[j].steps.forEach((step, k) => { for (const p of motion[j].players[k]) p.currentTime = (st.t - step.start) * 1000; });
    const m = moves[st.slide];
    if (m) { const e = st.transition ? Math.min(st.transition.elapsed * 1000, m.ms) : m.ms; m.inn.currentTime = e; m.out.currentTime = st.transition ? e : -1; }
  };

  // Electron 45.6.1 and later: the first snapshots of an offscreen window can come back black before its surface is live.
  // A white cover is shown and snapshots are taken until one shows it (at most about 3 s); only then do the real frames start.
  const cover = document.createElement('div'); cover.style.cssText = 'position:fixed;inset:0;background:#fff;z-index:2147483647'; document.body.appendChild(cover);
  for (let tries = 0; ; tries++) {
    await nextPaint();
    const shot = await bridge.capture(); const d = shot.data;
    const white = [[0, 0], [outW - 1, 0], [outW >> 1, outH >> 1], [0, outH - 1], [outW - 1, outH - 1]].every(([x, y]) => { const i = 4 * (y * outW + x); return d[i] > 240 && d[i + 1] > 240 && d[i + 2] > 240; }); // the four corners and the middle
    if (white) break;
    if (tries >= 30) throw new Error('The video window did not draw. Nothing was saved.');
    await new Promise((res) => setTimeout(res, 100));
  }
  cover.remove();

  let last = null; // { key, img }
  for (let n = 0; n < tl.frames; n++) {
    const st = frameState(tl, n);
    if (!(st.key != null && last && last.key === st.key)) {
      show(st); await nextPaint();
      const shot = await bridge.capture();
      if (shot.width !== outW || shot.height !== outH || shot.data.length !== outW * outH * 4) throw new Error('The picture of the slide has an unexpected size.');
      last = { key: st.key, data: shot.data };
    }
    const sample = new VideoSample(last.data, { format: 'BGRA', codedWidth: outW, codedHeight: outH, timestamp: n / tl.fps, duration: 1 / tl.fps });
    try { await video.add(sample); } finally { sample.close(); }
    if (n % 5 === 0 || n === tl.frames - 1) bridge.progress(n + 1, tl.frames);
  }
  video.close();

  if (audio) {
    const total = Math.ceil(tl.total * SAMPLE_RATE);
    for (let from = 0; from < total; from += MIX_CHUNK * SAMPLE_RATE) {
      const len = Math.min(MIX_CHUNK * SAMPLE_RATE, total - from);
      const ctx = new OfflineAudioContext(channels, len, SAMPLE_RATE);
      for (const clip of tl.audio) {
        const buffer = clips.find((c) => c.slide === clip.slide).buffer;
        const at = clip.start * SAMPLE_RATE - from; // where the clip starts inside this chunk (negative: it began earlier)
        if (at >= len || at + buffer.length <= 0) continue;
        const src = ctx.createBufferSource(); src.buffer = buffer; src.connect(ctx.destination);
        if (at >= 0) src.start(at / SAMPLE_RATE); else src.start(0, -at / SAMPLE_RATE);
      }
      await audio.add(await ctx.startRendering());
      bridge.progress(tl.frames, tl.frames); // still alive: the main process waits for a sign of life
    }
    audio.close();
  }
  await output.finalize();
}

(async () => {
  try {
    const job = await bridge.job();
    await run(job);
    await bridge.done();
  } catch (e) { await bridge.fail(String(e?.message || e)); }
})();
