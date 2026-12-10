'use strict';

const { Pool } = require('pg');

let pool;

function getConnectionString() {
  const configuredUrl = process.env.DATABASE_URL?.trim();
  if (configuredUrl) return configuredUrl;

  const required = ['PGHOST', 'PGDATABASE', 'PGUSER', 'PGPASSWORD'];
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    throw new Error(
      `Set DATABASE_URL or provide PostgreSQL settings: ${missing.join(', ')}.`,
    );
  }

  const url = new URL(
    `postgresql://${encodeURIComponent(process.env.PGUSER)}:${encodeURIComponent(process.env.PGPASSWORD)}@${process.env.PGHOST}/${encodeURIComponent(process.env.PGDATABASE)}`,
  );
  url.searchParams.set('sslmode', process.env.PGSSLMODE || 'verify-full');
  if (process.env.PGCHANNELBINDING) {
    url.searchParams.set('channel_binding', process.env.PGCHANNELBINDING);
  }
  return url.toString();
}

/** Returns the shared Neon/PostgreSQL connection pool. */
function getPool() {
  if (pool) return pool;

  const connectionString = getConnectionString();
  const url = new URL(connectionString);
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new Error('DATABASE_URL must use the PostgreSQL protocol.');
  }
  if (
    !url.searchParams.has('sslmode') ||
    ['require', 'verify-ca'].includes(url.searchParams.get('sslmode'))
  ) {
    url.searchParams.set('sslmode', 'verify-full');
  }

  pool = new Pool({
    connectionString: url.toString(),
    max: 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
    allowExitOnIdle: true,
  });
  pool.on('error', (error) => {
    console.error('Unexpected PostgreSQL pool error:', error.message);
  });

  return pool;
}

async function query(sql, params = []) {
  const result = await getPool().query(sql, params);
  return result.rows;
}

module.exports = { getPool, query };
