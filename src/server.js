// Zero-dependency HTTP server: MintSleuth chat UI + agent API.
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { runAgent } from './agent.js';
import { listSamples } from './sampleData.js';

const publicDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };

function sendJson(res, status, obj) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj, null, 2));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 64_000) reject(new Error('Request body too large'));
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

export const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${config.port}`);
  try {
    if (url.pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, product: 'MintSleuth', mode: config.demoMode ? 'demo' : 'live' });
    }
    if (url.pathname === '/api/samples') {
      return sendJson(res, 200, { samples: listSamples() });
    }
    if (url.pathname === '/api/ask' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const question = String(body.question || '').trim();
      if (!question) return sendJson(res, 400, { error: 'Missing "question" in JSON body' });
      const result = await runAgent(question);
      return sendJson(res, 200, result);
    }
    if (url.pathname === '/api/ask' && req.method === 'GET') {
      // Convenience for curl demos: /api/ask?q=Should+I+buy+...
      const question = (url.searchParams.get('q') || '').trim();
      if (!question) return sendJson(res, 400, { error: 'Missing ?q=<question>' });
      const result = await runAgent(question);
      return sendJson(res, 200, result);
    }
    // Static UI
    const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    const file = join(publicDir, rel);
    if (!file.startsWith(publicDir) || !existsSync(file)) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      return res.end('Not found');
    }
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
    return res.end(readFileSync(file));
  } catch (err) {
    return sendJson(res, 502, { error: String(err.message || err) });
  }
});

// Vercel detects src/server.js as a function entrypoint and requires a default export.
export default server;

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  server.listen(config.port, () => {
  console.log(`MintSleuth agent console: http://localhost:${config.port}`);
  console.log(`Mode: ${config.demoMode ? 'DEMO (sample data — set COINGECKO_API_KEY for live)' : 'LIVE (CoinGecko API + Solana RPC)'}`);
  });
}
