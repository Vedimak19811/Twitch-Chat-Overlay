const { app, BrowserWindow, Tray, Menu, nativeImage, globalShortcut, ipcMain, screen } = require('electron');
const path = require('path');
const fs = require('fs');

// Fonts that Windows has and that show Cyrillic well.
const FONT_FAMILIES = [
  // Без засечек
  'Segoe UI',
  'Segoe UI Semibold',
  'Bahnschrift',
  'Calibri',
  'Candara',
  'Corbel',
  'Franklin Gothic Medium',
  'Microsoft Sans Serif',
  'Tahoma',
  'Trebuchet MS',
  'Verdana',
  'Arial',
  // С засечками
  'Cambria',
  'Constantia',
  'Georgia',
  'Palatino Linotype',
  'Sylfaen',
  'Times New Roman',
  // Моноширинные
  'Consolas',
  'Courier New',
  'Lucida Console',
  'Lucida Sans Unicode',
  // Рукописные и необычные
  'Comic Sans MS',
  'Segoe Print',
  'Segoe Script',
];

const DEFAULT_BAD_WORDS = 'хуй, хуя, пизда, бля, блять, ебать, ебал, сука, нахуй';

const DEFAULTS = {
  channel: '',
  bgOpacity: 0.55,
  fontSize: 14,
  fontFamily: 'Segoe UI',
  badWords: DEFAULT_BAD_WORDS,
  rewardNames: '',
  showTime: false,
  hideBots: false,
  boldText: false,
  alwaysOnTop: true,
  clickThrough: true,
  bounds: null, // { x, y, width, height }
};

// Global hotkey: mouse clicks go through the window, so the hotkey is the
// only way to get control back.
const CLICK_THROUGH_HOTKEY = 'CommandOrControl+Shift+L';
const CLICK_THROUGH_HOTKEY_LABEL = 'Ctrl+Shift+L';
let hotkeyRegistered = false;

let win = null;
let tray = null;
let saveTimer = null;

function settingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function loadSettings() {
  try {
    const raw = JSON.parse(fs.readFileSync(settingsPath(), 'utf8'));
    return { ...DEFAULTS, ...raw, bounds: { ...DEFAULTS.bounds, ...(raw.bounds || {}) } };
  } catch {
    return { ...DEFAULTS, bounds: { ...DEFAULTS.bounds } };
  }
}

let settings = null;

function saveSettings() {
  try {
    fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
    fs.writeFileSync(settingsPath(), JSON.stringify(settings, null, 2), 'utf8');
  } catch (err) {
    console.error('Cannot save settings:', err);
  }
}

function scheduleSaveBounds() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (win && !win.isDestroyed()) settings.bounds = win.getBounds();
    saveSettings();
  }, 400);
}

function defaultBounds() {
  const area = screen.getPrimaryDisplay().workArea;
  const width = 380;
  const height = 620;
  return {
    width,
    height,
    x: Math.round(area.x + area.width - width - 40),
    y: Math.round(area.y + 60),
  };
}

function clampToScreen(bounds) {
  const displays = screen.getAllDisplays();
  const visible = displays.some((d) => {
    const a = d.workArea;
    return (
      bounds.x < a.x + a.width &&
      bounds.x + bounds.width > a.x &&
      bounds.y < a.y + a.height &&
      bounds.y + bounds.height > a.y
    );
  });
  return visible ? bounds : defaultBounds();
}

function applyAlwaysOnTop() {
  if (!win || win.isDestroyed()) return;
  if (settings.alwaysOnTop) {
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  } else {
    win.setAlwaysOnTop(false);
  }
}

function applyClickThrough() {
  if (!win || win.isDestroyed()) return;
  win.setIgnoreMouseEvents(Boolean(settings.clickThrough), { forward: true });
}

function setClickThrough(value) {
  settings.clickThrough = Boolean(value);
  applyClickThrough();
  saveSettings();
  if (win && !win.isDestroyed()) {
    win.webContents.send('overlay:click-through', settings.clickThrough);
  }
  refreshTrayMenu();
}

