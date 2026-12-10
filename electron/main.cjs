// Florida Key Game — Electron shell.
//
// The game fetches asset chunks over HTTP, so file:// will not work.
// This shell serves the game folder from a tiny embedded static server
// on 127.0.0.1 (random free port) and points the window at it.
//
// Layout:
//   dev (npm start):      game root = repo root (parent of electron/)
//   packaged (installer): game root = <resources>/game
//                         (index.html + assets/ shipped via
//                          electron-builder "extraResources", readable
//                          as real files on disk)

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.bin': 'application/octet-stream',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

function mimeFor(filePath) {
  return MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

// Resolve a URL path inside root, or return null if it escapes root
// (path traversal protection).
function resolveInside(root, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded === '/' || decoded === '') decoded = '/index.html';
  const resolved = path.resolve(root, '.' + decoded);
  const rootResolved = path.resolve(root);
  if (resolved !== rootResolved && !resolved.startsWith(rootResolved + path.sep)) {
    return null;
  }
  return resolved;
}

function createStaticServer(root) {
  return http.createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain' });
      res.end('Method Not Allowed');
      return;
    }
    const urlPath = (req.url || '/').split('?')[0];
    const filePath = resolveInside(root, urlPath);
    if (!filePath) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      res.end('Forbidden');
      return;
    }
    fs.stat(filePath, (statErr, stat) => {
      if (statErr || !stat.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not Found');
        return;
      }
      const headers = {
        'Content-Type': mimeFor(filePath),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-cache',
      };
      // Range requests (audio seeking / partial reads).
      const range = req.headers.range;
      const match = range && /^bytes=(\d*)-(\d*)$/.exec(range);
      if (match && (match[1] !== '' || match[2] !== '')) {
        let start;
        let end;
        if (match[1] === '') {
          // suffix range: last N bytes
          const suffix = parseInt(match[2], 10);
          start = Math.max(0, stat.size - suffix);
          end = stat.size - 1;
        } else {
          start = parseInt(match[1], 10);
          end = match[2] === '' ? stat.size - 1 : Math.min(parseInt(match[2], 10), stat.size - 1);
        }
        if (start > end || start >= stat.size) {
          res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
          res.end();
          return;
        }
        headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
        headers['Content-Length'] = end - start + 1;
        res.writeHead(206, headers);
        if (req.method === 'HEAD') return res.end();
        fs.createReadStream(filePath, { start, end }).pipe(res);
        return;
      }
      headers['Content-Length'] = stat.size;
      res.writeHead(200, headers);
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(filePath).pipe(res);
    });
  });
}

function gameRoot(app) {
  if (process.env.FLORIDA_KEY_GAME_ROOT) return process.env.FLORIDA_KEY_GAME_ROOT;
  if (app && app.isPackaged) return path.join(process.resourcesPath, 'game');
  return path.join(__dirname, '..');
}

// Exported for the local smoke test (no Electron needed).
module.exports = { createStaticServer, mimeFor, resolveInside, gameRoot, MIME };

// ---- Electron app (skipped when required from plain Node) ----
let electron = null;
try {
  electron = require('electron');
} catch {
  electron = null;
}

if (electron && electron.app) {
  const { app, BrowserWindow, shell, Menu } = electron;
  const isDev = !app.isPackaged;
  let server = null;
  let mainWindow = null;

  async function createWindow() {
    const root = gameRoot(app);
    server = createStaticServer(root);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const url = `http://127.0.0.1:${port}/index.html`;

    mainWindow = new BrowserWindow({
      width: 1280,
      height: 720,
      minWidth: 800,
      minHeight: 450,
      autoHideMenuBar: true,
      backgroundColor: '#000000',
      title: 'Florida Key Game',
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    Menu.setApplicationMenu(null);

    // External links (credits, radio stations) open in the system browser.
    mainWindow.webContents.setWindowOpenHandler(({ url: target }) => {
      if (!target.startsWith(`http://127.0.0.1:${port}/`)) {
        shell.openExternal(target);
        return { action: 'deny' };
      }
      return { action: 'allow' };
    });
    mainWindow.webContents.on('will-navigate', (event, target) => {
      if (!target.startsWith(`http://127.0.0.1:${port}/`)) {
        event.preventDefault();
        shell.openExternal(target);
      }
    });

    // F11 fullscreen; devtools only in dev builds.
    mainWindow.webContents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return;
      if (input.key === 'F11') {
        mainWindow.setFullScreen(!mainWindow.isFullScreen());
        event.preventDefault();
      } else if (isDev && input.key === 'F12') {
        mainWindow.webContents.toggleDevTools();
        event.preventDefault();
      }
    });

    await mainWindow.loadURL(url);
  }

  app.whenReady().then(createWindow);

  app.on('window-all-closed', () => {
    if (server) server.close();
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}
