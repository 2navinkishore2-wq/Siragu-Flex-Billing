'use strict';

const { app, BrowserWindow, dialog, ipcMain, shell, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const crypto = require('node:crypto');
const { URL } = require('node:url');

const isDev = Boolean(process.env.SIRAGU_DEV_URL);
const APP_ORIGIN = 'http://localhost';
/*
 * Fixed loopback port, on purpose. Firebase Auth keeps the signed-in user in
 * localStorage, and localStorage/IndexedDB are scoped per origin. Serving the
 * app from a random port (the old `listen(0)`) gave every launch a new origin,
 * so the previous session was never found and the Google login page appeared
 * on every start. A stable port keeps the origin identical across restarts,
 * so Firebase restores the session by itself.
 */
const APP_PORT = 47615;
const APP_PORT_FALLBACKS = [47616, 47617, 47618, 47619];
let mainWindow = null;
let staticServer = null;
let serverPort = 0;

/* ------------------------------------------------------------------ */
/* Static server                                                       */
/* ------------------------------------------------------------------ */
/* Firebase Google sign-in needs an http(s) origin, so the packaged app */
/* is served from a loopback static server instead of file://.         */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

function serveStatic(req, res) {
  const distDir = path.join(__dirname, '..', 'dist');
  try {
    const url = new URL(req.url, `${APP_ORIGIN}:${serverPort}`);
    let filePath = path.join(distDir, decodeURIComponent(url.pathname));
    if (!filePath.startsWith(distDir)) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(distDir, 'index.html');
    }
    const body = fs.readFileSync(filePath);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(body);
  } catch (error) {
    res.writeHead(500).end(String(error));
  }
}

function listenOn(port) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(serveStatic);
    const onError = (error) => {
      server.close(() => reject(error));
    };
    server.once('error', onError);
    server.listen(port, '127.0.0.1', () => {
      server.removeListener('error', onError);
      resolve(server);
    });
  });
}

async function startStaticServer() {
  for (const port of [APP_PORT, ...APP_PORT_FALLBACKS]) {
    try {
      staticServer = await listenOn(port);
      serverPort = staticServer.address().port;
      console.log(`[siragu] serving the app at ${APP_ORIGIN}:${serverPort}`);
      return serverPort;
    } catch (error) {
      if (error.code !== 'EADDRINUSE') throw error;
      console.warn(`[siragu] port ${port} is busy, trying the next stable port`);
    }
  }
  // Last resort so the app still opens. A changed origin means this launch may
  // need a fresh Google sign-in, so this path is logged loudly.
  staticServer = await listenOn(0);
  serverPort = staticServer.address().port;
  console.warn(`[siragu] no stable port was free; serving at ${APP_ORIGIN}:${serverPort}`);
  return serverPort;
}

function appUrl() {
  if (isDev) return process.env.SIRAGU_DEV_URL;
  return `${APP_ORIGIN}:${serverPort}/index.html`;
}

/* ------------------------------------------------------------------ */
/* Google sign-in: system browser + PKCE + loopback callback           */
/* ------------------------------------------------------------------ */
/* The renderer never sees the client secret. A Google *Desktop* OAuth  */
/* client is required; its ID is baked into electron/google-oauth.json  */
/* by scripts/build-win.mjs from .env.                                  */
function readGoogleConfig() {
  let fileConfig = {};
  try {
    fileConfig = JSON.parse(fs.readFileSync(path.join(__dirname, 'google-oauth.json'), 'utf8'));
  } catch {
    fileConfig = {};
  }
  return {
    clientId: process.env.SIRAGU_GOOGLE_CLIENT_ID || fileConfig.clientId || '',
    clientSecret: process.env.SIRAGU_GOOGLE_CLIENT_SECRET || fileConfig.clientSecret || '',
  };
}

