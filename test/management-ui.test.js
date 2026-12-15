import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../management.js', import.meta.url), 'utf8');

async function setup(enroll) {
  const elements = new Map(), handlers = new Map();
  function element(id = '') {
    const classes = new Set(id === 'enrollResult' ? ['hidden'] : []);
    return { id, value: '', textContent: '', disabled: false, checked: false,
      classList: { add: name => classes.add(name), remove: name => classes.delete(name), contains: name => classes.has(name) },
      addEventListener: (type, fn) => handlers.set(`${id}:${type}`, fn),
      replaceChildren() {}, append() {}, scrollIntoView() {},
    };
  }
  const document = {
    getElementById(id) { if (!elements.has(id)) elements.set(id, element(id)); return elements.get(id); },
    createElement() { return element(); },
  };
  const fetch = async (path, options = {}) => {
    if (path === '/api/session') return Response.json({ email: 'owner@example.test' });
    if (path === '/api/devices' && options.method === 'POST') return enroll(options);
    if (path === '/api/devices') return Response.json({ devices: [], commands: [] });
    throw new Error(`Unexpected path ${path}`);
  };
  vm.runInNewContext(source, { document, fetch, navigator: {}, setInterval: () => 1, clearInterval() {}, Date, JSON });
  await new Promise(resolve => setImmediate(resolve));
  document.getElementById('enrollName').value = 'Laptop';
  document.getElementById('enrollPlatform').value = 'windows';
  document.getElementById('enrollConsent').checked = true;
  return { elements, submit: () => handlers.get('enrollForm:submit')({ preventDefault() {} }) };
}

test('enrollment prevents duplicate requests and displays the returned key', async () => {
  let finish, calls = 0;
  const pending = new Promise(resolve => { finish = resolve; });
  const { elements, submit } = await setup(() => { calls++; return pending; });
  const first = submit();
  assert.equal(elements.get('enrollButton').disabled, true);
  await submit();
  assert.equal(calls, 1);
  finish(Response.json({ id: 'device', token: 'test-key' }, { status: 201 }));
  await first;
  assert.equal(elements.get('enrollToken').textContent, 'test-key');
  assert.equal(elements.get('enrollResult').classList.contains('hidden'), false);
  assert.match(elements.get('enrollMessage').textContent, /Copy the key/);
  assert.equal(elements.get('enrollConsent').checked, false);
  assert.equal(elements.get('enrollButton').disabled, false);
});

test('enrollment errors are shown beside the form and keep the previous key', async () => {
  let calls = 0;
  const { elements, submit } = await setup(() => {
    calls++;
    if (calls === 1) return Response.json({ id: 'device', token: 'test-key' }, { status: 201 });
    if (calls === 2) return Response.json({ error: 'Sign in required.' }, { status: 401 });
    return new Response('unavailable', { status: 503 });
  });
  await submit();
  await submit();
  assert.equal(elements.get('enrollMessage').textContent, 'Sign in required.');
  assert.equal(elements.get('enrollToken').textContent, 'test-key');
  assert.equal(elements.get('enrollResult').classList.contains('hidden'), false);
  assert.equal(elements.get('enrollButton').disabled, false);
  await submit();
  assert.equal(elements.get('enrollMessage').textContent, 'Request failed.');
});

test('a network failure is visible and allows another attempt', async () => {
  const { elements, submit } = await setup(() => { throw new TypeError('Failed to fetch'); });
  await submit();
  assert.match(elements.get('enrollMessage').textContent, /Could not reach the server/);
  assert.equal(elements.get('enrollButton').disabled, false);
});
