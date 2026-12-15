import pg from 'pg';

const tableNames = /@(users|sessions|devices|commands|login_attempts)\b/g;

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
