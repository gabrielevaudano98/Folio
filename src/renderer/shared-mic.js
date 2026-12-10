// Folio — one microphone stream for everything in the window that listens while presenting (narration recording and
// live captions): the first user opens it, the last one to let go closes it, so the person is asked once and the
// device is opened once.

/** `open` opens the stream (tests pass a fake); every acquire() must be matched by one release() */
export function createSharedMic(open = () => navigator.mediaDevices.getUserMedia({ audio: true })) {
  let opening = null, stream = null, users = 0;
  const close = () => { const s = stream; stream = null; opening = null; for (const t of s?.getTracks?.() || []) t.stop(); };
  return {
    async acquire() {
      users++;
      if (stream?.getAudioTracks?.().length && stream.getAudioTracks().every((t) => t.readyState === 'ended')) close(); // a device that was unplugged: open it again
      try {
        opening ||= open().then((s) => { stream = s; return s; }, (e) => { opening = null; throw e; });
        await opening;
      } catch (e) { users--; throw e; }
      let released = false;
      return { stream, release() { if (released) return; released = true; if (--users <= 0) { users = 0; close(); } } };
    },
    users: () => users,
  };
}
export const mic = createSharedMic();
