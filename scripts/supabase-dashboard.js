import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { webFiles, webHeaders } from '../web-assets.js';
import { fileURLToPath } from 'node:url';

export function createDashboardServer(reference, fetchUpstream = fetch) {
const projectUrl = /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/.exec(reference || '');
if (projectUrl) reference = projectUrl[1];
if (!/^[a-z0-9]{20}$/.test(reference || '')) throw new Error('Provide the 20-character Supabase project reference or its HTTPS project URL.');
const project = `https://${reference}.supabase.co`;
const root = join(import.meta.dirname, '..');
const files = new Set(webFiles);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };

return createServer(async (req, res) => {
  const port = req.socket.localPort;
  const host = req.headers.host;
  if (![ `127.0.0.1:${port}`, `localhost:${port}` ].includes(host)) {
    res.writeHead(403).end(); return;
  }
  const local = `http://${host}`;
  try {
    const requestUrl = new URL(req.url, local);
    const pathname = decodeURIComponent(requestUrl.pathname);
    if (pathname.startsWith('/api/')) {
      if (!/^\/api\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\/?$/.test(pathname)) { res.writeHead(404).end(); return; }
      if (!['GET', 'POST', 'DELETE'].includes(req.method) ||
          (req.method !== 'GET' && req.headers.origin !== local)) {
        res.writeHead(403).end(); return;
      }
      let size = 0;
      const parts = [];
      for await (const part of req) {
        size += part.length;
        if (size > 16384) { res.writeHead(413).end(); return; }
        parts.push(part);
      }
      const headers = { origin: project };
      if (req.headers.cookie) headers.cookie = req.headers.cookie;
      if (req.headers['content-type']) headers['content-type'] = req.headers['content-type'];
      const response = await fetchUpstream(project + '/functions/v1/haven' + pathname, {
        method: req.method, headers, body: req.method === 'GET' ? undefined : Buffer.concat(parts),
        redirect: 'error', signal: AbortSignal.timeout(15000),
      });
      const responseHeaders = { 'Content-Type': response.headers.get('content-type') || 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
      const cookie = response.headers.get('set-cookie');
      if (cookie && /^haven_session=[\w-]*;/.test(cookie)) responseHeaders['Set-Cookie'] = cookie.replace(/;\s*Secure\b/i, '');
      res.writeHead(response.status, responseHeaders).end(Buffer.from(await response.arrayBuffer()));
      return;
    }
    const file = pathname === '/' ? 'index.html' : pathname.slice(1);
    if (!files.has(file) || !['GET', 'HEAD'].includes(req.method)) { res.writeHead(404).end(); return; }
    const content = await readFile(join(root, file));
    res.writeHead(200, { ...webHeaders, 'Content-Type': types[extname(file)] || 'application/octet-stream' });
    res.end(req.method === 'HEAD' ? undefined : content);
  } catch { res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({ error: 'Could not reach Haven on Supabase.' })); }
});
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4173);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid port.');
  createDashboardServer(process.argv[2]).listen(port, '127.0.0.1', () => console.log(`Haven dashboard: http://127.0.0.1:${port}`));
}
