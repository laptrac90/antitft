import { configuredApi } from '../management/config.js';

let api;
export default {
  async fetch(request) {
    try {
      api ??= configuredApi({ hosted: true });
      const url = new URL(request.url);
      if (url.pathname === '/api/index') {
        const path = url.searchParams.get('haven_path');
        if (!path || !/^[a-zA-Z0-9_/-]+$/.test(path)) return new Response(null, { status: 404 });
        url.pathname = '/api/' + path;
      }
      return await api.fetch(url.href === request.url ? request : new Request(url, request),
        request.headers.get('x-vercel-forwarded-for'));
    } catch {
      return Response.json({ error: 'Haven is not configured.' }, {
        status: 503, headers: { 'Cache-Control': 'no-store' },
      });
    }
  },
};
