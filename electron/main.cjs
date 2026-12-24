// electron/main.cjs
const { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, Notification, shell, Tray } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const APP_ID = 'com.klinikvaka.sim';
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

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc ^= buffer[i];
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii');
  const lengthBuffer = Buffer.alloc(4);
  lengthBuffer.writeUInt32BE(data.length, 0);

  const crcInput = Buffer.concat([typeBuffer, data]);
  const crcBuffer = Buffer.alloc(4);
  crcBuffer.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lengthBuffer, typeBuffer, data, crcBuffer]);
}

/**
 * Windows tepsisi ve pencere için harici .ico gerektirmeyen,
 * bellek içinde geçerli 16x16 RGBA PNG (turkuaz zemin + beyaz tıbbi artı) üretir.
 */
function createAppIcon() {
  const width = 16;
  const height = 16;
  const raw = Buffer.alloc(height * (1 + width * 4));

  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0; // PNG filter type: None

    for (let x = 0; x < width; x += 1) {
      const offset = rowStart + 1 + x * 4;
      const isCorner = (x === 0 || x === width - 1) && (y === 0 || y === height - 1);
      if (isCorner) {
        raw[offset] = 0;
        raw[offset + 1] = 0;
        raw[offset + 2] = 0;
        raw[offset + 3] = 0;
        continue;
      }

      const isBorder = x === 0 || x === width - 1 || y === 0 || y === height - 1;
      const isVerticalCross = x >= 6 && x <= 9 && y >= 3 && y <= 12;
      const isHorizontalCross = y >= 6 && y <= 9 && x >= 3 && x <= 12;

      if (isVerticalCross || isHorizontalCross) {
        // Beyaz artı (#ffffff)
        raw[offset] = 255;
        raw[offset + 1] = 255;
        raw[offset + 2] = 255;
        raw[offset + 3] = 255;
      } else if (isBorder) {
        // Koyu turkuaz çerçeve (#0f766e)
        raw[offset] = 15;
        raw[offset + 1] = 118;
        raw[offset + 2] = 110;
        raw[offset + 3] = 255;
      } else {
        // Canlı turkuaz gövde (#14b8a6)
        raw[offset] = 20;
        raw[offset + 1] = 184;
        raw[offset + 2] = 166;
        raw[offset + 3] = 255;
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const compressed = zlib.deflateSync(raw);
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const pngBuffer = Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);

  return nativeImage.createFromBuffer(pngBuffer);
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

  const icon = createAppIcon();
  tray = new Tray(icon);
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
