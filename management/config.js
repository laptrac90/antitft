import { homedir } from 'node:os';
import { join } from 'node:path';
import { createManagementApi } from './api.js';
import { openPostgres } from './storage.js';

export function configuredApi({ hosted = false } = {}) {
  const url = process.env.HAVEN_DATABASE_URL;
  if (hosted && !url) throw new Error('HAVEN_DATABASE_URL is required for the hosted API.');
  const publicOrigin = process.env.HAVEN_PUBLIC_ORIGIN;
  const secureCookies = hosted || process.env.HAVEN_SECURE_COOKIES === '1';
  if (publicOrigin) {
    const parsed = new URL(publicOrigin);
    if (parsed.origin !== publicOrigin || (secureCookies && parsed.protocol !== 'https:')) {
      throw new Error('HAVEN_PUBLIC_ORIGIN must be an origin without a path or trailing slash.');
    }
  }

  const localNoTls = process.env.HAVEN_DATABASE_TLS === 'disable';
  if (url && localNoTls && (hosted || !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname))) {
    throw new Error('Unencrypted database connections are limited to local development.');
  }
  const storage = url ? openPostgres(url, { tls: !localNoTls, ca: process.env.HAVEN_DATABASE_CA })
    : process.env.HAVEN_DB_PATH || join(homedir(), '.local', 'share', 'haven', 'haven.sqlite');
  return createManagementApi(storage, { secureCookies, publicOrigin });
}
