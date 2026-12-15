import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
function setup({ location, stored } = {}) {
  const handlers = {};
  const elements = new Map();
  function element(id = '') {
    const classes = new Set();
    return { id, textContent: '', innerHTML: '', firstChild: { textContent: '' }, style: {}, children: [], classList: { add: x => classes.add(x), remove: x => classes.delete(x), toggle: x => classes.has(x) ? classes.delete(x) : classes.add(x), contains: x => classes.has(x) }, addEventListener: (event, fn) => { handlers[`${id}:${event}`] = fn; }, append(...items) { this.children.push(...items); }, prepend(item) { this.children.unshift(item); }, remove() {}, removeAttribute(name) { delete this[name]; }, querySelector() { return element(); }, get lastChild() { return this.children.at(-1); } };
  }
  const document = { getElementById(id) { if (!elements.has(id)) elements.set(id, element(id)); return elements.get(id); }, createElement() { return element(); } };
  const data = new Map(stored ? [['haven-location-v1', JSON.stringify(stored)]] : []);
  const localStorage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) };
  class AudioContext {
    currentTime = 0; state = 'running'; destination = {};
    resume() { return Promise.resolve(); } close() { this.state = 'closed'; return Promise.resolve(); }
    createOscillator() { return { frequency: { setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() { return { connect() {} }; }, start() {}, stop() {} }; }
    createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} } }; }
  }
  const window = { AudioContext, addEventListener() {} };
  const navigator = { userAgent: 'Android', onLine: true, geolocation: { getCurrentPosition: location || (() => {}) } };
  vm.runInNewContext(source, { document, window, navigator, localStorage, Date, Number, Math, JSON, setInterval: () => 1, clearInterval() {} });
  return { elements, handlers, data };
}

test('location can be saved, restored, opened on a map and cleared', () => {
  const { elements, handlers, data } = setup({ location: success => success({ coords: { latitude: 10.85, longitude: 76.27, accuracy: 12 }, timestamp: 1700000000000 }) });
  handlers['locateButton:click']();
  assert.equal(elements.get('locationName').textContent, '10.85000, 76.27000');
  assert.match(elements.get('mapsLink').href, /^https:\/\/www\.openstreetmap\.org\/\?mlat=10\.85&mlon=76\.27/);
  const saved = JSON.parse(data.get('haven-location-v1'));
  assert.equal(setup({ stored: saved }).elements.get('locationName').textContent, '10.85000, 76.27000');
  handlers['clearLocation:click']();
  assert.equal(data.has('haven-location-v1'), false);
  assert.equal(elements.get('locationName').textContent, 'Location not shared yet');
  assert.equal(elements.get('mapsLink').classList.contains('hidden'), true);
});

test('denied location remains unsaved and is explained', () => {
  const { elements, handlers, data } = setup({ location: (_, fail) => fail({ code: 1 }) });
  handlers['locateButton:click']();
  assert.match(elements.get('locationMessage').textContent, /permission was denied/);
  assert.equal(elements.get('locateButton').disabled, false);
  assert.equal(data.size, 0);
});

test('alarm starts and can be stopped', async () => {
  const { elements, handlers } = setup();
  await handlers['alarmButton:click']();
  assert.equal(elements.get('alarmStatus').textContent, 'Alarm is playing');
  await handlers['alarmButton:click']();
  assert.equal(elements.get('alarmStatus').textContent, 'Ready when you need it');
});
