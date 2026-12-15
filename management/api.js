import { openSqlite } from './storage.js';
import { createManagementApi as createApi } from './core.js';

export function createManagementApi(storage, options) {
  return createApi(typeof storage === 'string' ? openSqlite(storage) : storage, options);
}
