import { randomBytes, scrypt, createHash, timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { promisify } from 'node:util';
import { Readable } from 'node:stream';

const hash = value => createHash('sha256').update(value).digest('hex');
const token = () => randomBytes(32).toString('base64url');
const passwordHash = promisify(scrypt);
const json = (status, data, headers) => Response.json(data, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
});
const failure = (status, error) => json(status, { error });
const limitBytes = 16384;

async function body(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req.body ?? []) {
    size += chunk.byteLength;
    if (size > limitBytes) throw new SyntaxError('Request too large');
    chunks.push(chunk);
  }
  const value = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new SyntaxError('Expected an object');
  return value;
}
function cookie(req) {
  return /(?:^|;\s*)haven_session=([\w-]{43})(?=;|$)/.exec(req.headers.get('cookie') || '')?.[1];
}

export function createManagementApi(storage, {
  secureCookies = false, publicOrigin = "", clock = Date.now,
} = {}) {
  const db = storage;
  const session = req => {
    const value = cookie(req);
    return value && db.get('SELECT u.id,u.email FROM @sessions s JOIN @users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires>?', hash(value), clock());
  };
  const sessionCookie = (value, duration) => `haven_session=${value}; HttpOnly; Path=/; SameSite=Strict; Max-Age=${duration}${secureCookies ? '; Secure' : ''}`;

  async function setSession(userId, email) {
    const value = token(), time = clock();
    await db.run('DELETE FROM @sessions WHERE expires<=?', time);
    await db.run('INSERT INTO @sessions VALUES (?,?,?)', hash(value), userId, time + 604800000);
    return json(200, { email }, { 'Set-Cookie': sessionCookie(value, 604800) });
  }
  async function allowSignIn(address) {
    const time = clock();
    await db.run('DELETE FROM @login_attempts WHERE expires<=?', time);
    const attempt = await db.get(`INSERT INTO @login_attempts AS a(client,count,expires) VALUES (?,1,?)
      ON CONFLICT (client) DO UPDATE SET count=CASE WHEN a.expires<=? THEN 1 ELSE a.count+1 END,
      expires=CASE WHEN a.expires<=? THEN excluded.expires ELSE a.expires END RETURNING count`,
    hash(address || 'unknown'), time + 60000, time, time);
    return attempt.count <= 10;
  }
  function expireCommands(scope, id) {
    return db.run(`UPDATE @commands SET status=CASE status WHEN 'pending' THEN 'expired' ELSE 'unknown' END
      WHERE status IN ('pending','claimed') AND created_at<? AND ${scope === 'owner'
        ? 'device_id IN (SELECT id FROM @devices WHERE user_id=?)' : 'device_id=?'}`, clock() - 120000, id);
  }

  async function handleAgent(req, path) {
    const cred = /^Bearer ([\w-]{43})$/.exec(req.headers.get('authorization') || '')?.[1];
    const device = cred && await db.get('SELECT id FROM @devices WHERE token_hash=?', hash(cred));
    if (!device) return failure(401, 'Device authentication required.');

    if (path === '/api/agent/heartbeat' && req.method === 'POST') {
      const { location: l } = await body(req);
      const time = clock();
      let changed;
      if (l === undefined) {
        changed = await db.run('UPDATE @devices SET last_seen=? WHERE id=?', time, device.id);
      } else {
        if (!l || !Number.isFinite(l.latitude) || Math.abs(l.latitude) > 90 ||
          !Number.isFinite(l.longitude) || Math.abs(l.longitude) > 180 ||
          !Number.isFinite(l.accuracy) || l.accuracy < 0 || !Number.isFinite(l.timestamp) ||
          l.timestamp > time + 60000 || l.timestamp < time - 86400000) return failure(400, 'Invalid location.');
        changed = await db.run(`UPDATE @devices SET last_seen=?,
          latitude=CASE WHEN located_at IS NULL OR located_at<=? THEN ? ELSE latitude END,
          longitude=CASE WHEN located_at IS NULL OR located_at<=? THEN ? ELSE longitude END,
          accuracy=CASE WHEN located_at IS NULL OR located_at<=? THEN ? ELSE accuracy END,
          located_at=CASE WHEN located_at IS NULL OR located_at<=? THEN ? ELSE located_at END WHERE id=?`,
        time, l.timestamp, l.latitude, l.timestamp, l.longitude, l.timestamp, l.accuracy, l.timestamp, l.timestamp, device.id);
      }
      if (!changed) return failure(401, 'Device authentication required.');
      await expireCommands('device', device.id);
      return json(200, { commands: await db.all("SELECT id,type,created_at FROM @commands WHERE device_id=? AND status='pending' AND created_at>=? ORDER BY created_at", device.id, clock() - 120000) });
    }
    const match = /^\/api\/agent\/commands\/([\w-]+)(\/claim)?$/.exec(path);
    if (match && req.method === 'POST') {
      if (match[2]) {
        const changed = await db.run("UPDATE @commands SET status='claimed' WHERE id=? AND device_id=? AND status='pending' AND created_at>=?", match[1], device.id, clock() - 120000);
        return changed ? json(200, { ok: true }) : failure(409, 'Command is no longer available.');
      }
      const input = await body(req);
      if (!['completed', 'failed'].includes(input.status)) return failure(400, 'Invalid command status.');
      const time = clock(), detail = typeof input.detail === 'string' ? input.detail.slice(0, 200).replaceAll('\0', '') : '';
      const changed = await db.run("UPDATE @commands SET status=?,completed_at=?,detail=? WHERE id=? AND device_id=? AND status='claimed' AND created_at>=?", input.status, time, detail, match[1], device.id, time - 120000);
      return changed ? json(200, { ok: true }) : failure(404, 'Pending command not found.');
    }
    return failure(404, 'Not found.');
  }

  async function route(req, url, address) {
    const path = url.pathname;
    if (path.startsWith('/api/agent/')) return handleAgent(req, path);
    if (req.method !== 'GET' && req.headers.get('origin') !== (publicOrigin || url.origin)) {
      return failure(403, 'Same-origin request required.');
    }
    if ((path === '/api/register' || path === '/api/login') && req.method === 'POST') {
      if (!await allowSignIn(address)) return failure(429, 'Too many attempts. Try again later.');
      const input = await body(req);
      const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
      const validEmail = email.length <= 254 && /^[^\s@\0]+@[^\s@\0]+\.[^\s@\0]+$/.test(email);
      const password = typeof input.password === 'string' && input.password.length <= 256 ? input.password : '';
      if (path === '/api/register') {
        if (!validEmail || password.length < 12) return failure(400, 'Enter a valid email and a password of at least 12 characters.');
        const salt = randomBytes(16).toString('hex');
        const value = (await passwordHash(password, salt, 64)).toString('hex');
        const user = await db.get('INSERT INTO @users (email,salt,password) VALUES (?,?,?) ON CONFLICT (email) DO NOTHING RETURNING id', email, salt, value);
        return user ? setSession(user.id, email) : failure(409, 'An account with this email already exists.');
      }
      const user = validEmail && await db.get('SELECT id,salt,password FROM @users WHERE email=?', email);
      const actual = await passwordHash(password, user?.salt || '0'.repeat(32), 64);
      if (!timingSafeEqual(actual, Buffer.from(user?.password || '00'.repeat(64), 'hex')) || !user) {
        return failure(401, 'Invalid email or password.');
      }
      return setSession(user.id, email);
    }
    if (path === '/api/logout' && req.method === 'POST') {
      const value = cookie(req);
      if (value) await db.run('DELETE FROM @sessions WHERE token_hash=?', hash(value));
      return json(200, { ok: true }, { 'Set-Cookie': sessionCookie('', 0) });
    }
    const user = await session(req);
    if (!user) return failure(401, 'Sign in required.');
    if (path === '/api/session' && req.method === 'GET') return json(200, { email: user.email });
    if (path === '/api/devices' && req.method === 'GET') {
      await expireCommands('owner', user.id);
      const devices = await db.all('SELECT id,name,platform,capabilities,last_seen,latitude,longitude,accuracy,located_at FROM @devices WHERE user_id=? ORDER BY name', user.id);
      const commands = await db.all('SELECT c.id,c.device_id,c.type,c.status,c.created_at,c.completed_at,c.detail FROM @commands c JOIN @devices d ON d.id=c.device_id WHERE d.user_id=? ORDER BY c.created_at DESC LIMIT 30', user.id);
      return json(200, { devices: devices.map(d => ({ ...d, capabilities: JSON.parse(d.capabilities) })), commands });
    }
    if (path === '/api/devices' && req.method === 'POST') {
      const { name, platform, capabilities } = await body(req);
      const trimmed = typeof name === 'string' ? name.trim() : '';
      if (!trimmed || trimmed.includes('\0') || trimmed.length > 80 || !['windows','android','web'].includes(platform) ||
        !Array.isArray(capabilities) || capabilities.length > 3 || capabilities.some(c => !['location','alarm','lock'].includes(c))) {
        return failure(400, 'Invalid device details.');
      }
      const id = token(), secret = token();
      await db.run('INSERT INTO @devices (id,user_id,token_hash,name,platform,capabilities) VALUES (?,?,?,?,?,?)',
        id, user.id, hash(secret), trimmed, platform, JSON.stringify([...new Set(capabilities)]));
      return json(201, { id, token: secret });
    }
    const match = /^\/api\/devices\/([\w-]+)(?:\/(commands|location))?$/.exec(path);
    if (match) {
      const d = await db.get('SELECT id,capabilities FROM @devices WHERE id=? AND user_id=?', match[1], user.id);
      if (!d) return failure(404, 'Device not found.');
      if (!match[2] && req.method === 'DELETE') {
        await db.run('DELETE FROM @devices WHERE id=? AND user_id=?', d.id, user.id);
        return json(200, { ok: true });
      }
      if (match[2] === 'location' && req.method === 'DELETE') {
        await db.run('UPDATE @devices SET latitude=NULL,longitude=NULL,accuracy=NULL,located_at=NULL WHERE id=? AND user_id=?', d.id, user.id);
        return json(200, { ok: true });
      }
      if (match[2] === 'commands' && req.method === 'POST') {
        const { type } = await body(req);
        if (!['alarm','lock'].includes(type) || !JSON.parse(d.capabilities).includes(type)) return failure(400, 'This device does not support that command.');
        await expireCommands('device', d.id);
        const id = token();
        const created = await db.run(`INSERT INTO @commands (id,device_id,type,status,created_at) VALUES (?,?,?,'pending',?)
          ON CONFLICT (device_id,type) WHERE status IN ('pending','claimed') DO NOTHING`, id, d.id, type, clock());
        return created ? json(201, { id, status: 'pending' }) : failure(409, 'A request of this type is already pending. Refresh for updates; requests expire after two minutes.');
      }
    }
    return failure(404, 'Not found.');
  }

  async function fetch(req, address) {
    try {
      return await route(req, new URL(req.url), address);
    } catch (err) {
      if (err instanceof SyntaxError) return failure(400, 'Invalid request.');
      if (err.code === '23503') return failure(404, 'Device or account not found.');
      console.error('Management API error:', err.code || err.name);
      return failure(500, 'Server error.');
    }
  }
  async function handle(req, res, pathname) {
    const origin = `${secureCookies ? 'https' : 'http'}://${req.headers.host}`;
    const options = { method: req.method, headers: req.headers };
    if (!['GET', 'HEAD'].includes(req.method)) Object.assign(options, { body: Readable.toWeb(req), duplex: 'half' });
    const request = new Request(origin + pathname, options);
    const response = await fetch(request, req.socket.remoteAddress);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(req.method === 'HEAD' ? undefined : Buffer.from(await response.arrayBuffer()));
  }

  return { fetch, handle, close: () => db.close() };
}
