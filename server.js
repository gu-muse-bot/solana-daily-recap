// HTTP entrypoint: Vercel builds this file as the project's root function,
// and locally it is the dev server (node server.js). It routes /api/* to
// the handlers in api/ and serves public/ as static files.
// Usage: COINGECKO_API_KEY=... node server.js  (key from env, never in a file)
'use strict';
// Load .env for local dev (no dependency): KEY=VALUE per line, real
// environment variables take precedence. On Vercel there is no .env file;
// the platform injects env vars directly.
try {
  for (const line of require('fs').readFileSync(require('path').join(__dirname, '.env'), 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch { /* no .env file — rely on real env vars */ }
const http = require('http');
const fs = require('fs');
const path = require('path');
const recap = require('./api/recap');
const wallet = require('./api/wallet');
const snapshot = require('./api/snapshot');

const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

function fakeRes(raw) {
  return {
    statusCode: 200,
    headers: {},
    status(code) { this.statusCode = code; return this; },
    setHeader(k, v) { this.headers[k] = v; },
    json(obj) { this.headers['Content-Type'] = 'application/json'; raw.writeHead(this.statusCode, this.headers); raw.end(JSON.stringify(obj)); },
  };
}

const server = http.createServer(async (req, raw) => {
  if (req.url.startsWith('/api/recap')) return recap(req, fakeRes(raw));
  if (req.url.startsWith('/api/snapshot')) return snapshot(req, fakeRes(raw));
  if (req.url.startsWith('/api/wallet')) {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => wallet({ body }, fakeRes(raw)));
    return;
  }
  const file = req.url === '/' ? '/index.html' : req.url.split('?')[0];
  const p = path.join(PUBLIC, file);
  if (!p.startsWith(PUBLIC) || !fs.existsSync(p)) { raw.writeHead(404); return raw.end('Not found'); }
  raw.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(raw);
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Solana Daily Recap dev server on http://localhost:${PORT}`));
