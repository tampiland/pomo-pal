const { app, BrowserWindow, Menu, Notification, screen, ipcMain, powerMonitor } = require('electron');
const path = require('path');
const fs = require('fs');

let win;
let breakWin = null;

const prefsPath = path.join(app.getPath('userData'), 'prefs.json');

function loadPrefs() {
  try { return JSON.parse(fs.readFileSync(prefsPath, 'utf8')); }
  catch { return {}; }
}

function savePrefs(obj) {
  const prefs = { ...loadPrefs(), ...obj };
  fs.writeFileSync(prefsPath, JSON.stringify(prefs));
}

let corner = loadPrefs().corner || 'bottom-right';

const MARGIN = 20;
const W = 160;
const H = 200;

function positionWindow() {
  const { width: sW, height: sH } = screen.getPrimaryDisplay().workAreaSize;
  if (corner === 'top-left') {
    win.setPosition(MARGIN, MARGIN + 20);
  } else {
    win.setPosition(sW - W - MARGIN, sH - H - MARGIN);
  }
}

app.dock?.hide();

app.whenReady().then(() => {
  const { width: screenW, height: screenH } = screen.getPrimaryDisplay().workAreaSize;

  const initX = corner === 'top-left' ? MARGIN : screenW - W - MARGIN;
  const initY = corner === 'top-left' ? MARGIN + 20 : screenH - H - MARGIN;

  win = new BrowserWindow({
    width: W,
    height: H,
    x: initX,
    y: initY,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    skipTaskbar: true,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadFile('index.html');
  win.webContents.on('did-finish-load', () => {
    win.webContents.send('set-corner', corner);
  });

  let dragStart = null;
  ipcMain.on('drag-start', (_e, screenX, screenY) => {
    const [winX, winY] = win.getPosition();
    dragStart = { winX, winY, mouseX: screenX, mouseY: screenY };
  });
  ipcMain.on('drag-move', (_e, screenX, screenY) => {
    if (!dragStart) return;
    win.setPosition(
      dragStart.winX + screenX - dragStart.mouseX,
      dragStart.winY + screenY - dragStart.mouseY,
    );
  });

  ipcMain.on('notify', (_e, title, body) => {
    new Notification({ title, body }).show();
  });

  ipcMain.on('show-break-overlay', (_e, remainingMs, isLong) => {
    if (breakWin) return;
    const display = screen.getPrimaryDisplay();
    const { width: dW, height: dH } = display.size;

    breakWin = new BrowserWindow({
      width: dW,
      height: dH,
      x: 0,
      y: 0,
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      resizable: false,
      skipTaskbar: true,
      hasShadow: false,
      focusable: true,
      fullscreen: true,
      webPreferences: {
        preload: path.join(__dirname, 'break-preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    breakWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    breakWin.loadFile('break-overlay.html');
    breakWin.webContents.on('did-finish-load', () => {
      breakWin.webContents.send('break-init', remainingMs, isLong);
    });
    breakWin.on('closed', () => { breakWin = null; });
  });

  ipcMain.on('dismiss-break-overlay', () => {
    if (breakWin) {
      breakWin.close();
      breakWin = null;
    }
  });

  ipcMain.on('break-timer-sync', (_e, ms) => {
    if (breakWin && !breakWin.isDestroyed()) {
      breakWin.webContents.send('break-timer-sync', ms);
    }
  });

  ipcMain.on('close-break-overlay', () => {
    if (breakWin) {
      breakWin.close();
      breakWin = null;
    }
  });

  ipcMain.on('quit', () => app.quit());

  powerMonitor.on('lock-screen', () => {
    win.webContents.send('screen-lock', true);
  });
  powerMonitor.on('unlock-screen', () => {
    win.webContents.send('screen-lock', false);
  });

  ipcMain.on('show-context-menu', () => {
    const menu = Menu.buildFromTemplate([
      { label: 'Reset', click: () => win.webContents.send('reset') },
      { type: 'separator' },
      {
        label: 'Position',
        submenu: [
          {
            label: 'Top left',
            type: 'radio',
            checked: corner === 'top-left',
            click: () => { corner = 'top-left'; savePrefs({ corner }); positionWindow(); win.webContents.send('set-corner', corner); },
          },
          {
            label: 'Bottom right',
            type: 'radio',
            checked: corner === 'bottom-right',
            click: () => { corner = 'bottom-right'; savePrefs({ corner }); positionWindow(); win.webContents.send('set-corner', corner); },
          },
        ],
      },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ]);
    menu.popup({ window: win });
  });
});

app.on('window-all-closed', () => app.quit());
