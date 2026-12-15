import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createManagementApi } from '../management/api.js';

test('registration and login work without a global Buffer', async () => {
  const api = createManagementApi(':memory:', { publicOrigin: 'https://haven.example' });
  const request = path => new Request(`https://haven.example/api/${path}`, {
    method: 'POST',
    headers: { origin: 'https://haven.example', 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'person@example.test', password: 'a long test password' }),
  });
  const register = request('register');
  const login = request('login');
  const globalBuffer = globalThis.Buffer;
  let registered, signedIn;
  try {
    delete globalThis.Buffer;
    registered = await api.fetch(register);
    signedIn = await api.fetch(login);
  } finally {
    globalThis.Buffer = globalBuffer;
    await api.close();
  }
  assert.equal(registered.status, 200);
  assert.equal(signedIn.status, 200);
  assert.match(signedIn.headers.get('set-cookie'), /^haven_session=/);
});
