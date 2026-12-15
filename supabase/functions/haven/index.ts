import { createManagementApi } from '../_shared/core.js';
import { openPostgres } from '../_shared/postgres.js';

const origin = Deno.env.get('SUPABASE_URL');
const databaseUrl = Deno.env.get('HAVEN_DATABASE_URL');
if (!origin || !databaseUrl) throw new Error('Haven database connection is not configured.');
const url = new URL(origin);
if (url.protocol !== 'https:' || url.origin !== origin) throw new Error('Invalid Supabase project URL.');
const api = createManagementApi(openPostgres(databaseUrl, { ca: Deno.env.get('HAVEN_DATABASE_CA') }), {
  secureCookies: true,
  publicOrigin: origin,
});

Deno.serve(async request => {
  const incoming = new URL(request.url);
  const match = /^(?:\/functions\/v1)?\/haven(\/api\/.*)$/.exec(incoming.pathname);
  if (!match) return new Response(null, { status: 404 });
  const target = new URL(match[1], origin);
  return api.fetch(new Request(target, request));
});
