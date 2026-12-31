const { app, BrowserWindow, BrowserView, ipcMain, desktopCapturer, session, Tray, Menu, nativeImage, globalShortcut, screen, net } = require('electron');
const path = require('path');
const https = require('https');
const http = require('http');
const fs = require('fs');
const { spawn } = require('child_process');

const APP_VERSION = '1.7.6';

// Command line switches for WebRTC and Screen Capture
const LAN_ORIGINS = process.env.LAB_LAN_ORIGINS ||
  'http://10.0.93.68:8080,http://10.0.93.68:5000,http://localhost:8080,http://localhost:5000,http://localhost:5173';
app.commandLine.appendSwitch('unsafely-treat-insecure-origin-as-secure', LAN_ORIGINS);
app.commandLine.appendSwitch('allow-http-screen-capture');
app.commandLine.appendSwitch('enable-usermedia-screen-capturing');
app.commandLine.appendSwitch('ignore-certificate-errors');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

let mainWindow = null;
let ipcHandlersRegistered = false;
// Set by the page while a call, monitoring or broadcast is running: updates wait.
let appBusy = false;
ipcMain.on('SET_BUSY', (_e, busy) => { appBusy = Boolean(busy); });
let tray = null;
let isQuitting = false;

app.on('before-quit', () => {
  isQuitting = true;
});

// ---------------------------------------------------------------------------
// The start screen (Kaaba, Madina), packed into the app so that it also plays without a network. It lies
// over the window while the website, or the "connecting" page, loads underneath, and is taken away when it
// is over. electron/start is built from the website's own start screen by `npm run build:start`.
// ---------------------------------------------------------------------------
const START_PAGE = path.join(__dirname, 'start', 'start.html');
const hasStartFilm = fs.existsSync(START_PAGE);
const languageFile = () => path.join(app.getPath('userData'), 'start-language');
let startView = null;

/** Resolves when the film covers the window: only then is anything loaded below it, so that nothing flashes up first. */
function playStartFilm(win) {
  if (!hasStartFilm) return Promise.resolve();
  let covered;
  const ready = new Promise((done) => { covered = done; });
  setTimeout(covered, 1500);
  let lang = 'en';
  try { lang = fs.readFileSync(languageFile(), 'utf8'); } catch { /* first start */ }
  const view = new BrowserView({ webPreferences: { preload: path.join(__dirname, 'preload.cjs'), nodeIntegration: false, contextIsolation: true, backgroundThrottling: false } });
  startView = view;
  win.setBrowserView(view);
  // Dark from the first moment. Clear once the page has been drawn, so that at its end it fades into the app.
  view.setBackgroundColor('#04060b');
  const cover = () => { const { width, height } = win.getContentBounds(); view.setBounds({ x: 0, y: 0, width, height }); };
  cover();
  view.setAutoResize({ width: true, height: true });
  view.webContents.once('dom-ready', async () => {
    // Any key ends it. Only when the window is in front: never take the keyboard from another program.
    if (startView === view && win.isFocused()) view.webContents.focus();
    // In the first moments of the app the size given above can get lost. The page then counts as hidden and its
    // film never begins, so give it again until the page says that it is seen.
    for (let i = 0; i < 30 && startView === view && !win.isDestroyed(); i++) {
      cover();
      const drawn = await view.webContents.executeJavaScript('innerWidth > 0 && !document.hidden && new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))').catch(() => false);
      if (drawn) { if (startView === view) view.setBackgroundColor('#00000000'); covered(); return; }
      await new Promise((done) => setTimeout(done, 60));
    }
  });
  view.webContents.on('did-fail-load', endStartFilm);
  view.webContents.on('render-process-gone', endStartFilm);
  view.webContents.loadFile(START_PAGE, { query: { lang } }).catch(endStartFilm);
  // It is over after twelve seconds at the latest by itself. Whatever happens to it, the app must be reachable.
  setTimeout(() => { if (startView === view) endStartFilm(); }, 16000);
  return ready;
}

