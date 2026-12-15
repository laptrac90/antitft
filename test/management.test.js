import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createManagementApi } from '../management/api.js';
import { openPostgres } from '../management/storage.js';

const testUrl = process.env.TEST_HAVEN_POSTGRES_URL;
if (testUrl) {
  const { hostname, pathname } = new URL(testUrl);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(hostname) || !pathname.startsWith('/haven_test_')) {
    throw new Error('Postgres tests reset data and require a local haven_test_ database.');
  }
}

async function fixture(backend, fn, options) {
  const storage = backend === 'SQLite' ? ':memory:' : openPostgres(testUrl, { tls: false });
  if (backend === 'Postgres') {
    await storage.run('DELETE FROM @users');
    await storage.run('DELETE FROM @login_attempts');
  }
  const api = createManagementApi(storage, options);
  const server = createServer((req, res) => api.handle(req, res, new URL(req.url, 'http://localhost').pathname));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  async function call(path, { method = 'GET', payload, cookie, bearer, requestOrigin = origin } = {}) {
    const headers = {};
    if (method !== 'GET') headers.origin = requestOrigin;
    if (cookie) headers.cookie = cookie;
    if (bearer) headers.authorization = `Bearer ${bearer}`;
    if (payload !== undefined) headers['content-type'] = 'application/json';
    const response = await fetch(origin + path, { method, headers, body: payload === undefined ? undefined : JSON.stringify(payload) });
    return { status: response.status, cookie: response.headers.get('set-cookie')?.split(';')[0], setCookie: response.headers.get('set-cookie'), data: await response.json() };
  }
  try { await fn(call); } finally { await new Promise(resolve => server.close(resolve)); await api.close(); }
}

