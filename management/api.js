import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scryptSync, createHash, timingSafeEqual } from 'node:crypto';
import { mkdirSync, chmodSync } from 'node:fs';
import { dirname } from 'node:path';

const hash = value => createHash('sha256').update(value).digest('hex');
const token = () => randomBytes(32).toString('base64url');
const json = (res, code, body, headers = {}) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers }); res.end(JSON.stringify(body)); };
async function body(req) {
  let data = '';
  for await (const chunk of req) { data += chunk; if (Buffer.byteLength(data) > 16384) throw new Error('Request too large'); }
  const value = JSON.parse(data || '{}');
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new SyntaxError('Expected an object');
  return value;
}
function cookie(req, name) { return (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith(name + '='))?.slice(name.length + 1); }
function validName(name) { return typeof name === 'string' && name.trim().length > 0 && name.trim().length <= 80; }
function passwordHash(password, salt) { return scryptSync(password, salt, 64); }

export function createManagementApi(databasePath, { secureCookies = false, clock = () => Date.now() } = {}) {
  const now = clock;
  if (databasePath !== ':memory:') { mkdirSync(dirname(databasePath), { recursive: true, mode: 0o700 }); }
  const db = new DatabaseSync(databasePath);
  if (databasePath !== ':memory:') chmodSync(databasePath, 0o600);
  db.exec(`PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, password TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, token_hash TEXT NOT NULL UNIQUE, name TEXT NOT NULL, platform TEXT NOT NULL, capabilities TEXT NOT NULL, last_seen INTEGER, latitude REAL, longitude REAL, accuracy REAL, located_at INTEGER);
    CREATE TABLE IF NOT EXISTS commands (id TEXT PRIMARY KEY, device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE, type TEXT NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL, completed_at INTEGER, detail TEXT);`);
  const attempts = new Map();
  const session = req => {
    const value = cookie(req, 'haven_session');
    if (!value || !/^[\w-]{43}$/.test(value)) return null;
    return db.prepare('SELECT users.id, users.email FROM sessions JOIN users ON users.id = sessions.user_id WHERE token_hash = ? AND expires > ?').get(hash(value), now());
  };
  const device = req => {
    const value = /^Bearer ([\w-]{43})$/.exec(req.headers.authorization || '')?.[1];
    return value ? db.prepare('SELECT * FROM devices WHERE token_hash = ?').get(hash(value)) : null;
  };
  function setSession(res, userId, payload) {
    const value = token();
    db.prepare('DELETE FROM sessions WHERE expires <= ?').run(now());
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(hash(value), userId, now() + 7 * 86400000);
    json(res, 200, payload, { 'Set-Cookie': `haven_session=${value}; HttpOnly; Path=/; SameSite=Strict; Max-Age=604800${secureCookies ? '; Secure' : ''}` });
  }
  function limit(req) {
    const key = req.socket.remoteAddress || 'unknown';
    const ts = now();
    for (const [ip, entry] of attempts) if (entry.reset < ts) attempts.delete(ip);
    const entry = attempts.get(key) || { count: 0, reset: ts + 60000 };
    entry.count++; attempts.set(key, entry); return entry.count <= 10;
  }
  async function handle(req, res, pathname) {
    try {
      // Browser mutations must be same-origin. Native device clients authenticate with a bearer token.
      if (req.method !== 'GET' && !pathname.startsWith('/api/agent/')) {
        const origin = req.headers.origin;
        if (!origin || origin !== (process.env.HAVEN_PUBLIC_ORIGIN || `${secureCookies ? 'https' : 'http'}://${req.headers.host}`)) return json(res, 403, { error: 'Same-origin request required.' });
      }
      if (pathname === '/api/register' && req.method === 'POST') {
        if (!limit(req)) return json(res, 429, { error: 'Too many attempts. Try again later.' });
        const input = await body(req); const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || typeof input.password !== 'string' || input.password.length < 12 || input.password.length > 256) return json(res, 400, { error: 'Enter a valid email and a password of at least 12 characters.' });
        const salt = randomBytes(16).toString('hex'); const password = passwordHash(input.password, salt).toString('hex');
        try { const result = db.prepare('INSERT INTO users (email,salt,password) VALUES (?,?,?)').run(email, salt, password); return setSession(res, result.lastInsertRowid, { email }); }
        catch (error) { if (error.code?.startsWith('ERR_SQLITE') && String(error.message).includes('UNIQUE')) return json(res, 409, { error: 'An account with this email already exists.' }); throw error; }
      }
      if (pathname === '/api/login' && req.method === 'POST') {
        if (!limit(req)) return json(res, 429, { error: 'Too many attempts. Try again later.' });
        const input = await body(req); const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
        const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
        const actual = passwordHash(typeof input.password === 'string' && input.password.length <= 256 ? input.password : '', user?.salt || '00000000000000000000000000000000');
        const expected = Buffer.from(user?.password || '00'.repeat(64), 'hex');
        if (!timingSafeEqual(actual, expected) || !user) return json(res, 401, { error: 'Invalid email or password.' });
        return setSession(res, user.id, { email: user.email });
      }
      if (pathname === '/api/logout' && req.method === 'POST') {
        const value = cookie(req, 'haven_session'); if (value) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash(value));
        return json(res, 200, { ok: true }, { 'Set-Cookie': `haven_session=; HttpOnly; Path=/; SameSite=Strict; Max-Age=0${secureCookies ? '; Secure' : ''}` });
      }
      if (pathname === '/api/session' && req.method === 'GET') { const user = session(req); return user ? json(res, 200, { email: user.email }) : json(res, 401, { error: 'Sign in required.' }); }
      if (pathname.startsWith('/api/agent/')) {
        const d = device(req); if (!d) return json(res, 401, { error: 'Device authentication required.' });
        if (pathname === '/api/agent/heartbeat' && req.method === 'POST') {
          const input = await body(req); let lat = d.latitude, lon = d.longitude, accuracy = d.accuracy, located = d.located_at;
          if (input.location !== undefined) {
            const l = input.location;
            if (!l || !Number.isFinite(l.latitude) || Math.abs(l.latitude) > 90 || !Number.isFinite(l.longitude) || Math.abs(l.longitude) > 180 || !Number.isFinite(l.accuracy) || l.accuracy < 0 || !Number.isFinite(l.timestamp) || l.timestamp > now() + 60000 || l.timestamp < now() - 86400000) return json(res, 400, { error: 'Invalid location.' });
            if (!located || l.timestamp >= located) { lat = l.latitude; lon = l.longitude; accuracy = l.accuracy; located = l.timestamp; }
          }
          db.prepare('UPDATE devices SET last_seen=?, latitude=?, longitude=?, accuracy=?, located_at=? WHERE id=?').run(now(), lat, lon, accuracy, located, d.id);
          db.prepare("UPDATE commands SET status=CASE status WHEN 'pending' THEN 'expired' ELSE 'unknown' END WHERE device_id=? AND status IN ('pending','claimed') AND created_at < ?").run(d.id, now() - 120000);
          return json(res, 200, { commands: db.prepare("SELECT id,type,created_at FROM commands WHERE device_id=? AND status='pending' ORDER BY created_at").all(d.id) });
        }
        const match = /^\/api\/agent\/commands\/([\w-]+)(\/claim)?$/.exec(pathname);
        if (match && req.method === 'POST') {
          if (match[2]) {
            const claimed = db.prepare("UPDATE commands SET status='claimed' WHERE id=? AND device_id=? AND status='pending' AND created_at >= ?").run(match[1], d.id, now() - 120000);
            return claimed.changes ? json(res, 200, { ok: true }) : json(res, 409, { error: 'Command is no longer available.' });
          }
          const input = await body(req);
          if (!['completed', 'failed'].includes(input.status)) return json(res, 400, { error: 'Invalid command status.' });
          const result = db.prepare("UPDATE commands SET status=?, completed_at=?, detail=? WHERE id=? AND device_id=? AND status='claimed' AND created_at >= ?").run(input.status, now(), typeof input.detail === 'string' ? input.detail.slice(0, 200) : '', match[1], d.id, now() - 120000);
          return result.changes ? json(res, 200, { ok: true }) : json(res, 404, { error: 'Pending command not found.' });
        }
        return json(res, 404, { error: 'Not found.' });
      }
      const user = session(req); if (!user) return json(res, 401, { error: 'Sign in required.' });
      if (pathname === '/api/devices' && req.method === 'GET') {
        db.prepare("UPDATE commands SET status=CASE status WHEN 'pending' THEN 'expired' ELSE 'unknown' END WHERE status IN ('pending','claimed') AND created_at < ?").run(now() - 120000);
        const devices = db.prepare('SELECT id,name,platform,capabilities,last_seen,latitude,longitude,accuracy,located_at FROM devices WHERE user_id=? ORDER BY name').all(user.id).map(d => ({ ...d, capabilities: JSON.parse(d.capabilities) }));
        const commands = db.prepare('SELECT c.id,c.device_id,c.type,c.status,c.created_at,c.completed_at,c.detail FROM commands c JOIN devices d ON d.id=c.device_id WHERE d.user_id=? ORDER BY c.created_at DESC LIMIT 30').all(user.id);
        return json(res, 200, { devices, commands });
      }
      if (pathname === '/api/devices' && req.method === 'POST') {
        const input = await body(req);
        if (!validName(input.name) || !['windows','android','web'].includes(input.platform) || !Array.isArray(input.capabilities) || input.capabilities.some(x => !['location','alarm','lock'].includes(x)) || input.capabilities.length > 3) return json(res, 400, { error: 'Invalid device details.' });
        const id = token(), deviceToken = token();
        db.prepare('INSERT INTO devices (id,user_id,token_hash,name,platform,capabilities) VALUES (?,?,?,?,?,?)').run(id, user.id, hash(deviceToken), input.name.trim(), input.platform, JSON.stringify([...new Set(input.capabilities)]));
        return json(res, 201, { id, token: deviceToken });
      }
      const match = /^\/api\/devices\/([\w-]+)(?:\/(commands|location))?$/.exec(pathname);
      if (match) {
        const d = db.prepare('SELECT * FROM devices WHERE id=? AND user_id=?').get(match[1], user.id); if (!d) return json(res, 404, { error: 'Device not found.' });
        if (!match[2] && req.method === 'DELETE') { db.prepare('DELETE FROM devices WHERE id=?').run(d.id); return json(res, 200, { ok: true }); }
        if (match[2] === 'location' && req.method === 'DELETE') { db.prepare('UPDATE devices SET latitude=NULL,longitude=NULL,accuracy=NULL,located_at=NULL WHERE id=?').run(d.id); return json(res, 200, { ok: true }); }
        if (match[2] === 'commands' && req.method === 'POST') {
          const input = await body(req);
          if (!['alarm','lock'].includes(input.type) || !JSON.parse(d.capabilities).includes(input.type)) return json(res, 400, { error: 'This device does not support that command.' });
          db.prepare("UPDATE commands SET status=CASE status WHEN 'pending' THEN 'expired' ELSE 'unknown' END WHERE device_id=? AND status IN ('pending','claimed') AND created_at < ?").run(d.id, now() - 120000);
          if (db.prepare("SELECT 1 FROM commands WHERE device_id=? AND type=? AND status IN ('pending','claimed')").get(d.id, input.type)) return json(res, 409, { error: 'A request of this type is already pending.' });
          const id = token(); db.prepare("INSERT INTO commands (id,device_id,type,status,created_at) VALUES (?,?,?,'pending',?)").run(id, d.id, input.type, now());
          return json(res, 201, { id, status: 'pending' });
        }
      }
      return json(res, 404, { error: 'Not found.' });
    } catch (error) { if (error instanceof SyntaxError || error.message === 'Request too large') return json(res, 400, { error: 'Invalid request.' }); console.error('Management API error:', error.message); return json(res, 500, { error: 'Server error.' }); }
  }
  return { handle, close: () => db.close() };
}
