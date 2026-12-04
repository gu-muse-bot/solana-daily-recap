// Local dev server only — mirrors the Vercel routes. Not used in production.
// Usage: COINGECKO_API_KEY=... node server.js  (key from env, never in a file)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const recap = require('./api/recap');
const wallet = require('./api/wallet');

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

server.listen(3000, () => console.log('Solana Daily Recap dev server on http://localhost:3000'));
