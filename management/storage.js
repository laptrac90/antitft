import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync } from 'node:fs';
import { dirname } from 'node:path';
import pg from 'pg';

const tableNames = /@(users|sessions|devices|commands|login_attempts)\b/g;

export function openSqlite(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  if (path !== ':memory:') chmodSync(path, 0o600);
  db.exec(`PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, password TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, token_hash TEXT NOT NULL UNIQUE, name TEXT NOT NULL, platform TEXT NOT NULL, capabilities TEXT NOT NULL, last_seen INTEGER, latitude REAL, longitude REAL, accuracy REAL, located_at INTEGER);
    CREATE TABLE IF NOT EXISTS commands (id TEXT PRIMARY KEY, device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE, type TEXT NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL, completed_at INTEGER, detail TEXT);
    CREATE UNIQUE INDEX IF NOT EXISTS haven_one_active_command ON commands(device_id, type) WHERE status IN ('pending','claimed');
    CREATE TABLE IF NOT EXISTS login_attempts (client TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS haven_login_expires ON login_attempts(expires);`);
  const statement = sql => db.prepare(sql.replace(tableNames, '$1'));
  return {
    async get(sql, ...params) { return statement(sql).get(...params); },
    async all(sql, ...params) { return statement(sql).all(...params); },
    async run(sql, ...params) { return statement(sql).run(...params).changes; },
    close: () => db.close(),
  };
}

export function postgresPool(connectionString, { tls = true, ca } = {}) {
  const url = new URL(connectionString);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.search || url.hash) {
    throw new Error('Use a PostgreSQL connection URL with no query parameters or fragment.');
  }
  const pool = new pg.Pool({
    connectionString,
    ssl: tls ? { rejectUnauthorized: true, ...(ca ? { ca } : {}) } : false,
    max: 3, connectionTimeoutMillis: 5000, idleTimeoutMillis: 10000,
    types: { getTypeParser: (oid, format) => oid === 20 && format === 'text' ? Number : pg.types.getTypeParser(oid, format) },
  });
  pool.on('error', () => console.error('Haven lost an idle database connection.'));
  return pool;
}

export function openPostgres(connectionString, options) {
  const pool = postgresPool(connectionString, options);
  function query(sql, values) {
    let i = 0;
    return pool.query(sql.replace(tableNames, 'haven.$1').replace(/\?/g, () => '$' + ++i), values);
  }
  return {
    async get(sql, ...values) { return (await query(sql, values)).rows[0]; },
    async all(sql, ...values) { return (await query(sql, values)).rows; },
    async run(sql, ...values) { return (await query(sql, values)).rowCount; },
    close: () => pool.end(),
  };
}
