// Folio tests — a stand-in for the meeting transcription worker (src/main/meeting/asr-worker.js), started as a utilityProcess
// when FOLIO_CAPTIONS_FAKE_WORKER points here. It needs no model: for every three seconds of microphone audio that
// reaches it on the port it answers with one caption segment, so a test proves the whole path (page → port → worker →
// main → page). FOLIO_FAKE_WORKER_DIR gets `init.json` (what main sent) and `beat.txt` (the time of the last heartbeat:
// when the worker is ended the file stops changing), each file named with the worker's process id.
const fs = require('node:fs');
const path = require('node:path');

const port = process.parentPort;
const dir = process.env.FOLIO_FAKE_WORKER_DIR;
// written to a temporary name and renamed: the worker can be killed in the middle of a write, and a half-written (empty)
// heartbeat read as 0 made 'the worker ran' fail at random
const write = (name, text) => { if (dir) try { const f = path.join(dir, name), t = `${f}.${process.pid}.tmp`; fs.writeFileSync(t, text); fs.renameSync(t, f); } catch {} };

port.on('message', (e) => {
  const m = e.data || {};
  if (m.type === 'init') {
    const id = `${process.pid}-${Date.now()}`; // unique per start: a process id can be reused by a later worker
    write(`init-${id}.json`, JSON.stringify({ startedAt: Date.now(), mode: m.mode, threads: m.threads, maxSegmentSec: m.maxSegmentSec, minSilence: m.minSilence, maxQueue: m.maxQueue, language: m.language, asr: m.asr, vad: m.vad, sherpaDir: m.sherpaDir }));
    let samples = 0, n = 0;
    const audio = e.ports && e.ports[0];
    if (audio) {
      audio.on('message', (a) => {
        const pcm = a.data && a.data.pcm;
        if (!(pcm instanceof ArrayBuffer) || a.data.track !== 'me') return;
        samples += pcm.byteLength / 2;
        while (samples >= 16000 * 3 * (n + 1)) { n++; port.postMessage({ type: 'segment', id: n, track: 'me', t0: (n - 1) * 3, t1: n * 3, text: `fake caption ${n} hello from the speech worker` }); }
      });
      audio.start();
    }
    const beat = () => write(`beat-${id}.txt`, String(Date.now()));
    setTimeout(beat, 5); setInterval(beat, 100); // a first beat at once, so a worker ended quickly still shows it ran
    port.postMessage({ type: 'ready', loadMs: 1, rssMB: 1 });
  } else if (m.type === 'stop') process.exit(0);
});
