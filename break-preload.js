const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('breakOverlay', {
  dismiss: () => ipcRenderer.send('dismiss-break-overlay'),
  onInit: (cb) => ipcRenderer.on('break-init', (_e, ms, isLong) => cb(ms, isLong)),
  onTimerSync: (cb) => ipcRenderer.on('break-timer-sync', (_e, ms) => cb(ms)),
});