function registerClickThroughHotkey() {
  try {
    hotkeyRegistered = globalShortcut.register(CLICK_THROUGH_HOTKEY, () => {
      setClickThrough(!settings.clickThrough);
    });
  } catch {
    hotkeyRegistered = false;
  }
  if (!hotkeyRegistered) {
    // Without the hotkey the window could become unusable, so keep clicks on.
    console.warn('Cannot register hotkey ' + CLICK_THROUGH_HOTKEY);
    settings.clickThrough = false;
    saveSettings();
  }
}

function createWindow() {
  const b = settings.bounds && settings.bounds.width ? clampToScreen(settings.bounds) : defaultBounds();

  win = new BrowserWindow({
    width: b.width,
    height: b.height,
    x: b.x,
    y: b.y,
    minWidth: 240,
    minHeight: 180,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: true,
    maximizable: false,
    fullscreenable: false,
    backgroundColor: '#00000000',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      // The chat needs no spell checker: its dictionaries take memory.
      spellcheck: false,
      backgroundThrottling: true,
    },
  });

  win.setMenuBarVisibility(false);
  applyAlwaysOnTop();
  applyClickThrough();
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  win.once('ready-to-show', () => {
    applyClickThrough();
    win.show();
  });
  win.on('moved', scheduleSaveBounds);
  win.on('resized', scheduleSaveBounds);
  win.on('close', () => {
    if (win && !win.isDestroyed()) settings.bounds = win.getBounds();
    saveSettings();
  });
  win.on('closed', () => {
    win = null;
  });
}

function broadcastSettings() {
  if (win && !win.isDestroyed()) win.webContents.send('overlay:settings', snapshot());
}

function toggleWindow() {
  if (!win || win.isDestroyed()) return;
  if (win.isVisible()) {
    win.hide();
  } else {
    // Show without taking focus from the game.
    win.showInactive();
    applyAlwaysOnTop();
    applyClickThrough();
  }
}

// Tray icon: the window can be out of reach when clicks go through and the
// header is hidden, so all main switches stay available here.
function createTray() {
  const iconPath = path.join(__dirname, 'build', 'icon.png');
  const image = nativeImage.createFromPath(iconPath);
  tray = new Tray(image.isEmpty() ? nativeImage.createEmpty() : image.resize({ width: 16, height: 16 }));
  tray.setToolTip('Twitch Chat Overlay');
  refreshTrayMenu();
  tray.on('click', toggleWindow);
}

// The menu shows the current checkbox states, so rebuild it after a change.
function refreshTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Показать / скрыть чат', click: toggleWindow },
      {
        label: 'Клики сквозь окно (Ctrl+Shift+L)',
        type: 'checkbox',
        checked: Boolean(settings.clickThrough),
        click: (item) => setClickThrough(item.checked),
      },
      {
        label: 'Поверх всех окон',
        type: 'checkbox',
        checked: Boolean(settings.alwaysOnTop),
        click: (item) => {
          settings.alwaysOnTop = item.checked;
          applyAlwaysOnTop();
          saveSettings();
          broadcastSettings();
          refreshTrayMenu();
        },
      },
      { type: 'separator' },
      {
        label: 'Настройки',
        click: () => {
          if (!win || win.isDestroyed()) return;
          // Settings need the mouse, so leave click-through mode first.
          setClickThrough(false);
          win.showInactive();
          applyAlwaysOnTop();
          win.webContents.send('overlay:open-settings');
        },
      },
      { label: 'Выход', click: () => app.quit() },
    ])
  );
}

