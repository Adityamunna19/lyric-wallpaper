const { contextBridge, ipcRenderer } = require('electron');
const on = ch => cb => ipcRenderer.on(ch, (_e, v) => cb(v));
contextBridge.exposeInMainWorld('bridge', {
  platform: process.platform,
  onTrack: on('np:track'),
  onTick: on('np:tick'),
  onCfg: on('cfg'),
  onStatus: on('status'),
  onState: on('state'),
  getState: () => ipcRenderer.invoke('get-state'),
  set: patch => ipcRenderer.send('set', patch),
  ctl: cmd => ipcRenderer.send('ctl', cmd)
});
