import { DatabaseSync } from 'node:sqlite';
import { postgresPool } from '../management/storage.js';

const [, , filename] = process.argv;
const url = process.env.HAVEN_DATABASE_URL;
if (!filename || !url) {
  console.error('Usage: set HAVEN_DATABASE_URL, then run node scripts/import-sqlite.js PATH_TO_HAVEN_SQLITE');
  process.exit(1);
}

const definitions = {
  users: ['id', 'email', 'salt', 'password'],
  devices: ['id', 'user_id', 'token_hash', 'name', 'platform', 'capabilities', 'last_seen', 'latitude', 'longitude', 'accuracy', 'located_at'],
  commands: ['id', 'device_id', 'type', 'status', 'created_at', 'completed_at', 'detail'],
};
async function importDatabase() {
  const pool = postgresPool(url, { ca: process.env.HAVEN_DATABASE_CA });
  let sqlite, client;
  try {
    sqlite = new DatabaseSync(filename, { readOnly: true });
    sqlite.exec('BEGIN');
    client = await pool.connect();
    await client.query('BEGIN');
    try {
      await client.query('LOCK TABLE haven.users, haven.devices, haven.commands IN SHARE ROW EXCLUSIVE MODE');
      const { rows } = await client.query('SELECT EXISTS (SELECT 1 FROM haven.users) AS has_data');
      if (rows[0].has_data) throw new Error('The target Haven database must be empty.');
      const users = new Map();
      for (const [table, fields] of Object.entries(definitions)) {
        for (const row of sqlite.prepare(`SELECT ${fields.join(',')} FROM ${table}`).iterate()) {
          if (table === 'commands') {
            if (row.status === 'pending') row.status = 'expired';
            if (row.status === 'claimed') row.status = 'unknown';
          }
          if (table === 'devices') row.user_id = users.get(row.user_id);
          const columns = table === 'users' ? fields.slice(1) : fields;
          const args = columns.map((_, i) => '$' + (i + 1)).join(',');
          const result = await client.query(`INSERT INTO haven.${table} (${columns.join(',')}) VALUES (${args}) RETURNING id`, columns.map(c => row[c]));
          if (table === 'users') users.set(row.id, result.rows[0].id);
        }
      }
      await client.query('COMMIT');
      console.log('Haven accounts, devices and history imported.');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    }
  } finally {
    client?.release();
    sqlite?.close();
    await pool.end();
  }
}
importDatabase().catch(err => {
  console.error(err.message === 'The target Haven database must be empty.' ? err.message : 'Haven import failed. Check the source, TLS settings and database permissions.');
  process.exitCode = 1;
});
