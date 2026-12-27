const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('mf', {
  onPacket: (cb) => ipcRenderer.on('mf:packet', (_e, p) => cb(p)),
  open: (file) => ipcRenderer.invoke('mf:open', file),
  seek: (ms) => ipcRenderer.send('mf:cmd', 'seek ' + (ms | 0)),
  play: () => ipcRenderer.send('mf:cmd', 'play'),
  pause: () => ipcRenderer.send('mf:cmd', 'pause'),
  setRate: (r) => ipcRenderer.send('mf:cmd', 'rate ' + r),
  close: () => ipcRenderer.send('mf:cmd', 'quit')
});
