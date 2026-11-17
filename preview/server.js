// Tiny zero-dependency static file server for the SecureVault UI preview.
// Preferred by start-server.cmd (needs Node). Sends Cache-Control: no-store so
// the browser ALWAYS shows the current files — no more stale "old UI" pages
// after a refresh.ps1 re-sync.
// Usage: node server.js   ->   http://localhost:8137/index.html

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 8137;
const ROOT = __dirname;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

http.createServer((req, res) => {
  let urlPath = decodeURIComponent(req.url.split('?')[0]);
  if (urlPath === '/' || urlPath === '') urlPath = '/index.html';

  const filePath = path.join(ROOT, path.normalize(urlPath));

  // Prevent path traversal
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403, { 'Cache-Control': 'no-store' });
    return res.end('Forbidden');
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
      return res.end('Not found: ' + urlPath);
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store, must-revalidate'
    });
    res.end(data);
  });
}).listen(PORT, () => {
  console.log('SecureVault UI preview running at http://localhost:' + PORT + '/index.html');
  console.log('(Cache-Control: no-store — every reload serves the current files)');
});
