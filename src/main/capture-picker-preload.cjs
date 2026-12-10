// Folio — preload of the capture picker window. Exposes only what the picker needs; nothing else of the app.
const { contextBridge, ipcRenderer } = require('electron');

const call = async (ch, ...a) => {
  const r = await ipcRenderer.invoke(`cappick:${ch}`, ...a);
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

contextBridge.exposeInMainWorld('folioPicker', {
  init: () => call('init'),
  list: (hideOwn) => call('list', !!hideOwn),
  choose: (id, mic) => call('choose', { id: String(id), mic: !!mic }),
  cancel: () => call('cancel'),
  onTheme: (fn) => { const l = (_e, d) => fn(d); ipcRenderer.on('cappick:theme', l); return () => ipcRenderer.removeListener('cappick:theme', l); },
});
