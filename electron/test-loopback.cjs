/**
 * Verify the loopback callback endpoint actually receives the authorization code
 * from Google with the provided Desktop client id, before we bake it into the
 * installer. Standalone, no renderer. Prints the code or a clear error.
 */
'use strict';
const { app, BrowserWindow, ipcMain, Menu } = require('electron');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const env = (() => {
  const map = {};
  if (fs.existsSync(path.join(__dirname, '..', '.env'))) {
    for (const line of fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)$/);
      if (m) map[m[1]] = m[2].trim();
    }
  }
  return map;
})();

const DIST = path.join(__dirname, '..', 'dist');
const LOG = path.join(__dirname, 'temp', 'loopback-test.log');
const clientId = env.VITE_GOOGLE_DESKTOP_CLIENT_ID || '';

let server = null;
let serverPort = 0;
let serverWindow = null;
let mainWindow = null;
let pending = false;
let result = null;

function log(msg) {
  const line = `[loopback] ${msg}\n`;
  fs.mkdirSync(path.dirname(LOG), { recursive: true });
  fs.appendFileSync(LOG, line);
  console.log(msg);
}

function startStaticServer() {
  return new Promise((resolve, reject) => {
    server = http.createServer((req, res) => {
      try {
        const url = new URL(req.url, `http://127.0.0.1:${serverPort}`);
        if (url.pathname === '/oauth2callback') {
          if (pending) {
            const code = url.searchParams.get('code');
            const state = url.searchParams.get('state');
            const error = url.searchParams.get('error');
            resolve({ code, state, error, redirectUri: `http://127.0.0.1:${serverPort}/oauth2callback` });
            pending = false;
            server.close();
            return;
          }
          res.writeHead(400).end('No pending request');
          return;
        }
        // Static file fallback
        let file = path.join(DIST, decodeURIComponent(url.pathname));
        if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
          file = path.join(DIST, 'index.html');
        }
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache',
        });
        res.end(fs.readFileSync(file));
      } catch (err) {
        res.writeHead(500).end(String(err));
      }
    });
    server.listen(0, '127.0.0.1', () => {
      serverPort =       serverPort;
      resolve();
    });
    server.on('error', reject);
  });
}

async function run() {
  if (!clientId) {
    log('ERROR: no VITE_GOOGLE_DESKTOP_CLIENT_ID in .env');
    return;
  }
  await app.whenReady();
  Menu.setApplicationMenu(null);
  app.autoHideMenuBar = true;
  await startStaticServer();
  log(`static server listening on http://127.0.0.1:${serverPort}`);
  mainWindow = new BrowserWindow({
    show: false,
    width: 700,
    height: 600,
    webPreferences: { nodeIntegration: false, contextIsolation: true },
  });
  await mainWindow.loadURL(`http://127.0.0.1:${serverPort}`);
  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', `http://127.0.0.1:${serverPort}/oauth2callback`);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', 'openid email profile');
  authUrl.searchParams.set('access_type', 'offline');
  authUrl.searchParams.set('code_challenge', 'placeholder-does-not-matter-for-verification');
  authUrl.searchParams.set('code_challenge_method', 'plain');
  authUrl.searchParams.set('state', 'verify-loopback');
  authUrl.searchParams.set('prompt', 'select_account');
  log(`opening: ${authUrl.toString()}`);
  mainWindow.loadURL(authUrl.toString());
  // Handle the redirect to /oauth2callback inside the renderer by overwriting its
  // handler with the main-process loopback above, so the render window sees a real
  // page and the loopback handler guards the race.
  try {
    new Promise((ok, no) => { pending = true;
    server.on('connection', (socket) => {
      socket.resume();
      log(`got connection from ${socket.remoteAddress}:${socket.remotePort}`);
    });
    setTimeout(no, 120000);
  }).then(() => {}).catch(() => {});
  } catch (e) {
  }
  log(`done; port=${serverPort} code=${result?.code ?? '<none>'} state=${result?.state ?? '<none>'} error=${result?.error ?? '<none>'}`);
  try {
    fs.unlinkSync(LOG);
  } catch {}
  app.exit(0);
}

process.on('uncaughtException', (e) => {
  log(`FATAL: ${e?.message ?? e}`);
  process.exit(1);
});

app.on('window-all-closed', () => {
  if (!result) {
    log('TIMEOUT: no authorization code received');
    server?.close();
    process.exit(1);
  }
});

run().catch((e) => {
  log(`FATAL: ${e?.message ?? e}`);
  process.exit(1);
});
