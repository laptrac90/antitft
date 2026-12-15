import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { homedir } from 'node:os';
import { createManagementApi } from './management/api.js';

const root = import.meta.dirname;
const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || '127.0.0.1';
const databasePath = process.env.HAVEN_DB_PATH || join(homedir(), '.local', 'share', 'haven', 'haven.sqlite');
const api = createManagementApi(databasePath, { secureCookies: process.env.HAVEN_SECURE_COOKIES === '1' });
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const files = new Set(['index.html', 'app.js', 'styles.css', 'sw.js', 'manifest.webmanifest', 'management.html', 'management.js', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png']);
createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (pathname.startsWith('/api/')) return await api.handle(req, res, pathname);
    const file = pathname === '/' ? 'index.html' : pathname.slice(1);
    if (!files.has(file) || !['GET', 'HEAD'].includes(req.method)) throw new Error('Not found');
    const content = await readFile(join(root, file));
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" });
    res.end(req.method === 'HEAD' ? undefined : content);
  } catch { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not found'); }
}).listen(port, host, () => console.log(`Haven running on http://localhost:${port}`));
