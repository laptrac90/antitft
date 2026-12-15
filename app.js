const $ = id => document.getElementById(id);
const storageKey = 'haven-location-v1';
let lastLocation = null;
let audioContext = null;
let alarmTimer = null;
let installPrompt = null;

function showLocation(location) {
  lastLocation = location;
  $('locationName').textContent = `${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)}`;
  $('locationMeta').textContent = `Saved ${new Date(location.timestamp).toLocaleString()} · Accuracy ~${Math.round(location.accuracy)} m`;
  $('locateButton').firstChild.textContent = 'Update location ';
  $('mapsLink').href = `https://www.openstreetmap.org/?mlat=${location.latitude}&mlon=${location.longitude}#map=16/${location.latitude}/${location.longitude}`;
  $('mapsLink').classList.remove('hidden');
  $('clearLocation').classList.remove('hidden');
}
function addActivity(title, detail) {
  const item = document.createElement('div');
  item.className = 'activity-item';
  const icon = document.createElement('span');
  icon.className = 'activity-icon';
  icon.innerHTML = '<svg aria-hidden="true"><use href="#i-clock"/></svg>';
  const copy = document.createElement('div');
  const name = document.createElement('strong');
  const description = document.createElement('span');
  name.textContent = title;
  description.textContent = detail;
  copy.append(name, description);
  const time = document.createElement('time');
  time.textContent = 'Just now';
  item.append(icon, copy, time);
  $('activityList').prepend(item);
  while ($('activityList').children.length > 4) $('activityList').lastChild.remove();
}
function updateConnection() {
  const online = navigator.onLine;
  $('connectionTop').textContent = online ? 'Online' : 'Offline';
  $('connectionStatus').textContent = online ? 'Online' : 'Offline';
  $('connectionDot').style.background = online ? '#70be91' : '#d4a173';
}
function tone() {
  if (!audioContext || audioContext.state === 'closed') return;
  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();
  oscillator.type = 'sine';
  oscillator.frequency.setValueAtTime(740, audioContext.currentTime);
  oscillator.frequency.linearRampToValueAtTime(1050, audioContext.currentTime + 0.35);
  gain.gain.setValueAtTime(0.0001, audioContext.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.3, audioContext.currentTime + 0.03);
  gain.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + 0.7);
  oscillator.connect(gain).connect(audioContext.destination);
  oscillator.start();
  oscillator.stop(audioContext.currentTime + 0.7);
}
function stopAlarm() {
  clearInterval(alarmTimer);
  alarmTimer = null;
  if (audioContext) { audioContext.close().catch(() => {}); audioContext = null; }
  $('alarmButton').innerHTML = '<svg aria-hidden="true"><use href="#i-bell"/></svg> Play alarm';
  $('alarmStatus').textContent = 'Ready when you need it';
  $('alarmMessage').textContent = '';
}
$('today').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
const agent = navigator.userAgent;
$('deviceName').textContent = /Android/i.test(agent) ? 'Android device' : /Windows/i.test(agent) ? 'Windows device' : /iPhone|iPad/i.test(agent) ? 'Apple device' : /Macintosh/i.test(agent) ? 'Mac device' : 'This device';
updateConnection();
window.addEventListener('online', updateConnection);
window.addEventListener('offline', updateConnection);
if (navigator.getBattery) {
  navigator.getBattery().then(battery => {
    const update = () => { $('batteryStatus').textContent = `${Math.round(battery.level * 100)}%${battery.charging ? ' · Charging' : ''}`; };
    update();
    battery.addEventListener('levelchange', update);
    battery.addEventListener('chargingchange', update);
  }).catch(() => {});
}
try {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  if (saved && Number.isFinite(saved.latitude) && Math.abs(saved.latitude) <= 90 && Number.isFinite(saved.longitude) && Math.abs(saved.longitude) <= 180 && Number.isFinite(saved.accuracy) && saved.accuracy >= 0 && Number.isFinite(saved.timestamp) && !Number.isNaN(new Date(saved.timestamp).getTime())) showLocation(saved);
} catch { /* Storage is optional. */ }
addActivity('Welcome to Haven', 'Your dashboard is ready to explore.');
$('locateButton').addEventListener('click', () => {
  if (!navigator.geolocation) { $('locationMessage').textContent = 'Location is not available in this browser.'; return; }
  $('locateButton').disabled = true;
  $('locationMessage').textContent = 'Finding your location…';
  navigator.geolocation.getCurrentPosition(position => {
    const location = { latitude: position.coords.latitude, longitude: position.coords.longitude, accuracy: position.coords.accuracy, timestamp: position.timestamp };
    showLocation(location);
    try { localStorage.setItem(storageKey, JSON.stringify(location)); } catch { $('locationMessage').textContent = 'Location found, but could not be saved on this device.'; }
    if (!$('locationMessage').textContent.includes('could not')) $('locationMessage').textContent = 'Location updated.';
    $('locateButton').disabled = false;
    addActivity('Location updated', 'This device shared its location.');
  }, error => {
    $('locateButton').disabled = false;
    $('locationMessage').textContent = error.code === 1 ? 'Location permission was denied. Allow it in your browser settings to try again.' : 'Could not find your location. Check your device settings and try again.';
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
});
$('clearLocation').addEventListener('click', () => {
  try { localStorage.removeItem(storageKey); } catch { $('locationMessage').textContent = 'Could not clear saved location from this browser.'; return; }
  lastLocation = null;
  $('locationName').textContent = 'Location not shared yet';
  $('locationMeta').textContent = 'Your location stays on this device.';
  $('locateButton').firstChild.textContent = 'Share location ';
  $('mapsLink').classList.add('hidden');
  $('mapsLink').removeAttribute('href');
  $('clearLocation').classList.add('hidden');
  $('locationMessage').textContent = 'Saved location cleared.';
  addActivity('Location cleared', 'The saved location was removed from this browser.');
});
$('alarmButton').addEventListener('click', async () => {
  if (alarmTimer) { stopAlarm(); addActivity('Alarm stopped', 'The sound was turned off.'); return; }
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) { $('alarmMessage').textContent = 'Sound is not supported in this browser.'; return; }
  $('alarmButton').disabled = true;
  try {
    audioContext = new Audio();
    await audioContext.resume();
    tone();
    alarmTimer = setInterval(tone, 850);
    $('alarmButton').innerHTML = '<svg aria-hidden="true"><use href="#i-bell"/></svg> Stop alarm';
    $('alarmStatus').textContent = 'Alarm is playing';
    $('alarmMessage').textContent = 'Keep this app open and your device volume on.';
    addActivity('Alarm started', 'Playing a sound on this device.');
  } catch { stopAlarm(); $('alarmMessage').textContent = 'Unable to play sound. Check your browser and volume settings.'; }
  finally { $('alarmButton').disabled = false; }
});
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event; $('installButton').querySelector('span').textContent = 'Install Haven'; });
$('installButton').addEventListener('click', async () => {
  if (installPrompt) { const prompt = installPrompt; installPrompt = null; await prompt.prompt(); $('installButton').querySelector('span').textContent = 'How to install Haven'; }
  else $('installHelp').classList.toggle('hidden');
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
