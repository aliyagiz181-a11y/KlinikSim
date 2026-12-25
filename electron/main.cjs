// electron/main.cjs
const { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, Notification, shell, Tray } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const APP_ID = 'com.kliniksim.app';
const POLL_INTERVAL_MS = 30_000;
const STALE_THRESHOLD_MS = 15 * 60 * 1000;
const isDev = process.argv.includes('--dev');

app.setAppUserModelId(APP_ID);

let mainWindow = null;
let tray = null;
let isQuitting = false;
let pollTimer = null;
let scheduledTimestamps = [];

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

/**
 * Hem geliştirme hem paketli (asar) ortamda atom ikonunu yükleyen yardımcı fonksiyon.
 */
function createAppIcon() {
  const possiblePaths = [
    path.join(__dirname, '..', 'build', 'icon.ico'),
    path.join(__dirname, '..', 'public', 'icon-512.png'),
    path.join(__dirname, '..', 'dist', 'icon-512.png'),
    path.join(process.resourcesPath || '', 'build', 'icon.ico'),
    path.join(process.resourcesPath || '', 'app', 'build', 'icon.ico'),
    path.join(process.resourcesPath || '', 'app', 'public', 'icon-512.png'),
  ];

  for (const p of possiblePaths) {
    if (p && fs.existsSync(p)) {
      const img = nativeImage.createFromPath(p);
      if (!img.isEmpty()) {
        return img;
      }
    }
  }

  return nativeImage.createEmpty();
}

function showAndFocusWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
  }
  if (!mainWindow) return;

  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
}

function sendToRenderer(channel, payload) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const { webContents } = mainWindow;
  if (webContents.isDestroyed()) return;
  webContents.send(channel, payload);
}

function createMainWindow() {
  const icon = createAppIcon();

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 900,
    minHeight: 640,
    backgroundColor: '#020617',
    title: 'Klinik Vaka Simülatörü',
    icon,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (isDev) {
    void mainWindow.loadURL('http://localhost:5173');
  } else {
    void mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      const isLocal = url.includes('localhost') || url.includes('127.0.0.1');
      if (!isLocal) {
        event.preventDefault();
        shell.openExternal(url);
      }
    }
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function createTray() {
  if (tray) return;

  const appIcon = createAppIcon();
  const trayIcon = appIcon.resize({ width: 32, height: 32 });
  tray = new Tray(trayIcon);
  tray.setToolTip('Klinik Vaka Simülatörü');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Uygulamayı Aç',
      click: () => {
        showAndFocusWindow();
      },
    },
    {
      label: 'Yeni Vaka Başlat',
      click: () => {
        showAndFocusWindow();
        sendToRenderer('notification-click', {
          timestamp: Date.now(),
          title: 'Yeni Hasta Geldi!',
          body: 'Sistem tepsisinden yeni bir klinik vaka başlatıldı.',
        });
      },
    },
    { type: 'separator' },
    {
      label: 'Çıkış Yap',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);

  tray.on('click', () => {
    showAndFocusWindow();
  });

  tray.on('double-click', () => {
    showAndFocusWindow();
  });
}

async function collectDocumentFiles(rootDir, currentDir = rootDir) {
  const results = [];
  const entries = await fs.promises.readdir(currentDir, { withFileTypes: true });

  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name.startsWith('~$')) continue;

    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      const nested = await collectDocumentFiles(rootDir, fullPath);
      results.push(...nested);
    } else if (entry.isFile()) {
      const lower = entry.name.toLowerCase();
      const isText = lower.endsWith('.md') || lower.endsWith('.txt');
      const isBinary = lower.endsWith('.pdf') || lower.endsWith('.pptx') || lower.endsWith('.docx');

      if (!isText && !isBinary) continue;

      const stat = await fs.promises.stat(fullPath);
      const relativePath = path.relative(rootDir, fullPath).split(path.sep).join('/');
      const parts = relativePath.split('/').filter(Boolean);
      const department = parts.length > 1 ? parts[0] : (path.basename(rootDir) || 'Genel');

      if (isText) {
        const content = await fs.promises.readFile(fullPath, 'utf8');
        results.push({
          fileName: entry.name,
          relativePath,
          department,
          isBinary: false,
          content,
          updatedAt: stat.mtimeMs,
        });
      } else {
        const data = await fs.promises.readFile(fullPath);
        results.push({
          fileName: entry.name,
          relativePath,
          department,
          isBinary: true,
          data,
          updatedAt: stat.mtimeMs,
        });
      }
    }
  }

  return results;
}

function clearNotificationSchedule() {
  if (pollTimer !== null) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  scheduledTimestamps = [];
}

