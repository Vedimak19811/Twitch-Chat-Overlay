const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('overlay', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  startResize: (edge) => ipcRenderer.send('window:resize-start', edge),
  resizeTo: (dx, dy) => ipcRenderer.send('window:resize-move', dx, dy),
  endResize: () => ipcRenderer.send('window:resize-end'),
  minimize: () => ipcRenderer.send('window:minimize'),
  onClickThrough: (cb) => {
    ipcRenderer.on('overlay:click-through', (_event, value) => cb(Boolean(value)));
  },
  onSettings: (cb) => {
    ipcRenderer.on('overlay:settings', (_event, value) => cb(value || {}));
  },
  onOpenSettings: (cb) => {
    ipcRenderer.on('overlay:open-settings', () => cb());
  },
  close: () => ipcRenderer.send('window:close'),
});
