import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { createDashboardServer } from '../scripts/supabase-dashboard.js';

const ref = 'abcdefghijklmnopqrst';
test('local Supabase dashboard forwards same-origin API calls and blocks cross-origin requests', async () => {
  const calls = [];
  const server = createDashboardServer(ref, async (url, options) => {
    calls.push({ url, ...options });
    return Response.json({ email: 'user@example.test' }, { headers: { 'Set-Cookie': 'haven_session=abc; HttpOnly; Path=/; SameSite=Strict; Max-Age=100; Secure' } });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    const blocked = await fetch(`${origin}/api/login`, { method: 'POST', headers: { origin: 'https://attacker.example' }, body: '{}' });
    assert.equal(blocked.status, 403);
    assert.equal(calls.length, 0);
    const traversal = await fetch(`${origin}/api/%252e%252e/other`, { headers: { cookie: 'haven_session=abc' } });
    assert.equal(traversal.status, 404);
    const rebinding = await new Promise((resolve, reject) => {
      const req = request(`${origin}/api/session`, { headers: { host: `attacker.example:${server.address().port}` } }, res => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject); req.end();
    });
    assert.equal(rebinding, 403);
    assert.equal(calls.length, 0);
    const login = await fetch(`${origin}/api/login`, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: '{"test":true}' });
    assert.equal(login.status, 200);
    assert.equal(calls[0].url, `https://${ref}.supabase.co/functions/v1/haven/api/login`);
    assert.equal(calls[0].headers.origin, `https://${ref}.supabase.co`);
    assert.equal(calls[0].body.toString(), '{"test":true}');
    assert.equal(calls[0].redirect, 'error');
    assert.match(login.headers.get('set-cookie'), /HttpOnly/);
    assert.doesNotMatch(login.headers.get('set-cookie'), /Secure/i);
    assert.match(await (await fetch(origin)).text(), /Haven/i);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('rejects invalid Supabase references', () => {
  assert.throws(() => createDashboardServer('https://attacker.example'));
  assert.throws(() => createDashboardServer('short'));
});