app.whenReady().then(() => {
  settings = loadSettings();
  if (!FONT_FAMILIES.includes(settings.fontFamily)) settings.fontFamily = DEFAULTS.fontFamily;
  registerClickThroughHotkey();
  createWindow();
  createTray();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

// A chat window does not need media services or background network helpers.
app.commandLine.appendSwitch('disable-features', 'MediaSessionService,GlobalMediaControls,HardwareMediaKeyHandling');

function snapshot() {
  return {
    channel: settings.channel,
    bgOpacity: settings.bgOpacity,
    fontSize: settings.fontSize,
    fontFamily: settings.fontFamily,
    badWords: settings.badWords,
    rewardNames: settings.rewardNames,
    showTime: settings.showTime,
    hideBots: settings.hideBots,
    boldText: settings.boldText,
    alwaysOnTop: settings.alwaysOnTop,
    clickThrough: settings.clickThrough,
  };
}

ipcMain.handle('settings:get', () => ({ ...snapshot(), hotkey: CLICK_THROUGH_HOTKEY_LABEL }));

ipcMain.handle('settings:set', (_event, patch) => {
  if (!patch || typeof patch !== 'object') return;
  if (typeof patch.channel === 'string') {
    settings.channel = patch.channel.trim().replace(/^#/, '').toLowerCase().slice(0, 30);
  }
  if (typeof patch.bgOpacity === 'number') {
    settings.bgOpacity = Math.min(1, Math.max(0, patch.bgOpacity));
  }
  if (typeof patch.fontSize === 'number') {
    settings.fontSize = Math.min(36, Math.max(10, Math.round(patch.fontSize)));
  }
  if (typeof patch.fontFamily === 'string' && FONT_FAMILIES.includes(patch.fontFamily)) {
    settings.fontFamily = patch.fontFamily;
  }
  if (typeof patch.badWords === 'string') {
    settings.badWords = patch.badWords.slice(0, 500);
  }
  if (typeof patch.rewardNames === 'string') {
    settings.rewardNames = patch.rewardNames.slice(0, 2000);
  }
  if (typeof patch.showTime === 'boolean') {
    settings.showTime = patch.showTime;
  }
  if (typeof patch.hideBots === 'boolean') {
    settings.hideBots = patch.hideBots;
  }
  if (typeof patch.boldText === 'boolean') {
    settings.boldText = patch.boldText;
  }
  if (typeof patch.alwaysOnTop === 'boolean') {
    settings.alwaysOnTop = patch.alwaysOnTop;
    applyAlwaysOnTop();
  }
  if (typeof patch.clickThrough === 'boolean') {
    setClickThrough(patch.clickThrough);
    return snapshot();
  }
  saveSettings();
  return snapshot();
});

// Manual resize: frameless transparent windows on Windows can lose their
// native resize border, so the renderer drags invisible edge handles.
let resizeSession = null;
const MIN_WIDTH = 240;
const MIN_HEIGHT = 180;

ipcMain.on('window:resize-start', (_event, edge) => {
  if (!win || win.isDestroyed()) return;
  resizeSession = { edge: String(edge || ''), bounds: win.getBounds() };
});

ipcMain.on('window:resize-move', (_event, dx, dy) => {
  if (!win || win.isDestroyed() || !resizeSession) return;
  const b = resizeSession.bounds;
  const edge = resizeSession.edge;
  const ddx = Math.round(Number(dx) || 0);
  const ddy = Math.round(Number(dy) || 0);
  let { x, y, width, height } = b;

  if (edge.includes('e')) width = Math.max(MIN_WIDTH, b.width + ddx);
  if (edge.includes('s')) height = Math.max(MIN_HEIGHT, b.height + ddy);
  if (edge.includes('w')) {
    width = Math.max(MIN_WIDTH, b.width - ddx);
    x = b.x + (b.width - width);
  }
  if (edge.includes('n')) {
    height = Math.max(MIN_HEIGHT, b.height - ddy);
    y = b.y + (b.height - height);
  }

  win.setBounds({ x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) });
});

ipcMain.on('window:resize-end', () => {
  resizeSession = null;
  scheduleSaveBounds();
});

ipcMain.on('window:minimize', () => {
  if (win && !win.isDestroyed()) win.minimize();
});

ipcMain.on('window:close', () => {
  if (win && !win.isDestroyed()) win.close();
});