function base64url(buffer) {
  return buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeIdToken(idToken) {
  try {
    const payload = String(idToken).split('.')[1] || '';
    const json = Buffer.from(payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    return JSON.parse(json);
  } catch {
    return {};
  }
}

function callbackPage(title, message) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
<style>body{font-family:system-ui,Segoe UI,sans-serif;background:#F0F9FF;color:#0B2B3C;display:grid;place-items:center;height:100vh;margin:0}
.card{background:#fff;padding:34px 30px;border-radius:18px;box-shadow:0 24px 60px rgba(7,90,133,.18);text-align:center;max-width:420px}
h1{font-size:19px;margin:0 0 8px}p{margin:0;color:#5B7A8C;font-size:14px}</style></head>
<body><div class="card"><h1>${title}</h1><p>${message}</p></div></body></html>`;
}

ipcMain.handle('siragu:google-signin', async () => {
  const { clientId, clientSecret } = readGoogleConfig();
  if (!clientId) {
    return {
      ok: false,
      code: 'not-configured',
      message:
        'Google sign-in needs a Desktop OAuth client id. Set VITE_GOOGLE_DESKTOP_CLIENT_ID in .env and rebuild the installer (see FIREBASE_SETUP.md).',
    };
  }

  const verifier = base64url(crypto.randomBytes(32));
  const challenge = base64url(crypto.createHash('sha256').update(verifier).digest());
  const state = base64url(crypto.randomBytes(16));
  let server = null;
  let timer = null;

  try {
    const result = await new Promise((resolve, reject) => {
      server = http.createServer((req, res) => {
        try {
          const url = new URL(req.url, 'http://127.0.0.1');
          if (url.pathname !== '/oauth2callback') {
            res.writeHead(404).end('Not found');
            return;
          }
          const error = url.searchParams.get('error');
          const returnedState = url.searchParams.get('state');
          const code = url.searchParams.get('code');
          if (error) {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(callbackPage('Sign-in cancelled', 'You can close this tab and return to Siragu Flex Billing.'));
            reject(new Error(error === 'access_denied' ? 'Google sign-in was cancelled.' : `Google sign-in failed (${error}).`));
            return;
          }
          if (!code || returnedState !== state) {
            res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(callbackPage('Sign-in could not be verified', 'Please close this tab and try again from the app.'));
            reject(new Error('The Google sign-in response could not be verified. Please try again.'));
            return;
          }
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(callbackPage('Signed in to Siragu Flex Billing', 'You can close this tab — the app continues automatically.'));
          resolve({ code, redirectUri: `http://127.0.0.1:${server.address().port}/oauth2callback` });
        } catch (error) {
          reject(error);
        }
      });
      server.on('error', reject);
      server.listen(0, '127.0.0.1', () => {
        const port = server.address().port;
        const redirectUri = `http://127.0.0.1:${port}/oauth2callback`;
        const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
        authUrl.searchParams.set('client_id', clientId);
        authUrl.searchParams.set('redirect_uri', redirectUri);
        authUrl.searchParams.set('response_type', 'code');
        authUrl.searchParams.set('scope', 'openid email profile');
        authUrl.searchParams.set('code_challenge', challenge);
        authUrl.searchParams.set('code_challenge_method', 'S256');
        authUrl.searchParams.set('state', state);
        authUrl.searchParams.set('prompt', 'select_account');
        void shell.openExternal(authUrl.toString());
        timer = setTimeout(() => reject(new Error('Google sign-in timed out. Please try again.')), 180000);
      });
    });

    const body = new URLSearchParams({
      code: result.code,
      client_id: clientId,
      redirect_uri: result.redirectUri,
      grant_type: 'authorization_code',
      code_verifier: verifier,
    });
    if (clientSecret) body.set('client_secret', clientSecret);
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const token = await response.json();
    if (!response.ok || !token.id_token) {
      const detail = token.error_description || token.error || `HTTP ${response.status}`;
      return { ok: false, code: 'token-exchange-failed', message: `Google could not complete sign-in: ${detail}` };
    }
    const claims = decodeIdToken(token.id_token);
    return { ok: true, idToken: token.id_token, email: claims.email || '', name: claims.name || '' };
  } catch (error) {
    return { ok: false, code: 'signin-failed', message: error.message || 'Google sign-in failed.' };
  } finally {
    if (timer) clearTimeout(timer);
    if (server) server.close();
  }
});

ipcMain.handle('siragu:printer-status', async () => {
  try {
    if (!mainWindow || mainWindow.isDestroyed()) return { ok: false, printers: [], message: 'No window' };
    const printers = await mainWindow.webContents.getPrintersAsync();
    return {
      ok: printers.length > 0,
      printers: printers.map((printer) => ({ name: printer.name, isDefault: printer.isDefault })),
      message: printers.length ? '' : 'No printer installed on Windows',
    };
  } catch (error) {
    return { ok: false, printers: [], message: error.message || 'Printer check failed' };
  }
});

/* ------------------------------------------------------------------ */
/* Window                                                              */
/* ------------------------------------------------------------------ */
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    backgroundColor: '#F0F9FF',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    title: 'Siragu Flex Billing',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https:\/\/(accounts\.google\.com|.*\.firebaseapp\.com|.*\.googleapis\.com))/.test(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 720,
          autoHideMenuBar: true,
          webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
        },
      };
    }
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const allowed = isDev ? String(process.env.SIRAGU_DEV_URL) : `${APP_ORIGIN}:${serverPort}`;
    if (!url.startsWith(allowed) && !/^https:\/\/(accounts\.google\.com|.*\.firebaseapp\.com)/.test(url)) {
      event.preventDefault();
      void shell.openExternal(url);
    }
  });

  void mainWindow.loadURL(appUrl());
  if (isDev) mainWindow.webContents.openDevTools({ mode: 'detach' });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

/* ------------------------------------------------------------------ */
/* IPC: save, print, updater                                           */
/* ------------------------------------------------------------------ */
ipcMain.handle('siragu:save-file', async (_event, payload) => {
  try {
    const { base64, defaultName, mime } = payload || {};
    if (!base64 || !defaultName) throw new Error('Nothing to save.');
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Save file',
      defaultPath: path.join(app.getPath('documents'), defaultName),
      filters: filtersFor(defaultName, mime),
    });
    if (result.canceled || !result.filePath) return null;
    const data = String(base64).replace(/^data:[^;]+;base64,/, '');
    fs.writeFileSync(result.filePath, Buffer.from(data, 'base64'));
    return result.filePath;
  } catch (error) {
    throw new Error(error.message || 'Could not save the file.');
  }
});

