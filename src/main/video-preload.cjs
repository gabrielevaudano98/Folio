// Folio — preload of the hidden window that draws and encodes a deck as video. Exposes only this page's own channels;
// nothing else of the app. The window loads one local page (video-render.html) and accepts nothing from anywhere else.
const { contextBridge, ipcRenderer } = require('electron');

const call = async (ch, ...a) => {
  const r = await ipcRenderer.invoke(`video:${ch}`, ...a);
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

contextBridge.exposeInMainWorld('folioVideo', {
  job: () => call('job'),               // the deck and the options, once
  capture: () => call('capture'),       // a snapshot of this window: { width, height, data } (BGRA)
  progress: (n, total) => ipcRenderer.send('video:progress', n, total),
  write: (position, data) => call('write', position, data), // a piece of the file, at its place
  done: () => call('done'),             // the file is complete
  fail: (message) => call('fail', message),
});
