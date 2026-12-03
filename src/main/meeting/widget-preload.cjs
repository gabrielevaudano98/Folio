// Folio — preload of the floating meeting controller. Exposes only the controller's own channels; nothing else of the app.
const { contextBridge, ipcRenderer } = require('electron');

const call = async (ch, ...a) => {
  const r = await ipcRenderer.invoke(`widget:${ch}`, ...a);
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const on = (ch) => (fn) => { const l = (_e, d) => fn(d); ipcRenderer.on(`widget:${ch}`, l); return () => ipcRenderer.removeListener(`widget:${ch}`, l); };

contextBridge.exposeInMainWorld('folioWidget', {
  init: () => call('init'),
  control: (patch) => call('control', patch),
  command: (cmd) => call('command', cmd),
  resize: (height) => call('resize', height),
  assistant: () => call('assistant'),
  ack: () => call('ack'),
  ask: (q) => call('ask', q),
  askStop: () => call('ask-stop'),
  onState: on('state'),
  onTheme: on('theme'),
  onLayout: on('layout'),
  onAnswer: on('answer'),
  onAssistant: on('assistant'),
  onOpenPanel: on('open-panel'),
});
