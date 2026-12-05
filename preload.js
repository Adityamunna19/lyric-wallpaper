const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('bridge', {
  onTrack: cb => ipcRenderer.on('np:track', (_e, v) => cb(v)),
  onTick: cb => ipcRenderer.on('np:tick', (_e, v) => cb(v))
});