function endStartFilm() {
  const view = startView;
  if (!view) return;
  startView = null;
  const win = mainWindow;
  if (win && !win.isDestroyed()) {
    win.removeBrowserView(view);
    // The keyboard goes to the page below, to the sign-in box.
    if (win.isFocused()) win.webContents.focus(); else win.once('focus', () => win.webContents.focus());
  }
  view.webContents.destroy();
}

ipcMain.on('START_FILM_OVER', (e) => { if (startView && e.sender === startView.webContents) endStartFilm(); });
// The language chosen on the website, for the next start.
ipcMain.on('SET_LANGUAGE', (_e, lang) => {
  if (['en', 'ar', 'ur'].includes(lang)) fs.writeFile(languageFile(), lang, () => {});
});

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 720,
    title: 'مختبر اللغة العربية — Arabic Language Lab Suite',
    backgroundColor: '#06110d',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      backgroundThrottling: false,
      // Teacher-led playback and incoming calls must start without a click.
      autoplayPolicy: 'no-user-gesture-required',
      // Told to the website: it does not play its own start screen then.
      additionalArguments: hasStartFilm ? ['--start-film'] : [],
    },
    autoHideMenuBar: true,
  });
  const covered = playStartFilm(mainWindow);

  setupCallPopup(mainWindow);

  // Auto-grant media and screen capture permissions
  mainWindow.webContents.session.setPermissionRequestHandler((webContents, permission, callback) => {
    callback(true);
  });
  mainWindow.webContents.session.setPermissionCheckHandler(() => true);

  // Handle native getDisplayMedia requests automatically
  // Auto-grant screen capture AND attach system/desktop loopback audio so the
  // professor/student can share whatever is playing on the desktop (video/file
  // sound), not just the microphone. 'loopback' is captured on Windows.
  mainWindow.webContents.session.setDisplayMediaRequestHandler((request, callback) => {
    desktopCapturer.getSources({ types: ['screen'] }).then((sources) => {
      if (sources && sources.length > 0) {
        callback({ video: sources[0], audio: 'loopback' });
      } else {
        callback({});
      }
    }).catch((err) => {
      console.error('Error in setDisplayMediaRequestHandler:', err);
      callback({});
    });
  });

  const isDev = process.env.NODE_ENV === 'development' && !app.isPackaged;
  const defaultServerUrl = process.env.LAB_URL || (isDev ? 'http://localhost:5173' : 'https://arabic.echowkidar.in');

  // Clear HTTP cache on startup so new server releases/assets load immediately without stale cache
  mainWindow.webContents.session.clearCache().catch(() => {});

  // Load the lab UI. At boot (autostart) the network is often not ready yet, so keep
  // retrying with a small "connecting" page instead of leaving a blank/error window.
  const LAN_FALLBACK = process.env.LAB_LAN_URL || 'http://10.0.93.68:8080';
  const connectingPage = (attempt) => `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><html><head><meta charset="utf-8"><title>Arabic Language Lab</title>
<style>body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#0b0e11;color:#ecf0f3;font-family:'Segoe UI',Tahoma,sans-serif}
.c{text-align:center}.s{width:34px;height:34px;border:3px solid rgba(255,255,255,.15);border-top-color:#10b981;border-radius:50%;margin:0 auto 16px;animation:r 1s linear infinite}
@keyframes r{to{transform:rotate(360deg)}}p{color:#a1abb5;font-size:13px;margin:6px 0 0}</style></head>
<body><div class="c"><div class="s"></div><div>Connecting to the lab server…</div><p>جارٍ الاتصال بخادم المختبر · لیب سرور سے رابطہ ہو رہا ہے</p><p>Attempt ${attempt}</p></div></body></html>`)}`;
  let loadAttempt = 0;
  let retryTimer = null;
  let loadedUi = false;
  const scheduleRetry = () => {
    if (retryTimer || !mainWindow || mainWindow.isDestroyed()) return;
    retryTimer = setTimeout(() => { retryTimer = null; loadWithRetry(); }, Math.min(30000, 3000 + loadAttempt * 2000));
  };
  // Asked first: a page that cannot be loaded would put an empty error page in place of the "connecting" page.
  const reachable = (url) => new Promise((resolve) => {
    const request = net.request({ method: 'HEAD', url });
    const timer = setTimeout(() => { resolve(false); request.abort(); }, 8000);
    const answer = (ok) => { clearTimeout(timer); resolve(ok); };
    request.on('response', (res) => { res.on('data', () => {}); answer(res.statusCode < 500); });
    request.on('error', () => answer(false));
    request.end();
  });
  const loadWithRetry = async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    loadAttempt += 1;
    loadedUi = false;
    const servers = [defaultServerUrl, LAN_FALLBACK].map((url) => ({ url, up: reachable(url) }));
    await covered;
    if (!mainWindow || mainWindow.isDestroyed()) return;
    await mainWindow.loadURL(connectingPage(loadAttempt)).catch(() => {});
    for (const { url, up } of servers) {
      if (!(await up)) { console.warn('Lab server not reachable:', url); continue; }
      if (!mainWindow || mainWindow.isDestroyed()) return;
      try {
        await mainWindow.loadURL(url, { extraHeaders: 'pragma: no-cache\nCache-Control: no-cache\n' });
        loadedUi = true;
        mainWindow.webContents.clearHistory(); // "Back" must not lead to the "connecting" page
        console.log('✅ Loaded lab UI from', url);
        return;
      } catch (err) {
        console.warn('Lab UI did not load:', url, err && err.code);
      }
    }
    scheduleRetry();
  };
  // A later network drop that breaks a full page load (not in-page requests) also retries.
  mainWindow.webContents.on('did-fail-load', (_e, errorCode, _desc, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3 || String(validatedURL).startsWith('data:')) return; // -3 = aborted
    if (loadedUi) { loadedUi = false; scheduleRetry(); }
  });
  loadWithRetry();

  // Silent Background Auto-Update Check (timers started once)
  if (!ipcHandlersRegistered) setTimeout(() => {
    checkForAppUpdates(defaultServerUrl);
  }, 4000);
  if (!ipcHandlersRegistered) setInterval(() => {
    checkForAppUpdates(defaultServerUrl);
  }, 30 * 60 * 1000);

  // Auto-register in Windows Startup on Boot (Restarts)
  if (app.isPackaged || process.env.ENABLE_AUTO_START === 'true') {
    app.setLoginItemSettings({
      openAtLogin: true,
      path: process.execPath,
      args: ['--autostart'],
    });
  }

  // createWindow can run again: replace (not duplicate) the IPC handlers.
  ['DESKTOP_CAPTURER_GET_SOURCES', 'GET_AUTO_START', 'SET_AUTO_START', 'GET_APP_VERSION'].forEach((c) => ipcMain.removeHandler(c));
  ipcHandlersRegistered = true;

  // Screen sources for the grid preview / screen capture
  ipcMain.handle('DESKTOP_CAPTURER_GET_SOURCES', async (_event, opts) => {
    try {
      // Thumbnails are only used for the professor's grid preview; the real screen
      // stream is captured separately, so keep them small (1080p JPEGs every 2 s per
      // cabin flooded the LAN and made the professor's screen lag).
      const defaultOpts = {
        types: ['screen', 'window'],
        thumbnailSize: { width: 320, height: 180 },
        fetchWindowIcons: false,
      };
      const finalOpts = { ...defaultOpts, ...(opts || {}) };
      const ts = finalOpts.thumbnailSize || {};
      finalOpts.thumbnailSize = {
        width: Math.min(960, Math.max(1, Number(ts.width) || 320)),
        height: Math.min(540, Math.max(1, Number(ts.height) || 180)),
      };
      const sources = await desktopCapturer.getSources(finalOpts);
      return sources.map((s) => {
        let thumbUrl = null;
        if (s.thumbnail) {
          try {
            thumbUrl = 'data:image/jpeg;base64,' + s.thumbnail.toJPEG(65).toString('base64');
          } catch (err) {
            thumbUrl = s.thumbnail.toDataURL();
          }
        }
        return {
          id: s.id,
          name: s.name,
          thumbnail: thumbUrl,
        };
      });
    } catch (e) {
      console.error('Failed to get desktop sources:', e);
      return [];
    }
  });

  // Check & Toggle Windows Auto-Start
  ipcMain.handle('GET_AUTO_START', () => {
    return app.getLoginItemSettings().openAtLogin;
  });

  ipcMain.handle('SET_AUTO_START', (_event, enable) => {
    app.setLoginItemSettings({
      openAtLogin: Boolean(enable),
      path: process.execPath,
    });
    return app.getLoginItemSettings().openAtLogin;
  });

  // Expose current EXE version to renderer page (for version badge in UI)
  ipcMain.handle('GET_APP_VERSION', () => {
    return APP_VERSION;
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
      return false;
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// ---------------------------------------------------------------------------
// Call popup: a small frameless, always-on-top window the page opens with
// window.open('', 'arabiclab-call'). It never takes keyboard focus, so a
// student working in another program is not interrupted.
// ---------------------------------------------------------------------------
const CALL_POPUP_NAME = 'arabiclab-call';
// Incoming-call alert with Accept/Decline: must stay above everything, even
// another program running fullscreen, until the call is answered or declined.
const INCOMING_POPUP_NAME = 'arabiclab-incoming';
const POPUP_NAMES = [CALL_POPUP_NAME, INCOMING_POPUP_NAME];
let callPopupWin = null;
let incomingPopupWin = null;

function sendWindowState(win) {
  if (!win || win.isDestroyed()) return;
  win.webContents.send('MAIN_WINDOW_STATE', {
    visible: win.isVisible(),
    minimized: win.isMinimized(),
    focused: win.isFocused(),
  });
}

function placeBottomRight(child, width, height, liftBy = 0) {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()) || screen.getPrimaryDisplay();
  const wa = display.workArea;
  const margin = 16;
  child.setBounds({
    x: Math.round(wa.x + wa.width - width - margin),
    y: Math.round(Math.max(wa.y, wa.y + wa.height - height - margin - liftBy)),
    width,
    height,
  });
}

// Keep the incoming alert clear of the running-call popup when both are open.
function placeIncoming(child) {
  const [w, h] = child.getSize();
  const lift = callPopupWin && !callPopupWin.isDestroyed() && callPopupWin.isVisible()
    ? callPopupWin.getSize()[1] + 12 : 0;
  placeBottomRight(child, w, h, lift);
}

function setupCallPopup(win) {
  ['show', 'hide', 'minimize', 'restore', 'focus', 'blur', 'maximize', 'unmaximize'].forEach((ev) => {
    win.on(ev, () => sendWindowState(win));
  });

  win.webContents.setWindowOpenHandler(({ frameName, features }) => {
    if (!POPUP_NAMES.includes(frameName)) return { action: 'allow' };
    const size = {};
    String(features || '').split(',').forEach((kv) => {
      const [k, v] = kv.split('=').map((x) => (x || '').trim());
      if (k === 'width' || k === 'height') size[k] = parseInt(v, 10) || undefined;
    });
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        width: size.width || 360,
        height: size.height || 96,
        show: false,
        frame: false,
        resizable: false,
        movable: true,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        skipTaskbar: true,
        alwaysOnTop: true,
        focusable: false,
        hasShadow: true,
        backgroundColor: '#12161a',
        title: 'Arabic Language Lab — Call',
        webPreferences: { backgroundThrottling: false },
      },
    };
  });

  win.webContents.on('did-create-window', (child, { frameName }) => {
    if (frameName === INCOMING_POPUP_NAME) {
      incomingPopupWin = child;
      child.on('closed', () => {
        if (incomingPopupWin === child) incomingPopupWin = null;
        if (!win.isDestroyed()) win.flashFrame(false);
      });
      placeIncoming(child);
      // 'screen-saver' is the highest level: above fullscreen programs and the taskbar.
      child.setAlwaysOnTop(true, 'screen-saver');
      child.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      child.showInactive();
      child.moveTop();
      if (!win.isFocused()) win.flashFrame(true);
      return;
    }
    if (frameName !== CALL_POPUP_NAME) return;
    callPopupWin = child;
    child.on('closed', () => { if (callPopupWin === child) callPopupWin = null; });
    const [w, h] = child.getSize();
    placeBottomRight(child, w, h);
    child.setAlwaysOnTop(true, 'floating');
    child.setVisibleOnAllWorkspaces(true);
    child.showInactive();
  });
}

ipcMain.handle('GET_MAIN_WINDOW_STATE', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return { visible: false, minimized: false, focused: false };
  return { visible: win.isVisible(), minimized: win.isMinimized(), focused: win.isFocused() };
});

ipcMain.handle('SHOW_MAIN_WINDOW', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  // Windows refuses focus to a background app; a brief always-on-top lets it come forward.
  mainWindow.setAlwaysOnTop(true);
  mainWindow.focus();
  mainWindow.moveTop();
  setTimeout(() => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setAlwaysOnTop(false); }, 300);
  mainWindow.flashFrame(false);
});

ipcMain.handle('RESIZE_CALL_POPUP', (_event, size) => {
  const child = callPopupWin;
  if (!child || child.isDestroyed() || !size) return;
  placeBottomRight(child, Math.max(240, Number(size.width) || 360), Math.max(64, Number(size.height) || 96));
});

// The recording of a call goes straight into Downloads, without a "Save as" window in the
// middle of the lesson. An existing file is never replaced.
ipcMain.handle('SAVE_RECORDING', async (_event, name, data) => {
  const base = path.basename(String(name), '.mp3').replace(/[^\w -]/g, '_').slice(0, 100);
  const dir = app.getPath('downloads');
  await fs.promises.mkdir(dir, { recursive: true });
  for (let n = 0; ; n++) {
    const file = path.join(dir, `${base}${n ? ` (${n})` : ''}.mp3`);
    try {
      await fs.promises.writeFile(file, Buffer.from(data), { flag: 'wx' });
      return file;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
  }
});

let pinPromptWindow = null;

function promptAdminPinToExit() {
  if (pinPromptWindow) {
    pinPromptWindow.focus();
    return;
  }

  pinPromptWindow = new BrowserWindow({
    width: 380,
    height: 250,
    resizable: false,
    maximizable: false,
    minimizable: false,
    alwaysOnTop: true,
    center: true,
    title: 'Admin Verification — Arabic Language Lab',
    backgroundColor: '#06110d',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  const pinHtml = `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="UTF-8">
    <title>Admin Authorization</title>
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
      body { background: #06110d; color: #f1f5f9; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100vh; padding: 18px; text-align: center; }
      .icon { font-size: 26px; margin-bottom: 6px; color: #10b981; }
      h3 { font-size: 15px; font-weight: 600; color: #e2e8f0; margin-bottom: 4px; }
      p { font-size: 11px; color: #94a3b8; margin-bottom: 14px; }
      input { width: 85%; padding: 8px 12px; font-size: 20px; letter-spacing: 8px; text-align: center; border: 1.5px solid #059669; border-radius: 8px; background: #022c22; color: #fff; outline: none; margin-bottom: 6px; }
      input:focus { border-color: #34d399; box-shadow: 0 0 12px rgba(52, 211, 153, 0.4); }
      .err { color: #f87171; font-size: 11px; font-weight: 600; min-height: 16px; margin-bottom: 12px; }
      .btns { display: flex; gap: 10px; width: 85%; justify-content: center; }
      button { flex: 1; padding: 9px 12px; border-radius: 6px; font-size: 12px; font-weight: 700; cursor: pointer; border: none; transition: 0.2s; }
      .btn-exit { background: #dc2626; color: white; }
      .btn-exit:hover { background: #ef4444; }
      .btn-cancel { background: #1e293b; color: #cbd5e1; }
      .btn-cancel:hover { background: #334155; }
    </style>
  </head>
  <body>
    <div class="icon">🔒</div>
    <h3>Professor / Admin Authorization</h3>
    <p>Enter 6-digit Admin PIN to exit laboratory suite:</p>
    <input type="password" id="pin" maxlength="6" autofocus placeholder="••••••" />
    <div id="err" class="err"></div>
    <div class="btns">
      <button class="btn-cancel" onclick="window.close()">Cancel</button>
      <button class="btn-exit" onclick="checkPin()">Exit Lab</button>
    </div>
    <script>
      const ADMIN_PIN = '123456';
      const input = document.getElementById('pin');
      const err = document.getElementById('err');
      function checkPin() {
        if (input.value === ADMIN_PIN) {
          window.location.href = 'arabiclab://exit-confirmed';
        } else {
          err.innerText = 'Incorrect PIN! Access Denied.';
          input.value = '';
          input.focus();
        }
      }
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') checkPin();
        if (e.key === 'Escape') window.close();
      });
      setTimeout(() => input.focus(), 150);
    </script>
  </body>
  </html>
  `;

  pinPromptWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(pinHtml)}`);

  pinPromptWindow.webContents.on('will-navigate', (event, url) => {
    if (url.includes('exit-confirmed')) {
      event.preventDefault();
      isQuitting = true;
      if (pinPromptWindow) pinPromptWindow.destroy();
      app.quit();
    }
  });

  pinPromptWindow.on('closed', () => {
    pinPromptWindow = null;
  });
}

function createTray() {
  if (tray) return;
  try {
    const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAAcSURBVDhPY/wPBAwUACYGhgYGBupgYBgGQAcDAABqEAE9zXh9/wAAAABJRU5ErkJggg==';
    const icon = nativeImage.createFromDataURL('data:image/png;base64,' + pngBase64);
    tray = new Tray(icon);
    const contextMenu = Menu.buildFromTemplate([
      {
        label: 'Open Arabic Language Lab',
        click: () => {
          if (mainWindow) {
            mainWindow.show();
            mainWindow.focus();
          }
        },
      },
      {
        label: 'Exit Lab Suite (Admin PIN Required)',
        click: () => {
          promptAdminPinToExit();
        },
      },
    ]);
    tray.setToolTip('Arabic Language Lab (Cabin Surveillance Active)');
    tray.setContextMenu(contextMenu);
    tray.on('double-click', () => {
      if (mainWindow) {
        mainWindow.show();
        mainWindow.focus();
      }
    });
  } catch (e) {
    console.warn('Tray init notice:', e);
  }
}

// Silent Background Auto-Updater Engine
// true only when `remote` is strictly newer than `local` (e.g. 1.5.10 > 1.5.2),
// so a server still serving an older build can never downgrade this install.
function isNewerVersion(remote, local) {
  const a = String(remote).split('.').map((n) => parseInt(n, 10) || 0);
  const b = String(local).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] || 0;
    const y = b[i] || 0;
    if (x !== y) return x > y;
  }
  return false;
}

let updateInProgress = false;

function checkForAppUpdates(serverBaseUrl) {
  try {
    if (!serverBaseUrl || updateInProgress) return;
    const versionUrl = `${serverBaseUrl}/api/app/version`;
    const client = versionUrl.startsWith('https') ? https : http;

    client.get(versionUrl, { timeout: 10000 }, (res) => {
      if (res.statusCode !== 200) return;
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          const info = JSON.parse(data);
          if (info.version && isNewerVersion(info.version, APP_VERSION)) {
            console.log(`🚀 New ArabicLab version detected on server: ${info.version} (current: ${APP_VERSION})`);
            updateInProgress = true;
            downloadAndApplyUpdate(serverBaseUrl, info.downloadUrl || '/api/download/setup');
          }
        } catch (e) {
          // ignore parse error
        }
      });
    }).on('error', () => {
      // offline or unreachable, silent skip
    });
  } catch (e) {
    // silent skip
  }
}

function downloadAndApplyUpdate(serverBaseUrl, downloadPath, redirects = 0) {
  const fail = () => { updateInProgress = false; };
  try {
    const fullUrl = downloadPath.startsWith('http') ? downloadPath : `${serverBaseUrl}${downloadPath}`;
    const tempExe = path.join(app.getPath('temp'), `ArabicLab-Setup-Update-${Date.now()}.exe`);
    const file = fs.createWriteStream(tempExe);
    const client = fullUrl.startsWith('https') ? https : http;

    client.get(fullUrl, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode)) {
        res.resume();
        file.close();
        fs.unlink(tempExe, () => {});
        if (res.headers.location && redirects < 5) {
          // Location may be relative - resolve against the current URL.
          downloadAndApplyUpdate('', new URL(res.headers.location, fullUrl).toString(), redirects + 1);
        } else {
          fail();
        }
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        file.close();
        fs.unlink(tempExe, () => {});
        fail();
        return;
      }
      res.pipe(file);
      file.on('finish', () => {
        file.close(() => {
          try {
            const stats = fs.statSync(tempExe);
            if (stats.size < 10 * 1024 * 1024) {
              console.warn(`⚠️ Update installer binary is too small (${stats.size} bytes), likely a corrupt download or Git LFS pointer. Aborting update.`);
              fs.unlink(tempExe, () => {});
              fail();
              return;
            }
            console.log(`✅ ArabicLab update downloaded (${(stats.size / (1024 * 1024)).toFixed(1)} MB).`);
            installWhenIdle(tempExe);
            return;
            // eslint-disable-next-line no-unreachable
            const child = spawn(tempExe, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CLOSEAPPLICATIONS'], {
              detached: true,
              stdio: 'ignore',
            });
            child.unref();
            isQuitting = true;
            app.quit();
          } catch (err) {
            console.error('Error verifying update file:', err);
            fs.unlink(tempExe, () => {});
            fail();
          }
        });
      });
    }).on('error', (err) => {
      console.warn('Update download error:', err);
      file.close();
      fs.unlink(tempExe, () => {});
      fail();
    });
  } catch (e) {
    console.warn('Apply update error:', e);
    fail();
  }
}

// Run the downloaded installer only when nothing important is happening in the app.
function installWhenIdle(tempExe) {
  if (appBusy) {
    console.log('⏳ Update ready - waiting until the current call/monitoring/broadcast ends.');
    setTimeout(() => installWhenIdle(tempExe), 30 * 1000);
    return;
  }
  console.log('🚀 Launching silent background installer...');
  const child = spawn(tempExe, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CLOSEAPPLICATIONS'], {
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
  isQuitting = true;
  app.quit();
}

// Enforce Single Instance: Only 1 ArabicLab instance can run on the computer
const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  // Second instance attempt: quit immediately so duplicate processes never stay alive!
  app.quit();
} else {
  app.on('second-instance', () => {
    // If another instance is launched, focus the existing window instead
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    createWindow();
    createTray();
    try {
      globalShortcut.register('CommandOrControl+Alt+Shift+Q', () => {
        promptAdminPinToExit();
      });
    } catch (e) {
      console.warn('Global shortcut registration notice:', e);
    }
  });

  app.on('will-quit', () => {
    try {
      globalShortcut.unregisterAll();
    } catch (e) {}
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
}