function checkDueNotifications() {
  if (scheduledTimestamps.length === 0) {
    clearNotificationSchedule();
    return;
  }

  const now = Date.now();
  const due = [];
  const upcoming = [];

  for (const ts of scheduledTimestamps) {
    if (ts <= now) {
      if (now - ts <= STALE_THRESHOLD_MS) {
        due.push(ts);
      }
    } else {
      upcoming.push(ts);
    }
  }

  scheduledTimestamps = upcoming;

  for (const ts of due) {
    const payload = {
      timestamp: ts,
      title: 'Yeni Hasta Geldi!',
      body: 'Muayene odasında seni bekleyen yeni bir klinik vaka var.',
    };

    sendToRenderer('notification-trigger', payload);

    if (Notification.isSupported()) {
      const notification = new Notification({
        title: payload.title,
        body: payload.body,
      });
      notification.on('click', () => {
        showAndFocusWindow();
        sendToRenderer('notification-click', payload);
      });
      notification.show();
    }
  }

  if (scheduledTimestamps.length === 0) {
    clearNotificationSchedule();
  }
}

function registerIpcHandlers() {
  ipcMain.handle('pick-markdown-folder', async () => {
    const dialogOptions = {
      properties: ['openDirectory'],
    };
    const result =
      mainWindow && !mainWindow.isDestroyed()
        ? await dialog.showOpenDialog(mainWindow, dialogOptions)
        : await dialog.showOpenDialog(dialogOptions);

    if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
      return [];
    }

    const rootDir = result.filePaths[0];
    return collectDocumentFiles(rootDir);
  });

  ipcMain.handle('schedule-notifications', (_event, timestamps) => {
    clearNotificationSchedule();

    if (!Array.isArray(timestamps)) return;

    const now = Date.now();
    const uniqueFuture = Array.from(
      new Set(
        timestamps.filter(
          (ts) => typeof ts === 'number' && Number.isFinite(ts) && ts > now - STALE_THRESHOLD_MS,
        ),
      ),
    ).sort((a, b) => a - b);

    if (uniqueFuture.length === 0) return;

    scheduledTimestamps = uniqueFuture;
    pollTimer = setInterval(checkDueNotifications, POLL_INTERVAL_MS);
  });

  ipcMain.handle('cancel-notifications', () => {
    clearNotificationSchedule();
  });

  ipcMain.handle('send-notification', (_event, payload) => {
    if (!payload || typeof payload.title !== 'string' || typeof payload.body !== 'string') {
      return;
    }

    if (!Notification.isSupported()) return;

    const notification = new Notification({
      title: payload.title,
      body: payload.body,
    });

    notification.on('click', () => {
      showAndFocusWindow();
      if (typeof payload.id === 'string' && payload.id.length > 0) {
        sendToRenderer('immediate-notification-click', payload.id);
      }
    });

    notification.show();
  });

  ipcMain.handle('file:saveJson', async (_event, { defaultPath, data }) => {
    const dialogOptions = {
      defaultPath: defaultPath || 'kliniksim-yedek.json',
      filters: [{ name: 'JSON', extensions: ['json'] }],
    };
    const result =
      mainWindow && !mainWindow.isDestroyed()
        ? await dialog.showSaveDialog(mainWindow, dialogOptions)
        : await dialog.showSaveDialog(dialogOptions);

    if (result.canceled || !result.filePath) {
      return { canceled: true };
    }

    try {
      fs.writeFileSync(result.filePath, data, 'utf8');
      return { filePath: result.filePath };
    } catch (err) {
      throw new Error(err.message || 'Dosya yazılamadı.');
    }
  });

  ipcMain.handle('get-auto-launch', () => {
    try {
      return Boolean(app.getLoginItemSettings().openAtLogin);
    } catch {
      return false;
    }
  });

  ipcMain.handle('shell:openExternal', (_event, url) => {
    if (typeof url === 'string' && (url.startsWith('http://') || url.startsWith('https://'))) {
      return shell.openExternal(url);
    }
  });

  ipcMain.handle('set-auto-launch', (_event, enabled) => {
    try {
      const openAtLogin = Boolean(enabled);
      if (app.isPackaged) {
        app.setLoginItemSettings({ openAtLogin });
      } else {
        app.setLoginItemSettings({
          openAtLogin,
          path: process.execPath,
          args: [path.resolve(__dirname, '..'), '--dev'],
        });
      }
      return true;
    } catch {
      return false;
    }
  });
}

if (gotSingleInstanceLock) {
  app.on('second-instance', () => {
    showAndFocusWindow();
  });

  app.on('before-quit', () => {
    isQuitting = true;
    clearNotificationSchedule();
  });

  app.whenReady().then(() => {
    registerIpcHandlers();
    createMainWindow();
    createTray();

    app.on('activate', () => {
      showAndFocusWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (isQuitting) {
      app.quit();
    }
  });
}
