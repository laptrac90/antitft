import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { configuredApi } from './management/config.js';
import { webFiles, webHeaders } from './web-assets.js';

const root = import.meta.dirname;
const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || '127.0.0.1';
const api = configuredApi();
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const files = new Set(webFiles);
createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (pathname.startsWith('/api/')) return await api.handle(req, res, pathname);
    const file = pathname === '/' ? 'index.html' : pathname.slice(1);
    if (!files.has(file) || !['GET', 'HEAD'].includes(req.method)) throw new Error('Not found');
    const content = await readFile(join(root, file));
    res.writeHead(200, { ...webHeaders, 'Content-Type': types[extname(file)] || 'application/octet-stream' });
    res.end(req.method === 'HEAD' ? undefined : content);
  } catch { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not found'); }
}).listen(port, host, () => console.log(`Haven running on http://localhost:${port}`));