for (const backend of ['SQLite', ...(testUrl ? ['Postgres'] : [])]) {
  const run = (name, fn) => test(`[${backend}] ${name}`, fn);
  run('accounts isolate devices and enforce same-origin requests', async () => fixture(backend, async call => {
    assert.equal((await call('/api/register', { method: 'POST', payload: { email:'alice@example.com', password:'correct horse battery staple' }, requestOrigin:'https://evil.example' })).status, 403);
    const alice = await call('/api/register', { method: 'POST', payload: { email:'alice@example.com', password:'correct horse battery staple' } });
    assert.equal(alice.status, 200);
    assert.equal((await call('/api/login', { method:'POST', payload: { email:'alice@example.com', password:'incorrect password' } })).status, 401);
    const d = await call('/api/devices', { method:'POST', cookie:alice.cookie, payload:{ name:'Laptop', platform:'windows', capabilities:['location','alarm','lock'] } });
    assert.equal(d.status, 201);
    const bob = await call('/api/register', { method:'POST', payload: { email:'bob@example.com', password:'another secure passphrase' } });
    assert.deepEqual((await call('/api/devices', { cookie:bob.cookie })).data.devices, []);
    assert.equal((await call(`/api/devices/${d.data.id}/commands`, { method:'POST', cookie:bob.cookie, payload:{type:'lock'} })).status, 404);
    assert.equal((await call(`/api/devices/${d.data.id}`, { method:'DELETE', cookie:bob.cookie })).status, 404);
    assert.equal((await call('/api/session')).status, 401);
    assert.equal((await call('/api/logout', {method:'POST', cookie:alice.cookie})).status, 200);
    assert.equal((await call('/api/session', {cookie:alice.cookie})).status, 401);
  }));

  run('enrolled agent reports location and executes only its own queued commands; revocation works', async () => fixture(backend, async call => {
    const user = await call('/api/register', { method:'POST', payload:{email:'owner@example.com', password:'a suitable long password'} });
    const add = async name => (await call('/api/devices', { method:'POST', cookie:user.cookie, payload:{name, platform:'android', capabilities:['location','alarm','lock']} })).data;
    const first = await add('Phone'); const second = await add('Tablet');
    const location = {latitude:10.85,longitude:76.27,accuracy:15,timestamp:Date.now()};
    assert.equal((await call('/api/agent/heartbeat', {method:'POST', bearer:first.token, payload:{location}})).status, 200);
    assert.equal((await call('/api/devices', {cookie:user.cookie})).data.devices.find(d => d.id === first.id).latitude, 10.85);
    assert.equal((await call('/api/agent/heartbeat', {method:'POST', bearer:first.token, payload:{location:{...location,latitude:999}}})).status, 400);
    const command = await call(`/api/devices/${first.id}/commands`, { method:'POST', cookie:user.cookie, payload:{type:'lock'} });
    assert.equal(command.status, 201);
    assert.equal((await call('/api/agent/heartbeat', {method:'POST', bearer:second.token, payload:{}})).data.commands.length, 0);
    assert.equal((await call(`/api/agent/commands/${command.data.id}`, {method:'POST', bearer:second.token, payload:{status:'completed'}})).status, 404);
    assert.equal((await call('/api/agent/heartbeat', {method:'POST', bearer:first.token, payload:{}})).data.commands[0].type, 'lock');
    assert.equal((await call(`/api/agent/commands/${command.data.id}`, {method:'POST', bearer:first.token, payload:{status:'completed'}})).status, 404);
    assert.equal((await call(`/api/agent/commands/${command.data.id}/claim`, {method:'POST', bearer:first.token, payload:{}})).status, 200);
    assert.equal((await call(`/api/agent/commands/${command.data.id}/claim`, {method:'POST', bearer:first.token, payload:{}})).status, 409);
    assert.equal((await call(`/api/agent/commands/${command.data.id}`, {method:'POST', bearer:first.token, payload:{status:'completed'}})).status, 200);
    assert.equal((await call('/api/agent/heartbeat', {method:'POST', bearer:first.token, payload:{}})).data.commands.length, 0);
    assert.equal((await call(`/api/devices/${first.id}/location`, {method:'DELETE', cookie:user.cookie})).status, 200);
    assert.equal((await call('/api/devices', {cookie:user.cookie})).data.devices.find(d => d.id === first.id).latitude, null);
    assert.equal((await call(`/api/devices/${first.id}`, {method:'DELETE', cookie:user.cookie})).status, 200);
    assert.equal((await call('/api/agent/heartbeat', {method:'POST', bearer:first.token, payload:{}})).status, 401);
  }));


  run('stale commands expire and claimed commands become unknown without replay', async () => {
    let time = 1700000000000;
    await fixture(backend, async call => {
      const user = await call('/api/register', {method:'POST', payload:{email:'clock@example.com', password:'secure enough passphrase'}});
      const device = (await call('/api/devices', {method:'POST', cookie:user.cookie, payload:{name:'Phone', platform:'android', capabilities:['alarm','lock']}})).data;
      const alarm = (await call(`/api/devices/${device.id}/commands`, {method:'POST', cookie:user.cookie, payload:{type:'alarm'}})).data;
      const lock = (await call(`/api/devices/${device.id}/commands`, {method:'POST', cookie:user.cookie, payload:{type:'lock'}})).data;
      const duplicate = await call(`/api/devices/${device.id}/commands`, {method:'POST', cookie:user.cookie, payload:{type:'alarm'}});
      assert.equal(duplicate.status, 409);
      assert.match(duplicate.data.error, /expire after two minutes/);
      assert.equal((await call(`/api/agent/commands/${lock.id}/claim`, {method:'POST', bearer:device.token, payload:{}})).status, 200);
      time += 120001;
      assert.equal((await call(`/api/devices/${device.id}/commands`, {method:'POST', cookie:user.cookie, payload:{type:'alarm'}})).status, 201);
      const statuses = (await call('/api/devices', {cookie:user.cookie})).data.commands;
      assert.equal(statuses.find(c => c.id === alarm.id).status, 'expired');
      assert.equal(statuses.find(c => c.id === lock.id).status, 'unknown');
      assert.equal((await call('/api/agent/heartbeat', {method:'POST', bearer:device.token, payload:{}})).data.commands.length, 1);
      assert.equal((await call(`/api/agent/commands/${lock.id}/claim`, {method:'POST', bearer:device.token, payload:{}})).status, 409);
    }, {clock: () => time});
  });
  run('concurrent queueing and claims are exclusive, and older locations never overwrite newer ones', async () => fixture(backend, async call => {
    const user = await call('/api/register', { method: 'POST', payload: { email: 'race@example.com', password: 'suitable unique password' } });
    const { id, token } = (await call('/api/devices', {
      method: 'POST', cookie: user.cookie, payload: { name: 'Phone', platform: 'android', capabilities: ['alarm', 'location'] },
    })).data;
    const schedule = () => call(`/api/devices/${id}/commands`, { method: 'POST', cookie: user.cookie, payload: { type: 'alarm' } });
    const requests = await Promise.all([schedule(), schedule()]);
    assert.deepEqual(requests.map(r => r.status).sort(), [201, 409]);
    const command = requests.find(r => r.status === 201).data.id;
    const claim = () => call(`/api/agent/commands/${command}/claim`, { method: 'POST', bearer: token, payload: {} });
    assert.deepEqual((await Promise.all([claim(), claim()])).map(r => r.status).sort(), [200, 409]);
    const time = Date.now();
    const update = (timestamp, latitude) => call('/api/agent/heartbeat', {
      method: 'POST', bearer: token, payload: { location: { timestamp, latitude, longitude: 70, accuracy: 1 } },
    });
    assert.ok((await Promise.all([update(time, 20), update(time - 1000, 10)])).every(r => r.status === 200));
    const list = await call('/api/devices', { cookie: user.cookie });
    assert.equal(list.data.devices[0].located_at, time);
    assert.equal(list.data.devices[0].latitude, 20);
    assert.equal(list.data.commands[0].created_at > 0, true);
  }));

  run('failed login attempts are throttled and expire', async () => {
    let time = 1700000000000;
    await fixture(backend, async call => {
      const login = () => call('/api/login', { method: 'POST', payload: { email: 'someone@example.com', password: 'wrong password' } });
      for (let i = 0; i < 10; i++) assert.equal((await login()).status, 401);
      assert.equal((await login()).status, 429);
      time += 60001;
      assert.equal((await login()).status, 401);
    }, {clock: () => time});
  });
}
