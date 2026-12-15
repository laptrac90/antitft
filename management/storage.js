import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync } from 'node:fs';
import { dirname } from 'node:path';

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

export { postgresPool, openPostgres } from './postgres.js';
