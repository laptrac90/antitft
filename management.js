const $ = id => document.getElementById(id);
let currentEmail = null;
let refreshTimer = null;
async function request(path, options = {}) {
  let response;
  try { response = await fetch(path, { ...options, headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers }, cache: 'no-store' }); }
  catch { throw new Error('Could not reach the server. Check your connection and try again.'); }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || 'Request failed.');
  if (!data) throw new Error('Invalid response from the server.');
  return data;
}
function message(text) { $('manageMessage').textContent = text; }
function signedIn(email) {
  currentEmail = email;
  $('accountEmail').textContent = email;
  $('authSection').classList.add('hidden'); $('dashboardSection').classList.remove('hidden');
  $('password').value = ''; message('');
  loadDevices(); clearInterval(refreshTimer); refreshTimer = setInterval(loadDevices, 10000);
}
function signedOut() {
  currentEmail = null; clearInterval(refreshTimer);
  $('dashboardSection').classList.add('hidden'); $('authSection').classList.remove('hidden');
  $('enrollResult').classList.add('hidden'); $('enrollToken').textContent = ''; $('enrollMessage').textContent = ''; $('deviceList').replaceChildren(); $('commandList').replaceChildren();
}
async function authenticate(kind) {
  if (!$('authForm').reportValidity()) return;
  try { const data = await request(`/api/${kind}`, { method: 'POST', body: JSON.stringify({ email: $('email').value, password: $('password').value }) }); signedIn(data.email); }
  catch (error) { message(error.message); }
}
$('authForm').addEventListener('submit', event => { event.preventDefault(); authenticate('login'); });
$('registerButton').addEventListener('click', () => authenticate('register'));
$('logoutButton').addEventListener('click', async () => { try { await request('/api/logout', { method: 'POST' }); signedOut(); message('Signed out.'); } catch (error) { message(error.message); } });
$('refreshButton').addEventListener('click', loadDevices);
$('enrollForm').addEventListener('submit', async event => {
  event.preventDefault();
  const button = $('enrollButton');
  if (button.disabled) return;
  button.disabled = true; button.textContent = 'Creating enrollment key…'; $('enrollMessage').textContent = '';
  try {
    const result = await request('/api/devices', { method: 'POST', body: JSON.stringify({ name: $('enrollName').value, platform: $('enrollPlatform').value, capabilities: ['location', 'alarm', 'lock'] }) });
    $('enrollToken').textContent = result.token; $('enrollResult').classList.remove('hidden'); $('enrollName').value = ''; $('enrollConsent').checked = false; $('enrollMessage').textContent = 'Device enrolled. Copy the key to its agent.';
    $('enrollResult').scrollIntoView({ block: 'nearest' }); await loadDevices();
  } catch (error) { $('enrollMessage').textContent = error.message; }
  finally { button.disabled = false; button.textContent = 'Create enrollment key →'; }
});
$('copyToken').addEventListener('click', async () => { try { await navigator.clipboard.writeText($('enrollToken').textContent); $('enrollMessage').textContent = 'Enrollment key copied.'; } catch { $('enrollMessage').textContent = 'Select and copy the enrollment key.'; } });
function make(tag, text, className) { const node = document.createElement(tag); node.textContent = text; if (className) node.className = className; return node; }
async function action(device, type) {
  try {
    if (type === 'remove') { if (!confirm(`Remove ${device.name}? Its enrollment key will stop working.`)) return; await request(`/api/devices/${device.id}`, { method: 'DELETE' }); message('Device removed.'); }
    else if (type === 'clear') { await request(`/api/devices/${device.id}/location`, { method: 'DELETE' }); message('Saved location cleared.'); }
    else { await request(`/api/devices/${device.id}/commands`, { method: 'POST', body: JSON.stringify({ type }) }); message(`${type === 'lock' ? 'Lock' : 'Alarm'} requested. Check command activity for the result.`); }
    await loadDevices();
  } catch (error) { message(error.message); }
}
function renderDevice(device) {
  const card = make('article', '', 'card managed-device');
  const head = make('div', '', 'managed-device-head'); const title = make('div', ''); title.append(make('h3', device.name), make('span', device.platform.toUpperCase(), 'subtle-label'));
  const status = make('span', device.last_seen && Date.now() - device.last_seen < 45000 ? '● Connected' : '○ Offline', 'device-online'); head.append(title, status); card.append(head);
  const seen = device.last_seen ? `Last connected ${new Date(device.last_seen).toLocaleString()}` : 'Waiting for the device agent'; card.append(make('p', seen));
  if (device.located_at) {
    const coords = `${device.latitude.toFixed(5)}, ${device.longitude.toFixed(5)}`;
    card.append(make('p', `Last location: ${coords} · ${new Date(device.located_at).toLocaleString()} · ±${Math.round(device.accuracy)} m`));
    const map = make('a', 'Open in map ↗', 'text-link'); map.href = `https://www.openstreetmap.org/?mlat=${device.latitude}&mlon=${device.longitude}#map=16/${device.latitude}/${device.longitude}`; map.target = '_blank'; map.rel = 'noopener noreferrer'; card.append(map);
  } else card.append(make('p', 'No location shared yet.'));
  const actions = make('div', '', 'managed-actions');
  for (const [type, label] of [['alarm', 'Sound alarm'], ['lock', 'Lock device'], ['clear', 'Clear location'], ['remove', 'Remove']]) {
    if ((type === 'alarm' || type === 'lock') && !device.capabilities.includes(type)) continue;
    if (type === 'clear' && !device.located_at) continue;
    const button = make('button', label, type === 'alarm' || type === 'lock' ? 'button secondary' : 'clear-link'); button.type = 'button'; button.addEventListener('click', () => action(device, type)); actions.append(button);
  }
  card.append(actions); return card;
}
async function loadDevices() {
  if (!currentEmail) return;
  try {
    const data = await request('/api/devices'); if (!currentEmail) return;
    $('deviceList').replaceChildren(...(data.devices.length ? data.devices.map(renderDevice) : [make('div', 'No devices yet. Enroll one to get started.', 'card empty-state')]));
    const names = new Map(data.devices.map(d => [d.id, d.name]));
    $('commandList').replaceChildren(...(data.commands.length ? data.commands.map(c => { const row = make('div', '', 'command-row'); row.append(make('strong', `${c.type === 'lock' ? 'Lock' : 'Alarm'} · ${names.get(c.device_id) || 'Device'}`), make('span', `${c.status}${c.detail ? ` · ${c.detail}` : ''} · ${new Date(c.created_at).toLocaleString()}`)); return row; }) : [make('p', 'No commands yet.')]));
  } catch (error) { message(error.message); }
}
request('/api/session').then(data => signedIn(data.email)).catch(() => signedOut());
