const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pomo', {
  notify: (title, body) => ipcRenderer.send('notify', title, body),
  showContextMenu: () => ipcRenderer.send('show-context-menu'),
  onReset: (cb) => ipcRenderer.on('reset', cb),
  onScreenLock: (cb) => ipcRenderer.on('screen-lock', (_e, locked) => cb(locked)),
  onCornerChange: (cb) => ipcRenderer.on('set-corner', (_e, c) => cb(c)),
  dragStart: (screenX, screenY) => ipcRenderer.send('drag-start', screenX, screenY),
  dragMove: (screenX, screenY) => ipcRenderer.send('drag-move', screenX, screenY),
  showBreakOverlay: (remainingMs, isLong) => ipcRenderer.send('show-break-overlay', remainingMs, isLong),
  closeBreakOverlay: () => ipcRenderer.send('close-break-overlay'),
  syncBreakTimer: (ms) => ipcRenderer.send('break-timer-sync', ms),
});