function filtersFor(name, mime) {
  const ext = path.extname(name || '').replace('.', '').toLowerCase();
  if (ext === 'pdf') return [{ name: 'PDF document', extensions: ['pdf'] }];
  if (ext === 'jpg' || ext === 'jpeg') return [{ name: 'JPEG image', extensions: ['jpg', 'jpeg'] }];
  if (ext === 'json') return [{ name: 'JSON file', extensions: ['json'] }];
  if (ext === 'csv') return [{ name: 'CSV file', extensions: ['csv'] }];
  if (ext === 'xlsx') return [{ name: 'Excel workbook', extensions: ['xlsx'] }];
  return [{ name: 'All files', extensions: ['*'] }];
}

ipcMain.handle('siragu:print', async (_event, html) => {
  const printWindow = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  try {
    const tempFile = path.join(app.getPath('temp'), `siragu-print-${Date.now()}.html`);
    fs.writeFileSync(tempFile, String(html || ''), 'utf8');
    await printWindow.loadFile(tempFile);
    await new Promise((resolve) => setTimeout(resolve, 350));
    printWindow.webContents.print({ silent: false, printBackground: true }, () => {
      printWindow.close();
      try {
        fs.unlinkSync(tempFile);
      } catch {
        /* ignore */
      }
    });
    return true;
  } catch (error) {
    printWindow.close();
    throw new Error(error.message || 'Printing failed.');
  }
});

ipcMain.handle('siragu:open-external', async (_event, url) => {
  if (typeof url === 'string' && /^https?:\/\//.test(url)) await shell.openExternal(url);
});

function setupUpdater() {
  let autoUpdater;
  try {
    autoUpdater = require('electron-updater').autoUpdater;
  } catch (error) {
    console.warn('electron-updater is unavailable', error.message);
    return;
  }
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  const send = (status) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('siragu:update-status', status);
  };

  autoUpdater.on('checking-for-update', () => send({ state: 'checking' }));
  autoUpdater.on('update-available', (info) =>
    send({ state: 'available', version: info.version, releaseNotes: normalizeNotes(info.releaseNotes) }),
  );
  autoUpdater.on('update-not-available', (info) => send({ state: 'not-available', version: info.version }));
  autoUpdater.on('download-progress', (progress) =>
    send({ state: 'downloading', percent: Math.round(progress.percent) }),
  );
  autoUpdater.on('update-downloaded', (info) => send({ state: 'downloaded', version: info.version }));
  autoUpdater.on('error', (error) => send({ state: 'error', message: error.message }));

  const guarded = async (action) => {
    try {
      if (!app.isPackaged) {
        send({
          state: 'error',
          message: 'Automatic updates only run in the installed build. Use the download page instead.',
        });
        return { ok: false, message: 'Not packaged' };
      }
      await action();
      return { ok: true };
    } catch (error) {
      send({ state: 'error', message: error.message });
      return { ok: false, message: error.message };
    }
  };

  ipcMain.handle('siragu:update-check', () => guarded(() => autoUpdater.checkForUpdates()));
  ipcMain.handle('siragu:update-download', () => guarded(() => autoUpdater.downloadUpdate()));
  ipcMain.handle('siragu:update-install', async () => {
    if (!app.isPackaged) return;
    try {
      autoUpdater.quitAndInstall(false, true);
    } catch (error) {
      send({ state: 'error', message: error.message });
    }
  });
}

function normalizeNotes(notes) {
  if (!notes) return '';
  if (typeof notes === 'string') return notes.replace(/<[^>]+>/g, ' ').slice(0, 4000);
  if (Array.isArray(notes)) return notes.map((entry) => entry.note || '').join('\n').slice(0, 4000);
  return '';
}

/* ------------------------------------------------------------------ */
/* App lifecycle                                                       */
/* ------------------------------------------------------------------ */
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app
    .whenReady()
    .then(async () => {
      if (!isDev) await startStaticServer();
      // The production window has no File/Edit/View/Help menu bar.
      Menu.setApplicationMenu(isDev ? buildMenu() : null);
      createWindow();
      setupUpdater();

      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
      });
    })
    .catch((error) => {
      dialog.showErrorBox('Siragu Flex Billing could not start', String(error?.message || error));
      app.quit();
    });

  app.on('window-all-closed', () => {
    if (staticServer) staticServer.close();
    if (process.platform !== 'darwin') app.quit();
  });
}

/** Development-only menu: keeps devtools and reload available while debugging. */
function buildMenu() {
  return Menu.buildFromTemplate([
    {
      label: 'View',
      submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { role: 'togglefullscreen' }],
    },
  ]);
}
